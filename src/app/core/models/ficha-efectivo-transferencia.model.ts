/**
 * Fichas de efectivo ↔ Depósito en efectivo (2026-12-17): reemplazo de
 * "Transferencias entre cajas" (ver caja-transferencia.model.ts, que sigue
 * existiendo sin usarse desde el panel) — en vez de matchear contra
 * transferencias internas de Kore, matchea contra el TOTAL de cada Ficha
 * de efectivo GUARDADA (numo-backend FichaEfectivoMatch.model.js /
 * ficha-efectivo-transferencia-*.service.js).
 *
 * CORRECCIÓN 2026-12-17 (bug real reportado por el usuario en su Mongo local): el diseño
 * original matcheaba por banco (bancoIndex) contra bancos[].importe — ese campo nunca se
 * llena por el sistema (es una columna en blanco del papel impreso, se llena a mano con
 * pluma). Ahora es 1 match por FICHA completa, contra `totales.totalEntregar`; `bancos` es
 * solo informativo (lista de cuentas posibles, sin importe — el depósito real puede caer en
 * cualquiera de ellas).
 */

export type FichaEfectivoTransferenciaEstatusMatch = 'pendiente' | 'matcheada' | 'descartada' | 'descartada-manual';

/** Un banco de la ficha, sin importe (ver corrección arriba). */
export interface FichaEfectivoTransferenciaBanco {
  banco: string | null;
  numeroCuenta: string | null;
}

// Shape REAL del backend (mirror exacto de { transferencia, candidatos } de Transferencias
// entre cajas, con `match` en vez de `transferencia`) — `_id` de Mongo, NO `id`.
export interface FichaEfectivoTransferenciaMatch {
  _id: string;
  fichaEfectivoId: string;
  folio: number | null;
  anio: number | null;
  sucursal: string | null;
  centroCostoId: number | null;
  bancos: FichaEfectivoTransferenciaBanco[];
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
