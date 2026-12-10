import { Component, OnInit } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import {
  CuentasClientesService, CuentaConClientes, CuentaPendienteKore, DepositoSugerido, HistorialCuenta, PendientesCliente,
  ResumenSugerencias, TipoHuella,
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
  resumen: ResumenSugerencias | null = null;
  soloConVenta = false;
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
  descargando = false;

  /** clave de la cuenta → historial (o estado de carga) */
  historiales: Record<string, HistorialCuenta | 'cargando' | 'error'> = {};
  /** Cuentas (pestaña Cuentas → clientes) con su historial abierto */
  historialAbierto: Record<string, boolean> = {};
  /** Depósitos (pestaña sugerencias) con el historial de su cuenta abierto */
  historialDeposito: Record<string, boolean> = {};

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
        this.toast.success(`Rastro actualizado: ${r.relaciones} relaciones de ${r.huellas} cuentas. Las ventas sugeridas se recalculan en unos minutos.`);
        this.cargarSugerencias();
        if (this.cuentas) this.buscarCuentas();
      },
      error: err => { this.recalculando = false; this.toast.error(err?.error?.message || 'No se pudo recalcular'); },
    });
  }

  claveFacturas(clave: string, rfc: string): string { return `${clave}|${rfc}`; }

  /** Clave de la huella (igual que en el backend) a partir del tipo y valor. */
  claveHuella(tipo: TipoHuella, valor: string): string {
    return tipo === 'cuenta' ? `BBVA-CTA:${valor}` : tipo === 'clabe' ? `CLABE:${valor}` : `EMISOR:${valor}`;
  }

  private cargarHistorial(clave: string): void {
    const h = this.historiales[clave];
    if (h && h !== 'error') return;
    this.historiales[clave] = 'cargando';
    this.svc.historial(clave).subscribe({
      next: r => { this.historiales[clave] = r; },
      error: err => { this.historiales[clave] = 'error'; this.toast.error(err?.error?.message || 'No se pudo traer el historial'); },
    });
  }

  toggleHistorialCuenta(clave: string): void {
    this.historialAbierto[clave] = !this.historialAbierto[clave];
    if (this.historialAbierto[clave]) this.cargarHistorial(clave);
  }

  toggleHistorialDeposito(d: DepositoSugerido): void {
    this.historialDeposito[d.id] = !this.historialDeposito[d.id];
    if (this.historialDeposito[d.id]) this.cargarHistorial(this.claveHuella(d.huella.tipo, d.huella.valor));
  }

  historialDe(clave: string): HistorialCuenta | null {
    const h = this.historiales[clave];
    return h && h !== 'cargando' && h !== 'error' ? h : null;
  }

  estadoHistorial(clave: string): 'cargando' | 'error' | 'ok' | null {
    const h = this.historiales[clave];
    if (!h) return null;
    return h === 'cargando' || h === 'error' ? h : 'ok';
  }

  /** La cuenta por cobrar que el sistema sugiere para el depósito: su saldo (o su total) cuadra, o es parte de la suma sugerida. */
  sugerida(k: CuentaPendienteKore, d: DepositoSugerido): boolean {
    if (d.ventaSugerida?.cuentas.some(c => c.id === String(k.id))) return true;
    return this.cuadra(k.saldo, d.deposito) || this.cuadra(k.total, d.deposito);
  }

  get depositosVisibles(): DepositoSugerido[] {
    return this.soloConVenta ? this.depositos.filter(d => d.ventaSugerida?.tipo) : this.depositos;
  }

  readonly comoCuadra: Record<string, string> = { saldo: 'saldo exacto', total: 'total exacto', suma: 'suma de saldos' };

  /** Cuántas cuentas por cobrar del cliente cuadran con el depósito (para el aviso). */
  cuantasSugeridas(p: PendientesCliente, d: DepositoSugerido): number {
    return p.cuentas.filter(k => this.sugerida(k, d)).length;
  }

  descargarExcel(): void {
    this.descargando = true;
    this.svc.excel(this.q.trim(), this.tipo, this.banco).subscribe({
      next: blob => {
        this.descargando = false;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `cuentas-y-clientes-${new Date().toISOString().slice(0, 10)}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => { this.descargando = false; this.toast.error('No se pudo generar el Excel'); },
    });
  }

  readonly etiquetaStatus: Record<string, string> = {
    identificado: 'Identificado', no_identificado: 'No identificado', parcial: 'Parcial',
  };
}
