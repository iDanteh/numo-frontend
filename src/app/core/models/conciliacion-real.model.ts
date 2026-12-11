/**
 * Conciliación Bancaria contra Estado de Cuenta Real (BBVA/Banamex, PDF nativo) —
 * ver numo-backend: conciliacion-real.service.js (orquestador, Fase 4),
 * conciliacion-matching.pure.js (clasificación, Capa A/B) y
 * ConciliacionRealRun.model.js (persistencia, Fase 2). Topic Engram:
 * sdd/conciliacion-bancaria-estado-cuenta-real.
 */

export type ConciliacionRealEstado =
  | 'procesando' | 'aplicada' | 'reemplazada' | 'revertida' | 'fallida';

/** Clasificación de una línea del estado de cuenta real (resultado de la Capa A/B). */
export type ConciliacionRealResultadoLinea =
  | 'conciliado' | 'diferencia' | 'ambiguo' | 'falta' | 'fuera_mes';

/** Las 6 pestañas del panel: las 5 categorías de línea más 'sobra' — BankMovement del
 *  banco+mes que ninguna línea del estado de cuenta real reclamó ("extra en Numo"),
 *  que vive en `sobraIds`, no en `lineas[]` (no viene del archivo subido). */
export type ConciliacionRealTab = ConciliacionRealResultadoLinea | 'sobra';

export interface ConciliacionRealLinea {
  idx: number;
  fecha: string | null;
  concepto: string | null;
  deposito: number | null;
  retiro: number | null;
  saldo: number | null;
  numeroAutorizacion: string | null;
  referenciaNumerica: string | null;
  resultado: ConciliacionRealResultadoLinea;
  movementIds: string[];
  capa: string | null;
  diferencia: number | null;
}

/** Mismas 6 categorías que las pestañas del panel — conteos para el historial. */
export interface ConciliacionRealResumen {
  conciliado: number;
  diferencia: number;
  ambiguo: number;
  falta: number;
  sobra: number;
  fueraDeMes: number;
}

export interface ConciliacionRealUsuarioSnapshot {
  userId: string | null;
  nombre: string | null;
}

export interface ConciliacionRealArchivo {
  nombre: string | null;
  sha256: string | null;
}

export interface ConciliacionRealRecuperacionCarreraCron {
  at: string | null;
  nota: string | null;
}

/** Shape completo de una corrida — respuesta de POST /correr y GET /corridas/:runId. */
export interface ConciliacionRealRun {
  runId: string;
  banco: string;
  year: number;
  month: number;
  archivo: ConciliacionRealArchivo;
  usuario: ConciliacionRealUsuarioSnapshot;
  estado: ConciliacionRealEstado;
  error: string | null;
  recuperacionCarreraCron: ConciliacionRealRecuperacionCarreraCron | null;
  resumen: ConciliacionRealResumen;
  lineas: ConciliacionRealLinea[];
  sobraIds: string[];
  revertidaPor: ConciliacionRealUsuarioSnapshot | null;
  revertidaEn: string | null;
  createdAt: string;
  updatedAt: string;
}

/** GET /corridas (historial banco+year+month) — mismo doc sin `lineas`/`sobraIds`
 *  (`.select('-lineas -sobraIds')` en listarCorridas(), backend). */
export type ConciliacionRealRunListItem = Omit<ConciliacionRealRun, 'lineas' | 'sobraIds'>;
