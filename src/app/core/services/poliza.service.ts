import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { ApiService } from './api.service';
import { environment } from '../../../environments/environment';

// ── Modelos ───────────────────────────────────────────────────────────────────

export type PolizaTipo   = 'A' | 'I' | 'E' | 'D' | 'N' | 'C' | 'P' | 'T' | 'B' | 'G';
export type PolizaEstado = 'borrador' | 'contabilizada' | 'cancelada';

export interface CfdiAlertInfo {
  satStatus?: string | null;
  erpStatus?: string | null;
  alerts: string[];
  // Solo presente cuando alerts incluye 'cancelado_sat' — ver findById en
  // poliza.repository.js. null = cancelado sin sustituto todavía.
  sustituto?: { uuid: string; serie: string | null; folio: string | null } | null;
}

export interface CfdiMetaInfo {
  metodoPago?: string | null;
  formaPago?:  string | null;
}

export interface PolizaMovimiento {
  id?:          number;
  orden?:       number;
  cuentaId:     number;
  concepto:     string;
  serie?:       string;
  ventaFecha?:  string;
  centroCosto?: string;
  debe:         number;
  haber:        number;
  cfdiUuid?:       string;
  rfcTercero?:     string;
  cuentaFaltante?: boolean;
  reglaNombre?:    string | null;
  reglaId?:        number | null;
  regla?: {
    id:              number;
    nombre:          string;
    prioridad:       number;
    tipoComprobante: string | null;
    metodoPago:      string | null;
    formaPago:       string | null;
    isActive:        boolean;
  } | null;
  cuenta?: {
    id:         number;
    codigo:     string;
    nombre:     string;
    tipo:       string;
    naturaleza: string;
  };
}

export interface FacturaRegenerada {
  uuid:       string;
  serieFolio: string | null;
  total:      number | null;
}

export interface RegenerarPolizaResult {
  polizaId:     number;
  numero:       number | null;
  totalCfdis:   number;
  sinRegla:     number;
  advertencias: string[];
  sucursal:     string;
  fechaInicio:  string;
  fechaFin:     string;
  anterior: { id: number; numero: number; contpaqFolioContado: number | null; contpaqFolioCredito: number | null };
  actualizadaPor: string | null;
  facturasAgregadas: FacturaRegenerada[];
  facturasQuitadas:  FacturaRegenerada[];
}

export interface FacturaTardia {
  uuid:       string;
  serieFolio: string;
  tipo:       string;   // I | E
  total:      number;
  llegoEn:    string;
}
export interface FacturaSinTimbrar {
  serieFolio:     string;
  dia:            string;   // YYYY-MM-DD
  diasSinTimbrar: number;
  tipo:           string;   // I | E
  metodoPago:     string | null;
  formaPago:      string | null;
  total:          number;
  subTotal:       number;
  cliente:        string | null;
  rfcCliente:     string | null;
  sucursal:       string | null;
  centroCostoId:  number | null;
  erpStatus:      string;
  polizaId:       number | null;
  polizaNumero:   number | null;
  polizaEstado:   string | null;
}
export interface SinTimbrarResult {
  desde: string;
  hasta: string;
  total: number;
  facturas: FacturaSinTimbrar[];
  resumen: { sucursal: string; cantidad: number; total: number; conPoliza: number }[];
}

export type SinTimbrarPorPolizaMap = Record<number, {
  total: number; desde: string; hasta: string; centroCostoId: number;
  facturas: {
    serieFolio: string; tipo: string; total: number; cliente: string | null;
    dia?: string; diasSinTimbrar?: number; metodoPago?: string | null; formaPago?: string | null;
    subTotal?: number; rfcCliente?: string | null; sucursal?: string | null;
  }[];
}>;
export interface FiltroSinTimbrar { desde: string; hasta: string; centroCostoId: number | null; n: number }

export type FacturasTardiasMap = Record<number, { total: number; facturas: FacturaTardia[] }>;

export interface Poliza {
  id?:           number;
  tipo:          PolizaTipo;
  numero?:       number;
  folio?:        string;
  fecha:         string;
  concepto:      string;
  ejercicio:     number;
  periodo:       number;
  centroCosto?:  string;
  rfc:           string;
  estado?:            PolizaEstado;
  creadoPor?:         string;
  createdAt?:         string;
  contabilizadoPor?:  string;
  contabilizadaAt?:   string;
  canceladoPor?:        string;
  canceladaAt?:         string;
  motivoCancelacion?:   string;
  revertidoPor?:        string;
  revertidaAt?:         string;
  motivoReversion?:     string;
  contpaqFolioContado?: number | null;
  actualizadaPor?: string | null;
  actualizadaAt?: string | null;
  actualizadaDe?: number | null;
  contpaqFolioCredito?: number | null;
  contpaqAsociadoPor?:  string | null;
  contpaqAsociadoEn?:   string | null;
  movimientos?:       PolizaMovimiento[];
  cfdiSummary?: {
    total:      number;
    vigentes:   number;
    cancelados: number;
    ambosLados: number;
    soloSat:    number;
  };
  cfdiAlertMap?: Record<string, CfdiAlertInfo>;
  cfdiMetaMap?:  Record<string, CfdiMetaInfo>;
}

export interface PolizaFilter {
  rfc?:       string;
  ejercicio?: number;
  periodo?:   number;
  tipo?:      string;
  estado?:    string;
  q?:         string;
  page?:      number;
  limit?:     number;
  // Vista "Pólizas de Cobranza": solo pólizas con movimientos de CFDI de Pago
  soloCobranza?: boolean;
}

export interface PolizaListResponse {
  total:    number;
  page:     number;
  limit:    number;
  pages:    number;
  polizas:  Poliza[];
}

export interface DescuadradoCfdi {
  polizaId:   number;
  tipo:       string;
  numero:     number;
  fecha:      string;
  estado:     string;
  cfdiUuid:   string;
  totalDebe:  number;
  totalHaber: number;
  diferencia: number;
  cfdi: {
    tipoDeComprobante:  string;
    serie?:             string;
    folio?:             string;
    fecha?:             string;
    moneda?:            string;
    lugarExpedicion?:   string;
    emisor?:            { rfc: string; nombre: string; regimenFiscal?: string };
    receptor?:          { rfc: string; nombre: string; usoCfdi?: string };
    metodoPago?:        string;
    formaPago?:         string;
    subTotal?:          number;
    total?:             number;
    impuestos?:         { totalImpuestosTrasladados?: number };
    satStatus?:         string;
    erpStatus?:         string;
    sources?:           string[];
  } | null;
}

export interface ReporteDescuadradasResponse {
  total: number;
  rows:  DescuadradoCfdi[];
}

export interface CuentaPuentePendiente {
  cuentaId:       number;
  codigo:         string;
  nombre:         string;
  cantidadLineas: number;
  monto:          number;
}

export interface CuentasBancoPendientesResponse {
  actualizados: number;
  pendientes:   CuentaPuentePendiente[];
}

// ── Servicio ──────────────────────────────────────────────────────────────────

@Injectable({ providedIn: 'root' })
export class PolizaService {
  constructor(private api: ApiService, private http: HttpClient) {}

  list(filters: PolizaFilter = {}): Observable<PolizaListResponse> {
    return this.api.get<PolizaListResponse>('/polizas', filters as Record<string, unknown>);
  }

  getById(id: number): Observable<Poliza> {
    return this.api.get<Poliza>(`/polizas/${id}`);
  }

  create(data: Poliza): Observable<Poliza> {
    return this.api.post<Poliza>('/polizas', data);
  }

  update(id: number, data: Partial<Poliza>): Observable<Poliza> {
    return this.api.patch<Poliza>(`/polizas/${id}`, data);
  }

  contabilizar(id: number): Observable<Poliza> {
    return this.api.post<Poliza>(`/polizas/${id}/contabilizar`, {});
  }

  resolverCuentasBanco(id: number): Observable<CuentasBancoPendientesResponse> {
    return this.api.post<CuentasBancoPendientesResponse>(`/polizas/${id}/resolver-cuentas-banco`, {});
  }

  reemplazarCuenta(id: number, cuentaPuenteId: number, cuentaDestinoId: number): Observable<{ afectados: number; poliza: Poliza }> {
    return this.api.post(`/polizas/${id}/reemplazar-cuenta`, { cuentaPuenteId, cuentaDestinoId });
  }

  // Resuelve el BankMovement de Mongo del que salió un cargo/abono de Traspasos,
  // para navegar desde "ver movimientos" hasta el registro real en Bancos.
  resolverBankMovimientoDeTraspaso(polizaId: number, movimientoId: number): Observable<{ bankMovementId: string; banco: string }> {
    return this.api.get<{ bankMovementId: string; banco: string }>(`/polizas/${polizaId}/traspasos-movimiento/${movimientoId}/banco`);
  }

  generarCierreIVA(params: { rfc: string; ejercicio: number; periodo: number }): Observable<{ poliza: Poliza; netIVA: number; totalDebe: number; totalHaber: number }> {
    let p = new HttpParams()
      .set('rfc', params.rfc)
      .set('ejercicio', String(params.ejercicio))
      .set('periodo', String(params.periodo));
    return this.api.post(`/polizas/cierre-iva?${p.toString()}`, {});
  }

  xmlSat(params: { rfc: string; ejercicio: number; periodo: number; tipoSolicitud?: string; numOrden?: string; numTramite?: string }): Observable<Blob> {
    let p = new HttpParams()
      .set('rfc', params.rfc)
      .set('ejercicio', String(params.ejercicio))
      .set('periodo', String(params.periodo));
    if (params.tipoSolicitud) p = p.set('tipoSolicitud', params.tipoSolicitud);
    if (params.numOrden)      p = p.set('numOrden', params.numOrden);
    if (params.numTramite)    p = p.set('numTramite', params.numTramite);
    return this.http.get(`${environment.apiUrl}/polizas/xml-sat`, { params: p, responseType: 'blob' });
  }

  // "↻ Actualizar" (solo Ingreso en borrador): cancela la póliza y la genera de
  // nuevo para la misma sucursal y día con las facturas que llegaron después.
  // Aviso "faltan CFDIs": por póliza de Ingreso, facturas/NC de su sucursal y
  // día que llegaron del SAT después de generarla y no están en ninguna póliza.
  // Pólizas › "Sin timbrar": facturas/NC activas en Kore sin timbrar todavía.
  sinTimbrar(p: { rfc: string; desde: string; hasta: string; centroCostoId?: number }): Observable<SinTimbrarResult> {
    const q = new URLSearchParams({ rfc: p.rfc, desde: p.desde, hasta: p.hasta });
    if (p.centroCostoId != null) q.set('centroCostoId', String(p.centroCostoId));
    return this.api.get<SinTimbrarResult>(`/polizas/sin-timbrar?${q.toString()}`);
  }

  // Aviso "⏳ N sin timbrar" por póliza de Ingreso (su sucursal y día).
  sinTimbrarPorPoliza(ids: number[]): Observable<SinTimbrarPorPolizaMap> {
    return this.api.get<SinTimbrarPorPolizaMap>(`/polizas/sin-timbrar-por-poliza?ids=${ids.join(',')}`);
  }

  facturasTardias(ids: number[]): Observable<FacturasTardiasMap> {
    return this.api.get<FacturasTardiasMap>(`/polizas/facturas-tardias?ids=${ids.join(',')}`);
  }

  regenerar(id: number): Observable<RegenerarPolizaResult> {
    return this.api.post<RegenerarPolizaResult>(`/polizas/${id}/regenerar`, {});
  }

  cancelar(id: number, motivo?: string): Observable<Poliza> {
    return this.api.post<Poliza>(`/polizas/${id}/cancelar`, { motivo: motivo || null });
  }

  // Cancela las pólizas en estado 'borrador' del rfc/ejercicio/periodo
  // indicado (las contabilizadas y ya canceladas quedan fuera). Si se manda
  // polizaIds, solo cancela esas — si no, cancela todas las de borrador.
  cancelarTodas(params: { rfc: string; ejercicio: number; periodo: number; motivo?: string; polizaIds?: number[] }): Observable<{ canceladas: number; total: number; errores: { polizaId: number; numero: number; tipo: string; error: string }[] }> {
    return this.api.post(`/polizas/cancelar-todas`, params);
  }

  // Lista TODAS las pólizas en borrador del periodo (sin el tope de 100 de la
  // lista paginada) — para el modal de selección de "Cancelar todas".
  listBorradorCandidatas(params: { rfc: string; ejercicio: number; periodo: number; soloCobranza?: boolean }): Observable<Poliza[]> {
    return this.api.get<Poliza[]>('/polizas/borrador-candidatas', params as Record<string, unknown>);
  }

  revertir(id: number, motivo?: string, revertirCuentas = true): Observable<Poliza> {
    return this.api.post<Poliza>(`/polizas/${id}/revertir`, { motivo: motivo || null, revertirCuentas });
  }

  reporteDescuadradas(filters: { rfc: string; ejercicio?: number; periodo?: number; estado?: string; polizaId?: number }): Observable<ReporteDescuadradasResponse> {
    return this.api.get<ReporteDescuadradasResponse>('/polizas/reporte-descuadradas', filters as Record<string, unknown>);
  }

  downloadReporteDescuadradas(filters: { rfc: string; ejercicio?: number; periodo?: number; estado?: string }): Observable<Blob> {
    let p = new HttpParams().set('rfc', filters.rfc).set('format', 'csv');
    if (filters.ejercicio) p = p.set('ejercicio', String(filters.ejercicio));
    if (filters.periodo)   p = p.set('periodo',   String(filters.periodo));
    if (filters.estado)    p = p.set('estado',     filters.estado);
    return this.http.get(`${environment.apiUrl}/polizas/reporte-descuadradas`, { params: p, responseType: 'blob' });
  }

  // `observe: 'response'` (en vez de solo el Blob) porque CEDIS puede devolver
  // un .zip (varias pólizas separadas) en vez de un solo .xlsx — el caller
  // necesita leer el Content-Type/Content-Disposition reales para nombrar y
  // descargar el archivo con la extensión correcta (ver poliza-list.component.ts).
  exportarContpaq(id: number, overrides?: {
    fecha?: string; folioContado?: number; conceptoContado?: string;
    folioCredito?: number; conceptoCredito?: string; centroCostoIds?: number[];
  }): Observable<HttpResponse<Blob>> {
    let p = new HttpParams();
    if (overrides?.fecha)           p = p.set('fecha',           overrides.fecha);
    if (overrides?.folioContado    != null) p = p.set('folioContado',    String(overrides.folioContado));
    if (overrides?.conceptoContado) p = p.set('conceptoContado', overrides.conceptoContado);
    if (overrides?.folioCredito    != null) p = p.set('folioCredito',    String(overrides.folioCredito));
    if (overrides?.conceptoCredito) p = p.set('conceptoCredito', overrides.conceptoCredito);
    if (overrides?.centroCostoIds  && overrides.centroCostoIds.length > 0) {
      p = p.set('centroCostoIds', overrides.centroCostoIds.join(','));
    }
    return this.http.get(`${environment.apiUrl}/polizas/${id}/export-contpaq`, {
      params: p, responseType: 'blob', observe: 'response',
    });
  }

  asociarFolioContpaq(id: number, body: { folioContado?: number | null; folioCredito?: number | null }): Observable<Poliza> {
    return this.api.patch<Poliza>(`/polizas/${id}/contpaq-folio`, body);
  }

  // Folio CONTPAQ sugerido por default según el rango de la sucursal (ver
  // RANGO_FOLIO_CONTPAQ_POR_SUCURSAL en poliza.service.js) — `folioContado`
  // viene `null` cuando la sucursal no tiene rango asignado (el caller cae
  // al comportamiento anterior, `poliza.numero`).
  siguienteFolioContpaq(id: number): Observable<{ folioContado: number | null; folioCredito: number | null }> {
    return this.api.get<{ folioContado: number | null; folioCredito: number | null }>(`/polizas/${id}/siguiente-folio-contpaq`);
  }

  // ── Pólizas Traspasos C.P. (2026-08-25) ───────────────────────────────────────
  // Genera y PERSISTE (a diferencia del viejo flujo standalone de bank.service.ts
  // #descargarPolizaContpaqTraspasos, que solo armaba un Excel sin tocar Postgres)
  // una póliza tipo='T' por cada día del rango con traspasos relacionados.
  generarTraspasos(params: { rfc: string; fechaInicio: string; fechaFin: string }): Observable<{ polizas: Poliza[] }> {
    return this.api.post('/polizas/traspasos/generar', params);
  }

  // "Cancelar todas" de Traspasos — mismo criterio que la versión de Compensaciones/
  // Intereses: sin acotar a un periodo, Traspasos genera 1 póliza por día y puede
  // haber varias de meses distintos en borrador a la vez.
  listBorradorCandidatasTraspasos(rfc: string): Observable<Poliza[]> {
    return this.api.get<Poliza[]>('/polizas/traspasos/borrador-candidatas', { rfc });
  }

  cancelarTodasTraspasos(params: { rfc: string; motivo?: string; polizaIds?: number[] }): Observable<{ canceladas: number; total: number; errores: { polizaId: number; numero: number; tipo: string; error: string }[] }> {
    return this.api.post('/polizas/traspasos/cancelar-todas', params);
  }

  // Mismo patrón de Blob que exportarContpaq — pero sobre una póliza tipo='T' ya
  // persistida (reconstruye el Excel desde Poliza.traspasosPares en el backend).
  exportarContpaqTraspasos(id: number): Observable<HttpResponse<Blob>> {
    return this.http.get(`${environment.apiUrl}/polizas/${id}/export-contpaq-traspasos`, {
      responseType: 'blob', observe: 'response',
    });
  }

  // ── Pólizas DNI — depósitos no identificados (2026-12-21) ─────────────────────
  dniCandidatos(fechaInicio: string, fechaFin: string): Observable<DniCandidatos> {
    return this.api.get<DniCandidatos>('/polizas/dni/candidatos', { fechaInicio, fechaFin });
  }

  dniListar(): Observable<PolizaDni[]> {
    return this.api.get<PolizaDni[]>('/polizas/dni');
  }

  dniGenerar(params: { fechaInicio: string; fechaFin: string; folioInicial?: number | null }): Observable<{ poliza: PolizaDni; yaEnPoliza: number; sinCuenta: DniSinCuenta[] }> {
    return this.api.post('/polizas/dni/generar', params);
  }

  dniExcel(id: string): Observable<HttpResponse<Blob>> {
    return this.http.get(`${environment.apiUrl}/polizas/dni/${id}/excel`, { responseType: 'blob', observe: 'response' });
  }

  dniCancelar(id: string, motivo: string): Observable<PolizaDni> {
    return this.api.post(`/polizas/dni/${id}/cancelar`, { motivo });
  }

  /** ↻ Rehace la póliza con lo que hoy hay en Bancos para su periodo (conserva folios). */
  dniActualizar(id: string): Observable<{ poliza: PolizaDni; antes: { total: number; movimientos: number }; quitados: string[] }> {
    return this.api.post(`/polizas/dni/${id}/actualizar`, {});
  }

  dniDetalle(id: string): Observable<PolizaDniDetalle> {
    return this.api.get<PolizaDniDetalle>(`/polizas/dni/${id}`);
  }

  /** Reversión: depósitos de pólizas DNI identificados dentro del periodo (cargo 2103030001 / abono banco). */
  dniReversionCandidatos(fechaInicio: string, fechaFin: string): Observable<DniCandidatos> {
    return this.api.get<DniCandidatos>('/polizas/dni/reversion/candidatos', { fechaInicio, fechaFin });
  }

  dniReversionGenerar(params: { fechaInicio: string; fechaFin: string; folioInicial?: number | null }): Observable<{ poliza: PolizaDni }> {
    return this.api.post('/polizas/dni/reversion/generar', params);
  }

  // ── Pólizas Compensaciones Bancarias / Intereses Ganados (2026-08-27) ─────────
  // Genera y PERSISTE hasta 2 pólizas (tipo='B' Compensaciones, tipo='G' Intereses
  // Ganados) con los BankMovement BBVA/Banamex candidatos del rango — mismo patrón
  // que generarTraspasos, una sola acción cubre ambas (réplica de "D-185 COMP 186
  // INT GANADOS.xls", que siempre las arma juntas por mes).
  generarCompensacionesIntereses(params: { rfc: string; fechaInicio: string; fechaFin: string }): Observable<{ polizas: Poliza[] }> {
    return this.api.post('/polizas/compensaciones-intereses/generar', params);
  }

  exportarContpaqCompensacionesIntereses(id: number): Observable<HttpResponse<Blob>> {
    return this.http.get(`${environment.apiUrl}/polizas/${id}/export-contpaq-compensaciones-intereses`, {
      responseType: 'blob', observe: 'response',
    });
  }

  // Resuelve el BankMovement de Mongo del que salió una línea de banco (débito) de
  // Compensaciones/Intereses, para navegar desde "ver movimientos" hasta el registro
  // real en Bancos — mismo patrón que resolverBankMovimientoDeTraspaso.
  resolverBankMovimientoDeCompensacionIntereses(polizaId: number, movimientoId: number): Observable<{ bankMovementId: string; banco: string }> {
    return this.api.get<{ bankMovementId: string; banco: string }>(`/polizas/${polizaId}/compensaciones-intereses-movimiento/${movimientoId}/banco`);
  }

  // "Cancelar todas" de Compensaciones/Intereses — a diferencia de cancelarTodas
  // (Ingreso/Cobranza), no se acota a un periodo: acá puede haber varias pólizas
  // de meses distintos en borrador a la vez, por diseño (ver _agruparPorMes).
  listBorradorCandidatasCompensacionesIntereses(rfc: string): Observable<Poliza[]> {
    return this.api.get<Poliza[]>('/polizas/compensaciones-intereses/borrador-candidatas', { rfc });
  }

  cancelarTodasCompensacionesIntereses(params: { rfc: string; motivo?: string; polizaIds?: number[] }): Observable<{ canceladas: number; total: number; errores: { polizaId: number; numero: number; tipo: string; error: string }[] }> {
    return this.api.post('/polizas/compensaciones-intereses/cancelar-todas', params);
  }
}

// ── Pólizas DNI (2026-12-21) ──────────────────────────────────────────────────
export interface DniMovimiento {
  movimientoId: string; fecha: string; dia?: string; folio: string | null; referencia: string | null;
  concepto: string; deposito: number; monto: number;
  /** Estatus en Bancos al revisar: 'no_identificado' o 'reclasificado' (Por conciliar) */
  estado?: string;
  // Solo en reversiones
  polizaDniId?: string; folioPolizaDni?: number; periodoDni?: string; identificadoEn?: string | null; estadoAlRevertir?: string;
}
export interface DniBanco { banco: string; cuenta: string; total: number; folio?: number; movimientos: DniMovimiento[]; }
export interface DniSinCuenta { banco: string; movimientos: number; total: number; }
export interface DniCandidatos {
  fechaInicio: string; fechaFin: string; bancos: DniBanco[]; total: number; movimientos: number;
  yaEnPoliza?: (DniMovimiento & { banco: string; folio: number; polizaId: string; periodo: string })[];
  sinCuenta?: DniSinCuenta[];
  porConciliar?: { movimientos: number; total: number };
  pendientesOtroPeriodo?: { movimientos: number; total: number };
}
export interface DniCambio {
  banco: string; folioPoliza: number; folio: string | null; fecha: string; monto: number; concepto: string; estadoActual: string;
  identificadoEn?: string | null; revertidoEn?: number | null;
}
export interface PolizaDni {
  _id: string; tipo?: 'dni' | 'reversion'; fechaInicio: string; fechaFin: string; fecha: string; estado: 'vigente' | 'cancelada';
  total: number; movimientos: number; createdAt: string;
  generadoPor?: { userId?: string; nombre?: string | null } | null;
  canceladaPor?: { nombre?: string | null } | null; canceladaEn?: string | null; motivoCancelacion?: string | null;
  actualizadaPor?: { nombre?: string | null } | null; actualizadaEn?: string | null;
  bancos: { banco: string; cuenta: string; folio: number; total: number; movimientos: number }[];
  identificadosDespues?: { movimientos: number; total: number; sinRevertir?: number; totalSinRevertir?: number; detalle: DniCambio[] } | null;
}
export interface PolizaDniDetalle extends Omit<PolizaDni, 'bancos'> {
  bancos: (DniBanco & { folio: number })[];
}
