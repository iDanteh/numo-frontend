import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { CuentasClientesService, FichaCliente, PendientesCliente } from '../../../core/services/cuentas-clientes.service';

/**
 * Ficha de un cliente (2026-12-11, pedido del usuario: "al dar clic a un cliente ver su
 * información"): datos del catálogo y posibles duplicados, cuentas que le han pagado,
 * facturas de NUMO, depósitos sugeridos y, a petición, sus facturas con saldo en Kore.
 */
@Component({
  standalone: false,
  selector: 'app-ficha-cliente',
  templateUrl: './ficha-cliente.component.html',
})
export class FichaClienteComponent implements OnInit {
  @Input() kid: string | null = null;
  @Input() rfc: string | null = null;
  @Input() nombre: string | null = null;
  @Output() cerrar = new EventEmitter<void>();

  ficha: FichaCliente | null = null;
  cargando = true;
  error = false;
  pend: PendientesCliente | null = null;
  cargandoPend = false;
  /** Para abrir otro cliente desde la lista de duplicados sin cerrar la ficha */
  pila: { kid: string | null; rfc: string | null; nombre: string | null }[] = [];

  readonly etiquetaTipo: Record<string, string> = { cuenta: 'Cuenta BBVA', clabe: 'CLABE', emisor: 'Emisor' };

  constructor(private svc: CuentasClientesService) {}

  ngOnInit(): void { this.cargar(); }

  get titulo(): string {
    const c = this.ficha?.cliente;
    return 'Cliente · ' + (c?.nombre || c?.nombreEnFacturas || this.nombre || this.rfc || '');
  }

  /** Nombre con el que se busca en Kore (el del catálogo, si no el de las facturas) */
  get nombreKore(): string | null {
    const c = this.ficha?.cliente;
    return c?.nombre || c?.nombreEnFacturas || this.nombre || null;
  }

  cargar(): void {
    this.cargando = true; this.error = false; this.ficha = null; this.pend = null;
    this.svc.fichaCliente({ kid: this.kid, rfc: this.rfc, nombre: this.nombre }).subscribe({
      next: f => { this.ficha = f; this.cargando = false; },
      error: () => { this.cargando = false; this.error = true; },
    });
  }

  abrirOtro(c: { kid: string | null; rfc: string | null; nombre: string }): void {
    this.pila.push({ kid: this.kid, rfc: this.rfc, nombre: this.nombre });
    this.kid = c.kid; this.rfc = c.rfc; this.nombre = c.nombre;
    this.cargar();
  }

  regresar(): void {
    const p = this.pila.pop();
    if (!p) return;
    this.kid = p.kid; this.rfc = p.rfc; this.nombre = p.nombre;
    this.cargar();
  }

  verPendientes(): void {
    const n = this.nombreKore;
    if (!n) return;
    this.cargandoPend = true;
    // Primero lo guardado (al instante) y luego en vivo.
    const rfc = this.ficha?.cliente?.rfc || this.rfc || null;
    this.svc.pendientes(n, true, rfc).subscribe({ next: r => { if (r?.cuentas) this.pend = r; } });
    this.svc.pendientes(n, false, rfc).subscribe({
      next: r => { this.pend = r; this.cargandoPend = false; },
      error: () => { this.cargandoPend = false; },
    });
  }
}
