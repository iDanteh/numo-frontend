/**
 * Conciliación Manual — Fase C (vista de solo lectura), change
 * conciliacion-manual-fase-c (2026-12-16). Cruza, por cada línea de una corrida de
 * Fase A (conciliacion-real.model.ts), el resultado real de Fase B
 * (poliza-busqueda-por-cxc.repository.js, numo-backend) por cada CxC vinculada.
 * Archivo separado de conciliacion-real.model.ts a propósito — este submódulo
 * consume el endpoint nuevo `GET /conciliacion-real/corridas/:runId/cruce-polizas`,
 * no los 4 endpoints ya existentes de Fase A/B.
 *
 * Alcance explícito: vista de SOLO LECTURA, con 2 excepciones puntuales (pedido explícito
 * del usuario, 2026-12-22): justificación manual de un retiro sin CxC/ficha (ver
 * `MovimientoConCxcs.justificacionManual`), y vincular/desvincular CxC/ficha/Ficha de
 * efectivo vía un modal simplificado propio (ver conciliacion-manual-vincular-modal.
 * component.ts) -- NO reusa erp-modal.component.ts (2800+ líneas, acoplado al panel de
 * Cobro y a la búsqueda en vivo contra Kore de la pantalla principal de Bancos; reusarlo
 * acá hubiera sido mucho esfuerzo y riesgo de romper esa otra pantalla). El modal nuevo
 * reusa solo los métodos ya existentes de bank.service.ts (buscarCfdis,
 * resolverCuentaPorSerieFolio, setErpIds/removeErpId, buscarFichasEfectivoCandidatas,
 * setFichaEfectivoIds/removeFichaEfectivoId, setFicha/deleteFicha) -- ninguno nuevo.
 */

import { ConciliacionRealResultadoLinea, ConciliacionRealUsuarioSnapshot } from './conciliacion-real.model';

/** CONTPAQ lleva folio de contado y de crédito en columnas separadas -- un folio
 *  pelado es ambiguo, por eso elegirFolioContpaq ahora dice también de cuál tipo es. */
export interface FolioContpaq {
  folio: number;
  tipo: 'contado' | 'credito';
}

/** Póliza de CONTPAQ encontrada para una CxC (Fase B, poliza-busqueda-por-cxc.pure.js
 *  #elegirFolioContpaq) — array vacío si no se encontró ninguna. */
export interface CxcPoliza {
  polizaId: number;
  polizaNumero: number;
  folioContpaq: FolioContpaq | null;
}

/** Una CxC vinculada a un BankMovement (snapshot de erpLinks[], backend) ya cruzada
 *  contra Fase B. */
export interface CxcConPolizas {
  /** erpLinks[].erpId real (pedido explícito del usuario, 2026-12-22) -- hace falta para
   *  poder desvincularla (bankService.removeErpId) desde el modal simplificado de esta
   *  vista; antes la proyección de solo lectura nunca lo necesitaba. */
  erpId: string | null;
  serie: string | null;
  folioExterno: string | null;
  folioFiscal: string | null;
  polizas: CxcPoliza[];
}

/** Una Ficha de efectivo vinculada a un BankMovement (snapshot de fichaEfectivoLinks[],
 *  backend) — "Fichas de efectivo ↔ Depósito en efectivo". */
export interface FichaEfectivoLink {
  /** fichaEfectivoLinks[].fichaEfectivoId real -- mismo motivo que `erpId` arriba. */
  fichaEfectivoId: string | null;
  folio: number | null;
  anio: number | null;
  sucursal: string | null;
  importe: number | null;
}

export interface MovimientoConCxcs {
  movementId: string;
  /** BankMovement.folio — "folio de NUMO", para filtrar/buscar un movimiento puntual. */
  folioNumo: string | null;
  /** BankMovement.ficha — identificado por ficha física (ticket de depósito), sin CxC.
   *  Cuando viene presente, `cxcs` está vacío: no son casos "sin resolver". */
  ficha: string | null;
  /** BankMovement.fichaEfectivoLinks — identificado por Ficha de efectivo ("Fichas de
   *  efectivo ↔ Depósito en efectivo"), vía SEPARADA de `ficha` (legacy) y de `cxcs`.
   *  Cuando viene no vacío, `cxcs` está vacío: no son casos "sin resolver". */
  fichaEfectivoLinks: FichaEfectivoLink[];
  /** BankMovement.saldoErp — lado Numo del cálculo de erpDiferencia(mov), para el
   *  modal de detalle cuando la línea está en 'diferencia'. */
  saldoErp: number | null;
  /** BankMovement.justificacionManual — nota de auditoría para un RETIRO que Fase A ya
   *  clasifica como 'conciliado' automáticamente (conciliacion-matching.pure.js, `retiro > 0`
   *  nunca mira erpLinks/ficha) pero sin ninguna CxC/ficha que lo respalde en el ERP. ÚNICA
   *  excepción de escritura de esta vista (ver comentario de cabecera del archivo) -- ver
   *  bank.service.ts#setJustificacionManual/deleteJustificacionManual. */
  justificacionManual: string | null;
  justificacionManualNombre: string | null;
  justificacionManualAt: string | null;
  /** Identificado por una fuente especial (traspaso interno / compensación-interés
   *  bancario / Netpay) que NUNCA tiene una CxC real que facturar -- para estos 3
   *  casos, `cxcs` vacío (o sin póliza) es el estado FINAL y correcto, no "sin
   *  resolver" (bug real, BBVA folio 067766, conciliacion-real.service.js backend). */
  identificadoPorFuenteEspecial: boolean;
  /** Estatus CRUDO de Numo (BankMovement.model.js#status) -- NO confundir con
   *  `resultado` de la línea (Fase A, calculado cruzando contra el estado de cuenta)
   *  ni con Fase B (pólizas CONTPAQ, ver conciliacion-manual-ui.util.ts#calcularFaseB):
   *  son 3 conceptos distintos. `null` cuando el BankMovement no trae el dato. */
  status: 'no_identificado' | 'identificado' | 'otros' | 'reclasificado' | null;
  cxcs: CxcConPolizas[];
}

export interface LineaConCruce {
  idx: number;
  resultado: ConciliacionRealResultadoLinea;
  fecha: string | null;
  concepto: string | null;
  deposito: number | null;
  retiro: number | null;
  /** Snapshot de erpDiferencia(mov) ya persistido (erp-cuadre.util.js) — null cuando
   *  no aplica (falta/fuera_mes/ambiguo/conciliado/registrado sin match de Capa A). */
  diferencia: number | null;
  movimientos: MovimientoConCxcs[];
}

/** Una línea real de poliza_movimientos (CONTPAQ) — GET
 *  /conciliacion-real/polizas/:polizaId/movimientos (2026-12-30, pedido explícito del
 *  usuario: "consultar los movimientos que tiene registrados dicha póliza", solo
 *  lectura). `esLaLineaBuscada` ya viene calculado por el backend (mismo criterio de
 *  match que poliza-busqueda-por-cxc.repository.js: serieVentaTicket-folioVentaTicket,
 *  nunca por `.serie`) -- el frontend no duplica esa lógica. */
export interface PolizaMovimientoDetalle {
  id: number;
  orden: number;
  cuenta: { codigo: string; nombre: string } | null;
  concepto: string;
  debe: number;
  haber: number;
  centroCosto: { clave: string; sucursal: string } | string | null;
  serieVentaTicket: string | null;
  folioVentaTicket: string | null;
  facturaUuid: string | null;
  esLaLineaBuscada: boolean;
}

/** Respuesta completa de GET /conciliacion-real/polizas/:polizaId/movimientos. */
export interface PolizaConMovimientosDetalle {
  polizaId: number;
  polizaNumero: number;
  tipo: string;
  fecha: string;
  estado: 'borrador' | 'contabilizada' | 'cancelada';
  movimientos: PolizaMovimientoDetalle[];
}

/** Respuesta de GET /conciliacion-real/corridas/:runId/cruce-polizas, o de
 *  GET /conciliacion-real/cruce-sin-estado-cuenta (decisión de sesión 2026-12-24,
 *  "Conciliación Manual sin estado de cuenta") -- mismo shape, `runId: null` en
 *  el segundo caso: no hay una corrida real detrás (proyección en vivo sobre
 *  BankMovement, sin pasar por ConciliacionRealRun), el frontend distingue el
 *  modo por este campo. */
export interface CruceConPolizasResponse {
  runId: string | null;
  banco: string;
  year: number;
  month: number;
  lineas: LineaConCruce[];
}

/** ConciliacionBorrador.origen (numo-backend) -- 'cron' (snapshot diario automático,
 *  8PM México) o 'manual' (botón "Guardar progreso" de esta misma pantalla). */
export type ConciliacionBorradorOrigen = 'cron' | 'manual';

/** Mismos 3 conteos que ConciliacionBorrador.resumen (backend) -- solo
 *  'registrado'/'diferencia'/'total': a diferencia de ConciliacionRealResumen, en el
 *  modo "sin estado de cuenta" ninguna línea puede ser 'conciliado' todavía (cap
 *  incondicional de obtenerCruceSinEstadoCuenta), así que esas otras categorías no
 *  aplican acá. */
export interface ConciliacionBorradorResumen {
  registrado: number;
  diferencia: number;
  total: number;
}

/** Un snapshot ya tomado para un banco+mes -- GET /conciliacion-real/snapshot-borrador.
 *  Decisión de sesión 2026-12-29: lista simple (fecha/origen/resumen), sin detalle por
 *  línea (`lineas[]` del documento no viaja acá, deliberadamente fuera de alcance). */
export interface ConciliacionBorradorSnapshot {
  dia: string;
  origen: ConciliacionBorradorOrigen;
  usuario: ConciliacionRealUsuarioSnapshot;
  resumen: ConciliacionBorradorResumen;
}
