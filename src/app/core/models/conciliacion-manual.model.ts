/**
 * Conciliación Manual — Fase C (vista de solo lectura), change
 * conciliacion-manual-fase-c (2026-12-16). Cruza, por cada línea de una corrida de
 * Fase A (conciliacion-real.model.ts), el resultado real de Fase B
 * (poliza-busqueda-por-cxc.repository.js, numo-backend) por cada CxC vinculada.
 * Archivo separado de conciliacion-real.model.ts a propósito — este submódulo
 * consume el endpoint nuevo `GET /conciliacion-real/corridas/:runId/cruce-polizas`,
 * no los 4 endpoints ya existentes de Fase A/B.
 *
 * Alcance explícito: vista de SOLO LECTURA — ningún campo/acción de escritura.
 */

import { ConciliacionRealResultadoLinea } from './conciliacion-real.model';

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
  serie: string | null;
  folioExterno: string | null;
  folioFiscal: string | null;
  polizas: CxcPoliza[];
}

/** Una Ficha de efectivo vinculada a un BankMovement (snapshot de fichaEfectivoLinks[],
 *  backend) — "Fichas de efectivo ↔ Depósito en efectivo". */
export interface FichaEfectivoLink {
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

/** Respuesta de GET /conciliacion-real/corridas/:runId/cruce-polizas. */
export interface CruceConPolizasResponse {
  runId: string;
  banco: string;
  year: number;
  month: number;
  lineas: LineaConCruce[];
}
