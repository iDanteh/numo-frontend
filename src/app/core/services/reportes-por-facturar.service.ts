import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

/** Depósito de Bancos tal como sale en la pestaña MOSTRADOR de la póliza. */
export interface DepositoMostrador {
  fecha:        string | null;
  descripcion:  string;
  importe:      number;
  aplicado?:    number;
  banco:        string;
  remisiones:   string[];
  cliente:      string;
  idNumo:       string;
  estatus?:     string;
  /** Solo en "CON PENDIENTES DE PAGO": lo que todavía deben las remisiones. */
  saldo?:       number;
  /** PENDIENTE GENERAR FACTURA / CON PENDIENTES DE PAGO del reporte: última
   *  identificación/vinculación (los de fecha anterior identificados en el rango también salen). */
  identificadoEl?: string | null;
  /** Reporte "Por facturar" (2026-10-28): cobro de sus remisiones por forma de pago (null = sin datos de Kore). */
  formasPago?: FormasPago | null;
  /** Folio de la factura (global / a nombre del cliente) en las secciones. */
  factura?: string;
  /** REF.: a nombre de quién salió la factura (receptor del CFDI). */
  clienteFacturado?: string;
  /** REF. (2026-11-20): factura especial — salió a nombre de otro; renglón en color. */
  especial?: boolean;
  /** Su factura está cancelada y no tiene otra vigente (2026-12-28): la nota viene en la descripción, en rojo. */
  facturaCancelada?: { folio: string; uuid: string | null };
  /** "COBRADAS EN OTRA CAJA": serie de la caja que cobró (O0…). */
  caja?: string;
  /** 2026-10-30: forma de pago del renglón ('EFECTIVO', 'MIXTO: TRANSFERENCIA $x + EFECTIVO $y', '—'…). */
  formaPago?: string;
  /** Cobro en EFECTIVO / SALDO A FAVOR traído de Kore (no es depósito de Bancos). */
  deKore?: boolean;
  /** 2026-11-10: abonos de cada remisión (Kore) hasta que quedó saldada. */
  historialAbonos?: HistorialAbonos[];
  /** 2026-12-30: renglón del efectivo de caja de un pago mixto — los movimientos que son suyos. */
  efectivoDeVenta?: string[];
  /** Su detalle ya va completo en el depósito de su venta, en el mismo bloque: no se repite. */
  detalleEnDeposito?: boolean;
}

export interface AbonoRemision {
  fecha:      string | null;
  /** Movimiento de Kore: CPF-261003396, ABO-…, RET-… */
  movimiento: string;
  forma:      string | null;
  /** Positivo abona; negativo vuelve a cargar. */
  importe:    number;
  /** Saldo de la remisión después del movimiento. */
  saldo:      number;
  idNumo:     string | null;
}

export interface HistorialAbonos {
  remision:  string;
  abonos:    AbonoRemision[];
  saldo:     number;
  /** null = todavía debe `saldo`. */
  saldadaEl: string | null;
}

/** 2026-10-29: depósito en efectivo con columna propia; abonos en efectivo de notas sin facturar o con saldo → abonos. */
export type FormaPago = 'efectivo' | 'depositoEfectivo' | 'transferencia' | 'tarjeta' | 'cheque' | 'abonos' | 'otras';
export type FormasPago = Record<FormaPago, number> & { mixto: boolean };

/** Pestañas con el formato del Excel "MOSTRADOR 2026" del usuario (2026-10-29). */
export type SeccionPorFacturar = 'mostrador' | 'ref' | 'ficha' | 'efectivo' | 'otraCaja';

export interface GrupoCliente {
  cliente:   string;
  depositos: DepositoMostrador[];
  total:     number;
}

/**
 * Un bloque de una pestaña: en MOSTRADOR, una factura global (`tipo: 'global'`)
 * o los pendientes de generar factura (`tipo: 'pendiente'`); en REF. / FACT
 * ESPECIALES, un día (`fecha`) de un almacén.
 */
export interface BloquePorFacturar {
  tipo?:         'global' | 'pendiente';
  serie?:        string;
  sucursal?:     string | null;
  factura?:      string;
  fechaFactura?: string | null;
  totalFactura?: number | null;
  /** Refacturada (2026-10-30): otras facturas que amparan sus mismas remisiones. */
  otrasFacturas?: string[];
  /** 2026-10-30: importe del bloque por forma de pago (efectivo, depositoEfectivo, transferencia…). */
  formas?: Record<string, number>;
  fecha?:        string | null;
  grupos:        GrupoCliente[];
  total:         number;
}

/** Hoja MOSTRADOR o REF. de un almacén (A0, B0…). */
export interface AlmacenPorFacturar {
  serie:    string;
  sucursal: string | null;
  bloques:  BloquePorFacturar[];
  /** "COBRADAS EN OTRA CAJA": 'A0 COBRADAS EN PUERTO'. */
  titulo?:  string;
}

export interface FacturaMostrador {
  uuid:          string;
  serie:         string | null;
  folio:         string | null;
  fechaFactura:  string | null;
  esGlobal?:     boolean;
  totalFactura:  number;
  totalAplicado: number;
  depositos:     DepositoMostrador[];
}

export interface ResumenPorFacturar {
  facturasGlobales:    { facturas: number; depositos: number; importe: number };
  ppdFacturadoCliente: { facturas: number; depositos: number; importe: number };
  depositosPendientes: { depositos: number; importe: number };
  depositosEfectivo?:  { depositos: number; importe: number };
  pendientesPago?:     { depositos: number; importe: number };
}

/** Depósito en efectivo sin asociar a ninguna venta en Bancos. */
export interface DepositoEfectivoSinAsociar {
  fecha:       string | null;
  descripcion: string;
  importe:     number;
  banco:       string;
  ficha:       string;
  idNumo:      string;
}

export interface ReportePorFacturarRow {
  id:            number;
  rfc:           string;
  centroCostoId: number | null;
  sucursal:      string | null;
  fechaInicio:   string;
  fechaFin:      string;
  resumen:       ResumenPorFacturar | null;
  advertencias:  string[] | null;
  creadoPor?:    { nombre: string; email: string } | null;
  createdAt:     string;
  /** Último "Actualizar" (recálculo del mismo reporte). */
  actualizadoPor?: { nombre: string; email: string } | null;
  actualizadoEn?:  string | null;
  /** Cálculo en segundo plano (2026-10-29): paso actual mientras calcula, o el error. */
  estado?: 'calculando' | 'listo' | 'error';
  avance?: string | null;
  error?:  string | null;
}

export interface ReportePorFacturarDetalle extends ReportePorFacturarRow {
  /** Datos guardados (null mientras se calcula por primera vez). */
  datos?: unknown | null;
  secciones: {
    /** Una hoja por almacén (2026-10-30). */
    mostrador:  AlmacenPorFacturar[];
    ref:        AlmacenPorFacturar[];
    /** Ya no se usa (2026-11-20: las especiales van en REF.); el backend manda []. */
    especiales?: BloquePorFacturar[];
    ficha:      BloquePorFacturar;
    efectivo:   DepositoEfectivoSinAsociar[];
    /** "A0 COBRADAS EN PUERTO" (2026-10-30): una entrada por almacén + caja que cobró. */
    otraCaja?:  AlmacenPorFacturar[];
  };
  tablas: {
    facturasGlobales:    FacturaMostrador[];
    ppdFacturadoCliente: FacturaMostrador[];
    depositosPendientes: DepositoMostrador[];
    pendientesPago:      DepositoMostrador[];
    depositosEfectivo:   DepositoEfectivoSinAsociar[];
  };
}

@Injectable({ providedIn: 'root' })
export class ReportesPorFacturarService {
  private readonly path = '/reportes-por-facturar';

  constructor(private api: ApiService) {}

  /** Historial paginado, más recientes primero. */
  listar(rfc: string | null, page = 1, limit = 5): Observable<{ data: ReportePorFacturarRow[]; total: number; page: number; limit: number }> {
    return this.api.get<{ data: ReportePorFacturarRow[]; total: number; page: number; limit: number }>(this.path, { ...(rfc ? { rfc } : {}), page, limit });
  }

  generar(params: { rfc: string; centroCostoId: number | null; fechaInicio: string; fechaFin: string }): Observable<ReportePorFacturarDetalle> {
    return this.api.post<ReportePorFacturarDetalle>(this.path, params);
  }

  obtener(id: number): Observable<ReportePorFacturarDetalle> {
    return this.api.get<ReportePorFacturarDetalle>(`${this.path}/${id}`);
  }

  /** Vuelve a calcular el mismo reporte (misma sucursal y fechas) con la información actual — en segundo plano. */
  actualizar(id: number): Observable<ReportePorFacturarDetalle> {
    return this.api.post<ReportePorFacturarDetalle>(`${this.path}/${id}/actualizar`, {});
  }

  /** Borrado lógico: deja de verse; el backend guarda quién lo eliminó. */
  eliminar(id: number): Observable<{ ok: boolean; id: number }> {
    return this.api.delete<{ ok: boolean; id: number }>(`${this.path}/${id}`);
  }

  /** Excel de una pestaña (`seccion`) o de todas. */
  descargarExcel(id: number, seccion?: SeccionPorFacturar): Observable<Blob> {
    return this.api.downloadBlob(`${this.path}/${id}/excel`, seccion ? { seccion } : undefined);
  }

  // ── Estadística por facturar (2026-10-29) ────────────────────────────────
  /** Arranca el cálculo en segundo plano; luego se consulta con `estadistica(id)`. */
  iniciarEstadistica(params: { rfc: string; centroCostoId: number | null; fechaInicio: string; fechaFin: string }): Observable<TrabajoEstadistica> {
    return this.api.post<TrabajoEstadistica>(`${this.path}/estadistica`, params);
  }

  estadistica(id: string): Observable<TrabajoEstadistica> {
    return this.api.get<TrabajoEstadistica>(`${this.path}/estadistica/${id}`);
  }

  descargarExcelEstadistica(id: string): Observable<Blob> {
    return this.api.downloadBlob(`${this.path}/estadistica/${id}/excel`);
  }

  /** Mes en curso ya calculado (2026-10-30): la última guardada, al instante. */
  estadisticaMesEnCurso(rfc: string, centroCostoId: number | null): Observable<EstadisticaMesEnCurso> {
    return this.api.get<EstadisticaMesEnCurso>(`${this.path}/estadistica/mes-en-curso`, { rfc, ...(centroCostoId != null ? { centroCostoId } : {}) });
  }

  actualizarEstadisticaMesEnCurso(rfc: string, centroCostoId: number | null): Observable<EstadisticaMesEnCurso> {
    return this.api.post<EstadisticaMesEnCurso>(`${this.path}/estadistica/mes-en-curso/actualizar`, { rfc, centroCostoId });
  }

  descargarExcelEstadisticaMesEnCurso(rfc: string, centroCostoId: number | null): Observable<Blob> {
    return this.api.downloadBlob(`${this.path}/estadistica/mes-en-curso/excel`, { rfc, ...(centroCostoId != null ? { centroCostoId } : {}) });
  }

  // ── Fichas de efectivo (2026-11-04; 2026-11-05 por sucursal + rango) ──────
  /** Bancos dados de alta en Bancos, con su número de cuenta. */
  bancosParaFicha(): Observable<BancoFicha[]> {
    return this.api.get<BancoFicha[]>(`${this.path}/fichas/bancos`);
  }

  /** Efectivo de la caja de la sucursal en cada día del rango, y la suma. */
  generarFicha(params: { rfc: string; centroCostoId: number; fechaInicio: string; fechaFin: string }): Observable<FichaEfectivo> {
    return this.api.post<FichaEfectivo>(`${this.path}/fichas`, params);
  }

  /** Recalcula, valida las denominaciones y guarda la ficha con folio (2026-11-05). */
  guardarFicha(body: {
    rfc: string; centroCostoId: number; fechaInicio: string; fechaFin: string;
    /** 2026-12-17 (botón "Ventas"): renglones a quitar con su motivo y ventas quitadas a agregar. */
    quitar?: { serie: string; dia: string; concepto: string; remision: string | null; cobro: string | null }[];
    motivo?: string; agregar?: string[];
    /** Por qué se agregan las ventas (obligatorio si se agregan, 2026-12-17). */
    motivoAgregar?: string;
    /** Ventas que se mueven de categoría (`a` = destino) y por qué (2026-12-22, permiso mover). */
    mover?: VentaPorMover[]; motivoMover?: string;
    /** 2026-12-17: cálculo de la ficha generada (vale 10 min en el servidor): guardar sin volver a Kore. */
    calculoId?: string | null;
  }): Observable<FichaGuardada> {
    return this.api.post<FichaGuardada>(`${this.path}/fichas/guardar`, body);
  }

  /** Ventas quitadas pendientes; solo las del periodo de Alertas de efectivo (diasAgregar, 0 = todas). */
  ventasQuitadas(rfc: string, centroCostoId: number): Observable<{ diasAgregar: number; desde: string | null; ventas: VentaQuitadaFicha[] }> {
    return this.api.get<{ diasAgregar: number; desde: string | null; ventas: VentaQuitadaFicha[] }>(`${this.path}/fichas/ventas-quitadas`, { rfc, centroCostoId });
  }

  /** Fuera de plazo (2026-12-17): ventas retiradas que vencieron el periodo y bloquean su sucursal. */
  fueraPlazo(rfc: string): Observable<{ desde: string | null; ventas: VentaFueraPlazo[]; liberadas?: VentaFueraPlazo[] }> {
    return this.api.get<{ desde: string | null; ventas: VentaFueraPlazo[]; liberadas?: VentaFueraPlazo[] }>(`${this.path}/fichas/fuera-plazo`, { rfc });
  }
  /** Liberar sin agregar (2026-12-17): número que tendrá la siguiente autorización y opciones del formato. */
  siguienteLiberacion(): Observable<{ numero: string; destinos: Record<string, string> }> {
    return this.api.get<{ numero: string; destinos: Record<string, string> }>(`${this.path}/fichas/fuera-plazo/liberar/siguiente`);
  }
  /** Libera SIN agregar con la autorización llenada; desbloquea la sucursal. */
  liberarFueraPlazo(rfc: string, ids: string[], motivo: string, formato: FormatoLiberacion): Observable<{ numero: string; liberadas: VentaFueraPlazo[]; siguenBloqueadas: number }> {
    return this.api.post<{ numero: string; liberadas: VentaFueraPlazo[]; siguenBloqueadas: number }>(`${this.path}/fichas/fuera-plazo/liberar`, { rfc, ids, motivo, formato });
  }
  /** Revierte una autorización de liberación (2026-12-18): sus ventas vuelven a "Por autorizar" y la sucursal se puede volver a bloquear. */
  revertirLiberacion(rfc: string, numero: string, motivo: string): Observable<{ numero: string; revertidas: number; sucursal: string | null; bloqueada: boolean; bloqueantes: number }> {
    return this.api.post<{ numero: string; revertidas: number; sucursal: string | null; bloqueada: boolean; bloqueantes: number }>(`${this.path}/fichas/fuera-plazo/liberar/revertir`, { rfc, numero, motivo });
  }
  /** Autoriza (desbloquea) ventas fuera de plazo con el motivo; van obligatorias en la siguiente ficha. */
  autorizarFueraPlazo(rfc: string, ids: string[], motivo: string): Observable<{ autorizadas: VentaFueraPlazo[] }> {
    return this.api.post<{ autorizadas: VentaFueraPlazo[] }>(`${this.path}/fichas/fuera-plazo/autorizar`, { rfc, ids, motivo });
  }

  /** Historial (2026-12-23): movimientos de una venta retirada o de las que coincidan con remisión, factura o cobro. */
  historialVentas(rfc: string, filtro: { ventaId: string } | { q: string }): Observable<{ ventas: HistorialVentaRetirada[]; hayMas: boolean }> {
    return this.api.get<{ ventas: HistorialVentaRetirada[]; hayMas: boolean }>(`${this.path}/fichas/ventas-historial`, { rfc, ...filtro });
  }

  /** Alertas de efectivo (2026-12-17): configuración que solo ve y cambia el administrador. */
  alertasEfectivo(): Observable<AlertasEfectivoConfig> {
    return this.api.get<AlertasEfectivoConfig>(`${this.path}/fichas/alertas-config`);
  }
  guardarAlertasEfectivo(body: Pick<AlertasEfectivoConfig, 'diasAgregar' | 'correos' | 'notificarQuitar' | 'notificarAgregar' | 'notificarCancelar' | 'notificarBloqueo' | 'notificarDesbloqueo' | 'formato'>): Observable<AlertasEfectivoConfig> {
    return this.api.put<AlertasEfectivoConfig>(`${this.path}/fichas/alertas-config`, body);
  }
  probarAlertasEfectivo(correos: string[], formato?: FormatoCorreoEfectivo): Observable<{ enviado: boolean; correos: string[] }> {
    return this.api.post<{ enviado: boolean; correos: string[] }>(`${this.path}/fichas/alertas-config/prueba`, { correos, formato });
  }
  /** Vista previa del correo con el formato que se está editando (no envía nada). */
  vistaPreviaAlertasEfectivo(tipo: 'modificada' | 'cancelada' | 'bloqueo' | 'desbloqueo', formato: FormatoCorreoEfectivo): Observable<{ subject: string; html: string }> {
    return this.api.post<{ subject: string; html: string }>(`${this.path}/fichas/alertas-config/vista-previa`, { tipo, formato });
  }

  /** Historial; q = folio de ficha, remisión o factura / global. */
  /** Pestaña Depósitos (2026-12-18): fichas con sus movimientos de Bancos. Permiso reportes:fichas-efectivo:depositos. */
  fichasDepositos(params: { rfc: string; centroCostoId?: number | null; q?: string; estado?: 'vigente' | 'cancelada' | null; relacion: 'con' | 'sin' | 'todas'; cuadre?: 'cuadra' | 'falta' | 'sobra' | 'manual' | null; pagina: number; porPagina: number }): Observable<PaginaFichasDepositos> {
    const { rfc, centroCostoId, q, estado, relacion, cuadre, pagina, porPagina } = params;
    return this.api.get<PaginaFichasDepositos>(`${this.path}/fichas/depositos`, { rfc, relacion, pagina, porPagina, ...(centroCostoId != null ? { centroCostoId } : {}), ...(q ? { q } : {}), ...(estado ? { estado } : {}), ...(cuadre ? { cuadre } : {}) });
  }

  fichasGuardadas(params: { rfc: string; centroCostoId?: number | null; q?: string; estado?: 'vigente' | 'cancelada' | null; pagina: number; porPagina: number }): Observable<PaginaFichasGuardadas> {
    const { centroCostoId, q, rfc, estado, pagina, porPagina } = params;
    return this.api.get<PaginaFichasGuardadas>(`${this.path}/fichas/guardadas`, { rfc, pagina, porPagina, ...(centroCostoId != null ? { centroCostoId } : {}), ...(q ? { q } : {}), ...(estado ? { estado } : {}) });
  }

  fichaGuardada(rfc: string, id: string): Observable<FichaGuardada> {
    return this.api.get<FichaGuardada>(`${this.path}/fichas/guardadas/${id}`, { rfc });
  }

  /** Movimientos de Bancos de una ficha guardada, para su tabla de bancos (2026-12-29). Permiso reportes:fichas-efectivo:depositos. */
  depositosDeFicha(rfc: string, id: string): Observable<FichaConDepositos> {
    return this.api.get<FichaConDepositos>(`${this.path}/fichas/guardadas/${id}/depositos`, { rfc });
  }

  /** Conciliar a mano el faltante de una ficha (2026-12-30). Permiso reportes:fichas-efectivo:conciliar. */
  conciliarFicha(rfc: string, id: string, motivo: string, diferencia: number): Observable<FichaConDepositos> {
    return this.api.post<FichaConDepositos>(`${this.path}/fichas/guardadas/${id}/conciliar`, { rfc, motivo, diferencia });
  }
  deshacerConciliacionFicha(rfc: string, id: string, motivo: string): Observable<FichaConDepositos> {
    return this.api.post<FichaConDepositos>(`${this.path}/fichas/guardadas/${id}/conciliar/deshacer`, { rfc, motivo });
  }

  /** Anexo › Actualizar de una ficha generada sin guardar: ¿las ventas sin factura ya se facturaron? */
  actualizarAnexo(body: { rfc: string; centroCostoId: number; detalle: DetalleFicha[] }): Observable<ResultadoActualizarAnexo & { detalle: DetalleFicha[]; actualizadoEn: string }> {
    return this.api.post<ResultadoActualizarAnexo & { detalle: DetalleFicha[]; actualizadoEn: string }>(`${this.path}/fichas/anexo/actualizar`, body);
  }

  /** Anexo › Actualizar de una ficha guardada (se guarda la factura nueva). */
  actualizarAnexoGuardada(rfc: string, id: string): Observable<FichaGuardada & { resultadoActualizar: ResultadoActualizarAnexo }> {
    return this.api.post<FichaGuardada & { resultadoActualizar: ResultadoActualizarAnexo }>(`${this.path}/fichas/guardadas/${id}/actualizar-anexo`, { rfc });
  }

  /** Actualizar ficha guardada (2026-12-10): la recalcula con los datos actuales, mismo folio. Solo admin. */
  actualizarFicha(rfc: string, id: string): Observable<FichaGuardada & { advertencias?: string[] | null }> {
    return this.api.post<FichaGuardada & { advertencias?: string[] | null }>(`${this.path}/fichas/guardadas/${id}/actualizar`, { rfc });
  }

  /** Mover ventas a otra ficha guardada (2026-12-28). Permiso reportes:fichas-efectivo:mover-ficha. */
  opcionesMoverFicha(rfc: string, id: string): Observable<OpcionesMoverFicha> {
    return this.api.get<OpcionesMoverFicha>(`${this.path}/fichas/guardadas/${id}/mover`, { rfc });
  }

  vistaPreviaMoverFicha(id: string, body: { rfc: string; destinoId: string; ventas: string[] }): Observable<ResultadoMoverFicha> {
    return this.api.post<ResultadoMoverFicha>(`${this.path}/fichas/guardadas/${id}/mover/vista-previa`, body);
  }

  moverAFicha(id: string, body: { rfc: string; destinoId: string; ventas: string[]; motivo: string }): Observable<ResultadoMoverFicha> {
    return this.api.post<ResultadoMoverFicha>(`${this.path}/fichas/guardadas/${id}/mover`, body);
  }

  cancelarFicha(rfc: string, id: string, motivo: string): Observable<FichaGuardada> {
    return this.api.post<FichaGuardada>(`${this.path}/fichas/guardadas/${id}/cancelar`, { rfc, motivo });
  }
}

// ── Fichas de efectivo ─────────────────────────────────────────────────────
export interface BancoFicha {
  banco:        string;
  numeroCuenta: string | null;
}

/** Efectivo de la caja de una sucursal en un día (corte de caja de Kore). */
export interface MontosFicha {
  efectivoFacturado:   number;
  /** Consignación ya facturada (2026-11-25; fichas anteriores no lo traen). */
  consignacionFacturada?: number;
  /** Consignación SIN factura: desde 2026-11-25 no suma al total (va al final del anexo). */
  efectivoPorFacturar: number;
  /** Cobro de otra sucursal SIN factura en esta caja: no suma hasta que se facture (2026-11-26). */
  cobroOtraSucursalSinFactura?: number;
  /** Cobro cuya factura está cancelada y no tiene otra vigente: no suma (2026-12-28). */
  facturaCancelada?: number;
  /** Ventas misceláneas (MIS, "TIENDITA TYC") — 2026-11-05. */
  miscelaneaEfectivo:  number;
  cobranzaEfectivo:    number;
  abonosEfectivo:      number;
  /** Cobros y abonos de remisiones de OTRA sucursal hechos en esta caja (2026-11-06; fichas viejas no lo traen). */
  cobroOtraSucursal?:  number;
  /** Restan: devoluciones en efectivo (RETD), retiro de efectivo (RETEF) y faltante en el cierre (RPF). */
  devoluciones:        number;
  /** Pago de gastos (PG) y de viáticos (PV): restan desde 2026-11-26 (fichas anteriores no los traen). */
  pagoGastos?:         number;
  pagoViaticos?:       number;
  /** Fichas guardadas antes del 2026-11-06 no lo traen. */
  retiroEfectivo?:     number;
  faltante:            number;
  /** Informativos: no suman al total a entregar. */
  depositoEfectivo:    number;
  saldoFavor:          number;
  /** BN de las globales: cobrado que no se factura ni se deposita (2026-11-26; fichas anteriores no lo traen). */
  bonificacionGlobal?: number;
  /** Devolución antes de timbrar la global que quedó como saldo a favor: efectivo en caja sin factura (2026-11-27). */
  saldoFavorDevolucion?: number;
  /** Retiro por devolución / cancelación de una venta sin factura: no se resta (2026-12-14). */
  devolucionSinFactura?: number;
  /** 2026-11-27: todo el efectivo cobrado en la caja (fichas anteriores no lo traen). */
  efectivoCobrado?: number;
  /** 2026-11-27: "Recibí efectivo" (lo cobrado del día, como el Excel POR FACTURAR). */
  recibidoMostrador?: number;
  recibidoCobranza?: number;
  recibidoOtrasSucursales?: number;
  /** Cobrado en días anteriores que suma hoy porque hoy se timbró su global. */
  recibidoDiasAnteriores?: number;
  /** "Mostrador Kore - Efectivo": lo facturado en efectivo de las globales de las ventas del día. */
  mostradorKoreEfectivo?: number;
  /** 2026-11-30: efectivo del día con factura individual (hoja CONTADO FACTURADO del Excel). */
  contadoFacturadoEfectivo?: number;
  /** Mostrador cobrado ese día y aún sin factura: suma en "Recibí efectivo", no en el total a depositar (2026-12-23). */
  pendienteFacturarEfectivo?: number;
  /** 2026-12-17: dotaciones de caja (transferencias entre cajas de Kore), solo informativas. */
  dotacionFondo?: number;
  regresoFondo?: number;
  dotacionGastos?: number;
  dotacionViaticos?: number;
  /** 2026-12-17 (botón "Ventas"): venta quitada de otra ficha que suma aquí / ventas quitadas (no suman). */
  ventaAgregada?: number;
  ventaQuitada?: number;
  totalEntregar:       number;
}

export interface CorteFicha extends MontosFicha {
  serie:    string;
  dia:      string;
  sucursal: string | null;
  /** Globales que forman "Mostrador (sin BN)" en esta caja: total − lo no efectivo (2026-12-01). */
  mostradorGlobales?: GlobalMostradorFicha[];
}

export interface GlobalMostradorFicha {
  factura:    string;
  total:      number;
  noEfectivo: number;
  efectivo:   number;
}

/** Un cobro / salida de la caja que forma la ficha (rastro venta → factura / global). */
/** Venta que se mueve de categoría al guardar la ficha (2026-12-22). */
export interface VentaPorMover { serie: string; dia: string; concepto: string; remision: string | null; cobro: string | null; a: string; }

/** Los demás pagos de una venta cobrada en parte en efectivo (2026-12-30); fechas YYYY-MM-DD. Solo informa. */
export interface PagoMixtoFicha {
  pagos:     { forma: string; importe: number; fecha: string | null; movimiento?: string | null; idNumo?: string | null; totalDeposito?: number | null }[];
  ajustes:   { tipo: string; folio: string; fecha: string | null; importe: number }[];
  saldadaEl: string | null;
}

export interface DetalleFicha {
  dia:          string;
  serie:        string;
  concepto:     keyof MontosFicha;
  remision:     string | null;
  factura:      string | null;
  facturaUuid?: string | null;
  esGlobal?:    boolean | null;
  /** Estaba sin factura al hacer la ficha y se facturó después (Anexo › Actualizar, 2026-11-06). */
  facturadaDespues?: boolean | null;
  cliente?:     string | null;
  cobro:        string | null;
  origen?:      string | null;
  usuario?:     string | null;
  /** Tipo de venta en Kore, p. ej. "PPD CONSIGNACION" / "PUE FACTURADO" (2026-11-25). */
  tipoVenta?:   string | null;
  /** Saldo de la venta después del cobro (solo ventas de contado, 2026-11-25). */
  saldoDespues?: number | null;
  /** Facturado del cobro = cobrado − BN de la global; es lo que suma (2026-11-26). */
  facturado?:   number | null;
  /** Cobrado sin factura; la global que lo ampara es de un día posterior (2026-11-26). */
  facturaPosterior?:    string | null;
  facturaPosteriorDia?: string | null;
  /** Factura cancelada que tenía la venta, sin otra vigente (2026-12-28). */
  facturaCanceladaFolio?: string | null;
  facturaCanceladaUuid?:  string | null;
  /** Cobrado un día anterior y sumado en la ficha del día de su global (2026-11-26). */
  cobradoEl?:   string | null;
  /** Devolución sobre este pago antes de timbrar la global (2026-11-27): total, regresado en efectivo y lo que sigue a favor del cliente. */
  devolucion?:            number | null;
  devolucionReembolsada?: number | null;
  saldoFavorPendiente?:   number | null;
  /** Pagado con el saldo a favor que dejó la devolución de esta remisión (el dinero entró con ese cobro). */
  saldoFavorDe?:          string | null;
  /** Renglón de "Recibí efectivo" al que pertenece: recibidoCobranza, recibidoOtrasSucursales, contadoFacturadoEfectivo… (2026-12-01). */
  recibi?:      string | null;
  /** 2026-12-17 (botón "Ventas"): por qué se quitó / de qué venta quitada viene. */
  motivo?:           string | null;
  pagoMixto?:        PagoMixtoFicha | null;
  /** Venta agregada: por qué se agregó (2026-12-17). */
  motivoAgregar?:    string | null;
  conceptoOriginal?: string | null;
  ventaQuitadaId?:   string | null;
  /** Movida de categoría (2026-12-22): de cuál, por qué y quién. */
  conceptoMovidoDe?: keyof MontosFicha | null;
  motivoMover?:      string | null;
  movidaPor?:        string | null;
  fecha:        string;
  importe:      number;
}

export interface FormatoCorreoEfectivo {
  encabezado: string;
  asuntoModificada: string;
  tituloModificada: string;
  asuntoCancelada: string;
  tituloCancelada: string;
  asuntoBloqueo: string;
  tituloBloqueo: string;
  asuntoDesbloqueo: string;
  tituloDesbloqueo: string;
  asuntoPrueba: string;
  pie: string;
}

export interface AlertasEfectivoConfig {
  /** Días hacia atrás de las ventas quitadas que salen en "Agregar" (0 = sin límite). */
  diasAgregar: number;
  correos: string[];
  notificarQuitar: boolean;
  notificarAgregar: boolean;
  /** Avisar cuando se cancela una ficha (con las ventas que se regresan y el motivo). */
  notificarCancelar: boolean;
  /** Fuera de plazo (2026-12-17): aviso de sucursal bloqueada / desbloqueada. */
  notificarBloqueo?: boolean;
  notificarDesbloqueo?: boolean;
  /** Formato del correo (encabezado, asuntos, títulos y pie; admite variables como {folio}). */
  formato?: FormatoCorreoEfectivo;
  formatoDefault?: FormatoCorreoEfectivo;
  variables?: string[];
  actualizadoPor?: string | null;
  actualizadoEn?: string | null;
}

/** Cobrado un día anterior y facturado el día de la ficha (2026-12-30): suma, en su propio renglón. */
export interface DiaAnteriorFicha { serie: string; dia: string; concepto: string; cobradoEl: string; importe: number }

export interface FichaEfectivo {
  /** 2026-12-17: id del cálculo guardado 10 min en el servidor (solo ficha generada). */
  calculoId?:    string | null;
  /** Fuera de plazo autorizadas (2026-12-17): se agregan obligatoriamente al guardar esta ficha. */
  fueraPlazoAutorizadas?: VentaFueraPlazo[];
  generadoEn:    string;
  centroCostoId: number;
  sucursal:      string | null;
  series:        string[];
  fechaInicio:   string;
  fechaFin:      string;
  cortes:        CorteFicha[];
  totales:       MontosFicha;
  /** Solo para administrador o permiso reportes:fichas-efectivo:anexo. */
  detalle?:      DetalleFicha[];
  /** Ya sumado, para quien no recibe `detalle`. */
  diasAnteriores?: DiaAnteriorFicha[];
  /** Cajas (SERIE|DIA) que ya están en una ficha guardada vigente. */
  yaEnFicha:     { caja: string; folio: number; id: string }[];
  incompleta:    boolean;
  advertencias:  string[] | null;
  /** Última vez que se actualizó el anexo (facturas de las ventas sin factura). */
  anexoActualizadoEn?: string | null;
  /** Desde 2026-11-26 el retiro de efectivo (RETEF) es informativo: no resta del total. */
  retiroEfectivoInformativo?: boolean;
  /** 2026-12-17: devoluciones, gastos, viáticos y faltante ya no restan (van en la leyenda). */
  salidasInformativas?: boolean;
}

/** Resultado de Anexo › Actualizar. */
export interface ResultadoActualizarAnexo {
  nuevas:           number;
  siguenSinFactura: number;
  advertencias:     string[] | null;
}

export interface DenominacionFicha {
  tipo:     'Billete' | 'Moneda';
  valor:    number;
  cantidad: number;
  importe?: number;
}

/** importe: solo en fichas viejas (antes del 2026-11-17 se elegía banco y se repartía lo contado). */
export interface BancoFichaImporte extends BancoFicha { importe: number | null }

export interface UsuarioFicha { id: string | null; nombre: string | null }

/** Movimiento de Bancos relacionado con una ficha (pestaña Depósitos, 2026-12-18). */
export interface DepositoDeFicha {
  id: string;
  banco: string;
  fecha: string;
  /** Folio / número del movimiento en Bancos (p. ej. 065639). */
  folio: string | null;
  concepto: string;
  deposito: number | null;
  /** Cargo (p. ej. cheque pagado con el efectivo de la ficha). */
  retiro: number | null;
  status: string;
  /** campo = folio escrito en el campo Ficha; ligado = "Ficha de efectivo +"; ambos. */
  como: 'campo' | 'ligado' | 'ambos';
  campoFicha: string | null;
  capturadoPor: string | null;
  capturadoEn: string | null;
}

/** Faltante (o sobrante) aceptado a mano, con su motivo (2026-12-30). */
export interface ConciliacionManualFicha { diferencia: number; total: number; cubierto: number; motivo: string; por: UsuarioFicha | null; en: string }

export interface FichaConDepositos {
  id: string;
  folio: number;
  anio: number;
  sucursal: string | null;
  fechaInicio: string;
  fechaFin: string;
  estado: 'vigente' | 'cancelada';
  creadoPor: UsuarioFicha | null;
  createdAt: string;
  total: number;
  sumaDepositos: number;
  sumaCargos: number;
  /** Cobrado con la factura cancelada: no está en `total`, falta aclararlo (2026-12-28). */
  facturaCancelada?: number;
  /** depósitos + cargos */
  cubierto: number;
  /** total − cubierto (positivo = falta) */
  diferencia: number;
  /** manual = la diferencia se aceptó a mano (2026-12-30) y sigue siendo la misma. */
  cuadre: CuadreFicha;
  conciliacionManual?: ConciliacionManualFicha | null;
  /** Se concilió a mano, pero la ficha o sus depósitos cambiaron: hay que volver a revisarla. */
  conciliacionVencida?: boolean;
  conciliacionHistorial?: (ConciliacionManualFicha & { accion: 'conciliar' | 'deshacer' })[];
  numDepositos: number;
  numCargos: number;
  depositos: DepositoDeFicha[];
}

export interface PaginaFichasDepositos {
  items: FichaConDepositos[];
  total: number;
  pagina: number;
  porPagina: number;
  conteo: { con: number; sin: number; cuadra: number; falta: number; sobra: number; manual?: number };
  tolerancia: number;
}

/** Página de Fichas guardadas (2026-12-17). */
export interface PaginaFichasGuardadas {
  items: FichaGuardadaResumen[];
  total: number;
  pagina: number;
  porPagina: number;
  conteo: { vigente: number; cancelada: number };
}

export interface FichaGuardadaResumen {
  id:            string;
  folio:         number;
  sucursal:      string | null;
  series:        string[];
  fechaInicio:   string;
  fechaFin:      string;
  bancos:        BancoFichaImporte[];
  totales:       { totalEntregar: number; ventaQuitada?: number; ventaAgregada?: number };
  /** null desde 2026-11-17 (ya no se captura la denominación). */
  totalContado:  number | null;
  estado:        'vigente' | 'cancelada';
  creadoPor:     UsuarioFicha;
  createdAt:     string;
  canceladaEn?:  string | null;
  motivoCancelacion?: string | null;
  /** Última vez que se actualizó (botón Actualizar, 2026-12-10) y quién. */
  actualizadaEn?:  string | null;
  actualizadaPor?: UsuarioFicha | null;
  /** Renglones que coinciden con la búsqueda (remisión / factura). */
  coincidencias?: DetalleFicha[];
}

export interface VentaQuitadaFicha {
  id: string; serie: string; dia: string; concepto: string;
  remision: string | null; factura: string | null; cobro: string | null; cliente: string | null;
  fecha: string | null; importe: number; motivo: string; quitadaPor: string | null; quitadaEn: string;
  fichaQuitaFolio: string | null;
  /** Fuera de plazo autorizada (2026-12-17): va obligatoria, no se puede desmarcar. */
  obligatoria?: boolean;
  fueraPlazo?: { por: string | null; en: string; motivo: string } | null;
}

export interface VentaFueraPlazo {
  id: string; centroCostoId: number; sucursal: string | null; serie: string; dia: string; concepto: string;
  remision: string | null; factura: string | null; cobro: string | null; cliente: string | null; importe: number;
  motivo: string; quitadaPor: string | null; quitadaEn: string; fichaQuitaFolio: string | null; diasVencida: number;
  autorizada: { por: string | null; en: string; motivo: string } | null;
  /** Liberada sin agregar (2026-12-17): autorización numerada. */
  liberacion?: {
    numero: string; en: string; por: string | null; destino: string; destinoTexto: string;
    responsable: string; referencia: string | null; explicacion: string;
  } | null;
}

export interface EventoVentaRetirada {
  tipo: 'retirada' | 'bloqueo' | 'autorizada' | 'liberada' | 'revertida' | 'agregada' | 'cancelada_retiro' | 'cancelada_agregado' | 'regresada';
  en: string; por: string | null; motivo: string | null; fichaFolio: string | null;
  autorizacion: {
    numero: string; destinoTexto?: string | null; responsable?: string | null; referencia?: string | null; explicacion?: string | null;
  } | null;
}

export interface HistorialVentaRetirada {
  sucursal: string | null; serie: string; dia: string; concepto: string; remision: string | null; factura: string | null;
  cobro: string | null; cliente: string | null; importe: number;
  estado: 'quitada' | 'autorizada' | 'agregada' | 'liberada' | 'sin_retirar';
  eventos: EventoVentaRetirada[];
}

export interface FormatoLiberacion {
  destino: string;
  responsable: string;
  referencia: string;
  explicacion: string;
  confirmo: boolean;
}

export interface FichaGuardada extends Omit<FichaGuardadaResumen, 'totales' | 'coincidencias'> {
  centroCostoId:  number;
  sucursalBanco:  string | null;
  denominaciones: DenominacionFicha[];
  diferencia:     number | null;
  totales:        MontosFicha;
  cortes:         CorteFicha[];
  detalle?:       DetalleFicha[];
  diasAnteriores?: DiaAnteriorFicha[];
  anexoActualizadoEn?: string | null;
  canceladaPor?:  UsuarioFicha | null;
  retiroEfectivoInformativo?: boolean;
  /** 2026-12-17: devoluciones, gastos, viáticos y faltante ya no restan (van en la leyenda). */
  salidasInformativas?: boolean;
  actualizaciones?: { en: string; por: UsuarioFicha; totalAntes: number | null; totalDespues: number | null }[];
}

// ── Mover ventas a otra ficha guardada (2026-12-28) ──
export interface VentaMovible {
  clave: string; serie: string; dia: string; concepto: string; remision: string | null; factura: string | null;
  cobro: string | null; cliente: string | null; cobradoEl: string; importe: number;
}
export interface OpcionesMoverFicha {
  id: string; folio: string; sucursal: string; centroCostoId: number; total: number;
  ventas: VentaMovible[];
  destinos: { id: string; folio: string; fechaInicio: string; fechaFin: string; total: number }[];
}
export type CuadreFicha = 'sin' | 'cuadra' | 'falta' | 'sobra' | 'manual';
export interface LadoMoverFicha {
  id: string; folio: string; fechaInicio: string; fechaFin: string; totalAntes: number; totalDespues: number;
  numDepositos: number; depositado: number; diferenciaAntes: number; diferenciaDespues: number;
  cuadreAntes: CuadreFicha; cuadreDespues: CuadreFicha; ligados: number;
}
export interface ResultadoMoverFicha { sucursal: string; ventas: number; importe: number; origen: LadoMoverFicha; destino: LadoMoverFicha; avisos: string[] }

// ── Estadística por facturar ──────────────────────────────────────────────────
export interface ConteoImporte { depositos: number; importe: number }

export interface ResumenEstadistica {
  habia:      ConteoImporte;
  /** REZAGADOS: venían de antes del periodo sin facturar (2026-11-03). */
  arrastre?:  ConteoImporte;
  /** Entraron en el periodo. */
  nuevos?:    ConteoImporte;
  facturados: ConteoImporte & { global: number; cliente: number };
  faltan:     ConteoImporte & { conSaldo: number; saldo: number };
  /** % de depósitos facturados (null sin depósitos). */
  avance:     number | null;
  promedioDiasParaFacturar: number | null;
}

export interface DepositoEstadistica {
  idNumo:           string;
  fecha:            string | null;
  /** Día en que entró al periodo: fecha del depósito o su identificación, la más reciente. */
  entrada:          string;
  /** Entró antes del periodo y seguía sin facturar al empezarlo (2026-11-03). */
  arrastre?:        boolean;
  descripcion:      string;
  banco:            string;
  importe:          number;
  aplicado:         number;
  serie:            string;
  sucursal:         string | null;
  remisiones:       string[];
  cliente:          string;
  estado:           'facturado' | 'falta';
  facturas:         string[];
  tipoFactura:      'global' | 'cliente' | 'mixto' | null;
  fechaFactura:     string | null;
  diasParaFacturar: number | null;
  diasSinFacturar:  number | null;
  saldo:            number;
}

export interface EstadisticaPorFacturar {
  /** Desde cuándo se arrastran los pendientes. */
  arrastreDesde?: string;
  sucursal:      string | null;
  centroCostoId: number | null;
  fechaInicio:   string;
  fechaFin:      string;
  calculadoEn:   string;
  totales:       ResumenEstadistica;
  porAlmacen:    (ResumenEstadistica & { serie: string; sucursal: string | null })[];
  diaADia:       { dia: string; nuevos: ConteoImporte; facturados: ConteoImporte; pendientes: ConteoImporte }[];
  /** Facturados después del fin del rango: no salen en el día a día. */
  facturadosDespues: number;
  depositos:     DepositoEstadistica[];
  advertencias:  string[] | null;
}

export interface EstadisticaMesEnCurso {
  resultado:   EstadisticaPorFacturar | null;
  calculadoEn: string | null;
  calculando:  boolean;
  avance:      string | null;
  error:       string | null;
}

export interface TrabajoEstadistica {
  id:         string;
  estado:     'calculando' | 'listo' | 'error';
  avance:     string | null;
  error?:     string | null;
  resultado?: EstadisticaPorFacturar | null;
}
