import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { shareReplay } from 'rxjs/operators';
import { ApiService } from './api.service';
import { ConfigAuditLog } from '../models/config.model';
import {
  LoyaltyCardListFilter, LoyaltyCardListResult, LoyaltyCard,
  LoyaltyCrearTarjetaPayload, LoyaltyCrearTarjetaResult, LoyaltyEditarTarjetaPayload,
  LoyaltyCambiarNipResult, LoyaltyMovimientoListResult, LoyaltyTierHistoryEntry, LoyaltyCardAuditLog,
  LoyaltyAcumulacionPayload, LoyaltyCanjePayload, LoyaltyAjustePayload, LoyaltyMovimientoResult,
  LoyaltyComisionesPreview, LoyaltyPagoComisionesPayload, LoyaltyPagoComisionesResult,
  LoyaltyComprobanteComisionesConfig, LoyaltyComisionBonificacionConfig,
  LoyaltyPorcentajes, LoyaltyAdjustmentReason, LoyaltyAdjustmentReasonCategoria, LoyaltySucursal,
  LoyaltyGuardarPorcentajesPayload, LoyaltyConsultaCodigoMaxMesConfig,
  LoyaltySesionConsultaUsosMaxConfig, LoyaltyBackoffRegeneracionConfig,
  LoyaltyCanjeCodigoVigenciaConfig, LoyaltyPermitirSaldoNegativoCanjeConfig,
  LoyaltyOtpEnvioModoConfig, LoyaltyOtpEnvioProveedorConfig, LoyaltyOtpWhatsappConfig,
  LoyaltyGuardarOtpWhatsappPayload,
  LoyaltyCrearReasonPayload, LoyaltyEditarReasonPayload,
  LoyaltyPromotion, LoyaltyCrearPromocionPayload, LoyaltyEditarPromocionPayload,
  LoyaltyActualizarSucursalPayload, LoyaltyConsultaPublicaResult, LoyaltyImportConcentrado,
  LoyaltyImportClasificacion, LoyaltyImportAplicarJobIniciado, LoyaltyImportCorreccionClasificacion,
  LoyaltyPendingEnrollmentListResult, LoyaltyCompletarPendienteResult, LoyaltyPendingEnrollment,
  LoyaltySolicitarCodigoResult, LoyaltyVerConsultaSesionResult, LoyaltyGuardarEmailConsultaResult,
  LoyaltyGuardarFechaNacimientoConsultaResult, LoyaltyGuardarFotoConsultaResult,
  LoyaltyKoreMatchJobIniciado,
  LoyaltyKoreMatchJobEstado,
  LoyaltyKoreConcepto, LoyaltyKoreFormaPago, LoyaltyKoreNivel, LoyaltySyncKoreResult,
  LoyaltyKoreVentaFallida, LoyaltyKoreVentaRetiroConDeposito,
  LoyaltySecurityEventFilter, LoyaltySecurityEventListResult,
  LoyaltyKoreVentaLogFilter, LoyaltyKoreVentaLogListResult,
  LoyaltyCongelamientoKoreFilter, LoyaltyCongelamientoKoreListResult,
  LoyaltyCardPendienteRevisionKoreListResult,
  LoyaltyCardsExportFilter, LoyaltyCardsExportResult,
  LoyaltyLedgerExportFilter, LoyaltyLedgerExportResult,
  LoyaltyAnomaliasFilter, LoyaltyAnomaliaRow,
} from '../models/loyalty.model';

export * from '../models/loyalty.model';

/**
 * Cliente HTTP del módulo Lealtad — mismo criterio que BankService: delega el
 * armado de query params/base URL a ApiService. Rutas y permisos per
 * design.md "Routes and Permissions" (`/api/loyalty/*`, staff-only —
 * `/loyalty/public/*` vive fuera de este servicio, consumido directo por
 * LealtadConsultaComponent sin passar por AuthHttpInterceptor, D13).
 */
@Injectable({ providedIn: 'root' })
export class LoyaltyService {
  // Catálogo de sucursales: rara vez cambia durante una sesión del navegador
  // y movimiento-modal.component.ts lo pide de nuevo cada vez que se abre
  // (el modal se monta/destruye con *ngIf) — shareReplay(1) evita un GET
  // nuevo a /loyalty/sucursales en cada apertura. Se invalida en
  // actualizarSucursal() para no servir datos obsoletos tras una edición.
  private sucursales$?: Observable<LoyaltySucursal[]>;

  constructor(private api: ApiService) {}

  listar(filter: LoyaltyCardListFilter = {}): Observable<LoyaltyCardListResult> {
    const params: Record<string, unknown> = {};
    if (filter.search)        params['search'] = filter.search;
    if (filter.nivel)         params['nivel']  = filter.nivel;
    if (filter.activa !== undefined && filter.activa !== '') params['activa'] = filter.activa;
    if (filter.origen)        params['origen'] = filter.origen;
    if (filter.page != null)  params['page']  = filter.page;
    if (filter.limit != null) params['limit'] = filter.limit;
    if (filter.sort)          params['sort']  = filter.sort;
    if (filter.sortDir)       params['sortDir'] = filter.sortDir;
    return this.api.get<LoyaltyCardListResult>('/loyalty/cards', params);
  }

  crearTarjeta(payload: LoyaltyCrearTarjetaPayload): Observable<LoyaltyCrearTarjetaResult> {
    return this.api.post<LoyaltyCrearTarjetaResult>('/loyalty/cards', payload);
  }

  obtener(id: string): Observable<LoyaltyCard> {
    return this.api.get<LoyaltyCard>(`/loyalty/cards/${id}`);
  }

  // Trae los campos de "Datos adicionales" (apodo/dirección/etc.) para precargar el formulario de
  // edición — `obtener()`/GET /cards normal los excluye por defaultScope (PII, ver
  // LoyaltyCard.js), gateado por loyalty:tarjetas:editar en vez de loyalty:read (2026-10-23).
  obtenerParaEditar(id: string): Observable<LoyaltyCard> {
    return this.api.get<LoyaltyCard>(`/loyalty/cards/${id}/editar`);
  }

  editarTarjeta(id: string, payload: LoyaltyEditarTarjetaPayload): Observable<LoyaltyCard> {
    return this.api.patch<LoyaltyCard>(`/loyalty/cards/${id}`, payload);
  }

  cambiarNip(id: string): Observable<LoyaltyCambiarNipResult> {
    return this.api.post<LoyaltyCambiarNipResult>(`/loyalty/cards/${id}/nip`, {});
  }

  // Foto del cliente (2026-10-29) — tomada con la cámara del dispositivo del staff, 100%
  // capturada en Numo. Mismo patrón que BankService.adjuntarImagenFicha (api.uploadFiles).
  subirFoto(id: string, foto: File): Observable<LoyaltyCard> {
    return this.api.uploadFiles<LoyaltyCard>(`/loyalty/cards/${id}/foto`, [foto], 'foto');
  }

  // Binario autenticado de la foto ya guardada (2026-10-29, bug real corregido) — `card.fotoUrl`
  // es el webViewLink de Drive (página visor), nunca embebible en un <img src>; tampoco sirve un
  // <img src> directo a este endpoint porque los interceptors de auth de este proyecto no agregan
  // el Bearer token a requests de <img src>. Mismo patrón que BankService.getFichaImagenBlob
  // (api.downloadBlob → Blob → URL.createObjectURL en el componente).
  obtenerFoto(id: string): Observable<Blob> {
    return this.api.downloadBlob(`/loyalty/cards/${id}/foto`);
  }

  cambiarNivel(id: string, nivel: string, motivo?: string): Observable<LoyaltyCard> {
    return this.api.put<LoyaltyCard>(`/loyalty/cards/${id}/nivel`, { nivel, motivo });
  }

  // ── Revisión de tarjetas creadas por el webhook de catálogo de clientes de Kore (2026-10-29) ──
  // Distinto de listarPendientes()/completarPendiente() (loyalty_pending_enrollments: clientes SIN
  // tarjeta todavía) — acá la LoyaltyCard YA existe, solo falta que un staff la revise una vez.
  listarPendientesRevisionKore(page = 1, limit = 20, search = ''): Observable<LoyaltyCardPendienteRevisionKoreListResult> {
    const params: Record<string, unknown> = { page, limit };
    if (search) params['search'] = search;
    return this.api.get<LoyaltyCardPendienteRevisionKoreListResult>(
      '/loyalty/cards/pendientes-revision-kore', params,
    );
  }

  marcarRevisada(cardId: string): Observable<LoyaltyCard> {
    return this.api.patch<LoyaltyCard>(`/loyalty/cards/${cardId}/marcar-revisada`, {});
  }

  listarMovimientos(id: string, page = 1, limit = 20): Observable<LoyaltyMovimientoListResult> {
    return this.api.get<LoyaltyMovimientoListResult>(`/loyalty/cards/${id}/movimientos`, { page, limit });
  }

  listarNiveles(id: string): Observable<LoyaltyTierHistoryEntry[]> {
    return this.api.get<LoyaltyTierHistoryEntry[]>(`/loyalty/cards/${id}/niveles`);
  }

  // Historial de cambios de catálogo (teléfono/nombre/activa/tarjetaLegada/koreClienteId/
  // koreMonedero) — endpoint backend ya existía (ver loyalty.routes.js), nunca se había
  // conectado al frontend. `nivel` no vive acá, ver listarNiveles() arriba.
  obtenerHistorialCambios(id: string): Observable<LoyaltyCardAuditLog[]> {
    return this.api.get<LoyaltyCardAuditLog[]>(`/loyalty/cards/${id}/historial`);
  }

  registrarAcumulacion(id: string, payload: LoyaltyAcumulacionPayload): Observable<LoyaltyMovimientoResult> {
    return this.api.post<LoyaltyMovimientoResult>(`/loyalty/cards/${id}/acumulaciones`, payload);
  }

  registrarCanje(id: string, payload: LoyaltyCanjePayload): Observable<LoyaltyMovimientoResult> {
    return this.api.post<LoyaltyMovimientoResult>(`/loyalty/cards/${id}/canjes`, payload);
  }

  registrarAjuste(id: string, payload: LoyaltyAjustePayload): Observable<LoyaltyMovimientoResult> {
    return this.api.post<LoyaltyMovimientoResult>(`/loyalty/cards/${id}/ajustes`, payload);
  }

  // ── Pago de comisiones (2026-12-03, loyalty:comisiones) ───────────────────
  // Preview de solo lectura (no escribe nada) — divergencia deliberada del criterio de
  // ACUMULACION/CANJE (que no muestran el monto antes de confirmar, ver movimiento-modal): esta
  // pantalla sí necesita mostrar subtotal/total/montos ANTES de que el cajero confirme. El `id`
  // de la tarjeta no afecta el cálculo (depende solo del Serie-Folio) pero viaja en la URL para
  // que el permiso/idempotencia se validen en el mismo contexto que el POST de abajo.
  previewComisiones(
    cardId: string, serieFolio: string, opcionBonificacion: 'A' | 'B',
  ): Observable<LoyaltyComisionesPreview> {
    return this.api.get<LoyaltyComisionesPreview>(
      `/loyalty/cards/${cardId}/comisiones/preview`, { serieFolio, opcionBonificacion },
    );
  }

  registrarPagoComisiones(cardId: string, payload: LoyaltyPagoComisionesPayload): Observable<LoyaltyPagoComisionesResult> {
    return this.api.post<LoyaltyPagoComisionesResult>(`/loyalty/cards/${cardId}/comisiones`, payload);
  }

  // Comprobante PDF (2026-12-03) — mismo criterio que obtenerFoto: api.downloadBlob → Blob →
  // URL.createObjectURL en el componente. El de preview NUNCA escribe nada (ver
  // generarComprobantePreview en el backend) — se abre en pestaña nueva, no se fuerza descarga, a
  // propósito distinto del oficial (ver pago-comisiones-modal.component.ts#confirmar): así nunca se
  // acumulan archivos descargados de operaciones que el cajero todavía no confirmó.
  previewComprobantePago(
    cardId: string, serieFolio: string, opcionBonificacion: 'A' | 'B',
    agente: string | null, recibe: string | null,
  ): Observable<Blob> {
    return this.api.downloadBlob(`/loyalty/cards/${cardId}/comisiones/preview/comprobante`, {
      serieFolio, opcionBonificacion, agente, recibe,
    });
  }

  /** `movimientoId` = id de la fila COMISION_EFECTIVO ya persistida (folio oficial, ver
   *  registrarPagoComisiones) — nunca recalcula nada, arma el PDF desde esa fila. Usado SOLO por
   *  la descarga automática al confirmar el pago (nunca deja auditoría — ver reimprimirComprobantePago). */
  descargarComprobantePago(cardId: string, movimientoId: number): Observable<Blob> {
    return this.api.downloadBlob(`/loyalty/cards/${cardId}/comisiones/${movimientoId}/comprobante`);
  }

  /** Reimpresión MANUAL del comprobante (2026-12-04, botón "Reimprimir comprobante" del historial)
   *  — ruta propia, distinta de la de arriba: esta SÍ deja auditoría (quién/cuándo + contador,
   *  visible solo en "Historial de cambios"), por eso POST y no GET. Mismo PDF, mismo endpoint de
   *  solo lectura de la fila ya persistida por debajo. */
  reimprimirComprobantePago(cardId: string, movimientoId: number): Observable<Blob> {
    return this.api.downloadBlobPost(`/loyalty/cards/${cardId}/comisiones/${movimientoId}/comprobante/reimprimir`, {});
  }

  /** Config del comprobante de Pago de comisiones (2026-12-03) — RFC/teléfono/fax/correo, el
   *  default de "Recibe" y los nombres de "Elaboró"/"Autoriza" (única fuente de verdad, ya no
   *  overridables por operación). Mismo criterio que obtenerFotoFolderId/guardarFotoFolderId. */
  obtenerComprobanteComisionesConfig(): Observable<LoyaltyComprobanteComisionesConfig> {
    return this.api.get<LoyaltyComprobanteComisionesConfig>('/loyalty/config/comprobante-comisiones');
  }

  guardarComprobanteComisionesConfig(
    valores: Partial<LoyaltyComprobanteComisionesConfig>,
  ): Observable<LoyaltyComprobanteComisionesConfig> {
    return this.api.put<LoyaltyComprobanteComisionesConfig>('/loyalty/config/comprobante-comisiones', valores);
  }

  /** Bonificación de Pago de comisiones (2026-12-24, pedido explícito del usuario: "hazlo
   *  completamente configurable") — Opción A/B de % efectivo+puntos. Mismo criterio que
   *  obtenerComprobanteComisionesConfig/guardarComprobanteComisionesConfig. */
  obtenerComisionBonificacionConfig(): Observable<LoyaltyComisionBonificacionConfig> {
    return this.api.get<LoyaltyComisionBonificacionConfig>('/loyalty/config/comision-bonificacion');
  }

  guardarComisionBonificacionConfig(
    valores: Partial<LoyaltyComisionBonificacionConfig>,
  ): Observable<LoyaltyComisionBonificacionConfig> {
    return this.api.put<LoyaltyComisionBonificacionConfig>('/loyalty/config/comision-bonificacion', valores);
  }

  // Lectura de la config vigente — la edición (PUT /config/porcentajes, loyalty:config)
  // llega en PR7. Se necesita acá para el preview en vivo de puntos del
  // movimiento-modal (D11: sin % configurado, el backend rechaza con 422).
  obtenerPorcentajes(): Observable<LoyaltyPorcentajes> {
    return this.api.get<LoyaltyPorcentajes>('/loyalty/config');
  }

  // `categoria` (split 2026-11-03, pedido explícito del usuario): filtra entre "Motivos de
  // ajuste" y "Catálogo de bonificaciones" (lealtad-config.component.ts, dos secciones separadas
  // sobre el mismo catálogo físico). Sin filtro trae ambas — mismo criterio que usa hoy el
  // selector de un AJUSTE nuevo en movimiento-modal.component.ts.
  // `soloVisibles` (2026-12-28): SOLO lo manda el selector de "Registrar ajuste"/"Registrar
  // bonificación" (movimiento-modal) — aplica la restricción de visibilidad por usuario
  // (Usuarios → "Ajustes de Lealtad que puede ver"). El catálogo de administración
  // (lealtad-config.component.ts) y las lecturas de historial/reportes NUNCA lo mandan: necesitan
  // ver el catálogo completo para no perder la etiqueta de un ajuste ya aplicado antes.
  listarReasons(filtro: { soloActivos?: boolean; categoria?: LoyaltyAdjustmentReasonCategoria; soloVisibles?: boolean } = {}): Observable<LoyaltyAdjustmentReason[]> {
    const params: Record<string, unknown> = {};
    if (filtro.soloActivos !== undefined) params['soloActivos'] = filtro.soloActivos;
    if (filtro.categoria)                 params['categoria']   = filtro.categoria;
    if (filtro.soloVisibles)              params['soloVisibles'] = true;
    return this.api.get<LoyaltyAdjustmentReason[]>('/loyalty/reasons', params);
  }

  // Lectura de sucursales con sus flags participaLealtad/permiteCanjeLealtad —
  // alimenta el combo de centro de costo del movimiento-modal.
  listarSucursales(): Observable<LoyaltySucursal[]> {
    if (!this.sucursales$) {
      this.sucursales$ = this.api.get<LoyaltySucursal[]>('/loyalty/sucursales').pipe(shareReplay(1));
    }
    return this.sucursales$;
  }

  // ── PR7: Config UI (loyalty:config) ───────────────────────────────────────

  guardarPorcentajes(payload: LoyaltyGuardarPorcentajesPayload): Observable<LoyaltyPorcentajes> {
    return this.api.put<LoyaltyPorcentajes>('/loyalty/config/porcentajes', payload);
  }

  // Límite mensual de consultas con código (2026-11-09) — mismo criterio de UI/contrato exacto que
  // tenía Congelamiento (retirado 2026-11-26, ver loyalty-kore-congelamiento.service.js en el
  // backend — Kore controla esa cadencia ahora vía webhook). Podés mandar 0 o null para
  // deshabilitar (sin límite).
  obtenerConsultaCodigoMaxMes(): Observable<LoyaltyConsultaCodigoMaxMesConfig> {
    return this.api.get<LoyaltyConsultaCodigoMaxMesConfig>('/loyalty/config/consulta-codigo-max-mes');
  }

  guardarConsultaCodigoMaxMes(max: number | null): Observable<LoyaltyConsultaCodigoMaxMesConfig> {
    return this.api.put<LoyaltyConsultaCodigoMaxMesConfig>('/loyalty/config/consulta-codigo-max-mes', { max });
  }

  // Límite de consultas SIN código (2026-11-20) — vistas extra dentro de la sesión corta que abre
  // confirmarCodigoConsulta, sin pedir un código nuevo (ver loyalty-recovery.service.js). A
  // diferencia de Congelamiento/Consulta con código, `max` nunca es null: default 3 si nunca se
  // configuró, 0 deshabilita las vistas extra de verdad (nunca "sin límite").
  obtenerSesionConsultaUsosMax(): Observable<LoyaltySesionConsultaUsosMaxConfig> {
    return this.api.get<LoyaltySesionConsultaUsosMaxConfig>('/loyalty/config/sesion-consulta-usos-max');
  }

  guardarSesionConsultaUsosMax(max: number): Observable<LoyaltySesionConsultaUsosMaxConfig> {
    return this.api.put<LoyaltySesionConsultaUsosMaxConfig>('/loyalty/config/sesion-consulta-usos-max', { max });
  }

  // Backoff de regeneración del código OTP (2026-12-02, pedido explícito del usuario, hecho
  // configurable el mismo día) — los 5 campos SIEMPRE viajan juntos, sin patch parcial.
  obtenerBackoffRegeneracionConfig(): Observable<LoyaltyBackoffRegeneracionConfig> {
    return this.api.get<LoyaltyBackoffRegeneracionConfig>('/loyalty/config/backoff-regeneracion');
  }

  guardarBackoffRegeneracionConfig(config: LoyaltyBackoffRegeneracionConfig): Observable<LoyaltyBackoffRegeneracionConfig> {
    return this.api.put<LoyaltyBackoffRegeneracionConfig>('/loyalty/config/backoff-regeneracion', config);
  }

  // Vigencia del código de autorización de canje con Kore (2026-11-13, pedido explícito del
  // usuario) — mismo criterio de UI/contrato que CONGELAMIENTO/CONSULTA_CODIGO_MAX_MES arriba, pero
  // `minutos` nunca es null (ver LoyaltyCanjeCodigoVigenciaConfig).
  obtenerCanjeCodigoVigenciaMin(): Observable<LoyaltyCanjeCodigoVigenciaConfig> {
    return this.api.get<LoyaltyCanjeCodigoVigenciaConfig>('/loyalty/config/canje-codigo-vigencia');
  }

  guardarCanjeCodigoVigenciaMin(minutos: number | null): Observable<LoyaltyCanjeCodigoVigenciaConfig> {
    return this.api.put<LoyaltyCanjeCodigoVigenciaConfig>('/loyalty/config/canje-codigo-vigencia', { minutos });
  }

  // Permitir saldo negativo en canje de puntos en venta (2026-11-20, PROVISIONAL, pedido explícito
  // del usuario) — mismo criterio de UI/permisos que el resto de esta sección, pero booleano en
  // vez de numérico (ver loyalty-kore-venta.service.js#_procesarUnAbonoNuevo en el backend).
  obtenerPermitirSaldoNegativoCanje(): Observable<LoyaltyPermitirSaldoNegativoCanjeConfig> {
    return this.api.get<LoyaltyPermitirSaldoNegativoCanjeConfig>('/loyalty/config/permitir-saldo-negativo-canje');
  }

  guardarPermitirSaldoNegativoCanje(habilitado: boolean): Observable<LoyaltyPermitirSaldoNegativoCanjeConfig> {
    return this.api.put<LoyaltyPermitirSaldoNegativoCanjeConfig>('/loyalty/config/permitir-saldo-negativo-canje', { habilitado });
  }

  // Envío de código OTP (WhatsApp), 2026-11-23, pedido explícito del usuario — mismo criterio de
  // UI/contrato que el resto de esta sección (GET/PUT sobre clave(s) en GlobalConfig 'lealtad').
  obtenerOtpEnvioModo(): Observable<LoyaltyOtpEnvioModoConfig> {
    return this.api.get<LoyaltyOtpEnvioModoConfig>('/loyalty/config/otp-envio-modo');
  }

  guardarOtpEnvioModo(modo: 'simulado' | 'real'): Observable<LoyaltyOtpEnvioModoConfig> {
    return this.api.put<LoyaltyOtpEnvioModoConfig>('/loyalty/config/otp-envio-modo', { modo });
  }

  obtenerOtpEnvioProveedor(): Observable<LoyaltyOtpEnvioProveedorConfig> {
    return this.api.get<LoyaltyOtpEnvioProveedorConfig>('/loyalty/config/otp-envio-proveedor');
  }

  guardarOtpEnvioProveedor(proveedor: string): Observable<LoyaltyOtpEnvioProveedorConfig> {
    return this.api.put<LoyaltyOtpEnvioProveedorConfig>('/loyalty/config/otp-envio-proveedor', { proveedor });
  }

  // Credenciales de WhatsApp — 7 claves separadas en el backend (ver LoyaltyOtpWhatsappConfig),
  // expuestas acá como un solo objeto. guardarOtpWhatsapp() manda un PATCH parcial de verdad: solo
  // las claves presentes en el payload se persisten (ver LoyaltyGuardarOtpWhatsappPayload) — nunca
  // mandar el placeholder enmascarado de token/appSecret como si fuera un valor nuevo.
  obtenerOtpWhatsapp(): Observable<LoyaltyOtpWhatsappConfig> {
    return this.api.get<LoyaltyOtpWhatsappConfig>('/loyalty/config/otp-whatsapp');
  }

  guardarOtpWhatsapp(payload: LoyaltyGuardarOtpWhatsappPayload): Observable<LoyaltyOtpWhatsappConfig> {
    return this.api.put<LoyaltyOtpWhatsappConfig>('/loyalty/config/otp-whatsapp', payload);
  }

  // Especialidades (2026-10-23) — catálogo de referencia, fusionado en el panel de Lealtad
  // (ver lealtad-config.component.ts) en vez de Configuraciones Globales genérico.
  obtenerEspecialidades(): Observable<string[]> {
    return this.api.get<string[]>('/loyalty/config/especialidades');
  }

  guardarEspecialidades(especialidades: string[]): Observable<string[]> {
    return this.api.put<string[]>('/loyalty/config/especialidades', { especialidades });
  }

  // Foto de clientes (2026-10-29) — Folder ID de Drive consumido por
  // drive-loyalty-foto.service.js, mismo criterio de UI que Especialidades arriba.
  obtenerFotoFolderId(): Observable<{ folderId: string }> {
    return this.api.get<{ folderId: string }>('/loyalty/config/foto-folder');
  }

  guardarFotoFolderId(folderId: string): Observable<{ folderId: string }> {
    return this.api.put<{ folderId: string }>('/loyalty/config/foto-folder', { folderId });
  }

  // Historial de un valor de configuración de Lealtad (2026-10-29) — el audit log ya existe
  // (ConfigAuditLog, ver global-config.service.js#setValue en el backend) para cada guardado de
  // % por nivel/ESPECIALIDADES/FOTO_CLIENTE_FOLDER_ID; esto solo lo expone para esta pantalla
  // (loyalty:config) sin pedirle config:manage al staff, a diferencia de
  // ConfigService.listAuditLog (gateado por config:manage, Central de configuración genérica).
  obtenerHistorialConfig(clave: string): Observable<ConfigAuditLog[]> {
    return this.api.get<ConfigAuditLog[]>(`/loyalty/config/historial/${clave}`);
  }

  crearReason(payload: LoyaltyCrearReasonPayload): Observable<LoyaltyAdjustmentReason> {
    return this.api.post<LoyaltyAdjustmentReason>('/loyalty/reasons', payload);
  }

  editarReason(id: number, payload: LoyaltyEditarReasonPayload): Observable<LoyaltyAdjustmentReason> {
    return this.api.patch<LoyaltyAdjustmentReason>(`/loyalty/reasons/${id}`, payload);
  }

  // ── Catálogo de Promociones (ej. "Buen Fin", loyalty:config) ──────────────

  listarPromociones(soloActivas?: boolean): Observable<LoyaltyPromotion[]> {
    return this.api.get<LoyaltyPromotion[]>(
      '/loyalty/promociones',
      soloActivas !== undefined ? { soloActivas } : undefined,
    );
  }

  crearPromocion(payload: LoyaltyCrearPromocionPayload): Observable<LoyaltyPromotion> {
    return this.api.post<LoyaltyPromotion>('/loyalty/promociones', payload);
  }

  editarPromocion(id: number, payload: LoyaltyEditarPromocionPayload): Observable<LoyaltyPromotion> {
    return this.api.patch<LoyaltyPromotion>(`/loyalty/promociones/${id}`, payload);
  }

  actualizarSucursal(id: number, payload: LoyaltyActualizarSucursalPayload): Observable<LoyaltySucursal> {
    // Invalida el caché de listarSucursales() — de lo contrario, tras editar
    // una bandera acá, otra pantalla (ej. movimiento-modal) seguiría viendo
    // el catálogo desactualizado durante el resto de la sesión.
    this.sucursales$ = undefined;
    return this.api.patch<LoyaltySucursal>(`/loyalty/sucursales/${id}`, payload);
  }

  // ── Catálogos Kore configurables (2026-10-26, loyalty:config/loyalty:read) ──────────────

  listarConceptosKore(soloActivos?: boolean): Observable<LoyaltyKoreConcepto[]> {
    return this.api.get<LoyaltyKoreConcepto[]>(
      '/loyalty/config/conceptos-kore',
      soloActivos !== undefined ? { soloActivos } : undefined,
    );
  }

  sincronizarConceptosKore(): Observable<LoyaltySyncKoreResult> {
    return this.api.post<LoyaltySyncKoreResult>('/loyalty/config/conceptos-kore/sync', {});
  }

  actualizarConceptoKore(id: number, acumulaPuntos: boolean): Observable<LoyaltyKoreConcepto> {
    return this.api.patch<LoyaltyKoreConcepto>(`/loyalty/config/conceptos-kore/${id}`, { acumulaPuntos });
  }

  listarFormasPagoKore(soloActivos?: boolean): Observable<LoyaltyKoreFormaPago[]> {
    return this.api.get<LoyaltyKoreFormaPago[]>(
      '/loyalty/config/formas-pago-kore',
      soloActivos !== undefined ? { soloActivos } : undefined,
    );
  }

  sincronizarFormasPagoKore(): Observable<LoyaltySyncKoreResult> {
    return this.api.post<LoyaltySyncKoreResult>('/loyalty/config/formas-pago-kore/sync', {});
  }

  actualizarFormaPagoKore(
    id: number,
    payload: { acumulaPuntos?: boolean; esPuntos?: boolean },
  ): Observable<LoyaltyKoreFormaPago> {
    return this.api.patch<LoyaltyKoreFormaPago>(`/loyalty/config/formas-pago-kore/${id}`, payload);
  }

  // ── Catálogo de niveles Kore (2026-11-06) — porcentaje autoritativo de Kore, esInicial es el
  // único campo editable desde Numo ────────────────────────────────────────────────────────────

  listarNivelesKore(soloActivos?: boolean): Observable<LoyaltyKoreNivel[]> {
    return this.api.get<LoyaltyKoreNivel[]>(
      '/loyalty/config/niveles-kore',
      soloActivos !== undefined ? { soloActivos } : undefined,
    );
  }

  sincronizarNivelesKore(): Observable<LoyaltySyncKoreResult> {
    return this.api.post<LoyaltySyncKoreResult>('/loyalty/config/niveles-kore/sync', {});
  }

  actualizarNivelKore(id: number, esInicial: boolean): Observable<LoyaltyKoreNivel> {
    return this.api.patch<LoyaltyKoreNivel>(`/loyalty/config/niveles-kore/${id}`, { esInicial });
  }

  // ── Ventas de Kore que fallaron al procesar (webhook de venta, loyalty:config) ────────────────
  // Sin paginar (findAll directo en el backend, orden createdAt DESC) — el volumen esperado es
  // bajo (solo las que realmente fallan), no amerita paginación todavía.
  listarVentasFallidas(soloNoResueltas = true): Observable<LoyaltyKoreVentaFallida[]> {
    return this.api.get<LoyaltyKoreVentaFallida[]>('/loyalty/kore/ventas-fallidas', { soloNoResueltas });
  }

  // Ack manual: NO dispara ningún reproceso automático (decisión de diseño ya confirmada con el
  // usuario) — solo marca resuelto:true con el usuario actual y timestamp. Kore reenvía el mismo
  // serieFolio por su cuenta y, al ser idempotente, esta vez debería aplicar bien.
  marcarVentaFallidaResuelta(id: number): Observable<LoyaltyKoreVentaFallida> {
    return this.api.patch<LoyaltyKoreVentaFallida>(`/loyalty/kore/ventas-fallidas/${id}/resolver`, {});
  }

  // ── Reversiones de puntos por retiro de venta de Kore CON depósito bancario relacionado ──────
  // Solo lectura/auditoría (no hay acción de "resolver" acá, a diferencia de ventas-fallidas) —
  // sin paginar, sin params, mismo criterio que listarVentasFallidas: el backend ya devuelve solo
  // las reversiones que SÍ tenían un depósito bancario real detrás.
  listarVentasRetiradasConDeposito(): Observable<LoyaltyKoreVentaRetiroConDeposito[]> {
    return this.api.get<LoyaltyKoreVentaRetiroConDeposito[]>('/loyalty/kore/ventas-retiradas-con-deposito');
  }

  // ── Auditoría de eventos OTP (2026-11-13, pedido explícito del usuario, loyalty:auditoria) ──
  // Consulta pública Y canje con Kore (misma tabla, filtro `tipo`) — ver loyalty-security-event.service.js.
  // El filtro completo viaja tal cual a ApiService.get(), que ya descarta claves vacías/undefined.
  listarEventosSeguridad(filtro: LoyaltySecurityEventFilter = {}): Observable<LoyaltySecurityEventListResult> {
    return this.api.get<LoyaltySecurityEventListResult>('/loyalty/auditoria/eventos-seguridad', { ...filtro });
  }

  // Auditoría de pagos Kore (2026-11-17, pedido explícito del usuario, loyalty:auditoria) — cada
  // request real a /venta y /ventas, con su resultado. Ver loyalty-kore-venta-log.service.js.
  listarVentasLogKore(filtro: LoyaltyKoreVentaLogFilter = {}): Observable<LoyaltyKoreVentaLogListResult> {
    return this.api.get<LoyaltyKoreVentaLogListResult>('/loyalty/kore/ventas-log', { ...filtro });
  }

  // Auditoría del webhook de congelamiento por inactividad de Kore (2026-12-22, Opción C de la
  // investigación cerrada con el usuario, loyalty:auditoria) — combina desactivacion_tarjeta
  // (LoyaltyCardAuditLog) + cancelacion_puntos (LoyaltyPointsLedger). Ver
  // loyalty-kore-congelamiento-auditoria.service.js.
  listarAuditoriaCongelamientoKore(filtro: LoyaltyCongelamientoKoreFilter = {}): Observable<LoyaltyCongelamientoKoreListResult> {
    return this.api.get<LoyaltyCongelamientoKoreListResult>('/loyalty/auditoria/congelamiento-kore', { ...filtro });
  }

  // Consulta pública (D13: '/loyalty/public/' está excluido del uriMatcher de
  // AuthHttpInterceptor en app.module.ts — esta llamada sale sin Bearer, haya
  // o no sesión iniciada). Nunca se cachea: '/loyalty/' está en
  // NO_CACHE_PATTERNS (http-cache.interceptor.ts, PR5).
  // @deprecated 2026-10-26 — reemplazada por solicitarCodigoRecuperacion() +
  // confirmarCodigoConsulta() en LealtadConsultaComponent (NIP estático →
  // código OTP, ver memoria project_lealtad_consulta_publica_otp). Se deja el
  // método porque el endpoint sigue vivo en el backend (uso interno/futuro),
  // pero la vista pública ya no lo llama.
  consultaPublica(telefono: string, nip: string): Observable<LoyaltyConsultaPublicaResult> {
    return this.api.post<LoyaltyConsultaPublicaResult>('/loyalty/public/consulta', { telefono, nip });
  }

  // Recuperación de código para la consulta pública (mismo criterio D13 que
  // consultaPublica: sin Bearer, nunca se cachea). Paso 1: solicita un código
  // de verificación — la respuesta es siempre genérica (anti-enumeración),
  // más `codigoDev` fuera de producción mientras no haya un proveedor de
  // mensajería real. El flujo "recuperar NIP" (paso 2 original de este paso 1)
  // se eliminó 2026-10-26 — ver confirmarCodigoConsulta más abajo, único
  // consumidor de este paso 1 ahora.
  solicitarCodigoRecuperacion(telefono: string): Observable<LoyaltySolicitarCodigoResult> {
    return this.api.post<LoyaltySolicitarCodigoResult>('/loyalty/public/recuperacion/solicitar', { telefono });
  }

  // Paso 2 (flujo "consulta de puntos", 2026-10-26 — reemplaza al NIP estático
  // en LealtadConsultaComponent): mismo código que solicitarCodigoRecuperacion,
  // pero al confirmarlo devuelve el saldo en vez de un NIP nuevo.
  confirmarCodigoConsulta(telefono: string, codigo: string): Observable<LoyaltyConsultaPublicaResult> {
    return this.api.post<LoyaltyConsultaPublicaResult>('/loyalty/public/consulta/confirmar', { telefono, codigo });
  }

  // Sesión de consulta post-código (2026-11-09, mismo criterio D13 que los dos métodos de
  // arriba: sin Bearer, nunca se cachea) — "ver de nuevo" el saldo con el token emitido por
  // confirmarCodigoConsulta, sin pedir un código nuevo (hasta 3 veces, ver backend).
  verConsultaSesion(telefono: string, token: string): Observable<LoyaltyVerConsultaSesionResult> {
    return this.api.post<LoyaltyVerConsultaSesionResult>('/loyalty/public/consulta/ver', { telefono, token });
  }

  // Deja un correo de contacto futuro (2026-11-09) — requiere la misma sesión vigente que
  // verConsultaSesion, pero no consume un uso de vista. Opcional de cara al cliente.
  guardarEmailConsulta(telefono: string, token: string, email: string): Observable<LoyaltyGuardarEmailConsultaResult> {
    return this.api.post<LoyaltyGuardarEmailConsultaResult>('/loyalty/public/consulta/email', { telefono, token, email });
  }

  // Deja o actualiza la fecha de nacimiento que el cliente certifica él mismo (2026-11-23) —
  // mismo criterio D13 que guardarEmailConsulta: sin Bearer, misma sesión vigente, no consume un
  // uso de vista. Opcional de cara al cliente.
  guardarFechaNacimientoConsulta(telefono: string, token: string, fechaNacimiento: string): Observable<LoyaltyGuardarFechaNacimientoConsultaResult> {
    return this.api.post<LoyaltyGuardarFechaNacimientoConsultaResult>(
      '/loyalty/public/consulta/fecha-nacimiento', { telefono, token, fechaNacimiento },
    );
  }

  // Sube/reemplaza la foto propia del cliente (2026-11-23) — multipart (mismo criterio que
  // generarConcentrado/clasificarImportacion más abajo: ApiService.post() no fuerza Content-Type
  // JSON cuando el body es un FormData). Misma sesión vigente que guardarEmailConsulta, no
  // consume un uso de vista.
  guardarFotoConsulta(telefono: string, token: string, foto: File): Observable<LoyaltyGuardarFotoConsultaResult> {
    const formData = new FormData();
    formData.append('telefono', telefono);
    formData.append('token', token);
    formData.append('foto', foto);
    return this.api.post<LoyaltyGuardarFotoConsultaResult>('/loyalty/public/consulta/foto', formData);
  }

  // ── Migración de clientes legados (loyalty:importar, admin-only) ────────
  // Ambos archivos son opcionales e independientes entre sí (al menos uno debe venir,
  // lo valida el backend). FormData con dos campos distintos ('clientes'/'puntos') en
  // una sola request — ApiService.post() no fuerza Content-Type JSON cuando el body es
  // un FormData, el navegador arma el multipart/form-data con el boundary correcto.
  generarConcentrado(clientes: File | null, puntos: File | null): Observable<LoyaltyImportConcentrado> {
    const formData = new FormData();
    if (clientes) formData.append('clientes', clientes);
    if (puntos) formData.append('puntos', puntos);
    return this.api.post<LoyaltyImportConcentrado>('/loyalty/import/concentrado', formData);
  }

  // Dry-run: clasifica contra la DB real (loyalty-import-apply.service#clasificar)
  // sin escribir nada — mismo endpoint que aplicarImportacion(), sin ?confirmar=true.
  clasificarImportacion(clientes: File | null, puntos: File | null): Observable<LoyaltyImportClasificacion> {
    const formData = new FormData();
    if (clientes) formData.append('clientes', clientes);
    if (puntos) formData.append('puntos', puntos);
    return this.api.post<LoyaltyImportClasificacion>('/loyalty/import/aplicar', formData);
  }

  // Aplica de verdad: crea tarjetas/movimientos MIGRACION/pendientes en lotes de 200 filas
  // (cada lote su propia transacción). Aborta con 422 (sin escrituras) si queda alguna fila
  // bloqueante — el admin debe correr clasificarImportacion() primero. Desde 2026-10-19 este
  // endpoint ya NO devuelve el resultado final directo (migrar ~9,633 filas tarda ~22min,
  // no cabe en una request) — responde de inmediato con el jobId y el progreso/resultado
  // final llegan por socket (lealtadApplyProgress$/Done$/Error$ en socket.service.ts).
  aplicarImportacion(clientes: File | null, puntos: File | null): Observable<LoyaltyImportAplicarJobIniciado> {
    const formData = new FormData();
    if (clientes) formData.append('clientes', clientes);
    if (puntos) formData.append('puntos', puntos);
    return this.api.post<LoyaltyImportAplicarJobIniciado>('/loyalty/import/aplicar?confirmar=true', formData);
  }

  // ── Correcciones (re-subida del Excel de filas bloqueantes corregidas a mano, 2026-10-19) ──
  // Flujo independiente del par clientes.csv/puntos.pdf — un único campo 'correcciones' (.xlsx).
  // Mismo contrato dry-run/confirmar que generarConcentrado/clasificarImportacion/aplicarImportacion.
  clasificarCorrecciones(file: File): Observable<LoyaltyImportCorreccionClasificacion> {
    const formData = new FormData();
    formData.append('correcciones', file);
    return this.api.post<LoyaltyImportCorreccionClasificacion>('/loyalty/import/correcciones', formData);
  }

  // Aplica de verdad: misma máquina de job en background (lotes de 200, progreso/resultado por
  // socket) que aplicarImportacion() — ver iniciarAplicarCorreccionesJob en el backend.
  aplicarCorrecciones(file: File): Observable<LoyaltyImportAplicarJobIniciado> {
    const formData = new FormData();
    formData.append('correcciones', file);
    return this.api.post<LoyaltyImportAplicarJobIniciado>('/loyalty/import/correcciones?confirmar=true', formData);
  }

  // ── Clientes pendientes (sin teléfono, decisión de negocio 2026-10-19) ──────

  // search (2026-10-29): mismo patrón que listarPendientesRevisionKore arriba — solo se manda si
  // viene con contenido, para no ensuciar la query string en la carga inicial sin buscador.
  listarPendientes(page = 1, limit = 50, search = ''): Observable<LoyaltyPendingEnrollmentListResult> {
    const params: Record<string, unknown> = { page, limit };
    if (search) params['search'] = search;
    return this.api.get<LoyaltyPendingEnrollmentListResult>('/loyalty/import/pendientes', params);
  }

  /** Trae TODOS los grupos pendientes de una sola vez (sin paginar), para exportar a Excel. */
  exportarPendientes(): Observable<LoyaltyPendingEnrollmentListResult> {
    return this.api.get<LoyaltyPendingEnrollmentListResult>('/loyalty/import/pendientes', { exportar: true });
  }

  completarPendiente(id: number, telefono: string): Observable<LoyaltyCompletarPendienteResult> {
    return this.api.post<LoyaltyCompletarPendienteResult>(`/loyalty/import/pendientes/${id}/completar`, { telefono });
  }

  /** Decisión de negocio 2026-10-19: el admin puede decidir que un cliente legado sin teléfono
   *  ya no se va a migrar. Nunca borra la fila — solo cambia su estado. */
  rechazarPendiente(id: number): Observable<LoyaltyPendingEnrollment> {
    return this.api.post<LoyaltyPendingEnrollment>(`/loyalty/import/pendientes/${id}/rechazar`, {});
  }

  /** Un solo UPDATE masivo en el backend — sin bcrypt/NIP de por medio, no hace falta job. */
  rechazarTodosPendientes(): Observable<{ rechazados: number }> {
    return this.api.post<{ rechazados: number }>('/loyalty/import/pendientes/rechazar-todos', {});
  }

  // ── Match de clientes contra Kore (loyalty:importar, 2026-10-22) ────────────
  // Sin body — cruza por tarjetaLegada/monedero, no depende de ningún archivo subido. Arranca EN
  // BACKGROUND (mismo criterio que aplicarImportacion()/aplicarCorrecciones(): responde 202+jobId
  // de inmediato, el progreso/resultado final llegan por socket — ver
  // lealtadKoreMatchProgress$/Done$/Error$ en socket.service.ts). A diferencia de esos dos, acá no
  // hace falta subir ningún archivo: se puede re-correr en cualquier momento, cuantas veces haga
  // falta (idempotente, ver docstring de loyalty-kore-match.service.js en el backend).
  iniciarMatchKore(): Observable<LoyaltyKoreMatchJobIniciado> {
    return this.api.post<LoyaltyKoreMatchJobIniciado>('/loyalty/import/kore-match', {});
  }

  /** Fallback de recuperación (2026-10-23, hallazgo de resiliencia) — el backend ya lo exponía
   *  para la migración principal (GET /aplicar-job/:jobId) pero el equivalente de Kore
   *  (GET /kore-match-job/:jobId) nunca se consumía desde acá. Se usa para reintentar la
   *  descarga del Excel de detalle sin tener que re-correr el match completo contra Kore (ver
   *  reintentarDescargaExcelKoreMatch() en importar-clientes.component.ts). 404 si el job ya
   *  expiró (TTL del backend) o nunca existió. */
  obtenerEstadoMatchKoreJob(jobId: string): Observable<LoyaltyKoreMatchJobEstado> {
    return this.api.get<LoyaltyKoreMatchJobEstado>(`/loyalty/import/kore-match-job/${jobId}`);
  }

  // ── Reportes (2026-10-29, LealtadReportesPanelComponent) ────────────────────

  /** Trae TODAS las tarjetas que matchean el filtro de una sola vez (sin paginar) — mismo
   *  endpoint que listar() con `exportar=true` (contrato del backend: misma forma de respuesta,
   *  solo sin paginar), mismo criterio que exportarPendientes() arriba. */
  exportarTarjetas(filtros: LoyaltyCardsExportFilter = {}): Observable<LoyaltyCardsExportResult> {
    const params: Record<string, unknown> = { exportar: true };
    if (filtros.search)    params['search'] = filtros.search;
    if (filtros.nivel)     params['nivel']  = filtros.nivel;
    if (filtros.activa !== undefined && filtros.activa !== '') params['activa'] = filtros.activa;
    if (filtros.origen)    params['origen'] = filtros.origen;
    if (filtros.fechaAltaInicio) params['fechaAltaInicio'] = filtros.fechaAltaInicio;
    if (filtros.fechaAltaFin)    params['fechaAltaFin']    = filtros.fechaAltaFin;
    if (filtros.revisionPendiente !== undefined && filtros.revisionPendiente !== '') {
      params['revisionPendiente'] = filtros.revisionPendiente;
    }
    return this.api.get<LoyaltyCardsExportResult>('/loyalty/cards', params);
  }

  private _paramsLedgerExport(filtros: LoyaltyLedgerExportFilter): Record<string, unknown> {
    const params: Record<string, unknown> = {};
    if (filtros.fechaInicio)    params['fechaInicio']    = filtros.fechaInicio;
    if (filtros.fechaFin)       params['fechaFin']       = filtros.fechaFin;
    if (filtros.tipo)           params['tipo']           = filtros.tipo;
    if (filtros.nivelAplicado)  params['nivelAplicado']  = filtros.nivelAplicado;
    if (filtros.origen)         params['origen']         = filtros.origen;
    if (filtros.reasonId != null)      params['reasonId']      = filtros.reasonId;
    if (filtros.usuarioNombre)         params['usuarioNombre'] = filtros.usuarioNombre;
    if (filtros.telefono)              params['telefono']      = filtros.telefono;
    if (filtros.puntosMin != null)     params['puntosMin']     = filtros.puntosMin;
    if (filtros.puntosMax != null)     params['puntosMax']     = filtros.puntosMax;
    return params;
  }

  /** GET /loyalty/ledger/export (nuevo, 2026-10-29) — trae TODOS los movimientos que matchean el
   *  filtro, sin paginar, con card/reason/centroCosto ya resueltos para exportar directo. Exige
   *  loyalty:reportes (2026-12-29) — NUNCA centroCostoId acá, ver exportarMovimientosPorCentro. */
  exportarMovimientos(filtros: LoyaltyLedgerExportFilter = {}): Observable<LoyaltyLedgerExportResult> {
    return this.api.get<LoyaltyLedgerExportResult>('/loyalty/ledger/export', this._paramsLedgerExport(filtros));
  }

  /** GET /loyalty/reportes/movimientos-por-centro (2026-12-29, separación de responsabilidades) —
   *  ruta PROPIA del reporte "Movimientos por centro", con su propio permiso
   *  (loyalty:reportes:por-centro) separado de exportarMovimientos/loyalty:reportes. Mismos
   *  filtros + centroCostoId, que acá sí viaja (obligatorio o 'Todos' según el selector de la UI). */
  exportarMovimientosPorCentro(filtros: LoyaltyLedgerExportFilter = {}): Observable<LoyaltyLedgerExportResult> {
    const params = this._paramsLedgerExport(filtros);
    if (filtros.centroCostoId != null) params['centroCostoId'] = filtros.centroCostoId;
    return this.api.get<LoyaltyLedgerExportResult>('/loyalty/reportes/movimientos-por-centro', params);
  }

  /** GET /loyalty/reportes/anomalias (2026-12-21) — a diferencia de exportarMovimientos/
   *  exportarTarjetas (agregan en memoria del lado del cliente), la detección corre 100% en el
   *  backend (ver loyalty-anomalias.service.js). `desde`/`hasta` son obligatorios. */
  generarReporteAnomalias(filtros: LoyaltyAnomaliasFilter): Observable<LoyaltyAnomaliaRow[]> {
    return this.api.get<LoyaltyAnomaliaRow[]>('/loyalty/reportes/anomalias', {
      desde: filtros.desde, hasta: filtros.hasta,
    });
  }
}
