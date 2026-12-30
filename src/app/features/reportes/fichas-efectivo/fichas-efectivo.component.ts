import { Component, OnDestroy, OnInit, ViewEncapsulation } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { AuthService } from '../../../core/services/auth.service';
import { CentrosCostoService, CentroCosto } from '../../../core/services/centros-costo.service';
import { EntidadActivaService } from '../../../core/services/entidad-activa.service';
import { ToastService } from '../../../core/services/toast.service';
import {
  ReportesPorFacturarService, BancoFicha, FichaEfectivo, MontosFicha, CorteFicha, DiaAnteriorFicha, DetalleFicha, GlobalMostradorFicha,
  FichaGuardada, FichaGuardadaResumen, BancoFichaImporte, VentaQuitadaFicha, VentaFueraPlazo, FormatoLiberacion,
  FichaConDepositos, DepositoDeFicha, VentaPorMover, ResultadoMoverFicha,
} from '../../../core/services/reportes-por-facturar.service';

const CLASE_IMPRIMIENDO = 'fe-imprimiendo';
/** Rango máximo de la ficha (igual que el backend): Kore tarda ~3 s por día. */
const MAX_DIAS = 10;

interface RenglonFicha {
  clave: keyof MontosFicha;
  etiqueta: string;
  /** Resta del total (devoluciones, faltante). */
  resta?: boolean;
  /** No suma al total a entregar (depósito en efectivo, saldo a favor). */
  informativo?: boolean;
}

/** Lo que se muestra / imprime: una ficha recién calculada o una guardada. */
/** Total de facturación global en efectivo de un grupo de sucursales (2026-11-26). */
interface TotalGlobal { titulo: string; total: number; porGlobal: { factura: string; importe: number }[] }

/**
 * Sucursales que el reporte "Por facturar" cuenta junto con la de la ficha (2026-11-26, pedido
 * del usuario): PROMOTORIA (I0) se cobra en la caja de CEDIS. Para el total de facturación global.
 */
const SUCURSALES_JUNTAS: Record<string, { nombre: string; series: string[] }> = {
  CEDIS: { nombre: 'PROMOTORIA', series: ['I0'] },
};

interface DesgloseRecibi {
  globales:      (GlobalMostradorFicha & { serie: string; dia: string })[];
  totalGlobales: number;
  secciones:     { clave: string; etiqueta: string; filas: DetalleFicha[]; total: number; sinFactura: number }[];
}

interface FichaVista extends FichaEfectivo {
  folio?: number;
  estado?: 'vigente' | 'cancelada';
  guardada?: FichaGuardada;
}

/** Una tabla del anexo: los cobros / salidas de un renglón de la ficha (2026-11-25). */
interface GrupoAnexo {
  clave:    string;
  etiqueta: string;
  /** Para el renglón "Total …". */
  corta:    string;
  filas:    DetalleFicha[];
  total:    number;
  /** Suma de lo facturado (2026-11-26); null si ningún renglón lo trae (sin factura, fichas viejas). */
  totalFacturado: number | null;
}

/** Logos en public/bancos (Wikimedia Commons); los demás bancos salen con su nombre. */
const LOGOS_BANCO = new Set(['BBVA', 'Banamex', 'Santander', 'Azteca', 'Banorte']);


// "Por facturar" ahora se llama CONSIGNACIÓN y el orden es facturado, consignación,
// cobranza, abonos, venta miscelánea y luego lo demás (2026-11-06, pedido del usuario).
// 2026-11-25 (pedido del usuario): facturado, consignación facturada, cobranza facturado, abonos;
// la consignación SIN factura ya no suma y va al final del anexo.
/** Lo cobrado hasta estos días antes de facturarse no se separa en la ficha (2026-12-30). */
const DIAS_SIN_SEPARAR = 2;

const ETIQUETA_CONCEPTO: Partial<Record<keyof MontosFicha, string>> = {
  efectivoFacturado:   'Facturado',
  consignacionFacturada: 'Consignación facturada',
  efectivoPorFacturar: 'Consignación sin factura',
  cobranzaEfectivo:    'Cobranza facturado',
  abonosEfectivo:      'Abono',
  miscelaneaEfectivo:  'Venta miscelánea',
  cobroOtraSucursal:   'Cobro de otra sucursal',
  cobroOtraSucursalSinFactura: 'Cobro de otra sucursal sin factura',
  facturaCancelada:    'FACTURA CANCELADA',
  devoluciones:        'Devolución',
  devolucionSinFactura: 'Devolución / cancelación sin factura',
  pagoGastos:          'Pago de gastos',
  pagoViaticos:        'Pago de viáticos',
  retiroEfectivo:      'Retiro de efectivo',
  faltante:            'Faltante',
  ventaAgregada:       'Venta agregada (retirada de otra ficha)',
  ventaQuitada:        'Venta retirada de la ficha',
};

/** Renglones que suman y se pueden quitar con el botón "Ventas" (2026-12-17). */
const CONCEPTOS_QUITABLES = new Set<string>(['efectivoFacturado', 'consignacionFacturada', 'cobranzaEfectivo', 'abonosEfectivo', 'miscelaneaEfectivo', 'cobroOtraSucursal']);

/** Categorías entre las que se puede mover una venta (2026-12-22, permiso mover); mismas que el backend. */
const CATEGORIAS_MOVER: { clave: string; etiqueta: string }[] = [
  { clave: 'efectivoFacturado',     etiqueta: 'Efectivo facturado' },
  { clave: 'consignacionFacturada', etiqueta: 'Consignación facturada' },
  { clave: 'cobranzaEfectivo',      etiqueta: 'Cobranza facturado' },
  { clave: 'abonosEfectivo',        etiqueta: 'Abonos en efectivo' },
  { clave: 'miscelaneaEfectivo',    etiqueta: 'Venta miscelánea en efectivo' },
  { clave: 'cobroOtraSucursal',     etiqueta: 'Cobros de otras sucursales' },
];

/**
 * 2026-11-17 (pedido del usuario): ya NO se elige banco ni se captura la
 * denominación; la ficha trae TODOS los bancos de Bancos (con su cuenta) y el
 * importe / total recibido se llenan a mano.
 *
 * "Fichas de efectivo" (2026-11-04, pedido del usuario con la foto de su ficha
 * de entrega a traslado de valores). 2026-11-05: solo sucursal + rango de
 * fechas + banco (los de Bancos) + denominaciones; el efectivo de la CAJA de
 * la sucursal en cada día del rango (corte de caja de Kore) con un ANEXO de
 * cada venta → factura / global. Al imprimir se GUARDA con folio (rastro
 * venta → global → ficha); historial con buscador por folio, remisión o
 * factura / global; cancelar solo administrador.
 * Permiso propio que solo el administrador asigna.
 */
@Component({
  standalone: false,
  selector: 'app-fichas-efectivo',
  templateUrl: './fichas-efectivo.component.html',
  // Sin encapsular: el @media print tiene que alcanzar <body> (todo va con prefijo fe-).
  encapsulation: ViewEncapsulation.None,
})
export class FichasEfectivoComponent implements OnInit, OnDestroy {
  vistaActual: 'nueva' | 'historial' | 'fueraPlazo' | 'depositos' = 'nueva';

  centros: CentroCosto[] = [];
  centroCostoId: number | null = null;
  fechaInicio = this.hoy();
  fechaFin    = this.hoy();

  /** Todos los bancos de Bancos: salen todos en la ficha (2026-11-17). */
  bancos: BancoFicha[] = [];

  generando = false;
  /** 2026-11-27 (pedido del usuario): casilla para ver además el resumen "Recibí efectivo" (como su Excel POR FACTURAR). */
  verEfectivoCobrado = false;
  guardando = false;
  ficha: FichaVista | null = null;
  verAnexo = true;
  /** Desglose de "Recibí efectivo" (2026-12-01, pedido del usuario), visible al abrir. */
  verDesgloseRecibi = true;
  /** Anexo › Actualizar en curso (2026-11-06). */
  actualizandoAnexo = false;

  // Ventana de cancelación (homologada, antes window.prompt).
  cancelarTarget: { id: string; folio: number } | null = null;
  motivoCancelacion = '';
  cancelando = false;

  // Actualizar ficha guardada (2026-12-10): recalcula con los datos actuales y guarda quién.
  actualizarTarget: { id: string; folio: number } | null = null;
  actualizandoFicha = false;

  // Historial
  buscandoHistorial = false;
  historial: FichaGuardadaResumen[] | null = null;
  qHistorial = '';
  centroHistorial: number | null = null;

  readonly esAdmin: boolean;
  /** El usuario solo puede ver algunas sucursales: en el historial no hay "Todas". */
  sucursalesRestringidas = false;
  /** Sin sucursales asignadas y sin "Todas" → no puede consultar ninguna (2026-11-06). */
  sinSucursales = false;
  /** Anexo de ventas: solo administrador o permiso reportes:fichas-efectivo:anexo (el backend tampoco lo manda). */
  readonly puedeAnexo: boolean;
  /** Botón "Ventas" (quitar / agregar ventas): permiso propio reportes:fichas-efectivo:ventas (2026-12-17). */
  readonly puedeVentas: boolean;
  /** Mover ventas de categoría (misma ventana): permiso reportes:fichas-efectivo:mover (2026-12-22). */
  readonly puedeMover: boolean;
  /** Mover ventas a otra ficha guardada: permiso reportes:fichas-efectivo:mover-ficha (2026-12-28). */
  readonly puedeMoverFicha: boolean;
  moverFichaTarget: { id: string; rfc: string } | null = null;
  /** Sección "Fuera de plazo" (autorizar / desbloquear): permiso reportes:fichas-efectivo:fuera-plazo (2026-12-17). */
  readonly puedeFueraPlazo: boolean;
  /** Pestaña "Depósitos" (fichas con sus depósitos de Bancos): permiso reportes:fichas-efectivo:depositos (2026-12-18). */
  readonly puedeDepositos: boolean;
  /** Mensaje de la sucursal bloqueada por ventas fuera de plazo al generar. */
  bloqueo: string | null = null;

  /** Fichas desde 2026-11-25: consignación facturada; la de sin factura ya no suma (va al anexo). */
  readonly renglones: RenglonFicha[] = [
    { clave: 'efectivoFacturado',     etiqueta: 'Efectivo facturado' },
    { clave: 'consignacionFacturada', etiqueta: 'Consignación facturada' },
    { clave: 'cobranzaEfectivo',      etiqueta: 'Cobranza facturado' },
    { clave: 'abonosEfectivo',        etiqueta: 'Abonos en efectivo' },
    { clave: 'miscelaneaEfectivo',    etiqueta: 'Venta miscelánea en efectivo' },
    { clave: 'cobroOtraSucursal',     etiqueta: 'Cobros de otras sucursales' },
    // 2026-12-17 (botón "Ventas"): ventas quitadas de otra ficha que se agregan a ésta.
    { clave: 'ventaAgregada',         etiqueta: 'Ventas agregadas (retiradas de otra ficha)' },
    { clave: 'devoluciones',          etiqueta: 'Menos: devoluciones en efectivo', resta: true },
    // 2026-11-26 (decisión del usuario): gastos y viáticos pagados de la caja restan.
    { clave: 'pagoGastos',            etiqueta: 'Menos: pago de gastos', resta: true },
    { clave: 'pagoViaticos',          etiqueta: 'Menos: pago de viáticos', resta: true },
    { clave: 'retiroEfectivo',        etiqueta: 'Menos: retiro de efectivo', resta: true },
    { clave: 'faltante',              etiqueta: 'Menos: faltante en el cierre de caja', resta: true },
  ];

  /** Fichas guardadas antes del 2026-11-25: la consignación (sin factura) sí sumaba. */
  readonly renglonesAnteriores: RenglonFicha[] = [
    { clave: 'efectivoFacturado',   etiqueta: 'Efectivo facturado' },
    { clave: 'efectivoPorFacturar', etiqueta: 'Efectivo consignación' },
    { clave: 'cobranzaEfectivo',    etiqueta: 'Cobranza en efectivo' },
    { clave: 'abonosEfectivo',      etiqueta: 'Abonos en efectivo' },
    { clave: 'miscelaneaEfectivo',  etiqueta: 'Venta miscelánea en efectivo' },
    { clave: 'cobroOtraSucursal',   etiqueta: 'Cobros de otras sucursales' },
    { clave: 'devoluciones',        etiqueta: 'Menos: devoluciones en efectivo', resta: true },
    { clave: 'retiroEfectivo',      etiqueta: 'Menos: retiro de efectivo', resta: true },
    { clave: 'faltante',            etiqueta: 'Menos: faltante en el cierre de caja', resta: true },
  ];

  /** No suman: se muestran aparte, solo de referencia. */
  readonly informativos: RenglonFicha[] = [
    { clave: 'depositoEfectivo', etiqueta: 'Depósito en efectivo (no pasa por la caja)', informativo: true },
    { clave: 'saldoFavor',       etiqueta: 'Saldo a favor aplicado (no es efectivo)', informativo: true },
    // 2026-11-26: lo cobrado de más sobre lo facturado en las globales (BN de Kore); no se deposita.
    { clave: 'bonificacionGlobal', etiqueta: 'Bonificación de globales BN (cobrado que no se factura ni se deposita)', informativo: true },
    // 2026-11-27: devolución antes de timbrar la global que quedó como saldo a favor del cliente.
    { clave: 'saldoFavorDevolucion', etiqueta: 'Devoluciones que quedaron como saldo a favor (efectivo en caja sin factura)', informativo: true },
    // 2026-12-14: retiro por devolución / cancelación (RETD) de una venta sin factura; no se resta.
    { clave: 'devolucionSinFactura', etiqueta: 'Saldo a favor por devolución o cancelación sin factura (retirado en efectivo, no se resta)', informativo: true },
  ];

  private readonly destroy$ = new Subject<void>();

  constructor(
    private svc: ReportesPorFacturarService,
    private centrosSvc: CentrosCostoService,
    private entidadActiva: EntidadActivaService,
    private toast: ToastService,
    private auth: AuthService,
  ) {
    this.esAdmin = auth.hasPermission('*');
    this.puedeAnexo = auth.hasPermission('reportes:fichas-efectivo:anexo');
    this.puedeVentas = auth.hasPermission('reportes:fichas-efectivo:ventas');
    this.puedeMover = auth.hasPermission('reportes:fichas-efectivo:mover');
    this.puedeMoverFicha = auth.hasPermission('reportes:fichas-efectivo:mover-ficha');
    this.puedeFueraPlazo = auth.hasPermission('reportes:fichas-efectivo:fuera-plazo');
    this.puedeDepositos = auth.hasPermission('reportes:fichas-efectivo:depositos');
    this.puedeConciliar = auth.hasPermission('reportes:fichas-efectivo:conciliar');
  }

  ngOnInit(): void {
    this.centrosSvc.list().subscribe({
      next: cs => {
        // Usuario con sucursales asignadas (2026-11-05): solo ve las suyas — también el administrador.
        // 2026-11-06: casilla "Todas" = todas; sin ella solo las asignadas ([] = ninguna).
        const todas = this.auth.currentUser.todasSucursales === true;
        const permitidas = this.auth.currentUser.sucursalIds ?? [];
        this.centros = cs.filter(c => c.isActive && c.serieFacturacion && (todas || permitidas.includes(c.id)))
          .sort((a, b) => a.sucursal.localeCompare(b.sucursal));
        this.sucursalesRestringidas = !todas;
        this.sinSucursales = !todas && !permitidas.length;
        if (this.centros.length === 1) { this.centroCostoId = this.centros[0].id; this.centroHistorial = this.centros[0].id; }
      },
    });
    this.svc.bancosParaFicha().subscribe({
      next: bs => { this.bancos = bs; },
      error: () => this.toast.error('No se pudieron traer los bancos'),
    });
    this.entidadActiva.entidadActiva$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.nuevaFicha(); this.historial = null; this.fp = null; this.dep = null;
      if (this.puedeFueraPlazo) this.cargarFueraPlazo();
    });
  }

  ngOnDestroy(): void {
    document.body.classList.remove(CLASE_IMPRIMIENDO);
    this.destroy$.next();
    this.destroy$.complete();
  }

  private hoy(): string {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  }

  private get rfc(): string | null {
    return this.entidadActiva.snapshot?.rfc ?? null;
  }

  /** Una ficha guardada se ve en modo lectura (no se editan banco ni denominaciones). */
  get soloLectura(): boolean {
    return !!this.ficha?.folio;
  }

  limpiar(): void {
    if (!this.soloLectura) this.ficha = null;
  }

  nuevaFicha(): void {
    this.ficha = null;
    this.vistaActual = 'nueva';
  }

  generar(): void {
    const rfc = this.rfc;
    if (!rfc) { this.toast.error('Selecciona una empresa'); return; }
    if (this.centroCostoId == null) { this.toast.error('Elige la sucursal'); return; }
    if (!this.fechaInicio || !this.fechaFin || this.fechaFin < this.fechaInicio) { this.toast.error('Revisa las fechas'); return; }
    const dias = Math.round((Date.parse(this.fechaFin + 'T00:00:00Z') - Date.parse(this.fechaInicio + 'T00:00:00Z')) / 86400000) + 1;
    if (dias > MAX_DIAS) { this.toast.error(`El rango no puede pasar de ${MAX_DIAS} días (elegiste ${dias})`); return; }
    this.generando = true;
    this.ficha = null;
    this.bloqueo = null;
    this.svc.generarFicha({ rfc, centroCostoId: this.centroCostoId, fechaInicio: this.fechaInicio, fechaFin: this.fechaFin }).subscribe({
      next: f => {
        this.generando = false;
        this.ficha = f;
      },
      error: err => {
        this.generando = false;
        // Fuera de plazo (2026-12-17): sucursal bloqueada → aviso fijo en la pantalla, no solo un toast.
        if (err?.error?.code === 'FICHA_BLOQUEADA_FUERA_PLAZO') { this.bloqueo = err.error.error || err.error.message; return; }
        this.toast.error(err?.error?.error || err?.error?.message || 'No se pudo generar la ficha');
      },
    });
  }

  // ── Fuera de plazo (2026-12-17, pedido del usuario) ─────────────────────────────────────
  // Ventas retiradas que pasaron el periodo de Alertas de efectivo sin agregarse: bloquean su sucursal.
  // Quien tiene el permiso las autoriza con el motivo del vencimiento; van obligatorias en la siguiente ficha.
  /** Historial de ventas retiradas (2026-12-23): ventana abierta y texto del buscador. */
  histVenta: { rfc: string; ventaId: string | null; q: string | null } | null = null;
  textoHistVenta = '';

  verHistorialVenta(ventaId: string | null, ev?: Event): void {
    ev?.stopPropagation();
    const rfc = this.rfc;
    const q = this.textoHistVenta.trim();
    if (!rfc || (!ventaId && q.length < 4)) return;
    this.histVenta = { rfc, ventaId, q: ventaId ? null : q };
  }

  fp: VentaFueraPlazo[] | null = null;
  fpDesde: string | null = null;
  cargandoFP = false;
  selFP = new Set<string>();
  motivoFP = '';
  autorizandoFP = false;

  // ── Depósitos de cada ficha (2026-12-18) ──────────────────────────────────
  // Fichas guardadas con los movimientos de Bancos que tienen su folio en el campo Ficha o que se
  // ligaron con "Ficha de efectivo +". Cubierto = depósitos + cargos (cheques pagados con el efectivo).
  dep: FichaConDepositos[] | null = null;
  depCentro: number | null = null;
  depEstado: 'vigente' | 'cancelada' | null = 'vigente';
  depRelacion: 'con' | 'sin' | 'todas' = 'con';
  depCuadre: 'cuadra' | 'falta' | 'sobra' | 'manual' | null = null;
  depQ = '';
  depPagina = 1;
  depPorPagina = 20;
  depTotal = 0;
  depConteo: { con: number; sin: number; cuadra: number; falta: number; sobra: number; manual?: number } = { con: 0, sin: 0, cuadra: 0, falta: 0, sobra: 0, manual: 0 };
  depTolerancia = 1;
  cargandoDep = false;

  verDepositos(): void {
    this.vistaActual = 'depositos';
    if (!this.dep) this.buscarDepositos();
  }

  get depPaginas(): number {
    return Math.max(1, Math.ceil(this.depTotal / this.depPorPagina));
  }

  filtrarDep(campo: 'estado' | 'relacion' | 'cuadre', valor: any): void {
    if (campo === 'estado') this.depEstado = valor;
    if (campo === 'relacion') { this.depRelacion = valor; if (valor === 'sin') this.depCuadre = null; }
    if (campo === 'cuadre') this.depCuadre = valor;
    this.buscarDepositos();
  }

  buscarDepositos(pagina = 1): void {
    const rfc = this.rfc;
    if (!rfc) { this.toast.error('Selecciona una empresa'); return; }
    this.cargandoDep = true;
    this.svc.fichasDepositos({
      rfc, centroCostoId: this.depCentro, q: this.depQ.trim(), estado: this.depEstado,
      relacion: this.depRelacion, cuadre: this.depCuadre, pagina, porPagina: this.depPorPagina,
    }).subscribe({
      next: r => {
        this.cargandoDep = false;
        this.dep = r.items; this.depTotal = r.total; this.depPagina = r.pagina;
        this.depConteo = r.conteo; this.depTolerancia = r.tolerancia;
      },
      error: err => { this.cargandoDep = false; this.toast.error(err?.error?.message || 'No se pudieron traer los depósitos de las fichas'); },
    });
  }

  irPaginaDep(p: number): void {
    const destino = Math.min(Math.max(p, 1), this.depPaginas);
    if (destino !== this.depPagina) this.buscarDepositos(destino);
  }

  cambiarPorPaginaDep(n: number): void {
    this.depPorPagina = Number(n) || 20;
    this.buscarDepositos();
  }

  /** Ficha abierta en la ventana del desglose (pestaña Depósitos). */
  depVer: FichaConDepositos | null = null;

  verDesgloseDep(f: FichaConDepositos): void {
    this.cerrarConciliar();
    this.depVer = f;
  }

  porIdFicha(_: number, f: FichaConDepositos): string {
    return f.id;
  }

  comoTexto(d: DepositoDeFicha): string {
    return d.como === 'ligado' ? 'Ligado (Ficha de efectivo +)' : d.como === 'ambos' ? 'Folio escrito y ligado' : 'Folio escrito en Ficha';
  }

  cuadreTexto(f: FichaConDepositos): string {
    return { cuadra: 'Cuadra', falta: 'Falta', sobra: 'Sobra', sin: 'Sin depósitos', manual: 'Conciliada manualmente' }[f.cuadre];
  }

  // ── Faltantes: conciliar a mano (2026-12-30, pedido del usuario) ───────────
  /** Permiso reportes:fichas-efectivo:conciliar. */
  readonly puedeConciliar: boolean;
  /** Ficha con el formulario abierto (del apartado Faltantes). */
  concAbierta: string | null = null;
  concMotivo = '';
  guardandoConc = false;

  /** El apartado sale si falta o sobra depósito, o si ya se concilió a mano alguna vez. */
  tieneFaltantes(f: FichaConDepositos): boolean {
    return f.cuadre === 'falta' || f.cuadre === 'sobra' || f.cuadre === 'manual' || !!f.conciliacionHistorial?.length;
  }

  abrirConciliar(f: FichaConDepositos): void {
    this.concAbierta = f.id;
    this.concMotivo = '';
  }

  cerrarConciliar(): void {
    if (this.guardandoConc) return;
    this.concAbierta = null;
    this.concMotivo = '';
  }

  /** Concilia la ficha o, si ya lo está, quita la conciliación. */
  guardarConciliacion(f: FichaConDepositos): void {
    const rfc = this.rfc;
    const motivo = this.concMotivo.trim();
    if (!rfc || this.guardandoConc) return;
    if (motivo.length < 5) { this.toast.error('Escribe el motivo (mínimo 5 caracteres)'); return; }
    const deshacer = f.cuadre === 'manual';
    this.guardandoConc = true;
    (deshacer ? this.svc.deshacerConciliacionFicha(rfc, f.id, motivo) : this.svc.conciliarFicha(rfc, f.id, motivo, f.diferencia)).subscribe({
      next: r => {
        this.guardandoConc = false;
        this.cerrarConciliar();
        if (this.depVer?.id === r.id) this.depVer = r;
        if (this.depFicha?.id === r.id) this.depFicha = r;
        this.toast.success(`Ficha ${this.folioTexto(r.folio)}: ${deshacer ? 'se quitó la conciliación manual' : 'conciliada manualmente'}`);
        if (this.dep) this.buscarDepositos(this.depPagina); // contadores y filtro de la pestaña Depósitos
      },
      error: err => { this.guardandoConc = false; this.toast.error(err?.error?.message || err?.error?.error || 'No se pudo guardar la conciliación'); },
    });
  }

  verFueraPlazo(): void {
    this.vistaActual = 'fueraPlazo';
    this.cargarFueraPlazo();
  }

  cargarFueraPlazo(): void {
    const rfc = this.rfc;
    if (!rfc || !this.puedeFueraPlazo) return;
    this.cargandoFP = true;
    this.svc.fueraPlazo(rfc).subscribe({
      next: r => {
        this.cargandoFP = false; this.fp = r.ventas ?? []; this.fpDesde = r.desde ?? null; this.fpLiberadas = r.liberadas ?? []; this.agruparLiberaciones();
        const vivas = new Set(this.fp.filter(v => !v.autorizada).map(v => v.id));
        this.selFP = new Set([...this.selFP].filter(id => vivas.has(id)));
      },
      error: err => { this.cargandoFP = false; this.fp = []; this.toast.error(err?.error?.error || err?.error?.message || 'No se pudieron traer las ventas fuera de plazo'); },
    });
  }

  get fpPorAutorizar(): VentaFueraPlazo[] { return (this.fp ?? []).filter(v => !v.autorizada); }
  get fpAutorizadas(): VentaFueraPlazo[] { return (this.fp ?? []).filter(v => !!v.autorizada); }
  get sucursalesBloqueadas(): string[] { return [...new Set(this.fpPorAutorizar.map(v => v.sucursal || '—'))]; }
  get sumaFP(): number {
    return Math.round(this.fpPorAutorizar.filter(v => this.selFP.has(v.id)).reduce((s, v) => s + v.importe, 0) * 100) / 100;
  }

  alternarFP(v: VentaFueraPlazo): void {
    if (v.autorizada) return;
    if (this.selFP.has(v.id)) this.selFP.delete(v.id); else this.selFP.add(v.id);
  }

  todasFP(marcar: boolean): void {
    this.selFP = marcar ? new Set(this.fpPorAutorizar.map(v => v.id)) : new Set();
  }

  get motivoNoAutorizar(): string | null {
    if (!this.selFP.size) return 'Selecciona las ventas a autorizar';
    if (this.motivoFP.trim().length < 10) return 'Escribe por qué venció el plazo (al menos 10 letras)';
    return null;
  }

  autorizarFP(): void {
    const rfc = this.rfc;
    const m = this.motivoNoAutorizar;
    if (!rfc || m) { if (m) this.toast.error(m); return; }
    this.autorizandoFP = true;
    this.svc.autorizarFueraPlazo(rfc, [...this.selFP], this.motivoFP.trim()).subscribe({
      next: r => {
        this.autorizandoFP = false;
        const n = r.autorizadas?.length ?? 0;
        this.toast.success(`${n === 1 ? '1 venta autorizada' : `${n} ventas autorizadas`}: se agregarán a la siguiente ficha de su sucursal`);
        this.selFP = new Set();
        this.motivoFP = '';
        this.bloqueo = null;
        this.cargarFueraPlazo();
      },
      error: err => { this.autorizandoFP = false; this.toast.error(err?.error?.error || err?.error?.message || 'No se pudieron autorizar'); },
    });
  }

  // ── Liberar sin agregar (2026-12-17, pedido del usuario) ─────────────────────────────────
  // Quien desbloquea decide: agregar (autorizar) o NO agregar. Si no, una ventana flotante con el número
  // de autorización y un formato que debe llenar; al guardarlo se desbloquea.
  fpLiberadas: VentaFueraPlazo[] = [];
  libVentana: { numero: string; ventas: VentaFueraPlazo[]; guardada: boolean; siguenBloqueadas: number; en: string | null } | null = null;
  libDestinos: { clave: string; texto: string }[] = [];
  libForm: FormatoLiberacion = { destino: '', responsable: '', referencia: '', explicacion: '', confirmo: false };
  liberandoFP = false;

  get nombreUsuario(): string {
    const u = this.auth.currentUser as { nombre?: string; email?: string } | null;
    return u?.nombre || u?.email || '';
  }

  /** Abre la ventana del formato (solo ventas de una sucursal). */
  abrirLiberar(): void {
    const m = this.motivoNoAutorizar;
    if (m) { this.toast.error(m); return; }
    const ventas = this.fpPorAutorizar.filter(v => this.selFP.has(v.id));
    if (new Set(ventas.map(v => v.centroCostoId)).size > 1) {
      this.toast.error('Una autorización es de una sola sucursal: selecciona ventas de la misma sucursal');
      return;
    }
    this.svc.siguienteLiberacion().subscribe({
      next: r => {
        this.libDestinos = Object.entries(r.destinos ?? {}).map(([clave, texto]) => ({ clave, texto }));
        this.libForm = { destino: '', responsable: '', referencia: '', explicacion: '', confirmo: false };
        this.libVentana = { numero: r.numero, ventas, guardada: false, siguenBloqueadas: 0, en: null };
      },
      error: err => this.toast.error(err?.error?.error || err?.error?.message || 'No se pudo abrir la autorización'),
    });
  }

  cerrarLiberar(): void {
    if (this.liberandoFP || this.revirtiendoLib) return;
    this.libVentana = null;
    this.libDesdeVer = false;
    this.pidiendoRevertir = false;
  }

  get libTotal(): number {
    return Math.round((this.libVentana?.ventas ?? []).reduce((s, v) => s + v.importe, 0) * 100) / 100;
  }

  get libFalta(): string | null {
    const f = this.libForm;
    if (!f.destino) return 'Elige qué pasó con el efectivo';
    if (f.responsable.trim().length < 3) return 'Escribe el nombre del responsable';
    if (f.destino === 'deposito_otro_medio' && !f.referencia.trim()) return 'Escribe la referencia o folio del depósito';
    if (f.explicacion.trim().length < 20) return 'Explica por qué no se agregan (al menos 20 letras)';
    if (!f.confirmo) return 'Marca la confirmación';
    return null;
  }

  guardarLiberacion(): void {
    const rfc = this.rfc;
    const v = this.libVentana;
    if (!rfc || !v || v.guardada) return;
    const falta = this.libFalta;
    if (falta) { this.toast.error(falta); return; }
    this.liberandoFP = true;
    const f = { ...this.libForm, responsable: this.libForm.responsable.trim(), referencia: this.libForm.referencia.trim(), explicacion: this.libForm.explicacion.trim() };
    this.svc.liberarFueraPlazo(rfc, v.ventas.map(x => x.id), this.motivoFP.trim(), f).subscribe({
      next: r => {
        this.liberandoFP = false;
        this.libDesdeVer = false;
        this.libVentana = { ...v, numero: r.numero, ventas: r.liberadas, guardada: true, siguenBloqueadas: r.siguenBloqueadas, en: r.liberadas[0]?.liberacion?.en ?? new Date().toISOString() };
        this.toast.success(`Autorización ${r.numero} guardada: ${r.siguenBloqueadas ? 'la sucursal sigue bloqueada por otras ventas' : 'sucursal desbloqueada'}`);
        this.selFP = new Set();
        this.motivoFP = '';
        this.bloqueo = null;
        this.cargarFueraPlazo();
      },
      error: err => { this.liberandoFP = false; this.toast.error(err?.error?.error || err?.error?.message || 'No se pudo guardar la autorización'); },
    });
  }

  /**
   * Liberadas agrupadas por autorización (tabla de la sección). Se calcula UNA vez al cargar: antes era
   * un getter que armaba objetos nuevos en cada revisión de Angular, la tabla se volvía a dibujar al
   * presionar el botón y el clic de "👁 Ver" se perdía (2026-12-18, "no abre nada").
   */
  fpLiberacionesAgrupadas: { numero: string; ventas: VentaFueraPlazo[]; total: number }[] = [];

  private agruparLiberaciones(): void {
    const m = new Map<string, VentaFueraPlazo[]>();
    for (const v of this.fpLiberadas) {
      const k = v.liberacion?.numero ?? '—';
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(v);
    }
    this.fpLiberacionesAgrupadas = [...m.entries()].map(([numero, ventas]) => ({ numero, ventas, total: Math.round(ventas.reduce((s, x) => s + x.importe, 0) * 100) / 100 }));
  }

  porNumero(_: number, g: { numero: string }): string {
    return g.numero;
  }

  /** true = la ventana se abrió desde "👁 Ver" (no recién guardada): no se muestra el aviso de guardado. */
  libDesdeVer = false;
  /** Revertir la autorización abierta (2026-12-18). */
  revirtiendoLib = false;
  pidiendoRevertir = false;
  motivoRevertir = '';

  verLiberacion(g: { numero: string; ventas: VentaFueraPlazo[] }): void {
    this.libDesdeVer = true;
    this.pidiendoRevertir = false;
    this.motivoRevertir = '';
    this.libVentana = { numero: g.numero, ventas: g.ventas, guardada: true, siguenBloqueadas: 0, en: g.ventas[0]?.liberacion?.en ?? null };
  }

  revertirLiberacion(): void {
    const rfc = this.rfc;
    const v = this.libVentana;
    if (!rfc || !v?.guardada) return;
    const motivo = this.motivoRevertir.trim();
    if (motivo.length < 10) { this.toast.error('Escribe por qué se revierte (al menos 10 letras)'); return; }
    this.revirtiendoLib = true;
    this.svc.revertirLiberacion(rfc, v.numero, motivo).subscribe({
      next: r => {
        this.revirtiendoLib = false;
        this.pidiendoRevertir = false;
        this.libVentana = null;
        this.toast.success(`Autorización ${r.numero} revertida: ${r.revertidas} ventas regresaron a Por autorizar${r.bloqueada ? ` y ${r.sucursal || 'la sucursal'} quedó bloqueada otra vez` : ''}`);
        this.cargarFueraPlazo();
      },
      error: err => { this.revirtiendoLib = false; this.toast.error(err?.error?.error || err?.error?.message || 'No se pudo revertir la autorización'); },
    });
  }

  /** Imprime la autorización (formato en una ventana aparte). */
  imprimirLiberacion(): void {
    const v = this.libVentana;
    if (!v?.guardada) return;
    const l = v.ventas[0]?.liberacion;
    const e = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
    const $ = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
    const dia = (d: string) => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—';
    const filas = v.ventas.map(x => `<tr><td>${e(dia(x.dia))}</td><td>${e(x.remision || '—')}</td><td>${e(x.factura || '—')}</td><td>${e(x.cliente || '—')}</td><td>${e(x.fichaQuitaFolio ? 'Ficha ' + x.fichaQuitaFolio : '—')}</td><td class="n">${e($(x.importe))}</td></tr>`).join('');
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Autorización ${e(v.numero)}</title><style>
      body{font:13px/1.45 Arial,sans-serif;color:#111;margin:24px}h1{font-size:20px;margin:0}.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111;padding-bottom:8px;margin-bottom:14px}
      .num{font-size:18px;font-weight:700;border:2px solid #111;padding:6px 12px}.g{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;margin-bottom:12px}.g b{display:block;font-size:11px;color:#555;text-transform:uppercase}
      table{width:100%;border-collapse:collapse;margin:8px 0 14px}th,td{border:1px solid #999;padding:4px 6px;text-align:left}th{background:#eee;font-size:11px}.n{text-align:right}
      .caja{border:1px solid #999;padding:8px 10px;margin-bottom:10px;white-space:pre-wrap}.firmas{display:flex;gap:40px;margin-top:60px}.firmas div{flex:1;border-top:1px solid #111;text-align:center;padding-top:4px}
    </style></head><body>
      <div class="top"><div><h1>Autorización de liberación de ventas fuera de plazo</h1><div>NUMO · Fichas de efectivo</div></div><div class="num">${e(v.numero)}</div></div>
      <div class="g"><div><b>Sucursal</b>${e(v.ventas[0]?.sucursal || '—')}</div><div><b>Fecha</b>${e(v.en ? new Date(v.en).toLocaleString('es-MX') : '—')}</div>
      <div><b>Autorizó</b>${e(l?.por || '—')}</div><div><b>Total liberado</b>${e($(v.ventas.reduce((s, x) => s + x.importe, 0)))}</div>
      <div><b>Qué pasó con el efectivo</b>${e(l?.destinoTexto || '—')}</div><div><b>Responsable</b>${e(l?.responsable || '—')}</div>
      <div><b>Referencia</b>${e(l?.referencia || '—')}</div><div><b>Ventas</b>${v.ventas.length}</div></div>
      <table><thead><tr><th>Día</th><th>Remisión</th><th>Factura</th><th>Cliente</th><th>Se retiró en</th><th class="n">Importe</th></tr></thead><tbody>${filas}</tbody></table>
      <b>Por qué venció el plazo</b><div class="caja">${e(v.ventas[0]?.autorizada?.motivo || '—')}</div>
      <b>Por qué no se agregan</b><div class="caja">${e(l?.explicacion || '—')}</div>
      <p>Estas ventas no se agregan a ninguna ficha de efectivo y la sucursal queda desbloqueada por ellas.</p>
      <div class="firmas"><div>Autorizó: ${e(l?.por || '')}</div><div>Responsable: ${e(l?.responsable || '')}</div></div>
    </body></html>`;
    const w = window.open('', '_blank', 'width=900,height=1000');
    if (!w) { this.toast.error('El navegador bloqueó la ventana de impresión; permite las ventanas emergentes'); return; }
    w.document.open(); w.document.write(html); w.document.close();
    w.focus(); setTimeout(() => w.print(), 300);
  }

  /** Suma de las fuera de plazo autorizadas que entran obligatorias en la ficha generada. */
  sumaObligatorias(f: FichaEfectivo): number {
    return Math.round((f.fueraPlazoAutorizadas ?? []).reduce((s, v) => s + v.importe, 0) * 100) / 100;
  }

  // ── Botón "Ventas" (2026-12-17, pedido del usuario) ─────────────────────────────────────
  // Ventana dividida: a la izquierda "Agregar" (ventas quitadas de la sucursal, pendientes) y a la
  // derecha "Quitar" (ventas facturadas que suman en la ficha). Con el motivo de las que se quitan,
  // "Guardar e imprimir" ajusta la ficha, la guarda con folio y la imprime.
  ventanaVentas = false;
  pendientes: VentaQuitadaFicha[] | null = null;
  /** Periodo de Alertas de efectivo: desde qué día salen las quitadas en "Agregar" (null = todas). */
  pendientesDesde: string | null = null;
  cargandoPendientes = false;
  selQuitar = new Set<string>();
  selAgregar = new Set<string>();
  motivoQuitar = '';
  filtroVentas = '';
  /** 2026-12-17 (pedido del usuario): buscador y motivo obligatorio del lado "Agregar". */
  filtroAgregar = '';
  motivoAgregar = '';
  /** Mover de categoría (2026-12-22): clave de la venta → categoría destino. */
  readonly categoriasMover = CATEGORIAS_MOVER;
  selMover = new Map<string, string>();
  motivoMover = '';
  filtroMover = '';
  /** Pestaña de la ventana Ventas (con ambos permisos se elige; si no, solo hay una). */
  pestanaVentas: 'ajustar' | 'mover' = 'ajustar';

  abrirVentas(): void {
    const rfc = this.rfc;
    if (!this.ficha || !rfc) return;
    this.ventanaVentas = true;
    this.selQuitar = new Set();
    this.selAgregar = new Set();
    this.motivoQuitar = '';
    this.filtroVentas = '';
    this.filtroAgregar = '';
    this.motivoAgregar = '';
    this.selMover = new Map();
    this.motivoMover = '';
    this.filtroMover = '';
    this.pestanaVentas = this.puedeVentas ? 'ajustar' : 'mover';
    // Solo con permiso de mover: no hay lado Agregar (las obligatorias entran al guardar).
    if (!this.puedeVentas) { this.pendientes = []; this.cargandoPendientes = false; return; }
    this.pendientes = null;
    this.cargandoPendientes = true;
    this.svc.ventasQuitadas(rfc, this.ficha.centroCostoId).subscribe({
      next: r => {
        this.cargandoPendientes = false; this.pendientes = r.ventas ?? []; this.pendientesDesde = r.desde ?? null;
        // Fuera de plazo autorizadas: van marcadas y no se pueden desmarcar.
        for (const v of this.pendientes) if (v.obligatoria) this.selAgregar.add(v.id);
      },
      error: err => { this.cargandoPendientes = false; this.pendientes = []; this.toast.error(err?.error?.message || 'No se pudieron traer las ventas retiradas'); },
    });
  }

  cerrarVentas(): void {
    if (!this.guardando) this.ventanaVentas = false;
  }

  claveVenta(d: DetalleFicha): string {
    return [d.serie, d.dia, d.concepto, d.remision ?? '', d.cobro ?? ''].join('|');
  }

  importeVenta(d: DetalleFicha): number {
    return d.facturado ?? d.importe ?? 0;
  }

  /** Renglones que suman (lado "Quitar"), con el filtro de texto. */
  ventasQueSuman(f: FichaVista): DetalleFicha[] {
    const q = this.filtroVentas.trim().toUpperCase();
    return (f.detalle ?? []).filter(d => CONCEPTOS_QUITABLES.has(d.concepto as string)
      && (!q || [d.remision, d.factura, d.cliente, d.cobro].some(x => String(x ?? '').toUpperCase().includes(q))));
  }

  /** Ventas quitadas pendientes (lado "Agregar"), con el buscador. */
  pendientesFiltradas(): VentaQuitadaFicha[] {
    const q = this.filtroAgregar.trim().toUpperCase();
    return (this.pendientes ?? []).filter(v => !q || [v.remision, v.factura, v.cliente, v.cobro, v.motivo, v.fichaQuitaFolio, v.quitadaPor]
      .some(x => String(x ?? '').toUpperCase().includes(q)));
  }

  alternarQuitar(d: DetalleFicha): void {
    const k = this.claveVenta(d);
    if (this.selQuitar.has(k)) this.selQuitar.delete(k); else { this.selQuitar.add(k); this.selMover.delete(k); }
  }

  /** Renglones que suman (sección "Mover de categoría"), con su buscador. */
  ventasPorMover(f: FichaVista): DetalleFicha[] {
    const q = this.filtroMover.trim().toUpperCase();
    return (f.detalle ?? []).filter(d => CONCEPTOS_QUITABLES.has(d.concepto as string)
      && (!q || [d.remision, d.factura, d.cliente, d.cobro].some(x => String(x ?? '').toUpperCase().includes(q))));
  }

  elegirCategoria(d: DetalleFicha, a: string): void {
    const k = this.claveVenta(d);
    if (!a || a === d.concepto) this.selMover.delete(k); else this.selMover.set(k, a);
  }

  /** Lo que se mueve, junto por origen → destino (para el resumen). */
  get resumenMover(): { texto: string; n: number; importe: number }[] {
    const nombre = (c: string) => CATEGORIAS_MOVER.find(x => x.clave === c)?.etiqueta ?? c;
    const m = new Map<string, { texto: string; n: number; importe: number }>();
    for (const d of this.ficha?.detalle ?? []) {
      const a = CONCEPTOS_QUITABLES.has(d.concepto as string) ? this.selMover.get(this.claveVenta(d)) : undefined;
      if (!a) continue;
      const texto = `${nombre(d.concepto as string)} → ${nombre(a)}`;
      const r = m.get(texto) ?? { texto, n: 0, importe: 0 };
      r.n++; r.importe = Math.round((r.importe + this.importeVenta(d)) * 100) / 100;
      m.set(texto, r);
    }
    return [...m.values()];
  }

  etiquetaMovidaDe(d: DetalleFicha): string {
    return (d.conceptoMovidoDe && ETIQUETA_CONCEPTO[d.conceptoMovidoDe]) || String(d.conceptoMovidoDe ?? '');
  }

  alternarAgregar(v: VentaQuitadaFicha): void {
    if (v.obligatoria) return;
    if (this.selAgregar.has(v.id)) this.selAgregar.delete(v.id); else this.selAgregar.add(v.id);
  }

  get sumaQuitar(): number {
    const f = this.ficha;
    if (!f) return 0;
    return Math.round((f.detalle ?? []).filter(d => CONCEPTOS_QUITABLES.has(d.concepto as string) && this.selQuitar.has(this.claveVenta(d)))
      .reduce((s, d) => s + this.importeVenta(d), 0) * 100) / 100;
  }

  get sumaAgregar(): number {
    return Math.round((this.pendientes ?? []).filter(v => this.selAgregar.has(v.id)).reduce((s, v) => s + v.importe, 0) * 100) / 100;
  }

  get nuevoTotal(): number {
    return Math.round(((this.ficha?.totales.totalEntregar ?? 0) - this.sumaQuitar + this.sumaAgregar) * 100) / 100;
  }

  get motivoNoAjustar(): string | null {
    if (!this.selQuitar.size && !this.selAgregar.size && !this.selMover.size) {
      return this.puedeVentas ? `Selecciona ventas para retirar${this.puedeMover ? ', agregar o mover' : ' o agregar'}` : 'Elige la nueva categoría de alguna venta';
    }
    if (this.selMover.size && this.motivoMover.trim().length < 5) return 'Escribe por qué se mueven las ventas de categoría';
    if (this.selQuitar.size && this.motivoQuitar.trim().length < 5) return 'Escribe por qué no entran las ventas que retiras';
    const agregaNormales = (this.pendientes ?? []).some(v => !v.obligatoria && this.selAgregar.has(v.id));
    if (agregaNormales && this.motivoAgregar.trim().length < 5) return 'Escribe por qué se agregan las ventas';
    return this.motivoNoGuardar;
  }

  guardarConVentas(): void {
    const f = this.ficha;
    const m = this.motivoNoAjustar;
    if (!f || m) { if (m) this.toast.error(m); return; }
    const quitar = (f.detalle ?? []).filter(d => CONCEPTOS_QUITABLES.has(d.concepto as string) && this.selQuitar.has(this.claveVenta(d)))
      .map(d => ({ serie: d.serie, dia: d.dia, concepto: d.concepto as string, remision: d.remision ?? null, cobro: d.cobro ?? null }));
    const mover: VentaPorMover[] = [];
    const vistas = new Set<string>();
    for (const d of f.detalle ?? []) {
      const k = this.claveVenta(d);
      const a = this.selMover.get(k);
      if (!a || vistas.has(k)) continue;
      vistas.add(k);
      mover.push({ serie: d.serie, dia: d.dia, concepto: d.concepto as string, remision: d.remision ?? null, cobro: d.cobro ?? null, a });
    }
    this.guardarEImprimir({
      quitar, motivo: this.motivoQuitar.trim(), agregar: [...this.selAgregar], motivoAgregar: this.motivoAgregar.trim(),
      ...(mover.length ? { mover, motivoMover: this.motivoMover.trim() } : {}),
    });
  }

  get motivoNoGuardar(): string | null {
    const f = this.ficha;
    if (!f) return 'Genera la ficha';
    if (f.incompleta) return 'Kore no respondió alguna caja: vuelve a generar la ficha';
    if (!f.cortes.length) return 'No hay efectivo en esas fechas';
    if (f.yaEnFicha?.length) return `Ya hay días en la ficha ${this.foliosYaEnFicha(f)}`;
    return null;
  }

  foliosYaEnFicha(f: FichaEfectivo): string {
    return [...new Set((f.yaEnFicha ?? []).map(x => this.folioTexto(x.folio)))].join(', ');
  }

  /** Folio de 5 dígitos (al azar, único — 2026-11-05). */
  folioTexto(n: number | null | undefined): string {
    return n == null ? '' : String(n).padStart(5, '0');
  }

  /** Guarda la ficha con folio (el servidor la recalcula y valida) y la imprime. */
  guardarEImprimir(ajustes?: { quitar: { serie: string; dia: string; concepto: string; remision: string | null; cobro: string | null }[]; motivo: string; agregar: string[]; motivoAgregar?: string; mover?: VentaPorMover[]; motivoMover?: string }): void {
    const motivo = this.motivoNoGuardar;
    const rfc = this.rfc;
    if (motivo || !rfc || !this.ficha) { if (motivo) this.toast.error(motivo); return; }
    // Fuera de plazo autorizadas (2026-12-17): entran siempre en la ficha que se guarda.
    const obligatorias = (this.ficha.fueraPlazoAutorizadas ?? []).map(v => v.id);
    if (obligatorias.length) {
      const base = ajustes ?? { quitar: [], motivo: '', agregar: [], motivoAgregar: '' };
      ajustes = { ...base, agregar: [...new Set([...(base.agregar ?? []), ...obligatorias])] };
    }
    this.guardando = true;
    this.svc.guardarFicha({
      rfc, centroCostoId: this.ficha.centroCostoId, fechaInicio: this.ficha.fechaInicio, fechaFin: this.ficha.fechaFin,
      // 2026-12-17: con el cálculo de hace menos de 10 min el servidor guarda sin volver a Kore.
      calculoId: this.ficha.calculoId ?? null,
      ...(ajustes ?? {}),
    }).subscribe({
      next: g => {
        this.guardando = false;
        this.ventanaVentas = false;
        this.mostrarGuardada(g);
        // Fichas guardadas y Depósitos se vuelven a consultar al abrirlos, desde la página 1 (la nueva va primero).
        this.historial = null; this.dep = null;
        this.toast.success(`Ficha ${this.folioTexto(g.folio)} guardada`);
        setTimeout(() => this.imprimir(), 50);
      },
      error: err => {
        this.guardando = false;
        if (err?.error?.code === 'FICHA_BLOQUEADA_FUERA_PLAZO') { this.bloqueo = err.error.error || err.error.message; this.ventanaVentas = false; this.ficha = null; return; }
        this.toast.error(err?.error?.error || err?.error?.message || 'No se pudo guardar la ficha');
      },
    });
  }

  private mostrarGuardada(g: FichaGuardada): void {
    this.ficha = {
      generadoEn: g.createdAt, centroCostoId: g.centroCostoId, sucursal: g.sucursal, series: g.series,
      fechaInicio: g.fechaInicio, fechaFin: g.fechaFin, cortes: g.cortes, totales: g.totales, detalle: g.detalle, diasAnteriores: g.diasAnteriores,
      yaEnFicha: [], incompleta: false, advertencias: null, anexoActualizadoEn: g.anexoActualizadoEn ?? null,
      folio: g.folio, estado: g.estado, guardada: g, retiroEfectivoInformativo: !!g.retiroEfectivoInformativo,
      salidasInformativas: !!g.salidasInformativas,
    };
    this.vistaActual = 'nueva';
    this.cargarDepositosFicha(g.id);
  }

  /** Depósitos de Bancos de la ficha abierta: salen en su tabla de bancos (2026-12-29, pedido del usuario). */
  depFicha: FichaConDepositos | null = null;
  /** Renglones de la tabla de bancos con sus depósitos; se arma una vez al llegar (no en un getter). */
  bancosConDepositos: { banco: BancoFichaImporte; suma: number | null; movs: DepositoDeFicha[] }[] = [];

  private cargarDepositosFicha(id: string): void {
    this.cerrarConciliar();
    this.depFicha = null;
    this.bancosConDepositos = [];
    const rfc = this.rfc;
    if (!this.puedeDepositos || !rfc) return;
    this.svc.depositosDeFicha(rfc, id).subscribe({
      next: d => {
        const g = this.ficha?.guardada;
        if (g?.id !== id) return; // ya se abrió otra ficha
        const bancos: BancoFichaImporte[] = [...(g.bancos ?? [])];
        for (const m of d.depositos) if (!bancos.some(b => b.banco === m.banco)) bancos.push({ banco: m.banco, numeroCuenta: null, importe: null });
        this.bancosConDepositos = bancos.map((b, i) => {
          // Fichas viejas pueden repetir el banco: sus depósitos salen solo en el primer renglón.
          const movs = bancos.findIndex(x => x.banco === b.banco) === i ? d.depositos.filter(m => m.banco === b.banco) : [];
          const deps = movs.filter(m => m.deposito);
          return { banco: b, movs, suma: deps.length ? deps.reduce((s, m) => s + (m.deposito ?? 0), 0) : null };
        });
        this.depFicha = d;
      },
      error: err => { if (this.ficha?.guardada?.id === id) this.toast.error(err?.error?.message || 'No se pudieron traer los depósitos de la ficha'); },
    });
  }

  /** Imprime solo la ficha (desde ahí se puede guardar en PDF). */
  imprimir(): void {
    const quitar = () => {
      document.body.classList.remove(CLASE_IMPRIMIENDO);
      window.removeEventListener('afterprint', quitar);
    };
    document.body.classList.add(CLASE_IMPRIMIENDO);
    window.addEventListener('afterprint', quitar);
    window.print();
  }

  // ── Bancos ────────────────────────────────────────────────────────────────
  logoBanco(banco: string): string | null {
    return LOGOS_BANCO.has(banco) ? `bancos/${banco}.svg` : null;
  }

  /**
   * Bancos que salen en la ficha: al generar, todos los de Bancos; en una ficha
   * guardada, los que se guardaron con ella (las viejas traen el banco elegido y su importe).
   */
  get bancosFicha(): BancoFichaImporte[] {
    const g = this.ficha?.guardada;
    if (g) return g.bancos ?? [];
    return this.bancos.map(b => ({ ...b, importe: null }));
  }

  /** Total recibido: solo en fichas viejas (con denominación); en las nuevas se llena a mano. */
  get totalRecibido(): number | null {
    return this.ficha?.guardada?.totalContado ?? null;
  }

  /** Ficha vieja (con denominación): lo contado es el total a depositar, no hay faltante (2026-12-29). */
  get contadoCuadra(): boolean {
    const contado = this.totalRecibido;
    return contado != null && Math.abs(contado - (this.ficha?.totales.totalEntregar ?? 0)) < 1;
  }

  // ── Historial ─────────────────────────────────────────────────────────────
  verHistorial(): void {
    this.vistaActual = 'historial';
    // 2026-12-22 (pedido del usuario): siempre se vuelve a consultar; antes solo la primera vez y una ficha
    // recién guardada (aquí o por otra persona) no salía hasta recargar la página.
    if (this.historial) this.recargarHistorial(); else this.buscarHistorial();
  }

  /** Filtro Vigentes / Canceladas de Fichas guardadas (2026-12-17); null = todas. */
  // Por defecto Vigentes (2026-12-17, pedido del usuario).
  estadoHistorial: 'vigente' | 'cancelada' | null = 'vigente';

  filtrarEstado(e: 'vigente' | 'cancelada' | null): void {
    this.estadoHistorial = e;
    this.buscarHistorial();
  }

  /** Paginación de Fichas guardadas (2026-12-17). */
  paginaHistorial = 1;
  porPaginaHistorial = 20;
  readonly opcionesPorPagina = [20, 50, 100];
  totalHistorial = 0;
  conteoEstados = { vigente: 0, cancelada: 0 };

  get paginasHistorial(): number {
    return Math.max(1, Math.ceil(this.totalHistorial / this.porPaginaHistorial));
  }

  irPagina(p: number): void {
    const destino = Math.min(Math.max(p, 1), this.paginasHistorial);
    if (destino === this.paginaHistorial) return;
    this.cargarHistorial(destino);
  }

  cambiarPorPagina(n: number): void {
    this.porPaginaHistorial = Number(n) || 20;
    this.buscarHistorial();
  }

  /** Buscar / filtrar: siempre desde la página 1. */
  buscarHistorial(): void {
    this.cargarHistorial(1);
  }

  /** Recarga la página actual (después de cancelar o actualizar una ficha). */
  recargarHistorial(): void {
    this.cargarHistorial(this.paginaHistorial);
  }

  private cargarHistorial(pagina: number): void {
    const rfc = this.rfc;
    if (!rfc) { this.toast.error('Selecciona una empresa'); return; }
    this.buscandoHistorial = true;
    this.svc.fichasGuardadas({ rfc, centroCostoId: this.centroHistorial, q: this.qHistorial.trim(), estado: this.estadoHistorial, pagina, porPagina: this.porPaginaHistorial }).subscribe({
      next: r => {
        this.buscandoHistorial = false;
        this.totalHistorial = r.total;
        this.conteoEstados = r.conteo;
        this.paginaHistorial = r.pagina;
        // Si la página quedó vacía (p. ej. se canceló la última de la página con filtro Vigentes), ir a la anterior.
        if (!r.items.length && r.pagina > 1 && r.total > 0) { this.cargarHistorial(this.paginasHistorial); return; }
        this.historial = r.items;
      },
      error: err => { this.buscandoHistorial = false; this.toast.error(err?.error?.message || 'No se pudo traer el historial'); },
    });
  }

  abrir(h: FichaGuardadaResumen): void {
    const rfc = this.rfc;
    if (!rfc) return;
    this.svc.fichaGuardada(rfc, h.id).subscribe({
      next: g => this.mostrarGuardada(g),
      error: err => this.toast.error(err?.error?.message || 'No se pudo abrir la ficha'),
    });
  }

  conteoHistorial(estado: 'vigente' | 'cancelada'): number {
    return this.conteoEstados[estado];
  }

  /** "21–40 de 135" */
  rangoHistorial(): string {
    if (!this.totalHistorial) return '0';
    const desde = (this.paginaHistorial - 1) * this.porPaginaHistorial + 1;
    const hasta = Math.min(desde + (this.historial?.length ?? 0) - 1, this.totalHistorial);
    return `${desde}–${hasta} de ${this.totalHistorial}`;
  }

  bancosTexto(bs: BancoFichaImporte[] | undefined): string {
    // Fichas viejas: el banco elegido (con importe). Desde 2026-11-17 llevan todos → "Todos".
    const elegidos = (bs ?? []).filter(b => b.importe != null);
    if (!elegidos.length) return bs?.length ? 'Todos' : '—';
    return elegidos.map(b => b.banco + (b.numeroCuenta ? ' · ' + b.numeroCuenta : '')).join(', ');
  }

  cancelar(h: { id: string; folio: number }): void {
    this.cancelarTarget = { id: h.id, folio: h.folio };
    this.motivoCancelacion = '';
  }

  cerrarCancelar(): void {
    if (this.cancelando) return;
    this.cancelarTarget = null;
  }

  confirmarCancelar(): void {
    const rfc = this.rfc;
    const h = this.cancelarTarget;
    const motivo = this.motivoCancelacion.trim();
    if (!rfc || !h || motivo.length < 5) return;
    this.cancelando = true;
    this.svc.cancelarFicha(rfc, h.id, motivo).subscribe({
      next: g => {
        this.cancelando = false;
        this.cancelarTarget = null;
        this.toast.success(`Ficha ${this.folioTexto(g.folio)} cancelada`);
        if (this.ficha?.folio === g.folio) this.mostrarGuardada({ ...this.ficha.guardada!, estado: 'cancelada', canceladaEn: g.canceladaEn, motivoCancelacion: g.motivoCancelacion });
        if (this.historial) this.recargarHistorial();
      },
      error: err => { this.cancelando = false; this.toast.error(err?.error?.message || 'No se pudo cancelar la ficha'); },
    });
  }

  // ── Mover ventas a otra ficha guardada (2026-12-28) ───────────────────────
  abrirMoverFicha(h: { id: string }): void {
    if (this.rfc) this.moverFichaTarget = { id: h.id, rfc: this.rfc };
  }

  /** Se movieron ventas: se recarga la lista y, si una de las dos fichas está abierta, se vuelve a traer. */
  fichasMovidas(r: ResultadoMoverFicha): void {
    this.moverFichaTarget = null;
    this.toast.success(`${r.ventas === 1 ? 'Se movió 1 venta' : `Se movieron ${r.ventas} ventas`} de la ficha ${r.origen.folio} a la ${r.destino.folio}. Vuelve a imprimir las dos.`);
    if (this.historial) this.recargarHistorial();
    const abierta = [r.origen, r.destino].find(l => Number(l.folio) === this.ficha?.folio);
    if (!abierta || !this.rfc) return;
    const vista = this.vistaActual;
    this.svc.fichaGuardada(this.rfc, abierta.id).subscribe({ next: g => { this.mostrarGuardada(g); this.vistaActual = vista; } });
  }

  // ── Actualizar ficha guardada (2026-12-10) ────────────────────────────────
  actualizar(h: { id: string; folio: number }): void {
    this.actualizarTarget = { id: h.id, folio: h.folio };
  }

  cerrarActualizar(): void {
    if (this.actualizandoFicha) return;
    this.actualizarTarget = null;
  }

  confirmarActualizar(): void {
    const rfc = this.rfc;
    const h = this.actualizarTarget;
    if (!rfc || !h) return;
    this.actualizandoFicha = true;
    this.svc.actualizarFicha(rfc, h.id).subscribe({
      next: g => {
        this.actualizandoFicha = false;
        this.actualizarTarget = null;
        const ultima = g.actualizaciones?.[g.actualizaciones.length - 1];
        const cambio = ultima && ultima.totalAntes != null && ultima.totalDespues != null && Math.abs(ultima.totalAntes - ultima.totalDespues) >= 0.005
          ? ` — total ${ultima.totalAntes.toFixed(2)} → ${ultima.totalDespues.toFixed(2)}` : ' — el total no cambió';
        this.toast.success(`Ficha ${this.folioTexto(g.folio)} actualizada${cambio}`);
        // Si esa ficha está abierta se refresca; desde el historial no se cambia de vista.
        if (this.ficha?.folio === g.folio) {
          const vista = this.vistaActual;
          this.mostrarGuardada(g);
          this.vistaActual = vista;
          this.ficha!.advertencias = g.advertencias ?? null;
        }
        if (this.historial) this.recargarHistorial();
      },
      error: err => { this.actualizandoFicha = false; this.toast.error(err?.error?.message || 'No se pudo actualizar la ficha'); },
    });
  }

  // ── Anexo › Actualizar (2026-11-06) ───────────────────────────────────────
  /** Ventas del anexo que siguen sin factura. */
  /** Ficha con los renglones del 2026-11-25 (trae consignación facturada). */
  esFichaNueva(f: FichaVista): boolean {
    return f.totales?.consignacionFacturada != null;
  }

  renglonesDe(f: FichaVista): RenglonFicha[] {
    const base = this.esFichaNueva(f) ? this.renglones : this.renglonesAnteriores;
    // 2026-11-26 (decisión del usuario): el retiro de efectivo ya no resta; va en los informativos.
    // 2026-12-17 (pedido del usuario: "no restes nada"): fichas nuevas sin ningún "Menos:".
    return base.filter(r => !(f.salidasInformativas && r.resta)
      // Solo si la ficha trae ventas agregadas (botón "Ventas", 2026-12-17).
      && !(r.clave === 'ventaAgregada' && !f.totales?.ventaAgregada)
      && !(f.retiroEfectivoInformativo && r.clave === 'retiroEfectivo')
      // Fichas anteriores al 2026-11-26 no traen gastos / viáticos.
      && !((r.clave === 'pagoGastos' || r.clave === 'pagoViaticos') && f.totales?.[r.clave] == null));
  }

  /**
   * Renglones visibles en la primera hoja (2026-12-02, pedido del usuario): sin los "Menos:" ni
   * los informativos. Solo es vista: `totalEntregar` (backend) los sigue restando y el anexo los
   * sigue usando (`gruposAnexo` → `renglonesDe`).
   */
  renglonesFicha(f: FichaVista): RenglonFicha[] {
    return this.renglonesDe(f).filter(r => !r.resta);
  }

  /**
   * Leyenda de la ficha (2026-12-17, pedido del usuario: "no restes nada y solo pon una leyenda que diga
   * los gastos del día fueron…", más las dotaciones de caja). Solo informativo: no cambia el total.
   */
  leyendaDe(f: FichaVista): { etiqueta: string; importe: number }[] {
    if (!f.salidasInformativas) return [];
    // 2026-12-17 (pedido del usuario): un solo total de gastos (gastos del día + viáticos + faltante de la
    // caja) y las dotaciones como uno solo — solo reposiciones de gastos y viáticos, el fondo de caja no —
    // restadas de ese total.
    const t = f.totales ?? ({} as MontosFicha);
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const gastos = r2(Number(t.pagoGastos ?? 0) + Number(t.pagoViaticos ?? 0) + Number(t.faltante ?? 0));
    const dotaciones = r2(Number(t.dotacionGastos ?? 0) + Number(t.dotacionViaticos ?? 0));
    const unDia = f.fechaInicio === f.fechaFin;
    const items: { etiqueta: string; importe: number }[] = [];
    if (gastos || dotaciones) items.push({ etiqueta: `Total de gastos ${unDia ? 'del día' : 'del periodo'} (gastos, viáticos y faltante de la caja)`, importe: gastos });
    if (dotaciones) {
      items.push({ etiqueta: 'Dotaciones (reposición de gastos y viáticos)', importe: dotaciones });
      items.push({ etiqueta: 'Gastos menos dotaciones', importe: r2(gastos - dotaciones) });
    }
    const otros: [keyof MontosFicha, string][] = [
      ['devoluciones', 'Devoluciones en efectivo'],
      ['ventaQuitada', 'Ventas retiradas de la ficha (ver motivo en el anexo)'],
    ];
    for (const [k, etiqueta] of otros) {
      const importe = Number(t[k] ?? 0);
      if (Math.abs(importe) >= 0.005) items.push({ etiqueta, importe });
    }
    return items;
  }

  /** Informativos (no suman); el retiro de efectivo solo en fichas donde ya no resta (2026-11-26). */
  informativosDe(f: FichaVista): RenglonFicha[] {
    return f.retiroEfectivoInformativo
      ? [{ clave: 'retiroEfectivo', etiqueta: 'Retiro de efectivo (informativo, no se resta)', informativo: true }, ...this.informativos]
      : this.informativos;
  }

  private gruposCache = new WeakMap<FichaVista, { detalle: DetalleFicha[] | undefined; grupos: GrupoAnexo[] }>();
  private globalesCache = new WeakMap<FichaVista, { detalle: DetalleFicha[] | undefined; r: TotalGlobal[] }>();
  private desgloseCache = new WeakMap<FichaVista, { detalle: DetalleFicha[] | undefined; r: DesgloseRecibi | null }>();
  private anterioresCache = new WeakMap<FichaVista, { detalle: DetalleFicha[] | undefined; r: { dia: string; importe: number }[] }>();

  /** Recibí efectivo › mostrador sin BN (2026-11-27): "Mostrador Kore - Efectivo"; sin ese dato, lo cobrado. */
  mostradorSinBn(f: FichaVista): number {
    return f.totales.mostradorKoreEfectivo ?? f.totales.recibidoMostrador ?? 0;
  }

  /**
   * Recibí efectivo › contado facturado (2026-11-30): efectivo del día con factura individual (hoja
   * CONTADO FACTURADO). Sin "Mostrador Kore - Efectivo" el mostrador ya es lo cobrado (lo incluye) → 0.
   */
  contadoFacturado(f: FichaVista): number {
    return f.totales.mostradorKoreEfectivo == null ? 0 : (f.totales.contadoFacturadoEfectivo ?? 0);
  }

  /** Recibí efectivo › cobrado y aún sin factura (2026-12-23). Sin "Mostrador Kore - Efectivo" ya va en el mostrador → 0. */
  pendienteFacturar(f: FichaVista): number {
    return f.totales.mostradorKoreEfectivo == null ? 0 : (f.totales.pendienteFacturarEfectivo ?? 0);
  }

  /**
   * Renglón que se separa: cobrado días antes y facturado el día de la ficha. Lo cobrado 1 o 2 días antes
   * se queda en su renglón (2026-12-30, pedido del usuario). Las ventas agregadas ya van aparte.
   */
  private esDiaAnterior(d: { dia?: string | null; cobradoEl?: string | null; saldoFavorDe?: unknown; concepto: string }): boolean {
    if (!d.dia || !d.cobradoEl || d.saldoFavorDe || !CONCEPTOS_QUITABLES.has(d.concepto)) return false;
    return (Date.parse(d.dia) - Date.parse(d.cobradoEl)) / 86400000 > DIAS_SIN_SEPARAR;
  }

  /** Lo que se separa: del anexo o, sin permiso para verlo, de lo que manda ya sumado el servidor. */
  private anterioresDe(f: FichaVista): DiaAnteriorFicha[] {
    return ((f.detalle ?? f.diasAnteriores ?? []) as DiaAnteriorFicha[]).filter(d => this.esDiaAnterior(d));
  }

  /**
   * Lo cobrado en días anteriores y facturado hoy (2026-12-30, pedido del usuario: "que sume pero sepáralo"):
   * se saca de Consignación, Efectivo facturado… y va en su propio renglón; el total no cambia.
   */
  separado(f: FichaVista, concepto?: string, corte?: CorteFicha): number {
    const xs = this.anterioresDe(f)
      .filter(d => (!concepto || d.concepto === concepto) && (!corte || (d.dia === corte.dia && d.serie === corte.serie)));
    return Math.round(xs.reduce((s, d) => s + (d.importe || 0), 0) * 100) / 100;
  }

  /** Importe de un renglón de la primera hoja, sin lo de días anteriores. */
  importeRenglon(f: FichaVista, clave: keyof MontosFicha, corte?: CorteFicha): number {
    const total = Number((corte ?? f.totales)?.[clave] ?? 0);
    return Math.round((total - this.separado(f, clave as string, corte)) * 100) / 100;
  }

  /** Lo de días anteriores por tipo (2026-12-30, pedido del usuario): de qué renglón salió cada parte. */
  separadoPorConcepto(f: FichaVista): { clave: string; etiqueta: string; importe: number }[] {
    return this.renglonesDe(f).filter(r => !r.resta)
      .map(r => ({ clave: r.clave as string, etiqueta: r.etiqueta, importe: this.separado(f, r.clave as string) }))
      .filter(r => r.importe);
  }

  /** Primer y último día en que se cobró lo de días anteriores. */
  diasSeparados(f: FichaVista): { desde: string; hasta: string } | null {
    const dias = this.anterioresDe(f).map(d => d.cobradoEl).sort();
    return dias.length ? { desde: dias[0], hasta: dias[dias.length - 1] } : null;
  }

  /** "Cobrado en días anteriores, facturado hoy" por día de cobro (2026-11-27), del anexo. */
  /**
   * Desglose de "Recibí efectivo" (2026-12-01, pedido del usuario: "dame el desglose… y ponle si está
   * facturado o no"): las globales del mostrador (total − no efectivo) y los cobros de contado
   * facturado, cobranza y sucursales, cada uno con Facturado Sí/No. Solo fichas generadas desde ese
   * día (el backend marca cada cobro con su renglón); las anteriores → null.
   */
  desgloseRecibi(f: FichaVista): DesgloseRecibi | null {
    const cache = this.desgloseCache.get(f);
    if (cache && cache.detalle === f.detalle) return cache.r;
    const det = f.detalle ?? [];
    let r: DesgloseRecibi | null = null;
    if (f.cortes.some(c => Array.isArray(c.mostradorGlobales))) {
      const globales = f.cortes.flatMap(c => (c.mostradorGlobales ?? []).map(g => ({ ...g, serie: c.serie, dia: c.dia })));
      const secciones = [
        { clave: 'contadoFacturadoEfectivo', etiqueta: 'Contado facturado (factura individual)' },
        // Fichas de antes del 23/12/26 no traen este renglón (2026-12-23).
        ...(f.totales.pendienteFacturarEfectivo != null ? [{ clave: 'pendienteFacturarEfectivo', etiqueta: 'Cobrado, pendiente de facturar' }] : []),
        { clave: 'recibidoCobranza', etiqueta: 'Cobranza - Efectivo' },
        { clave: 'recibidoOtrasSucursales', etiqueta: 'Sucursales' },
      ].map(s => {
        const filas = det.filter(d => d.recibi === s.clave);
        return { ...s, filas, total: this.sumaImportes(filas), sinFactura: this.sumaImportes(filas.filter(d => !this.estaFacturado(d))) };
      });
      r = { globales, totalGlobales: globales.reduce((t, g) => t + (g.efectivo ?? 0), 0), secciones };
    }
    this.desgloseCache.set(f, { detalle: f.detalle, r });
    return r;
  }

  /** ¿El cobro ya tiene factura (o se facturó después)? Lo de otra sucursal sin factura no cuenta. */
  estaFacturado(d: DetalleFicha): boolean {
    return !!d.factura && d.concepto !== 'cobroOtraSucursalSinFactura' && d.concepto !== 'efectivoPorFacturar' && d.concepto !== 'facturaCancelada';
  }

  /** De lo cobrado en días anteriores, lo que ya está en Contado facturado (factura individual, 2026-12-22). */
  anterioresEnContado(f: FichaVista): number {
    return this.sumaImportes((f.detalle ?? []).filter(d => !!d.cobradoEl && d.recibi === 'contadoFacturadoEfectivo'));
  }

  anterioresPorDia(f: FichaVista): { dia: string; importe: number }[] {
    const cache = this.anterioresCache.get(f);
    if (cache && cache.detalle === f.detalle) return cache.r;
    const suman = new Set<string>(this.renglones.filter(x => !x.resta).map(x => x.clave as string));
    const por = new Map<string, number>();
    for (const d of f.detalle ?? []) {
      if (!d.cobradoEl || d.saldoFavorDe || !suman.has(d.concepto as string)) continue;
      // Venta agregada (botón Ventas): no es "facturado hoy"; ya va en Cobranza de Recibí efectivo (2026-12-21).
      if (d.concepto === 'ventaAgregada') continue;
      por.set(d.cobradoEl, (por.get(d.cobradoEl) ?? 0) + (d.importe ?? 0));
    }
    const r = [...por.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dia, importe]) => ({ dia, importe }));
    this.anterioresCache.set(f, { detalle: f.detalle, r });
    return r;
  }

  /**
   * Total "Facturación global en efectivo" (2026-11-26, pedido del usuario): lo facturado de los
   * cobros que suman y están en una factura GLOBAL, por global, separado en dos — la sucursal de
   * la ficha (CEDIS junto con PROMOTORIA, como el reporte "Por facturar") y las otras sucursales.
   * Para compararlo con "Mostrador Kore - Efectivo". Ya va incluido en los renglones; no suma aparte.
   */
  globalesEfectivo(f: FichaVista): TotalGlobal[] {
    const cache = this.globalesCache.get(f);
    if (cache && cache.detalle === f.detalle) return cache.r;
    const suman = new Set<string>(this.renglones.filter(x => !x.resta).map(x => x.clave as string));
    const por = new Map<string, number>();
    for (const d of f.detalle ?? []) {
      if (!d.esGlobal || !d.factura || !suman.has(d.concepto as string)) continue;
      por.set(d.factura, (por.get(d.factura) ?? 0) + (d.facturado ?? d.importe ?? 0));
    }
    const junta = SUCURSALES_JUNTAS[String(f.sucursal ?? '').toUpperCase()];
    const propias = new Set([...(f.series ?? []), ...(junta?.series ?? [])].map(s => s.toUpperCase()));
    const titulos: [string, string] = [
      `Total facturación global en efectivo — ${f.sucursal ?? 'esta sucursal'}${junta ? ' y ' + junta.nombre : ''}`,
      'Total facturación global en efectivo — otras sucursales',
    ];
    const grupos: { factura: string; importe: number }[][] = [[], []];
    for (const [factura, importe] of por) {
      grupos[propias.has(factura.split('-')[0].toUpperCase()) ? 0 : 1].push({ factura, importe: Math.round(importe * 100) / 100 });
    }
    const r: TotalGlobal[] = grupos
      .map((porGlobal, i) => ({ titulo: titulos[i], porGlobal: porGlobal.sort((a, b) => b.importe - a.importe),
        total: Math.round(porGlobal.reduce((s, x) => s + x.importe, 0) * 100) / 100 }))
      .filter(g => g.porGlobal.length);
    this.globalesCache.set(f, { detalle: f.detalle, r });
    return r;
  }

  /**
   * Anexo por renglón de la ficha (2026-11-25, pedido del usuario): una tabla por
   * concepto (efectivo facturado, consignación facturada, cobranza, abonos…), en
   * el orden de la ficha y con su total; la consignación sin factura (no suma) al final.
   */
  gruposAnexo(f: FichaVista): GrupoAnexo[] {
    const cache = this.gruposCache.get(f);
    if (cache && cache.detalle === f.detalle) return cache.grupos;
    const detalle = f.detalle ?? [];
    const orden: { clave: string; etiqueta: string; filtro?: (d: DetalleFicha) => boolean }[] =
      this.renglonesDe(f).filter(r => !r.resta).map(r => ({ clave: r.clave, etiqueta: r.etiqueta, filtro: d => !this.esDiaAnterior(d) }));
    // 2026-12-30 (pedido del usuario): aparte y por tipo, igual que en la primera hoja.
    orden.push(...this.renglonesDe(f).filter(r => !r.resta).map(r => ({
      clave: r.clave as string, etiqueta: `Cobrado en días anteriores, facturado hoy: ${r.etiqueta} — sí suma al total a depositar`, filtro: (d: DetalleFicha) => this.esDiaAnterior(d),
    })));
    orden.push(...this.renglonesDe(f).filter(r => r.resta).map(r => ({ clave: r.clave as string, etiqueta: r.etiqueta })));
    // 2026-12-28 (pedido del usuario): cobros cuya factura está cancelada y no tienen otra vigente.
    orden.push({ clave: 'facturaCancelada', etiqueta: 'FACTURA CANCELADA — no suma al total a depositar; falta aclarar el efectivo o volver a facturar' });
    if (this.esFichaNueva(f)) {
      // 2026-11-26 (pedido del usuario): la consignación sin factura se separa en la que dejó
      // saldo pendiente y la que quedó en saldo 0. Fichas sin el saldo guardado → en la primera.
      const saldo0 = (d: DetalleFicha) => d.saldoDespues != null && d.saldoDespues < 0.01;
      orden.push({ clave: 'efectivoPorFacturar', etiqueta: 'Efectivo consignación sin factura — no suma al total a entregar', filtro: d => !saldo0(d) });
      orden.push({ clave: 'efectivoPorFacturar', etiqueta: 'Efectivo consignación sin factura PERO CON SALDO 0 — no suma al total a entregar', filtro: saldo0 });
      // 2026-11-26: cobros de otras sucursales sin factura; suman en esta caja el día que se facturen.
      orden.push({ clave: 'cobroOtraSucursalSinFactura', etiqueta: 'Cobros de otras sucursales sin factura — no suma al total a entregar' });
    }
    if (f.retiroEfectivoInformativo) {
      orden.push({ clave: 'retiroEfectivo', etiqueta: 'Retiros de efectivo — informativo, no se restan del total a entregar' });
    }
    orden.push({ clave: 'devolucionSinFactura', etiqueta: 'Saldo a favor por devolución o cancelación sin factura — informativo, no se resta del total a entregar' });
    if (f.salidasInformativas) {
      // 2026-12-17: lo que antes restaba y las dotaciones de caja, en el anexo como informativo.
      orden.push(
        { clave: 'pagoGastos',       etiqueta: 'Pago de gastos — informativo, no se resta del total a entregar' },
        { clave: 'pagoViaticos',     etiqueta: 'Pago de viáticos — informativo, no se resta del total a entregar' },
        { clave: 'devoluciones',     etiqueta: 'Devoluciones en efectivo — informativo, no se restan del total a entregar' },
        { clave: 'faltante',         etiqueta: 'Faltante en el cierre de caja — informativo, no se resta del total a entregar' },
        { clave: 'dotacionGastos',   etiqueta: 'Dotación por reposición de gastos — transferencias entre cajas, informativo' },
        { clave: 'dotacionViaticos', etiqueta: 'Dotación por viáticos — transferencias entre cajas, informativo' },
        { clave: 'dotacionFondo',    etiqueta: 'Dotación de fondo de caja — transferencias entre cajas, informativo' },
        { clave: 'regresoFondo',     etiqueta: 'Regreso del fondo de caja — transferencias entre cajas, informativo' },
      );
    }
    orden.push({ clave: 'ventaQuitada', etiqueta: 'Ventas retiradas de la ficha — no suman (motivo en cada renglón)' });
    const grupos: GrupoAnexo[] = [];
    for (const r of orden) {
      const filas = detalle.filter(d => d.concepto === r.clave && (!r.filtro || r.filtro(d)));
      if (filas.length) grupos.push({ clave: r.clave, etiqueta: r.etiqueta, corta: this.etiquetaCorta(r.etiqueta), filas, total: this.sumaImportes(filas), totalFacturado: this.sumaFacturado(filas) });
    }
    const conocidas = new Set(orden.map(r => r.clave));
    const otras = detalle.filter(d => !conocidas.has(d.concepto));
    if (otras.length) grupos.push({ clave: 'otros', etiqueta: 'Otros', corta: 'otros', filas: otras, total: this.sumaImportes(otras), totalFacturado: this.sumaFacturado(otras) });
    this.gruposCache.set(f, { detalle: f.detalle, grupos });
    return grupos;
  }

  private etiquetaCorta(etiqueta: string): string {
    return etiqueta.replace(/^Menos:\s*/i, '').replace(/\s+—.*$/, '').replace(/^./, c => c.toLowerCase());
  }

  /** Suma de lo facturado; null si ningún renglón trae `facturado`. */
  sumaFacturado(d: DetalleFicha[]): number | null {
    if (!d.some(x => x.facturado != null)) return null;
    return Math.round(d.reduce((s, x) => s + (x.facturado ?? x.importe ?? 0), 0) * 100) / 100;
  }

  sumaImportes(d: DetalleFicha[]): number {
    return Math.round(d.reduce((s, x) => s + (x.importe || 0), 0) * 100) / 100;
  }

  sinFacturaAnexo(f: FichaVista): number {
    return (f.detalle ?? []).filter(d => d.remision && !d.factura && d.concepto !== 'devoluciones' && d.concepto !== 'devolucionSinFactura' && d.concepto !== 'retiroEfectivo' && d.concepto !== 'faltante').length;
  }

  /** Pregunta a Kore si las ventas sin factura ya se facturaron (los importes no cambian). */
  actualizarAnexo(): void {
    const f = this.ficha;
    const rfc = this.rfc;
    if (!f?.detalle || !rfc || this.actualizandoAnexo) return;
    this.actualizandoAnexo = true;
    const aviso = (r: { nuevas: number; siguenSinFactura: number; advertencias: string[] | null }) => {
      this.actualizandoAnexo = false;
      if (r.advertencias?.length) this.toast.error(r.advertencias.join(' '));
      if (r.nuevas) this.toast.success(`${r.nuevas} venta${r.nuevas === 1 ? '' : 's'} ya facturada${r.nuevas === 1 ? '' : 's'}; siguen sin factura: ${r.siguenSinFactura}`);
      else if (!r.advertencias?.length) this.toast.success(r.siguenSinFactura ? `Ninguna nueva: siguen sin factura ${r.siguenSinFactura}` : 'Todas las ventas ya tienen factura');
    };
    const error = (err: any) => { this.actualizandoAnexo = false; this.toast.error(err?.error?.message || 'No se pudo actualizar el anexo'); };
    if (f.folio && f.guardada) {
      this.svc.actualizarAnexoGuardada(rfc, f.guardada.id).subscribe({
        next: g => {
          const { resultadoActualizar, ...guardada } = g;
          this.ficha = { ...f, detalle: guardada.detalle, anexoActualizadoEn: guardada.anexoActualizadoEn ?? null, guardada: { ...f.guardada!, ...guardada } };
          aviso(resultadoActualizar);
        },
        error,
      });
    } else {
      this.svc.actualizarAnexo({ rfc, centroCostoId: f.centroCostoId, detalle: f.detalle }).subscribe({
        next: r => { this.ficha = { ...f, detalle: r.detalle, anexoActualizadoEn: r.actualizadoEn }; aviso(r); },
        error,
      });
    }
  }

  // ── Textos ────────────────────────────────────────────────────────────────
  etiquetaConcepto(d: DetalleFicha): string {
    return ETIQUETA_CONCEPTO[d.concepto] ?? d.concepto;
  }

  private corto(d: string): string {
    const [y, m, dd] = d.split('-');
    return `${dd}/${m}/${y.slice(2)}`;
  }

  /** Fecha de entrega: la de hoy al generar; en una ficha guardada, la del día en que se guardó. */
  fechaEntrega(f: FichaVista): string {
    return f.guardada?.createdAt ?? f.generadoEn ?? new Date().toISOString();
  }

  /** "DEL DÍA 04/11/26" / "DEL 01/11/26 AL 04/11/26". */
  periodoTexto(f: { fechaInicio: string; fechaFin: string }): string {
    return f.fechaInicio === f.fechaFin ? `DEL DÍA ${this.corto(f.fechaInicio)}` : `DEL ${this.corto(f.fechaInicio)} AL ${this.corto(f.fechaFin)}`;
  }

}
