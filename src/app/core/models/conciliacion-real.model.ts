/**
 * Conciliación Bancaria contra Estado de Cuenta Real (BBVA/Banamex, PDF nativo) —
 * ver numo-backend: conciliacion-real.service.js (orquestador, Fase 4),
 * conciliacion-matching.pure.js (clasificación, Capa A/B) y
 * ConciliacionRealRun.model.js (persistencia, Fase 2). Topic Engram:
 * sdd/conciliacion-bancaria-estado-cuenta-real.
 */

export type ConciliacionRealEstado =
  | 'procesando' | 'aplicada' | 'reemplazada' | 'revertida' | 'fallida';

/** Clasificación de una línea del estado de cuenta real (resultado de la Capa A/B).
 *  'registrado' (Fase A, 2026-12-15, cruce con pólizas CONTPAQ): mismo caso que
 *  'conciliado' (diferencia===0, identificado) pero al menos una CxC vinculada
 *  todavía no tiene folioFiscal — no facturado. */
export type ConciliacionRealResultadoLinea =
  | 'conciliado' | 'registrado' | 'diferencia' | 'ambiguo' | 'falta' | 'fuera_mes';

/** Las 7 pestañas del panel: las 6 categorías de línea más 'sobra' — BankMovement del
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

/** Mismas 7 categorías que las pestañas del panel — conteos para el historial. */
export interface ConciliacionRealResumen {
  conciliado: number;
  registrado: number;
  diferencia: number;
  ambiguo: number;
  falta: number;
  sobra: number;
  fueraDeMes: number;
  /** Desglose por capa de match (MATCH_LAYER) de las líneas conciliado/registrado/diferencia —
   *  opcional (corridas previas a este campo no lo traen). Ver ConciliacionRealRun.model.js
   *  (backend) / conciliacion-matching.pure.js#calcularMatching. */
  porCapa?: Record<string, number>;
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

/** Aviso de "este mismo archivo ya se subió antes" (mismo sha256, sin importar
 *  banco/mes) — solo advertencia, nunca bloquea (estado-cuenta-auditoria.service.js
 *  backend). `null` cuando el archivo es nuevo. Solo viaja en la respuesta de
 *  POST /correr, nunca se persiste en el documento de la corrida. */
export interface ConciliacionRealArchivoDuplicado {
  runId: string;
  banco: string;
  year: number;
  month: number;
  fecha: string;
}

/** Respuesta de POST /correr: la corrida recién creada + el aviso de duplicado. */
export type ConciliacionRealCorrerResponse = ConciliacionRealRun & {
  archivoDuplicado: ConciliacionRealArchivoDuplicado | null;
};
