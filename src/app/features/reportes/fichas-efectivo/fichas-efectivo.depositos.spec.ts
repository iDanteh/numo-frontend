import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { CentrosCostoService } from '../../../core/services/centros-costo.service';
import { EntidadActivaService } from '../../../core/services/entidad-activa.service';
import { ReportesPorFacturarService } from '../../../core/services/reportes-por-facturar.service';
import { ToastService } from '../../../core/services/toast.service';
import { FichasEfectivoComponent } from './fichas-efectivo.component';

/** Al darle Ver a una ficha guardada, la tabla de bancos trae sus depósitos (2026-12-29). */
describe('FichasEfectivoComponent: depósitos en la tabla de bancos', () => {
  const guardada = {
    id: 'f7', folio: 12007, anio: 2026, estado: 'vigente', sucursal: 'CEDIS', centroCostoId: 1, series: ['A0'],
    fechaInicio: '2026-12-16', fechaFin: '2026-12-16', createdAt: '2026-12-17T17:46:14Z', cortes: [], totales: { totalEntregar: 364416.35 },
    bancos: [{ banco: 'Azteca', numeroCuenta: null, importe: null }, { banco: 'BBVA', numeroCuenta: '123', importe: null }],
  };
  const mov = (folio: string, banco: string, deposito: number) => ({ id: folio, folio, banco, fecha: '2026-12-17T00:00:00Z', concepto: 'DEPOSITO EN EFECTIVO', deposito, retiro: null, status: 'identificado', como: 'campo', campoFicha: '12007', capturadoPor: 'x', capturadoEn: null });
  const resumen = { id: 'f7', folio: 12007, total: 364416.35, sumaDepositos: 364416.35, sumaCargos: 0, diferencia: 0, cuadre: 'cuadra', numDepositos: 2, numCargos: 0,
    depositos: [mov('065894', 'BBVA', 161391.08), mov('066095', 'Santander', 203025.27)] };

  async function abrir(permiso: boolean, dep: unknown = resumen, ficha: unknown = guardada) {
    const svc = { bancosParaFicha: () => of([]), fichaGuardada: () => of(ficha), depositosDeFicha: jasmine.createSpy().and.returnValue(of(dep)) };
    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule], declarations: [FichasEfectivoComponent], schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: ReportesPorFacturarService, useValue: svc },
        { provide: CentrosCostoService, useValue: { list: () => of([]) } },
        { provide: EntidadActivaService, useValue: { snapshot: { rfc: 'X' }, entidadActiva$: of(null) } },
        { provide: ToastService, useValue: { error: () => {}, success: () => {} } },
        { provide: AuthService, useValue: { currentUser: { todasSucursales: true }, hasPermission: (p: string) => permiso && p === 'reportes:fichas-efectivo:depositos' } },
      ],
    }).compileComponents();
    const fx = TestBed.createComponent(FichasEfectivoComponent);
    fx.detectChanges();
    fx.componentInstance.abrir({ id: 'f7' } as never);
    fx.detectChanges();
    const tablas: HTMLElement[] = Array.from(fx.nativeElement.querySelectorAll('.fe-ficha__tabla--bancos'));
    return { svc, tablas, texto: tablas.map(t => t.innerText).join('\n') };
  }

  it('con permiso: cada banco con sus depósitos, aunque el banco no estuviera en la ficha', async () => {
    const { tablas, texto } = await abrir(true);
    expect(tablas.length).toBe(1);
    for (const x of ['Azteca', 'BBVA', '065894', '$161,391.08', 'Santander', '066095', '$203,025.27', '$364,416.35', 'Cuadra']) expect(texto).toContain(x);
  });

  it('sin depósitos relacionados: la tabla en blanco de siempre', async () => {
    const { tablas, texto } = await abrir(true, { ...resumen, depositos: [], cuadre: 'sin' });
    expect(tablas.length).toBe(1);
    expect(texto).toContain('BBVA');
    expect(texto).not.toContain('$');
    expect(texto).toContain('Sin depósitos relacionados en Bancos');
  });

  it('ficha vieja sin depósitos: dice que es lo contado y que cuadra', async () => {
    const vieja = { ...guardada, totalContado: 56041.5, totales: { totalEntregar: 56041.5 }, bancos: [{ banco: 'BBVA', numeroCuenta: '1', importe: 56041.5 }] };
    const { texto } = await abrir(true, { ...resumen, depositos: [], cuadre: 'sin' }, vieja);
    for (const x of ['$56,041.50', 'efectivo contado al guardar la ficha', 'Cuadra: lo contado', 'Sin depósitos relacionados en Bancos']) expect(texto).toContain(x);
  });

  it('sin permiso: no los pide y la tabla sale en blanco', async () => {
    const { svc, tablas, texto } = await abrir(false);
    expect(svc.depositosDeFicha).not.toHaveBeenCalled();
    expect(tablas.length).toBe(1);
    expect(texto).not.toContain('$');
  });
});
