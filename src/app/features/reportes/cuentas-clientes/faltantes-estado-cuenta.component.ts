import { Component, OnInit } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import { CuentasClientesService, FaltanteEstadoCuenta, CorridaEstadoCuenta } from '../../../core/services/cuentas-clientes.service';

/**
 * Reportes › Cuentas y clientes › Faltan en Bancos (2026-12-18, pedido del usuario).
 * Depósitos que vienen en los estados de cuenta subidos a Bancos › Conciliación real pero que NO
 * están en Bancos, con quién pagó (según el estado de cuenta) y el cliente probable: por su cuenta
 * (rastro de pagos anteriores) o por su nombre (catálogo de clientes). Solo informa.
 */
@Component({
  standalone: false,
  selector: 'app-faltantes-estado-cuenta',
  template: `
  <div class="table-card fe-aviso">
    <b>📄 Depósitos que vienen en el estado de cuenta del banco pero NO están en Bancos.</b>
    Salen de los estados de cuenta subidos en <b>Bancos › Conciliación real</b> (BBVA y Banamex), de la corrida vigente de cada mes.
    Hay que darlos de alta en Bancos para poder identificarlos.
    <div class="text-muted mt-1">De esos mismos estados de cuenta se toma también <b>quién pagó</b> cada depósito que sí está en Bancos:
      con eso el rastro aprende su cuenta y los no identificados salen con cliente probable.</div>
  </div>

  <div class="table-card fe-barra">
    <span *ngIf="datos">{{ datos.faltantes.length }} depósito{{ datos.faltantes.length === 1 ? '' : 's' }} ·
      <b>{{ datos.total | currency:'MXN':'symbol-narrow' }}</b></span>
    <label class="fe-check"><input type="checkbox" [(ngModel)]="todos" (change)="cargar()"> Incluir los que ya entraron a Bancos después</label>
    <button class="btn btn-sm btn-outline-primary ms-auto" (click)="cargar()" [disabled]="cargando">↻ Actualizar</button>
  </div>

  <div class="table-card fe-corridas" *ngIf="datos?.corridas?.length">
    <span class="text-muted">Estados de cuenta tomados:</span>
    <span *ngFor="let c of datos!.corridas" class="fe-chip" [title]="'Copiado ' + (c.sincronizadoEn | date:'dd/MM HH:mm')">
      {{ c.banco }} {{ nombreMes(c.month) }} {{ c.year }} · {{ c.ordenantes | number }} con quién pagó · {{ c.faltantes | number }} faltan</span>
  </div>

  <div class="table-card text-muted" *ngIf="cargando">Buscando…</div>
  <div class="table-card text-muted" *ngIf="!cargando && datos && !datos.corridas.length">
    Todavía no se ha subido ningún estado de cuenta en Bancos › Conciliación real.</div>
  <div class="table-card text-muted" *ngIf="!cargando && datos?.corridas?.length && !datos!.faltantes.length">
    Todos los depósitos de los estados de cuenta subidos están en Bancos.</div>

  <div class="table-card" *ngIf="!cargando && datos?.faltantes?.length">
    <div class="table-responsive">
      <table class="data-table fe-tabla">
        <thead><tr><th>Fecha</th><th>Banco</th><th class="text-end">Depósito</th><th>Quién pagó (estado de cuenta)</th><th>Cliente probable</th><th>Concepto</th></tr></thead>
        <tbody>
          <tr *ngFor="let f of datos!.faltantes" [class.fe-ya]="f.yaEnBancos">
            <td class="fe-nw">{{ f.fecha | date:'dd/MM/yyyy':'UTC' }}
              <div *ngIf="f.yaEnBancos" class="fe-ok">✔ ya está en Bancos</div></td>
            <td class="fe-nw">{{ f.banco }}<div class="text-muted" *ngIf="f.numeroAutorizacion">aut. {{ f.numeroAutorizacion }}</div></td>
            <td class="text-end fe-nw"><b>{{ f.deposito | currency:'MXN':'symbol-narrow' }}</b></td>
            <td><b>{{ f.ordenante?.nombre || '—' }}</b>
              <div class="font-mono text-muted" *ngIf="f.ordenante?.cuenta">cuenta {{ f.ordenante!.cuenta }}</div></td>
            <td>
              <div *ngFor="let c of f.clientes" class="fe-cli">
                <b>{{ c.nombre }}</b> <span class="font-mono text-muted" *ngIf="c.rfc && !c.rfc.startsWith('NOMBRE:')">{{ c.rfc }}</span>
                <div class="text-muted">{{ c.por === 'cuenta' ? ('ya pagó desde esa cuenta' + (c.depositos ? ' (' + c.depositos + ' depósito' + (c.depositos === 1 ? '' : 's') + ')' : '')) : 'mismo nombre en el catálogo' }}</div>
              </div>
              <span class="text-muted" *ngIf="!f.clientes.length">—</span>
            </td>
            <td class="fe-concepto" [title]="f.concepto">{{ f.concepto }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  `,
  styles: [`
    .fe-aviso { background:#eff6ff; border-left:4px solid #2563eb; font-size:.82rem; padding:.6rem .8rem; }
    .fe-barra { display:flex; align-items:center; gap:.75rem; font-size:.85rem; padding:.5rem .8rem; }
    .fe-check { display:flex; align-items:center; gap:.3rem; font-size:.78rem; margin:0; }
    .fe-corridas { display:flex; flex-wrap:wrap; align-items:center; gap:.4rem; font-size:.75rem; padding:.45rem .8rem; }
    .fe-chip { background:#f1f5f9; border:1px solid #cbd5e1; border-radius:999px; padding:.1rem .6rem; }
    .fe-tabla { min-width:1000px; font-size:.8rem; }
    .fe-tabla td { vertical-align:top; }
    .fe-nw { white-space:nowrap; }
    .fe-concepto { max-width:360px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:.72rem; color:#64748b; }
    .fe-cli { margin-bottom:.2rem; }
    .fe-ya td { opacity:.6; }
    .fe-ok { color:#166534; font-size:.72rem; }
  `],
})
export class FaltantesEstadoCuentaComponent implements OnInit {
  datos: { faltantes: FaltanteEstadoCuenta[]; total: number; corridas: CorridaEstadoCuenta[] } | null = null;
  cargando = false;
  todos = false;

  private readonly meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  constructor(private svc: CuentasClientesService, private toast: ToastService) {}

  ngOnInit(): void { this.cargar(); }

  nombreMes(m: number): string { return this.meses[(m || 1) - 1] ?? String(m); }

  cargar(): void {
    this.cargando = true;
    this.svc.faltantesEstadoCuenta(this.todos).subscribe({
      next: r => { this.datos = r; this.cargando = false; },
      error: () => { this.cargando = false; this.toast.error('No se pudieron leer los estados de cuenta de la conciliación real'); },
    });
  }
}
