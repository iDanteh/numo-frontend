import { Component, OnInit, OnDestroy, AfterViewInit, HostListener, ViewChild, ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ErpModalComponent } from './components/erp-modal/erp-modal.component';
import { CobroPanelComponent } from './components/cobro-panel/cobro-panel.component';
import * as XLSX from 'xlsx';
import { FormBuilder, FormGroup } from '@angular/forms';
import { merge, of, Observable, Subject } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap, takeUntil } from 'rxjs/operators';
import {
  BankService, BankMovement, BankCard, BankFilter, BankStatus,
  BankIdentificador, UpdateMovementDto, BankStatusStats,
} from '../../core/services/bank.service';
import { AuthService } from '../../core/services/auth.service';
import { SocketService } from '../../core/services/socket.service';

type ViewMode  = 'cards' | 'detail';
type SortDir   = 'asc' | 'desc';
type SortField = 'fecha' | 'banco' | 'deposito' | 'retiro' | 'diferencia' | 'saldo-erp';
type StatusKey = 'no_identificado' | 'identificado' | 'otros' | 'reclasificado';

@Component({
  standalone: false,
  selector: 'app-banks',
  templateUrl: './banks.component.html',
  styleUrls: ['./banks.component.css'],
})
export class BanksComponent implements OnInit, AfterViewInit, OnDestroy {

  readonly Math = Math;

  // ── Vista ───────────────────────────────────────────────────────────────────
  view: ViewMode = 'cards';
  activeBanco: string | null = null;
  // ── Tarjetas ────────────────────────────────────────────────────────────────
  bankCards:    BankCard[] = [];
  cardsLoading  = false;

  /** Oculta la columna "Saldo actualizado" de `.banks-table` (2026-07-24, a pedido del
   *  usuario: "no lo necesito por ahora") — solo se oculta la columna, el dato y el
   *  getter/campo (`card.saldoActualizado`) siguen intactos. Poner en `true` la reactiva. */
  showSaldoActualizadoBanksCol = false;

  // ── Filtros combinables de la vista unificada (dashboard + tabla) ────────────
  // AND lógico, un solo valor por filtro (no multi-selección) — confirmado con UX.
  dashboardYear:   number | null = null;
  dashboardMonth:  number | null = null;
  dashboardBanco:  string | null = null;   // también filtra filas de la tabla, no solo el KPI
  filterStatus:    StatusKey | '' = '';
  availableYears:  number[] = [];

  // Rango continuo explícito (2026-09-23, "combinar meses" pedido por el usuario) — mismo
  // criterio de precedencia/estado LOCAL que `fechaInicioFiltro`/`fechaFinFiltro` en
  // bank-cobranza-panel.component.ts: '' = sin rango (cae a year/month de siempre), y un
  // rango activo gana por completo sobre year/month (ver loadCards()).
  dashboardFechaInicio = '';
  dashboardFechaFin    = '';

  // ── Buscador global de movimientos (dashboard) ───────────────────────────────
  // Reemplaza el viejo buscador de "banco o cuenta" (filtraba en memoria las ~4-6
  // tarjetas ya visibles en pantalla — poco útil). Este busca movimientos por importe/
  // concepto en TODOS los bancos, reusando GET /banks/movements sin filtro `banco` —
  // el backend ya prioriza coincidencias de importe sobre concepto en su scoring
  // (bank.service.js), así que no hace falta ningún cambio de backend.
  // Tope de resultados del dropdown — expuesto como constante para poder compararlo contra
  // `globalSearchTotal` en el template (2026-12-29: antes de esto, un monto redondo/común podía
  // tener más coincidencias que las mostradas y el usuario no tenía forma de saberlo).
  static readonly GLOBAL_SEARCH_LIMIT = 8;
  globalSearchTerm      = '';
  globalSearchResults:  BankMovement[] = [];
  globalSearchTotal     = 0;
  globalSearchPage      = 1;
  globalSearchLoading   = false;
  globalSearchOpen      = false;
  globalSearchActiveIdx = -1;
  private globalSearch$ = new Subject<string>();

  readonly MESES = [
    { value: 1,  label: 'Enero' },   { value: 2,  label: 'Febrero' },
    { value: 3,  label: 'Marzo' },   { value: 4,  label: 'Abril' },
    { value: 5,  label: 'Mayo' },    { value: 6,  label: 'Junio' },
    { value: 7,  label: 'Julio' },   { value: 8,  label: 'Agosto' },
    { value: 9,  label: 'Septiembre' }, { value: 10, label: 'Octubre' },
    { value: 11, label: 'Noviembre' }, { value: 12, label: 'Diciembre' },
  ];

  readonly statusOptions: { value: StatusKey; label: string }[] = [
    { value: 'identificado',    label: 'Identificado' },
    { value: 'otros',           label: 'Otros' },
    { value: 'reclasificado',   label: 'Por conciliar' },
    { value: 'no_identificado', label: 'No identificado' },
  ];

  /** "Otros" solo es seleccionable/visible para banks:config, igual que en el resto de la vista. */
  get statusFilterOptions(): { value: StatusKey; label: string }[] {
    return this.statusOptions.filter(o => o.value !== 'otros' || this.auth.hasPermission('banks:config'));
  }

  /** Nº de columnas de `.banks-table` — un solo lugar que mantener si la tabla gana/pierde columnas. */
  get banksTableColCount(): number {
    if (this.auth.hasRole('cobranza')) return 8;
    return this.showSaldoActualizadoBanksCol ? 10 : 9;
  }

  /** Bancos con tarjeta cargada — dinámico, a diferencia de `bancos` (catálogo fijo solo para importar). */
  get bancosDisponibles(): string[] {
    return Array.from(new Set(this.bankCards.map(c => c.banco))).sort();
  }

  /** Tarjetas tras aplicar los filtros combinables (AND) — de aquí parte la TABLA de bancos. */
  get filteredBankCards(): BankCard[] {
    return this.bankCards.filter(c => {
      if (this.dashboardBanco && c.banco !== this.dashboardBanco) return false;
      if (this.filterStatus && (c.porStatus[this.filterStatus] ?? 0) <= 0) return false;
      return true;
    });
  }

  // Bug real 2026-08-13: dashboardTotals/totalSaldoPendiente sumaban sobre filteredBankCards, que
  // ya excluye bancos con 0 movimientos en filterStatus — filtrar por un estatus hacía desaparecer
  // TAMBIÉN los otros 3 buckets de esos bancos del KPI, aunque la decisión de negocio (2026-07-31)
  // fue que el filtro de Estatus solo decide qué filas se listan, sin recalcular los KPIs. Base
  // separada, sin filterStatus, para que los totales KPI queden estables al filtrar por estatus.
  get bankCardsForKpi(): BankCard[] {
    return this.bankCards.filter(c => {
      if (this.dashboardBanco && c.banco !== this.dashboardBanco) return false;
      return true;
    });
  }

  // 2026-12-02: cardStats() escalaba el desglose a la categoría activa (filterCategoria) cuando
  // había una — el filtro de categoría y "porCategoria" se eliminaron (columna "Categoría"/motor
  // de reglas en desuso con Conciliación Bancaria), así que ahora siempre es el banco completo.
  // Se deja como método (en vez de leer card.porStatus/etc. directo en cada call site) para no
  // tocar los demás lugares que ya lo llaman así.
  cardStats(card: BankCard): {
    porStatus: BankCard['porStatus'];
    saldoPendiente: number; saldoIdentificado: number;
    saldoOtrosSolo: number; saldoReclasificado: number;
  } {
    return {
      porStatus:          card.porStatus,
      saldoPendiente:     card.saldoPendiente,
      saldoIdentificado:  card.saldoIdentificado,
      saldoOtrosSolo:     card.saldoOtrosSolo,
      saldoReclasificado: card.saldoReclasificado,
    };
  }

  get dashboardTotals(): Omit<BankStatusStats, 'years'> {
    const t = {
      no_identificado: 0, identificado: 0, otros: 0, reclasificado: 0,
      dep_no_identificado: 0, dep_identificado: 0, dep_otros: 0, dep_reclasificado: 0,
    };
    for (const c of this.bankCardsForKpi) {
      const s = this.cardStats(c);
      t.no_identificado     += s.porStatus.no_identificado ?? 0;
      t.identificado        += s.porStatus.identificado    ?? 0;
      t.otros               += s.porStatus.otros           ?? 0;
      t.reclasificado       += s.porStatus.reclasificado   ?? 0;
      t.dep_no_identificado += s.saldoPendiente     ?? 0;
      t.dep_identificado    += s.saldoIdentificado  ?? 0;
      t.dep_otros           += s.saldoOtrosSolo     ?? 0;
      t.dep_reclasificado   += s.saldoReclasificado ?? 0;
    }
    return t;
  }

  /** Suma de las 4 categorías del motor de reglas sobre los bancos ya filtrados. */
  get dashboardTotalCount(): number {
    const t = this.dashboardTotals;
    return t.no_identificado + t.identificado + t.otros + t.reclasificado;
  }

  get dashboardTotalAmount(): number {
    const t = this.dashboardTotals;
    return t.dep_no_identificado + t.dep_identificado + t.dep_otros + t.dep_reclasificado;
  }

  /** % de un conteo sobre el total del dashboard (ya filtrado). */
  dashboardPct(count: number): number {
    const total = this.dashboardTotalCount;
    return total > 0 ? (count / total) * 100 : 0;
  }

  get dashboardResolvedPct(): number {
    return this.dashboardPct(this.dashboardTotals.identificado);
  }

  /** Umbral de severidad para el badge "% resuelto": no siempre es una buena noticia. */
  private resolvedTone(pct: number): 'critical' | 'warn' | 'good' {
    if (pct >= 80) return 'good';
    if (pct >= 40) return 'warn';
    return 'critical';
  }

  get dashboardResolvedTone(): 'critical' | 'warn' | 'good' {
    return this.resolvedTone(this.dashboardResolvedPct);
  }

  // ── Colapsar la franja de tarjetas KPI: el resumen (dashboard-head, con el total y el
  // % resuelto) siempre queda visible; lo único que se oculta es .status-cards-row, para
  // que quien solo quiere llegar a la tabla de movimientos no tenga que scrollear más de
  // lo necesario. Preferencia persistida (mismo criterio que STORAGE_KEY del carousel). ──
  private static readonly DASHBOARD_CARDS_COLLAPSED_KEY = 'numo_bank_dashboard_cards_collapsed';

  dashboardCardsCollapsed = this.readDashboardCardsCollapsed();

  toggleDashboardCards(): void {
    this.dashboardCardsCollapsed = !this.dashboardCardsCollapsed;
    try {
      localStorage.setItem(BanksComponent.DASHBOARD_CARDS_COLLAPSED_KEY, String(this.dashboardCardsCollapsed));
    } catch {
      // localStorage puede fallar en modo privado/cuota llena — la preferencia simplemente no persiste.
    }
  }

  private readDashboardCardsCollapsed(): boolean {
    try {
      return localStorage.getItem(BanksComponent.DASHBOARD_CARDS_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  }

  // ── Helpers por fila: distribución de estatus y % resuelto de cada banco ─────

  cardTotalCount(card: BankCard): number {
    const s = this.cardStats(card).porStatus;
    return (s.no_identificado ?? 0) + (s.identificado ?? 0) + (s.otros ?? 0) + (s.reclasificado ?? 0);
  }

  cardStatusPct(card: BankCard, key: StatusKey): number {
    const total = this.cardTotalCount(card);
    return total > 0 ? ((this.cardStats(card).porStatus[key] ?? 0) / total) * 100 : 0;
  }

  cardResolvedPct(card: BankCard): number {
    return this.cardStatusPct(card, 'identificado');
  }

  cardResolvedTone(card: BankCard): 'critical' | 'warn' | 'good' {
    return this.resolvedTone(this.cardResolvedPct(card));
  }

  // ── Chips de filtros activos ──────────────────────────────────────────────────

  filterStatusLabel(key: string): string {
    return this.statusOptions.find(o => o.value === key)?.label ?? key;
  }

  mesLabel(m: number): string {
    return this.MESES.find(x => x.value === m)?.label ?? String(m);
  }

  /** `YYYY-MM-DD` -> `DD/MM/YY`, mismo criterio de formato que `digestText()` en
   *  report-panel.component.ts (invierte los segmentos del ISO, sin librería de fechas). */
  private _fmtFechaCorta(s: string): string {
    const [y, m, d] = s.split('-');
    return `${d}/${m}/${y.slice(2)}`;
  }

  get activeFilterChips(): { key: string; label: string }[] {
    const chips: { key: string; label: string }[] = [];
    if (this.dashboardBanco)      chips.push({ key: 'banco',     label: `Banco: ${this.dashboardBanco}` });
    if (this.filterStatus)        chips.push({ key: 'status',    label: `Estatus: ${this.filterStatusLabel(this.filterStatus)}` });
    if (this.dashboardFechaInicio && this.dashboardFechaFin) {
      chips.push({
        key: 'rango',
        label: `Periodo: ${this._fmtFechaCorta(this.dashboardFechaInicio)}–${this._fmtFechaCorta(this.dashboardFechaFin)}`,
      });
    } else {
      // El chip de rango reemplaza a los de año/mes cuando hay un rango explícito activo
      // (año/mes quedan deshabilitados en ese caso, ver el template) — sin este `else`
      // mostrarían año/mes "fantasma" aunque no estén gobernando la carga real.
      if (this.dashboardYear)  chips.push({ key: 'year',  label: `Año: ${this.dashboardYear}` });
      if (this.dashboardMonth) chips.push({ key: 'month', label: `Mes: ${this.mesLabel(this.dashboardMonth)}` });
    }
    return chips;
  }

  removeFilterChip(key: string): void {
    switch (key) {
      case 'banco':     this.dashboardBanco  = null; break;
      case 'status':    this.filterStatus    = '';   break;
      case 'year':      this.dashboardYear = null; this.dashboardMonth = null; this.loadCards(); break;
      case 'month':     this.dashboardMonth = null; this.loadCards(); break;
      case 'rango':     this.dashboardFechaInicio = ''; this.dashboardFechaFin = ''; this.loadCards(); break;
    }
  }

  hasActiveCardsFilters(): boolean {
    return this.activeFilterChips.length > 0;
  }

  resetCardsFilters(): void {
    this.dashboardBanco  = null;
    this.filterStatus    = '';
    const hadPeriod = this.dashboardYear != null || this.dashboardMonth != null
      || !!(this.dashboardFechaInicio || this.dashboardFechaFin);
    this.dashboardYear  = null;
    this.dashboardMonth = null;
    this.dashboardFechaInicio = '';
    this.dashboardFechaFin    = '';
    if (hadPeriod) this.loadCards();
  }

  onDashboardYearChange(): void {
    if (!this.dashboardYear) this.dashboardMonth = null;
    // Año/mes y el rango de fechas son 2 formas alternativas del mismo filtro de período —
    // nunca deben convivir con valores visibles que se contradigan (2026-09-23, reportado
    // por el usuario: el popover de rango dejaba navegar a otro mes distinto del que ya
    // mostraban los selects, sin que quedara claro cuál mandaba).
    if (this.dashboardFechaInicio || this.dashboardFechaFin) {
      this.dashboardFechaInicio = '';
      this.dashboardFechaFin    = '';
    }
    this.loadCards();
  }

  /** Mismo criterio que onDashboardYearChange() — elegir un mes explícito también gana
   *  sobre un rango de fechas activo. */
  onDashboardMonthChange(): void {
    if (this.dashboardFechaInicio || this.dashboardFechaFin) {
      this.dashboardFechaInicio = '';
      this.dashboardFechaFin    = '';
    }
    this.loadCards();
  }

  /** Rango elegido en `<app-date-range-popover>` — vacío ({fechaInicio:'',fechaFin:''}) al
   *  limpiar, mismo criterio/nombre de evento que bank-cobranza-panel.component.ts. Un rango
   *  real (ambos valores) gana sobre año/mes, así que los vuelve a "Todos los años"/"Todos
   *  los meses" en vez de dejarlos deshabilitados con un valor viejo debajo. Al limpiar el
   *  rango (ambos vacíos) NO se tocan año/mes — el usuario puede querer volver a usarlos. */
  onDashboardRangoChange({ fechaInicio, fechaFin }: { fechaInicio: string; fechaFin: string }): void {
    this.dashboardFechaInicio = fechaInicio;
    this.dashboardFechaFin    = fechaFin;
    if (fechaInicio && fechaFin) {
      this.dashboardYear  = null;
      this.dashboardMonth = null;
    }
    this.loadCards();
  }

  // ── Buscador global de movimientos (dashboard) ───────────────────────────────
  onGlobalSearchInput(): void {
    // Cada término nuevo arranca de nuevo en la página 1 — si no, al pasar de buscar "10000"
    // (con 3 páginas) a "bbva" se podía quedar pidiendo una página 3 que ya no existe.
    this.globalSearchPage = 1;
    this.globalSearch$.next(this.globalSearchTerm);
    if (!this.globalSearchTerm.trim()) {
      this.globalSearchOpen    = false;
      this.globalSearchResults = [];
      this.globalSearchTotal   = 0;
    }
  }

  /** Reabre el dropdown al re-enfocar si ya había resultados cacheados — evita re-consultar. */
  onGlobalSearchFocus(): void {
    if (this.globalSearchTerm.trim() && this.globalSearchResults.length) this.globalSearchOpen = true;
  }

  clearGlobalSearch(): void {
    this.globalSearchTerm      = '';
    this.globalSearchResults   = [];
    // Bug real encontrado al escribir el test de este mismo cambio (2026-12-29): sin resetear
    // esto, el aviso de "resultados truncados" (ver template, compara contra
    // globalSearchResults.length) quedaba mostrando un total viejo con la caja ya vacía.
    this.globalSearchTotal     = 0;
    this.globalSearchPage      = 1;
    this.globalSearchOpen      = false;
    this.globalSearchActiveIdx = -1;
    // Sin este next(''), distinctUntilChanged() se queda con el ÚLTIMO término buscado como
    // "valor anterior" — si la siguiente búsqueda coincide exacto con esa, quedaría bloqueada
    // en silencio (caso de borde, no la causa principal del bug reportado, pero real).
    this.globalSearch$.next('');
  }

  /** Total de páginas del término actual, según el conteo real que ya devuelve el backend. */
  get globalSearchTotalPages(): number {
    return Math.max(1, Math.ceil(this.globalSearchTotal / BanksComponent.GLOBAL_SEARCH_LIMIT));
  }

  /**
   * Pide una página distinta del MISMO término ya buscado. No reusa `globalSearch$` (el Subject
   * del debounce): `distinctUntilChanged()` compara por término, así que pedir la página 2 del
   * mismo término dos veces seguidas quedaría silenciosamente descartado por esa misma guarda.
   */
  goToGlobalSearchPage(page: number): void {
    const term = this.globalSearchTerm.trim();
    if (!term || page < 1 || page > this.globalSearchTotalPages || page === this.globalSearchPage) return;

    this.globalSearchLoading = true;
    this.bankService.list({ search: term, limit: BanksComponent.GLOBAL_SEARCH_LIMIT, page } as BankFilter)
      .pipe(
        catchError(err => {
          console.error('[BanksComponent] buscador global: falló al cambiar de página', err);
          return of({ data: [] as BankMovement[], pagination: { total: this.globalSearchTotal } });
        }),
        takeUntil(this.destroy$),
      )
      .subscribe(res => {
        this.globalSearchLoading   = false;
        this.globalSearchResults   = res.data;
        this.globalSearchTotal     = res.pagination?.total ?? this.globalSearchTotal;
        this.globalSearchPage      = page;
        this.globalSearchActiveIdx = -1;
      });
  }

  /** Navega al banco del movimiento con ese _id ya enfocado — mismo mecanismo que usa OCR. */
  selectGlobalSearchResult(mov: BankMovement): void {
    this.clearGlobalSearch();
    this.openBank(mov.banco, mov._id);
  }

  onGlobalSearchKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') { this.clearGlobalSearch(); return; }
    if (!this.globalSearchOpen || !this.globalSearchResults.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.globalSearchActiveIdx = Math.min(this.globalSearchActiveIdx + 1, this.globalSearchResults.length - 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.globalSearchActiveIdx = Math.max(this.globalSearchActiveIdx - 1, 0);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const mov = this.globalSearchResults[this.globalSearchActiveIdx >= 0 ? this.globalSearchActiveIdx : 0];
      if (mov) this.selectGlobalSearchResult(mov);
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClickGlobalSearch(event: MouseEvent): void {
    if (!this.globalSearchOpen) return;
    if (!(event.target as HTMLElement).closest('.global-search-wrap')) this.globalSearchOpen = false;
  }

  /**
   * Arma (o re-arma) la suscripción del buscador global. Reportado 2026-07-30: "a veces se
   * traba, hay que recargar la vista" — el `catchError` de adentro solo protegía la llamada
   * HTTP; cualquier OTRO error en la cadena (lo que sea, incluso uno que no debería pasar)
   * llegaba sin capturar hasta el `.subscribe()` final, que no tenía callback de error — en
   * RxJS eso mata la suscripción COMPLETA para siempre, sin ningún aviso visible. Después de
   * eso, `globalSearch$.next(...)` seguía "hablando" pero ya no había nadie escuchando: el
   * buscador quedaba mudo hasta recargar la página (única forma de crear una suscripción
   * nueva). Ahora: (1) el proyector de switchMap está envuelto en try/catch, para que ningún
   * throw sincrónico se escape antes de llegar a devolver un Observable; (2) se agregó un
   * callback `error` al `.subscribe()` como última red de seguridad — si AÚN así algo se
   * escapa, se loguea a consola (para poder diagnosticar la causa real la próxima vez que
   * pase) y se re-arma la suscripción llamando a este mismo método de nuevo, en vez de dejar
   * el buscador muerto hasta un F5. `takeUntil(this.destroy$)` sigue intacto en cada rearmado,
   * así que igual se limpia bien si el usuario navega fuera de esta vista.
   */
  private _wireGlobalSearch(): void {
    this.globalSearch$.pipe(
      debounceTime(300),
      distinctUntilChanged(),
      switchMap(term => {
        try {
          const q = term.trim();
          if (!q) return of({ data: [] as BankMovement[], pagination: { total: 0 } });
          this.globalSearchLoading = true;
          return this.bankService.list({ search: q, limit: BanksComponent.GLOBAL_SEARCH_LIMIT, page: this.globalSearchPage } as BankFilter).pipe(
            catchError(err => {
              console.error('[BanksComponent] buscador global: falló la búsqueda HTTP', err);
              return of({ data: [] as BankMovement[], pagination: { total: 0 } });
            }),
          );
        } catch (err) {
          console.error('[BanksComponent] buscador global: error sincrónico armando la búsqueda', err);
          return of({ data: [] as BankMovement[], pagination: { total: 0 } });
        }
      }),
      takeUntil(this.destroy$),
    ).subscribe({
      next: (res) => {
        this.globalSearchLoading  = false;
        this.globalSearchResults  = res.data;
        // Antes se descartaba `pagination.total` y solo quedaban los primeros 8 resultados sin
        // ningún aviso (2026-12-29, bug real reportado por el usuario: un depósito ya
        // identificado, con un monto redondo/común, quedaba enterrado detrás de coincidencias más
        // recientes y parecía "no detectado" aunque el buscador sí lo encontraba).
        this.globalSearchTotal     = res.pagination?.total ?? res.data.length;
        this.globalSearchActiveIdx = -1;
        this.globalSearchOpen     = this.globalSearchTerm.trim().length > 0;
      },
      error: (err) => {
        console.error('[BanksComponent] buscador global: la suscripción murió, re-armando', err);
        this.globalSearchLoading = false;
        this._wireGlobalSearch();
      },
    });
  }

  // ── Movimientos (vista detalle) ─────────────────────────────────────────────
  movements: BankMovement[] = [];
  pagination = { total: 0, page: 1, limit: 50, pages: 0 };
  loading    = false;

  // ── Filtros activos (detalle) ───────────────────────────────────────────────
  activeStatus:       string = '';
  conceptoFilter:         string = '';
  showConceptoFilter      = false;
  showIdentificadoPorFilter  = false;
  availableIdentificadores:  BankIdentificador[] = [];
  selectedIdentificadores:   string[] = [];   // lista de userIds
  identificadoresLoading     = false;
  showCategoriaFilter  = false;
  availableCategorias: (string | null)[] = [];
  selectedCategorias:  string[] = [];   // '__null__' represents null/sin categoría
  categoriasLoading    = false;
  filterForm: FormGroup;
  sortField: SortField = 'fecha';
  sortDir:   SortDir   = 'desc';
  selectedLimit = 50;
  readonly limitOptions = [50, 100, 200, 500];

  // ── Modal de importación ────────────────────────────────────────────────────
  showImportModal     = false;
  downloadingTemplate = false;

  // ── Modal OCR: cargar comprobantes ──────────────────────────────────────────
  showOcrModal = false;

  // Movimiento focalizado desde OCR (filtra la lista para mostrarlo directamente)
  focusedMovId: string | null = null;

  // ── Panel de Reportes ───────────────────────────────────────────────────────
  showReportPanel             = false;
  showTransferenciasCajaPanel = false;
  showNetpayPanel              = false;
  // Conciliación Bancaria contra Estado de Cuenta Real (Fase 6, topic Engram
  // sdd/conciliacion-bancaria-estado-cuenta-real) — mismo patrón show*Panel que los 3
  // sidebars de arriba (Reportes/Transferencias entre cajas/Netpay).
  showConciliacionRealPanel    = false;
  // "Volver a Netpay" (2026-10-07, pedido explícito del usuario): trackea desde qué reporte
  // Netpay se navegó al movimiento actual (ver onVerMovimientoNetpay/volverANetpay) para poder
  // reabrir el panel directo en ESE reporte en vez de la lista. null cuando no se llegó así.
  netpayReporteOrigenId: string | null = null;
  reportFechaInicio           = '';
  reportFechaFin              = '';
  reportFechaAplicacionInicio = '';
  reportFechaAplicacionFin    = '';
  reportFechaImportacionInicio = '';
  reportFechaImportacionFin    = '';
  // Precarga del panel de Reportes con los filtros activos del dashboard "Estatus" —
  // ver exportEstatusView(). null cuando se abre desde el botón genérico de Reportes
  // (.bk-toolbar), que sigue arrancando en blanco como siempre.
  reportPrefill: { banco: string | null; categoria: string | null; status: string } | null = null;

  // ── Badge global "pendientes de ficha" (identificados por transferencia entre cajas
  // sin el comprobante físico cargado) — cuenta los 4 bancos, no solo el filtro/banco
  // activo. Se carga una vez al iniciar y se refresca por socket SIEMPRE, panel abierto
  // o cerrado, a diferencia de otras bandejas de este componente que solo recargan si
  // están visibles (ver "Reversiones CxC" en admin-ops-panel.component.ts).
  fichaPendienteTotal        = 0;
  fichaPendienteMovs: BankMovement[] = [];
  mostrarFichaPendientePanel = false;
  // Pedido explícito del usuario 2026-09-08: al elegir "Cargar Ficha" desde la bandeja
  // de pendientes, el panel debía ocultarse para dejar foco en el modal ERP, y volver a
  // abrirse solo al terminar (cerrar o guardar) para seguir con el resto de la cola —
  // antes el panel se quedaba abierto detrás del modal todo el tiempo. Esta bandera
  // distingue ESE origen puntual de cualquier otro llamado a openErpModal() (fila de la
  // tabla, badge, transferencias-caja-panel), que NO deben reabrir este panel.
  private _erpModalDesdeFichaPendiente = false;

  // Mismo patrón que _erpModalDesdeFichaPendiente, para el panel "Transferencias entre
  // cajas" (2026-09-14): el modal ERP tiene z-index MENOR que el panel lateral, así que
  // sin ocultar el panel al abrir el modal, éste se abría literalmente detrás — no un
  // problema de transición lenta, el modal quedaba inalcanzable hasta cerrar el panel a mano.
  private _erpModalDesdeTransferenciasCaja = false;

  // ── Exportar Excel ──────────────────────────────────────────────────────────
  exportingExcel = false;

  // ── Toast de número de autorización ─────────────────────────────────────────
  authToast: { folio: string } | null = null;
  private _authToastTimer: ReturnType<typeof setTimeout> | null = null;

  private showAuthToast(folio: string | null): void {
    if (!folio) return;
    if (this._authToastTimer) clearTimeout(this._authToastTimer);
    this.authToast = { folio };
    this._authToastTimer = setTimeout(() => { this.authToast = null; }, 4500);
  }

  dismissAuthToast(): void {
    if (this._authToastTimer) clearTimeout(this._authToastTimer);
    this.authToast = null;
  }

  // ── Modal de cuenta contable ────────────────────────────────────────────────
  showCuentaModal  = false;
  cuentaModalCard: BankCard | null = null;

  // ── Modal edición de movimiento ──────────────────────────────────────────────
  showEditModal            = false;
  editModalMovement: BankMovement | null = null;

  // ── Modal IDs ERP ────────────────────────────────────────────────────────────
  showErpModal           = false;
  erpModalMovement: BankMovement | null = null;
  // ID del movimiento cuyo dropdown de detalle CxC está abierto en la tabla
  erpDetailMovId: string | null = null;
  erpDetailPos:   { top: number; left: number } | null = null;

  @ViewChild('erpModal') erpModalRef?: ErpModalComponent;
  @ViewChild('cobroPanel') cobroPanelRef?: CobroPanelComponent;

  // ── Eliminación masiva (solo admin) ─────────────────────────────────────────
  deleteMode         = false;
  selectedForDelete  = new Set<string>();
  showDeleteConfirm  = false;
  deleting           = false;
  deleteError: string | null = null;

  toggleDeleteMode(): void {
    this.deleteMode = !this.deleteMode;
    this.selectedForDelete.clear();
    this.showDeleteConfirm = false;
    this.deleteError       = null;
    if (this.deleteMode) { this.reclasifyMode = false; this.selectedForReclasify.clear(); }
  }

  toggleDeleteSelect(id: string): void {
    if (this.selectedForDelete.has(id)) {
      this.selectedForDelete.delete(id);
    } else {
      this.selectedForDelete.add(id);
    }
  }

  isSelectedForDelete(id: string): boolean {
    return this.selectedForDelete.has(id);
  }

  get allPageSelectedForDelete(): boolean {
    return this.movements.length > 0 && this.movements.every(m => this.selectedForDelete.has(m._id));
  }

  toggleSelectAllForDelete(): void {
    if (this.allPageSelectedForDelete) {
      this.movements.forEach(m => this.selectedForDelete.delete(m._id));
    } else {
      this.movements.forEach(m => this.selectedForDelete.add(m._id));
    }
  }

  confirmDeleteMovements(): void {
    const ids = [...this.selectedForDelete];
    if (ids.length === 0) return;
    this.deleting    = true;
    this.deleteError = null;
    this.bankService.deleteMovements(ids)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: () => {
          this.deleting         = false;
          this.showDeleteConfirm = false;
          this.deleteMode        = false;
          this.selectedForDelete.clear();
          this.loadMovements(1);
        },
        error: () => {
          this.deleting    = false;
          this.deleteError = 'Error al eliminar. Intenta de nuevo.';
        },
      });
  }

  // ── Reclasificación masiva (solo admin) ──────────────────────────────────────
  reclasifyMode         = false;
  selectedForReclasify  = new Set<string>();
  showReclasifyConfirm  = false;

  inlineReclasifyId:     string | null                        = null;
  inlineCatPos:          { top: number; left: number } | null = null;
  inlineReclasifySaving: boolean                              = false;
  inlineReclasifyError:  string | null                        = null;

  toggleReclasifyMode(): void {
    this.reclasifyMode = !this.reclasifyMode;
    this.selectedForReclasify.clear();
    this.showReclasifyConfirm = false;
    if (this.reclasifyMode) { this.deleteMode = false; this.selectedForDelete.clear(); }
  }

  canReclasify(m: BankMovement): boolean {
    return m.status !== 'identificado';
  }

  toggleReclasifySelect(id: string): void {
    const m = this.movements.find(mv => mv._id === id);
    if (!m || !this.canReclasify(m)) return;
    if (this.selectedForReclasify.has(id)) {
      this.selectedForReclasify.delete(id);
    } else {
      this.selectedForReclasify.add(id);
    }
  }

  isSelectedForReclasify(id: string): boolean {
    return this.selectedForReclasify.has(id);
  }

  get selectedForReclasifyIds(): string[] {
    return [...this.selectedForReclasify];
  }

  get allPageSelectedForReclasify(): boolean {
    const elegibles = this.movements.filter(m => this.canReclasify(m));
    return elegibles.length > 0 && elegibles.every(m => this.selectedForReclasify.has(m._id));
  }

  toggleSelectAllForReclasify(): void {
    const elegibles = this.movements.filter(m => this.canReclasify(m));
    if (elegibles.every(m => this.selectedForReclasify.has(m._id))) {
      elegibles.forEach(m => this.selectedForReclasify.delete(m._id));
    } else {
      elegibles.forEach(m => this.selectedForReclasify.add(m._id));
    }
  }

  onBulkReclasifySaved(result: { mode: 'status' | 'categoria'; count: number }): void {
    this.showReclasifyConfirm = false;
    this.reclasifyMode        = false;
    this.selectedForReclasify.clear();
    this.loadMovements(1);
  }

  // ── Modal saldo inicial ──────────────────────────────────────────────────────
  showSaldoInicialModal = false;

  get showSaldoCol(): boolean {
    return this.activeCard?.saldoInicial != null;
  }

  openSaldoInicialModal(): void { this.showSaldoInicialModal = true; }
  closeSaldoInicialModal(): void { this.showSaldoInicialModal = false; }

  onSaldoInicialSaved(res: { saldoInicial: number; saldoInicialFechaCorte: string | null }): void {
    const card = this.bankCards.find(c => c.banco === this.activeBanco);
    if (card) {
      card.saldoInicial           = res.saldoInicial;
      card.saldoInicialFechaCorte = res.saldoInicialFechaCorte;
    }
    this.showSaldoInicialModal = false;
    this.loadMovements(this.pagination.page);
  }

  // ── Panel de reglas de categorización ────────────────────────────────────────
  showRulesPanel = false;

  private isoFirstDay(year: number, month: number): string {
    const mm = String(month).padStart(2, '0');
    return `${year}-${mm}-01T00:00:00Z`;
  }

  private isoLastDay(year: number, month: number): string {
    const lastDay = new Date(year, month, 0).getDate();
    const mm      = String(month).padStart(2, '0');
    const dd      = String(lastDay).padStart(2, '0');
    return `${year}-${mm}-${dd}T23:59:59Z`;
  }

  // ── Catálogos ───────────────────────────────────────────────────────────────
  readonly bancos = ['BBVA', 'Banamex', 'Santander', 'Azteca'];

  readonly bancoAccent: Record<string, string> = {
    BBVA:      '#004B93',
    Banamex:   '#B22222',
    Santander: '#EC0000',
    Azteca:    '#E65A00',
  };

  readonly bancoLight: Record<string, string> = {
    BBVA:      '#EBF2FA',
    Banamex:   '#FDF0F0',
    Santander: '#FFF0F0',
    Azteca:    '#FFF3EB',
  };

  /** Bancos fuera de `bancoAccent`/`bancoLight` (hay 15 soportados en total) caen a un tono neutro. */
  bancoPillBg(banco: string):    string { return this.bancoLight[banco]  ?? 'var(--gray-100)'; }
  bancoPillColor(banco: string): string { return this.bancoAccent[banco] ?? 'var(--gray-600)'; }

  readonly categoriaColors: Record<string, { bg: string; color: string }> = {
    'Transferencia':     { bg: '#ede9fe', color: '#6d28d9' },
    'Nómina':            { bg: '#dbeafe', color: '#1d4ed8' },
    'Depósito efectivo': { bg: '#dcfce7', color: '#15803d' },
    'Cheque':            { bg: '#fef9c3', color: '#92400e' },
    'Retiro ATM':        { bg: '#fee2e2', color: '#b91c1c' },
    'Cargo bancario':    { bg: '#f1f5f9', color: '#475569' },
    'Pago de servicio':  { bg: '#f0fdfa', color: '#0f766e' },
    'Cobro tarjeta':     { bg: '#fff7ed', color: '#c2410c' },
    'Traspaso':          { bg: '#faf5ff', color: '#7e22ce' },
  };

  private destroy$        = new Subject<void>();
  private loadTrigger$    = new Subject<BankFilter>();
  private conceptoFilter$ = new Subject<string>();
  private cardsLoadTrigger$ = new Subject<void>();

  // ── "Volver" desde una navegación puntual (ej. desde "ver movimientos" de una
  // póliza de Traspasos o de Compensaciones/Intereses, ver
  // poliza-traspasos.component.ts#irABanco / poliza-compensaciones-intereses...
  // component.ts#irABanco) — vía queryParams `volverA`/`volverPolizaId`, no un
  // `location.back()` genérico (el usuario puede haber navegado con varios pasos
  // intermedios). `VOLVER_A_RUTA`/`VOLVER_A_LABEL` mapean cada origen soportado.
  volverA:         string | null = null;
  volverPolizaId:  string | null = null;

  private readonly VOLVER_A_RUTA: Record<string, string> = {
    'traspasos':               '/polizas/traspasos-cp',
    'compensaciones-intereses': '/polizas/compensaciones-intereses',
  };
  private readonly VOLVER_A_LABEL: Record<string, string> = {
    'traspasos':               'Movimiento de una póliza de Traspasos',
    'compensaciones-intereses': 'Movimiento de una póliza de Compensaciones/Intereses',
  };

  get volverALabel(): string {
    return this.volverA ? (this.VOLVER_A_LABEL[this.volverA] ?? 'Resultado de comprobante OCR') : '';
  }

  constructor(
    private bankService:   BankService,
    private fb:            FormBuilder,
    public  auth:          AuthService,
    private socketService: SocketService,
    private cdr:           ChangeDetectorRef,
    private route:         ActivatedRoute,
    private router:        Router,
  ) {
    this.filterForm = this.fb.group({
      search:      [''],
      tipo:        [''],
      fechaInicio: [''],
      fechaFin:    [''],
    });
  }

  // ── Getters ─────────────────────────────────────────────────────────────────

  get activeCard(): BankCard | null {
    if (!this.activeBanco) return null;
    return this.bankCards.find(c => c.banco === this.activeBanco) ?? null;
  }

  /** Suma sobre los bancos ya filtrados, para que el pie de la tabla siempre coincida con lo visible. */
  get totalSaldoPendiente(): number {
    return this.bankCardsForKpi.reduce((sum, c) => sum + (this.cardStats(c).saldoPendiente ?? 0), 0);
  }

  // ── Visibilidad de columnas (se ocultan cuando el filtro las hace redundantes) ─
  get showDepositoCol(): boolean { return this.filterForm.get('tipo')!.value !== 'retiro'; }
  get showRetiroCol():   boolean {
    return this.filterForm.get('tipo')!.value !== 'deposito' && !this.auth.hasRole('cobranza');
  }
  get showSaldoActualizadoCol(): boolean {
    return !this.auth.hasRole('cobranza');
  }
  get showStatusCol():   boolean { return !this.activeStatus; }
  get showIdentificadoPorCol(): boolean { return true; }

  // ── Ciclo de vida ───────────────────────────────────────────────────────────

  ngOnInit(): void {
    this.loadTrigger$.pipe(
      switchMap(filters => this.bankService.list(filters)),
      takeUntil(this.destroy$),
    ).subscribe({
      next: (res) => {
        this.movements  = res.data;
        this.pagination = res.pagination;
        this.loading    = false;
      },
      error: () => { this.loading = false; },
    });

    // switchMap cancela la carga anterior si el usuario cambia año/mes rápido — sin esto,
    // una respuesta vieja podía llegar después de una nueva y sobreescribirla (condición de carrera).
    // Rango explícito gana sobre year/month (mismo criterio de precedencia que el backend,
    // bank.service.js#getCards()) — por prolijidad no se manda year/month si hay rango activo,
    // aunque el backend los ignoraría igual.
    this.cardsLoadTrigger$.pipe(
      switchMap(() => {
        const rangoActivo = this.dashboardFechaInicio && this.dashboardFechaFin;
        return this.bankService.cards(
          rangoActivo ? null : this.dashboardYear, rangoActivo ? null : this.dashboardMonth,
          this.dashboardFechaInicio || undefined, this.dashboardFechaFin || undefined,
        );
      }),
      takeUntil(this.destroy$),
    ).subscribe({
      next: (cards) => {
        this.bankCards    = cards;
        this.cardsLoading = false;
      },
      error: () => { this.cardsLoading = false; },
    });

    this.loadCards();

    // Buscador global de movimientos (dashboard): debounce + switchMap cancela la búsqueda
    // anterior si el usuario sigue tecleando — mismo patrón que el buscador de la vista
    // detalle (línea de abajo). limit:8 mantiene el dropdown corto y legible; sin `banco`
    // busca en TODOS los bancos, reusando el scoring que ya prioriza importe en el backend.
    this._wireGlobalSearch();

    this.filterForm.get('search')!.valueChanges.pipe(
      debounceTime(400),
      distinctUntilChanged(),
      takeUntil(this.destroy$),
    ).subscribe(() => this.loadMovements(1));

    this.conceptoFilter$.pipe(
      debounceTime(400),
      distinctUntilChanged(),
      takeUntil(this.destroy$),
    ).subscribe(() => this.loadMovements(1));

    merge(
      this.filterForm.get('tipo')!.valueChanges,
      this.filterForm.get('fechaInicio')!.valueChanges,
      this.filterForm.get('fechaFin')!.valueChanges,
    ).pipe(
      debounceTime(0),
      takeUntil(this.destroy$),
    ).subscribe(() => this.loadMovements(1));

    // ── Sockets: actualizaciones en tiempo real ──────────────────────────────
    this.socketService.movementUpdated$.pipe(takeUntil(this.destroy$)).subscribe(updated => {
      const idx = this.movements.findIndex(m => m._id === updated._id);
      if (idx !== -1) {
        // Si la regla ahora oculta este movimiento para mi rol (y no soy admin), sacarlo
        // de la vista en tiempo real — sin este chequeo la fila queda mergeada in-place
        // y solo un refresh completo vuelve a aplicar el filtro de ocultoRoles del backend.
        const ocultoParaMi = !!updated.ocultoRoles?.includes(this.auth.currentUser.role)
          && !this.auth.hasPermission('banks:admin');
        if (ocultoParaMi) {
          this.movements = this.movements.filter(m => m._id !== updated._id);
          return;
        }

        const prev = this.movements[idx];
        this.movements[idx] = { ...prev, ...updated } as unknown as BankMovement;
        this.movements = [...this.movements];
        if (updated.status === 'identificado' && prev.status !== 'identificado') {
          this.showAuthToast(this.movements[idx].folio);
        }
      }
      // Si el modal de ERP está abierto con este movimiento, actualizar sus datos también
      if (this.erpModalMovement?._id === updated._id) {
        this.erpModalMovement = { ...this.erpModalMovement, ...updated } as unknown as BankMovement;
      }
    });

    // Badge global "Pendientes de ficha" — cuenta los 4 bancos (no solo el filtro/banco
    // activo). Carga inicial una sola vez, y se refresca por socket SIEMPRE (panel abierto
    // o cerrado): a diferencia de "Reversiones CxC" (admin-ops-panel.component.ts), que
    // solo recarga si su bandeja está visible, este badge tiene que estar vivo siempre.
    if (this.auth.hasPermission('banks:ficha')) {
      this._cargarFichaPendiente();
      this.socketService.fichaPendienteChanged$.pipe(takeUntil(this.destroy$)).subscribe(() => {
        this._cargarFichaPendiente();
      });
    }

    // Deep-link puntual: llegada desde "ver movimientos" de una póliza de
    // Traspasos (ver poliza-traspasos.component.ts#irABanco) con el banco y
    // movimiento ya resueltos — abre directo el detalle enfocado.
    const qp = this.route.snapshot.queryParamMap;
    const banco = qp.get('banco');
    const movId = qp.get('movId');
    if (banco && movId) {
      this.volverA        = qp.get('volverA');
      this.volverPolizaId = qp.get('volverPolizaId');
      this.openBank(banco, movId);
      this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  /** Vuelve específicamente a la póliza que se estaba consultando antes de navegar
   *  acá (no un `location.back()` genérico) — ver `volverA`/`volverPolizaId`. */
  volver(): void {
    const ruta = this.volverA ? this.VOLVER_A_RUTA[this.volverA] : null;
    if (ruta && this.volverPolizaId) {
      this.router.navigate([ruta], { queryParams: { openPoliza: this.volverPolizaId } });
    }
  }

  ngAfterViewInit(): void {
    // @ViewChild('erpModal') erpModalRef comienza undefined y resuelve aquí.
    // detectChanges evita NG0100 en el binding [erpModal]="erpModalRef".
    this.cdr.detectChanges();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this._authToastTimer) clearTimeout(this._authToastTimer);
  }

  // ── Navegación ──────────────────────────────────────────────────────────────

  openBank(banco: string, focusedMovId?: string): void {
    if (this.activeBanco && this.activeBanco !== banco) {
      this.socketService.leaveBanco(this.activeBanco);
    }
    this.activeBanco        = banco;
    this.view               = 'detail';
    this.activeStatus       = '';
    this.conceptoFilter              = '';
    this.selectedIdentificadores     = [];
    this.availableIdentificadores    = [];
    this.selectedCategorias          = [];
    this.availableCategorias         = [];
    this.showConceptoFilter          = false;
    this.showIdentificadoPorFilter   = false;
    this.showCategoriaFilter         = false;
    this.showRulesPanel      = false;
    this.focusedMovId        = focusedMovId ?? null;
    this.filterForm.reset({ search: '', tipo: '', fechaInicio: '', fechaFin: '' });
    this.socketService.joinBanco(banco);
    this.loadMovements(1);
  }

  goBack(): void {
    if (this.activeBanco) this.socketService.leaveBanco(this.activeBanco);
    this.view         = 'cards';
    this.activeBanco  = null;
    this.movements    = [];
    this.focusedMovId = null;
  }

  clearFocusedMovement(): void {
    this.focusedMovId = null;
    this.loadMovements(1);
  }

  // ── Carga de datos ──────────────────────────────────────────────────────────

  loadCards(): void {
    this.cardsLoading = true;
    this.cardsLoadTrigger$.next();
    // El catálogo de años no depende del año/mes activos, pero SÍ del banco — se trae una sola
    // vez mientras no haya banco filtrado; onBancoFilterChange() lo vuelve a pedir si cambia.
    if (this.availableYears.length === 0) this.loadAvailableYears();
  }

  /** Puebla el filtro de año, acotado al banco activo (si hay uno) para no ofrecer años sin
   *  datos para ese banco. Endpoint liviano — 2026-07-31, ver bank.service.ts#years(). */
  private loadAvailableYears(): void {
    this.bankService.years(this.dashboardBanco).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => { this.availableYears = res.years; },
      error: () => {},
    });
  }

  /** El filtro de banco es client-side (no recarga las tarjetas) — pero sí debe refrescar el
   *  combo de años (acotarlo al banco). */
  onBancoFilterChange(): void {
    this.loadAvailableYears();
  }

  loadMovements(page = 1): void {
    this.loading = true;
    const { search, tipo, fechaInicio, fechaFin } = this.filterForm.value;

    const filters: BankFilter = {
      page,
      limit:       this.selectedLimit,
      banco:       this.activeBanco     || undefined,
      search:      search               || undefined,
      tipo:        tipo                 || undefined,
      fechaInicio: fechaInicio          || undefined,
      fechaFin:    fechaFin             || undefined,
      status:      this.activeStatus    || undefined,
      concepto:         this.conceptoFilter              || undefined,
      identificadoPor:  this.selectedIdentificadores.length ? this.selectedIdentificadores.join(',') : undefined,
      categorias:       this.selectedCategorias.length ? this.selectedCategorias.join(',') : undefined,
      sortBy:      this.sortField,
      sortDir:     this.sortDir,
      movId:       this.focusedMovId    || undefined,
    };

    this.loadTrigger$.next(filters);
  }

  // ── Filtros ─────────────────────────────────────────────────────────────────

  hasActiveFilters(): boolean {
    const v = this.filterForm.value;
    return !!(v.search || v.tipo || v.fechaInicio || v.fechaFin
              || this.activeStatus || this.conceptoFilter || this.selectedIdentificadores.length || this.selectedCategorias.length);
  }

  clearFilters(): void {
    this.activeStatus              = '';
    this.conceptoFilter            = '';
    this.selectedIdentificadores   = [];
    this.selectedCategorias        = [];
    this.filterForm.reset({ search: '', tipo: '', fechaInicio: '', fechaFin: '' });
    this.conceptoFilter$.next('');
  }

  onConceptoFilterChange(): void {
    this.conceptoFilter$.next(this.conceptoFilter);
  }

  openIdentificadorFilter(): void {
    this.showIdentificadoPorFilter = !this.showIdentificadoPorFilter;
    if (this.showIdentificadoPorFilter && this.availableIdentificadores.length === 0) {
      this.loadAvailableIdentificadores();
    }
  }

  loadAvailableIdentificadores(): void {
    if (!this.activeBanco) return;
    this.identificadoresLoading = true;
    this.bankService.listIdentificadores(this.activeBanco).pipe(takeUntil(this.destroy$)).subscribe({
      next: (ids) => { this.availableIdentificadores = ids; this.identificadoresLoading = false; },
      error: ()   => { this.identificadoresLoading = false; },
    });
  }

  isIdentificadorSelected(userId: string): boolean {
    return this.selectedIdentificadores.includes(userId);
  }

  toggleIdentificador(userId: string): void {
    const idx = this.selectedIdentificadores.indexOf(userId);
    if (idx >= 0) {
      this.selectedIdentificadores.splice(idx, 1);
    } else {
      this.selectedIdentificadores.push(userId);
    }
    this.loadMovements(1);
  }

  clearIdentificadorFilter(): void {
    this.selectedIdentificadores = [];
    this.loadMovements(1);
  }

  get allIdentificadoresSelected(): boolean {
    return this.selectedIdentificadores.length === 0;
  }

  openCategoriaFilter(): void {
    this.showCategoriaFilter = !this.showCategoriaFilter;
    if (this.showCategoriaFilter && this.availableCategorias.length === 0) {
      this.loadAvailableCategorias();
    }
  }

  loadAvailableCategorias(): void {
    if (!this.activeBanco) return;
    this.categoriasLoading = true;
    this.bankService.listCategories(this.activeBanco).pipe(takeUntil(this.destroy$)).subscribe({
      next: (cats) => { this.availableCategorias = cats; this.categoriasLoading = false; },
      error: ()    => { this.categoriasLoading = false; },
    });
  }

  isCategoriaSelected(cat: string | null): boolean {
    return this.selectedCategorias.includes(cat === null ? '__null__' : cat);
  }

  toggleCategoria(cat: string | null): void {
    const key = cat === null ? '__null__' : cat;
    const idx = this.selectedCategorias.indexOf(key);
    if (idx >= 0) {
      this.selectedCategorias.splice(idx, 1);
    } else {
      this.selectedCategorias.push(key);
    }
    this.loadMovements(1);
  }

  clearCategoriaFilter(): void {
    this.selectedCategorias = [];
    this.loadMovements(1);
  }

  get allCategoriaSelected(): boolean {
    return this.selectedCategorias.length === 0;
  }

  // ── Ordenamiento ────────────────────────────────────────────────────────────

  sort(field: SortField): void {
    this.sortDir   = this.sortField === field && this.sortDir === 'asc' ? 'desc' : 'asc';
    this.sortField = field;
    this.loadMovements(1);
  }

  sortIcon(field: SortField): string {
    if (this.sortField !== field) return '↕';
    return this.sortDir === 'asc' ? '↑' : '↓';
  }

  isActiveSort(f: SortField): boolean { return this.sortField === f; }

  // ── Recencia ────────────────────────────────────────────────────────────────

  formatRecency(dateStr: string | null): string {
    if (!dateStr) return 'Sin datos';
    const d    = new Date(dateStr);
    const now  = new Date();
    const diff = Math.floor((now.getTime() - d.getTime()) / 86400000);
    if (diff === 0) {
      const hh = d.getHours().toString().padStart(2, '0');
      const mm = d.getMinutes().toString().padStart(2, '0');
      return `Hoy, ${hh}:${mm}`;
    }
    if (diff === 1) return 'Ayer';
    if (diff < 7)  return `Hace ${diff} días`;
    if (diff < 30) return `Hace ${Math.floor(diff / 7)} sem.`;
    return `Hace ${Math.floor(diff / 30)} mes${Math.floor(diff / 30) > 1 ? 'es' : ''}`;
  }

  recencyClass(dateStr: string | null): string {
    if (!dateStr) return 'dot-gray';
    const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
    if (diff === 0) return 'dot-green';
    if (diff < 7)  return 'dot-amber';
    return 'dot-gray';
  }


  // ── Modal de importación ────────────────────────────────────────────────────

  openImportModal(): void { this.showImportModal = true; }
  closeImportModal(): void { this.showImportModal = false; }

  downloadTemplate(): void {
    if (this.downloadingTemplate) return;
    this.downloadingTemplate = true;
    this.bankService.downloadTemplate().pipe(takeUntil(this.destroy$)).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a   = document.createElement('a');
        a.href = url; a.download = 'plantilla-bancos.xlsx'; a.click();
        URL.revokeObjectURL(url);
        this.downloadingTemplate = false;
      },
      error: () => { this.downloadingTemplate = false; },
    });
  }

  onImportComplete(): void {
    this.loadCards();
    if (this.view === 'detail') this.loadMovements(1);
  }

  // ── Modal OCR ────────────────────────────────────────────────────────────────

  openOcrModal(): void { this.showOcrModal = true; }
  closeOcrModal(): void { this.showOcrModal = false; }

  onCandidateSelected(e: { banco: string; movId: string }): void {
    this.showOcrModal = false;
    if (this.view === 'detail' && this.activeBanco === e.banco) {
      this.focusedMovId = e.movId;
      this.loadMovements(1);
    } else {
      this.openBank(e.banco, e.movId);
    }
  }



  // ── Modal de cuenta contable ────────────────────────────────────────────────

  openCuentaModal(card: BankCard, event: Event): void {
    event.stopPropagation();
    this.cuentaModalCard = card;
    this.showCuentaModal = true;
  }

  closeCuentaModal(): void {
    this.showCuentaModal = false;
    this.cuentaModalCard = null;
  }

  onBancoConfigSaved(cfg: { cuentaContable: string | null; numeroCuenta: string | null }): void {
    const card = this.bankCards.find(c => c.banco === this.cuentaModalCard!.banco);
    if (card) {
      card.cuentaContable = cfg.cuentaContable;
      card.numeroCuenta   = cfg.numeroCuenta;
    }
    this.showCuentaModal = false;
    this.cuentaModalCard = null;
  }

  // ── Modal UUID CFDI ─────────────────────────────────────────────────────────

  // ── Edición de movimiento ─────────────────────────────────────────────────

  openEditModal(mov: BankMovement, event: Event): void {
    event.stopPropagation();
    this.closeInlineReclasify();
    this.editModalMovement = mov;
    this.showEditModal     = true;
  }

  closeEditModal(): void {
    this.showEditModal     = false;
    this.editModalMovement = null;
  }

  onMovementSaved(updated: BankMovement): void {
    const idx = this.movements.findIndex(m => m._id === updated._id);
    if (idx !== -1) {
      const { _id, banco, ...fields } = updated;
      this.movements[idx] = { ...this.movements[idx], ...fields } as BankMovement;
    }
    this.showEditModal     = false;
    this.editModalMovement = null;
  }

  openInlineReclasify(mov: BankMovement, event: Event): void {
    event.stopPropagation();
    if (this.inlineReclasifyId === mov._id) { this.closeInlineReclasify(); return; }
    const rect             = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.inlineCatPos      = { top: rect.bottom + 4, left: rect.left };
    this.inlineReclasifyId = mov._id;
    this.inlineReclasifyError  = null;
    this.inlineReclasifySaving = false;
    if (this.availableCategorias.length === 0) this.loadAvailableCategorias();
  }

  closeInlineReclasify(): void {
    if (this.inlineReclasifySaving) return;
    this.inlineReclasifyId    = null;
    this.inlineCatPos         = null;
    this.inlineReclasifyError = null;
  }

  saveInlineReclasify(mov: BankMovement, value: string | null): void {
    if (this.inlineReclasifySaving) return;
    if (value === (mov.categoria ?? null)) { this.closeInlineReclasify(); return; }

    this.inlineReclasifySaving = true;
    this.inlineReclasifyError  = null;
    this.bankService.updateCategoria(mov._id, value)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (result) => {
          const idx = this.movements.findIndex(m => m._id === mov._id);
          if (idx !== -1) {
            this.movements[idx] = { ...this.movements[idx], categoria: result.categoria, status: result.status };
          }
          this.inlineReclasifySaving = false;
          this.closeInlineReclasify();
        },
        error: (err) => {
          this.inlineReclasifyError  = err?.error?.error ?? 'Error al guardar';
          this.inlineReclasifySaving = false;
        },
      });
  }

  // ── IDs ERP ─────────────────────────────────────────────────────────────────

  // `event` es opcional: el botón de aviso por fila lo pasa siempre (stopPropagation
  // evita disparar el click de la fila), pero el panel "Pendientes de ficha" solo emite
  // el movimiento (@Output() abrirFicha = EventEmitter<BankMovement>), sin evento nativo.
  openErpModal(mov: BankMovement, event?: Event): void {
    event?.stopPropagation();
    if (this.isLockedByOther(mov)) return;
    this.erpModalMovement = mov;
    this.showErpModal     = true;
    // Child ErpModalComponent initializes itself via ngOnInit
  }

  // Desde el panel "Pendientes de ficha" (2026-09-08, pedido explícito del usuario):
  // oculta ESE panel al abrir el modal ERP, para que el usuario se enfoque en cargar
  // la ficha/comprobante de este movimiento puntual sin la bandeja compitiendo por
  // atención detrás. Vuelve a mostrarse sola al cerrar/guardar (ver onErpModalClosed/
  // onErpSaved) para seguir con el resto de la cola de pendientes.
  onAbrirFichaDesdePendientes(mov: BankMovement): void {
    this.mostrarFichaPendientePanel   = false;
    this._erpModalDesdeFichaPendiente = true;
    this.openErpModal(mov);
  }

  private _reabrirFichaPendienteSiAplica(): void {
    if (!this._erpModalDesdeFichaPendiente) return;
    this._erpModalDesdeFichaPendiente = false;
    this.mostrarFichaPendientePanel   = true;
  }

  // Desde el panel "Transferencias entre cajas" (prompt post-confirmación "¿Cargar la
  // ficha ahora?"): mismo motivo/patrón que onAbrirFichaDesdePendientes.
  onAbrirFichaDesdeTransferencias(mov: BankMovement): void {
    this.showTransferenciasCajaPanel      = false;
    this._erpModalDesdeTransferenciasCaja = true;
    this.openErpModal(mov);
  }

  private _reabrirTransferenciasCajaSiAplica(): void {
    if (!this._erpModalDesdeTransferenciasCaja) return;
    this._erpModalDesdeTransferenciasCaja = false;
    this.showTransferenciasCajaPanel      = true;
  }

  onErpModalClosed(): void {
    this.showErpModal     = false;
    this.erpModalMovement = null;
    this._reabrirFichaPendienteSiAplica();
    this._reabrirTransferenciasCajaSiAplica();
  }

  onErpSaved(e: { folio: string; hasErpIds: boolean }): void {
    this.loadCards();
    if (e.hasErpIds) this.showAuthToast(e.folio);
    this.showErpModal     = false;
    this.erpModalMovement = null;
    this._reabrirFichaPendienteSiAplica();
    this._reabrirTransferenciasCajaSiAplica();
  }

  onErpCloseCobroPanel(): void {
    this.cobroPanelRef?.closePanel();
  }

  onErpMovementUpdated(mov: BankMovement): void {
    this.erpModalMovement = mov;
    const idx = this.movements.findIndex(m => m._id === mov._id);
    if (idx !== -1) this.movements[idx] = { ...this.movements[idx], ...mov };
  }

  removeErpId(mov: BankMovement, erpId: string, event: Event): void {
    event.stopPropagation();
    if (this.isLockedByOther(mov)) return;
    this.bankService.removeErpId(mov._id, erpId).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        mov.erpIds          = res.erpIds;
        mov.erpLinks        = res.erpLinks;
        mov.historialVinculacion = res.historialVinculacion;
        mov.saldoErp        = res.saldoErp;
        mov.uuidXML         = res.uuidXML;
        mov.status          = res.status;
        mov.identificadoPor = res.identificadoPor ?? [];
        this.loadCards();
      },
    });
  }

  erpDiferencia(m: BankMovement): number | null {
    const tieneVinculos = !!m.erpLinks?.length || !!m.fichaEfectivoLinks?.length;
    if (m.saldoErp == null || !tieneVinculos) return null;
    return (m.deposito ?? m.retiro ?? 0) - m.saldoErp;
  }

  // Única fuente de verdad para "¿el saldo ERP cuadra con el depósito?" —
  // usada tanto para bloquear el renglón como para el pill de estado.
  erpCuadra(m: BankMovement): boolean {
    const dif = this.erpDiferencia(m);
    return dif !== null && Math.abs(dif) <= 1.0;
  }

  // 2026-08-20 (pedido explícito del usuario, ajustado el mismo día): cuando
  // la CxC vinculada EXCEDE al depósito más allá de la tolerancia de
  // centavos ($1) — un pago parcial real, no un simple redondeo — la columna
  // Diferencia se muestra como "identificado" (ícono + 0.00) en vez del
  // número real, porque algunos usuarios no entendían por qué había
  // "diferencia" ahí. A PROPÓSITO NO cubre la zona de tolerancia
  // (-1.0 <= dif <= 1.0, la misma de erpCuadra()): un caso como depósito 627
  // / CxC 626.43 (dif 0.57, diferencia real a centavos) SÍ debe seguir
  // mostrando el monto real en verde — el usuario pidió explícitamente que
  // esos casos NO lleven el ícono, ya se entienden como identificados sin él.
  // Solo el depósito excediendo la CxC (dif > 1.0) sigue con el monto real
  // en ámbar (dif-pos), igual que siempre. NO cambia erpCuadra() (bloqueo de
  // renglón/pill de estado) — es un concepto distinto, solo afecta esta
  // columna.
  erpDiferenciaCuadrada(m: BankMovement): boolean {
    const dif = this.erpDiferencia(m);
    return dif !== null && dif < -1.0;
  }

  // Identificado vía un erpId sintético de "modo solo ficha" (CAJA-<koreId> de
  // Transferencias entre cajas, ver caja-transferencia-confirm.service.js, o su
  // reemplazo FICHA-<fichaEfectivoId>-<bancoIndex> contra Fichas de efectivo
  // guardadas, ver ficha-efectivo-transferencia-confirm.service.js, 2026-12-17)
  // sin ficha de respaldo aún — el badge de aviso en la fila usa esto junto con !m.ficha.
  private static readonly ORIGENES_TRANSFERENCIA = new Set(['transferencia-caja', 'ficha-efectivo-transferencia']);
  esTransferenciaCaja(m: BankMovement): boolean {
    return (m.erpLinks || []).some(l => !!l.origen && BanksComponent.ORIGENES_TRANSFERENCIA.has(l.origen));
  }

  // ── Status inline ───────────────────────────────────────────────────────────

  isLockedByOther(mov: BankMovement): boolean {
    // 2026-08-05: quien tiene banks:erp:unlink puede desvincular cualquier CxC, sin importar
    // quién identificó el movimiento — mismo criterio que ya tenía admin (ver bank.service.js
    // setErpIds/updateErpIds, mismo día). Este candado ya no aplica para ese permiso.
    if (this.auth.hasRole('admin') || this.auth.hasPermission('banks:erp:unlink')) return false;
    const entries = mov.identificadoPor ?? [];
    return (
      mov.status === 'identificado' &&
      entries.length > 0 &&
      !entries.some(e => e.userId === this.auth.currentUser.id)
    );
  }

  cycleStatus(mov: BankMovement): void {
    if (!this.auth.hasRole('admin')) return;

    const tieneErpIds = (mov.erpIds?.length ?? 0) > 0;

    const order: BankStatus[] = ['no_identificado', 'identificado', 'otros'];
    let next = order[(order.indexOf(mov.status) + 1) % order.length];
    if (next === 'identificado' && !tieneErpIds) {
      next = order[(order.indexOf(next) + 1) % order.length];
    }
    this.bankService.updateStatus(mov._id, next).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        mov.status          = res.status;
        mov.identificadoPor = res.identificadoPor ?? [];
        this.loadCards();
        if (res.status === 'identificado') this.showAuthToast(mov.folio);
      },
    });
  }

  canUnlinkErp(mov: BankMovement): boolean {
    if (this.auth.hasRole('admin')) return true;
    const entries = mov.identificadoPor ?? [];
    // Si el movimiento tiene CxC vinculadas (o está identificado), solo el usuario
    // que participó en la identificación puede desvincular
    const hasLinks = (mov.erpIds?.length ?? 0) > 0;
    if (hasLinks || mov.status === 'identificado') {
      return entries.some(e => e.userId === this.auth.currentUser.id);
    }
    return true;
  }

  // ── Métodos del panel de Reportes ─────────────────────────────────────────

  openReportPanel(prefill?: { banco: string | null; categoria: string | null; status: string } | null): void {
    this.reportFechaInicio          = '';
    this.reportFechaFin             = '';
    this.reportFechaAplicacionInicio = '';
    this.reportFechaAplicacionFin    = '';
    this.reportFechaImportacionInicio = '';
    this.reportFechaImportacionFin    = '';
    this.reportPrefill = prefill ?? null;
    this.showReportPanel = true;
  }

  closeReportPanel(): void { this.showReportPanel = false; }

  /** Exporta exactamente lo que el dashboard "Estatus" está mostrando filtrado ahora
   *  mismo — reusa el motor de reportes ya existente (openReportPanel()) en vez de un
   *  exportador propio, precargándolo con banco/categoría/estatus/periodo activos. */
  exportEstatusView(): void {
    const pad = (n: number) => String(n).padStart(2, '0');

    let fechaInicio = '';
    let fechaFin    = '';
    if (this.dashboardYear && this.dashboardMonth) {
      const ultimoDia = new Date(this.dashboardYear, this.dashboardMonth, 0).getDate();
      fechaInicio = `${this.dashboardYear}-${pad(this.dashboardMonth)}-01`;
      fechaFin    = `${this.dashboardYear}-${pad(this.dashboardMonth)}-${pad(ultimoDia)}`;
    } else if (this.dashboardYear) {
      fechaInicio = `${this.dashboardYear}-01-01`;
      fechaFin    = `${this.dashboardYear}-12-31`;
    }

    this.openReportPanel({
      banco:     this.dashboardBanco,
      categoria: null, // filtro de categoría eliminado del dashboard (2026-12-02)
      status:    this.filterStatus,
    });
    this.reportFechaInicio = fechaInicio;
    this.reportFechaFin    = fechaFin;
  }

  // ── Panel de Transferencias entre cajas (Fase D) ──────────────────────────

  openTransferenciasCajaPanel(): void { this.showTransferenciasCajaPanel = true; }
  closeTransferenciasCajaPanel(): void { this.showTransferenciasCajaPanel = false; }

  // ── Panel de Netpay — consolidación 2026-09-29: un solo panel con 3 pestañas
  // (Consulta/Matching/Reportes), ver netpay-panel.component.ts. Reportes ya no tiene
  // su propio botón/sidebar acá.
  openConciliacionRealPanel(): void { this.showConciliacionRealPanel = true; }
  closeConciliacionRealPanel(): void { this.showConciliacionRealPanel = false; }

  openNetpayPanel(): void { this.showNetpayPanel = true; }
  // closeNetpayPanel() limpia netpayReporteOrigenId a propósito (2026-10-07) — un cierre
  // explícito del panel (el usuario lo cerró sin navegar a ningún movimiento) no debe dejar
  // colgado un "Volver a Netpay" que ya no tiene sentido. onVerMovimientoNetpay de abajo setea
  // netpayReporteOrigenId DESPUÉS de llamar a este método, por eso no se pisa en ese caso.
  closeNetpayPanel(): void { this.showNetpayPanel = false; this.netpayReporteOrigenId = null; }

  // Feature "navegación al movimiento bancario" (2026-10-01, pedido explícito del usuario):
  // netpay-reporte-panel emite esto vía netpay-panel (ver banks.component.html) — cierra el
  // panel de Netpay y reusa el deep-link ya existente (mismo mecanismo que
  // poliza-traspasos.component.ts#irABanco via queryParams, pero acá se llama directo porque
  // ya estamos montados en esta misma vista). `reporteId` (2026-10-07, "Volver a Netpay") se
  // guarda DESPUÉS de closeNetpayPanel() porque ese método lo limpia (ver su comentario).
  onVerMovimientoNetpay({ banco, movId, reporteId }: { banco: string; movId: string; reporteId: string }): void {
    this.closeNetpayPanel();
    this.netpayReporteOrigenId = reporteId;
    this.openBank(banco, movId);
  }

  /** Vuelve al reporte Netpay desde el que se navegó a este movimiento (ver
   * onVerMovimientoNetpay) — reabre el panel directo en su detalle (netpay-panel.component.ts
   * usa netpayReporteOrigenId como [reporteIdAbrir], ver banks.component.html). Pedido
   * explícito del usuario, 2026-10-07. */
  volverANetpay(): void {
    if (!this.netpayReporteOrigenId) return;
    this.openNetpayPanel();
  }

  // ── Badge/panel "Pendientes de ficha" ─────────────────────────────────────

  private _cargarFichaPendiente(): void {
    this.bankService.listarPendientesFicha().subscribe({
      next: (res) => {
        this.fichaPendienteTotal = res.total;
        this.fichaPendienteMovs  = res.movimientos;
      },
      // Sin estado de error dedicado: el badge simplemente no se actualiza este ciclo,
      // el próximo evento de socket (o F5) lo vuelve a intentar.
      error: () => {},
    });
  }

  exportExcel(): void {
    if (this.exportingExcel) return;
    this.exportingExcel = true;
    const { search, tipo, fechaInicio, fechaFin } = this.filterForm.value;
    const filters: BankFilter = {
      banco:       this.activeBanco     || undefined,
      search:      search               || undefined,
      tipo:        tipo                 || undefined,
      fechaInicio: fechaInicio          || undefined,
      fechaFin:    fechaFin             || undefined,
      status:          this.activeStatus           || undefined,
      concepto:        this.conceptoFilter              || undefined,
      identificadoPor: this.selectedIdentificadores.length ? this.selectedIdentificadores.join(',') : undefined,
      categorias:      this.selectedCategorias.length ? this.selectedCategorias.join(',') : undefined,
      sortBy:          this.sortField,
      sortDir:         this.sortDir,
    };
    this.bankService.exportMovements(filters).pipe(takeUntil(this.destroy$)).subscribe({
      next: (blob) => {
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        const banco = this.activeBanco || 'movimientos';
        const fecha = new Date().toISOString().slice(0, 10);
        a.href     = url;
        a.download = `movimientos-${banco}-${fecha}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        this.exportingExcel = false;
      },
      error: () => { this.exportingExcel = false; },
    });
  }

  // ── Popover de historial de vinculación ─────────────────────────────────────
  historialPopoverId: string | null = null;
  historialPos: { bottom: number; right: number } | null = null;

  @HostListener('document:click')
  onDocumentClick(): void {
    this.historialPopoverId     = null;
    this.historialPos           = null;
    this.erpDetailMovId         = null;
    this.erpDetailPos           = null;
    this.closeInlineReclasify();
  }

  // arquitectura-erp-modal-fichas-efectivo (2026-12-17): el badge "N CxC" de la columna IDS
  // ERP solo contaba erpIds — una ficha de efectivo vinculada sin ninguna CxC no mostraba
  // nada. Etiqueta compuesta: "N CxC" (como antes, sin fichas), "N Ficha(s)" (sin CxC), o
  // "N CxC + M Ficha(s)" (ambos) — mismo criterio visual que el resto del badge, un solo
  // texto corto en vez de 2 badges separados.
  erpCountBadgeLabel(m: BankMovement): string {
    const nCxc    = (m.erpIds || []).length;
    const nFichas = (m.fichaEfectivoLinks || []).length;
    const partes: string[] = [];
    if (nCxc > 0)    partes.push(`${nCxc} CxC`);
    if (nFichas > 0) partes.push(`${nFichas} Ficha${nFichas !== 1 ? 's' : ''}`);
    return partes.join(' + ');
  }

  /** Abre/cierra el dropdown de detalle de CxC en la columna IDS ERP. */
  // Puerto exacto de _esFormaBancaria() en cobro-panel.component.ts / esFormaBancaria()
  // en collection-request-erp-links.js (triplicado a propósito entre módulos lazy-loaded,
  // mismo patrón ya usado en el resto del código para este criterio).
  private _esFormaBancaria(desc: string | null | undefined): boolean {
    if (!desc) return false;
    if (/transferencia/i.test(desc)) return true;
    if (/cheque/i.test(desc)) return true;
    const norm = desc.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    return /deposito.*efectivo/.test(norm);
  }

  // Puntos (monedero Club Tuberos) como forma de pago — mismo criterio de texto que
  // tipoSaldoEspecial() en collection-request-erp-links.js (2026-11-18, pedido explícito
  // del usuario: trazabilidad de puntos usados, separada del bolsón genérico "Otros").
  private _esPuntos(desc: string | null | undefined): boolean {
    if (!desc) return false;
    return /puntos/i.test(desc);
  }

  // "Puntos" en el dropdown "CxC vinculadas" (2026-11-18, pedido explícito del usuario):
  // mismo patrón que otrosFormaPagoTotal() de abajo, pero acotado a formas de pago "PUNTOS"
  // — se separa de "Otros" para poder ver a simple vista cuánto de este depósito/CxC se
  // cubrió con monedero de puntos.
  puntosFormaPagoTotal(m: BankMovement): number {
    return (m.erpLinks ?? []).reduce((total, link) =>
      total + (link.desglosePorFormaPago ?? [])
        .filter(d => this._esPuntos(d.formaPagoDescripcion))
        .reduce((s, d) => s + (d.monto || 0), 0),
    0);
  }

  // "Otros" en el dropdown "CxC vinculadas" (pedido explícito del usuario, 2026-09-04): un
  // solo renglón, debajo de las CxC, con la suma de TODAS las formas de pago NO bancarias
  // (ej. Anticipos) declaradas en la Solicitud — de TODOS los links de este movimiento. Ese
  // dinero ya no forma parte de saldoErp (ver collection-request-erp-links.js), pero sigue
  // existiendo y hay que poder verlo acá para que la cuenta cierre a simple vista.
  // Puntos (2026-11-18) se excluye de acá — tiene su propio renglón vía puntosFormaPagoTotal(),
  // para que "Otros" quede como categoría verdaderamente residual.
  otrosFormaPagoTotal(m: BankMovement): number {
    return (m.erpLinks ?? []).reduce((total, link) =>
      total + (link.desglosePorFormaPago ?? [])
        .filter(d => !this._esFormaBancaria(d.formaPagoDescripcion) && !this._esPuntos(d.formaPagoDescripcion))
        .reduce((s, d) => s + (d.monto || 0), 0),
    0);
  }

  toggleErpDetail(movId: string, event: Event): void {
    event.stopPropagation();
    if (this.erpDetailMovId === movId) {
      this.erpDetailMovId = null;
      this.erpDetailPos   = null;
    } else {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.erpDetailPos   = { top: rect.bottom + 4, left: rect.left };
      this.erpDetailMovId = movId;
    }
  }

  toggleHistorial(movId: string, event: Event): void {
    event.stopPropagation();
    if (this.historialPopoverId === movId) {
      this.historialPopoverId = null;
      this.historialPos       = null;
    } else {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.historialPos       = { bottom: window.innerHeight - rect.top + 6, right: window.innerWidth - rect.right };
      this.historialPopoverId = movId;
    }
  }

  // Un erpId sintético de "modo solo ficha" (CAJA-<koreId> de Transferencias entre cajas,
  // o FICHA-<fichaEfectivoId>-<bancoIndex> de su reemplazo contra Fichas de efectivo,
  // 2026-12-17) no es un folio real de Kore — mostrarlo tal cual en el historial
  // confundiría a quien lo lee (mismo espíritu que esTransferenciaCaja()/
  // erp-modal.component.ts#esErpIdTransferenciaCaja, pero acá solo llega el string del
  // erpId, sin el erpLink completo, así que se detecta por prefijo).
  private erpIdHistorialLabel(erpId: string | null | undefined): string {
    if (!erpId) return '—';
    if (erpId.startsWith('CAJA-')) return 'Transferencia entre cajas';
    if (erpId.startsWith('FICHA-')) return 'Ficha de efectivo (transferencia)';
    return erpId;
  }

  historialEntries(mov: BankMovement): { erpId: string; nombre: string; fecha: string }[] {
    const entries: { erpId: string; nombre: string; fecha: string }[] = [];
    if (mov.ficha) {
      entries.push({
        erpId:  `Ficha: ${mov.ficha}`,
        nombre: mov.fichaNombre || '—',
        fecha:  mov.fichaAt
          ? new Date(mov.fichaAt).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
          : '—',
      });
    }
    for (const e of (mov.identificadoPor ?? [])) {
      entries.push({
        erpId:  this.erpIdHistorialLabel(e.erpId),
        nombre: e.nombre || e.userId || '?',
        fecha:  e.fechaId
          ? new Date(e.fechaId).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
          : '—',
      });
    }
    return entries;
  }

  // 2026-09-01 (pedido explícito del usuario): historialEntries() de arriba solo refleja el
  // estado ACTUAL (identificadoPor/ficha) — si alguien desvincula una CxC, esa fila desaparece
  // y el popover pierde el rastro. historialVinculacion (BankMovement.model.js) persiste cada
  // evento (vinculado/desvinculado/ajustado, manual o por reversión avisada por Kore) aunque
  // ya no esté vigente — esto arma esas filas por separado, más recientes primero.
  historialVinculacionEntries(mov: BankMovement): { accion: string; erpId: string; quien: string; fecha: string; motivo: string | null }[] {
    const ACCION_LABEL: Record<string, string> = { vinculado: 'Vinculado', desvinculado: 'Desvinculado', ajustado: 'Ajustado' };
    return [...(mov.historialVinculacion ?? [])]
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .map(e => ({
        accion: ACCION_LABEL[e.accion] ?? e.accion,
        erpId:  this.erpIdHistorialLabel(e.erpId),
        quien:  e.origen === 'kore-reversion' ? 'Kore (reversión)' : (e.userNombre || '?'),
        fecha:  new Date(e.at).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }),
        motivo: e.motivo,
      }));
  }

  identificadoPorLabel(mov: BankMovement): string {
    const nombres: string[] = [];
    if (mov.fichaNombre) nombres.push(mov.fichaNombre);
    for (const e of (mov.identificadoPor ?? [])) {
      const n = e.nombre || (e.userId?.includes('|') ? e.userId.split('|')[1] : e.userId) || '?';
      if (!nombres.includes(n)) nombres.push(n);
    }
    // arquitectura-erp-modal-fichas-efectivo (2026-12-17): formato "Ficha {folio}/{anio} ·
    // {sucursal}" — mismo criterio que erpIdHistorialLabel() de abajo (folio+contexto, no un
    // ID interno) — se agrega a la lista de nombres existente, una entrada por ficha vinculada.
    for (const link of (mov.fichaEfectivoLinks ?? [])) {
      const etiqueta = `Ficha ${link.folio ?? '—'}/${link.anio ?? '—'}` + (link.sucursal ? ` · ${link.sucursal}` : '');
      if (!nombres.includes(etiqueta)) nombres.push(etiqueta);
    }
    return nombres.length ? nombres.join(', ') : '—';
  }

  statusLabel(s: BankStatus | string): string {
    const m: Record<string, string> = {
      no_identificado: 'No identificado',
      identificado:    'Identificado',
      otros:           'Otros',
      reclasificado:   'Por conciliar',
    };
    return m[s] ?? 'No identificado';
  }

  statusClass(s: BankStatus | string): string {
    const m: Record<string, string> = {
      no_identificado: 'st-pending',
      identificado:    'st-done',
      otros:           'st-other',
      reclasificado:   'st-reclasify',
    };
    return m[s] ?? 'st-pending';
  }

  catColor(cat: string | null): { bg: string; color: string } {
    if (!cat) return { bg: '#f1f5f9', color: '#94a3b8' };
    return this.categoriaColors[cat] ?? { bg: '#f1f5f9', color: '#475569' };
  }

  // ── Paginación ──────────────────────────────────────────────────────────────

  changePage(page: number): void { this.loadMovements(page); }

  pageNumbers(): number[] {
    const total = this.pagination.pages;
    const cur   = this.pagination.page;
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const pages = new Set([1, total]);
    for (let i = Math.max(2, cur - 2); i <= Math.min(total - 1, cur + 2); i++) pages.add(i);
    const sorted = [...pages].sort((a, b) => a - b);
    const result: number[] = [];
    for (let i = 0; i < sorted.length; i++) {
      if (i > 0 && sorted[i] - sorted[i - 1] > 1) result.push(-1);
      result.push(sorted[i]);
    }
    return result;
  }

  min(a: number, b: number): number { return Math.min(a, b); }
  abs(n: number): number { return Math.abs(n); }

  // ── Panel de reglas de categorización ───────────────────────────────────────

  openRulesPanel(): void { this.showRulesPanel = true; }
  closeRulesPanel(): void { this.showRulesPanel = false; }

  onRulesApplied(): void {
    this.availableCategorias = [];
    this.selectedCategorias  = [];
    this.loadMovements(1);
    this.loadAvailableCategorias(); // no-op si no hay activeBanco
    // Categorías nuevas/renombradas también deben reflejarse en las tarjetas del
    // dashboard (pills de categoría, filtro de categoría) — no solo en la tabla.
    this.loadCards();
  }

  // ── Modal Duplicados potenciales ─────────────────────────────────────────────
  showDuplicatesModal = false;

  openDuplicatesModal(): void  { this.showDuplicatesModal = true; }

  onAdminRefreshMovements(): void {
    if (this.view === 'detail') this.loadMovements(this.pagination.page);
  }
  closeDuplicatesModal(): void { this.showDuplicatesModal = false; }

  onDuplicateNavigate(e: { banco: string; movIds: string }): void {
    this.showDuplicatesModal = false;
    this.openBank(e.banco, e.movIds);
  }


  // ── Cobro ─────────────────────────────────────────────────────────────────

  openCobroLogin(): void {
    this.cobroPanelRef?.openCobroLogin();
  }


}
