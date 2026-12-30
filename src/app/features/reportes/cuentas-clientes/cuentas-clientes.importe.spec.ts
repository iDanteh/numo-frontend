import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { EMPTY, of } from 'rxjs';
import { CuentasClientesService } from '../../../core/services/cuentas-clientes.service';
import { ToastService } from '../../../core/services/toast.service';
import { CuentasClientesComponent } from './cuentas-clientes.component';

/** Depósito que no dice quién pagó: la única venta pendiente con ese importe, solo como sugerencia (2026-12-29). */
describe('CuentasClientesComponent: venta sugerida por importe', () => {
  const venta = { tipo: 'importe_unico', rfc: null, nombre: 'INGENIERIA INMOBILIARIA', alternativas: 0, aproximadas: [], advertencia: null, calculadoEn: '2026-12-29T18:00:00Z',
    cuentas: [{ id: 'k1', remision: 'G1-261200016', factura: 'G1-261200023', fecha: '2026-12-17T19:31:48Z', total: 723106.37, saldo: 723106.37, almacen: 'G1' }] };

  async function pantalla(alAbrir: unknown) {
    const deposito = { id: 'd1', banco: 'BBVA', fecha: '2026-12-28T00:00:00Z', deposito: 723106.37, concepto: 'SPEI RECIBIDOSCOTIABANK monomandos', folio: '067722',
      numeroAutorizacion: '149239982', huella: null, candidatos: [], motivo: 'sin_dato', clase: 'cliente', claseDetalle: 'Sin rastreabilidad', yaLigado: null, ventaSugerida: venta };
    const recalcularVenta = jasmine.createSpy().and.returnValue(of({ ventaSugerida: alAbrir, liquidacion: null, candidatos: [] }));
    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule], declarations: [CuentasClientesComponent], schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: CuentasClientesService, useValue: { catalogo: () => EMPTY, recalcularVenta,
          sugerencias: () => of({ resumen: { noIdentificados: 1, conHuella: 0, conSugerencia: 0, montoConSugerencia: 0, conVenta: 1, ventasCalculadasEn: null, porClase: {} }, depositos: [deposito] }) } },
        { provide: ToastService, useValue: { error: () => {}, success: () => {} } },
      ],
    }).compileComponents();
    const fx = TestBed.createComponent(CuentasClientesComponent);
    fx.detectChanges();
    const texto = () => { fx.detectChanges(); return (fx.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' '); };
    return { c: fx.componentInstance, texto, recalcularVenta };
  }

  it('en la lista sale la venta y avisa que solo coincide el importe; entra al filtro', async () => {
    const { c, texto } = await pantalla(venta);
    expect(texto()).toContain('G1-261200023');
    expect(texto()).toContain('INGENIERIA INMOBILIARIA');
    expect(texto()).toContain('solo coincide el importe · confirmar');
    expect(texto()).toContain('sin rastreabilidad');
    expect(c.conVentaVisibles).toBe(1);
  });

  it('al abrirlo se confirma con Kore y dice que solo es una sugerencia', async () => {
    const { c, texto, recalcularVenta } = await pantalla(venta);
    c.abrirDeposito(c.depositos[0]);
    expect(recalcularVenta).toHaveBeenCalledOnceWith('d1');
    expect(texto()).toContain('Solo es una sugerencia.');
    expect(texto()).toContain('remisión G1-261200016');
  });

  it('si en Kore ya no está pendiente, se quita', async () => {
    const { c, texto } = await pantalla(null);
    c.abrirDeposito(c.depositos[0]);
    expect(texto()).not.toContain('Venta sugerida por importe');
    expect(texto()).not.toContain('G1-261200023');
    expect(c.conVentaVisibles).toBe(0);
  });
});
