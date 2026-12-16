import { Component, Input } from '@angular/core';
import { ConciliacionRealResultadoLinea } from '../../../../core/models/conciliacion-real.model';
import { LineaConCruce, MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';

/** Etiqueta legible por `resultado` — mismas 6 categorías de línea que
 *  conciliacion-real-panel.component.ts#TABS (Fase A, sin 'sobra': esta vista solo
 *  lista `lineas[]`, no `sobraIds`). */
const RESULTADO_LABELS: Record<ConciliacionRealResultadoLinea, string> = {
  conciliado: 'Conciliado',
  registrado: 'Registrado',
  diferencia: 'Diferencia',
  ambiguo: 'Ambiguo',
  falta: 'Falta en Numo',
  fuera_mes: 'Fuera de mes',
};

/**
 * Conciliación Manual — Fase C (change conciliacion-manual-fase-c, 2026-12-16).
 * Presentational puro: una fila por línea de la corrida (`@Input() lineas`), con el
 * `resultado` de Fase A y, expandible, el detalle de `movimientos[]`/`cxcs[]`
 * cruzados contra Fase B (vía app-conciliacion-manual-cruce-detalle).
 *
 * DESVIACIÓN de design.md: el diseño asumía reutilizar "el mismo esquema de
 * color/ícono que ya usa conciliacion-real-panel para los 5+2 estados" — verificado
 * contra el código real (conciliacion-real-panel.component.ts/.html/.css), ESE
 * esquema no existe: ahí el color/badge solo está keyado por `estado` de la CORRIDA
 * (procesando/aplicada/reemplazada/revertida/fallida, `.crp-estado-*`), no por
 * `resultado` de línea — los tabs de línea son genéricos (activo/inactivo, sin
 * color por categoría). Esta tabla define su propia paleta mínima y neutra por
 * `resultado`, sin inventar ni forzar una reutilización que no existe en el código.
 */
export type FiltroFacturado = 'todos' | 'facturado' | 'no_facturado';

@Component({
  standalone: false,
  selector: 'app-conciliacion-manual-tabla',
  templateUrl: './conciliacion-manual-tabla.component.html',
  styleUrls: ['./conciliacion-manual-tabla.component.css'],
})
export class ConciliacionManualTablaComponent {
  @Input() lineas: LineaConCruce[] = [];

  /** Filtro en memoria sobre `lineas[]` ya cargadas — sin ida al backend. */
  filtroFacturado: FiltroFacturado = 'todos';

  /** Modal de detalle de movimiento (monto banco / saldoErp / erpDiferencia),
   *  abierto desde el Folio NUMO de cualquier línea, sin importar su `resultado`
   *  (pedido explícito del usuario, 2026-12-16: "todos los folios, no solo
   *  Diferencia") — null cuando está cerrado. */
  diferenciaAbierta: { linea: LineaConCruce; movimiento: MovimientoConCxcs } | null = null;

  private _expandedIdx = new Set<number>();

  readonly RESULTADO_LABELS = RESULTADO_LABELS;

  /** Líneas sin movimientos (falta/fuera_mes) quedan fuera en cuanto se filtra por
   *  Facturado/No facturado: no tienen ningún CxC con el que coincidir. */
  get lineasFiltradas(): LineaConCruce[] {
    return this.lineas.filter((linea) => this._coincideFacturado(linea));
  }

  private _coincideFacturado(linea: LineaConCruce): boolean {
    if (this.filtroFacturado === 'todos') return true;
    const buscaFacturado = this.filtroFacturado === 'facturado';
    return linea.movimientos.some((m) => m.cxcs.some((c) => !!c.folioFiscal === buscaFacturado));
  }

  /** Cualquier folio NUMO con movimiento real (no ausente) abre el modal -- ya no
   *  se restringe a 'diferencia': el usuario también quiere consultar el detalle
   *  de líneas conciliadas/registradas/etc. */
  abrirDiferencia(linea: LineaConCruce, movimiento: MovimientoConCxcs): void {
    if (!movimiento.folioNumo) return;
    this.diferenciaAbierta = { linea, movimiento };
  }

  cerrarDiferencia(): void {
    this.diferenciaAbierta = null;
  }

  resultadoLabel(resultado: ConciliacionRealResultadoLinea): string {
    return RESULTADO_LABELS[resultado] ?? resultado;
  }

  isExpanded(idx: number): boolean {
    return this._expandedIdx.has(idx);
  }

  toggle(idx: number): void {
    if (this._expandedIdx.has(idx)) this._expandedIdx.delete(idx);
    else this._expandedIdx.add(idx);
  }

  /** Total de CxCs de una línea, sumando todos sus movimientos — para mostrar un
   *  contador sin tener que expandir la fila. */
  totalCxcs(linea: LineaConCruce): number {
    return linea.movimientos.reduce((acc, m) => acc + m.cxcs.length, 0);
  }
}
