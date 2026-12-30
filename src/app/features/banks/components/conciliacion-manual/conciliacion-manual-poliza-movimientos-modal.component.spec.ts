import { TestBed } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Observable, of, throwError } from 'rxjs';

import { ConciliacionManualPolizaMovimientosModalComponent } from './conciliacion-manual-poliza-movimientos-modal.component';
import { BankConciliacionRealService } from '../../../../core/services/bank-conciliacion-real.service';
import { PolizaConMovimientosDetalle } from '../../../../core/models/conciliacion-manual.model';

// "Ver movimientos de la póliza" (pedido explícito del usuario, 2026-12-30): vista de
// SOLO LECTURA, dispara su propia llamada HTTP al recibir `polizaId` (mismo criterio que
// conciliacion-manual-vincular-modal.component.spec.ts), con la fila `esLaLineaBuscada`
// sombreada -- acá solo se verifica que la clase CSS se aplique a la fila correcta, el
// cálculo del match en sí ya está cubierto por el test del backend.
function detalle(overrides: Partial<PolizaConMovimientosDetalle> = {}): PolizaConMovimientosDetalle {
  return {
    polizaId: 348, polizaNumero: 802, tipo: 'I', fecha: '2026-10-15', estado: 'contabilizada',
    movimientos: [
      {
        id: 1, orden: 1, cuenta: { codigo: '401-01', nombre: 'Ventas' }, concepto: 'Venta (base)',
        debe: 0, haber: 862.07, centroCosto: { clave: 'MTY', sucursal: 'Monterrey' },
        serieVentaTicket: 'E0', folioVentaTicket: '260700017', facturaUuid: 'uuid-1', esLaLineaBuscada: true,
      },
      {
        id: 2, orden: 2, cuenta: { codigo: '208-01', nombre: 'IVA trasladado' }, concepto: 'IVA',
        debe: 0, haber: 137.93, centroCosto: null,
        serieVentaTicket: 'E0', folioVentaTicket: '260700017', facturaUuid: 'uuid-1', esLaLineaBuscada: false,
      },
    ],
    ...overrides,
  };
}

describe('ConciliacionManualPolizaMovimientosModalComponent', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<ConciliacionManualPolizaMovimientosModalComponent>>;
  let component: ConciliacionManualPolizaMovimientosModalComponent;
  let serviceSpy: jasmine.SpyObj<BankConciliacionRealService>;

  beforeEach(async () => {
    serviceSpy = jasmine.createSpyObj<BankConciliacionRealService>('BankConciliacionRealService', ['obtenerMovimientosPoliza']);

    await TestBed.configureTestingModule({
      imports: [CommonModule],
      declarations: [ConciliacionManualPolizaMovimientosModalComponent],
      providers: [{ provide: BankConciliacionRealService, useValue: serviceSpy }],
    }).compileComponents();

    fixture = TestBed.createComponent(ConciliacionManualPolizaMovimientosModalComponent);
    component = fixture.componentInstance;
  });

  function render(polizaId = 348, serie: string | null = 'E0', folioExterno: string | null = '260700017'): void {
    component.polizaId = polizaId;
    component.serie = serie;
    component.folioExterno = folioExterno;
    fixture.detectChanges();
  }

  it('al recibir polizaId, llama a obtenerMovimientosPoliza con polizaId/serie/folioExterno', () => {
    serviceSpy.obtenerMovimientosPoliza.and.returnValue(of(detalle()));

    render();

    expect(serviceSpy.obtenerMovimientosPoliza).toHaveBeenCalledWith(348, 'E0', '260700017');
  });

  it('muestra "Cargando…" mientras la llamada está en vuelo', () => {
    let completar!: () => void;
    serviceSpy.obtenerMovimientosPoliza.and.callFake(() => new Observable((obs) => {
      completar = () => { obs.next(detalle()); obs.complete(); };
    }));

    render();
    expect(component.cargando).toBe(true);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Cargando');

    completar();
    fixture.detectChanges();
    expect(component.cargando).toBe(false);
  });

  it('pinta la fila con esLaLineaBuscada=true con la clase cmpm-fila--resaltada, y ninguna otra', () => {
    serviceSpy.obtenerMovimientosPoliza.and.returnValue(of(detalle()));

    render();

    const filas = (fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr');
    expect(filas.length).toBe(2);
    expect(filas[0].classList.contains('cmpm-fila--resaltada')).toBe(true);
    expect(filas[1].classList.contains('cmpm-fila--resaltada')).toBe(false);
  });

  it('ninguna fila resaltada cuando ninguna línea matcheó', () => {
    const sinMatch = detalle({
      movimientos: [
        { id: 1, orden: 1, cuenta: null, concepto: 'Venta', debe: 0, haber: 100, centroCosto: null, serieVentaTicket: 'Z0', folioVentaTicket: '1', facturaUuid: null, esLaLineaBuscada: false },
      ],
    });
    serviceSpy.obtenerMovimientosPoliza.and.returnValue(of(sinMatch));

    render(348, 'E0', 'no-existe');

    const filas = (fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr');
    expect(filas[0].classList.contains('cmpm-fila--resaltada')).toBe(false);
  });

  it('muestra un mensaje de error si la llamada falla, sin lanzar', () => {
    serviceSpy.obtenerMovimientosPoliza.and.returnValue(throwError(() => ({ error: { error: 'Póliza no encontrada' } })));

    render();

    expect(component.error).toBe('Póliza no encontrada');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Póliza no encontrada');
  });

  it('click en el backdrop o Escape emiten "cerrado"', () => {
    serviceSpy.obtenerMovimientosPoliza.and.returnValue(of(detalle()));
    render();

    let cerrado = 0;
    component.cerrado.subscribe(() => { cerrado++; });

    (fixture.nativeElement.querySelector('.cmpm-backdrop') as HTMLElement).click();
    expect(cerrado).toBe(1);

    component.onEscapeKey();
    expect(cerrado).toBe(2);
  });

  it('totalDebe/totalHaber suman todas las líneas', () => {
    serviceSpy.obtenerMovimientosPoliza.and.returnValue(of(detalle()));
    render();

    expect(component.totalDebe).toBe(0);
    expect(component.totalHaber).toBeCloseTo(1000, 2);
  });

  // Bug real reportado (2026-12-30): este modal vive dentro de
  // conciliacion-manual-tabla.component.ts (ChangeDetectionStrategy.OnPush) -- la
  // respuesta HTTP llegaba, el estado se actualizaba, pero la vista se quedaba en
  // "Cargando movimientos…" hasta que el usuario interactuaba con la pantalla (lo que
  // disparaba una detección de cambios real). Sin `markForCheck()`, Angular salta el
  // subárbol del ancestro OnPush en el tick que trae la respuesta.
  it('al recibir la respuesta HTTP, llama a ChangeDetectorRef.markForCheck() (fix del bug OnPush real)', () => {
    const cdr = (component as unknown as { _cdr: ChangeDetectorRef })._cdr;
    spyOn(cdr, 'markForCheck');
    serviceSpy.obtenerMovimientosPoliza.and.returnValue(of(detalle()));

    render();

    expect(cdr.markForCheck).toHaveBeenCalled();
  });

  it('también llama a markForCheck() cuando la llamada falla', () => {
    const cdr = (component as unknown as { _cdr: ChangeDetectorRef })._cdr;
    spyOn(cdr, 'markForCheck');
    serviceSpy.obtenerMovimientosPoliza.and.returnValue(throwError(() => ({ error: { error: 'x' } })));

    render();

    expect(cdr.markForCheck).toHaveBeenCalled();
  });
});
