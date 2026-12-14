import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NumoCollectionRequestCandidato } from '../../../../core/services/numo-collection-request.service';

// numo-candidates-panel.component.ts — solicitud-cobro-numo-shopify (PR3, Phase 7.4).
// Presentacional puro: muestra los candidatos propuestos por el job/"Buscar ahora" (nunca
// auto-vinculados, spec.md "Manual confirmation only") con su badge `compartido` (el mismo
// BankMovement puede ser candidato de OTRA solicitud abierta — design.md "Candidate
// exclusivity": confirm/guardSinVinculos es el árbitro real, esto es solo informativo) y la
// diferencia contra `montoEsperado`. Nunca llama al servicio directo — delega en `confirm`.
@Component({
  standalone: false,
  selector: 'app-numo-candidates-panel',
  templateUrl: './numo-candidates-panel.component.html',
  styleUrls: ['./numo-candidates-panel.component.css'],
})
export class NumoCandidatesPanelComponent {
  @Input() candidatos: NumoCollectionRequestCandidato[] = [];
  @Input() montoEsperado = 0;
  /** Deshabilita el botón "Confirmar" mientras una acción (confirmar/cancelar/buscar) de
   *  la solicitud dueña está en vuelo — evita doble submit contra el mismo recurso. */
  @Input() busy = false;
  /** R3-001: collections:shopify:confirm — confirmar SIEMPRE lo exige en el backend. Sin
   *  este permiso el botón debe quedar deshabilitado (con explicación) en vez de emitir y
   *  dejar que el backend responda 403. */
  @Input() canConfirm = false;
  @Output() confirmar = new EventEmitter<string>();

  onConfirmar(movementId: string): void {
    if (this.busy || !this.canConfirm) return;
    this.confirmar.emit(movementId);
  }
}
