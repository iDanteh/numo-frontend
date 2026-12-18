import { Component, EventEmitter, Input, Output } from '@angular/core';
import { LineaConCruce, MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';

/**
 * Conciliación Manual — Fase C. Modal de detalle de movimiento, abierto desde el
 * Folio NUMO de cualquier línea (no solo 'diferencia' -- pedido explícito del
 * usuario, 2026-12-16): muestra el mismo contraste que ya calcula erpDiferencia(mov)
 * en el backend (erp-cuadre.util.js) — monto del banco vs saldoErp (Numo) — útil
 * para ver por qué una línea no cuadra, pero también para consultar cualquier otro
 * movimiento. Presentational puro, sin HTTP: todo viene ya resuelto en
 * `linea`/`movimiento` (GET /cruce-polizas).
 */
@Component({
  standalone: false,
  selector: 'app-conciliacion-manual-diferencia-modal',
  templateUrl: './conciliacion-manual-diferencia-modal.component.html',
  styleUrls: ['./conciliacion-manual-diferencia-modal.component.css'],
})
export class ConciliacionManualDiferenciaModalComponent {
  @Input() linea!: LineaConCruce;
  @Input() movimiento!: MovimientoConCxcs;
  @Output() cerrar = new EventEmitter<void>();

  /** Mismo criterio que erpDiferencia(mov) en erp-cuadre.util.js: depósito si hay,
   *  si no retiro. */
  get montoBanco(): number | null {
    return this.linea.deposito ?? this.linea.retiro ?? null;
  }
}
