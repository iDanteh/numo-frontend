/**
 * Conciliación Manual — helpers puros de presentación (rediseño 2026-12-18),
 * compartidos entre conciliacion-manual-tabla, conciliacion-manual.component y
 * conciliacion-manual-diferencia-modal. Sin HTTP, sin estado — solo deriva de los
 * datos ya reales (`LineaConCruce`/`CxcConPolizas`) categorías puramente visuales
 * que el backend no expone como tales.
 */

import { ConciliacionRealResultadoLinea } from '../../../../core/models/conciliacion-real.model';
import { CxcPoliza, LineaConCruce } from '../../../../core/models/conciliacion-manual.model';
import { DiferenciaUmbral } from '../../../../core/services/diferencia-umbral.service';

/** Agrupa las 6 categorías reales de `resultado` en los 3 baldes de la franja de
 *  métricas (Fase A): el balde es solo para el resumen, la tabla/los filtros
 *  siguen operando sobre las 6 categorías reales, sin perder granularidad. */
export type FaseAGrupoUi = 'conciliado' | 'pendiente' | 'sin_conciliar';

export const FASE_A_GRUPO: Record<ConciliacionRealResultadoLinea, FaseAGrupoUi> = {
  conciliado: 'conciliado',
  registrado: 'pendiente',
  diferencia: 'pendiente',
  ambiguo: 'pendiente',
  falta: 'sin_conciliar',
  fuera_mes: 'sin_conciliar',
};

/** Estado visual de Fase B (columna CONTPAQ) por línea — derivado de
 *  `movimientos[].cxcs[].polizas[]`, no de un campo nuevo del backend.
 *  'diferencia' manda sobre el resto (el descuadre de importe es la alerta
 *  principal, independiente de si ya hay póliza encontrada). */
export type FaseBEstadoUi = 'contabilizada' | 'en_espera' | 'sin_poliza' | 'diferencia' | 'no_aplica';

/** Los 4 estados que `calcularFaseBReal` puede devolver -- subconjunto de
 *  `FaseBEstadoUi` sin 'diferencia' (ese nunca sale de la lógica real, solo lo agrega
 *  el override de `calcularFaseB` cuando `resultado==='diferencia'`). Es el tipo del
 *  filtro "Fase B" (conciliacion-manual-tabla.component.ts), que necesita el estado
 *  REAL sin importar la pestaña de Fase A activa. */
export type FaseBEstadoRealUi = Exclude<FaseBEstadoUi, 'diferencia'>;

export interface FaseBResumenUi {
  estado: FaseBEstadoUi;
  poliza: CxcPoliza | null;
  totalPolizas: number;
}

export const FASE_B_LABELS_UI: Record<FaseBEstadoUi, string> = {
  contabilizada: 'Contabilizada',
  en_espera: 'En espera',
  sin_poliza: 'Sin póliza',
  diferencia: 'Diferencia',
  no_aplica: 'No aplica',
};

/** Las 4 claves de `FaseBEstadoRealUi`, en el orden del dropdown del filtro "Fase B"
 *  (pedido explícito del usuario, 2026-12-30) -- mismo criterio que `resultadoKeys`
 *  del componente para el filtro de Fase A. */
export const FASE_B_REAL_KEYS: FaseBEstadoRealUi[] = ['contabilizada', 'en_espera', 'sin_poliza', 'no_aplica'];

/** Estado REAL de Fase B, ignorando a propósito `resultado==='diferencia'` -- a
 *  diferencia de `calcularFaseB` (pensado para el badge visual de la columna, donde
 *  el descuadre de importe manda sobre todo), esto es lo que usa el filtro "Fase B"
 *  (bug real corregido 2026-12-30: reusar el badge visual como filtro ocultaba
 *  líneas 'diferencia' con póliza real encontrada, ver `tienePolizaEncontrada`). */
export function calcularFaseBReal(linea: LineaConCruce): FaseBResumenUi {
  if (linea.movimientos.length === 0) {
    return { estado: 'no_aplica', poliza: null, totalPolizas: 0 };
  }

  // Identificado por una fuente especial (traspaso interno / compensación-interés
  // bancario / Netpay) que NUNCA tiene una CxC real que facturar -- para estos 3
  // casos, "sin CxC" o "CxC sin póliza" es el estado FINAL, no "en espera" de
  // facturación (bug real, mismo síntoma que el backend: conciliacion-real.service.js
  // #obtenerCruceConPolizas). Cubre tanto traspaso/compensación (cero cxcs) como
  // Netpay (cxcs con erpLink sintético pero sin pólizas) en un solo lugar.
  const tieneCasoEspecial = linea.movimientos.some((m) => m.identificadoPorFuenteEspecial);
  if (tieneCasoEspecial) {
    return { estado: 'no_aplica', poliza: null, totalPolizas: 0 };
  }

  const cxcs = linea.movimientos.flatMap((m) => m.cxcs);
  if (cxcs.length === 0) {
    const tieneFicha = linea.movimientos.some((m) => !!m.ficha);
    return { estado: tieneFicha ? 'no_aplica' : 'en_espera', poliza: null, totalPolizas: 0 };
  }

  const polizas = cxcs.flatMap((c) => c.polizas);
  const todasConPoliza = cxcs.every((c) => c.polizas.length > 0);
  if (todasConPoliza) {
    return { estado: 'contabilizada', poliza: polizas[0] ?? null, totalPolizas: polizas.length };
  }

  const ningunaConPoliza = cxcs.every((c) => c.polizas.length === 0);
  if (ningunaConPoliza) {
    return { estado: 'sin_poliza', poliza: null, totalPolizas: 0 };
  }

  // Mezcla: algunas CxC de la línea ya tienen póliza y otras no -- todavía pendiente
  // de completarse, mismo criterio que el "baja a registrado" del backend.
  return { estado: 'en_espera', poliza: polizas[0] ?? null, totalPolizas: polizas.length };
}

/** 'diferencia' manda sobre el resto (el descuadre de importe es la alerta
 *  principal, independiente de si ya hay póliza encontrada) -- SOLO para el badge
 *  visual de la columna. Para filtrar por el estado real, usar `calcularFaseBReal`. */
export function calcularFaseB(linea: LineaConCruce): FaseBResumenUi {
  if (linea.resultado === 'diferencia') {
    return { estado: 'diferencia', poliza: null, totalPolizas: 0 };
  }
  return calcularFaseBReal(linea);
}

/** "Con póliza" (filtro de conciliacion-manual-tabla.component.ts) -- construido
 *  sobre `calcularFaseBReal`, NO `calcularFaseB`: ese último prioriza
 *  `resultado==='diferencia'` para el badge visual (ver su docstring) y por diseño
 *  SIEMPRE devuelve 'diferencia' para una línea de la pestaña Diferencia, sin importar
 *  si ya tiene póliza encontrada. Bug real reportado (2026-12-30): el filtro "Con
 *  póliza" reusaba ese `estado`, así que en la pestaña Diferencia NUNCA mostraba
 *  nada, aunque la línea sí tuviera "Contabilizada en póliza N° X" en su detalle de CxC. */
export function tienePolizaEncontrada(linea: LineaConCruce): boolean {
  return calcularFaseBReal(linea).estado === 'contabilizada';
}

/** "serie-folio" de una CxC -- ambos campos son `nullable` (ver CxcConPolizas), así
 *  que no basta con un `join('-')` ingenuo: con `serie: null` eso deja un guión
 *  huérfano ("-123") y con ambos null un simple "-" en vez de un fallback legible.
 *  Única fuente de verdad, compartida entre cruce-detalle y el modal de diferencia
 *  (antes duplicada e inconsistente entre ambos). */
export function formatearSerieFolio(serie: string | null, folioExterno: string | null): string {
  return [serie, folioExterno].filter(Boolean).join('-') || 'Sin Serie-Folio';
}

/** Copia al portapapeles con el patrón pedido: Clipboard API moderna primero,
 *  `execCommand('copy')` como fallback para contextos sin HTTPS/permiso. */
export async function copiarAlPortapapeles(texto: string | null | undefined): Promise<boolean> {
  if (!texto) return false;

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // cae al fallback de abajo
  }

  try {
    const area = document.createElement('textarea');
    area.value = texto;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/** Cubeta implícita: toda línea 'diferencia' que no cae en ningún umbral configurado
 *  -- nunca se crea como DiferenciaUmbral, siempre existe (ver DiferenciaUmbral.model.js). */
export const UMBRAL_LOS_DEMAS = 'Los demás';

/** Clasifica una línea 'diferencia' en el PRIMER umbral (de menor a mayor
 *  limiteSuperior) cuyo límite supere |diferencia|; si ninguno aplica, cae en
 *  UMBRAL_LOS_DEMAS. Se reordena acá a propósito (defensivo): no asume que
 *  `umbrales` ya venga ordenado, aunque listarUmbrales() (backend) también ordena. */
export function clasificarPorUmbral(diferencia: number, umbrales: DiferenciaUmbral[]): string {
  const absoluta = Math.abs(diferencia);
  const ordenados = [...umbrales].sort((a, b) => a.limiteSuperior - b.limiteSuperior);
  const umbral = ordenados.find(u => u.limiteSuperior > absoluta);
  return umbral ? umbral.nombre : UMBRAL_LOS_DEMAS;
}
