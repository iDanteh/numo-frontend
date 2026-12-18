import {
  AfterViewInit, Component, ElementRef, HostListener, Input, OnChanges, OnDestroy, SimpleChanges, ViewChild,
} from '@angular/core';
import { ConciliacionRealResultadoLinea } from '../../../../core/models/conciliacion-real.model';
import { LineaConCruce, MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';
import { FASE_B_LABELS_UI, FaseBResumenUi, calcularFaseB, copiarAlPortapapeles } from './conciliacion-manual-ui.util';

/** Etiqueta legible por `resultado` — mismas 6 categorías de línea que
 *  conciliacion-real-panel.component.ts#TABS (Fase A, sin 'sobra': esta vista solo
 *  lista `lineas[]`, no `sobraIds`). */
const RESULTADO_LABELS: Record<ConciliacionRealResultadoLinea, string> = {
  conciliado: 'Conciliado',
  registrado: 'Registrado',
  diferencia: 'Diferencia',
  ambiguo: 'Ambiguo',
  falta: 'Falta en Numo',
  fuera_mes: 'Fuera de mes',
};

/**
 * Conciliación Manual — Fase C (change conciliacion-manual-fase-c, 2026-12-16).
 * Presentational puro: una fila por línea de la corrida (`@Input() lineas`), con el
 * `resultado` de Fase A y, expandible, el detalle de `movimientos[]`/`cxcs[]`
 * cruzados contra Fase B (vía app-conciliacion-manual-cruce-detalle).
 *
 * DESVIACIÓN de design.md: el diseño asumía reutilizar "el mismo esquema de
 * color/ícono que ya usa conciliacion-real-panel para los 5+2 estados" — verificado
 * contra el código real (conciliacion-real-panel.component.ts/.html/.css), ESE
 * esquema no existe: ahí el color/badge solo está keyado por `estado` de la CORRIDA
 * (procesando/aplicada/reemplazada/revertida/fallida, `.crp-estado-*`), no por
 * `resultado` de línea — los tabs de línea son genéricos (activo/inactivo, sin
 * color por categoría). Esta tabla define su propia paleta mínima y neutra por
 * `resultado`, sin inventar ni forzar una reutilización que no existe en el código.
 */
export type FiltroFacturado = 'todos' | 'facturado' | 'no_facturado';
export type FiltroResultado = 'todos' | ConciliacionRealResultadoLinea;
/** Depósito/retiro -- puramente del lado del banco (`linea.deposito`/`linea.retiro`),
 *  mismo criterio 100% en memoria que el resto de los filtros de esta tabla. */
export type FiltroTipo = 'todos' | 'deposito' | 'retiro';
export type ModoInspeccion = 'fila' | 'panel';

@Component({
  standalone: false,
  selector: 'app-conciliacion-manual-tabla',
  templateUrl: './conciliacion-manual-tabla.component.html',
  styleUrls: ['./conciliacion-manual-tabla.component.css'],
})
export class ConciliacionManualTablaComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() lineas: LineaConCruce[] = [];

  /** Altura real del toolbar (2 filas, con `flex-wrap`: su alto varía según ancho
   *  de viewport/zoom/cuántos filtros secundarios entren en una línea) -- el thead
   *  de la tabla necesita este valor exacto como `top` para pegarse justo debajo
   *  sin traslaparse. Un `top` fijo en rem adivinando la altura (versión anterior:
   *  "5.5rem" a ciegas) se desincroniza en cuanto el toolbar envuelve distinto y el
   *  header termina flotando encima de los renglones. Se mide con ResizeObserver
   *  (detecta también los re-wraps, no solo resizes de ventana) y se publica como
   *  variable CSS en el host, que el thead sticky lee vía `var(--cmt-toolbar-h)`. */
  @ViewChild('toolbarRef') private _toolbarRef?: ElementRef<HTMLElement>;
  private _toolbarResizeObserver?: ResizeObserver;

  /** Filtro en memoria sobre `lineas[]` ya cargadas — sin ida al backend. */
  filtroFacturado: FiltroFacturado = 'todos';

  /** Filtro en memoria por `resultado` de línea (Fase A) — mismo criterio que
   *  filtroFacturado, sin ida al backend. */
  filtroResultado: FiltroResultado = 'todos';

  /** Búsqueda en memoria sobre `lineas[]` ya cargadas — mismo criterio que
   *  filtroFacturado, sin ida al backend (dataset chico: una corrida a la vez). */
  busqueda = '';

  /** Filtro secundario por tipo de movimiento bancario — mismo criterio 100% en
   *  memoria que los demás filtros de esta tabla. */
  filtroTipo: FiltroTipo = 'todos';

  /** "En fila" (acordeón inline, comportamiento histórico) vs "Panel lateral"
   *  (inspector fijo al costado, sin reflow de las filas de abajo) — mismo detalle
   *  de 3 etapas en ambos modos (`<ng-template #etapasTpl>`). */
  modoInspeccion: ModoInspeccion = 'fila';
  panelAbierto: LineaConCruce | null = null;

  /** Feedback transitorio de "Copiado" tras usar el botón de Copiar (ID de
   *  movimiento / UUID CFDI) — null cuando no hay ningún aviso activo. */
  copiadoKey: string | null = null;
  /** false cuando el último intento de copiar `copiadoKey` falló -- misma ventana
   *  transitoria que `copiadoKey`, solo cambia el texto mostrado. */
  copiadoOk = true;
  private _copiadoTimeout: ReturnType<typeof setTimeout> | null = null;

  /** Modal de detalle de movimiento (monto banco / saldoErp / erpDiferencia),
   *  abierto desde el Folio NUMO de cualquier línea, sin importar su `resultado`
   *  (pedido explícito del usuario, 2026-12-16: "todos los folios, no solo
   *  Diferencia") — null cuando está cerrado. */
  diferenciaAbierta: { linea: LineaConCruce; movimiento: MovimientoConCxcs } | null = null;

  private _expandedIdx = new Set<number>();

  readonly RESULTADO_LABELS = RESULTADO_LABELS;

  /** Al reasignar `lineas` (nueva corrida elegida desde el drawer de historial) hay
   *  que resetear todo estado de inspección que apunte a un objeto `LineaConCruce`
   *  de la corrida anterior -- si no, el panel lateral/modal de diferencia/fila
   *  expandida siguen mostrando datos de la corrida vieja. */
  constructor(private readonly _host: ElementRef<HTMLElement>) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['lineas']) return;
    this.panelAbierto = null;
    this.diferenciaAbierta = null;
    this._expandedIdx.clear();
  }

  ngAfterViewInit(): void {
    if (!this._toolbarRef || typeof ResizeObserver === 'undefined') return;
    this._toolbarResizeObserver = new ResizeObserver(() => this._actualizarAlturaToolbar());
    this._toolbarResizeObserver.observe(this._toolbarRef.nativeElement);
    this._actualizarAlturaToolbar();
  }

  private _actualizarAlturaToolbar(): void {
    const alto = this._toolbarRef?.nativeElement.offsetHeight;
    if (alto) this._host.nativeElement.style.setProperty('--cmt-toolbar-h', `${alto}px`);
  }

  /** Valores de `resultado` en el orden declarado en `RESULTADO_LABELS` — para
   *  poblar el dropdown de filtro sin hardcodear texto nuevo. */
  get resultadoKeys(): ConciliacionRealResultadoLinea[] {
    return Object.keys(RESULTADO_LABELS) as ConciliacionRealResultadoLinea[];
  }

  /** Líneas sin movimientos (falta/fuera_mes) quedan fuera en cuanto se filtra por
   *  Facturado/No facturado: no tienen ningún CxC con el que coincidir. */
  get lineasFiltradas(): LineaConCruce[] {
    return this.lineas.filter(
      (linea) => this._coincideFacturado(linea) && this._coincideResultado(linea)
        && this._coincideTipo(linea) && this._coincideBusqueda(linea),
    );
  }

  /** Conteos en vivo por `resultado` (Fase A) sobre `lineas[]` SIN aplicar el resto
   *  de los filtros -- son los contadores de las pestañas segmentadas, mismo
   *  criterio que un conteo "a secas" de la corrida completa. */
  get conteoPorResultado(): Record<ConciliacionRealResultadoLinea, number> {
    const out = {} as Record<ConciliacionRealResultadoLinea, number>;
    for (const r of this.resultadoKeys) out[r] = 0;
    for (const linea of this.lineas) out[linea.resultado] += 1;
    return out;
  }

  get hayFiltrosActivos(): boolean {
    return this.filtroFacturado !== 'todos' || this.filtroResultado !== 'todos'
      || this.filtroTipo !== 'todos' || this.busqueda.trim() !== '';
  }

  limpiarFiltros(): void {
    this.filtroFacturado = 'todos';
    this.filtroResultado = 'todos';
    this.filtroTipo = 'todos';
    this.busqueda = '';
  }

  private _coincideFacturado(linea: LineaConCruce): boolean {
    if (this.filtroFacturado === 'todos') return true;
    const buscaFacturado = this.filtroFacturado === 'facturado';
    return linea.movimientos.some((m) => m.cxcs.some((c) => !!c.folioFiscal === buscaFacturado));
  }

  private _coincideResultado(linea: LineaConCruce): boolean {
    if (this.filtroResultado === 'todos') return true;
    return linea.resultado === this.filtroResultado;
  }

  private _coincideTipo(linea: LineaConCruce): boolean {
    if (this.filtroTipo === 'todos') return true;
    return this.filtroTipo === 'deposito' ? !!linea.deposito : !!linea.retiro;
  }

  /** Coincide por importe (depósito o retiro, el que no sea cero/null, comparado sin
   *  signo contra su representación en texto -- "5045" matchea "5045.73") o por folio
   *  NUMO de cualquiera de sus movimientos (substring, sin importar mayúsculas). */
  private _coincideBusqueda(linea: LineaConCruce): boolean {
    const termino = this.busqueda.trim().toLowerCase();
    if (!termino) return true;

    const importe = linea.deposito || linea.retiro;
    if (importe != null && Math.abs(importe).toString().includes(termino)) return true;

    return linea.movimientos.some((m) => !!m.folioNumo && m.folioNumo.toLowerCase().includes(termino));
  }

  /** Cualquier folio NUMO con movimiento real (no ausente) abre el modal -- ya no
   *  se restringe a 'diferencia': el usuario también quiere consultar el detalle
   *  de líneas conciliadas/registradas/etc. */
  abrirDiferencia(linea: LineaConCruce, movimiento: MovimientoConCxcs): void {
    if (!movimiento.folioNumo) return;
    this.diferenciaAbierta = { linea, movimiento };
  }

  cerrarDiferencia(): void {
    this.diferenciaAbierta = null;
  }

  resultadoLabel(resultado: ConciliacionRealResultadoLinea): string {
    return RESULTADO_LABELS[resultado] ?? resultado;
  }

  isExpanded(idx: number): boolean {
    return this._expandedIdx.has(idx);
  }

  toggle(idx: number): void {
    if (this._expandedIdx.has(idx)) this._expandedIdx.delete(idx);
    else this._expandedIdx.add(idx);
  }

  /** Clic en la fila/chevron: en modo "En fila" expande el acordeón inline (igual
   *  que antes); en modo "Panel lateral" abre el inspector de 3 etapas al costado,
   *  sin tocar `_expandedIdx` (nunca se activan los dos modos a la vez). */
  onFilaClick(linea: LineaConCruce): void {
    if (this.modoInspeccion === 'panel') { this.abrirPanel(linea); return; }
    this.toggle(linea.idx);
  }

  setModoInspeccion(modo: ModoInspeccion): void {
    if (this.modoInspeccion === modo) return;
    this.modoInspeccion = modo;
    if (modo === 'panel') this._expandedIdx.clear();
    else this.panelAbierto = null;
  }

  abrirPanel(linea: LineaConCruce): void {
    this.panelAbierto = linea;
  }

  cerrarPanel(): void {
    this.panelAbierto = null;
  }

  get todosExpandidos(): boolean {
    return this.lineasFiltradas.length > 0 && this.lineasFiltradas.every((l) => this.isExpanded(l.idx));
  }

  toggleExpandirTodo(): void {
    if (this.todosExpandidos) { this._expandedIdx.clear(); return; }
    this.lineasFiltradas.forEach((l) => this._expandedIdx.add(l.idx));
  }

  /** Total de CxCs de una línea, sumando todos sus movimientos — para mostrar un
   *  contador sin tener que expandir la fila. */
  totalCxcs(linea: LineaConCruce): number {
    return linea.movimientos.reduce((acc, m) => acc + m.cxcs.length, 0);
  }

  readonly FASE_B_LABELS_UI = FASE_B_LABELS_UI;

  /** Estado de Fase B (columna CONTPAQ) de una línea — ver
   *  conciliacion-manual-ui.util.ts#calcularFaseB (puramente derivado de
   *  movimientos[].cxcs[].polizas[] ya reales, nada inventado). */
  faseB(linea: LineaConCruce): FaseBResumenUi {
    return calcularFaseB(linea);
  }

  async copiar(texto: string | null | undefined, key: string): Promise<void> {
    const ok = await copiarAlPortapapeles(texto);

    this.copiadoKey = key;
    this.copiadoOk = ok;
    if (this._copiadoTimeout) clearTimeout(this._copiadoTimeout);
    this._copiadoTimeout = setTimeout(() => { this.copiadoKey = null; }, 1400);
  }

  ngOnDestroy(): void {
    if (this._copiadoTimeout) clearTimeout(this._copiadoTimeout);
    this._toolbarResizeObserver?.disconnect();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.diferenciaAbierta) { this.cerrarDiferencia(); return; }
    if (this.panelAbierto) { this.cerrarPanel(); }
  }
}
