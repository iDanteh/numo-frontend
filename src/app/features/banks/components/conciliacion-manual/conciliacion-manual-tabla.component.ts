import {
  AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, ElementRef, EventEmitter, HostListener, Input,
  OnChanges, OnDestroy, Output, SimpleChanges, ViewChild,
} from '@angular/core';
import { ConciliacionRealResultadoLinea } from '../../../../core/models/conciliacion-real.model';
import { LineaConCruce, MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';
import { VerMovimientosPolizaEvent } from './conciliacion-manual-cruce-detalle.component';
import {
  FASE_B_LABELS_UI, FASE_B_REAL_KEYS, FaseBEstadoRealUi, FaseBResumenUi, calcularFaseB, calcularFaseBReal,
  copiarAlPortapapeles, clasificarPorUmbral, UMBRAL_LOS_DEMAS, tienePolizaEncontrada,
} from './conciliacion-manual-ui.util';
import { DiferenciaUmbral } from '../../../../core/services/diferencia-umbral.service';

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
export type FiltroResultado = 'todos' | ConciliacionRealResultadoLinea;
export type ModoInspeccion = 'fila' | 'panel';

@Component({
  standalone: false,
  selector: 'app-conciliacion-manual-tabla',
  templateUrl: './conciliacion-manual-tabla.component.html',
  styleUrls: ['./conciliacion-manual-tabla.component.css'],
  // Perf (2026-12-22, pedido explícito del usuario — demora real reportada con una corrida
  // grande): sin OnPush, Angular corría change detection completo en cada tecla del buscador,
  // cada click, cada ResizeObserver -- y `lineasFiltradas`/`conteoPorResultado` eran getters sin
  // cachear, evaluados VARIAS veces por ciclo (uno por cada referencia en el template) sobre el
  // array ENTERO de líneas. Con OnPush, Angular solo corre CD cuando cambia @Input() lineas o
  // cuando un evento se origina DENTRO de este componente (click/ngModel/HostListener de Angular
  // -- todos cuentan como "locales", no hace falta tratarlos distinto). El único punto que SÍ
  // necesitaba ajuste es el setTimeout de copiar() (ver más abajo): un timer no es un evento
  // local, necesita markForCheck() explícito o el badge "Copiado ✓" quedaría pegado en pantalla.
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConciliacionManualTablaComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() lineas: LineaConCruce[] = [];

  /** Umbrales configurables de la pestaña Diferencia (Central de configuración ›
   *  Bancos, Tarea 4) -- globales, el container los carga una sola vez (no dependen
   *  de banco/mes) y los pasa acá tal cual. */
  @Input() umbrales: DiferenciaUmbral[] = [];

  /** Justificación manual (pedido explícito del usuario, 2026-12-22): ÚNICA excepción de
   *  escritura de esta vista, ver conciliacion-manual.model.ts. Presentational puro sigue
   *  valiendo -- este componente solo EMITE la intención, el container (ConciliacionManualComponent)
   *  es quien llama a bank.service.ts y recarga el cruce. */
  @Output() guardarJustificacion = new EventEmitter<{ movimiento: MovimientoConCxcs; nota: string }>();
  @Output() eliminarJustificacion = new EventEmitter<MovimientoConCxcs>();

  /** Modal de vinculación simplificado (pedido explícito del usuario, 2026-12-22) -- a
   *  diferencia del resto de esta vista, SÍ hace sus propias llamadas HTTP (inyecta
   *  BankService directamente, ver conciliacion-manual-vincular-modal.component.ts) en vez
   *  de emitir la intención hacia arriba: se emite `vincularGuardado` recién tras CADA
   *  mutación exitosa, para que el container recargue el cruce completo (mismo criterio
   *  que ya usa la justificación manual). */
  @Output() vincularGuardado = new EventEmitter<void>();

  /** Borrador en memoria de la justificación en edición, por `movementId` -- separado de
   *  `mov.justificacionManual` (el valor ya guardado) para no pisarlo mientras se escribe. */
  drafts: Record<string, string> = {};
  private _editandoJustificacion = new Set<string>();

  /** Altura real del toolbar (con `flex-wrap`: su alto varía según ancho de
   *  viewport/zoom/cuántos elementos entren en una línea) -- el thead
   *  de la tabla necesita este valor exacto como `top` para pegarse justo debajo
   *  sin traslaparse. Un `top` fijo en rem adivinando la altura (versión anterior:
   *  "5.5rem" a ciegas) se desincroniza en cuanto el toolbar envuelve distinto y el
   *  header termina flotando encima de los renglones. Se mide con ResizeObserver
   *  (detecta también los re-wraps, no solo resizes de ventana) y se publica como
   *  variable CSS en el host, que el thead sticky lee vía `var(--cmt-toolbar-h)`. */
  @ViewChild('toolbarRef') private _toolbarRef?: ElementRef<HTMLElement>;
  private _toolbarResizeObserver?: ResizeObserver;

  /** Filtro en memoria por `resultado` de línea (Fase A) — mismo criterio que
   *  el resto de los filtros de esta tabla, sin ida al backend. */
  filtroResultado: FiltroResultado = 'todos';

  /** Búsqueda en memoria sobre `lineas[]` ya cargadas — mismo criterio que
   *  filtroResultado, sin ida al backend (dataset chico: una corrida a la vez). */
  busqueda = '';

  /** Filtro por rango de fechas sobre `linea.fecha` (ISO string) -- mismo criterio
   *  en memoria que filtroResultado/busqueda, ambos límites opcionales e inclusivos.
   *  `<input type="date">` entrega/espera 'yyyy-MM-dd', mismo formato que el prefijo
   *  de un ISO string -- comparación lexicográfica de strings basta, sin parsear Date. */
  fechaDesde: string | null = null;
  fechaHasta: string | null = null;

  /** Sub-filtro por umbral, SOLO relevante cuando `filtroResultado === 'diferencia'`
   *  (ver seleccionarResultado): `null` = sin sub-filtro (todas las líneas de
   *  Diferencia), o el `nombre` de un umbral / UMBRAL_LOS_DEMAS. */
  filtroUmbral: string | null = null;

  /** Filtros booleanos GLOBALES (a diferencia de filtroUmbral, no dependen de
   *  `filtroResultado === 'diferencia'`): se combinan con TODOS los demás filtros. */
  filtroPoliza = false;
  filtroCxc = false;

  /** Filtro por estado EXACTO de Fase B (pedido explícito del usuario, 2026-12-30) --
   *  más preciso que "Con póliza"/"Con CxC" (que no distinguen "en espera" de "sin
   *  póliza", ni dejan aislar "no aplica"). Usa `calcularFaseBReal`, NO `faseB(linea)`:
   *  mismo motivo que `tienePolizaEncontrada` (el badge visual siempre es 'diferencia'
   *  en la pestaña Diferencia, sin importar el estado real). */
  filtroFaseB: 'todos' | FaseBEstadoRealUi = 'todos';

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

  /** Modal de vinculación simplificado -- null cuando está cerrado, igual que
   *  `diferenciaAbierta`. Solo necesita el movimiento (no la línea completa). */
  vincularAbierto: MovimientoConCxcs | null = null;

  /** "Ver movimientos de la póliza" (pedido explícito del usuario, 2026-12-30) -- igual
   *  que `vincularAbierto`, el modal hace su propia llamada HTTP; acá solo se guarda qué
   *  póliza/CxC se clickeó. */
  polizaMovimientosAbierto: VerMovimientosPolizaEvent | null = null;

  private _expandedIdx = new Set<number>();

  readonly RESULTADO_LABELS = RESULTADO_LABELS;

  /** Cache de `lineasFiltradas` (ver el getter más abajo) -- solo se recalcula si `lineas`
   *  cambia de referencia o si algún filtro cambia; evita refiltrar el array completo en
   *  cada ciclo de CD, que antes se repetía 2-3 veces por ciclo (una por cada lugar del
   *  template que lee el getter). */
  private _filtradasCacheLineas: LineaConCruce[] | null = null;
  private _filtradasCacheClave = '';
  private _filtradasCache: LineaConCruce[] = [];

  /** Cache de `conteoPorResultado` -- solo depende de `lineas` (nunca de los filtros, ver
   *  docstring del getter original), así que solo se recalcula si cambia la referencia. */
  private _conteoCacheLineas: LineaConCruce[] | null = null;
  private _conteoCache: Record<ConciliacionRealResultadoLinea, number> | null = null;

  /** `faseB(linea)`/`totalCxcs(linea)` se llaman desde el template por cada fila visible, en
   *  cada ciclo de CD -- WeakMap cachea el resultado por objeto `linea` (identidad), sin
   *  necesidad de invalidarlo a mano: al llegar una `lineas` nueva, los objetos viejos dejan de
   *  ser referenciados y el GC se encarga solo. */
  private readonly _faseBCache = new WeakMap<LineaConCruce, FaseBResumenUi>();
  private readonly _totalCxcsCache = new WeakMap<LineaConCruce, number>();

  /** Al reasignar `lineas` (nueva corrida elegida desde el drawer de historial) hay
   *  que resetear todo estado de inspección que apunte a un objeto `LineaConCruce`
   *  de la corrida anterior -- si no, el panel lateral/modal de diferencia/fila
   *  expandida siguen mostrando datos de la corrida vieja. */
  constructor(private readonly _host: ElementRef<HTMLElement>, private readonly _cdr: ChangeDetectorRef) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['lineas']) return;
    this.panelAbierto = null;
    this.diferenciaAbierta = null;
    this.vincularAbierto = null;
    this.polizaMovimientosAbierto = null;
    this._expandedIdx.clear();
    // Cualquier edición de justificación en curso apunta a un objeto `MovimientoConCxcs`
    // de la corrida anterior -- igual que el resto del estado de inspección de arriba, se
    // limpia en cualquier cambio de `lineas` (corrida nueva elegida, o recarga tras guardar).
    this._editandoJustificacion.clear();
    this.drafts = {};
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

  /** Claves para poblar el dropdown del filtro "Fase B" -- mismo criterio que
   *  `resultadoKeys` para Fase A. Las labels ya están expuestas más abajo como
   *  `FASE_B_LABELS_UI` (usadas por el badge de la columna). */
  readonly faseBRealKeys = FASE_B_REAL_KEYS;

  /** Líneas sin movimientos (falta/fuera_mes) quedan fuera en cuanto se filtra por
   *  Facturado/No facturado: no tienen ningún CxC con el que coincidir.
   *
   *  Memoizado (2026-12-22): antes refiltraba `lineas` completo en cada acceso -- con
   *  OnPush siguen siendo pocos los ciclos de CD, pero el template lee este getter 2
   *  veces por ciclo (el `*ngIf` de "sin resultados" y el `*ngFor`), así que sin cache
   *  se filtraba 2 veces lo mismo en cada tecla del buscador. */
  get lineasFiltradas(): LineaConCruce[] {
    const clave = `${this.filtroResultado}|${this.busqueda}|${this.fechaDesde}|${this.fechaHasta}|${this.filtroUmbral}`
      + `|${this.filtroPoliza}|${this.filtroCxc}|${this.filtroFaseB}`;
    if (this.lineas !== this._filtradasCacheLineas || clave !== this._filtradasCacheClave) {
      this._filtradasCacheLineas = this.lineas;
      this._filtradasCacheClave = clave;
      this._filtradasCache = this.lineas.filter(
        (linea) => this._coincideResultado(linea) && this._coincideBusqueda(linea)
          && this._coincideFecha(linea) && this._coincideUmbral(linea)
          && this._coincidePoliza(linea) && this._coincideCxc(linea) && this._coincideFaseB(linea),
      );
    }
    return this._filtradasCache;
  }

  /** Umbral de una línea 'diferencia' (ver clasificarPorUmbral) -- `null` para
   *  cualquier otro `resultado`, donde el sub-filtro por umbral no aplica. */
  umbralDe(linea: LineaConCruce): string | null {
    return linea.resultado === 'diferencia' ? clasificarPorUmbral(linea.diferencia ?? 0, this.umbrales) : null;
  }

  /** Sub-tabs de umbral (solo visibles con filtroResultado==='diferencia', ver el
   *  template): un pill por umbral configurado + "Los demás" al final, con el conteo
   *  en vivo SOLO sobre las líneas 'diferencia' de `lineas[]` (sin el resto de filtros
   *  -- mismo criterio que conteoPorResultado). */
  get conteoPorUmbral(): { nombre: string; total: number }[] {
    const totales = new Map<string, number>();
    for (const u of this.umbrales) totales.set(u.nombre, 0);
    totales.set(UMBRAL_LOS_DEMAS, 0);

    for (const linea of this.lineas) {
      if (linea.resultado !== 'diferencia') continue;
      const nombre = clasificarPorUmbral(linea.diferencia ?? 0, this.umbrales);
      totales.set(nombre, (totales.get(nombre) ?? 0) + 1);
    }

    const ordenados = [...this.umbrales].sort((a, b) => a.limiteSuperior - b.limiteSuperior);
    return [...ordenados.map(u => ({ nombre: u.nombre, total: totales.get(u.nombre) ?? 0 })),
      { nombre: UMBRAL_LOS_DEMAS, total: totales.get(UMBRAL_LOS_DEMAS) ?? 0 }];
  }

  /** Cambia `filtroResultado` desde el template (reemplaza la asignación directa
   *  `filtroResultado = r` que tenían las pestañas de Fase A): al salir de
   *  'diferencia' el sub-filtro por umbral deja de tener sentido -- sin este reset
   *  quedaría un `filtroUmbral` fantasma filtrando en silencio otra pestaña. */
  seleccionarResultado(r: FiltroResultado): void {
    this.filtroResultado = r;
    if (r !== 'diferencia') this.filtroUmbral = null;
  }

  /** Conteos en vivo por `resultado` (Fase A) sobre `lineas[]` SIN aplicar el resto
   *  de los filtros -- son los contadores de las pestañas segmentadas, mismo
   *  criterio que un conteo "a secas" de la corrida completa.
   *
   *  Memoizado (2026-12-22): el template lo lee una vez por pestaña (6 veces por ciclo
   *  de CD) -- sin cache, recorría `lineas` completo 6 veces seguidas por cada acceso. */
  get conteoPorResultado(): Record<ConciliacionRealResultadoLinea, number> {
    if (this.lineas !== this._conteoCacheLineas || !this._conteoCache) {
      this._conteoCacheLineas = this.lineas;
      const out = {} as Record<ConciliacionRealResultadoLinea, number>;
      for (const r of this.resultadoKeys) out[r] = 0;
      for (const linea of this.lineas) out[linea.resultado] += 1;
      this._conteoCache = out;
    }
    return this._conteoCache;
  }

  get hayFiltrosActivos(): boolean {
    return this.filtroResultado !== 'todos' || this.busqueda.trim() !== ''
      || !!this.fechaDesde || !!this.fechaHasta || !!this.filtroUmbral
      || this.filtroPoliza || this.filtroCxc || this.filtroFaseB !== 'todos';
  }

  limpiarFiltros(): void {
    this.filtroResultado = 'todos';
    this.busqueda = '';
    this.fechaDesde = null;
    this.fechaHasta = null;
    this.filtroUmbral = null;
    this.filtroPoliza = false;
    this.filtroCxc = false;
    this.filtroFaseB = 'todos';
  }

  private _coincideResultado(linea: LineaConCruce): boolean {
    if (this.filtroResultado === 'todos') return true;
    return linea.resultado === this.filtroResultado;
  }

  /** Solo restringe cuando ya se está viendo la pestaña Diferencia -- en cualquier
   *  otro `filtroResultado` el sub-filtro de umbral no aplica (ver seleccionarResultado,
   *  que lo resetea a `null` al cambiar de pestaña). */
  private _coincideUmbral(linea: LineaConCruce): boolean {
    if (this.filtroResultado !== 'diferencia' || !this.filtroUmbral) return true;
    return this.umbralDe(linea) === this.filtroUmbral;
  }

  /** Rango de fechas (ambos límites opcionales e inclusivos) -- compara solo la
   *  porción 'yyyy-MM-dd' de `linea.fecha` (ISO, puede traer hora/offset): así un
   *  `fechaHasta` de "el día X" incluye cualquier hora de ese mismo día, en vez de
   *  compararse como string completo contra un `<input type="date">`, que solo
   *  entrega la fecha pelada. */
  private _coincideFecha(linea: LineaConCruce): boolean {
    if (!this.fechaDesde && !this.fechaHasta) return true;
    if (!linea.fecha) return false;

    const fecha = linea.fecha.slice(0, 10);
    if (this.fechaDesde && fecha < this.fechaDesde) return false;
    if (this.fechaHasta && fecha > this.fechaHasta) return false;
    return true;
  }

  /** "Con póliza" -- usa `tienePolizaEncontrada` (conciliacion-manual-ui.util.ts), NO
   *  `faseB(linea).estado==='contabilizada'`: ese estado prioriza 'diferencia' para el
   *  badge visual y por diseño nunca es 'contabilizada' en la pestaña Diferencia, aunque
   *  la línea sí tenga póliza (bug real reportado 2026-12-30). */
  private _coincidePoliza(linea: LineaConCruce): boolean {
    if (!this.filtroPoliza) return true;
    return tienePolizaEncontrada(linea);
  }

  /** "Con CxC vinculada" -- alguno de los movimientos de la línea trae al menos una CxC. */
  private _coincideCxc(linea: LineaConCruce): boolean {
    if (!this.filtroCxc) return true;
    return linea.movimientos.some(m => m.cxcs.length > 0);
  }

  /** Filtro "Fase B" por estado exacto (pedido explícito del usuario, 2026-12-30) --
   *  `calcularFaseBReal`, no `faseB(linea)`: mismo motivo que `_coincidePoliza`. */
  private _coincideFaseB(linea: LineaConCruce): boolean {
    if (this.filtroFaseB === 'todos') return true;
    return calcularFaseBReal(linea).estado === this.filtroFaseB;
  }

  /** Coincide por importe (depósito o retiro, el que no sea cero/null, comparado sin
   *  signo contra su representación en texto -- "5045" matchea "5045.73") o por folio
   *  NUMO de cualquiera de sus movimientos (substring, sin importar mayúsculas). */
  private _coincideBusqueda(linea: LineaConCruce): boolean {
    // Tolera "$130,233.41" -- Math.abs(importe).toString() nunca trae "$" ni comas,
    // así que sin esto el usuario tenía que pelar el monto a mano para que matcheara
    // (bug real reportado: pegar el importe tal como aparece en el estado de cuenta).
    const termino = this.busqueda.trim().toLowerCase().replace(/[$,]/g, '');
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

  abrirVincular(mov: MovimientoConCxcs): void {
    this.vincularAbierto = mov;
  }

  cerrarVincular(): void {
    this.vincularAbierto = null;
  }

  abrirMovimientosPoliza(ev: VerMovimientosPolizaEvent): void {
    this.polizaMovimientosAbierto = ev;
  }

  cerrarMovimientosPoliza(): void {
    this.polizaMovimientosAbierto = null;
  }

  /** El modal de vinculación ya persistió -- se cierra y se avisa al container para que
   *  recargue el cruce completo (mismo criterio que guardarJustificacion/eliminarJustificacion). */
  onVincularGuardado(): void {
    this.cerrarVincular();
    this.vincularGuardado.emit();
  }

  resultadoLabel(resultado: ConciliacionRealResultadoLinea): string {
    return RESULTADO_LABELS[resultado] ?? resultado;
  }

  /** Color del badge de resultado — `diferencia` se bifurca por signo de
   *  `linea.diferencia` (erp-cuadre.util.js#erpDiferencia: montoBanco - saldoErp):
   *  positivo (banco > ERP) sigue rojo, negativo (banco < ERP) pasa a ámbar, como
   *  clase propia (`cmt-badge--diferencia-ambar`, NO alias de `cmt-badge--ambiguo`,
   *  son conceptos distintos). `null`/`undefined`/`0` no debería pasar nunca para
   *  'diferencia' (invariante de dominio), pero cae al rojo de siempre por las dudas.
   *  Cualquier otro `resultado` no cambia. */
  claseBadgeResultado(linea: LineaConCruce): string {
    if (linea.resultado === 'diferencia' && linea.diferencia != null && linea.diferencia < 0) {
      return 'cmt-badge--diferencia-ambar';
    }
    return `cmt-badge--${linea.resultado}`;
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

  /** Total de CxCs de una línea, sumando todos sus movimientos — para mostrar un
   *  contador sin tener que expandir la fila.
   *
   *  Cacheado por objeto `linea` (2026-12-22, ver WeakMap arriba): antes recorría
   *  `movimientos[].cxcs` desde cero en CADA ciclo de CD, por CADA fila visible. */
  totalCxcs(linea: LineaConCruce): number {
    let valor = this._totalCxcsCache.get(linea);
    if (valor === undefined) {
      valor = linea.movimientos.reduce((acc, m) => acc + m.cxcs.length, 0);
      this._totalCxcsCache.set(linea, valor);
    }
    return valor;
  }

  readonly FASE_B_LABELS_UI = FASE_B_LABELS_UI;

  /** Estado de Fase B (columna CONTPAQ) de una línea — ver
   *  conciliacion-manual-ui.util.ts#calcularFaseB (puramente derivado de
   *  movimientos[].cxcs[].polizas[] ya reales, nada inventado).
   *
   *  Cacheado por objeto `linea` (2026-12-22, mismo criterio que totalCxcs). */
  faseB(linea: LineaConCruce): FaseBResumenUi {
    if (!this._faseBCache.has(linea)) this._faseBCache.set(linea, calcularFaseB(linea));
    return this._faseBCache.get(linea)!;
  }

  /** `trackBy` (2026-12-22): evita que Angular destruya/recree el DOM de cada fila cuando
   *  `lineasFiltradas` se recalcula (cambia de filtro/búsqueda) -- `idx` es estable por línea
   *  (viene del backend, ver conciliacion-real.service.js#obtenerCruceConPolizas). */
  trackByIdx(_index: number, linea: LineaConCruce): number {
    return linea.idx;
  }

  async copiar(texto: string | null | undefined, key: string): Promise<void> {
    const ok = await copiarAlPortapapeles(texto);

    this.copiadoKey = key;
    this.copiadoOk = ok;
    // OnPush: la continuación post-`await` corre en un microtask, no en el evento (click)
    // síncrono que originó el método -- igual que el setTimeout de abajo, necesita
    // markForCheck() propio para que el badge "Copiado"/"No se pudo copiar" se pinte.
    this._cdr.markForCheck();
    if (this._copiadoTimeout) clearTimeout(this._copiadoTimeout);
    // OnPush (2026-12-22): un setTimeout NO es un evento "local" del componente -- sin
    // markForCheck() acá, el badge "Copiado ✓" quedaría pegado en pantalla hasta que algún
    // otro evento disparara un ciclo de CD por otra razón.
    this._copiadoTimeout = setTimeout(() => {
      this.copiadoKey = null;
      this._cdr.markForCheck();
    }, 1400);
  }

  estaEditandoJustificacion(movementId: string): boolean {
    return this._editandoJustificacion.has(movementId);
  }

  iniciarEdicionJustificacion(mov: MovimientoConCxcs): void {
    this._editandoJustificacion.add(mov.movementId);
    this.drafts[mov.movementId] = mov.justificacionManual ?? '';
  }

  cancelarEdicionJustificacion(movementId: string): void {
    this._editandoJustificacion.delete(movementId);
    delete this.drafts[movementId];
  }

  puedeGuardarJustificacion(movementId: string): boolean {
    return !!(this.drafts[movementId] ?? '').trim();
  }

  guardarJustificacionClick(mov: MovimientoConCxcs): void {
    const nota = (this.drafts[mov.movementId] ?? '').trim();
    if (!nota) return;
    this.guardarJustificacion.emit({ movimiento: mov, nota });
  }

  eliminarJustificacionClick(mov: MovimientoConCxcs): void {
    this.eliminarJustificacion.emit(mov);
  }

  ngOnDestroy(): void {
    if (this._copiadoTimeout) clearTimeout(this._copiadoTimeout);
    this._toolbarResizeObserver?.disconnect();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.polizaMovimientosAbierto) { this.cerrarMovimientosPoliza(); return; }
    if (this.vincularAbierto) { this.cerrarVincular(); return; }
    if (this.diferenciaAbierta) { this.cerrarDiferencia(); return; }
    if (this.panelAbierto) { this.cerrarPanel(); }
  }
}
