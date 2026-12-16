import { Component, Input } from '@angular/core';
import { CxcConPolizas } from '../../../../core/models/conciliacion-manual.model';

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
export class ConciliacionManualCruceDetalleComponent {
  @Input() cxc!: CxcConPolizas;

  get serieFolio(): string {
    return [this.cxc?.serie, this.cxc?.folioExterno].filter(Boolean).join('-') || 'Sin Serie-Folio';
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
}
