import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpEvent } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiService } from './api.service';

export * from '../models/bank.model';
export * from '../models/caja-transferencia.model';
export * from '../models/ficha-efectivo-transferencia.model';
import { CajaTransferenciaBandeja, CajaTransferencia } from '../models/caja-transferencia.model';
import { FichaEfectivoTransferenciaBandeja } from '../models/ficha-efectivo-transferencia.model';
import {
  NetpayConsultaResultado, NetpayBandejaResultado, NetpayEvaluarPayload, NetpayEvaluarResultado,
  NetpayResolverPayload, NetpayResolverResultado, NetpayRechazarPayload, NetpayRechazarResultado,
  NetpayCandidatosResultado, NetpayCandidatoMovimiento,
} from '../models/netpay-transaccion.model';
import {
  NetpayReporteEstatus, NetpayReporteUploadResultado, NetpayReporteReevaluarResultado, NetpayReporteListaResultado,
  NetpayReporteDetalleResultado, NetpayReporteResolverPayload, NetpayReporteResolverResultado,
  NetpayReporteRechazarResultado, NetpayReporteEliminarResultado, NetpayReporteRestaurarResultado,
  NetpayReporteFolioKoreResultado, NetpayComisionResultado, NetpayUltimaCargaResultado,
  NetpayUploadJobIniciado, NetpayUploadJobEstado,
} from '../models/netpay-reporte.model';
import {
  ShopifyReporteEstatus, ShopifyReporteUploadResultado, ShopifyReporteListaResultado,
  ShopifyReporteDetalleResultado, ShopifyReporteCandidatosResultado, ShopifyReporteEvaluarResultado,
  ShopifyReporteResolverPayload, ShopifyReporteResolverResultado, ShopifyReporteRechazarResultado,
  ShopifyReporteEliminarResultado, ShopifyReporteRestaurarResultado,
} from '../models/shopify-reporte.model';
import {
  BankCard, BankStatusStats, UploadResult, BankFilter, BankMovement, BankStatus,
  IdentificadoPorEntry, ErpLink, HistorialVinculacionEntry, BankConfig, BankIdentificador, ErpFormaPago,
  SesionCajaResult, CobroBanco, CobroConcepto, AplicarCobroPayload, AplicarCobroResult,
  AplicarCobroPayloadMulti, ErpSaldoFavor, UpdateMovementDto, BankRule,
  RefacturacionesCycResult, MostradorCycResult, PagosCycResult, ErpCxC, DuplicatesResult,
  KoreCuentaPPD, ErpSyncJobResult, ErpSyncJobSummary, ErpFolioFiscalUltimaCorridaResumen, CfdiBusquedaResult,
  ErpReversion, FormasPagoCxcResult, ErpCxcAbonoPreview,
  FichaEfectivoCandidata, FichaEfectivoLink, FichaEfectivoEstado,
  BankIndicadoresIdentificacion,
  BankUsuariosConIdentificaciones,
  BankLedgerDiario,
  BankLedgerMensual,
  BankAntiguedadDepositos,
  BankAntiguedadPorAnio,
  BankAntiguedadPorDiaMesActual,
  BankTiempoIdentificacion,
  BankTiempoIdentificacionPeriodo,
  BankTiempoIdentificacionCobranza,
  BankTiempoIdentificacionCobranzaPeriodo,
  CorteDescarga,
  ResultadoTraspasosInternos,
} from '../models/bank.model';

@Injectable({ providedIn: 'root' })
export class BankService {
  constructor(private api: ApiService, private http: HttpClient) {}

  private koreHeaders(): HttpHeaders {
    const token = localStorage.getItem('numo_kore_token') ?? '';
    return new HttpHeaders({ 'X-Kore-Token': token });
  }

  // `fechaInicio`/`fechaFin` (2026-09-23, rango continuo del dashboard "Estatus"): mismo
  // criterio de precedencia que indicadores()/reporteIndicadores() — un rango explícito gana
  // sobre year/month, resuelto del lado del backend (getCards()).
  cards(
    year?: number | null, month?: number | null,
    fechaInicio?: string | null, fechaFin?: string | null,
  ): Observable<BankCard[]> {
    const params: Record<string, unknown> = {};
    if (year  != null) params['year']  = year;
    if (month != null) params['month'] = month;
    if (fechaInicio)   params['fechaInicio'] = fechaInicio;
    if (fechaFin)      params['fechaFin']    = fechaFin;
    return this.api.get('/banks/cards', params);
  }

  statusStats(year?: number | null, month?: number | null, banco?: string | null): Observable<BankStatusStats> {
    const params: Record<string, unknown> = {};
    if (year  != null) params['year']  = year;
    if (month != null) params['month'] = month;
    if (banco)         params['banco'] = banco;
    return this.api.get('/banks/stats', params);
  }

  // 2026-07-31: separado de statusStats() — el dashboard solo necesitaba la lista de años y
  // pagaba la agregación completa de /stats para descartar todo lo demás. Acepta banco para que
  // el combo no ofrezca años sin datos para el banco filtrado.
  years(banco?: string | null): Observable<{ years: number[] }> {
    const params: Record<string, unknown> = {};
    if (banco) params['banco'] = banco;
    return this.api.get('/banks/years', params);
  }

  // Params compartidos entre indicadores()/reporteIndicadores() (2026-09-18, rango de días
  // del dashboard de Cobranza) — la pantalla y la descarga deben mandar EXACTAMENTE los
  // mismos filtros para que nunca diverjan. `fechaInicio`/`fechaFin` (YYYY-MM-DD) ganan
  // sobre `year`/`month` del lado del backend (ver bank-indicadores.service.js#_resolverMatchTiempo)
  // — igual se mandan ambos si están seteados, es el backend el que decide la precedencia.
  private buildIndicadoresParams(
    banco?: string | null, categoria?: string | null, year?: number | null, month?: number | null,
    fechaInicio?: string | null, fechaFin?: string | null, userIds?: string[],
  ): Record<string, unknown> {
    const params: Record<string, unknown> = {};
    if (banco)         params['banco']       = banco;
    if (categoria)     params['categoria']   = categoria;
    if (year  != null) params['year']        = year;
    if (month != null) params['month']       = month;
    if (fechaInicio)   params['fechaInicio'] = fechaInicio;
    if (fechaFin)      params['fechaFin']    = fechaFin;
    if (userIds && userIds.length) params['userIds'] = userIds.join(',');
    return params;
  }

  // `userIds` (2026-09-17, dashboard de Cobranza): con BANKS_CONFIG el backend acota el
  // equipo completo a los ids elegidos (o los ignora y ve TODO el equipo si viene vacío);
  // sin ese permiso, el backend lo ignora siempre y fuerza el scope al propio usuario —
  // ver bank.routes.js#_resolverScopeUserIdBancos. Mismo criterio de serialización CSV
  // que CollectionRequestService#indicadores().
  indicadores(
    banco?: string | null,
    categoria?: string | null,
    year?: number | null,
    month?: number | null,
    userIds?: string[],
    fechaInicio?: string | null,
    fechaFin?: string | null,
  ): Observable<BankIndicadoresIdentificacion> {
    return this.api.get('/banks/indicadores', this.buildIndicadoresParams(banco, categoria, year, month, fechaInicio, fechaFin, userIds));
  }

  // Excel descargable del mismo indicador (2026-09-18, pedido explícito del usuario: "el
  // rango de fechas que ya tiene Solicitudes de Cobro, para medir el día o días que se
  // deseen y poder descargar esta información") — mismo permiso/scope que indicadores(),
  // ver bank.routes.js#/indicadores/reporte.
  reporteIndicadores(
    banco?: string | null, categoria?: string | null, year?: number | null, month?: number | null,
    fechaInicio?: string | null, fechaFin?: string | null, userIds?: string[],
  ): Observable<Blob> {
    return this.api.downloadBlob('/banks/indicadores/reporte', this.buildIndicadoresParams(banco, categoria, year, month, fechaInicio, fechaFin, userIds));
  }

  // auth0Subs de usuarios con actividad real de identificación (cualquier vía) — alimenta
  // el filtro del dashboard de Cobranza, mismo permiso que indicadores() (BANKS_READ, no
  // es admin-only en sí — la sensibilidad está en el scope de /indicadores, no en esta lista).
  usuariosConIdentificaciones(): Observable<BankUsuariosConIdentificaciones> {
    return this.api.get('/banks/indicadores/usuarios-con-identificaciones');
  }

  // Ledger DIARIO del backlog (2026-10-30) — ver bank-indicadores.service.js#getLedgerDiario,
  // caso diario del ledger genérico. `mesOrigen` acota el ledger a lo cargado ese mes; sin
  // `desde`/`fechaFin`, el backend trae su propio default (últimos N días, HOY incluido en vivo).
  ledgerDiario(
    banco?: string | null,
    mesOrigen?: string | null,
    desde?: string | null,
    hasta?: string | null,
    cantidad = 14,
  ): Observable<BankLedgerDiario> {
    const params: Record<string, unknown> = { cantidad };
    if (banco)     params['banco']     = banco;
    if (mesOrigen) params['mesOrigen'] = mesOrigen;
    if (desde)     params['desde']     = desde;
    if (hasta)     params['hasta']     = hasta;
    return this.api.get('/banks/cortes/ledger-diario', params);
  }

  // Ledger MENSUAL del backlog (2026-10-30, tercera vuelta — reemplaza el chart de "antigüedad
  // por rango de días", descartado) — ver bank-indicadores.service.js#getLedgerMensual, caso
  // mensual del mismo ledger genérico. `mesOrigen` acota el ledger a lo cargado ese mes; sin
  // `desde`/`hasta`, el backend trae su propio default (últimos N meses, mes EN CURSO en vivo).
  ledgerMensual(
    banco?: string | null,
    mesOrigen?: string | null,
    desde?: string | null,
    hasta?: string | null,
    cantidad = 7,
  ): Observable<BankLedgerMensual> {
    const params: Record<string, unknown> = { cantidad };
    if (banco)     params['banco']     = banco;
    if (mesOrigen) params['mesOrigen'] = mesOrigen;
    if (desde)     params['desde']     = desde;
    if (hasta)     params['hasta']     = hasta;
    return this.api.get('/banks/cortes/ledger-mensual', params);
  }

  // Antigüedad del backlog "completamente vacío" (2026-11-06) — ver
  // bank-indicadores.service.js#getAntiguedadDepositos. Corte siempre "hoy", sin fecha
  // seleccionable — único parámetro es `banco`, igual que los demás endpoints de Cortes.
  // `fecha` (YYYY-MM-DD, opcional, 2026-11-06 segunda ronda): corte de un día pasado — default
  // hoy, comportamiento idéntico a antes cuando se omite.
  antiguedadDepositos(banco?: string | null, fecha?: string | null): Observable<BankAntiguedadDepositos> {
    const params: Record<string, unknown> = {};
    if (banco) params['banco'] = banco;
    if (fecha) params['fecha'] = fecha;
    return this.api.get('/banks/cortes/antiguedad', params);
  }

  // Corte por Año (2026-11-06, segunda ronda) — un corte por cada mes del año pedido, mismo
  // endpoint que antiguedadDepositos() pero con `anio` en vez de `fecha` (el backend cambia de
  // shape de respuesta según cuál venga).
  antiguedadDepositosPorAnio(banco: string | null, anio: string): Observable<BankAntiguedadPorAnio> {
    const params: Record<string, unknown> = { anio };
    if (banco) params['banco'] = banco;
    return this.api.get('/banks/cortes/antiguedad', params);
  }

  // Serie diaria de Antigüedad del mes en curso + cierre del mes anterior (2026-11-12) — ver
  // bank-indicadores.service.js#getAntiguedadPorDiaMesActual. Único parámetro es `banco`, igual
  // que el resto de los endpoints de Cortes.
  antiguedadPorDiaMesActual(banco?: string | null): Observable<BankAntiguedadPorDiaMesActual> {
    const params: Record<string, unknown> = {};
    if (banco) params['banco'] = banco;
    return this.api.get('/banks/cortes/antiguedad-por-dia', params);
  }

  // Mediana/percentil 90 del tiempo de identificación (2026-11-24) — ver
  // bank-indicadores.service.js#getTiempoIdentificacionGlobal. Sobre TODOS los depósitos
  // identificados HISTÓRICAMENTE del banco, no por mes/día — único parámetro es `banco`.
  tiempoIdentificacion(banco?: string | null): Observable<BankTiempoIdentificacion> {
    const params: Record<string, unknown> = {};
    if (banco) params['banco'] = banco;
    return this.api.get('/banks/cortes/tiempo-identificacion', params);
  }

  // Serie mensual/semanal del mismo indicador (2026-11-25, modal de Mediana/Percentil 90) —
  // `granularidad` default 'mensual' del lado del backend si se omite.
  tiempoIdentificacionPorPeriodo(banco?: string | null, granularidad: 'mensual' | 'semanal' = 'mensual'): Observable<BankTiempoIdentificacionPeriodo[]> {
    const params: Record<string, unknown> = { granularidad };
    if (banco) params['banco'] = banco;
    return this.api.get('/banks/cortes/tiempo-identificacion/periodo', params);
  }

  // Escenario "Cobranza" del mismo modal (2026-11-25) — mismos parámetros, TODOS los depósitos
  // identificados sin filtrar por código de cliente. Ver BankTiempoIdentificacionCobranza.
  tiempoIdentificacionCobranza(banco?: string | null): Observable<BankTiempoIdentificacionCobranza> {
    const params: Record<string, unknown> = {};
    if (banco) params['banco'] = banco;
    return this.api.get('/banks/cortes/tiempo-identificacion-cobranza', params);
  }

  tiempoIdentificacionCobranzaPorPeriodo(banco?: string | null, granularidad: 'mensual' | 'semanal' = 'mensual'): Observable<BankTiempoIdentificacionCobranzaPeriodo[]> {
    const params: Record<string, unknown> = { granularidad };
    if (banco) params['banco'] = banco;
    return this.api.get('/banks/cortes/tiempo-identificacion-cobranza/periodo', params);
  }

  // Excel de TODO el panel de Cortes (3 hojas: Mensual/Diario/Antigüedad, 2026-11-06, pedido
  // explícito del usuario: un solo botón de exportar, no uno por tab) — cada llamada deja un
  // registro nuevo en el historial de descargas del lado del backend (ver descargasCorte()).
  descargarCortes(banco?: string | null): Observable<Blob> {
    const params: Record<string, unknown> = {};
    if (banco) params['banco'] = banco;
    return this.api.downloadBlob('/banks/cortes/descargar', params);
  }

  // Historial de descargas de Cortes, más reciente primero, con el delta de "depósitos no
  // identificados" contra la descarga anterior del MISMO banco ya calculado del lado del
  // backend (ver bank-indicadores.service.js#listarDescargasCorte).
  descargasCorte(banco?: string | null): Observable<CorteDescarga[]> {
    const params: Record<string, unknown> = {};
    if (banco) params['banco'] = banco;
    return this.api.get('/banks/cortes/descargas', params);
  }

  // Vuelve a bajar el archivo real de una fila del historial (2026-11-06) — `id` es el `_id` de
  // Mongo de ese `CorteDescarga`. 400 si esa fila no tiene archivo disponible (la subida a Drive
  // falló en su momento, ver bank-indicadores.service.js#buildReporteCortes).
  descargarReporteCorteHistorico(id: string): Observable<Blob> {
    return this.api.downloadBlob(`/banks/cortes/descargas/${id}/descargar`);
  }

  // Drill-down de exportación "Identificados" de Mensual/Diario (2026-12-01, pedido explícito
  // del usuario tras auditar un caso real de producción: "¿a qué corresponden exactamente estos
  // movimientos?"). `periodo` es `YYYY-MM-DD` para granularidad 'diario' o `YYYY-MM` para
  // 'mensual' — mismo string que ya trae cada fila de la tabla, sin reformatear.
  descargarIdentificadosDetalle(params: { banco?: string | null; granularidad: 'diario' | 'mensual'; periodo: string }): Observable<Blob> {
    const { banco, granularidad, periodo } = params;
    const query: Record<string, unknown> = { granularidad, periodo };
    if (banco) query['banco'] = banco;
    return this.api.downloadBlob('/banks/cortes/identificados-detalle', query);
  }

  upload(file: File, banco?: string): Observable<UploadResult> {
    const extra = banco ? { banco } : undefined;
    return this.api.uploadFiles<UploadResult>('/banks/upload', [file], 'excelFile', extra);
  }

  downloadTemplate(): Observable<Blob> {
    return this.api.downloadBlob('/banks/template');
  }

  list(filters: BankFilter): Observable<{ data: BankMovement[]; pagination: { total: number; page: number; limit: number; pages: number } }> {
    return this.api.get('/banks/movements', filters as Record<string, unknown>);
  }

  updateStatus(id: string, status: BankStatus): Observable<{ _id: string; status: BankStatus; identificadoPor: IdentificadoPorEntry[] }> {
    return this.api.patch(`/banks/movements/${id}/status`, { status });
  }

  // vinculoRemovido (punto (b) de las mejoras a Netpay-matching-v2, 2026-09-30): campo
  // aditivo — distingue "se quitó un vínculo real" de "reintento sobre algo ya
  // desvinculado" (ver bank.service.js#updateErpIds). Opcional para no romper consumidores
  // existentes (netpay-reporte-panel) que no lo leen.
  removeErpId(id: string, erpId: string): Observable<{ _id: string; erpIds: string[]; erpLinks: ErpLink[]; historialVinculacion: HistorialVinculacionEntry[]; saldoErp: number | null; uuidXML: string | null; status: BankStatus; identificadoPor: IdentificadoPorEntry[]; vinculoRemovido?: boolean }> {
    return this.api.patch(`/banks/movements/${id}/erp-ids`, { action: 'remove', erpId });
  }

  setErpIds(id: string, erpLinks: ErpLink[]): Observable<{ _id: string; erpIds: string[]; erpLinks: ErpLink[]; historialVinculacion: HistorialVinculacionEntry[]; saldoErp: number | null; uuidXML: string | null; status: BankStatus; identificadoPor: IdentificadoPorEntry[] }> {
    return this.api.put(`/banks/movements/${id}/erp-ids`, { erpLinks });
  }

  // Alta quirúrgica de UNA sola CxC (pedido explícito del usuario, 2026-12-22: "vincular/
  // desvincular desde Conciliación Manual", modal simplificado propio -- NO reusa
  // erp-modal.component.ts). A propósito NO usa setErpIds: ese PUT reemplaza erpLinks
  // completo confiando en el arreglo entero que manda el cliente -- seguro en erp-modal
  // (tiene el BankMovement completo en memoria), inseguro desde la vista de Conciliación
  // Manual (solo tiene la proyección trimmed de MovimientoConCxcs, sin saldoActual/total/
  // etc. de las CxC ya vinculadas). `erpCxc` es el mismo shape que ya devuelve
  // resolverCuentaPorSerieFolio — el backend arma el link nuevo con esos campos y hace
  // push() sin tocar ni un byte de los erpLinks que ya existían.
  vincularCxcPorSerieFolio(id: string, erpCxc: {
    erpId: string; serie: string | null; folioExterno: string | null; folioFiscal: string | null;
    total: number | null; saldoActual: number | null; tipoPago: string | null; origen: string | null;
  }): Observable<{ _id: string; erpIds: string[]; erpLinks: ErpLink[]; historialVinculacion: HistorialVinculacionEntry[]; saldoErp: number | null; uuidXML: string | null; status: BankStatus; identificadoPor: IdentificadoPorEntry[] }> {
    return this.api.post(`/banks/movements/${id}/erp-ids/vincular`, { erpCxc });
  }

  // arquitectura-erp-modal-fichas-efectivo (2026-12-17): candidatas VIGENTES (reportes-por-
  // facturar, feature de Daniel) para vincular desde erp-modal — mismo permiso banks:erp:read
  // que listErpCuentas. rfc sale de EntidadActivaService (BankMovement no tiene rfc propio).
  // Simplificación explícita del usuario (2026-12-17, tras probar el buscador): "no nos
  // compliquemos para buscar las fichas... no dependamos de filtrar Sucursal, Folio y año" —
  // el frontend ya NO manda esos filtros (el backend los sigue aceptando como opcionales,
  // por si algo más los reusa a futuro).
  buscarFichasEfectivoCandidatas(params: { rfc: string; limite?: number }): Observable<FichaEfectivoCandidata[]> {
    const query: Record<string, unknown> = { rfc: params.rfc };
    if (params.limite != null) query['limite'] = params.limite;
    return this.api.get('/erp/fichas-efectivo-candidatas', query);
  }

  // Mismo patrón "replace" que setErpIds — el snapshot (folio/sucursal/importe) lo resuelve
  // SIEMPRE el backend contra FichaEfectivo, nunca se manda desde acá.
  setFichaEfectivoIds(id: string, fichaEfectivoIds: string[]): Observable<{
    _id: string; fichaEfectivoIds: string[]; fichaEfectivoLinks: FichaEfectivoLink[];
    historialVinculacion: HistorialVinculacionEntry[]; saldoErp: number | null;
    uuidXML: string | null; status: BankStatus; identificadoPor: IdentificadoPorEntry[];
    fichaEfectivoEstado: FichaEfectivoEstado | null;
  }> {
    return this.api.put(`/banks/movements/${id}/ficha-efectivo-ids`, { fichaEfectivoIds });
  }

  removeFichaEfectivoId(id: string, fichaEfectivoId: string): Observable<{
    _id: string; fichaEfectivoIds: string[]; fichaEfectivoLinks: FichaEfectivoLink[];
    historialVinculacion: HistorialVinculacionEntry[]; saldoErp: number | null;
    uuidXML: string | null; status: BankStatus; identificadoPor: IdentificadoPorEntry[]; vinculoRemovido?: boolean;
    fichaEfectivoEstado: FichaEfectivoEstado | null;
  }> {
    return this.api.patch(`/banks/movements/${id}/ficha-efectivo-ids`, { action: 'remove', fichaEfectivoId });
  }

  getBankConfig(banco: string): Observable<BankConfig> {
    return this.api.get(`/banks/config/${banco}`);
  }

  saveBankConfig(banco: string, data: Partial<Pick<BankConfig, 'cuentaContable' | 'numeroCuenta'>>): Observable<BankConfig> {
    return this.api.patch(`/banks/config/${banco}`, data);
  }

  setSaldoInicial(banco: string, monto: number): Observable<{ banco: string; saldoInicial: number; saldoInicialFechaCorte: string }> {
    return this.api.post(`/banks/config/${banco}/saldo-inicial`, { monto });
  }

  listCategories(banco?: string): Observable<(string | null)[]> {
    return this.api.get('/banks/categories', banco ? { banco } : {});
  }

  listIdentificadores(banco?: string): Observable<BankIdentificador[]> {
    return this.api.get('/banks/identificadores', banco ? { banco } : {});
  }

  getFormasPago(): Observable<ErpFormaPago[]> {
    return this.http.get<ErpFormaPago[]>(`${this.api.base}/erp/formas-pago`, { headers: this.koreHeaders() });
  }

  verificarSesionCaja(): Observable<SesionCajaResult> {
    return this.api.get<SesionCajaResult>('/erp/cobros/sesion-caja');
  }

  getCobroBancos(): Observable<CobroBanco[]> {
    return this.http.get<CobroBanco[]>(`${this.api.base}/erp/cobros/bancos`, { headers: this.koreHeaders() });
  }

  getCobroConceptos(): Observable<CobroConcepto[]> {
    return this.http.get<CobroConcepto[]>(`${this.api.base}/erp/cobros/conceptos`, { headers: this.koreHeaders() });
  }

  aplicarCobroOperacion(sesionId: string, payload: AplicarCobroPayload): Observable<AplicarCobroResult> {
    return this.http.post<AplicarCobroResult>(
      `${this.api.base}/erp/cobros/operacion/${sesionId}`,
      payload,
      { headers: this.koreHeaders() },
    );
  }

  aplicarCobroOperacionMultiple(sesionId: string, payload: AplicarCobroPayloadMulti): Observable<AplicarCobroResult> {
    return this.http.post<AplicarCobroResult>(
      `${this.api.base}/erp/cobros/operacion-multiple/${sesionId}`,
      payload,
      { headers: this.koreHeaders() },
    );
  }

  getSaldosAFavor(personaId: string, tipo: 'saldo_favor' | 'compensacion' | 'anticipo'): Observable<ErpSaldoFavor[]> {
    return this.http.get<ErpSaldoFavor[]>(
      `${this.api.base}/erp/cobros/saldos-favor/${encodeURIComponent(personaId)}`,
      { headers: this.koreHeaders(), params: { tipo } },
    );
  }

  buscarSaldosPorFolio(serie: string, folio: string, esAnticipo: boolean): Observable<ErpSaldoFavor[]> {
    return this.http.get<ErpSaldoFavor[]>(
      `${this.api.base}/erp/cobros/saldos-favor/buscar`,
      { headers: this.koreHeaders(), params: { serie, folio, esAnticipo: String(esAnticipo) } },
    );
  }

  getCuentasPPD(ids: string[]): Observable<KoreCuentaPPD[]> {
    return this.http.get<KoreCuentaPPD[]>(
      `${this.api.base}/erp/cobros/cuentas`,
      { headers: this.koreHeaders(), params: { ids: ids.join(',') } },
    );
  }

  listRules(banco: string): Observable<BankRule[]> {
    return this.api.get('/banks/rules', { banco });
  }

  createRule(banco: string, data: Omit<BankRule, '_id' | 'banco' | 'createdAt'>): Observable<BankRule> {
    return this.api.post('/banks/rules', { banco, ...data });
  }

  updateRule(id: string, data: Omit<BankRule, '_id' | 'banco' | 'createdAt'>): Observable<BankRule & { movSincronizados?: number }> {
    return this.api.put(`/banks/rules/${id}`, data);
  }

  deleteRule(id: string): Observable<{ deleted: boolean; movRevertidos?: number }> {
    return this.api.delete(`/banks/rules/${id}`);
  }

  reorderRules(ids: string[]): Observable<{ ok: boolean }> {
    return this.api.put('/banks/rules/reorder', { ids: ids.map(Number) });
  }

  applyRules(banco: string, soloSinCategoria = false): Observable<{ actualizados: number; sinCambio: number }> {
    return this.api.post('/banks/rules/apply', { banco, soloSinCategoria });
  }

  matchAutorizaciones(file: File): Observable<{
    total: number; matcheados: number; identificados: number;
    yaIdentificados: number; sinMatch: number;
    noMatcheados:   { autorizacion: string; importe: number; banco: string | null }[];
    matcheadosList: { autorizacion: string; importe: number | null; banco: string | null; estado: string }[];
  }> {
    return this.api.uploadFiles('/banks/autorizaciones/match', [file], 'excelFile');
  }

  // Catálogo de códigos de cliente (Clientes-ids.xlsx del ERP) — importación periódica
  // acumulativa, mismo patrón que matchAutorizaciones. Ver clientes-codigo.service.js.
  importarClientesCodigo(file: File): Observable<{ importados: number; creados: number; actualizados: number }> {
    return this.api.uploadFiles('/banks/clientes-codigo/importar', [file], 'excelFile');
  }

  // Indicador de Cortes "depósitos identificados por número de cliente" — Excel con los
  // matches encontrados contra el catálogo ya importado, clasificados por confianza.
  descargarReporteClientesCodigo(fechaInicio?: string, fechaFin?: string, banco?: string): Observable<Blob> {
    const params: Record<string, unknown> = {};
    if (fechaInicio) params['fechaInicio'] = fechaInicio;
    if (fechaFin) params['fechaFin'] = fechaFin;
    if (banco) params['banco'] = banco;
    return this.api.downloadBlob('/banks/clientes-codigo/reporte-matches', params);
  }

  uploadRefacturacionesCyc(file: File): Observable<RefacturacionesCycResult> {
    return this.api.uploadFiles<RefacturacionesCycResult>(
      '/erp/refacturaciones-cyc/upload', [file], 'excelFile',
    );
  }

  uploadMostradorCyc(file: File): Observable<MostradorCycResult> {
    return this.api.uploadFiles<MostradorCycResult>(
      '/erp/mostrador-cyc/upload', [file], 'excelFile',
    );
  }

  exportMostradorCyc(resultado: MostradorCycResult): Observable<Blob> {
    return this.api.downloadBlobPost('/erp/mostrador-cyc/export', resultado);
  }

  uploadPagosCyc(file: File): Observable<PagosCycResult> {
    return this.api.uploadFiles<PagosCycResult>(
      '/erp/pagos-cyc/upload', [file], 'excelFile',
    );
  }

  exportPagosCyc(resultado: PagosCycResult): Observable<Blob> {
    return this.api.downloadBlobPost('/erp/pagos-cyc/export', resultado);
  }

  uploadFormasPagoCxc(file: File): Observable<FormasPagoCxcResult> {
    return this.api.uploadFiles<FormasPagoCxcResult>(
      '/erp/formas-pago-cxc/upload', [file], 'excelFile',
    );
  }

  exportFormasPagoCxc(resultado: FormasPagoCxcResult): Observable<Blob> {
    return this.api.downloadBlobPost('/erp/formas-pago-cxc/export', resultado);
  }

  listErpCuentas(
    fechaDesde: string,
    fechaHasta: string,
    soloXPendientes = true,
    page = 1,
    serieExterna = '',
    folioExterno = '',
    nombrePersona = '',
    soloAnticipos = false,
  ): Observable<{ data: ErpCxC[]; pagination: { page: number; totalPaginas: number; total: number } }> {
    const params: Record<string, unknown> = { fechaDesde, fechaHasta, page };
    if (soloXPendientes)       params['estadoCobro']    = 'pendiente';
    if (serieExterna.trim())   params['serieExterna']   = serieExterna.trim();
    if (folioExterno.trim())   params['folioExterno']   = folioExterno.trim();
    if (nombrePersona.trim())  params['nombrePersona']  = nombrePersona.trim();
    if (soloAnticipos)         params['origen']         = 'anticipo';
    return this.api.get('/erp/cuentas-pendientes', params);
  }

  // Resuelve UNA CxC puntual contra Kore por serie+folio exactos — segunda parte del
  // buscador de CFDI del modal ERP (2026-08-07): el CFDI trae el total de la factura,
  // nunca el saldo pendiente en vivo, así que antes de "vincular" hay que traer el dato
  // fresco de Kore (mismo criterio que refrescarErpLink, sin necesitar un erpId ya
  // vinculado). 404 si Kore no la tiene disponible (ya cobrada por completo, etc.).
  resolverCuentaPorSerieFolio(serie: string, folio: string): Observable<ErpCxC> {
    return this.api.get<ErpCxC>('/erp/cuenta-por-serie-folio', { serie, folio });
  }

  // conciliacion-manual-cxc-tags-identidad (PR4): preview de solo lectura consultado
  // mientras el modal "Vincular CxC" está abierto (ver erp-modal.component.ts) — reconsulta
  // Kore en vivo para UNA CxC puntual (serie+folioExterno) contra UN movimiento bancario
  // (movementId) y devuelve el desglose de abonos + la sugerencia por tag de identidad +
  // la selección ya guardada de una vinculación previa (reopen). Mismo permiso de lectura
  // que listErpCuentas (banks:erp:read) — nunca escribe nada, ver erp.routes.js#/cxc-abonos.
  previewCxcAbonos(serie: string, folioExterno: string, movementId: string): Observable<ErpCxcAbonoPreview> {
    return this.api.get<ErpCxcAbonoPreview>('/erp/cxc-abonos', { serie, folioExterno, movementId });
  }

  // Transferencias entre cajas (Fase D) — bandeja de pendientes (con candidatos ya
  // calculados en vivo), y confirmar un match elegido por el usuario.
  getTransferenciasCajaBandeja(): Observable<CajaTransferenciaBandeja> {
    return this.api.get<CajaTransferenciaBandeja>('/erp/transferencias-cajas/bandeja');
  }

  // `movimientos` viene con el BankMovement COMPLETO (setErpIds() devuelve el
  // documento actualizado tal cual, no un shape reducido) — permite abrir el
  // erp-modal existente directo con esta respuesta, sin otro fetch.
  confirmarTransferenciaCajaMatch(
    transferenciaId: string, movementIds: string[],
  ): Observable<{ transferencia: CajaTransferencia; movimientos: BankMovement[] }> {
    return this.api.post(`/erp/transferencias-cajas/${transferenciaId}/confirmar`, { movementIds });
  }

  // Descarte MANUAL (pedido explícito del usuario 2026-09-10) de una transferencia
  // 'pendiente' sin candidatos, cuando el contador sabe que ya fue identificada por otra
  // vía — NUNCA vincula nada contra Kore/CxC (a diferencia de confirmarTransferenciaCajaMatch).
  descartarTransferenciaCajaManual(
    transferenciaId: string,
  ): Observable<{ transferencia: CajaTransferencia }> {
    return this.api.post(`/erp/transferencias-cajas/${transferenciaId}/descartar-manual`, {});
  }

  // Sincronización manual (banks:admin) — fechaDesde/fechaHasta elegidas a mano, sin
  // esperar al cron diario. Mismo criterio de rango que el resto de Kore: fechaDesde a las
  // 00:00:00Z, fechaHasta a las 23:59:59Z del día elegido.
  sincronizarTransferenciasCajaManual(
    fechaDesde: string, fechaHasta: string,
  ): Observable<{ sincronizadas: number; descartadas: number }> {
    return this.api.post('/erp/transferencias-cajas/sincronizar-manual', {
      fechaDesde: `${fechaDesde}T00:00:00Z`,
      fechaHasta: `${fechaHasta}T23:59:59Z`,
    });
  }

  // Fichas de efectivo ↔ Depósito en efectivo (2026-12-17): reemplaza "Transferencias
  // entre cajas" como fuente del panel — matchea contra los bancos de cada Ficha de
  // efectivo GUARDADA en vez de contra transferencias internas de Kore. El GET de la
  // bandeja ya sincroniza solo (sin latencia de red externa, todo Mongo local), no hace
  // falta pedir un rango de fechas como con Kore.
  getFichasEfectivoTransferenciasBandeja(): Observable<FichaEfectivoTransferenciaBandeja> {
    return this.api.get<FichaEfectivoTransferenciaBandeja>('/erp/fichas-efectivo-transferencias/bandeja');
  }

  // AJUSTE 2026-12-17 (pedido explícito del usuario, caso real: una ficha depositada en 2
  // exhibiciones porque no entraba en una sola boleta) — acepta 1 a MAX_COMBINACION
  // movementIds (ver ficha-efectivo-transferencia-match.service.js), ya no 1 solo.
  confirmarFichaEfectivoTransferenciaMatch(
    matchId: string, movementIds: string[],
  ): Observable<{ movimientos: BankMovement[] }> {
    return this.api.post(`/erp/fichas-efectivo-transferencias/${matchId}/confirmar`, { movementIds });
  }

  descartarFichaEfectivoTransferenciaManual(matchId: string): Observable<{ ok: boolean }> {
    return this.api.post(`/erp/fichas-efectivo-transferencias/${matchId}/descartar-manual`, {});
  }

  sincronizarFichasEfectivoTransferenciasManual(): Observable<{ nuevos: number }> {
    return this.api.post('/erp/fichas-efectivo-transferencias/sincronizar-manual', {});
  }

  // Netpay (Fase 1) — consulta en vivo, sin persistencia. responseCode/almacenes/
  // dateFrom/dateTo/terminalID/status son opcionales y manuales por ahora (el usuario
  // todavía está diseñando el resto del catálogo de filtros de Kore). dateFrom/dateTo
  // van PELADOS (YYYY-MM-DD, 2026-09-22) — netpay-transacciones.service.js (backend)
  // arma el instante UTC real de inicio/fin de día en hora MX; antes se armaba el ISO
  // completo acá mismo en UTC puro, perdiendo movimientos de las 6pm+ hora MX. terminalID
  // (2026-09-15) es el primer paso hacia el matching contra BankMovement — cada terminal
  // liquida a una cuenta bancaria propia. status (2026-09-21) filtra por el estatus de
  // Kore (completed/canceled/rejected), tal cual viene en NetpayTransaccion.status.
  consultarNetpayTransacciones(
    responseCode?: string, almacenes?: string, dateFrom?: string, dateTo?: string, terminalID?: string,
    status?: string,
  ): Observable<NetpayConsultaResultado> {
    const params: Record<string, unknown> = {};
    if (responseCode) params['responseCode'] = responseCode;
    if (almacenes)     params['almacenes']   = almacenes;
    if (dateFrom)      params['dateFrom']    = dateFrom;
    if (dateTo)        params['dateTo']      = dateTo;
    if (terminalID)    params['terminalID']  = terminalID;
    if (status)        params['status']      = status;
    return this.api.get<NetpayConsultaResultado>('/erp/netpay/transacciones', params);
  }

  // Bandeja de matching Netpay↔BBVA (netpay-matching-v2, design.md API table: "Modified:
  // reads persisted buckets only, no call to Kore") — ya NO recalcula en vivo contra Kore
  // en cada request: solo lista los buckets NetpayMatch YA evaluados por
  // evaluarNetpayBandeja(). estatus filtra por NetpayEstatusMatch (6 estados, ver chips del
  // template).
  obtenerNetpayBandeja(
    dateFrom?: string, dateTo?: string, terminalID?: string, estatus?: string,
  ): Observable<NetpayBandejaResultado> {
    const params: Record<string, unknown> = {};
    if (dateFrom)   params['dateFrom']   = dateFrom;
    if (dateTo)     params['dateTo']     = dateTo;
    if (terminalID) params['terminalID'] = terminalID;
    if (estatus)    params['estatus']    = estatus;
    return this.api.get<NetpayBandejaResultado>('/erp/netpay/bandeja', params);
  }

  // GET /netpay/bandeja/export (pedido explícito del usuario, 2026-09-30) — mismos filtros
  // que obtenerNetpayBandeja, pero descarga un Excel (2 hojas: buckets + folios enriquecidos
  // con Kore, ver netpay-match-export.service.js). Puede tardar — consulta Kore antes de
  // generar el archivo. Usa downloadBlobWithHeaders (no downloadBlob) para leer
  // X-Netpay-Export-Incompleto — folios que no se pudieron consultar (fallo real de Kore o
  // corte por presupuesto de tiempo, ver PRESUPUESTO_TIEMPO_MS) no rompen la descarga, pero
  // el componente necesita saber que quedaron pendientes para avisar sin bloquear.
  exportarNetpayBandeja(
    dateFrom?: string, dateTo?: string, terminalID?: string, estatus?: string,
  ): Observable<{ blob: Blob; incompletos: number }> {
    const params: Record<string, unknown> = {};
    if (dateFrom)   params['dateFrom']   = dateFrom;
    if (dateTo)     params['dateTo']     = dateTo;
    if (terminalID) params['terminalID'] = terminalID;
    if (estatus)    params['estatus']    = estatus;
    return this.api.downloadBlobWithHeaders('/erp/netpay/bandeja/export', params)
      .pipe(map(response => ({
        blob:        response.body as Blob,
        incompletos: Number(response.headers.get('X-Netpay-Export-Incompleto') ?? 0),
      })));
  }

  // POST /netpay/bandeja/evaluar (design.md API table: New) — dispara evaluarRango()
  // (netpay-evaluacion.service.js): persiste una decisión (incluida discrepancia) por cada
  // bucket (terminalID, dia, bucket) todavía reevaluable. Nunca side effects en el GET.
  evaluarNetpayBandeja(payload: NetpayEvaluarPayload): Observable<NetpayEvaluarResultado> {
    return this.api.post<NetpayEvaluarResultado>('/erp/netpay/bandeja/evaluar', payload);
  }

  // POST /netpay/bandeja/:id/resolver (design.md API table: New) — reemplaza el candidate
  // picker manual (confirmarNetpayMatch, eliminado): cierra un bucket 'discrepancia' con
  // justificación humana obligatoria, opcionalmente vinculando 0-2 BankMovement elegidos por
  // el usuario desde candidatosNetpayMatch() (preserva la capacidad de split manual de v1).
  resolverNetpayMatch(id: string, payload: NetpayResolverPayload): Observable<NetpayResolverResultado> {
    return this.api.post<NetpayResolverResultado>(`/erp/netpay/bandeja/${id}/resolver`, payload);
  }

  // POST /netpay/bandeja/:id/rechazar (design.md API table: "Replaces /bandeja/descartar")
  // — a diferencia del viejo /bandeja/descartar (terminalID+almacen+dia en el body), el
  // bucket se identifica por :id. NUNCA vincula nada contra Kore/CxC.
  rechazarNetpayMatch(id: string, payload: NetpayRechazarPayload): Observable<NetpayRechazarResultado> {
    return this.api.post<NetpayRechazarResultado>(`/erp/netpay/bandeja/${id}/rechazar`, payload);
  }

  // GET /netpay/bandeja/:id/candidatos (design.md API table: "New: all eligible movements in
  // the window, sorted by |diff| (resolve dialog only)") — exclusivo del diálogo de
  // Resolver manual de un bucket 'discrepancia'.
  candidatosNetpayMatch(id: string): Observable<NetpayCandidatosResultado> {
    return this.api.get<NetpayCandidatosResultado>(`/erp/netpay/bandeja/${id}/candidatos`);
  }

  // ── Netpay: carga manual del reporte como fuente de verdad (Implementación 1) ──────────
  // Coexiste con el matching automático de arriba (obtenerNetpayBandeja/evaluarNetpayBandeja)
  // — NO lo reemplaza. Ver netpay-reporte.service.js (backend) para el porqué: el endpoint
  // de Kore reporta una comisión con tasa fija por tipo de tarjeta en vez de la tasa real
  // negociada por almacén, así que el matching automático falla sistemáticamente para esos
  // almacenes — acá se carga el Excel real de Netpay para conciliar manualmente.
  // netpay-reporte-global: mismo endpoint, el backend puede procesar N depósitos por archivo
  // (reportes[]/resumen) — `reporte`/`candidatos` a nivel raíz solo viajan cuando el archivo
  // trae exactamente 1 depósito y se creó (ver NetpayReporteUploadResultado).
  // EN BACKGROUND (pedido explícito del usuario, 2026-10-08): ya no espera a que termine de
  // procesar — devuelve {jobId,total} de inmediato, el resultado llega por socket (ver
  // netpayUploadDone$/Progress$/Error$ en socket.service.ts).
  // uploadFilesWithProgress (no uploadFiles) — pedido explícito del usuario, mismo día: la
  // SUBIDA del archivo en sí (transferencia de bytes, antes de que el servidor responda con
  // el jobId) puede tardar lo suyo con un Excel grande y se queda sin ningún feedback visual
  // si no se expone el progreso de HttpClient.
  uploadNetpayReporte(file: File): Observable<HttpEvent<NetpayUploadJobIniciado>> {
    return this.api.uploadFilesWithProgress<NetpayUploadJobIniciado>('/erp/netpay/reporte/upload', [file], 'excelFile');
  }

  // GET /netpay/reporte/upload-job/:jobId — fallback de recuperación tras un reload de
  // página a mitad de una carga (el socket es la vía normal).
  obtenerEstadoJobCargaNetpay(jobId: string): Observable<NetpayUploadJobEstado> {
    return this.api.get<NetpayUploadJobEstado>(`/erp/netpay/reporte/upload-job/${jobId}`);
  }

  // netpay-matching-v2 (design.md API table: "GET /netpay/reporte?estatus&incluirEliminados |
  // Hides eliminado by default") — incluirEliminados viaja como string en query.
  // dateFrom/dateTo (pedido explícito del usuario, 2026-10-07): filtro de rango sobre
  // fechaMovimiento, para no tener que scrollear toda la lista buscando un depósito de una
  // fecha puntual.
  listarNetpayReportes(
    estatus?: NetpayReporteEstatus | '', incluirEliminados?: boolean,
    dateFrom?: string, dateTo?: string, search?: string,
  ): Observable<NetpayReporteListaResultado> {
    const params: Record<string, unknown> = {};
    if (estatus)           params['estatus']           = estatus;
    if (incluirEliminados) params['incluirEliminados'] = 'true';
    if (dateFrom)           params['dateFrom']          = dateFrom;
    if (dateTo)             params['dateTo']            = dateTo;
    if (search)             params['search']            = search;
    return this.api.get<NetpayReporteListaResultado>('/erp/netpay/reporte', params);
  }

  obtenerNetpayReporteDetalle(id: string): Observable<NetpayReporteDetalleResultado> {
    return this.api.get<NetpayReporteDetalleResultado>(`/erp/netpay/reporte/${id}`);
  }

  // GET /netpay/reporte/ultima-carga (pedido explícito del usuario, 2026-10-08) — fecha y
  // persona de la última vez que se subió un reporte, para el mensaje sobre el dropzone.
  obtenerUltimaCargaNetpay(): Observable<NetpayUltimaCargaResultado> {
    return this.api.get<NetpayUltimaCargaResultado>('/erp/netpay/reporte/ultima-carga');
  }

  // Recalcula EN VIVO los mismos candidatos que ya devolvió uploadNetpayReporte al momento
  // de la carga — para un reporte reabierto en una sesión posterior (sin esos candidatos ya
  // en memoria). modo='ventana' (design.md API table: "Adds the window mode") devuelve
  // TODOS los elegibles de la ventana sin filtrar por monto, ordenados por |diferencia| —
  // exclusivo del diálogo de Resolver manual de un reporte en 'discrepancia'; sin modo,
  // conserva el comportamiento default (solo montos exactos).
  buscarCandidatosNetpayReporte(id: string, modo?: 'ventana'): Observable<{ candidatos: NetpayCandidatoMovimiento[] }> {
    const params: Record<string, unknown> = {};
    if (modo) params['modo'] = modo;
    return this.api.get<{ candidatos: NetpayCandidatoMovimiento[] }>(`/erp/netpay/reporte/${id}/candidatos`, params);
  }

  // POST /netpay/reporte/:id/reevaluar (design.md API table: New) — re-dispara
  // evaluarReporte() para un reporte ya persistido (botón "Reevaluar" del detalle).
  reevaluarNetpayReporte(id: string): Observable<NetpayReporteReevaluarResultado> {
    return this.api.post<NetpayReporteReevaluarResultado>(`/erp/netpay/reporte/${id}/reevaluar`, {});
  }

  // POST /netpay/reporte/:id/resolver (design.md API table: New) — mismas reglas que el
  // resolver a nivel bucket, salvo cardinalidad: NetpayReporte solo tiene UN
  // movementIdConfirmado, así que acá se acepta como mucho 1 movementId (no 1-2).
  resolverNetpayReporte(id: string, payload: NetpayReporteResolverPayload): Observable<NetpayReporteResolverResultado> {
    return this.api.post<NetpayReporteResolverResultado>(`/erp/netpay/reporte/${id}/resolver`, payload);
  }

  // POST /netpay/reporte/:id/descartar (design.md API table: "Maps to rechazado, also
  // allowed from discrepancia") — reemplaza descartarNetpayReporte (v1, la ruta sigue viva
  // pero ahora delega en rechazarReporte). NUNCA vincula nada contra BankMovement.
  rechazarNetpayReporte(id: string, motivo?: string): Observable<NetpayReporteRechazarResultado> {
    return this.api.post<NetpayReporteRechazarResultado>(`/erp/netpay/reporte/${id}/descartar`, { motivo });
  }

  // POST /netpay/reporte/:id/eliminar (design.md API table: New; "Report Soft-Delete") —
  // "Ocultar" en el frontend. NUNCA cambia estatus/links.
  eliminarNetpayReporte(id: string, motivo?: string): Observable<NetpayReporteEliminarResultado> {
    return this.api.post<NetpayReporteEliminarResultado>(`/erp/netpay/reporte/${id}/eliminar`, { motivo });
  }

  // POST /netpay/reporte/:id/restaurar (design.md API table: New) — "Restaurar" en el
  // frontend, limpia solo eliminado/su auditoría, nunca toca estatus ni links.
  restaurarNetpayReporte(id: string): Observable<NetpayReporteRestaurarResultado> {
    return this.api.post<NetpayReporteRestaurarResultado>(`/erp/netpay/reporte/${id}/restaurar`, {});
  }

  // Consulta puntual e informativa (withAccountInfo=true) de la CxC asociada a un folio —
  // NUNCA aplica cobro. referencia puede traer guiones (ej. 'F20260924-00311'), viaja tal
  // cual en el path (mismo criterio que la ruta backend).
  consultarFolioNetpayKore(id: string, referencia: string): Observable<NetpayReporteFolioKoreResultado> {
    return this.api.get<NetpayReporteFolioKoreResultado>(`/erp/netpay/reporte/${id}/folio/${encodeURIComponent(referencia)}/kore`);
  }

  exportarNetpayReporte(id: string): Observable<Blob> {
    return this.api.downloadBlob(`/erp/netpay/reporte/${id}/export`);
  }

  // GET /netpay/reporte/export-lote (pedido explícito del usuario, 2026-10-07) — Excel con
  // TODOS los depósitos de UN MISMO archivo recién cargado (vista "resultados" de
  // netpay-reporte-panel), enriquecido con Kore igual que exportarNetpayReporte. `ids` viaja
  // como query param separado por comas.
  exportarNetpayReportesLote(ids: string[]): Observable<Blob> {
    return this.api.downloadBlob('/erp/netpay/reporte/export-lote', { ids: ids.join(',') });
  }

  // GET /netpay/comisiones (pedido explícito del usuario, 2026-10-07) — detecta variación/
  // comisiones nuevas aplicadas por Netpay, agrupado por storeId+sucursal (ver
  // netpay-comision.service.js para el porqué de ese agrupamiento).
  obtenerVariacionComisionesNetpay(): Observable<NetpayComisionResultado> {
    return this.api.get<NetpayComisionResultado>('/erp/netpay/comisiones');
  }

  // Fix 3 (2026-09-25): ver folios relacionados desde el modal ERP de Bancos
  // (erp-modal.component.ts#esErpIdNetpayReporte), sin depender de abrir el panel de Netpay
  // ni de exportar el Excel. 404 cuando no hay ningún reporte confirmado contra ese
  // movimiento — el caller lo maneja en silencio (ver erp-modal.component.ts).
  obtenerNetpayReportePorMovimiento(movementId: string): Observable<NetpayReporteDetalleResultado> {
    return this.api.get<NetpayReporteDetalleResultado>(`/erp/netpay/reporte/by-movement/${movementId}`);
  }

  // ── Shopify: conciliación de payouts (PR3, design.md "Shopify Payments payout
  // reconciliation") — a diferencia de Netpay, el matching es SIEMPRE 1:1 (sin folios,
  // buckets ni jobs en background): el upload es SÍNCRONO, responde 200 directo con el
  // resultado completo de cargarReporte() (ver erp.routes.js, nunca 202+jobId). Campo
  // 'csvFile' (distinto de 'excelFile' de uploadNetpayReporte).
  uploadShopifyReporte(file: File): Observable<ShopifyReporteUploadResultado> {
    return this.api.uploadFiles<ShopifyReporteUploadResultado>('/erp/shopify/reporte/upload', [file], 'csvFile');
  }

  // GET /shopify/reporte?estatus&incluirEliminados&dateFrom&dateTo&search — mismo shape de
  // filtros que listarNetpayReportes (shopify-reporte.service.js#listar).
  listarShopifyReportes(
    estatus?: ShopifyReporteEstatus | '', incluirEliminados?: boolean,
    dateFrom?: string, dateTo?: string, search?: string,
  ): Observable<ShopifyReporteListaResultado> {
    const params: Record<string, unknown> = {};
    if (estatus) params['estatus'] = estatus;
    if (incluirEliminados) params['incluirEliminados'] = 'true';
    if (dateFrom) params['dateFrom'] = dateFrom;
    if (dateTo) params['dateTo'] = dateTo;
    if (search) params['search'] = search;
    return this.api.get<ShopifyReporteListaResultado>('/erp/shopify/reporte', params);
  }

  obtenerShopifyReporteDetalle(id: string): Observable<ShopifyReporteDetalleResultado> {
    return this.api.get<ShopifyReporteDetalleResultado>(`/erp/shopify/reporte/${id}`);
  }

  // design.md "modo=ventana": sin filtro de monto/concepto, ordenado por |diferencia| — para
  // el diálogo de resolver manual de un payout en discrepancia.
  buscarCandidatosShopifyReporte(id: string, modo?: 'ventana'): Observable<ShopifyReporteCandidatosResultado> {
    const params = modo ? { modo } : undefined;
    return this.api.get<ShopifyReporteCandidatosResultado>(`/erp/shopify/reporte/${id}/candidatos`, params);
  }

  reevaluarShopifyReporte(id: string): Observable<ShopifyReporteEvaluarResultado> {
    return this.api.post<ShopifyReporteEvaluarResultado>(`/erp/shopify/reporte/${id}/reevaluar`, {});
  }

  resolverShopifyReporte(id: string, payload: ShopifyReporteResolverPayload): Observable<ShopifyReporteResolverResultado> {
    return this.api.post<ShopifyReporteResolverResultado>(`/erp/shopify/reporte/${id}/resolver`, payload);
  }

  // POST /shopify/reporte/:id/descartar — `motivo` es OBLIGATORIO del lado del backend
  // (shopify-reporte.service.js#rechazarReporte, deviation vs. Netpay donde es opcional).
  rechazarShopifyReporte(id: string, motivo: string): Observable<ShopifyReporteRechazarResultado> {
    return this.api.post<ShopifyReporteRechazarResultado>(`/erp/shopify/reporte/${id}/descartar`, { motivo });
  }

  eliminarShopifyReporte(id: string, motivo?: string): Observable<ShopifyReporteEliminarResultado> {
    return this.api.post<ShopifyReporteEliminarResultado>(`/erp/shopify/reporte/${id}/eliminar`, { motivo });
  }

  restaurarShopifyReporte(id: string): Observable<ShopifyReporteRestaurarResultado> {
    return this.api.post<ShopifyReporteRestaurarResultado>(`/erp/shopify/reporte/${id}/restaurar`, {});
  }

  // Movimientos identificados por transferencia entre cajas pero sin ficha de respaldo
  // todavía (match automático solo, sin el comprobante físico cargado) — alimenta el
  // badge global del header y la bandeja "ficha-pendiente-panel" (permiso banks:ficha).
  listarPendientesFicha(): Observable<{ total: number; movimientos: BankMovement[] }> {
    return this.api.get('/erp/transferencias-cajas/pendientes-ficha');
  }

  // Refresca UNA sola CxC contra Kore bajo demanda — fix 2026-07-28 (folio 036789):
  // erpLinks[].saldoActual quedaba congelado desde la vinculación y nunca se enteraba de
  // que Kore reabrió el saldo después, haciendo que "Aplicar cobro" excluyera la CxC por
  // completo (se veía en blanco). Se llama justo antes de abrir "Vincular CxC del
  // ERP"/"Aplicar cobro" para cada CxC ya vinculada, sin esperar al cron ni al botón masivo.
  refrescarErpLink(movementId: string, erpId: string): Observable<{ ok: boolean; erpId: string; link: ErpLink }> {
    return this.api.post(`/erp/erp-links/${erpId}/refrescar`, { movementId });
  }

  // ── Reversiones CxC (Kore) ────────────────────────────────────────────────
  // Bandeja de auditoría de reversiones que Kore aplicó vía webhook sobre CxC ya
  // vinculadas (ver erp-reversion.routes.js) — permiso propio banks:erp:reversiones
  // (2026-08-10), independiente de banks:erp:unlink.
  listarReversiones(
    page = 1,
    opts?: { estado?: string; q?: string },
  ): Observable<{ data: ErpReversion[]; pagination: { page: number; totalPaginas: number; total: number } }> {
    const params: Record<string, unknown> = { page };
    if (opts?.estado) params['estado'] = opts.estado;
    if (opts?.q)      params['q']      = opts.q;
    return this.api.get('/erp/cxc-reversiones', params);
  }

  exportMovements(filters: BankFilter): Observable<Blob> {
    return this.api.downloadBlob('/banks/movements/export', filters as Record<string, unknown>);
  }

  matchAutorizacionesErp(banco?: string): Observable<{ jobId: string }> {
    return this.api.post('/banks/autorizaciones/match-erp', banco ? { banco } : {});
  }

  // ── Sync ERP-Kore — job único de conciliación (reemplaza Sync Saldo ERP + Sync
  // Histórico Kore, fusionados el 2026-07-09). Sin rango de fechas por defecto: procesa
  // todo lo aún no finalizado; el admin puede escribir un rango para acotar una corrida.
  syncErpKore(fechaDesde?: string, fechaHasta?: string): Observable<{ jobId: string }> {
    const body: Record<string, string> = {};
    if (fechaDesde) body['fechaDesde'] = fechaDesde;
    if (fechaHasta) body['fechaHasta'] = fechaHasta;
    return this.api.post('/erp/sync-erp-kore', body);
  }

  // Backfill unificado (antes dos scripts CLI separados) — refresca movimientosKore y
  // recalcula saldoErpAportado con el criterio de "todas las formas de pago" en links ya
  // finalizados. Mismo guard/control que syncErpKore, mutuamente excluyentes.
  // dryRun: corre todo el cálculo y genera el reporte, pero no escribe nada en Mongo
  // (ni siquiera el checkpoint) — recomendado para la primera corrida en producción.
  recomputeSaldoErp(fechaDesde?: string, fechaHasta?: string, dryRun = false): Observable<{ jobId: string }> {
    const body: Record<string, string | boolean> = {};
    if (fechaDesde) body['fechaDesde'] = fechaDesde;
    if (fechaHasta) body['fechaHasta'] = fechaHasta;
    if (dryRun)     body['dryRun']     = true;
    return this.api.post('/erp/sync-erp-kore/recompute', body);
  }

  pauseSyncErpKore():  Observable<{ ok: boolean }> { return this.api.post('/erp/sync-erp-kore/pause',  {}); }
  resumeSyncErpKore(): Observable<{ ok: boolean }> { return this.api.post('/erp/sync-erp-kore/resume', {}); }
  stopSyncErpKore():   Observable<{ ok: boolean }> { return this.api.post('/erp/sync-erp-kore/stop',   {}); }

  downloadSyncErpKoreReport(jobId: string): Observable<Blob> {
    return this.api.downloadBlob(`/erp/sync-erp-kore/${jobId}/report`);
  }

  getSyncErpKoreJob(jobId: string): Observable<{
    status: 'running' | 'paused' | 'done' | 'stopped' | 'error';
    kind?: 'sync' | 'recompute';
    result?: ErpSyncJobResult;
    error?: string;
  }> {
    return this.api.get(`/erp/sync-erp-kore/${jobId}/status`);
  }

  getSyncErpKoreJobs(): Observable<ErpSyncJobSummary[]> {
    return this.api.get('/erp/sync-erp-kore/jobs');
  }

  // Resumen de la ÚLTIMA corrida de "Recuperar folio fiscal" — documento único persistido
  // (ErpFolioFiscalUltimaCorrida), no un job vivo en SYNC_JOBS. Ver bank.model.ts.
  getUltimaCorridaFolioFiscal(): Observable<ErpFolioFiscalUltimaCorridaResumen> {
    return this.api.get('/erp/sync-erp-kore/folio-fiscal/ultima-corrida');
  }

  downloadUltimaCorridaFolioFiscalReport(): Observable<Blob> {
    return this.api.downloadBlob('/erp/sync-erp-kore/folio-fiscal/ultima-corrida/report');
  }

  revertSyncErpKore(jobId: string): Observable<{
    ok: boolean; matched: number; revertidos: number; omitidosPorCorridaMasReciente: number;
  }> {
    return this.api.post(`/erp/sync-erp-kore/${jobId}/revert`, {});
  }

  // Rescate manual (modo masivo) de folioFiscal atrapado por retención — ver
  // _FILTRO_LINK_ATRAPADO en erp.routes.js. Acción síncrona puntual (no es un job en
  // background): responde de inmediato con el conteo de movimientos afectados/modificados.
  resetRecomputeErpKore(fechaDesde?: string, fechaHasta?: string): Observable<{
    ok: boolean; modo: string; movimientosAfectados: number; movimientosModificados: number;
    fechaDesde: string | null; fechaHasta: string | null;
  }> {
    const body: Record<string, string> = {};
    if (fechaDesde) body['fechaDesde'] = fechaDesde;
    if (fechaHasta) body['fechaHasta'] = fechaHasta;
    return this.api.post('/erp/sync-erp-kore/reset-recompute', body);
  }

  // Mismo endpoint que arriba, modo PUNTUAL (mismo body {folio, erpId?} que ya usa el
  // backend por API directa) — libera el checkpoint de UN solo movimiento ya diagnosticado
  // a mano (ej. atrapado con una versión vieja del matching, no necesariamente folioFiscal),
  // para que la siguiente corrida de "Recalcular saldo ERP" lo vuelva a evaluar con el
  // código actual. No llama a Kore.
  resetRecomputePuntual(folio: string, erpId?: string): Observable<{
    ok: boolean; modo: string; folio: string; reiniciados: number;
  }> {
    const body: Record<string, string> = { folio };
    if (erpId) body['erpId'] = erpId;
    return this.api.post('/erp/sync-erp-kore/reset-recompute', body);
  }

  // Backfill puntual de desglosePorFormaPago — ver /erp/backfill-desglose-por-folio en
  // erp.routes.js. Para links de selección manual (conciliacion-manual-cxc-tags-identidad)
  // creados ANTES del fix de 2026-12-01 que lo completa desde el frontend, quedaron con
  // abonosSeleccionadosKore guardado pero desglosePorFormaPago vacío (caso real folio
  // 062121). Reconsulta Kore y lo reconstruye sin desvincular/re-vincular nada; nunca pisa
  // un desglose ya existente.
  backfillDesglosePorFolio(folio: string, erpId?: string): Observable<{
    ok: boolean; folio: string; actualizados: number;
    detalle: { erpId: string; resultado: string; entradas?: number }[];
  }> {
    const body: Record<string, string> = { folio };
    if (erpId) body['erpId'] = erpId;
    return this.api.post('/erp/backfill-desglose-por-folio', body);
  }

  getMatchErpJob(jobId: string): Observable<{ status: string; result?: unknown; error?: string }> {
    return this.api.get(`/banks/autorizaciones/match-erp/job/${jobId}`);
  }

  // Barrido que desvincula CxC cerradas por Cancelación/Devolución (serieOrigen
  // CAC/DEV) con saldoErpAportado:0 — ver _esLinkPuroCancelacionODevolucion en
  // erp.routes.js. dryRun:true (default recomendado) solo devuelve el detalle
  // de lo que calificaría, sin modificar nada; dryRun:false ejecuta de verdad.
  desvincularCancelacionesErpKore(dryRun: boolean): Observable<{
    ok: boolean; dryRun: boolean; encontrados: number; desvinculados: number;
    detalle: {
      movimientoId: string; folio: string; banco: string;
      deposito: number | null; retiro: number | null;
      erpId: string; folioExterno: string | null; origenes: string[];
    }[];
  }> {
    return this.api.post('/erp/sync-erp-kore/desvincular-cancelaciones', { dryRun });
  }

  revertMatchErp(): Observable<{ reverted: number; message: string }> {
    return this.api.post('/erp/match/revert', {});
  }

  identificarAnterioresAMayo(): Observable<{ marcados: number; message: string }> {
    return this.api.post('/banks/admin/identificar-anteriores', {});
  }

  revertirAnterioresAMayo(): Observable<{ revertidos: number; message: string }> {
    return this.api.post('/banks/admin/revertir-anteriores', {});
  }

  importarConciliacion(file: File): Observable<{
    runId:           string;
    total:           number;
    identificados:   number;
    fallidos:        number;
    fallidosDetalle: { fecha: string; banco: string; monto: number }[];
  }> {
    return this.api.uploadFiles('/banks/admin/importar-conciliacion', [file], 'excelFile');
  }

  revertirConciliacion(runId: string): Observable<{ revertidos: number; message: string }> {
    return this.api.post('/banks/admin/revertir-conciliacion', { runId });
  }

  // ── Traspasos internos entre cuentas propias (BBVA) ──────────────────────────
  // Motor que encuentra pares "traspaso interno" entre cuentas propias del usuario: depósito
  // en BBVA con categoriaBbva ↔ retiro real en el banco contraparte (determinado por
  // movimiento, no fijo — ver traspasos-internos.service.js). dryRun:true (default
  // recomendado) solo clasifica, sin escribir en Mongo.
  matchTraspasosInternos(categoriaBbva: string, dryRun: boolean): Observable<ResultadoTraspasosInternos> {
    return this.api.post('/banks/admin/traspasos-internos', { categoriaBbva, dryRun });
  }

  revertirTraspasosInternos(runId: string): Observable<{ revertidos: number; message: string }> {
    return this.api.post('/banks/admin/traspasos-internos/revertir', { runId });
  }

  descargarReporteTraspasosInternos(categoriaBbva: string): Observable<Blob> {
    return this.api.downloadBlob('/banks/admin/traspasos-internos/reporte', { categoriaBbva });
  }

  // ZIP con una póliza en formato de importación CONTPAQ (filas P/M1) por cada día del
  // rango que tenga al menos un par relacionado — no crea nada en Postgres/Poliza, solo
  // el/los Excel(es) importable(s) (ver generarPolizasContpaqTraspasosPorRango en
  // traspasos-internos.service.js). Ya no recibe categoriaBbva — el backend siempre busca
  // sobre la categoría de traspaso entre cuentas propias.
  //
  // Efecto colateral, a propósito: el backend relaciona 1-1 (traspasoInterno + identificado)
  // cada par que entra en la póliza generada, con un runId nuevo devuelto en el header
  // X-Traspasos-Run-Id — se expone acá para que el componente pueda ofrecer "Revertir
  // relación" reusando revertirTraspasosInternos() de arriba, sin endpoint nuevo de revert.
  descargarPolizaContpaqTraspasos(fechaInicio: string, fechaFin: string): Observable<{ blob: Blob; runId: string | null }> {
    return this.api.downloadBlobWithHeaders('/banks/admin/traspasos-internos/poliza-contpaq', { fechaInicio, fechaFin })
      .pipe(map(response => ({
        blob:  response.body as Blob,
        runId: response.headers.get('X-Traspasos-Run-Id'),
      })));
  }

  deleteMovements(ids: string[]): Observable<{ deleted: number }> {
    return this.api.deleteWithBody<{ deleted: number }>('/banks/movements', { ids });
  }

  // omitidos: movimientos excluidos porque ya estaban 'identificado' (ficha o erpLinks que
  // cuadran) — el backend nunca pisa una identificación real (bug real corregido 2026-10-15).
  reclasifyMovements(ids: string[]): Observable<{ reclasified: number; omitidos: number }> {
    return this.api.patch<{ reclasified: number; omitidos: number }>('/banks/movements/reclasify', { ids });
  }

  bulkUpdateCategoria(ids: string[], categoria: string | null): Observable<{ actualizados: number }> {
    return this.api.patch<{ actualizados: number }>('/banks/movements/categoria/bulk', { ids, categoria });
  }

  updateMovement(id: string, data: UpdateMovementDto): Observable<UpdateMovementDto & { _id: string; banco: string }> {
    return this.api.patch(`/banks/movements/${id}`, data as Record<string, unknown>);
  }

  updateCategoria(id: string, categoria: string | null): Observable<{ _id: string; banco: string; categoria: string | null; status: BankStatus }> {
    return this.api.patch(`/banks/movements/${id}/categoria`, { categoria });
  }

  setFicha(id: string, ficha: string): Observable<{ _id: string; status: BankStatus; ficha: string; fichaBy: string | null; fichaNombre: string | null; fichaAt: string | null }> {
    return this.api.patch(`/banks/movements/${id}/ficha`, { ficha });
  }

  // Foto/PDF de respaldo del depósito — CORRECCIÓN 2026-09-04: independiente de la
  // ficha (folio físico), funciona exista o no una ficha registrada. El backend
  // nombra el archivo en Drive con el folio consecutivo de NUMO, no con `ficha`.
  adjuntarImagenFicha(id: string, imagen: File): Observable<{ _id: string; fichaDriveFileId: string; fichaDriveWebViewLink: string | null; fichaDriveMimeType: string | null }> {
    return this.api.uploadFiles(`/banks/movements/${id}/ficha/imagen`, [imagen], 'imagen');
  }

  // Binario de la imagen/PDF de respaldo de la ficha — mismo patrón que
  // collection-request.service.ts#getComprobanteBlob(), proxy autenticado (nunca se
  // expone el webViewLink de Drive directo).
  getFichaImagenBlob(id: string): Observable<Blob> {
    return this.api.downloadBlob(`/banks/movements/${id}/ficha/imagen`);
  }

  // Quita SOLO el documento de respaldo, sin tocar el folio — corregir un archivo
  // adjuntado por error no debería obligar a borrar y volver a registrar la ficha.
  quitarImagenFicha(id: string): Observable<{ _id: string; fichaDriveFileId: null; fichaDriveWebViewLink: null; fichaDriveMimeType: null }> {
    return this.api.delete(`/banks/movements/${id}/ficha/imagen`);
  }

  // Búsqueda de CFDIs (colección cfdis, solo source='ERP') por serie/folio — sección de
  // ficha del modal ERP, permiso banks:cfdi:read.
  buscarCfdis(serie: string, folio: string): Observable<CfdiBusquedaResult[]> {
    return this.api.get<CfdiBusquedaResult[]>('/banks/cfdis/buscar', { serie, folio });
  }

  // CORRECCIÓN 2026-09-04: ya no incluye campos fichaDrive* — el documento adjunto
  // es independiente de la ficha, borrarla no lo toca (ver quitarImagenFicha() para eso).
  deleteFicha(id: string): Observable<{ _id: string; status: BankStatus; ficha: null; fichaBy: null; fichaNombre: null; fichaAt: null }> {
    return this.api.delete(`/banks/movements/${id}/ficha`);
  }

  findDuplicates(): Observable<DuplicatesResult> {
    return this.api.get('/banks/duplicates');
  }

  // Justificación manual (pedido explícito del usuario, 2026-12-22): nota de auditoría para
  // un retiro ya 'conciliado' en Fase A sin ninguna CxC/ficha que lo respalde -- el backend
  // (bank.service.js#setJustificacionManual) rechaza si el movimiento no es un retiro o ya
  // tiene algún vínculo. Puramente informativa: no cambia status/resultado.
  setJustificacionManual(id: string, nota: string): Observable<{
    _id: string; justificacionManual: string; justificacionManualBy: string | null;
    justificacionManualNombre: string | null; justificacionManualAt: string | null;
  }> {
    return this.api.patch(`/banks/movements/${id}/justificacion-manual`, { nota });
  }

  deleteJustificacionManual(id: string): Observable<{
    _id: string; justificacionManual: null; justificacionManualBy: null;
    justificacionManualNombre: null; justificacionManualAt: null;
  }> {
    return this.api.delete(`/banks/movements/${id}/justificacion-manual`);
  }

}
