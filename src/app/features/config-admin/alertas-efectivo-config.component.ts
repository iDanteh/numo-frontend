import { Component, OnInit } from '@angular/core';
import { ReportesPorFacturarService, AlertasEfectivoConfig } from '../../core/services/reportes-por-facturar.service';
import { ToastService } from '../../core/services/toast.service';

/**
 * Alertas de efectivo (2026-12-17, pedido del usuario): bloque de la Central de configuración que solo
 * ve el administrador. Días de las ventas quitadas que salen en "Agregar" del botón Ventas de la ficha,
 * correos (Brevo) y avisos de ventas quitadas / agregadas con la ficha y el usuario que lo hizo.
 */
@Component({
  selector: 'app-alertas-efectivo-config',
  standalone: false,
  template: `
    <div class="cfg-detail-head">
      <div>
        <h2>Alertas de efectivo</h2>
        <p class="cfg-detail-desc">Botón <b>Ventas</b> de las fichas de efectivo: qué ventas quitadas se pueden agregar y a quién avisar por correo.</p>
      </div>
    </div>

    <div *ngIf="cargando" class="ae-nota">Cargando…</div>

    <form *ngIf="!cargando" class="ae-form" (ngSubmit)="guardar()">
      <label class="ae-campo">
        <span class="ae-label">Periodo de las ventas en "Agregar"</span>
        <span class="ae-fila">
          <input type="number" min="0" max="3650" step="1" name="dias" [(ngModel)]="dias" class="ae-dias">
          <span>días hacia atrás <span class="ae-nota">(0 = sin límite)</span></span>
        </span>
        <span class="ae-nota" *ngIf="dias > 0">Solo salen —y solo se pueden agregar— ventas quitadas de los últimos {{ dias }} días.</span>
      </label>

      <label class="ae-campo">
        <span class="ae-label">Correos que reciben los avisos</span>
        <textarea name="correos" rows="4" [(ngModel)]="correosTexto" placeholder="uno por renglón o separados por coma"></textarea>
        <span class="ae-nota">Se envían con Brevo, igual que las demás alertas de NUMO.</span>
      </label>

      <div class="ae-campo">
        <span class="ae-label">Avisar cuando</span>
        <label class="ae-check"><input type="checkbox" name="q" [(ngModel)]="notificarQuitar"> se <b>quitan</b> ventas de una ficha (con el motivo)</label>
        <label class="ae-check"><input type="checkbox" name="a" [(ngModel)]="notificarAgregar"> se <b>agregan</b> ventas quitadas a una ficha</label>
        <span class="ae-nota">El correo dice la ficha, la sucursal, las fechas, el usuario que lo hizo y cada venta con su importe.</span>
      </div>

      <div class="ae-botones">
        <button type="submit" class="cfg-btn cfg-btn--primary" [disabled]="guardando">{{ guardando ? 'Guardando…' : 'Guardar' }}</button>
        <button type="button" class="cfg-btn cfg-btn--secondary" [disabled]="probando || !correos().length" (click)="probar()">
          {{ probando ? 'Enviando…' : '✉ Enviar correo de prueba' }}
        </button>
      </div>
      <div class="ae-nota" *ngIf="config?.actualizadoEn">Última modificación: {{ config?.actualizadoPor || '—' }}, {{ config?.actualizadoEn | date:'dd/MM/yy HH:mm' }}</div>
    </form>
  `,
  styles: [`
    .ae-form { display: flex; flex-direction: column; gap: 18px; max-width: 640px; margin-top: 12px; }
    .ae-campo { display: flex; flex-direction: column; gap: 6px; }
    .ae-label { font-weight: 600; }
    .ae-fila { display: flex; align-items: center; gap: 8px; }
    .ae-dias { width: 90px; padding: 6px 8px; }
    textarea { width: 100%; padding: 8px; font-family: inherit; resize: vertical; }
    .ae-check { display: flex; align-items: center; gap: 8px; cursor: pointer; }
    .ae-nota { color: #6b7280; font-size: 12px; }
    .ae-botones { display: flex; gap: 8px; }
  `],
})
export class AlertasEfectivoConfigComponent implements OnInit {
  config: AlertasEfectivoConfig | null = null;
  cargando = true;
  guardando = false;
  probando = false;
  dias = 30;
  correosTexto = '';
  notificarQuitar = true;
  notificarAgregar = true;

  constructor(private svc: ReportesPorFacturarService, private toast: ToastService) {}

  ngOnInit(): void {
    this.svc.alertasEfectivo().subscribe({
      next: c => { this.cargando = false; this.aplicar(c); },
      error: err => { this.cargando = false; this.toast.error(err?.error?.message || 'No se pudo leer la configuración de alertas de efectivo'); },
    });
  }

  private aplicar(c: AlertasEfectivoConfig): void {
    this.config = c;
    this.dias = c.diasAgregar ?? 0;
    this.correosTexto = (c.correos ?? []).join('\n');
    this.notificarQuitar = !!c.notificarQuitar;
    this.notificarAgregar = !!c.notificarAgregar;
  }

  correos(): string[] {
    return this.correosTexto.split(/[\s,;]+/).map(c => c.trim()).filter(Boolean);
  }

  guardar(): void {
    this.guardando = true;
    this.svc.guardarAlertasEfectivo({
      diasAgregar: Math.max(0, Math.trunc(Number(this.dias) || 0)), correos: this.correos(),
      notificarQuitar: this.notificarQuitar, notificarAgregar: this.notificarAgregar,
    }).subscribe({
      next: c => { this.guardando = false; this.aplicar(c); this.toast.success('Alertas de efectivo guardadas'); },
      error: err => { this.guardando = false; this.toast.error(err?.error?.message || 'No se pudo guardar'); },
    });
  }

  probar(): void {
    this.probando = true;
    this.svc.probarAlertasEfectivo(this.correos()).subscribe({
      next: r => { this.probando = false; this.toast.success(`Correo de prueba enviado a ${r.correos.join(', ')}`); },
      error: err => { this.probando = false; this.toast.error(err?.error?.message || 'No se pudo enviar el correo de prueba'); },
    });
  }
}
