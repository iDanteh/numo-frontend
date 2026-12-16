import { Component, OnInit } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import { CuentasClientesService, PosibleProveedor } from '../../../core/services/cuentas-clientes.service';

/**
 * Reportes › Cuentas y clientes › Posibles proveedores (2026-12-16, pedido del usuario).
 * Depósitos sin identificar que no son cobro a un cliente: cuadran con notas de crédito que nos
 * emitió un proveedor (CFDI RECIBIDOS de egreso), p. ej. la bonificación por pronto pago que
 * VALVULAS URREA nos transfiere días después de que le pagamos. Solo informa: se identifican en Bancos.
 */
@Component({
  standalone: false,
  selector: 'app-posibles-proveedores',
  template: `
  <div class="table-card pp-aviso">
    <b>🏭 Depósitos que probablemente nos envió un PROVEEDOR, no un cliente.</b>
    Cuadran con <b>notas de crédito de los CFDI RECIBIDOS</b> (CFDI de egreso que el proveedor emitió a nombre de la empresa):
    una sola nota o la suma de 2–3 del mismo proveedor, de hasta 30 días antes del depósito.
    Suelen ser bonificaciones por pronto pago o devoluciones de saldo.
    <b>No se ligan a una venta</b>: en Bancos se identifican como reembolso / bonificación de proveedor, contra esas notas.
    <div class="text-muted mt-1">Solo salen si además del monto algo lo respalda: el nombre del proveedor en el concepto o en el estado de cuenta,
      que ese mismo tipo de depósito ya haya cuadrado antes con notas del proveedor, o que el concepto diga devolución.
      No se revisan los depósitos en efectivo.</div>
  </div>

  <div class="table-card pp-barra">
    <span *ngIf="datos">{{ datos.depositos.length }} depósito{{ datos.depositos.length === 1 ? '' : 's' }} ·
      <b>{{ datos.total | currency:'MXN':'symbol-narrow' }}</b>
      <span class="text-muted"> · {{ datos.revisados }} pendientes revisados · calculado {{ datos.calculadoEn | date:'dd/MM HH:mm' }}</span></span>
    <button class="btn btn-sm btn-outline-primary ms-auto" (click)="cargar(true)" [disabled]="cargando">↻ Volver a buscar</button>
  </div>

  <div class="table-card text-muted" *ngIf="cargando">Buscando notas de crédito de proveedores…</div>
  <div class="table-card text-muted" *ngIf="!cargando && datos && !datos.depositos.length">No hay depósitos pendientes que cuadren con notas de crédito de proveedores.</div>

  <div class="table-card" *ngIf="!cargando && datos?.depositos?.length">
    <div class="table-responsive">
      <table class="data-table pp-tabla">
        <thead><tr>
          <th>Depósito</th><th class="text-end">Monto</th><th>Proveedor</th>
          <th>Notas de crédito del proveedor <span class="pp-recibidos">CFDI recibidos</span></th><th>Por qué</th>
        </tr></thead>
        <tbody>
          <tr *ngFor="let d of datos!.depositos">
            <td class="pp-nw">
              <b>{{ d.banco }} {{ d.folio }}</b> · {{ d.fecha | date:'dd/MM/yyyy':'UTC' }}
              <div class="text-muted">{{ d.status === 'reclasificado' ? 'Por conciliar' : 'No identificado' }}<span *ngIf="d.numeroAutorizacion"> · aut. {{ d.numeroAutorizacion }}</span></div>
              <div class="text-muted pp-concepto" [title]="d.concepto">{{ d.concepto }}</div>
              <div *ngIf="d.ordenante" class="pp-pdf">Pagó (estado de cuenta): {{ d.ordenante }}</div>
            </td>
            <td class="text-end pp-nw"><b>{{ d.deposito | currency:'MXN':'symbol-narrow' }}</b>
              <div class="text-muted" *ngIf="d.dif !== 0">notas {{ d.sumaNotas | currency:'MXN':'symbol-narrow' }}<br>dif {{ d.dif | currency:'MXN':'symbol-narrow' }}</div></td>
            <td><b>{{ d.proveedor.nombre }}</b><div class="text-muted font-mono">{{ d.proveedor.rfc }}</div>
              <span class="pp-pill" [class.pp-pill--media]="d.confianza === 'media'">{{ d.confianza === 'alta' ? 'Confianza alta' : 'Revisar' }}</span>
              <div *ngIf="d.varios" class="pp-mal">⚠ También cuadra con otro proveedor</div></td>
            <td>
              <div *ngFor="let n of d.notas" class="pp-nota">
                <b class="font-mono">{{ n.serie }}{{ n.serie && n.folio ? '-' : '' }}{{ n.folio || '(sin folio)' }}</b>
                · {{ n.fecha | date:'dd/MM/yyyy':'UTC' }} · <b>{{ n.total | currency:'MXN':'symbol-narrow' }}</b>
                <button class="btn btn-link btn-sm p-0 ms-1" title="Copiar UUID" (click)="copiar(n.uuid)">📋</button>
                <div class="font-mono pp-uuid">{{ n.uuid }}</div>
                <div class="text-muted pp-concepto" [title]="n.concepto">{{ n.concepto }}</div>
                <div class="text-muted" *ngIf="n.relacionadas.length">Relacionada ({{ n.relacionadas[0].tipoRelacion }}) a {{ n.relacionadas[0].uuids.length }} CFDI</div>
              </div>
            </td>
            <td><div *ngFor="let m of d.motivos" class="pp-motivo">✔ {{ m }}</div></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  `,
  styles: [`
    .pp-aviso { background:#fff7ed; border-left:4px solid #f97316; font-size:.82rem; padding:.6rem .8rem; }
    .pp-barra { display:flex; align-items:center; gap:.5rem; font-size:.85rem; padding:.5rem .8rem; }
    .pp-tabla { min-width:1050px; font-size:.8rem; }
    .pp-tabla td { vertical-align:top; }
    .pp-nw { white-space:nowrap; }
    .pp-concepto { max-width:340px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:.75rem; }
    .pp-pdf { color:#1d4ed8; font-size:.75rem; }
    .pp-nota { padding:.2rem 0; border-bottom:1px dashed var(--gray-200); }
    .pp-nota:last-child { border-bottom:none; }
    .pp-uuid { font-size:.7rem; color:var(--gray-500); }
    .pp-recibidos { background:#ffedd5; color:#9a3412; border-radius:8px; padding:0 .4rem; font-size:.7rem; font-weight:600; }
    .pp-pill { display:inline-block; margin-top:.2rem; background:#dcfce7; color:#166534; border-radius:8px; padding:0 .45rem; font-size:.7rem; font-weight:600; }
    .pp-pill--media { background:#fef3c7; color:#92400e; }
    .pp-mal { color:#b91c1c; font-size:.72rem; }
    .pp-motivo { font-size:.75rem; margin-bottom:.15rem; }
  `],
})
export class PosiblesProveedoresComponent implements OnInit {
  datos: { depositos: PosibleProveedor[]; total: number; revisados: number; calculadoEn: string } | null = null;
  cargando = false;

  constructor(private svc: CuentasClientesService, private toast: ToastService) {}

  ngOnInit(): void { this.cargar(); }

  cargar(refrescar = false): void {
    this.cargando = true;
    this.svc.posiblesProveedores(refrescar).subscribe({
      next: r => { this.datos = r; this.cargando = false; },
      error: () => { this.cargando = false; this.toast.error('No se pudieron buscar los posibles proveedores'); },
    });
  }

  copiar(uuid: string): void {
    navigator.clipboard?.writeText(uuid).then(() => this.toast.success('UUID copiado'));
  }
}
