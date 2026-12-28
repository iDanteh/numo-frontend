import { AfterViewInit, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, takeUntil } from 'rxjs/operators';
import {
  LoyaltyService, LoyaltyCard, LoyaltyKoreNivel, LoyaltyCrearTarjetaResult,
  LoyaltyCardSortColumn, LoyaltySortDir, LoyaltyCardOrigen, LoyaltyPagoComisionesResult,
} from '../../../core/services/loyalty.service';
import { AuthService } from '../../../core/services/auth.service';
import { SocketService } from '../../../core/services/socket.service';

/**
 * Lista de tarjetas (Main.dc.html) — búsqueda por teléfono/nombre + filtros
 * de nivel/activa, gated por loyalty:read (ya aplicado en app-routing.module
 * y en el guard de /lealtad). "+ Nueva tarjeta" solo visible con
 * loyalty:tarjetas:crear (spec loyalty-cards "Card Creation").
 */
@Component({
  standalone: false,
  selector: 'app-tarjetas-list',
  templateUrl: './tarjetas-list.component.html',
  styleUrls: ['./tarjetas-list.component.css'],
})
export class TarjetasListComponent implements OnInit, OnDestroy, AfterViewInit {
  // Persistencia de filtros/orden/página (2026-12-24, pedido explícito del usuario: al filtrar,
  // entrar al detalle de una tarjeta y volver, los filtros no deben perderse). Mismo patrón
  // defensivo que lealtad-consulta.component.ts (SESION_STORAGE_KEY): try/catch silencioso,
  // nunca debe romper el flujo si localStorage falla (modo privado, cuota, bloqueo de sitio).
  private static readonly FILTROS_STORAGE_KEY = 'lealtad-tarjetas-filtros';

  cards: LoyaltyCard[] = [];
  loading = false;
  error = '';

  search = '';
  // string (no LoyaltyNivel) a propósito (2026-11-17): el catálogo de niveles lo gestiona Kore y
  // puede traer cualquier nombre nuevo (ver LoyaltyKoreNivel) — las opciones de este filtro ya no
  // son un set fijo, se cargan de `nivelesCatalogo` (ver `_cargarNivelesCatalogo()`).
  nivelFiltro = '';
  activaFiltro: '' | 'true' | 'false' = '';
  // 2 fuentes de clientes (2026-10-27): el proceso que ya existía (alta manual + import de CSV,
  // "numo") vs. el webhook nuevo de catálogo de clientes de Kore ("kore").
  origenFiltro: LoyaltyCardOrigen | '' = '';

  // Búsqueda dinámica (2026-10-20): mismo patrón que collection-request.component.ts
  // (_wireSearch) — debounce + distinctUntilChanged para no disparar una consulta por
  // cada tecla, con auto-rearmado si la suscripción muere por un error inesperado.
  private search$ = new Subject<string>();
  private destroy$ = new Subject<void>();

  // Columnas ordenables (2026-10-20). Default pedido por el usuario: saldo de
  // puntos descendente — quien tiene más puntos aparece primero en la lista.
  sortBy: LoyaltyCardSortColumn | null = 'saldo';
  sortDir: LoyaltySortDir = 'DESC';

  page = 1;
  totalPaginas = 1;
  total = 0;
  readonly limit = 20;

  showCreateModal = false;
  // "Pago de comisiones" (2026-12-03, loyalty:comisiones) — botón propio en esta lista, no
  // por-fila: el cajero ya trae tarjeta Y Serie-Folio, el modal busca ambos por separado.
  showPagoComisionesModal = false;

  // Panel de Reportes (2026-10-29) — sidebar propio (app-lealtad-reportes-panel), mismo patrón
  // showReportPanel/report-sidebar-backdrop que banks.component.ts.
  showReportesPanel = false;

  // Opciones del filtro de nivel (2026-11-17) — antes 3 valores hardcodeados (Bronce/Plata/Oro),
  // desincronizados del catálogo real gestionado por Kore (le faltaba Azul y cualquier nivel
  // nuevo, ej. "Esmeralda"). Se cargan del mismo catálogo que ya usa "Niveles Kore" en
  // Configuración de Tuberos (ver lealtad-config.component.ts#cargarNivelesKore), solo activos —
  // no bloquea la carga de tarjetas si falla, el filtro simplemente queda sin opciones.
  nivelesCatalogo: LoyaltyKoreNivel[] = [];

  // Banda de filtros sticky (2026-12-24, pedido explícito del usuario: que el buscador y el
  // header de la tabla no se pierdan de vista al hacer scroll en el listado) — mismo patrón ya
  // probado en conciliacion-manual.component.ts (#topStickyRef/--cm-top-sticky-h): se mide con
  // ResizeObserver (la banda crece en pantallas angostas, `.tl-filter-panel` hace flex-wrap) y se
  // publica como variable CSS en el host para que `.tl-table-scroll` calcule su alto disponible.
  @ViewChild('tlFilterRef') private _filterRef?: ElementRef<HTMLElement>;
  private _filterResizeObserver?: ResizeObserver;

  constructor(
    private loyalty: LoyaltyService,
    public auth: AuthService,
    private router: Router,
    private socketService: SocketService,
    private _host: ElementRef<HTMLElement>,
  ) {}

  ngOnInit(): void {
    this._restaurarFiltros();
    this.cargar();
    this._wireSearch();
    this._cargarNivelesCatalogo();
    // Notificación en vivo (2026-11-17, bug real: el webhook de catálogo de clientes de Kore
    // actualiza/desactiva tarjetas y esta lista nunca se enteraba — había que refrescar a mano).
    // Broadcast GLOBAL (sin sala, ver socket.service.ts), mismo evento que ya consume
    // clientes-pendientes.component.ts — refresca la página actual preservando filtros/orden
    // (cargar() ya los usa todos, ver más abajo).
    this.socketService.lealtadClienteKoreActualizado$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.cargar();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this._filterResizeObserver?.disconnect();
  }

  ngAfterViewInit(): void {
    if (!this._filterRef || typeof ResizeObserver === 'undefined') return;
    this._filterResizeObserver = new ResizeObserver(() => this._actualizarAlturaFiltros());
    this._filterResizeObserver.observe(this._filterRef.nativeElement);
    this._actualizarAlturaFiltros();
  }

  private _actualizarAlturaFiltros(): void {
    const alto = this._filterRef?.nativeElement.offsetHeight;
    if (alto) this._host.nativeElement.style.setProperty('--tl-filter-h', `${alto}px`);
  }

  canCrear(): boolean {
    return this.auth.hasPermission('loyalty:tarjetas:crear');
  }

  canComisiones(): boolean {
    return this.auth.hasPermission('loyalty:comisiones');
  }

  // Mismo literal que el actor sintético de loyalty-kore-cliente.service.js (backend) — única
  // forma de distinguir el origen sin una columna nueva en la tabla.
  esOrigenKore(card: LoyaltyCard): boolean {
    return card.createdById === 'kore-webhook';
  }

  cargar(reintentoPorPaginaFueraDeRango = false): void {
    // Único punto real donde confluyen todos los cambios de filtro/orden/página (buscar(),
    // ordenarPor(), cambiarPagina() y la restauración inicial llaman acá) -- guardar justo acá
    // evita duplicar el guardado en cada handler.
    this._guardarFiltros();
    this.loading = true;
    this.error = '';
    this.loyalty.listar({
      search: this.search.trim() || undefined,
      nivel: this.nivelFiltro || undefined,
      activa: this.activaFiltro === '' ? undefined : this.activaFiltro === 'true',
      origen: this.origenFiltro || undefined,
      page: this.page,
      limit: this.limit,
      sort: this.sortBy || undefined,
      sortDir: this.sortBy ? this.sortDir : undefined,
    }).subscribe({
      next: (res) => {
        this.cards = res.cards;
        this.totalPaginas = res.pages;
        this.total = res.total;
        this.loading = false;
        // Página restaurada de localStorage (o ya vieja) que quedó fuera de rango -- sin esto,
        // la pantalla muestra "No se encontraron tarjetas" (mensaje engañoso: sí hay, en otra
        // página) y el footer de paginación queda oculto (*ngIf="cards.length" en el template),
        // sin ningún control visible para volver a la página 1. `reintentoPorPaginaFueraDeRango`
        // corta la recursión: si ya reintentamos una vez y sigue vacío, es que de verdad no hay
        // resultados para este filtro, no un problema de página.
        if (!res.cards.length && this.page > 1 && !reintentoPorPaginaFueraDeRango) {
          this.page = 1;
          this.cargar(true);
        }
      },
      error: (err) => {
        this.loading = false;
        this.error = err?.error?.error || 'No se pudieron cargar las tarjetas.';
      },
    });
  }

  buscar(): void {
    this.page = 1;
    this.cargar();
  }

  onSearchChange(): void {
    this.search$.next(this.search);
  }

  clearSearch(): void {
    this.search = '';
    this.page = 1;
    this.cargar();
    // Sin este next(''), distinctUntilChanged() se queda con el último término buscado
    // como "valor anterior" — mismo gap ya documentado/corregido en
    // collection-request.component.ts#clearSearch().
    this.search$.next('');
  }

  // Color real de Kore en el chip de nivel (2026-11-17, pedido explícito del usuario) — reemplaza
  // los 3 modificadores CSS fijos (.tl-tier--bronce/plata/oro), que dejaban sin color cualquier
  // nivel nuevo no hardcodeado acá (Azul, Esmeralda, lo que Kore agregue después). Busca en
  // `nivelesCatalogo` (ya cargado por `_cargarNivelesCatalogo()`) por nombre; si el nivel no está
  // en catálogo o no tiene `color`, cae a un fallback neutro — el chip nunca debe quedar sin estilo.
  colorDeNivel(nombre: string): { background: string; color: string } {
    const nivel = this.nivelesCatalogo.find((n) => n.nombre === nombre);
    if (!nivel?.color) {
      return { background: '#e5e7eb', color: '#374151' };
    }
    return { background: nivel.color, color: this._colorTexto(nivel.color) };
  }

  // Luminancia relativa simple — misma fórmula EXACTA que tarjeta-detail.component.ts, para que
  // el criterio de contraste quede igual en ambas pantallas.
  private _colorTexto(hex: string): string {
    const h = hex.replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return '#1f2937';
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    const luminancia = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminancia > 0.6 ? '#1f2937' : '#ffffff';
  }

  private _cargarNivelesCatalogo(): void {
    this.loyalty.listarNivelesKore(true).pipe(takeUntil(this.destroy$)).subscribe({
      next: (niveles) => {
        this.nivelesCatalogo = niveles;
        // El filtro restaurado de localStorage (_restaurarFiltros) puede referenciar un nivel
        // que ya no existe en Kore (renombrado/desactivado) -- el catálogo llega async, DESPUÉS
        // de la restauración, así que la revalidación solo puede hacerse acá. Sin esto, el
        // <select> queda sin ninguna opción visualmente marcada mientras cargar() sigue
        // filtrando por el valor obsoleto -- UI y consulta desincronizadas sin aviso.
        if (this.nivelFiltro && !niveles.some((n) => n.nombre === this.nivelFiltro)) {
          this.nivelFiltro = '';
          this._guardarFiltros();
          this.cargar();
        }
      },
      error: (err) => {
        // No bloquea el resto de la pantalla — el filtro de nivel simplemente queda sin
        // opciones (la tabla de tarjetas se carga igual, ver cargar()).
        console.error('[TarjetasListComponent] No se pudo cargar el catálogo de niveles de Kore:', err);
      },
    });
  }

  // Únicas columnas ordenables reales (ver LoyaltyCardSortColumn en loyalty.model.ts y los
  // (click)="ordenarPor(...)" del template) — usada para validar `sortBy` restaurado de
  // localStorage con el mismo criterio defensivo que ya aplica _restaurarFiltros a
  // activaFiltro/sortDir, en vez de aceptar cualquier string.
  private static readonly SORT_COLUMNS: readonly LoyaltyCardSortColumn[] =
    ['telefono', 'nombre', 'nivel', 'saldo', 'activa', 'creado'];

  private _restaurarFiltros(): void {
    try {
      const raw = localStorage.getItem(TarjetasListComponent.FILTROS_STORAGE_KEY);
      if (!raw) return;
      const datos = JSON.parse(raw) as Partial<{
        search: string;
        nivelFiltro: string;
        activaFiltro: '' | 'true' | 'false';
        origenFiltro: LoyaltyCardOrigen | '';
        sortBy: LoyaltyCardSortColumn | null;
        sortDir: LoyaltySortDir;
        page: number;
      }>;
      if (typeof datos.search === 'string') this.search = datos.search;
      if (typeof datos.nivelFiltro === 'string') this.nivelFiltro = datos.nivelFiltro;
      if (datos.activaFiltro === '' || datos.activaFiltro === 'true' || datos.activaFiltro === 'false') {
        this.activaFiltro = datos.activaFiltro;
      }
      if (typeof datos.origenFiltro === 'string') this.origenFiltro = datos.origenFiltro as LoyaltyCardOrigen | '';
      if (datos.sortBy === null) {
        this.sortBy = null;
      } else if (typeof datos.sortBy === 'string' && TarjetasListComponent.SORT_COLUMNS.includes(datos.sortBy as LoyaltyCardSortColumn)) {
        this.sortBy = datos.sortBy as LoyaltyCardSortColumn;
      }
      if (datos.sortDir === 'ASC' || datos.sortDir === 'DESC') this.sortDir = datos.sortDir;
      // Number.isInteger (no solo typeof === 'number'): sin esto, un valor como Infinity pasa la
      // guarda. No hay cota superior acá a propósito -- totalPaginas todavía no se conoce en este
      // punto (se sabe recién con la respuesta de cargar()); el recorte a una página fuera de
      // rango lo hace cargar() una vez que la respuesta real llega (ver comentario ahí).
      if (Number.isInteger(datos.page) && (datos.page as number) >= 1) this.page = datos.page as number;
    } catch {
      // localStorage puede fallar (modo privado, cuota, bloqueo de sitio) -- se arranca con los
      // valores default de siempre, como si esta feature no existiera.
    }
  }

  private _guardarFiltros(): void {
    try {
      localStorage.setItem(TarjetasListComponent.FILTROS_STORAGE_KEY, JSON.stringify({
        search: this.search,
        nivelFiltro: this.nivelFiltro,
        activaFiltro: this.activaFiltro,
        origenFiltro: this.origenFiltro,
        sortBy: this.sortBy,
        sortDir: this.sortDir,
        page: this.page,
      }));
    } catch {
      // no crítico, ver comentario de _restaurarFiltros
    }
  }

  private _wireSearch(): void {
    this.search$.pipe(
      debounceTime(400),
      distinctUntilChanged(),
      takeUntil(this.destroy$),
    ).subscribe({
      next: () => {
        try {
          this.buscar();
        } catch (err) {
          console.error('[TarjetasListComponent] buscador: error sincrónico en buscar()', err);
        }
      },
      error: (err) => {
        console.error('[TarjetasListComponent] buscador: la suscripción murió, re-armando', err);
        this._wireSearch();
      },
    });
  }

  ordenarPor(columna: LoyaltyCardSortColumn): void {
    if (this.sortBy === columna) {
      this.sortDir = this.sortDir === 'ASC' ? 'DESC' : 'ASC';
    } else {
      this.sortBy = columna;
      this.sortDir = 'ASC';
    }
    this.page = 1;
    this.cargar();
  }

  cambiarPagina(delta: number): void {
    const nueva = this.page + delta;
    if (nueva < 1 || nueva > this.totalPaginas) return;
    this.page = nueva;
    this.cargar();
  }

  abrirDetalle(card: LoyaltyCard): void {
    this.router.navigate(['/lealtad/tarjetas', card.id]);
  }

  abrirCreateModal(): void {
    this.showCreateModal = true;
  }

  cerrarCreateModal(): void {
    this.showCreateModal = false;
  }

  onTarjetaCreada(result: LoyaltyCrearTarjetaResult): void {
    this.showCreateModal = false;
    this.cargar();
  }

  abrirPagoComisionesModal(): void {
    this.showPagoComisionesModal = true;
  }

  cerrarPagoComisionesModal(): void {
    this.showPagoComisionesModal = false;
  }

  errorComprobanteComision = '';
  // 2026-12-24, pedido explícito del usuario: si el saldo de puntos no alcanzó para retirar todo
  // lo que Kore había acreditado sobre la venta, se avisa acá (el modal ya se destruyó para
  // entonces) — la comisión igual se pagó, esto es solo informativo.
  avisoPuntosNoRecuperados = '';

  onPagoComisionesRegistrado(result: LoyaltyPagoComisionesResult): void {
    this.showPagoComisionesModal = false;
    this.cargar();

    this.avisoPuntosNoRecuperados = Number(result.remanentePuntosNoRecuperado) > 0
      ? `El saldo de la tarjeta no alcanzó para retirar ${result.remanentePuntosNoRecuperado} pts que Kore había acreditado sobre esta venta. La comisión se pagó de todas formas.`
      : '';

    // Descarga del comprobante oficial (2026-12-04, bug real corregido: esto vivía DENTRO del
    // modal, que se destruye en el mismo tick en que se cierra arriba — `takeUntil` ahí cancelaba
    // la descarga antes de que llegara la respuesta, siempre, no a veces). Acá el componente no se
    // destruye al cerrar el modal, así que la descarga llega a buen puerto.
    const mov = result.movimientoEfectivo;
    this.errorComprobanteComision = '';
    this.loyalty.descargarComprobantePago(mov.cardId, mov.id).pipe(takeUntil(this.destroy$)).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pago-comision-${mov.id}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      },
      // El pago YA quedó registrado (es lo que importa) — si la descarga falla igual (red, etc.),
      // ahora SÍ se avisa (antes quedaba en silencio) y el comprobante se puede reimprimir después
      // desde el historial de movimientos de la tarjeta (ver tarjeta-detail.component).
      error: (err) => {
        this.errorComprobanteComision = (err?.error?.error || 'No se pudo descargar el comprobante.')
          + ' Podés reimprimirlo desde el historial de movimientos de la tarjeta.';
      },
    });
  }
}
