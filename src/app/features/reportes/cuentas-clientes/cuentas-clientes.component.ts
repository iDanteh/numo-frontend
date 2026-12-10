import { Component, OnInit } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import {
  CuentasClientesService, CuentaConClientes, DepositoSugerido, PendientesCliente, TipoHuella,
} from '../../../core/services/cuentas-clientes.service';

/**
 * Reportes › Cuentas y clientes (2026-12-10, pedido del usuario): rastro de qué cuenta /
 * CLABE / emisor pagó facturas de qué cliente, y para los depósitos no identificados el
 * cliente probable con sus cuentas por cobrar con saldo en Kore. Solo sugiere: la liga se
 * sigue haciendo en Bancos.
 */
@Component({
  standalone: false,
  selector: 'app-cuentas-clientes',
  templateUrl: './cuentas-clientes.component.html',
})
export class CuentasClientesComponent implements OnInit {
  vista: 'sugerencias' | 'cuentas' = 'sugerencias';

  // Sugerencias
  banco = '';
  cargandoSug = false;
  resumen: { noIdentificados: number; conHuella: number; conSugerencia: number; montoConSugerencia: number } | null = null;
  depositos: DepositoSugerido[] = [];
  /** depósito id → nombre del cliente abierto */
  abierto: Record<string, string> = {};
  /** nombre del cliente → pendientes (o 'cargando') */
  pendientes: Record<string, PendientesCliente | 'cargando' | 'error'> = {};

  // Cuentas
  q = '';
  tipo: TipoHuella | '' = '';
  cargandoCtas = false;
  cuentas: CuentaConClientes[] | null = null;
  totalCuentas = 0;
  actualizadoEn: string | null = null;
  facturasAbiertas: Record<string, boolean> = {};

  recalculando = false;

  readonly etiquetaTipo: Record<TipoHuella, string> = { cuenta: 'Cuenta BBVA', clabe: 'CLABE', emisor: 'Emisor' };

  constructor(private svc: CuentasClientesService, private toast: ToastService) {}

  ngOnInit(): void {
    this.cargarSugerencias();
  }

  cambiar(v: 'sugerencias' | 'cuentas'): void {
    this.vista = v;
    if (v === 'cuentas' && !this.cuentas) this.buscarCuentas();
  }

  cargarSugerencias(): void {
    this.cargandoSug = true;
    this.svc.sugerencias(this.banco).subscribe({
      next: r => { this.cargandoSug = false; this.resumen = r.resumen; this.depositos = r.depositos; },
      error: err => { this.cargandoSug = false; this.toast.error(err?.error?.message || 'No se pudieron traer las sugerencias'); },
    });
  }

  verPendientes(d: DepositoSugerido, nombre: string | null): void {
    if (!nombre) return;
    if (this.abierto[d.id] === nombre) { delete this.abierto[d.id]; return; }
    this.abierto[d.id] = nombre;
    const p = this.pendientes[nombre];
    if (p && p !== 'error') return;
    this.pendientes[nombre] = 'cargando';
    this.svc.pendientes(nombre).subscribe({
      next: r => { this.pendientes[nombre] = r; },
      error: err => { this.pendientes[nombre] = 'error'; this.toast.error(err?.error?.message || 'Kore no respondió'); },
    });
  }

  pendientesDe(nombre: string): PendientesCliente | null {
    const p = this.pendientes[nombre];
    return p && p !== 'cargando' && p !== 'error' ? p : null;
  }

  estado(nombre: string): 'cargando' | 'error' | 'ok' | null {
    const p = this.pendientes[nombre];
    if (!p) return null;
    return p === 'cargando' || p === 'error' ? p : 'ok';
  }

  /** El saldo (o el total) de la cuenta cuadra con el depósito (±$0.05). */
  cuadra(monto: number, deposito: number): boolean {
    return Math.abs((monto ?? 0) - (deposito ?? 0)) <= 0.05;
  }

  buscarCuentas(): void {
    this.cargandoCtas = true;
    this.svc.cuentas(this.q.trim(), this.tipo).subscribe({
      next: r => { this.cargandoCtas = false; this.cuentas = r.cuentas; this.totalCuentas = r.total; this.actualizadoEn = r.actualizadoEn; },
      error: err => { this.cargandoCtas = false; this.toast.error(err?.error?.message || 'No se pudieron traer las cuentas'); },
    });
  }

  recalcular(): void {
    this.recalculando = true;
    this.svc.reconstruir().subscribe({
      next: r => {
        this.recalculando = false;
        this.actualizadoEn = r.actualizadoEn;
        this.toast.success(`Rastro actualizado: ${r.relaciones} relaciones de ${r.huellas} cuentas (${r.segundos} s)`);
        this.cargarSugerencias();
        if (this.cuentas) this.buscarCuentas();
      },
      error: err => { this.recalculando = false; this.toast.error(err?.error?.message || 'No se pudo recalcular'); },
    });
  }

  claveFacturas(clave: string, rfc: string): string { return `${clave}|${rfc}`; }
}
