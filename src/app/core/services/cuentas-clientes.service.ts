import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

/** Reportes › Cuentas y clientes (2026-12-10): rastro cuenta → cliente y sugerencias de no identificados. */
export type TipoHuella = 'cuenta' | 'clabe' | 'emisor';

export interface ClienteDeCuenta {
  rfc:        string;
  nombre:     string | null;
  depositos:  number;
  total:      number;
  primerPago?: string | null;
  ultimoPago: string | null;
  facturas:   string[];
}

export interface CuentaConClientes {
  clave:      string;
  tipo:       TipoHuella;
  valor:      string;
  banco:      string | null;
  ultimoPago: string | null;
  clientes:   ClienteDeCuenta[];
}

export interface DepositoSugerido {
  id:         string;
  banco:      string;
  fecha:      string;
  deposito:   number;
  concepto:   string;
  folio:      string | null;
  numeroAutorizacion: string | null;
  huella:     { tipo: TipoHuella; valor: string };
  candidatos: ClienteDeCuenta[];
}

export interface CuentaPendienteKore {
  id:          string;
  remision:    string | null;
  factura:     string | null;
  folioFiscal: string | null;
  fecha:       string | null;
  total:       number;
  saldo:       number;
  tipoPago:    string | null;
  almacen:     string | null;
  cliente:     string;
}

export interface PendientesCliente {
  nombre:      string;
  palabra:     string;
  meses:       number;
  cuentas:     CuentaPendienteKore[];
  saldoTotal:  number;
  advertencia: string | null;
}

@Injectable({ providedIn: 'root' })
export class CuentasClientesService {
  private readonly path = '/cuentas-clientes';
  constructor(private api: ApiService) {}

  cuentas(q: string, tipo: TipoHuella | ''): Observable<{ total: number; cuentas: CuentaConClientes[]; actualizadoEn: string | null }> {
    return this.api.get(`${this.path}/cuentas`, { ...(q ? { q } : {}), ...(tipo ? { tipo } : {}) });
  }

  sugerencias(banco: string): Observable<{ resumen: { noIdentificados: number; conHuella: number; conSugerencia: number; montoConSugerencia: number }; depositos: DepositoSugerido[] }> {
    return this.api.get(`${this.path}/sugerencias`, banco ? { banco } : {});
  }

  pendientes(nombre: string): Observable<PendientesCliente> {
    return this.api.get(`${this.path}/pendientes`, { nombre });
  }

  reconstruir(): Observable<{ movimientos: number; huellas: number; relaciones: number; segundos: number; actualizadoEn: string }> {
    return this.api.post(`${this.path}/reconstruir`, {});
  }
}
