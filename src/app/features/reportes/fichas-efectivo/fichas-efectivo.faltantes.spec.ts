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

/** Apartado Faltantes con la conciliación manual (2026-12-30). */
describe('FichasEfectivoComponent: faltantes', () => {
  const guardada = { id: 'f1', folio: 12018, estado: 'vigente', sucursal: 'CEDIS', centroCostoId: 1, series: ['A0'], fechaInicio: '2026-12-23', fechaFin: '2026-12-23', createdAt: '2026-12-24T17:00:00Z', cortes: [], totales: { totalEntregar: 1000 }, bancos: [] };
  const falta = { id: 'f1', folio: 12018, estado: 'vigente', total: 1000, sumaDepositos: 900, sumaCargos: 0, cubierto: 900, diferencia: 100, cuadre: 'falta', numDepositos: 1, numCargos: 0, conciliacionHistorial: [],
    depositos: [{ id: 'm', folio: '067252', banco: 'BBVA', fecha: '2026-12-24T00:00:00Z', concepto: 'DEP', deposito: 900, retiro: null, status: 'identificado', como: 'campo' }] };
  const cm = { diferencia: 100, total: 1000, cubierto: 900, motivo: 'fueron SPEI', por: { id: '1', nombre: 'cristian' }, en: '2026-12-30T20:00:00Z' };
  const manual = { ...falta, cuadre: 'manual', conciliacionManual: cm, conciliacionHistorial: [{ ...cm, accion: 'conciliar' }] };

  async function abrir(permisos: string[], dep: unknown = falta) {
    const svc = { bancosParaFicha: () => of([]), fichaGuardada: () => of(guardada), depositosDeFicha: () => of(dep),
      conciliarFicha: jasmine.createSpy().and.returnValue(of(manual)), deshacerConciliacionFicha: jasmine.createSpy().and.returnValue(of(falta)) };
    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule], declarations: [FichasEfectivoComponent], schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: ReportesPorFacturarService, useValue: svc },
        { provide: CentrosCostoService, useValue: { list: () => of([]) } },
        { provide: EntidadActivaService, useValue: { snapshot: { rfc: 'X' }, entidadActiva$: of(null) } },
        { provide: ToastService, useValue: { error: () => {}, success: () => {} } },
        { provide: AuthService, useValue: { currentUser: { todasSucursales: true }, hasPermission: (p: string) => permisos.includes(p) } },
      ],
    }).compileComponents();
    const fx = TestBed.createComponent(FichasEfectivoComponent);
    fx.detectChanges();
    fx.componentInstance.abrir({ id: 'f1' } as never);
    fx.detectChanges();
    const caja = () => fx.nativeElement.querySelector('.fe-falt') as HTMLElement | null;
    const boton = (t: string) => Array.from(caja()!.querySelectorAll('button')).find(b => b.textContent!.includes(t));
    return { fx, svc, caja, boton };
  }
  const DEP = 'reportes:fichas-efectivo:depositos';
  const CONC = 'reportes:fichas-efectivo:conciliar';

  it('muestra el faltante y al conciliar con motivo la ficha queda conciliada', async () => {
    const { fx, svc, caja, boton } = await abrir([DEP, CONC]);
    for (const x of ['Faltantes', '$1,000.00', '$900.00', '$100.00']) expect(caja()!.innerText).toContain(x);
    boton('Conciliar manual')!.click();
    fx.detectChanges();
    fx.componentInstance.guardarConciliacion(falta as never);
    expect(svc.conciliarFicha).not.toHaveBeenCalled(); // sin motivo
    fx.componentInstance.concMotivo = ' fueron SPEI ';
    fx.componentInstance.guardarConciliacion(falta as never);
    fx.detectChanges();
    expect(svc.conciliarFicha).toHaveBeenCalledWith('X', 'f1', 'fueron SPEI', 100);
    for (const x of ['Conciliada manualmente', 'cristian', 'fueron SPEI']) expect(caja()!.innerText).toContain(x);
    expect(boton('Conciliar manual')).toBeUndefined();
    expect(boton('Quitar conciliación')).toBeDefined();
  });

  it('sin el permiso se ve el faltante pero no el botón', async () => {
    const { caja, boton } = await abrir([DEP]);
    expect(caja()!.innerText).toContain('$100.00');
    expect(boton('Conciliar')).toBeUndefined();
  });

  it('si cuadra con sus depósitos no hay apartado', async () => {
    expect((await abrir([DEP, CONC], { ...falta, diferencia: 0, cuadre: 'cuadra' })).caja()).toBeNull();
  });

  it('si la ficha cambió después de conciliarla, avisa', async () => {
    const { caja } = await abrir([DEP, CONC], { ...manual, cuadre: 'falta', diferencia: 300, conciliacionVencida: true });
    expect(caja()!.innerText).toContain('vuelve a revisarla');
  });
});
