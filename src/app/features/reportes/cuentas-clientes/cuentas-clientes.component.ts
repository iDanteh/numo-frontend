import { Component, OnDestroy, OnInit } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import {
  CuentasClientesService, CuentaConClientes, CuentaPendienteKore, DepositoSugerido, VentaSugerida, HistorialCuenta, PendientesCliente,
  ResumenSugerencias, TipoHuella, LiquidacionKore, EstadoCatalogo, ClaseDeposito, FichaCercana, VentasPlataforma, EstatusSugerencias,
} from '../../../core/services/cuentas-clientes.service';

/**
 * Reportes › Cuentas y clientes (2026-12-10, pedido del usuario): rastro de qué cuenta /
 * CLABE / emisor pagó facturas de qué cliente, y para los depósitos no identificados el
 * cliente probable con sus cuentas por cobrar con saldo en Kore. Solo sugiere: la liga se
 * sigue haciendo en Bancos.
 */
@Component({
  standalone: false,
  selector: 'app-cuentas-clientes',
  templateUrl: './cuentas-clientes.component.html',
})
export class CuentasClientesComponent implements OnInit, OnDestroy {
  vista: 'sugerencias' | 'cuentas' | 'catalogo' | 'proveedores' | 'faltantes' = 'sugerencias';
  /** 2026-12-15 (pedido del usuario): los "Por conciliar" de Bancos en su propia pestaña, con las mismas sugerencias. */
  estatus: EstatusSugerencias = 'no_identificados';
  get txtEstatus(): string { return this.estatus === 'por_conciliar' ? 'por conciliar' : 'no identificados'; }

  // Sugerencias
  banco = '';
  cargandoSug = false;
  resumen: ResumenSugerencias | null = null;
  soloConVenta = false;
  /** 2026-12-14 (pedido del usuario): ver solo los "Otros ingresos · sin rastreabilidad". */
  soloOtrosIngresos = false;
  /** Filtro por clase (con variación, efectivo, plataformas, otros, de cliente) */
  clase: ClaseDeposito | '' = '';
  readonly clases: { clave: ClaseDeposito; etiqueta: string }[] = [
    { clave: 'cliente', etiqueta: '👤 De cliente' },
    { clave: 'variacion', etiqueta: '✔ Con variación' },
    { clave: 'efectivo', etiqueta: '💵 Efectivo' },
    { clave: 'plataforma', etiqueta: '🛒 Plataformas' },
    { clave: 'otros', etiqueta: '· Otros (no es cliente)' },
  ];

  /** Aproximada con diferencia de centavos/pesos (≤ $50): se muestra como variación. */
  esVariacion(dif: number): boolean { return Math.abs(dif) <= 50; }

  fichaQueCuadra(d: DepositoSugerido): FichaCercana | null {
    return d.efectivo?.fichas.find(f => f.cuadra) ?? null;
  }
  /** Mostrar todos los no identificados (también los que no tienen cliente probable, con su motivo) */
  verTodos = false;
  readonly etiquetaMotivo: Record<string, string> = {
    sin_dato: 'El concepto no trae quién pagó (cuenta, CLABE ni emisor)',
    sin_historial: 'Esa cuenta nunca se ha ligado a una factura (pagador nuevo)',
  };
  depositos: DepositoSugerido[] = [];
  /** nombre del cliente → pendientes (o 'cargando') */
  pendientes: Record<string, PendientesCliente | 'cargando' | 'error'> = {};

  // Cuentas
  q = '';
  tipo: TipoHuella | '' = '';
  cargandoCtas = false;
  cuentas: CuentaConClientes[] | null = null;
  totalCuentas = 0;
  /** Paginación (2026-12-15, pedido del usuario: todas las pestañas con paginación). */
  paginaCtas = 1;
  readonly porPaginaCtas = 50;
  paginaSug = 1;
  readonly porPaginaSug = 50;
  actualizadoEn: string | null = null;

  recalculando = false;
  descargando = false;

  /** clave de la cuenta → historial (o estado de carga) */
  historiales: Record<string, HistorialCuenta | 'cargando' | 'error'> = {};

  /** Ventana flotante: depósito no identificado abierto y el cliente que se está viendo */
  detalle: DepositoSugerido | null = null;
  clienteDetalle: string | null = null;
  /** Ventana flotante: cuenta (pestaña Cuentas → clientes) abierta */
  cuentaDetalle: CuentaConClientes | null = null;

  readonly etiquetaTipo: Record<TipoHuella, string> = { cuenta: 'Cuenta BBVA', clabe: 'CLABE', emisor: 'Emisor', referencia: 'Referencia SPEI', netcash: 'Net Cash BBVA', ordenante: 'Ordenante' };

  constructor(private svc: CuentasClientesService, private toast: ToastService) {}

  ngOnInit(): void {
    this.cargarSugerencias();
    this.svc.catalogo().subscribe({ next: c => this.catalogo = c, error: () => {} });
    // 2026-12-14 (pedido del usuario): lo que se identifica en Bancos desaparece solo, sin recargar.
    this.timerRefresco = setInterval(() => { if (document.visibilityState === 'visible') this.refrescarEnSilencio(); }, 2 * 60 * 1000);
    document.addEventListener('visibilitychange', this.alVolver);
  }

  ngOnDestroy(): void {
    clearInterval(this.timerRefresco);
    document.removeEventListener('visibilitychange', this.alVolver);
  }

  private timerRefresco: ReturnType<typeof setInterval> | undefined;
  private refrescando = false;
  /** El depósito abierto ya no está como no identificado (se identificó en Bancos). */
  detalleYaIdentificado = false;
  /** Al regresar a la pestaña (p. ej. después de identificar en Bancos) se actualiza la lista. */
  private alVolver = (): void => { if (document.visibilityState === 'visible') this.refrescarEnSilencio(); };

  /**
   * Vuelve a pedir la lista sin «cargando» ni avisos de error: quita los depósitos que ya se
   * identificaron en Bancos, agrega los nuevos y conserva los que siguen (misma fila en pantalla).
   */
  refrescarEnSilencio(): void {
    if (this.vista !== 'sugerencias' || this.cargandoSug || this.refrescando) return;
    this.refrescando = true;
    const estatus = this.estatus;
    this.svc.sugerencias(this.banco, this.verTodos, estatus).subscribe({
      next: r => {
        this.refrescando = false;
        if (estatus !== this.estatus) return; // cambió de pestaña mientras tanto
        const antes = new Map(this.depositos.map(d => [d.id, d]));
        this.depositos = r.depositos.map(n => {
          const v = antes.get(n.id);
          return v ? Object.assign(v, n) : n;
        });
        this.resumen = r.resumen;
        if (this.detalle && !r.depositos.some(n => n.id === this.detalle!.id)) this.detalleYaIdentificado = true;
      },
      error: () => { this.refrescando = false; },
    });
  }

  catalogo: EstadoCatalogo | null = null;
  /** Cliente abierto en su ficha (clic en el nombre) */
  fichaCliente: { kid: string | null; rfc: string | null; nombre: string | null } | null = null;
  /** Ventas en línea de Kore para el depósito de Shopify / Stripe abierto */
  plataforma: VentasPlataforma | 'cargando' | 'error' | null = null;
  get plataformaDatos(): VentasPlataforma | null {
    return this.plataforma && this.plataforma !== 'cargando' && this.plataforma !== 'error' ? this.plataforma : null;
  }
  cargandoCatalogo = false;

  cargarCatalogo(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    this.cargandoCatalogo = true;
    this.svc.cargarCatalogo(f).subscribe({
      next: r => {
        this.cargandoCatalogo = false;
        this.toast.success(`Catálogo cargado: ${r.total.toLocaleString('es-MX')} clientes (${r.conRfc.toLocaleString('es-MX')} con RFC)`);
        this.svc.catalogo().subscribe(c => this.catalogo = c);
        this.cargarSugerencias();
      },
      error: err => { this.cargandoCatalogo = false; this.toast.error(err?.error?.message || err?.error?.error || 'No se pudo cargar el catálogo'); },
    });
  }

  /** De dónde salió el cliente probable (rastro de la cuenta, folio del concepto o catálogo). */
  origenCandidato(c: { deFolio?: string; deCatalogo?: boolean; deConcepto?: boolean; deReferencia?: boolean; deLigado?: string; depositos: number }): string {
    if (c.deFolio) return `folio ${c.deFolio} en el concepto`;
    if (c.deLigado) return `${c.deLigado} ya ligada a este depósito`;
    if (c.deReferencia) return `${c.depositos} pago${c.depositos === 1 ? '' : 's'} con la misma referencia SPEI (rastro débil)`;
    if (c.deConcepto) return 'nombre escrito en el concepto del pago';
    if (c.deCatalogo) return 'nombre del emisor en el catálogo de clientes';
    return `${c.depositos} pago${c.depositos === 1 ? '' : 's'} desde esa cuenta`;
  }

  cambiar(v: 'sugerencias' | 'cuentas' | 'catalogo' | 'proveedores' | 'faltantes', estatus?: EstatusSugerencias): void {
    this.vista = v;
    if (v === 'sugerencias' && estatus && estatus !== this.estatus) {
      this.estatus = estatus;
      this.depositos = [];
      this.resumen = null;
      this.cargarSugerencias();
    }
    if (v === 'cuentas' && !this.cuentas) this.buscarCuentas();
  }

  cargarSugerencias(): void {
    this.cargandoSug = true;
    this.paginaSug = 1;
    const estatus = this.estatus;
    this.svc.sugerencias(this.banco, this.verTodos, estatus).subscribe({
      next: r => {
        if (estatus !== this.estatus) return; // ya se cambió de pestaña: la otra respuesta manda
        this.cargandoSug = false; this.resumen = r.resumen; this.depositos = r.depositos;
      },
      error: err => { this.cargandoSug = false; this.toast.error(err?.error?.message || 'No se pudieron traer las sugerencias'); },
    });
  }

  /** Abre la ventana del depósito: venta sugerida, facturas con saldo del cliente e historial de la cuenta. */
  /** Importe que falta aplicar del depósito (el sobrante si ya tiene algo ligado). */
  monto(d: DepositoSugerido): number {
    return d.yaLigado ? d.yaLigado.resta : d.deposito;
  }

  /** Lo que el cliente aún debe en Kore de las remisiones ya ligadas (suma de su saldo). */
  faltante(y: NonNullable<DepositoSugerido['yaLigado']>): number {
    if (!this.liquidacion) return 0;
    const s = y.detalle.reduce((t, x) => t + (this.liquidacion?.[x.remision]?.saldo ?? 0), 0);
    return Math.round(s * 100) / 100;
  }

  recalculandoVenta = false;
  errorVenta = false;
  /** Liquidación en Kore de las cuentas ya ligadas al depósito abierto (por remisión) */
  liquidacion: Record<string, LiquidacionKore> | null = null;

  abrirDeposito(d: DepositoSugerido): void {
    this.detalle = d;
    this.detalleYaIdentificado = false;
    // La venta sugerida guardada puede ser de hace horas: se recalcula en vivo al abrir.
    this.liquidacion = null;
    this.plataforma = null;
    if (d.clase === 'plataforma' && (d.claseDetalle === 'Shopify' || d.claseDetalle === 'Stripe')) {
      this.plataforma = 'cargando';
      this.svc.ventasPlataforma(d.id).subscribe({
        next: r => { if (this.detalle === d) this.plataforma = r; if (r && r.ventaSugerida !== undefined) d.ventaSugerida = r.ventaSugerida; },
        error: () => { if (this.detalle === d) this.plataforma = 'error'; },
      });
    }
    this.errorVenta = false;
    this.recalculandoVenta = false;
    this.verMenores = false;
    if (d.candidatos.length || d.yaLigado || d.folioEnConcepto || this.porImporte(d)) this.recalcularVenta(d);
    // Solo por importe no hay cliente probable: no se piden a Kore las cuentas de ese cliente.
    this.elegirCliente(d.ventaSugerida?.tipo && !this.porImporte(d) ? d.ventaSugerida.nombre : d.candidatos[0]?.nombre ?? null);
    if (d.huella) this.cargarHistorial(this.claveHuella(d.huella.tipo, d.huella.valor));
  }

  /** Venta sugerida en vivo con Kore (al abrir y con «Reintentar»); si Kore no responde, lo avisa. */
  /** Cliente que solo se conoce por remisiones sin factura (2026-12-14): el backend lo guarda como "NOMBRE:…". */
  rfcVisible(rfc: string | null | undefined): string {
    return !rfc ? '' : rfc.startsWith('NOMBRE:') ? 'sin RFC (por remisión)' : rfc;
  }

  recalcularVenta(d: DepositoSugerido): void {
    this.recalculandoVenta = true;
    this.errorVenta = false;
    this.svc.recalcularVenta(d.id).subscribe({
      next: r => {
        // Solo por importe: si en Kore ya no está pendiente, se quita.
        if (r.ventaSugerida || this.porImporte(d)) d.ventaSugerida = r.ventaSugerida;
        // La nota del concepto se encontró en Kore al abrirlo (2026-12-15): ya tiene cliente probable.
        const nuevo = !d.candidatos.length && !!r.candidatos?.length;
        if (nuevo) d.candidatos = r.candidatos!;
        if (this.detalle !== d) return;
        if (nuevo && !this.clienteDetalle) this.elegirCliente(d.ventaSugerida?.tipo ? d.ventaSugerida.nombre : d.candidatos[0]?.nombre ?? null);
        this.recalculandoVenta = false;
        this.liquidacion = r.liquidacion;
      },
      error: () => { if (this.detalle === d) { this.recalculandoVenta = false; this.errorVenta = true; } },
    });
  }

  elegirCliente(nombre: string | null): void {
    this.clienteDetalle = nombre;
    if (nombre) this.cargarPendientes(nombre);
  }

  abrirCuenta(c: CuentaConClientes): void {
    this.cuentaDetalle = c;
    this.cargarHistorial(c.clave);
  }

  cerrarDetalle(): void {
    const yaIdentificado = this.detalleYaIdentificado;
    this.detalle = null; this.clienteDetalle = null; this.detalleYaIdentificado = false;
    if (yaIdentificado) this.refrescarEnSilencio();
  }
  cerrarCuenta(): void { this.cuentaDetalle = null; }

  /** Clientes cuyas facturas se muestran de la última consulta guardada mientras llega la de Kore en vivo */
  actualizandoPend: Record<string, boolean> = {};

  /** RFC del cliente probable con ese nombre (para buscar en Kore con el nombre del catálogo) */
  private rfcDe(nombre: string): string | null {
    return this.detalle?.candidatos.find(c => c.nombre === nombre)?.rfc ?? null;
  }

  private cargarPendientes(nombre: string): void {
    const p = this.pendientes[nombre];
    if (p && p !== 'error') return;
    this.pendientes[nombre] = 'cargando';
    // Primero lo guardado (al instante) y luego Kore en vivo (unos segundos).
    this.svc.pendientes(nombre, true, this.rfcDe(nombre)).subscribe({
      next: r => {
        this.pendientes[nombre] = r;
        if (r.guardadoEn) this.actualizarPendientesEnVivo(nombre);
      },
      error: err => { this.pendientes[nombre] = 'error'; this.toast.error(err?.error?.message || 'Kore no respondió'); },
    });
  }

  private actualizarPendientesEnVivo(nombre: string): void {
    this.actualizandoPend[nombre] = true;
    this.svc.pendientes(nombre, false, this.rfcDe(nombre)).subscribe({
      next: r => { this.pendientes[nombre] = r; this.actualizandoPend[nombre] = false; },
      error: () => { this.actualizandoPend[nombre] = false; },
    });
  }

  reintentarPendientes(nombre: string): void {
    delete this.pendientes[nombre];
    this.cargarPendientes(nombre);
  }

  pendientesDe(nombre: string): PendientesCliente | null {
    const p = this.pendientes[nombre];
    return p && p !== 'cargando' && p !== 'error' ? p : null;
  }

  estado(nombre: string): 'cargando' | 'error' | 'ok' | null {
    const p = this.pendientes[nombre];
    if (!p) return null;
    return p === 'cargando' || p === 'error' ? p : 'ok';
  }

  /** El saldo (o el total) de la cuenta cuadra con el depósito (±$0.05). */
  cuadra(monto: number, deposito: number): boolean {
    return Math.abs((monto ?? 0) - (deposito ?? 0)) <= 0.05;
  }

  get paginasCtas(): number { return Math.max(1, Math.ceil(this.totalCuentas / this.porPaginaCtas)); }

  buscarCuentas(pagina = 1): void {
    this.cargandoCtas = true;
    this.paginaCtas = pagina;
    this.svc.cuentas(this.q.trim(), this.tipo, pagina, this.porPaginaCtas).subscribe({
      next: r => { this.cargandoCtas = false; this.cuentas = r.cuentas; this.totalCuentas = r.total; this.actualizadoEn = r.actualizadoEn; },
      error: err => { this.cargandoCtas = false; this.toast.error(err?.error?.message || 'No se pudieron traer las cuentas'); },
    });
  }

  recalcular(): void {
    this.recalculando = true;
    this.svc.reconstruir().subscribe({
      next: r => {
        this.recalculando = false;
        this.actualizadoEn = r.actualizadoEn;
        this.toast.success(`Rastro actualizado: ${r.relaciones} relaciones de ${r.huellas} cuentas. Las ventas sugeridas se recalculan en unos minutos.`);
        this.cargarSugerencias();
        if (this.cuentas) this.buscarCuentas();
      },
      error: err => { this.recalculando = false; this.toast.error(err?.error?.message || 'No se pudo recalcular'); },
    });
  }

  /** Ver los clientes "de pocos pagos" (otro tiene ≥ 80 %) en el detalle. */
  verMenores = false;

  menores(d: DepositoSugerido): number {
    return d.candidatos.filter(c => c.menor).length;
  }

  /** La cuenta ya tiene depósitos ligados, pero ninguno a una factura con cliente (globales de Público en general). */
  ligadosSinCliente(d: DepositoSugerido): boolean {
    if (!d.huella) return false;
    const h = this.historiales[this.claveHuella(d.huella.tipo, d.huella.valor)];
    return typeof h === 'object' && h.ligados > 0;
  }

  /** Clave de la huella (igual que en el backend) a partir del tipo y valor. */
  claveHuella(tipo: TipoHuella, valor: string): string {
    return tipo === 'cuenta' ? `BBVA-CTA:${valor}` : tipo === 'clabe' ? `CLABE:${valor}` : tipo === 'referencia' ? `SPEI:${valor}` : tipo === 'netcash' ? `NETCASH:${valor}` : tipo === 'ordenante' ? `ORDENANTE:${valor}` : `EMISOR:${valor}`;
  }

  cargarHistorial(clave: string): void {
    const h = this.historiales[clave];
    if (h && h !== 'error') return;
    this.historiales[clave] = 'cargando';
    this.svc.historial(clave).subscribe({
      next: r => { this.historiales[clave] = r; },
      error: err => { this.historiales[clave] = 'error'; this.toast.error(err?.error?.message || 'No se pudo traer el historial'); },
    });
  }

  historialDe(clave: string): HistorialCuenta | null {
    const h = this.historiales[clave];
    return h && h !== 'cargando' && h !== 'error' ? h : null;
  }

  estadoHistorial(clave: string): 'cargando' | 'error' | 'ok' | null {
    const h = this.historiales[clave];
    if (!h) return null;
    return h === 'cargando' || h === 'error' ? h : 'ok';
  }

  /** La cuenta por cobrar que el sistema sugiere para el depósito: su saldo (o su total) cuadra, o es parte de la suma sugerida. */
  sugerida(k: CuentaPendienteKore, d: DepositoSugerido): boolean {
    if (d.ventaSugerida?.cuentas.some(c => c.id === String(k.id))) return true;
    if (d.yaLigado?.facturas.includes(k.remision || '')) return false;
    return this.cuadra(k.saldo, this.monto(d)) || this.cuadra(k.total, this.monto(d))
      || (!!k.conDescuento && this.cuadra(k.conDescuento.saldo, this.monto(d)));
  }

  /** Filtro por banco de origen de la transferencia (BanCoppel, Mercado Pago…) */
  origen = '';

  get origenes(): string[] {
    return [...new Set(this.depositos.map(d => d.bancoOrigen).filter((x): x is string => !!x))].sort();
  }

  get depositosVisibles(): DepositoSugerido[] {
    return this.depositos.filter(d =>
      (!this.soloConVenta || this.tieneVenta(d)) && (!this.origen || d.bancoOrigen === this.origen)
      && (!this.soloOtrosIngresos || this.esOtrosIngresos(d))
      && (!this.clase || d.clase === this.clase));
  }

  get paginasSug(): number { return Math.max(1, Math.ceil(this.depositosVisibles.length / this.porPaginaSug)); }

  /** Página actual de los depósitos visibles (si los filtros dejan menos páginas, la última). */
  get depositosPagina(): DepositoSugerido[] {
    const p = Math.min(this.paginaSug, this.paginasSug);
    return this.depositosVisibles.slice((p - 1) * this.porPaginaSug, p * this.porPaginaSug);
  }

  /** Sin rastreabilidad, o sugerido como otros ingresos (venta / cliente PPD, 2026-12-16). */
  esOtrosIngresos(d: DepositoSugerido): boolean {
    return d.claseDetalle === 'Sin rastreabilidad' || d.sugerencia?.tipo === 'otros_ingresos';
  }

  get otrosIngresos(): number {
    return this.depositos.filter(d => this.esOtrosIngresos(d)).length;
  }

  /**
   * "Solo con venta sugerida" (2026-12-11, pedido del usuario): todas las que traen algo en la
   * columna (cuadra exacto, aproximadas o con variación); fuera las de "Ninguna cuadra",
   * sin cliente o por calcular.
   */
  /** Posible anticipo (2026-12-14): el cliente probable no tiene cuentas pendientes por pagar en Kore. */
  esAnticipo(d: DepositoSugerido): boolean {
    return d.sugerencia?.tipo === 'anticipo';
  }

  /** Sin cliente probable: la única venta pendiente de Kore con ese importe (2026-12-29). Solo es una pista. */
  porImporte(d: DepositoSugerido): VentaSugerida | null {
    return !d.candidatos.length && d.ventaSugerida?.tipo === 'importe_unico' ? d.ventaSugerida : null;
  }

  tieneVenta(d: DepositoSugerido): boolean {
    if (d.yaLigado?.variacion) return true;
    const v = d.candidatos.length || d.clase === 'plataforma' || this.porImporte(d) ? d.ventaSugerida : null;
    return !!(v && (v.tipo || v.aproximadas?.length));
  }

  get conVentaVisibles(): number {
    return this.depositos.filter(d => this.tieneVenta(d)).length;
  }

  readonly comoCuadra: Record<string, string> = { saldo: 'saldo exacto', total: 'total exacto', suma: 'suma de saldos', descuento: 'saldo con descuento de pronto pago', descuento_vencido: 'saldo con pronto pago a todas (incluye facturas que ya no lo tenían)', plataforma: 'venta en línea menos comisión', importe_unico: 'solo coincide el importe' };

  /** Sin coincidencia exacta: la cuenta se acerca al depósito (≤ 10 % y máx. $2,000, igual que el backend). */
  aproximada(k: CuentaPendienteKore, d: DepositoSugerido): boolean {
    if (this.sugerida(k, d)) return false;
    if (d.yaLigado?.facturas.includes(k.remision || '')) return false;
    const m = this.monto(d);
    const tope = Math.min(m * 0.10, 2000);
    return k.saldo > 0 && Math.abs(k.saldo - m) <= tope;
  }

  /** Cuántas cuentas por cobrar del cliente cuadran con el depósito (para el aviso). */
  cuantasSugeridas(p: PendientesCliente, d: DepositoSugerido): number {
    return p.cuentas.filter(k => this.sugerida(k, d)).length;
  }

  descargarExcel(): void {
    this.descargando = true;
    this.svc.excel(this.q.trim(), this.tipo, this.banco).subscribe({
      next: blob => {
        this.descargando = false;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `cuentas-y-clientes-${new Date().toISOString().slice(0, 10)}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => { this.descargando = false; this.toast.error('No se pudo generar el Excel'); },
    });
  }

  readonly etiquetaStatus: Record<string, string> = {
    identificado: 'Identificado', no_identificado: 'No identificado', parcial: 'Parcial', nuevo: 'Nuevo',
  };
}
