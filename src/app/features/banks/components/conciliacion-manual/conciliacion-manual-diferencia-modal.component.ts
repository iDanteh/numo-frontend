import { Component, EventEmitter, HostListener, Input, OnDestroy, Output } from '@angular/core';
import { FolioContpaq, LineaConCruce, MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';
import { copiarAlPortapapeles, formatearSerieFolio } from './conciliacion-manual-ui.util';

/** Etiqueta + clase CSS de `MovimientoConCxcs.status` (BankMovement.model.js#status)
 *  -- dato CRUDO de Numo, distinto de `resultado` (Fase A)/Fase B (ver comentario del
 *  campo en conciliacion-manual.model.ts). `null` -> 'N/D' + gris neutro (BankMovement
 *  sin el dato, no un 5to status real ni una alarma). Un solo mapa {label, clase} en
 *  vez de 2 separados: los 4 valores reales SIEMPRE tienen ambos, no hay forma de que
 *  diverjan en silencio. */
const STATUS_INFO: Record<'no_identificado' | 'identificado' | 'otros' | 'reclasificado', { label: string; clase: string }> = {
  no_identificado: { label: 'No identificado', clase: 'cmdm-status--no-identificado' },
  identificado:    { label: 'Identificado',    clase: 'cmdm-status--identificado' },
  otros:           { label: 'Otros',           clase: 'cmdm-status--otros' },
  reclasificado:   { label: 'Reclasificado',   clase: 'cmdm-status--reclasificado' },
};
const STATUS_CLASE_ND = 'cmdm-status--nd';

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
   *  "Cuadrado" ni "Con diferencia" -- ver `comparacion`.
   *
   *  Bug real corregido: con `resultado === 'diferencia'`, `diferencia == null`
   *  NO es lo mismo que `diferencia === 0`. `erpDiferencia()` (backend,
   *  erp-cuadre.util.js) devuelve `null` a propósito cuando no hay `saldoErp`/vínculo
   *  con el que comparar (p. ej. un movimiento sin ningún CxC ni ficha, `status:
   *  'no_identificado'`, que `_clasificarCandidato` cae por default en 'diferencia'
   *  sin haber calculado nada) -- eso es "no se pudo calcular", no "da exactamente
   *  cero". Tratarlo como 'cuadrado' afirmaba un "Cuadrado" sin evidencia real. */
  get comparacion(): 'cuadrado' | 'diferencia' | 'sin_comparacion' {
    if (this.linea.resultado === 'diferencia') {
      if (this.linea.diferencia == null) return 'sin_comparacion';
      return this.linea.diferencia === 0 ? 'cuadrado' : 'diferencia';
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

  etiquetaStatus(status: MovimientoConCxcs['status']): string {
    return status ? STATUS_INFO[status].label : 'N/D';
  }

  /** Clase del badge de color por valor de `status` (reusa la paleta ya existente en
   *  este mismo archivo CSS: `.cmdm-cxc-facturado--si/--no`, `.cmdm-col--neutral`). */
  claseStatus(status: MovimientoConCxcs['status']): string {
    return status ? STATUS_INFO[status].clase : STATUS_CLASE_ND;
  }

  async copiar(texto: string | null | undefined, key: string): Promise<void> {
    const ok = await copiarAlPortapapeles(texto);

    this.copiadoKey = key;
    this.copiadoOk = ok;
    if (this._copiadoTimeout) clearTimeout(this._copiadoTimeout);
    this._copiadoTimeout = setTimeout(() => { this.copiadoKey = null; }, 1400);
  }
}
