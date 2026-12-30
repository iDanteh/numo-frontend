import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { LadoMoverFicha, OpcionesMoverFicha, ReportesPorFacturarService, ResultadoMoverFicha, VentaMovible } from '../../../core/services/reportes-por-facturar.service';

const CONCEPTOS: Record<string, string> = {
  efectivoFacturado: 'Facturado', consignacionFacturada: 'Consignación facturada', cobranzaEfectivo: 'Cobranza', abonosEfectivo: 'Abono',
  miscelaneaEfectivo: 'Venta miscelánea', cobroOtraSucursal: 'Otra sucursal', ventaAgregada: 'Agregada de otra ficha',
};

/**
 * Mover ventas de una ficha guardada a otra de la misma sucursal (2026-12-28, pedido del usuario; permiso
 * reportes:fichas-efectivo:mover-ficha). Dos pasos: elegir, y revisar cómo quedan las dos fichas y sus depósitos.
 */
@Component({
  selector: 'app-mover-a-ficha',
  standalone: false,
  template: `
  <app-modal [title]="'Mover ventas de la ficha ' + (op?.folio || '')" size="xl" (close)="cerrar()">
    <p *ngIf="!op && !error">Cargando…</p>
    <p *ngIf="error" class="mf-error" role="alert">{{ error }}</p>

    <ng-container *ngIf="op as o">
      <ng-container *ngIf="!previa">
        <div class="mf-campos">
          <label class="mf-campo">Mover a la ficha
            <select class="form-control-sm" [(ngModel)]="destinoId">
              <option [ngValue]="null">Elige la ficha</option>
              <option *ngFor="let d of o.destinos" [ngValue]="d.id">{{ d.folio }} · {{ periodo(d) }} · {{ d.total | currency:'MXN':'symbol-narrow' }}</option>
            </select>
          </label>
          <label class="mf-campo mf-campo--ancho">Buscar venta
            <input type="search" class="form-control-sm" [(ngModel)]="filtro" placeholder="Remisión, factura, cliente o cobro">
          </label>
        </div>
        <p class="mf-nota" *ngIf="!o.destinos.length">No hay otra ficha vigente de {{ o.sucursal }}.</p>
        <div class="mf-marco">
          <table class="mf-tabla">
            <thead><tr>
              <th><input type="checkbox" aria-label="Elegir todas las que se ven" [checked]="todas()" (change)="alternarTodas()"></th>
              <th>Cobrada</th><th>Remisión</th><th>Factura</th><th>Cliente</th><th>Tipo</th><th class="mf-num">Importe</th>
            </tr></thead>
            <tbody>
              <tr *ngFor="let v of visibles(); trackBy: porClave" [class.mf-sel]="sel.has(v.clave)" (click)="alternar(v)">
                <td><input type="checkbox" [attr.aria-label]="'Elegir ' + (v.remision || v.cobro || 'venta')" [checked]="sel.has(v.clave)" (click)="$event.stopPropagation()" (change)="alternar(v)"></td>
                <td>{{ v.cobradoEl | date:'dd/MM/yy':'UTC' }}</td><td>{{ v.remision || v.cobro || '—' }}</td><td>{{ v.factura || '—' }}</td>
                <td>{{ v.cliente || '—' }}</td><td>{{ conceptos[v.concepto] || v.concepto }}</td><td class="mf-num">{{ v.importe | currency:'MXN':'symbol-narrow' }}</td>
              </tr>
              <tr *ngIf="!visibles().length"><td colspan="7" class="mf-nota">{{ o.ventas.length ? 'Ninguna venta coincide con la búsqueda.' : 'Esta ficha no tiene ventas que se puedan mover.' }}</td></tr>
            </tbody>
          </table>
        </div>
        <label class="mf-campo mf-motivo">¿Por qué se mueven?
          <textarea class="form-control-sm" rows="2" maxlength="500" [(ngModel)]="motivo" placeholder="Motivo (mínimo 5 caracteres)"></textarea>
        </label>
      </ng-container>

      <ng-container *ngIf="previa as p">
        <p>{{ p.ventas === 1 ? 'Se mueve 1 venta' : 'Se mueven ' + p.ventas + ' ventas' }} por <b>{{ p.importe | currency:'MXN':'symbol-narrow' }}</b>, de la ficha {{ p.origen.folio }} a la {{ p.destino.folio }}. Así quedan:</p>
        <div class="mf-marco mf-marco--previa">
          <table class="mf-tabla">
            <thead><tr><th>Ficha</th><th class="mf-num">Total hoy</th><th class="mf-num">Total nuevo</th><th class="mf-num">Depositado</th><th>Depósitos hoy</th><th>Depósitos después</th></tr></thead>
            <tbody>
              <tr *ngFor="let l of [p.origen, p.destino]">
                <td><b>{{ l.folio }}</b> · {{ periodo(l) }}</td>
                <td class="mf-num">{{ l.totalAntes | currency:'MXN':'symbol-narrow' }}</td>
                <td class="mf-num"><b>{{ l.totalDespues | currency:'MXN':'symbol-narrow' }}</b></td>
                <td class="mf-num">{{ l.depositado | currency:'MXN':'symbol-narrow' }}</td>
                <td [class.mf-bien]="l.cuadreAntes === 'cuadra'" [class.mf-mal]="desc(l.cuadreAntes)">{{ cuadre(l, false) }}</td>
                <td [class.mf-bien]="l.cuadreDespues === 'cuadra'" [class.mf-mal]="desc(l.cuadreDespues)">{{ cuadre(l, true) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mf-avisos" *ngIf="p.avisos.length" role="alert"><div *ngFor="let a of p.avisos">⚠ {{ a }}</div></div>
        <p class="mf-nota">Las dos fichas conservan su folio. Hay que volver a imprimirlas.</p>
        <p class="mf-nota">Motivo: {{ motivo.trim() }}</p>
      </ng-container>
      <p *ngIf="falla" class="mf-error" role="alert">{{ falla }}</p>
    </ng-container>

    <div modal-footer>
      <span class="mf-resumen" *ngIf="op && !previa">{{ sel.size }} elegidas · {{ suma() | currency:'MXN':'symbol-narrow' }}<span *ngIf="falta() as t"> · {{ t }}</span></span>
      <button class="btn btn-ghost" type="button" [disabled]="ocupado" (click)="previa ? regresar() : cerrar()">{{ previa ? 'Regresar' : 'Cerrar' }}</button>
      <button *ngIf="!previa" class="btn btn-primary" type="button" [disabled]="ocupado || !!falta()" (click)="revisar()">{{ ocupado ? 'Calculando…' : 'Revisar' }}</button>
      <button *ngIf="previa" class="btn btn-primary" type="button" [disabled]="ocupado" (click)="confirmar()">{{ ocupado ? 'Moviendo…' : 'Mover ventas' }}</button>
    </div>
  </app-modal>`,
  styles: [`
    .mf-error { color: #b91c1c; }
    .mf-nota { font-size: .82rem; color: #64748b; margin: .4rem 0 0; }
    .mf-campos { display: flex; flex-wrap: wrap; gap: .75rem; margin-bottom: .75rem; flex-shrink: 0; }
    .mf-campo { display: flex; flex-direction: column; gap: .25rem; font-size: .8rem; font-weight: 600; flex: 1 1 280px; }
    .mf-campo--ancho { flex-grow: 2; }
    .mf-motivo { flex: none; margin-top: .75rem; }
    .mf-marco { flex-shrink: 0; max-height: 46vh; overflow: auto; border: 1px solid #e2e8f0; border-radius: .5rem; }
    .mf-marco--previa { max-height: none; }
    .mf-tabla { width: 100%; border-collapse: collapse; font-size: .82rem; }
    .mf-tabla th { position: sticky; top: 0; background: #f8fafc; text-align: left; padding: .45rem .6rem; white-space: nowrap; }
    .mf-tabla td { padding: .4rem .6rem; border-top: 1px solid #f1f5f9; }
    .mf-tabla tbody tr.mf-sel { background: #eff6ff; }
    .mf-tabla .mf-num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .mf-bien { color: #047857; font-weight: 600; }
    .mf-mal { color: #b45309; font-weight: 600; }
    .mf-avisos { flex-shrink: 0; margin-top: .75rem; padding: .6rem .8rem; border-radius: .5rem; background: #fffbeb; color: #92400e; font-size: .85rem; }
    .mf-resumen { margin-right: auto; font-size: .82rem; color: #475569; }
  `],
})
export class MoverAFichaComponent implements OnInit {
  @Input() rfc = '';
  @Input() fichaId = '';
  @Output() close = new EventEmitter<void>();
  @Output() movido = new EventEmitter<ResultadoMoverFicha>();

  readonly conceptos = CONCEPTOS;
  op: OpcionesMoverFicha | null = null;
  previa: ResultadoMoverFicha | null = null;
  destinoId: string | null = null;
  filtro = '';
  motivo = '';
  sel = new Set<string>();
  ocupado = false;
  error = '';
  falla = '';

  constructor(private svc: ReportesPorFacturarService) {}

  ngOnInit(): void {
    this.svc.opcionesMoverFicha(this.rfc, this.fichaId).subscribe({
      next: r => { this.op = r; },
      error: err => { this.error = this.mensaje(err, 'No se pudieron traer las ventas de la ficha'); },
    });
  }

  private mensaje(err: any, otro: string): string { return err?.error?.error || err?.error?.message || otro; }

  porClave = (_: number, v: VentaMovible): string => v.clave;

  visibles(): VentaMovible[] {
    const q = this.filtro.trim().toUpperCase();
    return (this.op?.ventas ?? []).filter(v => !q || [v.remision, v.factura, v.cliente, v.cobro].some(x => String(x ?? '').toUpperCase().includes(q)));
  }

  alternar(v: VentaMovible): void {
    if (this.sel.has(v.clave)) this.sel.delete(v.clave); else this.sel.add(v.clave);
  }

  todas(): boolean {
    const vs = this.visibles();
    return vs.length > 0 && vs.every(v => this.sel.has(v.clave));
  }

  alternarTodas(): void {
    const quitar = this.todas();
    for (const v of this.visibles()) { if (quitar) this.sel.delete(v.clave); else this.sel.add(v.clave); }
  }

  suma(): number {
    return Math.round((this.op?.ventas ?? []).filter(v => this.sel.has(v.clave)).reduce((s, v) => s + v.importe, 0) * 100) / 100;
  }

  /** Lo que falta para poder revisar. */
  falta(): string | null {
    if (!this.sel.size) return 'elige las ventas';
    if (!this.destinoId) return 'elige la ficha';
    return this.motivo.trim().length < 5 ? 'escribe el motivo' : null;
  }

  periodo(f: { fechaInicio: string; fechaFin: string }): string {
    const d = (x: string) => `${x.slice(8, 10)}/${x.slice(5, 7)}/${x.slice(2, 4)}`;
    return f.fechaInicio === f.fechaFin ? d(f.fechaFin) : `${d(f.fechaInicio)} al ${d(f.fechaFin)}`;
  }

  desc(c: string): boolean { return c === 'falta' || c === 'sobra'; }

  cuadre(l: LadoMoverFicha, despues: boolean): string {
    const c = despues ? l.cuadreDespues : l.cuadreAntes;
    if (c === 'sin') return 'Sin depósitos';
    if (c === 'cuadra') return 'Cuadra';
    if (c === 'manual') return 'Conciliada manualmente';
    const n = Math.abs(despues ? l.diferenciaDespues : l.diferenciaAntes).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
    return c === 'falta' ? `Falta ${n}` : `Sobra ${n}`;
  }

  private pedido() { return { rfc: this.rfc, destinoId: this.destinoId as string, ventas: [...this.sel] }; }

  revisar(): void {
    if (this.falta()) return;
    this.ocupado = true;
    this.falla = '';
    this.svc.vistaPreviaMoverFicha(this.fichaId, this.pedido()).subscribe({
      next: r => { this.ocupado = false; this.previa = r; },
      error: err => { this.ocupado = false; this.falla = this.mensaje(err, 'No se pudo calcular cómo quedan las fichas'); },
    });
  }

  regresar(): void { this.previa = null; this.falla = ''; }

  confirmar(): void {
    this.ocupado = true;
    this.falla = '';
    this.svc.moverAFicha(this.fichaId, { ...this.pedido(), motivo: this.motivo.trim() }).subscribe({
      next: r => { this.ocupado = false; this.movido.emit(r); },
      error: err => { this.ocupado = false; this.falla = this.mensaje(err, 'No se pudieron mover las ventas'); },
    });
  }

  cerrar(): void { if (!this.ocupado) this.close.emit(); }
}
