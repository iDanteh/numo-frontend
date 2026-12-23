import {
  AfterViewInit, Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { BankConciliacionRealService } from '../../../../core/services/bank-conciliacion-real.service';
import { BankService } from '../../../../core/services/bank.service';
import { ConciliacionRealRunListItem } from '../../../../core/models/conciliacion-real.model';
import { CruceConPolizasResponse, LineaConCruce, MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';
import { FASE_A_GRUPO, calcularFaseB } from './conciliacion-manual-ui.util';

/** Franja superior de métricas (sección "4 métricas" del rediseño) — se calcula acá,
 *  no en la tabla, porque no depende de los filtros en memoria de esta última (la
 *  franja siempre resume la corrida completa, aunque la tabla esté filtrada). */
interface MetricasCruceUi {
  totalDepositos: number;
  totalRetiros: number;
  faseA: { conciliado: number; pendiente: number; sinConciliar: number; total: number };
  faseB: { contabilizadas: number; aplicables: number; porcentaje: number };
}

/**
 * Conciliación Manual — Fase C (vista de solo lectura), change
 * conciliacion-manual-fase-c (2026-12-16). Container: ruta hermana de pantalla
 * completa `/banks/conciliacion-manual` (banks.module.ts) — a diferencia del resto
 * de `banks/` ("un componente grande por panel"), este submódulo SÍ separa
 * container/presentational (decisión de arquitectura explícita, ver proposal.md/
 * design.md: pantalla nueva, alcance creciente, se beneficia desde el inicio).
 *
 * Solo lectura: lista las corridas existentes de un banco+mes (mismo
 * `listarCorridas` que ya consume conciliacion-real-panel) y, al elegir una, cruza
 * el resultado de Fase A con el de Fase B vía el endpoint nuevo
 * `obtenerCrucePolizas`. Vincular/corregir vía erp-modal sigue fuera de alcance acá.
 *
 * ÚNICA excepción (pedido explícito del usuario, 2026-12-22): justificación manual de
 * un retiro ya 'conciliado' en Fase A sin CxC/ficha que lo respalde -- ver
 * conciliacion-manual.model.ts. `BankService` se inyecta solo para esos 2 métodos; el
 * resto de la pantalla sigue leyendo exclusivamente de `BankConciliacionRealService`.
 */
@Component({
  standalone: false,
  selector: 'app-conciliacion-manual',
  templateUrl: './conciliacion-manual.component.html',
  styleUrls: ['./conciliacion-manual.component.css'],
})
export class ConciliacionManualComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly bancos: string[] = ['BBVA', 'Banamex', 'Santander', 'Azteca'];

  readonly MESES = [
    { value: 1, label: 'Enero' }, { value: 2, label: 'Febrero' }, { value: 3, label: 'Marzo' },
    { value: 4, label: 'Abril' }, { value: 5, label: 'Mayo' }, { value: 6, label: 'Junio' },
    { value: 7, label: 'Julio' }, { value: 8, label: 'Agosto' }, { value: 9, label: 'Septiembre' },
    { value: 10, label: 'Octubre' }, { value: 11, label: 'Noviembre' }, { value: 12, label: 'Diciembre' },
  ];

  banco = 'BBVA';
  year  = new Date().getFullYear();
  month = new Date().getMonth() + 1;

  historial: ConciliacionRealRunListItem[] = [];
  historialLoading = false;
  historialError: string | null = null;

  runIdSeleccionado: string | null = null;
  cruce: CruceConPolizasResponse | null = null;
  cruceLoading = false;
  cruceError: string | null = null;

  /** Error puntual de guardar/eliminar una justificación manual -- separado de `cruceError`
   *  (ese es de CARGA de la corrida completa, este es de una escritura puntual sobre un
   *  movimiento). */
  justificacionError: string | null = null;

  /** Drawer lateral de historial (reemplaza la columna fija lateral del diseño
   *  anterior) — mismo patrón que rules-panel.component.ts (drawerVisible aparte de
   *  "abierto" para no cortar en seco la animación de salida). */
  historialDrawerAbierto = false;
  historialDrawerVisible = false;

  // Mismo patrón que conciliacion-real-panel.component.ts (Fix 2/4, review 4R
  // sdd/conciliacion-bancaria-estado-cuenta-real): cancela cualquier request en
  // vuelo si el usuario cambia de filtro/corrida antes de que responda.
  private _cancelarEnVuelo$ = new Subject<void>();
  private _drawerCloseTimeout: ReturnType<typeof setTimeout> | null = null;

  /** `runId` llegado por query param (botón "Ver en Conciliación Manual" de
   *  conciliacion-real-panel.component.ts) -- se consume UNA sola vez en la
   *  primera carga del historial; cambios de filtro posteriores vuelven al
   *  auto-select de "más reciente" normal. `null` si no vino por este camino o si
   *  ya se consumió. */
  private _runIdDesdeQueryParams: string | null = null;

  /** `.cm-top-sticky` (back + barra + badge de corrida + banner "reemplazada", este
   *  último condicional) es OTRO sticky top:0 encima del toolbar propio de
   *  app-conciliacion-manual-tabla -- su alto real varía (banner condicional, barra
   *  con flex-wrap) y NO es lo mismo que el alto del toolbar hijo. El thead de la
   *  tabla necesita la suma de ambos para pegarse justo debajo sin traslaparse (bug
   *  real reportado: con el banner "reemplazada" visible, el alto de ESTE bloque
   *  crecía y el header de la tabla, que solo contaba el alto del toolbar, quedaba
   *  flotando sobre los renglones). Se publica como variable CSS en el host para que
   *  el hijo la combine con su propia medición (ver conciliacion-manual-ui.util.ts
   *  no aplica acá -- es CSS puro, sin lógica que testear). */
  @ViewChild('topStickyRef') private _topStickyRef?: ElementRef<HTMLElement>;
  private _topStickyResizeObserver?: ResizeObserver;

  constructor(
    private service: BankConciliacionRealService,
    private bankService: BankService,
    private _host: ElementRef<HTMLElement>,
    private _route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    // Botón "Ver en Conciliación Manual" (conciliacion-real-panel.component.ts): antes
    // navegaba a esta ruta sin ningún parámetro -- este componente siempre arrancaba con
    // el filtro por defecto (BBVA, mes/año actual) e ignoraba por completo la corrida que
    // el usuario acababa de procesar (bug real reportado 2026-12-22: no redirigía a la
    // corrida específica). banco/year/month también vienen en el query param para que el
    // filtro de esta pantalla arranque alineado con la corrida pedida, no con hoy.
    const params = this._route.snapshot.queryParamMap;
    const runId = params.get('runId');
    const banco = params.get('banco');
    const year = Number(params.get('year'));
    const month = Number(params.get('month'));
    if (runId && banco && year && month) {
      this.banco = banco;
      this.year = year;
      this.month = month;
      this._runIdDesdeQueryParams = runId;
    }
    this._cargarHistorial();
  }

  ngAfterViewInit(): void {
    if (!this._topStickyRef || typeof ResizeObserver === 'undefined') return;
    this._topStickyResizeObserver = new ResizeObserver(() => this._actualizarAlturaTopSticky());
    this._topStickyResizeObserver.observe(this._topStickyRef.nativeElement);
    this._actualizarAlturaTopSticky();
  }

  private _actualizarAlturaTopSticky(): void {
    const alto = this._topStickyRef?.nativeElement.offsetHeight;
    if (alto) this._host.nativeElement.style.setProperty('--cm-top-sticky-h', `${alto}px`);
  }

  ngOnDestroy(): void {
    this._cancelarEnVuelo$.next();
    this._cancelarEnVuelo$.complete();
    if (this._drawerCloseTimeout) clearTimeout(this._drawerCloseTimeout);
    this._topStickyResizeObserver?.disconnect();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.exportFolioModalAbierto) { this.cerrarExportFolioModal(); return; }
    if (this.historialDrawerAbierto) this.cerrarHistorialDrawer();
  }

  abrirHistorialDrawer(): void {
    if (this._drawerCloseTimeout) { clearTimeout(this._drawerCloseTimeout); this._drawerCloseTimeout = null; }
    this.historialDrawerAbierto = true;
    this.historialDrawerVisible = true;
  }

  cerrarHistorialDrawer(): void {
    this.historialDrawerVisible = false;
    if (this._drawerCloseTimeout) clearTimeout(this._drawerCloseTimeout);
    this._drawerCloseTimeout = setTimeout(() => { this.historialDrawerAbierto = false; }, 200);
  }

  verCruceYCerrarDrawer(item: ConciliacionRealRunListItem): void {
    this.verCruce(item);
    this.cerrarHistorialDrawer();
  }

  /** Flechas `<`/`>` de la barra unificada -- mismo `onFiltroChange()` que ya
   *  disparaban los `<select>` de mes/año, solo evita tener que abrirlos. */
  mesAnterior(): void {
    this.month -= 1;
    if (this.month < 1) { this.month = 12; this.year -= 1; }
    this.onFiltroChange();
  }

  mesSiguiente(): void {
    this.month += 1;
    if (this.month > 12) { this.month = 1; this.year += 1; }
    this.onFiltroChange();
  }

  get corridaSeleccionada(): ConciliacionRealRunListItem | null {
    if (!this.runIdSeleccionado) return null;
    return this.historial.find((h) => h.runId === this.runIdSeleccionado) ?? null;
  }

  get metricas(): MetricasCruceUi | null {
    if (!this.cruce) return null;
    return this._calcularMetricas(this.cruce.lineas);
  }

  private _calcularMetricas(lineas: LineaConCruce[]): MetricasCruceUi {
    let totalDepositos = 0;
    let totalRetiros = 0;
    const faseA = { conciliado: 0, pendiente: 0, sinConciliar: 0, total: lineas.length };
    let faseBContabilizadas = 0;
    let faseBAplicables = 0;

    for (const linea of lineas) {
      if (linea.deposito) totalDepositos += linea.deposito;
      if (linea.retiro) totalRetiros += linea.retiro;

      switch (FASE_A_GRUPO[linea.resultado]) {
        case 'conciliado':     faseA.conciliado += 1; break;
        case 'pendiente':      faseA.pendiente += 1; break;
        case 'sin_conciliar':  faseA.sinConciliar += 1; break;
      }

      const faseB = calcularFaseB(linea);
      if (faseB.estado !== 'no_aplica') {
        faseBAplicables += 1;
        if (faseB.estado === 'contabilizada') faseBContabilizadas += 1;
      }
    }

    return {
      totalDepositos, totalRetiros,
      faseA,
      faseB: {
        contabilizadas: faseBContabilizadas,
        aplicables: faseBAplicables,
        porcentaje: faseBAplicables === 0 ? 0 : Math.round((faseBContabilizadas / faseBAplicables) * 100),
      },
    };
  }

  onFiltroChange(): void {
    this._cancelarEnVuelo$.next();
    this.runIdSeleccionado = null;
    this.cruce = null;
    this.cruceError = null;
    // Limpia también el historial ya mostrado (no solo el cruce): mientras la
    // corrida nueva carga, el drawer no debe seguir ofreciendo ítems del
    // banco/mes anterior -- clickearlos ahí seleccionaría una corrida que ya
    // no corresponde al filtro vigente (condición de carrera real, detectada
    // al implementar la auto-selección de la corrida más reciente, debajo).
    this.historial = [];
    this._cargarHistorial();
  }

  private _cargarHistorial(): void {
    if (!this.banco || !this.year || !this.month) { this.historial = []; return; }
    const filtroSolicitado = this._filtroActual();

    this.historialLoading = true;
    this.historialError   = null;
    this.service.listarCorridas(this.banco, this.year, this.month)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: (lista) => {
          this.historialLoading = false;
          if (!this._sigueVigente(filtroSolicitado)) return;
          this.historial = lista;
          // Auto-selecciona la corrida más reciente del mes (prefiriendo
          // 'aplicada' sobre una posible 'reemplazada'/'procesando'/'fallida' más
          // nueva) si el usuario no eligió ya una manualmente -- mismo flujo que
          // un click manual en el historial (verCruce), no uno paralelo. Si llegó
          // un runId específico por query param, ese manda sobre "más reciente"
          // (un solo intento: si no aparece en esta lista -- link viejo, corrida
          // ya no existe -- cae de vuelta al criterio normal, nunca se reintenta).
          if (!this.runIdSeleccionado && lista.length > 0) {
            const pedida = this._runIdDesdeQueryParams
              ? lista.find((h) => h.runId === this._runIdDesdeQueryParams) : null;
            this._runIdDesdeQueryParams = null;
            const masReciente = pedida ?? lista.find((h) => h.estado === 'aplicada') ?? lista[0];
            this.verCruce(masReciente);
          }
        },
        error: (err) => {
          this.historialLoading = false;
          if (!this._sigueVigente(filtroSolicitado)) return;
          this.historialError = err?.error?.error || 'Error al cargar el historial de corridas';
        },
      });
  }

  verCruce(item: ConciliacionRealRunListItem): void {
    if (this.cruceLoading && this.runIdSeleccionado === item.runId) return;

    this.runIdSeleccionado = item.runId;
    this.cruce        = null;
    this.cruceLoading  = true;
    this.cruceError    = null;

    this.service.obtenerCrucePolizas(item.runId)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: (cruce) => {
          this.cruceLoading = false;
          if (this.runIdSeleccionado !== item.runId) return; // el usuario ya eligió otra corrida
          this.cruce = cruce;
        },
        error: (err) => {
          this.cruceLoading = false;
          if (this.runIdSeleccionado !== item.runId) return;
          this.cruceError = err?.error?.error || 'Error al cargar el cruce con pólizas';
        },
      });
  }

  /** Guarda la justificación manual y recarga el cruce completo (en vez de mutar el objeto
   *  en memoria): esta vista no espera escrituras frecuentes, así que una recarga simple y
   *  consistente con `verCruce()` pesa más que una actualización optimista del árbol de
   *  `lineas[]` -- evita el riesgo de un estado local desincronizado del backend. */
  guardarJustificacionManual(ev: { movimiento: MovimientoConCxcs; nota: string }): void {
    this.justificacionError = null;
    this.bankService.setJustificacionManual(ev.movimiento.movementId, ev.nota)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: () => { if (this.corridaSeleccionada) this.verCruce(this.corridaSeleccionada); },
        error: (err) => {
          this.justificacionError = err?.error?.error || 'Error al guardar la justificación manual';
        },
      });
  }

  eliminarJustificacionManual(mov: MovimientoConCxcs): void {
    this.justificacionError = null;
    this.bankService.deleteJustificacionManual(mov.movementId)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: () => { if (this.corridaSeleccionada) this.verCruce(this.corridaSeleccionada); },
        error: (err) => {
          this.justificacionError = err?.error?.error || 'Error al eliminar la justificación manual';
        },
      });
  }

  /** El modal de vinculación simplificado (conciliacion-manual-vincular-modal.component.ts)
   *  ya persistió su propio cambio -- acá solo se recarga el cruce completo, mismo criterio
   *  que guardarJustificacionManual/eliminarJustificacionManual de arriba. */
  onVincularGuardado(): void {
    if (this.corridaSeleccionada) this.verCruce(this.corridaSeleccionada);
  }

  exportandoPolizaNi = false;
  exportPolizaNiError: string | null = null;

  /** Modal de folio (pedido explícito del usuario, 2026-12-22: reemplaza el
   *  window.prompt() genérico que se usó en la primera versión de este export) --
   *  mismo patrón visual que conciliacion-manual-vincular-modal.component.css
   *  (backdrop fijo + tarjeta centrada), pero sin un componente aparte: un solo
   *  campo numérico no justifica el overhead de otro componente standalone. */
  exportFolioModalAbierto = false;
  exportFolioInput = '';

  /** Export de Póliza NI (Depósitos No Identificados) de la corrida seleccionada --
   *  pedido explícito del usuario (2026-12-22), deliberadamente separado de la feature
   *  Pólizas DNI (poliza-dni.component.ts). Sin estado: el folio se captura a mano en
   *  el modal de abajo. Abre el modal; la llamada real al servicio la hace
   *  confirmarExportPolizaNi(). */
  exportarPolizaNi(): void {
    if (!this.corridaSeleccionada || this.exportandoPolizaNi) return;
    this.exportFolioInput = '';
    this.exportPolizaNiError = null;
    this.exportFolioModalAbierto = true;
  }

  cerrarExportFolioModal(): void {
    this.exportFolioModalAbierto = false;
  }

  /** Confirmar del modal de folio -- valida y dispara la descarga del blob. Mismo
   *  patrón que conciliacion-real-panel.component.ts#exportarNoConciliados
   *  (createObjectURL -> <a download> -> revokeObjectURL). */
  confirmarExportPolizaNi(): void {
    const corrida = this.corridaSeleccionada;
    if (!corrida) return;
    const folio = Number(this.exportFolioInput.trim());
    if (!Number.isInteger(folio) || folio < 1) {
      this.exportPolizaNiError = 'El folio debe ser un número entero mayor a 0.';
      return;
    }
    this.exportFolioModalAbierto = false;
    this.exportandoPolizaNi = true;
    this.exportPolizaNiError = null;
    this.service.exportarPolizaNi(corrida.runId, folio).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Poliza_NI_${corrida.banco}_${folio}_${corrida.year}${String(corrida.month).padStart(2, '0')}_CONTPAQ.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        this.exportandoPolizaNi = false;
      },
      error: (err) => {
        this.exportandoPolizaNi = false;
        // exportarPolizaNi pide responseType:'blob' (ApiService#downloadBlob) -- Angular
        // entrega el cuerpo de error también como Blob en vez de JSON ya parseado.
        if (err?.error instanceof Blob) {
          err.error.text().then((text: string) => {
            let msg = 'No se pudo generar la póliza NI.';
            try { msg = JSON.parse(text)?.error || msg; } catch { /* respuesta no era JSON */ }
            this.exportPolizaNiError = msg;
          });
          return;
        }
        this.exportPolizaNiError = err?.error?.error || err?.message || 'No se pudo generar la póliza NI.';
      },
    });
  }

  mesLabel(month: number): string {
    return this.MESES.find(m => m.value === month)?.label ?? String(month);
  }

  private _filtroActual(): { banco: string; year: number; month: number } {
    return { banco: this.banco, year: this.year, month: this.month };
  }

  private _sigueVigente(f: { banco: string; year: number; month: number }): boolean {
    return this.banco === f.banco && this.year === f.year && this.month === f.month;
  }
}
