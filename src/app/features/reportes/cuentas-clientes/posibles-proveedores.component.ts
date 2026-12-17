import { Component, OnInit } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import { CuentasClientesService, PosibleProveedor, CfdiDetalle } from '../../../core/services/cuentas-clientes.service';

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
                <a class="pp-link font-mono" (click)="abrir(n.uuid)" title="Ver la nota de crédito">{{ n.serie }}{{ n.serie && n.folio ? '-' : '' }}{{ n.folio || '(sin folio)' }}</a>
                · {{ n.fecha | date:'dd/MM/yyyy':'UTC' }} · <b>{{ n.total | currency:'MXN':'symbol-narrow' }}</b>
                <div class="font-mono pp-uuid">{{ n.uuid }}</div>
                <div class="text-muted pp-concepto" [title]="n.concepto">{{ n.concepto }}</div>
                <div class="text-muted" *ngIf="n.relacionadas.length">Relacionada ({{ n.relacionadas[0].tipoRelacion }}) a
                  <a class="pp-link" *ngFor="let u of n.relacionadas[0].uuids.slice(0, 3); let i = index" (click)="abrir(u)" title="Ver la factura relacionada">{{ i ? ', ' : '' }}factura {{ i + 1 }}</a>
                  <span *ngIf="n.relacionadas[0].uuids.length > 3"> y {{ n.relacionadas[0].uuids.length - 3 }} más</span></div>
              </div>
            </td>
            <td><div *ngFor="let m of d.motivos" class="pp-motivo">✔ {{ m }}</div></td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>

  <app-modal *ngIf="ventana" size="xl" [title]="tituloVentana" (close)="cerrar()">
    <div class="pp-modal">
      <div *ngIf="pila.length > 1" class="mb-2"><a class="pp-link" (click)="regresar()">← Regresar</a></div>
      <div class="text-muted" *ngIf="cargandoCfdi">Cargando…</div>
      <div class="text-danger" *ngIf="errorCfdi">{{ errorCfdi }}</div>
      <ng-container *ngIf="cfdi as c">
        <div class="pp-origen" [class.pp-origen--emitido]="!c.recibido">
          {{ c.recibido ? '📥 CFDI RECIBIDO — lo emitió el proveedor a nombre de la empresa' : '📤 CFDI EMITIDO por la empresa' }}
        </div>
        <div class="pp-grid">
          <div><span>Tipo</span><b>{{ etiquetaTipo(c.tipo) }}</b></div>
          <div><span>Serie / folio</span><b class="font-mono">{{ c.serie }}{{ c.serie && c.folio ? '-' : '' }}{{ c.folio || '(sin folio)' }}</b></div>
          <div><span>Fecha</span><b>{{ c.fecha | date:'dd/MM/yyyy HH:mm':'UTC' }}</b></div>
          <div><span>Estatus SAT</span><b [class.text-danger]="c.satStatus && c.satStatus !== 'Vigente'">{{ c.satStatus || '—' }}</b></div>
          <div class="pp-ancho"><span>UUID</span><b class="font-mono">{{ c.uuid }}</b></div>
          <div class="pp-ancho"><span>Emisor</span><b>{{ c.emisor.nombre }}</b> <span class="font-mono text-muted">{{ c.emisor.rfc }}</span></div>
          <div class="pp-ancho"><span>Receptor</span><b>{{ c.receptor.nombre }}</b> <span class="font-mono text-muted">{{ c.receptor.rfc }}</span><span class="text-muted" *ngIf="c.receptor.usoCFDI"> · uso {{ c.receptor.usoCFDI }}</span></div>
          <div><span>Método de pago</span><b>{{ c.metodoPago || '—' }}</b></div>
          <div><span>Moneda</span><b>{{ c.moneda }}<ng-container *ngIf="c.moneda !== 'MXN'"> · TC {{ c.tipoCambio }}</ng-container></b></div>
          <div><span>Subtotal</span><b>{{ c.subTotal | currency:'MXN':'symbol-narrow' }}</b></div>
          <div *ngIf="c.descuento"><span>Descuento</span><b>{{ c.descuento | currency:'MXN':'symbol-narrow' }}</b></div>
          <div><span>IVA</span><b>{{ c.iva | currency:'MXN':'symbol-narrow' }}</b></div>
          <div *ngIf="c.retenciones"><span>Retenciones</span><b>{{ c.retenciones | currency:'MXN':'symbol-narrow' }}</b></div>
          <div><span>Total</span><b class="pp-total">{{ c.total | currency:'MXN':'symbol-narrow' }}</b></div>
        </div>

        <h6 class="pp-sub">Conceptos ({{ c.totalConceptos }})</h6>
        <div class="pp-scroll">
          <table class="data-table pp-conceptos">
            <thead><tr><th class="text-end">Cant.</th><th>Clave</th><th>Unidad</th><th>Descripción</th><th class="text-end">Valor unit.</th><th class="text-end">Importe</th></tr></thead>
            <tbody><tr *ngFor="let k of c.conceptos">
              <td class="text-end">{{ k.cantidad }}</td><td class="font-mono">{{ k.claveProdServ }}<div class="text-muted" *ngIf="k.noIdentificacion">{{ k.noIdentificacion }}</div></td>
              <td>{{ k.unidad }}</td><td class="pp-desc">{{ k.descripcion }}</td>
              <td class="text-end">{{ k.valorUnitario | currency:'MXN':'symbol-narrow' }}</td>
              <td class="text-end">{{ k.importe | currency:'MXN':'symbol-narrow' }}<div class="text-muted" *ngIf="k.descuento">desc. {{ k.descuento | currency:'MXN':'symbol-narrow' }}</div></td>
            </tr></tbody>
          </table>
        </div>
        <div class="text-muted" *ngIf="c.totalConceptos > c.conceptos.length">Se muestran {{ c.conceptos.length }} de {{ c.totalConceptos }} conceptos.</div>

        <ng-container *ngFor="let r of c.relacionados">
          <h6 class="pp-sub">Se relaciona con ({{ r.tipoRelacion }} · {{ etiquetaRelacion(r.tipoRelacion) }})</h6>
          <div *ngFor="let x of r.cfdis" class="pp-rel">
            <ng-container *ngIf="!x.noEncontrado; else noEsta">
              <a class="pp-link font-mono" (click)="abrir(x.uuid)">{{ x.serie }}{{ x.serie && x.folio ? '-' : '' }}{{ x.folio || x.uuid }}</a>
              · {{ etiquetaTipo(x.tipo) }} · {{ x.fecha | date:'dd/MM/yyyy':'UTC' }} · <b>{{ x.total | currency:'MXN':'symbol-narrow' }}</b>
              <span class="text-muted"> · {{ x.satStatus }}</span>
            </ng-container>
            <ng-template #noEsta><span class="font-mono">{{ x.uuid }}</span> <span class="text-muted">(no está en NUMO)</span></ng-template>
          </div>
        </ng-container>

        <ng-container *ngIf="c.loRelacionan.length">
          <h6 class="pp-sub">CFDI que se relacionan con este ({{ c.loRelacionan.length }})</h6>
          <div *ngFor="let x of c.loRelacionan" class="pp-rel">
            <a class="pp-link font-mono" (click)="abrir(x.uuid)">{{ x.serie }}{{ x.serie && x.folio ? '-' : '' }}{{ x.folio || x.uuid }}</a>
            · {{ etiquetaTipo(x.tipo) }}<span *ngIf="x.tipoRelacion"> ({{ x.tipoRelacion }} · {{ etiquetaRelacion(x.tipoRelacion) }})</span>
            · {{ x.fecha | date:'dd/MM/yyyy':'UTC' }} · <b>{{ x.total | currency:'MXN':'symbol-narrow' }}</b>
            <span class="text-muted"> · {{ x.satStatus }}</span>
          </div>
        </ng-container>
      </ng-container>
    </div>
  </app-modal>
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
    .pp-link { color:#1d4ed8; cursor:pointer; text-decoration:underline; font-weight:600; }
    .pp-modal { font-size:.82rem; }
    .pp-origen { background:#ffedd5; color:#9a3412; border-radius:6px; padding:.35rem .6rem; font-weight:600; margin-bottom:.6rem; }
    .pp-origen--emitido { background:#dbeafe; color:#1e40af; }
    .pp-grid { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:.4rem .8rem; margin-bottom:.6rem; }
    .pp-grid > div > span:first-child { display:block; font-size:.7rem; color:var(--gray-500); text-transform:uppercase; }
    .pp-ancho { grid-column: span 2; }
    .pp-total { font-size:1rem; }
    .pp-sub { margin:.8rem 0 .3rem; font-weight:700; font-size:.85rem; }
    .pp-scroll { flex-shrink:0; overflow-x:auto; }
    .pp-conceptos { font-size:.76rem; min-width:700px; }
    .pp-desc { max-width:420px; white-space:normal; }
    .pp-rel { padding:.15rem 0; }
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

  /** Ventana flotante con el detalle de la nota o factura; se puede ir a los relacionados y regresar. */
  ventana = false;
  pila: string[] = [];
  cfdi: CfdiDetalle | null = null;
  cargandoCfdi = false;
  errorCfdi = '';

  get tituloVentana(): string {
    const c = this.cfdi;
    if (!c) return 'CFDI';
    const folio = `${c.serie}${c.serie && c.folio ? '-' : ''}${c.folio || ''}`.trim();
    return `${this.etiquetaTipo(c.tipo)}${folio ? ' ' + folio : ''} — ${c.emisor.nombre ?? c.emisor.rfc}`;
  }

  abrir(uuid: string): void {
    this.ventana = true;
    this.pila.push(uuid);
    this.cargarCfdi(uuid);
  }

  regresar(): void {
    this.pila.pop();
    const u = this.pila[this.pila.length - 1];
    if (u) this.cargarCfdi(u);
  }

  cerrar(): void { this.ventana = false; this.pila = []; this.cfdi = null; this.errorCfdi = ''; }

  private cargarCfdi(uuid: string): void {
    this.cargandoCfdi = true;
    this.errorCfdi = '';
    this.cfdi = null;
    this.svc.detalleCfdi(uuid).subscribe({
      next: c => { if (this.pila[this.pila.length - 1] === uuid) { this.cfdi = c; this.cargandoCfdi = false; } },
      error: () => { this.cargandoCfdi = false; this.errorCfdi = 'No se encontró el CFDI en NUMO'; },
    });
  }

  etiquetaTipo(t?: string): string {
    return ({ I: 'Factura (ingreso)', E: 'Nota de crédito (egreso)', P: 'Complemento de pago', T: 'Traslado', N: 'Nómina' } as Record<string, string>)[t ?? ''] ?? (t || 'CFDI');
  }

  etiquetaRelacion(t?: string | null): string {
    return ({ '01': 'Nota de crédito de los documentos relacionados', '02': 'Nota de débito', '03': 'Devolución de mercancía',
      '04': 'Sustitución de CFDI previos', '05': 'Traslados de mercancías facturados', '06': 'Factura por traslados previos',
      '07': 'Aplicación de anticipo' } as Record<string, string>)[t ?? ''] ?? '';
  }
}
