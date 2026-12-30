import { Component, EventEmitter, Input, OnDestroy, Output } from '@angular/core';
import { CxcConPolizas, CxcPoliza } from '../../../../core/models/conciliacion-manual.model';
import { copiarAlPortapapeles, formatearSerieFolio } from './conciliacion-manual-ui.util';

/** Datos que `conciliacion-manual-tabla.component.ts` necesita para pedir los
 *  movimientos de la póliza clickeada (BankConciliacionRealService#obtenerMovimientosPoliza). */
export interface VerMovimientosPolizaEvent {
  polizaId: number;
  serie: string | null;
  folioExterno: string | null;
}

/**
 * Conciliación Manual — Fase C (change conciliacion-manual-fase-c, 2026-12-16).
 * Presentational puro: dado un CxC ya cruzado contra Fase B
 * (poliza-busqueda-por-cxc.repository.js), muestra "contabilizada en póliza N° X
 * (folio CONTPAQ Y)" por cada póliza encontrada, o "sin póliza encontrada" si el
 * array viene vacío. Sin HTTP, sin estado propio — todo vía @Input().
 */
@Component({
  standalone: false,
  selector: 'app-conciliacion-manual-cruce-detalle',
  templateUrl: './conciliacion-manual-cruce-detalle.component.html',
  styleUrls: ['./conciliacion-manual-cruce-detalle.component.css'],
})
export class ConciliacionManualCruceDetalleComponent implements OnDestroy {
  @Input() cxc!: CxcConPolizas;
  /** "Ver movimientos de la póliza" (pedido explícito del usuario, 2026-12-30) --
   *  este componente sigue siendo presentational puro, sin HTTP propio: solo emite
   *  qué póliza se clickeó, el container decide cómo pedirla y mostrarla. */
  @Output() verMovimientos = new EventEmitter<VerMovimientosPolizaEvent>();

  /** Feedback transitorio tras copiar el UUID CFDI — null cuando no hay aviso activo. */
  copiado = false;
  /** false cuando el último intento de copiar falló (Clipboard API y fallback ambos
   *  fallaron) -- misma ventana transitoria que `copiado`, solo cambia el texto. */
  copiadoOk = true;
  private _copiadoTimeout: ReturnType<typeof setTimeout> | null = null;

  ngOnDestroy(): void {
    if (this._copiadoTimeout) clearTimeout(this._copiadoTimeout);
  }

  async copiarFolioFiscal(): Promise<void> {
    const ok = await copiarAlPortapapeles(this.cxc?.folioFiscal);

    this.copiado = true;
    this.copiadoOk = ok;
    if (this._copiadoTimeout) clearTimeout(this._copiadoTimeout);
    this._copiadoTimeout = setTimeout(() => { this.copiado = false; }, 1400);
  }

  get serieFolio(): string {
    return formatearSerieFolio(this.cxc?.serie ?? null, this.cxc?.folioExterno ?? null);
  }

  get facturado(): boolean {
    return !!this.cxc?.folioFiscal;
  }

  get sinPoliza(): boolean {
    return !this.cxc?.polizas || this.cxc.polizas.length === 0;
  }

  /** "folio de contado"/"folio de crédito" en vez de "folio CONTPAQ" a secas -- un
   *  folio pelado es ambiguo, CONTPAQ los lleva en columnas separadas. */
  etiquetaFolioContpaq(tipo: 'contado' | 'credito'): string {
    return tipo === 'contado' ? 'folio de contado' : 'folio de crédito';
  }

  clickVerMovimientos(poliza: CxcPoliza): void {
    this.verMovimientos.emit({
      polizaId: poliza.polizaId,
      serie: this.cxc?.serie ?? null,
      folioExterno: this.cxc?.folioExterno ?? null,
    });
  }
}
