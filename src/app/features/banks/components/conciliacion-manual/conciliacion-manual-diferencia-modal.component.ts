import { Component, EventEmitter, HostListener, Input, OnDestroy, Output } from '@angular/core';
import { FolioContpaq, LineaConCruce, MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';
import { copiarAlPortapapeles, formatearSerieFolio } from './conciliacion-manual-ui.util';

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
export class ConciliacionManualDiferenciaModalComponent implements OnDestroy {
  @Input() linea!: LineaConCruce;
  @Input() movimiento!: MovimientoConCxcs;
  @Output() cerrar = new EventEmitter<void>();

  copiadoKey: string | null = null;
  /** false cuando el último intento de copiar `copiadoKey` falló -- misma ventana
   *  transitoria que `copiadoKey`, solo cambia el texto mostrado. */
  copiadoOk = true;
  private _copiadoTimeout: ReturnType<typeof setTimeout> | null = null;

  ngOnDestroy(): void {
    if (this._copiadoTimeout) clearTimeout(this._copiadoTimeout);
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    this.cerrar.emit();
  }

  /** Mismo criterio que erpDiferencia(mov) en erp-cuadre.util.js: depósito si hay,
   *  si no retiro. */
  get montoBanco(): number | null {
    return this.linea.deposito ?? this.linea.retiro ?? null;
  }

  /** `linea.diferencia` solo viene persistida para líneas 'diferencia' (ver
   *  LineaConCruce#diferencia) -- para el resto de los `resultado` ese campo es
   *  SIEMPRE null, así que no alcanza para afirmar "Cuadrado": se compara
   *  directamente monto del banco vs. `movimiento.saldoErp` (cuando ese dato real
   *  está presente). Si no hay evidencia real para comparar, no se afirma ni
   *  "Cuadrado" ni "Con diferencia" -- ver `comparacion`. */
  get comparacion(): 'cuadrado' | 'diferencia' | 'sin_comparacion' {
    if (this.linea.resultado === 'diferencia') {
      return this.linea.diferencia == null || this.linea.diferencia === 0 ? 'cuadrado' : 'diferencia';
    }

    const banco = this.montoBanco;
    const erp = this.movimiento.saldoErp;
    if (banco == null || erp == null) return 'sin_comparacion';

    const delta = Math.round((banco - erp) * 100) / 100;
    return delta === 0 ? 'cuadrado' : 'diferencia';
  }

  get cuadrado(): boolean {
    return this.comparacion === 'cuadrado';
  }

  get sinComparacion(): boolean {
    return this.comparacion === 'sin_comparacion';
  }

  /** Mismo helper compartido que conciliacion-manual-cruce-detalle.component.ts#serieFolio
   *  -- ver conciliacion-manual-ui.util.ts#formatearSerieFolio. */
  serieFolio(cxc: { serie: string | null; folioExterno: string | null }): string {
    return formatearSerieFolio(cxc.serie, cxc.folioExterno);
  }

  /** "folio de contado"/"folio de crédito" -- mismo criterio que
   *  conciliacion-manual-cruce-detalle.component.ts#etiquetaFolioContpaq (duplicado
   *  mínimo a propósito: este modal no depende de ese componente hijo para no atar
   *  su spec aislado a NO_ERRORS_SCHEMA/declaración extra). */
  etiquetaFolioContpaq(folioContpaq: FolioContpaq): string {
    return folioContpaq.tipo === 'contado' ? 'folio de contado' : 'folio de crédito';
  }

  async copiar(texto: string | null | undefined, key: string): Promise<void> {
    const ok = await copiarAlPortapapeles(texto);

    this.copiadoKey = key;
    this.copiadoOk = ok;
    if (this._copiadoTimeout) clearTimeout(this._copiadoTimeout);
    this._copiadoTimeout = setTimeout(() => { this.copiadoKey = null; }, 1400);
  }
}
