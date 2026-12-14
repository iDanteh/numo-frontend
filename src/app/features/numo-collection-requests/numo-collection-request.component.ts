import { Component, OnDestroy, OnInit } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import {
  NumoCollectionRequestService, NumoCollectionRequest, NumoCollectionRequestStats, NumoCxcInput,
} from '../../core/services/numo-collection-request.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';

// numo-collection-request.component.ts — solicitud-cobro-numo-shopify (PR3, Phase 7.1).
// Container: estado + acciones (confirmar/cancelar/revisión-manual/buscar-ahora) conectadas
// al servicio; el template delega el renderizado en los presentacionales (list, candidates-
// panel) y el modal de creación — este componente nunca dibuja filas/candidatos a mano.
@Component({
  standalone: false,
  selector: 'app-numo-collection-request',
  templateUrl: './numo-collection-request.component.html',
  styleUrls: ['./numo-collection-request.component.css'],
})
export class NumoCollectionRequestComponent implements OnInit, OnDestroy {
  solicitudes: NumoCollectionRequest[] = [];
  loading = true;
  loadError: string | null = null;

  stats: NumoCollectionRequestStats | null = null;

  /** design.md "RBAC": collections:shopify:confirm ve TODA la bandeja (GET /); sin ese
   *  permiso, solo lo propio (GET /mias) — mismo criterio que collection-request.component.ts. */
  canConfirm = false;
  /** collections:shopify:write — habilita el botón "Nueva solicitud" (POST / lo exige). */
  canWrite = false;

  showCreateDialog = false;

  /** Diálogo "Agregar CxC" (PATCH /:id/cxcs) — separado del de creación, ver
   *  numo-collection-request-add-cxc-dialog.component.ts. addCxcTarget guarda CUÁL
   *  solicitud se le pasa como [solicitud] mientras el diálogo está abierto. */
  showAddCxcDialog = false;
  addCxcTarget: NumoCollectionRequest | null = null;

  /** ids con una acción en vuelo (buscar/cancelar/confirmar/revisión) — deshabilita los
   *  botones de esa fila sin bloquear el resto de la bandeja. */
  busyIds = new Set<string>();
  actionError: string | null = null;

  private destroy$ = new Subject<void>();

  constructor(
    private svc: NumoCollectionRequestService,
    public auth: AuthService,
    private toast: ToastService,
  ) {}

  ngOnInit(): void {
    this.canConfirm = this.auth.hasPermission('collections:shopify:confirm');
    this.canWrite = this.auth.hasPermission('collections:shopify:write');
    this.reload();
    this.reloadStats();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Mismo criterio de visibilidad que reload(): list() si tiene :confirm (bandeja
   *  completa), listMine() si no (solo lo propio) — no existe un GET /:id individual
   *  en el backend, así que refrescar una sola fila implica traer la lista accesible
   *  para este usuario y buscar el id adentro. */
  private fetchAccessibleList(): Observable<NumoCollectionRequest[]> {
    return this.canConfirm ? this.svc.list() : this.svc.listMine();
  }

  reload(): void {
    this.loading = true;
    this.loadError = null;
    const fetch$ = this.fetchAccessibleList();
    fetch$.pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        this.solicitudes = res;
        this.loading = false;
      },
      error: (err) => {
        this.loadError = err?.error?.error || 'No se pudieron cargar las solicitudes.';
        this.loading = false;
      },
    });
  }

  private reloadStats(): void {
    this.svc.stats().pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => this.stats = res,
      error: () => {},
    });
  }

  get currentUserId(): string | null {
    return this.auth.currentUser?.id ?? null;
  }

  // ── Crear ──────────────────────────────────────────────────────────────────
  openCreate(): void {
    this.showCreateDialog = true;
  }

  closeCreate(): void {
    this.showCreateDialog = false;
  }

  onCreated(req: NumoCollectionRequest): void {
    this.showCreateDialog = false;
    // RESILIENCE-001: una creación exitosa prueba que la conectividad funciona — si quedó
    // un loadError de una carga previa fallida, hay que limpiarlo o la fila nueva queda
    // invisible detrás del *ngIf="!loading && !loadError" del template.
    this.loadError = null;
    this.solicitudes = [req, ...this.solicitudes];
    this.reloadStats();
    this.toast.success('Solicitud creada — buscando candidatos automáticamente.');
  }

  // ── Acciones de fila ──────────────────────────────────────────────────────
  private runRowAction(id: string, action$: Observable<NumoCollectionRequest>, onError: string): void {
    this.busyIds.add(id);
    this.actionError = null;
    action$.pipe(takeUntil(this.destroy$)).subscribe({
      next: (actualizada) => {
        this.busyIds.delete(id);
        this.solicitudes = this.solicitudes.map(s => (s._id === id ? actualizada : s));
      },
      error: (err) => {
        this.busyIds.delete(id);
        const mensaje = err?.error?.error || onError;
        this.actionError = mensaje;
        this.toast.error(mensaje);
      },
    });
  }

  buscarAhora(id: string): void {
    this.runRowAction(id, this.svc.buscarAhora(id), 'No se pudo buscar candidatos para esta solicitud.');
  }

  cancelar(id: string): void {
    this.runRowAction(id, this.svc.cancelar(id), 'No se pudo cancelar esta solicitud.');
  }

  confirmar(payload: { id: string; movementId: string }): void {
    this.runRowAction(payload.id, this.svc.confirmar(payload.id, payload.movementId), 'No se pudo confirmar esta solicitud.');
  }

  toggleRevisionManual(req: NumoCollectionRequest): void {
    const nuevoValor = !req.revisionManual.activo;
    this.runRowAction(req._id, this.svc.setRevisionManual(req._id, nuevoValor), 'No se pudo actualizar la revisión manual.');
  }

  // ── Agregar CxC a una solicitud existente ────────────────────────────────────
  openAddCxc(s: NumoCollectionRequest): void {
    this.addCxcTarget = s;
    this.showAddCxcDialog = true;
  }

  closeAddCxc(): void {
    this.showAddCxcDialog = false;
    this.addCxcTarget = null;
  }

  /** El diálogo solo emite el array de CxC nuevas (nunca llama al servicio él mismo) —
   *  este método hace el PATCH real y, al resolver, reemplaza SOLO esa fila con la
   *  solicitud actualizada y recarga stats() (status puede migrar 'candidatos' ->
   *  'buscando', lo que mueve los contadores). Reusa busyIds igual que el resto de
   *  acciones de fila, en vez de un flag de "guardando" propio del diálogo. */
  onCxcsAgregadas(cxcs: NumoCxcInput[]): void {
    const target = this.addCxcTarget;
    if (!target) return;
    const id = target._id;
    this.busyIds.add(id);
    this.actionError = null;
    this.svc.agregarCxcs(id, cxcs).pipe(takeUntil(this.destroy$)).subscribe({
      next: (actualizada) => {
        this.busyIds.delete(id);
        this.solicitudes = this.solicitudes.map(s => (s._id === id ? actualizada : s));
        this.reloadStats();
        this.closeAddCxc();
        this.toast.success('CxC agregada(s) a la solicitud.');
      },
      error: (err) => {
        this.busyIds.delete(id);
        const mensaje = err?.error?.error || 'No se pudieron agregar las CxC a la solicitud.';
        this.actionError = mensaje;
        this.toast.error(mensaje);
        // RESILIENCE-002 (corrección post-revisión 4R): el PATCH puede haber fallado
        // DESPUÉS de aplicarse en el backend (timeout de red, o el 409 "cambió de
        // estado"/"ya está en esta misma solicitud") — si solo mostramos el toast, la
        // fila se queda con el estado viejo sin que el usuario sepa si realmente se
        // aplicó. No hay GET /:id individual, así que reusamos la misma lista accesible
        // de reload() y, si la solicitud sigue ahí, reemplazamos la fila con el dato
        // fresco. Si ya no aparece (la borraron/cambió de dueño), la dejamos como
        // estaba — el toast de error ya es suficiente, no bloqueamos la UI por eso.
        this.fetchAccessibleList().pipe(takeUntil(this.destroy$)).subscribe({
          next: (lista) => {
            const fresca = lista.find(s => s._id === id);
            if (fresca) {
              this.solicitudes = this.solicitudes.map(s => (s._id === id ? fresca : s));
            }
          },
          error: () => {},
        });
      },
    });
  }
}
