import { Component, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { AuthService } from '../../../core/services/auth.service';
import {
  LoyaltyService, LoyaltySecurityEvent, LoyaltySecurityEventTipo, LoyaltyKoreVentaLog,
  LoyaltyCongelamientoKoreEvento,
} from '../../../core/services/loyalty.service';
import { exportarCsv } from '../lealtad.constants';

/**
 * Concentrado de auditoría de Lealtad (2026-11-13, pedido explícito del usuario) — una sola
 * pantalla con 4 pestañas, cada una gateada por el permiso real de su propio endpoint:
 *
 *   - "Eventos OTP" (loyalty:auditoria, NUEVO): consulta pública + canje con Kore, filtrable por
 *     teléfono/tipo/resultado/rango de fechas — GET /loyalty/auditoria/eventos-seguridad. Es la
 *     única pestaña con UI propia construida en esta pantalla; nunca muestra el código OTP en sí
 *     (decisión de seguridad ya tomada, ver loyalty-security-event.service.js).
 *   - "Ventas fallidas" (loyalty:config): reusa tal cual VentasFallidasLealtadComponent, que ya
 *     existe con su propia ruta/ítem de sidebar (/lealtad/ventas-fallidas) — se embebe acá SOLO
 *     para tener el concentrado en un solo lugar, sin duplicar su lógica.
 *   - "Retiros" (loyalty:config): mismo criterio, reusa RetirosAuditoriaLealtadComponent
 *     (/lealtad/retiros).
 *   - "Congelamiento Kore" (loyalty:auditoria, 2026-12-22, Opción C de la investigación cerrada con
 *     el usuario): combina, SIN migración ni modelo nuevo, los eventos ya persistidos del webhook
 *     de congelamiento por inactividad (desactivacion_tarjeta + cancelacion_puntos) —
 *     GET /loyalty/auditoria/congelamiento-kore. 100% lectura/agregación, ver
 *     loyalty-kore-congelamiento-auditoria.service.js en el backend.
 *
 * Las rutas/ítems de sidebar individuales de esas dos pestañas NO se tocan ni se eliminan — siguen
 * existiendo como acceso directo, esta pantalla es un acceso ADICIONAL, consolidado.
 */
@Component({
  standalone: false,
  selector: 'app-auditoria-lealtad',
  templateUrl: './auditoria-lealtad.component.html',
  styleUrls: ['./auditoria-lealtad.component.css'],
})
export class AuditoriaLealtadComponent implements OnInit, OnDestroy {
  pestana: 'eventos' | 'ventas-fallidas' | 'retiros' | 'pagos-kore' | 'congelamiento-kore' = 'eventos';

  eventos: LoyaltySecurityEvent[] = [];
  total = 0;
  loading = false;
  error = '';

  // Filtros — el backend ya valida formato/rango (400 si "desde"/"hasta" no son fecha válida, o
  // "resultado" no es exito/fallo), acá solo se arman los params.
  telefono = '';
  tipo: LoyaltySecurityEventTipo | '' = '';
  resultado: 'exito' | 'fallo' | '' = '';
  desde = '';
  hasta = '';

  readonly LIMIT = 50;
  offset = 0;
  // Expuesto para el template (al-pager) — Angular no da acceso a globals dentro del HTML.
  readonly Math = Math;

  // ── Pagos Kore: /venta y /ventas (2026-11-17, pedido explícito del usuario) ──────────────────
  // Payload crudo por fila — colapsado por default (puede ser grande, sobre todo en /ventas con
  // varias ventas en el mismo request), se expande con expandirPago().
  pagosKore: LoyaltyKoreVentaLog[] = [];
  totalPagos = 0;
  loadingPagos = false;
  errorPagos = '';
  pagosExpandidos = new Set<number>();

  resultadoPagos: 'exito' | 'error' | '' = '';
  endpointPagos: 'venta' | 'ventas' | '' = '';
  desdePagos = '';
  hastaPagos = '';
  offsetPagos = 0;
  serieFolioPagos = '';
  telefonoPagos = '';
  puntosAbonadosPagos = '';

  // ── Congelamiento Kore: desactivacion_tarjeta + cancelacion_puntos (2026-12-22) ──────────────
  eventosCongelamiento: LoyaltyCongelamientoKoreEvento[] = [];
  totalCongelamiento = 0;
  loadingCongelamiento = false;
  errorCongelamiento = '';

  desdeCongelamiento = '';
  hastaCongelamiento = '';
  offsetCongelamiento = 0;
  // Buscador por teléfono/nombre (2026-12-22, pedido explícito del usuario) — mismo criterio que
  // el resto de pestañas: el backend resuelve contra la tarjeta asociada (join), acá solo se
  // arma el param.
  searchCongelamiento = '';

  readonly TIPOS: { value: LoyaltySecurityEventTipo; label: string; grupo: string }[] = [
    { value: 'solicitud_codigo', label: 'Solicitud de código', grupo: 'Consulta pública' },
    { value: 'confirmacion_codigo', label: 'Confirmación de código', grupo: 'Consulta pública' },
    { value: 'ver_consulta', label: 'Ver de nuevo (sesión)', grupo: 'Consulta pública' },
    { value: 'guardar_email', label: 'Guardar correo de contacto', grupo: 'Consulta pública' },
    { value: 'solicitud_codigo_canje', label: 'Solicitud de código de canje', grupo: 'Canje (Kore)' },
    { value: 'confirmacion_codigo_canje', label: 'Confirmación de código de canje', grupo: 'Canje (Kore)' },
  ];

  private destroy$ = new Subject<void>();

  constructor(private loyalty: LoyaltyService, public auth: AuthService, private router: Router) {}

  ngOnInit(): void {
    // canVerPagosKore() usa el MISMO permiso que canVerEventos() (loyalty:auditoria) a propósito
    // — nunca hace falta un fallback separado para "pagos-kore" acá: si no se puede ver "eventos",
    // tampoco se puede ver "pagos-kore".
    if (this.canVerEventos()) {
      this.cargarEventos();
    } else if (this.canVerVentasFallidas() || this.canVerRetiros()) {
      // Sin permiso de la pestaña por default — arranca en la primera que sí pueda ver.
      this.pestana = this.canVerVentasFallidas() ? 'ventas-fallidas' : 'retiros';
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Mismo contrato que LealtadShellComponent.canSee() — un permiso por pestaña. */
  canVerEventos(): boolean { return this.auth.hasPermission('loyalty:auditoria'); }
  canVerVentasFallidas(): boolean { return this.auth.hasPermission('loyalty:config'); }
  canVerRetiros(): boolean { return this.auth.hasPermission('loyalty:config'); }
  canVerPagosKore(): boolean { return this.auth.hasPermission('loyalty:auditoria'); }
  // canVerCongelamientoKore() usa el MISMO permiso que canVerEventos()/canVerPagosKore()
  // (loyalty:auditoria) — mismo criterio: nunca hay un escenario real donde una esté oculta y
  // esta otra visible.
  canVerCongelamientoKore(): boolean { return this.auth.hasPermission('loyalty:auditoria'); }

  cambiarPestana(p: 'eventos' | 'ventas-fallidas' | 'retiros' | 'pagos-kore' | 'congelamiento-kore'): void {
    if (this.pestana === p) return;
    this.pestana = p;
    if (p === 'eventos' && !this.eventos.length && !this.loading) this.cargarEventos();
    if (p === 'pagos-kore' && !this.pagosKore.length && !this.loadingPagos) this.cargarPagosKore();
    if (p === 'congelamiento-kore' && !this.eventosCongelamiento.length && !this.loadingCongelamiento) this.cargarCongelamientoKore();
  }

  cargarEventos(): void {
    this.loading = true;
    this.error = '';
    this.loyalty.listarEventosSeguridad({
      telefono: this.telefono.trim() || undefined,
      tipo: this.tipo || undefined,
      resultado: this.resultado || undefined,
      desde: this.desde || undefined,
      hasta: this.hasta || undefined,
      limit: this.LIMIT,
      offset: this.offset,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        this.eventos = res.eventos;
        this.total = res.total;
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.error = err?.error?.error || 'No se pudieron cargar los eventos de auditoría.';
      },
    });
  }

  /** Cualquier cambio de filtro reinicia la paginación — mismo criterio que el resto de tablas
   *  filtrables del proyecto (ej. tarjetas-list.component.ts). */
  aplicarFiltros(): void {
    this.offset = 0;
    this.cargarEventos();
  }

  limpiarFiltros(): void {
    this.telefono = '';
    this.tipo = '';
    this.resultado = '';
    this.desde = '';
    this.hasta = '';
    this.aplicarFiltros();
  }

  /** Spec (regla anti-clutter): "Limpiar filtros" solo visible con al menos un filtro activo. */
  get filtrosEventosActivos(): boolean {
    return !!(this.telefono.trim() || this.tipo || this.resultado || this.desde || this.hasta);
  }

  onRango(rango: { fechaInicio: string; fechaFin: string }): void {
    this.desde = rango.fechaInicio;
    this.hasta = rango.fechaFin;
    this.aplicarFiltros();
  }

  paginaAnterior(): void {
    if (this.offset === 0) return;
    this.offset = Math.max(0, this.offset - this.LIMIT);
    this.cargarEventos();
  }

  paginaSiguiente(): void {
    if (this.offset + this.LIMIT >= this.total) return;
    this.offset += this.LIMIT;
    this.cargarEventos();
  }

  tipoLabel(tipo: LoyaltySecurityEventTipo): string {
    return this.TIPOS.find(t => t.value === tipo)?.label ?? tipo;
  }

  /** Teléfono clickable (spec de diseño, Bloque 2/Nivel 3: "Teléfonos vinculados a tarjetas
   *  existentes son clicables") — no hay endpoint "buscar tarjeta por teléfono" dedicado
   *  (LoyaltySecurityEvent no guarda cardId, solo el teléfono crudo), así que se reusa
   *  GET /loyalty/cards?search= (mismo que tarjetas-list.component.ts), filtrando match EXACTO
   *  de teléfono porque `search` también matchea por nombre. Si no hay tarjeta, se informa en
   *  vez de navegar a un detalle inexistente. */
  irATarjetaPorTelefono(telefono: string, event: Event): void {
    event.stopPropagation();
    this.error = '';
    this.loyalty.listar({ search: telefono, limit: 5 }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        const card = res.cards.find((c) => c.telefono === telefono);
        if (card) {
          this.router.navigate(['/lealtad/tarjetas', card.id]);
        } else {
          this.error = 'No se encontró una tarjeta con ese teléfono.';
        }
      },
      error: () => {
        this.error = 'No se pudo buscar la tarjeta asociada a ese teléfono.';
      },
    });
  }

  // Webhook de estado de entrega de Meta (2026-11-30) — 'enviado' es el estado inicial propio
  // (antes de que llegue cualquier webhook), el resto viene tal cual de statuses[] de Meta.
  estadoEntregaLabel(estado: string): string {
    switch (estado) {
      case 'enviado':
      case 'sent':      return 'Enviado';
      case 'delivered': return 'Entregado';
      case 'read':      return 'Leído';
      case 'failed':    return 'Falló';
      default:          return estado;
    }
  }

  estadoEntregaClase(estado: string): string {
    if (estado === 'failed') return 'al-badge--fallo';
    if (estado === 'delivered' || estado === 'read') return 'al-badge--entrega-ok';
    return '';
  }

  // ── Pagos Kore: /venta y /ventas ──────────────────────────────────────────────────────────
  cargarPagosKore(): void {
    this.loadingPagos = true;
    this.errorPagos = '';
    this.loyalty.listarVentasLogKore({
      resultado: this.resultadoPagos || undefined,
      endpoint: this.endpointPagos || undefined,
      desde: this.desdePagos || undefined,
      hasta: this.hastaPagos || undefined,
      limit: this.LIMIT,
      offset: this.offsetPagos,
      serieFolio: this.serieFolioPagos.trim() || undefined,
      telefono: this.telefonoPagos.trim() || undefined,
      puntosAbonados: this.puntosAbonadosPagos.trim() || undefined,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        this.pagosKore = res.logs;
        this.totalPagos = res.total;
        this.loadingPagos = false;
      },
      error: (err) => {
        this.loadingPagos = false;
        this.errorPagos = err?.error?.error || 'No se pudieron cargar los pagos de Kore.';
      },
    });
  }

  aplicarFiltrosPagos(): void {
    this.offsetPagos = 0;
    this.cargarPagosKore();
  }

  limpiarFiltrosPagos(): void {
    this.resultadoPagos = '';
    this.endpointPagos = '';
    this.desdePagos = '';
    this.hastaPagos = '';
    this.serieFolioPagos = '';
    this.telefonoPagos = '';
    this.puntosAbonadosPagos = '';
    this.aplicarFiltrosPagos();
  }

  get filtrosPagosActivos(): boolean {
    return !!(this.resultadoPagos || this.endpointPagos || this.desdePagos || this.hastaPagos
      || this.serieFolioPagos.trim() || this.telefonoPagos.trim() || this.puntosAbonadosPagos.trim());
  }

  onRangoPagos(rango: { fechaInicio: string; fechaFin: string }): void {
    this.desdePagos = rango.fechaInicio;
    this.hastaPagos = rango.fechaFin;
    this.aplicarFiltrosPagos();
  }

  paginaAnteriorPagos(): void {
    if (this.offsetPagos === 0) return;
    this.offsetPagos = Math.max(0, this.offsetPagos - this.LIMIT);
    this.cargarPagosKore();
  }

  paginaSiguientePagos(): void {
    if (this.offsetPagos + this.LIMIT >= this.totalPagos) return;
    this.offsetPagos += this.LIMIT;
    this.cargarPagosKore();
  }

  /** Abre/cierra el Drawer de detalle (spec de diseño 2026-12-22: Bloque 3) — antes expandía la
   *  fila inline, ahora abre el payload crudo en el panel lateral. Mismo Set/método que antes (los
   *  tests unitarios lo llaman directo) — en la práctica solo contiene 0 o 1 id a la vez, porque
   *  el Drawer muestra un pago por vez. */
  toggleExpandirPago(id: number): void {
    if (this.pagosExpandidos.has(id)) this.pagosExpandidos.delete(id);
    else this.pagosExpandidos.add(id);
  }

  /** El pago actualmente abierto en el Drawer, o null — getter derivado en vez de estado propio
   *  para no duplicar la fuente de verdad (pagosExpandidos). */
  get pagoDrawerAbierto(): LoyaltyKoreVentaLog | null {
    return this.pagosKore.find((p) => this.pagosExpandidos.has(p.id)) ?? null;
  }

  cerrarDrawerPago(): void {
    this.pagosExpandidos.clear();
  }

  payloadFormateado(payload: Record<string, unknown>): string {
    return JSON.stringify(payload, null, 2);
  }

  copiarJsonPago(payload: Record<string, unknown>): void {
    navigator.clipboard?.writeText(this.payloadFormateado(payload));
  }

  // ── Congelamiento Kore: desactivacion_tarjeta + cancelacion_puntos ────────────────────────────
  cargarCongelamientoKore(): void {
    this.loadingCongelamiento = true;
    this.errorCongelamiento = '';
    this.loyalty.listarAuditoriaCongelamientoKore({
      desde: this.desdeCongelamiento || undefined,
      hasta: this.hastaCongelamiento || undefined,
      limit: this.LIMIT,
      offset: this.offsetCongelamiento,
      search: this.searchCongelamiento.trim() || undefined,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        this.eventosCongelamiento = res.eventos;
        this.totalCongelamiento = res.total;
        this.loadingCongelamiento = false;
      },
      error: (err) => {
        this.loadingCongelamiento = false;
        this.errorCongelamiento = err?.error?.error || 'No se pudo cargar la auditoría de congelamiento Kore.';
      },
    });
  }

  aplicarFiltrosCongelamiento(): void {
    this.offsetCongelamiento = 0;
    this.cargarCongelamientoKore();
  }

  limpiarFiltrosCongelamiento(): void {
    this.desdeCongelamiento = '';
    this.hastaCongelamiento = '';
    this.searchCongelamiento = '';
    this.aplicarFiltrosCongelamiento();
  }

  get filtrosCongelamientoActivos(): boolean {
    return !!(this.desdeCongelamiento || this.hastaCongelamiento || this.searchCongelamiento.trim());
  }

  onRangoCongelamiento(rango: { fechaInicio: string; fechaFin: string }): void {
    this.desdeCongelamiento = rango.fechaInicio;
    this.hastaCongelamiento = rango.fechaFin;
    this.aplicarFiltrosCongelamiento();
  }

  paginaAnteriorCongelamiento(): void {
    if (this.offsetCongelamiento === 0) return;
    this.offsetCongelamiento = Math.max(0, this.offsetCongelamiento - this.LIMIT);
    this.cargarCongelamientoKore();
  }

  paginaSiguienteCongelamiento(): void {
    if (this.offsetCongelamiento + this.LIMIT >= this.totalCongelamiento) return;
    this.offsetCongelamiento += this.LIMIT;
    this.cargarCongelamientoKore();
  }

  tipoEventoCongelamientoLabel(tipoEvento: LoyaltyCongelamientoKoreEvento['tipoEvento']): string {
    return tipoEvento === 'desactivacion_tarjeta' ? 'Desactivación de tarjeta' : 'Cancelación de puntos';
  }

  /** Detalle legible por fila — distinto según `tipoEvento` (ver docstring del modelo). */
  detalleCongelamiento(ev: LoyaltyCongelamientoKoreEvento): string {
    if (ev.tipoEvento === 'desactivacion_tarjeta') return 'activa: true → false';
    return `${ev.puntos ?? '—'} pts (saldo resultante: ${ev.saldoResultante ?? '—'})`;
  }

  // ── "Exportar CSV" (spec Bloque 1) — 100% client-side de lo ya cargado en pantalla, ver
  // exportarCsv() en lealtad.constants.ts. En las 3 pestañas de acá (paginadas, LIMIT=50) exporta
  // solo la página visible, no el universo filtrado completo: ninguna tiene endpoint de
  // exportación propio, así que no se inventa uno nuevo para esto.
  exportarEventosCsv(): void {
    exportarCsv(
      `lealtad-eventos-otp-${this._fechaHoy()}.csv`,
      ['Fecha', 'Teléfono', 'Tipo', 'Resultado', 'Motivo', 'Entrega WhatsApp'],
      this.eventos.map((ev) => [
        ev.createdAt, ev.telefono ?? '', this.tipoLabel(ev.tipo),
        ev.resultado === 'exito' ? 'Éxito' : 'Fallo', ev.motivo ?? '',
        ev.estadoEntrega ? this.estadoEntregaLabel(ev.estadoEntrega) : '',
      ]),
    );
  }

  exportarPagosCsv(): void {
    exportarCsv(
      `lealtad-pagos-kore-${this._fechaHoy()}.csv`,
      ['Fecha', 'Endpoint', 'Resultado', 'Detalle'],
      this.pagosKore.map((log) => [
        log.createdAt, log.endpoint === 'venta' ? '/venta' : '/ventas (lote)',
        log.resultado === 'exito' ? 'Éxito' : 'Error', log.detalle ?? '',
      ]),
    );
  }

  exportarCongelamientoCsv(): void {
    exportarCsv(
      `lealtad-congelamiento-kore-${this._fechaHoy()}.csv`,
      ['Fecha', 'Teléfono', 'Cliente', 'Evento', 'Detalle'],
      this.eventosCongelamiento.map((ev) => [
        ev.fecha, ev.telefono ?? '', ev.nombreCliente ?? '',
        this.tipoEventoCongelamientoLabel(ev.tipoEvento), this.detalleCongelamiento(ev),
      ]),
    );
  }

  private _fechaHoy(): string {
    return new Date().toISOString().slice(0, 10);
  }
}
