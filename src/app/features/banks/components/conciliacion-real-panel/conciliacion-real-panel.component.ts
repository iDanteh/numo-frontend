import { Component, Input, Output, EventEmitter, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';
import { Subject, TimeoutError } from 'rxjs';
import { takeUntil, timeout } from 'rxjs/operators';
import { BankConciliacionRealService } from '../../../../core/services/bank-conciliacion-real.service';
import { AuthService } from '../../../../core/services/auth.service';
import {
  ConciliacionRealRun, ConciliacionRealRunListItem, ConciliacionRealLinea, ConciliacionRealTab,
  ConciliacionRealArchivoDuplicado, ConciliacionRealEstado,
} from '../../../../core/models/conciliacion-real.model';

// Fix 1 (BLOCKER, review 4R sdd/conciliacion-bancaria-estado-cuenta-real): ApiService.uploadFiles()
// no tiene timeout propio (a diferencia de uploadFilesWithProgress), así que sin esto un backend
// colgado dejaba "Corriendo…" indefinidamente. Mismo criterio de timeout por request que
// poliza-list.component.ts (balanza/regenerar/exportar ZIP: 120000/300000/600000ms según el
// tamaño esperado del trabajo) — acá el backend puede tardar en parsear PDFs reales de ~250
// páginas más el matching Capa A/B contra todos los movimientos del mes, así que se usa el
// mismo orden de magnitud que balanza (300000ms = 5min): generoso pero finito.
const TIMEOUT_CORRER_MS = 300000;

/**
 * Conciliación Bancaria contra Estado de Cuenta Real — Fase 6 (frontend), topic Engram
 * sdd/conciliacion-bancaria-estado-cuenta-real. Mismo patrón de panel lateral que
 * transferencias-caja-panel/report-panel/netpay-panel (banks.component.ts/.html):
 * [visible] + (closed), se recarga cada vez que se vuelve a abrir.
 *
 * Solo BBVA/Banamex/Azteca/Santander: son los únicos bancos cuyo parser de PDF existe (Fase 3) —
 * cualquier otro valor de `banco` que el backend reciba en /correr responde 400 BANCO_NO_SOPORTADO.
 */
@Component({
  standalone: false,
  selector: 'app-conciliacion-real-panel',
  templateUrl: './conciliacion-real-panel.component.html',
  styleUrls: ['./conciliacion-real-panel.component.css'],
})
export class ConciliacionRealPanelComponent implements OnChanges, OnDestroy {
  @Input() visible = false;
  @Output() closed = new EventEmitter<void>();

  readonly bancos: string[] = ['BBVA', 'Banamex', 'Azteca', 'Santander'];

  readonly MESES = [
    { value: 1, label: 'Enero' }, { value: 2, label: 'Febrero' }, { value: 3, label: 'Marzo' },
    { value: 4, label: 'Abril' }, { value: 5, label: 'Mayo' }, { value: 6, label: 'Junio' },
    { value: 7, label: 'Julio' }, { value: 8, label: 'Agosto' }, { value: 9, label: 'Septiembre' },
    { value: 10, label: 'Octubre' }, { value: 11, label: 'Noviembre' }, { value: 12, label: 'Diciembre' },
  ];

  /** Las 7 pestañas del resultado — 6 categorías de línea + 'sobra' (extra en Numo,
   *  vive en sobraIds). Mismo orden que ConciliacionRealResumen (ConciliacionRealRun.model.js).
   *  'registrado' (Fase A, 2026-12-15): cruce con pólizas CONTPAQ — diferencia===0 e
   *  identificado, pero al menos una CxC vinculada aún no tiene folioFiscal (no facturado). */
  readonly TABS: { value: ConciliacionRealTab; label: string }[] = [
    { value: 'conciliado', label: 'Conciliado' },
    { value: 'registrado', label: 'Registrado' },
    { value: 'diferencia', label: 'Diferencia' },
    { value: 'ambiguo',    label: 'Ambiguo' },
    { value: 'falta',      label: 'Falta en Numo' },
    { value: 'fuera_mes',  label: 'Fuera de mes' },
    { value: 'sobra',      label: 'Extra en Numo' },
  ];

  /** Color del punto de cada pestaña (rediseño, inspirado en la referencia visual) —
   *  puramente de presentación, no afecta el filtrado real (activeTab/countFor). */
  readonly TAB_DOT_CLASS: Record<ConciliacionRealTab, string> = {
    conciliado: 'crp-dot--ink',
    registrado: 'crp-dot--accent',
    diferencia: 'crp-dot--amber',
    ambiguo:    'crp-dot--violet',
    falta:      'crp-dot--rose',
    fuera_mes:  'crp-dot--slate',
    sobra:      'crp-dot--slate-dark',
  };

  banco = 'BBVA';
  year  = new Date().getFullYear();
  month = new Date().getMonth() + 1;

  pdfFile: File | null = null;
  subiendo = false;
  correrError: string | null = null;

  historial: ConciliacionRealRunListItem[] = [];
  historialLoading = false;
  historialError: string | null = null;

  corridaResultado: ConciliacionRealRun | null = null;
  /** Solo advertencia (nunca bloquea): el archivo recién subido ya se había subido
   *  antes (mismo sha256), en la corrida que indica. Solo se puebla tras POST /correr
   *  — GET /corridas/:runId no lo trae, así que verCorrida() lo limpia. */
  archivoDuplicadoAviso: ConciliacionRealArchivoDuplicado | null = null;
  activeTab: ConciliacionRealTab = 'conciliado';
  detalleLoading = false;
  detalleError: string | null = null;

  revirtiendo = false;
  revertError: string | null = null;

  // Exportar no-matcheados (Excel) — mismo patrón que netpay-reporte-panel.component.ts#exportar.
  exportandoNoConciliados = false;
  exportNoConciliadosError: string | null = null;

  // Fix 2 (CRITICAL, review 4R sdd/conciliacion-bancaria-estado-cuenta-real): cancela
  // cualquier correr()/verCorrida()/revertir() en vuelo. Se dispara tanto en ngOnDestroy()
  // como en cerrar() (lo que pase primero) porque <app-conciliacion-real-panel> en
  // banks.component.html NUNCA está envuelto en *ngIf — solo [visible] por CSS — así que
  // cerrar el panel NO destruye el componente y ngOnDestroy jamás se dispara por sí solo.
  // Sin esto, una respuesta tardía de un request ya "cerrado" para el usuario podía seguir
  // pisando corridaResultado/historial de un panel que el usuario ya no está viendo.
  private _cancelarEnVuelo$ = new Subject<void>();

  constructor(
    private service: BankConciliacionRealService,
    public  auth:    AuthService,
  ) {}

  // Mismo criterio que transferencias-caja-panel/report-panel: recargar SIEMPRE que el
  // panel se vuelve a mostrar, para no quedar con datos cacheados de la apertura anterior.
  //
  // Fix 2: también reaccionamos cuando `visible` pasa a false por CUALQUIER vía, no solo
  // por cerrar() — banks.component.html cierra el panel de 2 formas (botón ✕ -> cerrar()
  // -> closed.emit() -> closeConciliacionRealPanel(), PERO TAMBIÉN el backdrop ->
  // closeConciliacionRealPanel() directo, sin pasar por cerrar()/closed). Si solo
  // canceláramos en cerrar(), un cierre por backdrop dejaría el request en vuelo sin
  // cancelar. Reaccionar al Input `visible` cubre ambas vías con una sola fuente de verdad.
  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['visible']) return;
    if (this.visible) {
      this._resetEstado();
      this._cargarHistorial();
    } else {
      this._cancelarEnVuelo$.next();
    }
  }

  ngOnDestroy(): void {
    this._cancelarEnVuelo$.next();
    this._cancelarEnVuelo$.complete();
  }

  private _resetEstado(): void {
    this.pdfFile         = null;
    this.correrError     = null;
    this.corridaResultado = null;
    this.archivoDuplicadoAviso = null;
    this.detalleError    = null;
    this.revertError     = null;
    this.activeTab       = 'conciliado';
    this.exportandoNoConciliados = false;
    this.exportNoConciliadosError = null;
  }

  get puedeSubir(): boolean {
    return this.auth.hasPermission('banks:import');
  }

  /** Único punto de entrada de la selección de archivo — llamado por
   *  app-bank-pdf-dropzone tanto si el usuario arrastra el PDF como si lo elige por
   *  click (antes existían 2 caminos de código para esto; el dropzone unifica
   *  ambos en un solo evento de salida, ver bank-pdf-dropzone.component.ts). */
  onPdfSeleccionado(file: File): void {
    this.pdfFile = file;
  }

  /** Cambiar banco/año/mes invalida el detalle mostrado (pertenece a OTRA combinación)
   *  y recarga el historial para la combinación nueva. */
  onFiltroChange(): void {
    this.corridaResultado = null;
    this.archivoDuplicadoAviso = null;
    this.activeTab         = 'conciliado';
    this._cargarHistorial();
  }

  private _cargarHistorial(): void {
    if (!this.banco || !this.year || !this.month) { this.historial = []; return; }
    this.historialLoading = true;
    this.historialError   = null;
    this.service.listarCorridas(this.banco, this.year, this.month).subscribe({
      next: (lista) => { this.historial = lista; this.historialLoading = false; },
      error: (err) => {
        this.historialLoading = false;
        this.historialError   = err?.error?.error || 'Error al cargar el historial de corridas';
      },
    });
  }

  correr(): void {
    if (this.subiendo) return;
    if (!this.puedeSubir) return;
    if (!this.pdfFile || !this.banco || !this.year || !this.month) return;

    // Fix 4 (CRITICAL): capturamos a qué filtro pertenece ESTE request — si banco/año/mes
    // cambian mientras sigue en vuelo, la respuesta ya no corresponde al filtro actual.
    const filtroSolicitado = this._filtroActual();

    this.subiendo    = true;
    this.correrError = null;
    this.service.correr(this.pdfFile, this.banco, this.year, this.month)
      .pipe(timeout(TIMEOUT_CORRER_MS), takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: (run) => {
          this.subiendo = false;
          this.pdfFile  = null;
          if (!this._sigueVigente(filtroSolicitado)) return;
          this.corridaResultado = run;
          this.archivoDuplicadoAviso = run.archivoDuplicado;
          this.activeTab        = 'conciliado';
          this._cargarHistorial();
        },
        error: (err) => {
          this.subiendo = false;
          // Fix 1 (BLOCKER): el timeout de arriba evita quedar colgado en "Corriendo…" para
          // siempre; acá mostramos un mensaje claro y dejamos reintentar (pdfFile no se
          // limpia en el error, así que el botón "Correr conciliación" vuelve a estar listo).
          if (err instanceof TimeoutError) {
            this.correrError = 'El servidor tardó demasiado en responder (más de 5 minutos). Puedes reintentar.';
            return;
          }
          this.correrError = err?.error?.error || 'Error al correr la conciliación';
        },
      });
  }

  verCorrida(item: ConciliacionRealRunListItem): void {
    const filtroSolicitado = this._filtroActual();

    this.detalleLoading = true;
    this.detalleError   = null;
    this.service.obtenerCorrida(item.runId)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: (run) => {
          this.detalleLoading = false;
          if (!this._sigueVigente(filtroSolicitado)) return;
          this.corridaResultado = run;
          this.archivoDuplicadoAviso = null;
          this.activeTab         = 'conciliado';
        },
        error: (err) => {
          this.detalleLoading = false;
          this.detalleError   = err?.error?.error || 'Error al cargar el detalle de la corrida';
        },
      });
  }

  /** Fix 4 — snapshot del filtro banco/year/month al momento de disparar un request. */
  private _filtroActual(): { banco: string; year: number; month: number } {
    return { banco: this.banco, year: this.year, month: this.month };
  }

  /** Fix 4 — true si el filtro actual del componente sigue siendo el mismo que cuando se
   *  disparó el request (si el usuario ya cambió banco/año/mes, la respuesta se descarta en
   *  vez de pisar una UI que ya pertenece a otra combinación). */
  private _sigueVigente(f: { banco: string; year: number; month: number }): boolean {
    return this.banco === f.banco && this.year === f.year && this.month === f.month;
  }

  /** Label del mes para mostrar en el header del resultado (Fix 4). */
  mesLabel(month: number): string {
    return this.MESES.find(m => m.value === month)?.label ?? String(month);
  }

  /** Ícono del historial de corridas (✓/↻/✕/reloj) — puramente de presentación,
   *  agrupa los 5 estados reales (ConciliacionRealEstado) en 4 formas de ícono. */
  historialIcono(estado: ConciliacionRealEstado): 'check' | 'reemplazada' | 'error' | 'procesando' {
    switch (estado) {
      case 'aplicada':    return 'check';
      case 'reemplazada': return 'reemplazada';
      case 'fallida':     return 'error';
      default:            return 'procesando'; // 'procesando' | 'revertida'
    }
  }

  get lineasActivas(): ConciliacionRealLinea[] {
    if (!this.corridaResultado || this.activeTab === 'sobra') return [];
    return this.corridaResultado.lineas.filter(l => l.resultado === this.activeTab);
  }

  get sobraIdsActivos(): string[] {
    return this.corridaResultado?.sobraIds ?? [];
  }

  /** Lee el conteo de la pestaña desde `resumen` (sin recorrer `lineas[]` de nuevo) —
   *  única irregularidad de nombres: 'fuera_mes' (pestaña/línea) vs. 'fueraDeMes' (resumen). */
  countFor(tab: ConciliacionRealTab): number {
    const resumen = this.corridaResultado?.resumen;
    if (!resumen) return 0;
    return tab === 'fuera_mes' ? resumen.fueraDeMes : resumen[tab];
  }

  puedeRevertir(run: ConciliacionRealRun | null): boolean {
    return !!run && run.estado === 'aplicada' && this.auth.hasPermission('banks:admin');
  }

  revertir(run: ConciliacionRealRun): void {
    if (this.revirtiendo) return;
    if (!this.puedeRevertir(run)) return;

    const filtroSolicitado = this._filtroActual();

    this.revirtiendo = true;
    this.revertError = null;
    this.service.revertirCorrida(run.runId)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: (actualizada) => {
          this.revirtiendo = false;
          if (!this._sigueVigente(filtroSolicitado)) return;
          this.corridaResultado = actualizada;
          this._cargarHistorial();
        },
        error: (err) => {
          this.revirtiendo = false;
          // Fix 3 (CRITICAL): err?.error?.error presente = error de NEGOCIO estructurado que
          // el backend sí devolvió (mismo discriminador que cobro-panel.component.ts, línea
          // ~1687: koreMsg) — ahí corridaResultado sigue siendo el estado real porque el
          // backend rechazó la reversión sin aplicar nada. Si NO hay mensaje estructurado
          // (error de red genérico, p.ej. status 0 o timeout del propio HttpClient), NO
          // confiamos en que corridaResultado siga reflejando la realidad: el request pudo
          // haberse aplicado en el backend y solo la respuesta no haya llegado. Re-consultamos
          // el estado real en vez de dejar un estado viejo potencialmente mentiroso en pantalla.
          const mensajeNegocio: string | undefined = err?.error?.error;
          if (mensajeNegocio) {
            this.revertError = mensajeNegocio;
            return;
          }

          this.revertError = 'No se pudo confirmar si la reversión se aplicó — verificando el estado real…';
          this.service.obtenerCorrida(run.runId)
            .pipe(takeUntil(this._cancelarEnVuelo$))
            .subscribe({
              next: (actual) => {
                if (!this._sigueVigente(filtroSolicitado)) return;
                this.corridaResultado = actual;
                this.revertError = `Error de red al revertir. Estado real confirmado con el backend: '${actual.estado}'.`;
                this._cargarHistorial();
              },
              error: () => {
                if (!this._sigueVigente(filtroSolicitado)) return;
                this.revertError =
                  'Error al revertir y no se pudo confirmar el estado real de la corrida con el backend. '
                  + 'El estado mostrado es INCIERTO — verifícalo manualmente antes de reintentar.';
              },
            });
        },
      });
  }

  // ── Exportar Excel de no-matcheados ──────────────────────────────────────────────────
  // Mismo patrón que netpay-reporte-panel.component.ts#exportar: ApiService.downloadBlob()
  // (responseType:'blob') -> createObjectURL -> <a download> -> revokeObjectURL. El nombre
  // de archivo se arma local con el mismo patrón que usa el backend para el header
  // Content-Disposition (ver conciliacion-real.routes.js: GET .../export), sin depender de
  // leer ese header (downloadBlob() solo entrega el body, no la respuesta completa).
  exportarNoConciliados(run: ConciliacionRealRun): void {
    if (this.exportandoNoConciliados) return;
    this.exportandoNoConciliados = true;
    this.exportNoConciliadosError = null;

    this.service.exportarNoConciliados(run.runId).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Conciliacion-${run.banco}-${run.year}-${run.month}-NoMatcheados.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        this.exportandoNoConciliados = false;
      },
      error: (err) => {
        this.exportandoNoConciliados = false;
        // exportarNoConciliados pide responseType:'blob' (ver ApiService#downloadBlob) —
        // Angular también entrega el cuerpo de ERROR como Blob en vez de JSON ya parseado.
        if (err?.error instanceof Blob) {
          err.error.text().then((text: string) => {
            let msg = 'Error al generar el Excel de no-matcheados';
            try { msg = JSON.parse(text)?.error || msg; } catch { /* respuesta no era JSON */ }
            this.exportNoConciliadosError = msg;
          });
          return;
        }
        this.exportNoConciliadosError = err?.error?.error || err?.message || 'Error al generar el Excel de no-matcheados';
      },
    });
  }

  cerrar(): void {
    // Fix 2: cancela cualquier correr()/verCorrida()/revertir() en vuelo ANTES de emitir el
    // cierre — ver comentario de _cancelarEnVuelo$ (declaración del campo).
    this._cancelarEnVuelo$.next();
    this.closed.emit();
  }
}
