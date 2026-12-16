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

/** Póliza de CONTPAQ encontrada para una CxC (Fase B, poliza-busqueda-por-cxc.pure.js
 *  #elegirFolioContpaq) — array vacío si no se encontró ninguna. */
export interface CxcPoliza {
  polizaId: number;
  polizaNumero: number;
  folioContpaq: number | null;
}

/** Una CxC vinculada a un BankMovement (snapshot de erpLinks[], backend) ya cruzada
 *  contra Fase B. */
export interface CxcConPolizas {
  serie: string | null;
  folioExterno: string | null;
  folioFiscal: string | null;
  polizas: CxcPoliza[];
}

export interface MovimientoConCxcs {
  movementId: string;
  cxcs: CxcConPolizas[];
}

export interface LineaConCruce {
  idx: number;
  resultado: ConciliacionRealResultadoLinea;
  fecha: string | null;
  concepto: string | null;
  deposito: number | null;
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
