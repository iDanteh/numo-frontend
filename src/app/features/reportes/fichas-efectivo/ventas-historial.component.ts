import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { EventoVentaRetirada, HistorialVentaRetirada, ReportesPorFacturarService } from '../../../core/services/reportes-por-facturar.service';

const TIPOS: Record<EventoVentaRetirada['tipo'], { icono: string; titulo: string; color: string }> = {
  retirada:           { icono: '➖', titulo: 'Se retiró de la ficha', color: '#b45309' },
  bloqueo:            { icono: '🔒', titulo: 'Venció el plazo y bloqueó las fichas de la sucursal', color: '#b91c1c' },
  autorizada:         { icono: '✅', titulo: 'Se autorizó: Sí, agregar', color: '#047857' },
  liberada:           { icono: '🚫', titulo: 'Se liberó: No agregar', color: '#b91c1c' },
  revertida:          { icono: '↩', titulo: 'Se revirtió la autorización', color: '#7c3aed' },
  agregada:           { icono: '➕', titulo: 'Se agregó a la ficha', color: '#047857' },
  regresada:          { icono: '↩', titulo: 'Regresó a la ficha de su día', color: '#7c3aed' },
  cancelada_retiro:   { icono: '✖', titulo: 'Se canceló la ficha que la retiró; vuelve a sumar en su día', color: '#475569' },
  cancelada_agregado: { icono: '✖', titulo: 'Se canceló la ficha donde se agregó; regresa a pendientes', color: '#475569' },
};
const ESTADOS: Record<HistorialVentaRetirada['estado'], string> = {
  quitada: 'Pendiente de agregar', autorizada: 'Autorizada, por agregar', agregada: 'Agregada a una ficha',
  liberada: 'Liberada sin agregar', sin_retirar: 'Suma en la ficha de su día',
};

/** Historial de una venta retirada, o de las que coincidan con una búsqueda (2026-12-23, pedido del usuario). */
@Component({
  selector: 'app-ventas-historial',
  standalone: false,
  template: `
  <app-modal [title]="q ? 'Historial · ' + q : 'Historial de la venta'" size="lg" (close)="close.emit()">
    <p *ngIf="cargando">Cargando…</p>
    <p *ngIf="error" class="vh-error" role="alert">{{ error }}</p>
    <p *ngIf="ventas && !ventas.length">No hay ventas retiradas que coincidan con "{{ q }}".</p>
    <p *ngIf="hayMas" class="vh-nota">Hay más de 50 ventas que coinciden. Escribe la remisión completa.</p>
    <section *ngFor="let v of ventas" class="vh-venta">
      <header class="vh-cab">
        <div><b class="font-mono">{{ v.remision || v.factura || v.cobro || '—' }}</b> · {{ v.sucursal || '—' }}
          <div class="vh-nota">Cobrada el {{ v.dia | date:'dd/MM/yy':'UTC' }} · {{ v.cliente || 'Sin cliente' }}<span *ngIf="v.factura"> · Factura {{ v.factura }}</span></div>
        </div>
        <div class="vh-der"><b>{{ v.importe | currency:'MXN':'symbol-narrow' }}</b><span class="vh-estado">{{ estados[v.estado] }}</span></div>
      </header>
      <ol class="vh-linea">
        <li *ngFor="let e of v.eventos" [style.--vh-color]="tipos[e.tipo].color">
          <div class="vh-tit">{{ tipos[e.tipo].icono }} {{ tipos[e.tipo].titulo }}
            <span *ngIf="e.fichaFolio" class="font-mono">· ficha {{ e.fichaFolio }}</span>
            <span *ngIf="e.autorizacion?.numero" class="vh-aut">{{ e.autorizacion?.numero }}</span></div>
          <div class="vh-nota">{{ e.en | date:'dd/MM/yy HH:mm' }}<span *ngIf="e.por"> · {{ e.por }}</span></div>
          <div *ngIf="e.motivo" class="vh-texto">{{ e.motivo }}</div>
          <div *ngIf="e.autorizacion?.destinoTexto" class="vh-texto">{{ e.autorizacion?.destinoTexto }} · Responsable: {{ e.autorizacion?.responsable || '—' }}<span *ngIf="e.autorizacion?.referencia"> · Referencia: {{ e.autorizacion?.referencia }}</span>
            <div *ngIf="e.autorizacion?.explicacion">{{ e.autorizacion?.explicacion }}</div></div>
        </li>
      </ol>
    </section>
    <div modal-footer><button class="btn btn-primary" type="button" (click)="close.emit()">Cerrar</button></div>
  </app-modal>`,
  styles: [`
    .vh-error { color: #b91c1c; }
    .vh-nota { font-size: .78rem; color: #64748b; }
    .vh-venta { flex-shrink: 0; border: 1px solid #e2e8f0; border-radius: .6rem; padding: .75rem .9rem; margin-bottom: .75rem; }
    .vh-cab { display: flex; justify-content: space-between; gap: 1rem; }
    .vh-der { display: flex; flex-direction: column; align-items: flex-end; gap: .2rem; white-space: nowrap; }
    .vh-estado { font-size: .74rem; font-weight: 600; color: #334155; background: #f1f5f9; border-radius: 999px; padding: .1rem .55rem; }
    .vh-linea { list-style: none; margin: .75rem 0 0; padding: 0; }
    .vh-linea li { border-left: 3px solid var(--vh-color); padding: 0 0 .8rem .8rem; }
    .vh-linea li:last-child { padding-bottom: 0; }
    .vh-tit { font-size: .88rem; font-weight: 600; color: var(--vh-color); }
    .vh-aut { font-family: ui-monospace, monospace; margin-left: .3rem; }
    .vh-texto { font-size: .84rem; color: #1e293b; margin-top: .15rem; white-space: pre-line; overflow-wrap: anywhere; }
  `],
})
export class VentasHistorialComponent implements OnInit {
  @Input() rfc = '';
  @Input() ventaId: string | null = null;
  @Input() q: string | null = null;
  @Output() close = new EventEmitter<void>();

  readonly tipos = TIPOS;
  readonly estados = ESTADOS;
  ventas: HistorialVentaRetirada[] | null = null;
  hayMas = false;
  cargando = true;
  error = '';

  constructor(private svc: ReportesPorFacturarService) {}

  ngOnInit(): void {
    this.svc.historialVentas(this.rfc, this.ventaId ? { ventaId: this.ventaId } : { q: this.q ?? '' }).subscribe({
      next: r => { this.cargando = false; this.ventas = r.ventas; this.hayMas = r.hayMas; },
      error: err => { this.cargando = false; this.error = err?.error?.error || err?.error?.message || 'No se pudo traer el historial'; },
    });
  }
}
