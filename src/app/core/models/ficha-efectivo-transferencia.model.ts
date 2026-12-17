/**
 * Fichas de efectivo ↔ Depósito en efectivo (2026-12-17): reemplazo de
 * "Transferencias entre cajas" (ver caja-transferencia.model.ts, que sigue
 * existiendo sin usarse desde el panel) — en vez de matchear contra
 * transferencias internas de Kore, matchea contra los bancos de cada Ficha
 * de efectivo GUARDADA (numo-backend FichaEfectivoBancoMatch.model.js /
 * ficha-efectivo-transferencia-*.service.js).
 */

export type FichaEfectivoTransferenciaEstatusMatch = 'pendiente' | 'matcheada' | 'descartada' | 'descartada-manual';

// Shape REAL del backend (mirror exacto de { transferencia, candidatos } de Transferencias
// entre cajas, con `match` en vez de `transferencia`) — `_id` de Mongo, NO `id`.
export interface FichaEfectivoTransferenciaMatch {
  _id: string;
  fichaEfectivoId: string;
  bancoIndex: number;
  folio: number | null;
  anio: number | null;
  sucursal: string | null;
  centroCostoId: number | null;
  banco: string | null;
  numeroCuenta: string | null;
  importe: number;
  fechaFin: string | null;
  estatusMatch: FichaEfectivoTransferenciaEstatusMatch;
  createdAt: string;
  updatedAt: string;
}

/** Shape reducido del BankMovement candidato — tal cual lo arma buscarCandidatos(). */
export interface FichaEfectivoTransferenciaCandidatoMovimiento {
  _id: string;
  banco: string;
  fecha: string;
  concepto: string | null;
  deposito: number | null;
  categoria: string | null;
  numeroAutorizacion: string | null;
}

export interface FichaEfectivoTransferenciaPendiente {
  match: FichaEfectivoTransferenciaMatch;
  // Uno o más grupos candidatos — cada grupo tiene 1 movimiento (match 1:1 exacto,
  // mismo criterio que transferencias entre cajas); puede haber más de un grupo si
  // 2+ depósitos empatan en monto (ambigüedad real, la resuelve un humano).
  candidatos: FichaEfectivoTransferenciaCandidatoMovimiento[][];
}

export interface FichaEfectivoTransferenciaBandeja {
  pendientes: FichaEfectivoTransferenciaPendiente[];
}
