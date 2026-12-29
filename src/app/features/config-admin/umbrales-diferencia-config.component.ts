import { Component, OnInit } from '@angular/core';
import { DiferenciaUmbralService, DiferenciaUmbral } from '../../core/services/diferencia-umbral.service';
import { ToastService } from '../../core/services/toast.service';

/**
 * Umbrales de la pestaña Diferencia de Conciliación Manual (Central de configuración
 * › Bancos, sesión 2026-12-29, Tarea 4): lista + alta + baja de {nombre, limiteSuperior}.
 * Una línea 'diferencia' cae en el PRIMER umbral (de menor a mayor limiteSuperior)
 * cuyo límite supere |diferencia|; lo que no entra en ninguno va a "Los demás"
 * (cubeta implícita, nunca se crea acá) — ver conciliacion-manual-ui.util.ts#clasificarPorUmbral.
 * Mismo patrón visual/estructural que alertas-efectivo-config.component.ts.
 */
@Component({
  selector: 'app-umbrales-diferencia-config',
  standalone: false,
  template: `
    <header class="ud-head">
      <div class="ud-head__icono" aria-hidden="true">⚖</div>
      <div>
        <h2 class="ud-head__titulo">Umbrales de diferencia</h2>
        <p class="ud-head__texto">
          Define las "cubetas" de la pestaña <b>Diferencia</b> en Conciliación Manual. Cada línea cae en el primer
          umbral (de menor a mayor) cuyo límite supere el valor absoluto de su diferencia; lo que no entra en
          ninguno va a <b>Los demás</b>.
        </p>
      </div>
    </header>

    <div *ngIf="cargando" class="ud-cargando">Cargando umbrales…</div>

    <ng-container *ngIf="!cargando">
      <div class="ud-lista" *ngIf="umbrales.length; else sinUmbrales">
        <div class="ud-fila" *ngFor="let u of umbralesOrdenados">
          <span class="ud-fila__nombre">{{ u.nombre }}</span>
          <span class="ud-fila__limite">&lt; {{ u.limiteSuperior | number:'1.2-2' }}</span>
          <button type="button" class="ud-btn ud-btn--icono" [disabled]="eliminando === u._id"
                  (click)="eliminar(u)" aria-label="Eliminar umbral" title="Eliminar">
            {{ eliminando === u._id ? '…' : '✕' }}
          </button>
        </div>
      </div>
      <ng-template #sinUmbrales>
        <p class="ud-vacio">Sin umbrales todavía: toda línea con diferencia cae en "Los demás".</p>
      </ng-template>

      <form class="ud-form" (ngSubmit)="crear()">
        <input class="ud-form__nombre" name="nombre" [(ngModel)]="nombre" placeholder="Nombre (p. ej. Centavos)" maxlength="60">
        <input class="ud-form__limite" name="limite" type="number" min="0.01" step="0.01"
               [(ngModel)]="limiteSuperior" placeholder="Límite superior">
        <button type="submit" class="ud-btn ud-btn--primario" [disabled]="guardando">
          {{ guardando ? 'Agregando…' : '+ Agregar' }}
        </button>
      </form>
    </ng-container>
  `,
  styles: [`
    :host { display: block; max-width: 640px; margin-top: 24px; padding-top: 20px; border-top: 1px solid #e5e7eb; }
    .ud-head { display: flex; gap: 14px; align-items: flex-start; margin-bottom: 14px; }
    .ud-head__icono { flex: 0 0 38px; height: 38px; border-radius: 10px; display: grid; place-items: center; font-size: 17px;
      color: #fff; background: linear-gradient(135deg, #1e40af, #3b82f6); box-shadow: 0 4px 10px rgba(30, 64, 175, .25); }
    .ud-head__titulo { margin: 0; font-size: 1.05rem; font-weight: 700; color: #0f172a; }
    .ud-head__texto { margin: 4px 0 0; color: #64748b; font-size: .85rem; line-height: 1.5; }
    .ud-cargando, .ud-vacio { color: #64748b; font-size: .85rem; padding: 8px 0; }
    .ud-lista { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
    .ud-fila { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border: 1px solid #e5e7eb;
      border-radius: 9px; background: #fff; }
    .ud-fila__nombre { flex: 1; font-weight: 600; font-size: .88rem; color: #0f172a; }
    .ud-fila__limite { font-family: ui-monospace, monospace; font-size: .82rem; color: #475569; }
    .ud-form { display: flex; gap: 8px; margin-top: 6px; }
    .ud-form__nombre { flex: 1; }
    .ud-form__limite { width: 140px; }
    .ud-form input { padding: 7px 10px; font-size: .86rem; border: 1px solid #cbd5e1; border-radius: 8px; font-family: inherit; }
    .ud-form input:focus { outline: none; border-color: #3b82f6; box-shadow: 0 0 0 3px rgba(59, 130, 246, .15); }
    .ud-btn { font-family: inherit; cursor: pointer; border: 1px solid transparent; border-radius: 8px; font-weight: 600; }
    .ud-btn:disabled { opacity: .55; cursor: not-allowed; }
    .ud-btn--primario { padding: 7px 16px; font-size: .86rem; color: #fff;
      background: linear-gradient(135deg, #1e40af, #2563eb); box-shadow: 0 2px 6px rgba(30, 64, 175, .3); }
    .ud-btn--icono { padding: 3px 8px; background: #fff; border-color: #e2e8f0; color: #94a3b8; font-size: .9rem; }
    .ud-btn--icono:hover:not(:disabled) { color: #dc2626; border-color: #fecaca; background: #fef2f2; }
  `],
})
export class UmbralesDiferenciaConfigComponent implements OnInit {
  umbrales: DiferenciaUmbral[] = [];
  cargando = true;
  guardando = false;
  eliminando: string | null = null;
  nombre = '';
  limiteSuperior: number | null = null;

  constructor(private svc: DiferenciaUmbralService, private toast: ToastService) {}

  get umbralesOrdenados(): DiferenciaUmbral[] {
    return [...this.umbrales].sort((a, b) => a.limiteSuperior - b.limiteSuperior);
  }

  ngOnInit(): void {
    this.cargar();
  }

  private cargar(): void {
    this.cargando = true;
    this.svc.listar().subscribe({
      next: lista => { this.cargando = false; this.umbrales = lista; },
      error: err => { this.cargando = false; this.toast.error(err?.error?.error || 'No se pudieron leer los umbrales'); },
    });
  }

  crear(): void {
    const nombre = this.nombre.trim();
    const limite = Number(this.limiteSuperior);
    if (!nombre) { this.toast.error('El nombre del umbral es requerido'); return; }
    if (!Number.isFinite(limite) || limite <= 0) { this.toast.error('El límite superior debe ser un número mayor a 0'); return; }

    this.guardando = true;
    this.svc.crear({ nombre, limiteSuperior: limite }).subscribe({
      next: umbral => {
        this.guardando = false;
        this.umbrales = [...this.umbrales, umbral];
        this.nombre = '';
        this.limiteSuperior = null;
        this.toast.success('Umbral agregado');
      },
      error: err => { this.guardando = false; this.toast.error(err?.error?.error || 'No se pudo agregar el umbral'); },
    });
  }

  eliminar(u: DiferenciaUmbral): void {
    if (!confirm(`¿Eliminar el umbral "${u.nombre}"?`)) return;
    this.eliminando = u._id;
    this.svc.eliminar(u._id).subscribe({
      next: () => {
        this.eliminando = null;
        this.umbrales = this.umbrales.filter(x => x._id !== u._id);
        this.toast.success('Umbral eliminado');
      },
      error: err => { this.eliminando = null; this.toast.error(err?.error?.error || 'No se pudo eliminar el umbral'); },
    });
  }
}
