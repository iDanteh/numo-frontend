/**
 * shopify-reporte.model.ts — conciliación de payouts de Shopify Payments (PR3, design.md
 * "Shopify Payments payout reconciliation"). A diferencia de NetpayReporte (matching 1-a-N,
 * buckets por marca, folios, Kore), acá el matching es SIEMPRE 1:1 contra UN BankMovement —
 * sin folios, sin buckets, sin jobs en background (el upload es síncrono, ver
 * numo-backend/shopify-reporte.service.js#cargarReporte). Shapes espejo EXACTO de
 * ShopifyReporte.model.js/shopify-reporte.service.js — verificado leyendo ambos archivos
 * directamente, no asumido por analogía con Netpay.
 */

export type ShopifyReporteEstatus = 'confirmado_automatico' | 'discrepancia' | 'resuelto_manual' | 'rechazado';

export type ShopifyReporteMotivoDiscrepancia =
  'sin_candidato' | 'multiples_candidatos' | 'monto_no_positivo' | 'revertido' | null;

export interface ShopifyReportePersona {
  userId: string | null;
  nombre: string | null;
}

export interface ShopifyReporteItem {
  transactionDate: string | null;
  type: string | null;
  order: string | null;
  cardBrand: string | null;
  availableOn: string | null;
  amount: number | null;
  fee: number | null;
  feeEstimado: boolean;
  net: number | null;
  checkout: string | null;
  paymentMethod: string | null;
  currency: string | null;
}

export interface ShopifyReporte {
  _id: string;
  payoutId: string;
  payoutDate: string;
  montoNeto: number;
  montoBruto: number | null;
  feeTotal: number | null;
  tieneFeeEstimado: boolean;
  huella: string;
  moneda: string | null;
  items: ShopifyReporteItem[];
  estatus: ShopifyReporteEstatus;
  motivoDiscrepancia: ShopifyReporteMotivoDiscrepancia;
  movementIdConfirmado: string | null;
  confirmadoPor: ShopifyReportePersona | null;
  confirmadoEn: string | null;
  resueltoManualPor: ShopifyReportePersona | null;
  resueltoManualEn: string | null;
  justificacion: string | null;
  descartadoPor: ShopifyReportePersona | null;
  descartadoEn: string | null;
  descartadoMotivo: string | null;
  revertido: { en: string | null; movementIds: string[] } | null;
  eliminado: boolean;
  eliminadoPor: ShopifyReportePersona | null;
  eliminadoEn: string | null;
  eliminadoMotivo: string | null;
  cargadoPor: ShopifyReportePersona | null;
  cargadoEn: string | null;
  nombreArchivoOriginal: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** BankMovement.lean() tal cual lo devuelve _buscarCandidatosParaReporte/_buscarCandidatosEnVentana
 * (shopify-reporte.service.js) — `diferencia`/`conceptoShopify` solo presentes en modo=ventana. */
export interface ShopifyCandidatoMovimiento {
  _id: string;
  banco: string;
  fecha: string;
  concepto: string;
  deposito: number | null;
  numeroAutorizacion?: string | null;
  diferencia?: number;
  conceptoShopify?: boolean;
  [key: string]: unknown;
}

export type ShopifyReporteCargaEstatus = 'creado' | 'ya_cargado' | 'conflicto' | 'error';

/** Un elemento por Payout ID del archivo subido (shopify-reporte.service.js#_procesarPayout) —
 * `estatusCarga` describe el resultado de ESTA carga, distinto de `reporte.estatus` (resultado
 * de evaluarReporte, solo presente cuando estatusCarga==='creado'). */
export interface ShopifyReporteCargaItem {
  payoutId: string;
  payoutDate: string;
  montoNeto: number;
  estatusCarga: ShopifyReporteCargaEstatus;
  /** Solo presente cuando estatusCarga==='creado'. */
  reporte?: ShopifyReporte;
  /** Solo presente cuando estatusCarga==='creado'. */
  candidatos?: ShopifyCandidatoMovimiento[];
  /** Presente cuando estatusCarga es 'ya_cargado'/'conflicto'/'creado'. */
  reporteId?: string | null;
  /** Solo presente cuando estatusCarga==='conflicto' (mismo payoutId, huella distinta). */
  existente?: boolean;
  /** Solo presente cuando estatusCarga==='error'. */
  error?: string;
}

export interface ShopifyReporteUploadResumen {
  total: number;
  creados: number;
  yaCargados: number;
  conflictos: number;
  errores: number;
}

/** Fila cruda del CSV sin Payout ID o con Payout Status=pending (parser's `pendientes.filas`)
 * — mismos campos de item + payoutId (casi siempre null) + payoutStatus. Puramente informativa,
 * nunca se persiste como ShopifyReporte (spec.md "Pending Rows Are Informational Only"). */
export interface ShopifyReportePendienteFila extends ShopifyReporteItem {
  payoutId: string | null;
  payoutStatus: string | null;
}

export interface ShopifyReportePendientes {
  filas: ShopifyReportePendienteFila[];
  total: number;
  montoNeto: number;
}

export interface ShopifyReporteUploadResultado {
  payouts: ShopifyReporteCargaItem[];
  pendientes: ShopifyReportePendientes;
  resumen: ShopifyReporteUploadResumen;
}

export interface ShopifyReporteListaResultado {
  reportes: ShopifyReporte[];
}

export interface ShopifyReporteDetalleResultado {
  reporte: ShopifyReporte;
}

export interface ShopifyReporteCandidatosResultado {
  candidatos: ShopifyCandidatoMovimiento[];
}

export interface ShopifyReporteEvaluarResultado {
  reporte: ShopifyReporte;
  candidatos: ShopifyCandidatoMovimiento[];
}

export interface ShopifyReporteResolverPayload {
  justificacion: string;
  /** El modelo solo tiene UN campo movementIdConfirmado — a lo sumo 1 elemento aquí. */
  movementIds?: string[];
}

export interface ShopifyReporteResolverResultado {
  reporte: ShopifyReporte;
  movimientos: unknown[];
}

export interface ShopifyReporteRechazarResultado {
  reporte: ShopifyReporte;
}

export interface ShopifyReporteEliminarResultado {
  reporte: ShopifyReporte;
}

export interface ShopifyReporteRestaurarResultado {
  reporte: ShopifyReporte;
}
