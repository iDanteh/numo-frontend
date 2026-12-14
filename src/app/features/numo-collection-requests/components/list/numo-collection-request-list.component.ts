import { Component, EventEmitter, Input, Output } from '@angular/core';
import { NumoCollectionRequest } from '../../../../core/services/numo-collection-request.service';

// numo-collection-request-list.component.ts — solicitud-cobro-numo-shopify (PR3, Phase 7.2).
// Presentacional puro: tabla de la bandeja, una fila por NumoCollectionRequest con su panel
// de candidatos embebido (Phase 7.4). Nunca llama al servicio directo — cada acción se
// emite hacia el container (Phase 7.1), que decide permisos/estado y hace la llamada real.
@Component({
  standalone: false,
  selector: 'app-numo-collection-request-list',
  templateUrl: './numo-collection-request-list.component.html',
  styleUrls: ['./numo-collection-request-list.component.css'],
})
export class NumoCollectionRequestListComponent {
  @Input() solicitudes: NumoCollectionRequest[] = [];
  /** collections:shopify:confirm — habilita confirmar/apagar revisionManual/cancelar cualquiera. */
  @Input() canConfirm = false;
  /** collections:shopify:write — habilita prender revisionManual/cancelar la propia. */
  @Input() canWrite = false;
  @Input() currentUserId: string | null = null;
  /** ids con una acción (buscar/cancelar/confirmar/revision-manual) en vuelo. */
  @Input() busyIds: ReadonlySet<string> = new Set();

  @Output() buscarAhora = new EventEmitter<string>();
  @Output() cancelar = new EventEmitter<string>();
  @Output() toggleRevisionManual = new EventEmitter<NumoCollectionRequest>();
  @Output() confirmar = new EventEmitter<{ id: string; movementId: string }>();
  /** Emite la solicitud completa (no solo el id) — el container la pasa tal cual como
   *  [solicitud] al diálogo "Agregar CxC" para mostrar el contexto de solo-lectura. */
  @Output() agregarCxc = new EventEmitter<NumoCollectionRequest>();

  isBusy(s: NumoCollectionRequest): boolean {
    return this.busyIds.has(s._id);
  }

  esPropia(s: NumoCollectionRequest): boolean {
    return !!this.currentUserId && s.solicitante.userId === this.currentUserId;
  }

  /** Spec.md "Creator cancels own pending request": el dueño (sin collections:shopify:confirm)
   *  solo cancela la propia; collections:shopify:confirm cancela cualquiera. Nunca cancelable
   *  desde 'conciliada'. */
  puedeCancelar(s: NumoCollectionRequest): boolean {
    if (s.status === 'conciliada' || s.status === 'cancelada') return false;
    return this.canConfirm || (this.canWrite && this.esPropia(s));
  }

  /** Spec.md "Store role can set but not clear the flag": prender siempre que sea propia (o
   *  cualquiera con confirm); apagar SOLO con collections:shopify:confirm. */
  puedeCambiarRevision(s: NumoCollectionRequest): boolean {
    if (s.status === 'conciliada' || s.status === 'cancelada') return false;
    if (this.canConfirm) return true;
    if (s.revisionManual.activo) return false; // apagar requiere confirm
    return this.canWrite && this.esPropia(s);
  }

  /** Backend contract (PATCH /:id/cxcs): solo válido en 'buscando'/'candidatos'. Mismo
   *  criterio de ownership-o-permiso que puedeCancelar(), pero con un gate de status
   *  propio (puedeCancelar() también permite 'confirmando', que acá NO aplica). */
  puedeAgregarCxc(s: NumoCollectionRequest): boolean {
    if (s.status !== 'buscando' && s.status !== 'candidatos') return false;
    return this.canConfirm || (this.canWrite && this.esPropia(s));
  }

  folioLabel(c: { serie: string | null; folioExterno: string | null; erpId: string }): string {
    return c.serie && c.folioExterno ? `${c.serie}-${c.folioExterno}` : (c.folioExterno || c.erpId);
  }

  montoVentaTotal(s: NumoCollectionRequest): number {
    return s.cxcs.reduce((acc, c) => acc + (c.montoVenta ?? 0), 0);
  }

  onBuscarAhora(s: NumoCollectionRequest): void {
    if (this.isBusy(s)) return;
    this.buscarAhora.emit(s._id);
  }

  onCancelar(s: NumoCollectionRequest): void {
    if (this.isBusy(s) || !this.puedeCancelar(s)) return;
    this.cancelar.emit(s._id);
  }

  onToggleRevisionManual(s: NumoCollectionRequest): void {
    if (this.isBusy(s) || !this.puedeCambiarRevision(s)) return;
    this.toggleRevisionManual.emit(s);
  }

  onConfirmar(s: NumoCollectionRequest, movementId: string): void {
    if (this.isBusy(s)) return;
    this.confirmar.emit({ id: s._id, movementId });
  }

  onAgregarCxc(s: NumoCollectionRequest): void {
    if (this.isBusy(s) || !this.puedeAgregarCxc(s)) return;
    this.agregarCxc.emit(s);
  }
}
