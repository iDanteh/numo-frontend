import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { of, throwError } from 'rxjs';

import { ConciliacionRealPanelComponent } from './conciliacion-real-panel.component';
import { BankConciliacionRealService } from '../../../../core/services/bank-conciliacion-real.service';
import { AuthService } from '../../../../core/services/auth.service';
import { ConciliacionRealRun, ConciliacionRealRunListItem } from '../../../../core/models/conciliacion-real.model';

function fakeRun(overrides: Partial<ConciliacionRealRun> = {}): ConciliacionRealRun {
  return {
    runId: 'run-1', banco: 'BBVA', year: 2026, month: 11,
    archivo: { nombre: 'estado.pdf', sha256: 'abc' },
    usuario: { userId: 'u-1', nombre: 'Ana' },
    estado: 'aplicada',
    error: null,
    recuperacionCarreraCron: null,
    resumen: { conciliado: 2, diferencia: 1, ambiguo: 1, falta: 1, sobra: 1, fueraDeMes: 1 },
    lineas: [
      { idx: 1, fecha: '2026-11-01T00:00:00Z', concepto: 'SPEI', deposito: 100, retiro: null, saldo: 500, numeroAutorizacion: '123', referenciaNumerica: '456', resultado: 'conciliado', movementIds: ['m-1'], capa: '1a', diferencia: 0 },
      { idx: 2, fecha: '2026-11-02T00:00:00Z', concepto: 'TPV', deposito: 200, retiro: null, saldo: 700, numeroAutorizacion: '124', referenciaNumerica: '457', resultado: 'conciliado', movementIds: ['m-2'], capa: '1a', diferencia: 0 },
      { idx: 3, fecha: '2026-11-03T00:00:00Z', concepto: 'CARGO', deposito: null, retiro: 50, saldo: 650, numeroAutorizacion: '125', referenciaNumerica: null, resultado: 'diferencia', movementIds: ['m-3'], capa: '1b', diferencia: 10 },
      { idx: 4, fecha: '2026-11-04T00:00:00Z', concepto: 'AMBIGUO', deposito: 80, retiro: null, saldo: 730, numeroAutorizacion: null, referenciaNumerica: null, resultado: 'ambiguo', movementIds: ['m-4', 'm-5'], capa: null, diferencia: null },
      { idx: 5, fecha: '2026-11-05T00:00:00Z', concepto: 'FALTA', deposito: 90, retiro: null, saldo: 820, numeroAutorizacion: null, referenciaNumerica: null, resultado: 'falta', movementIds: [], capa: null, diferencia: null },
      { idx: 6, fecha: '2026-10-31T00:00:00Z', concepto: 'FUERA', deposito: 10, retiro: null, saldo: 830, numeroAutorizacion: null, referenciaNumerica: null, resultado: 'fuera_mes', movementIds: [], capa: null, diferencia: null },
    ],
    sobraIds: ['mov-sobra-1'],
    revertidaPor: null,
    revertidaEn: null,
    createdAt: '2026-11-10T00:00:00Z',
    updatedAt: '2026-11-10T00:00:00Z',
    ...overrides,
  };
}

describe('ConciliacionRealPanelComponent — Fase 6 (TestBed, Chrome real vía Karma)', () => {
  let serviceSpy: jasmine.SpyObj<BankConciliacionRealService>;
  let authServiceSpy: jasmine.SpyObj<AuthService>;
  let component: ConciliacionRealPanelComponent;
  let fixture: import('@angular/core/testing').ComponentFixture<ConciliacionRealPanelComponent>;

  beforeEach(async () => {
    serviceSpy = jasmine.createSpyObj<BankConciliacionRealService>('BankConciliacionRealService', [
      'correr', 'listarCorridas', 'obtenerCorrida', 'revertirCorrida',
    ]);
    authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['hasPermission']);
    authServiceSpy.hasPermission.and.returnValue(true);
    serviceSpy.listarCorridas.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule],
      declarations: [ConciliacionRealPanelComponent],
      providers: [
        { provide: BankConciliacionRealService, useValue: serviceSpy },
        { provide: AuthService, useValue: authServiceSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ConciliacionRealPanelComponent);
    component = fixture.componentInstance;
  });

  function abrir(): void {
    component.visible = true;
    component.ngOnChanges({ visible: { currentValue: true, previousValue: false, firstChange: true, isFirstChange: () => true } });
  }

  it('no carga el historial hasta que visible pase a true', () => {
    expect(serviceSpy.listarCorridas).not.toHaveBeenCalled();
  });

  // Smoketest de renderizado real (fixture.detectChanges()), mismo criterio que el
  // primer test de transferencias-caja-panel.component.spec.ts — ningún otro test de
  // este archivo llama a detectChanges(), así que esta es la única cobertura real de
  // que la plantilla (bindings/pipes/*ngFor de las 6 pestañas) resuelve sin romperse.
  it('renderiza sin romperse con historial + una corrida con las 6 categorías', () => {
    serviceSpy.listarCorridas.and.returnValue(of([
      { ...fakeRun(), createdAt: '2026-11-10T00:00:00Z' } as unknown as ConciliacionRealRunListItem,
    ]));
    abrir();
    component.corridaResultado = fakeRun();

    expect(() => fixture.detectChanges()).not.toThrow();

    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Conciliado');
    expect(texto).toContain('Extra en Numo');
  });

  it('al abrir (visible=true), carga el historial del banco/año/mes por defecto', () => {
    abrir();

    expect(serviceSpy.listarCorridas).toHaveBeenCalledWith(component.banco, component.year, component.month);
    expect(component.historialLoading).toBe(false);
  });

  it('error al cargar el historial: setea historialError y apaga historialLoading', () => {
    serviceSpy.listarCorridas.and.returnValue(throwError(() => ({ error: { error: 'banco, year y month son requeridos' } })));

    abrir();

    expect(component.historialError).toBe('banco, year y month son requeridos');
    expect(component.historialLoading).toBe(false);
  });

  it('onFiltroChange(): limpia el detalle activo y recarga el historial', () => {
    abrir();
    component.corridaResultado = fakeRun();
    serviceSpy.listarCorridas.calls.reset();
    serviceSpy.listarCorridas.and.returnValue(of([]));

    component.banco = 'Banamex';
    component.onFiltroChange();

    expect(component.corridaResultado).toBeNull();
    expect(serviceSpy.listarCorridas).toHaveBeenCalledWith('Banamex', component.year, component.month);
  });

  describe('onPdfSelected()', () => {
    it('toma el primer archivo del input', () => {
      const file = new File(['%PDF-1.4'], 'estado.pdf', { type: 'application/pdf' });
      const input = { files: [file] } as unknown as HTMLInputElement;

      component.onPdfSelected({ target: input } as unknown as Event);

      expect(component.pdfFile).toBe(file);
    });

    it('sin archivos seleccionados: pdfFile queda null', () => {
      const input = { files: null } as unknown as HTMLInputElement;

      component.onPdfSelected({ target: input } as unknown as Event);

      expect(component.pdfFile).toBeNull();
    });
  });

  describe('correr()', () => {
    beforeEach(() => {
      component.pdfFile = new File(['%PDF-1.4'], 'estado.pdf', { type: 'application/pdf' });
      component.banco = 'BBVA';
      component.year = 2026;
      component.month = 11;
    });

    it('sin permiso banks:import: no llama al servicio', () => {
      authServiceSpy.hasPermission.and.returnValue(false);

      component.correr();

      expect(serviceSpy.correr).not.toHaveBeenCalled();
    });

    it('sin pdf seleccionado: no llama al servicio', () => {
      component.pdfFile = null;

      component.correr();

      expect(serviceSpy.correr).not.toHaveBeenCalled();
    });

    it('con éxito: guarda el resultado, limpia el pdf y recarga el historial', () => {
      const run = fakeRun();
      const pdfEnviado = component.pdfFile!;
      serviceSpy.correr.and.returnValue(of(run));
      serviceSpy.listarCorridas.calls.reset();
      serviceSpy.listarCorridas.and.returnValue(of([]));

      component.correr();

      expect(serviceSpy.correr).toHaveBeenCalledWith(pdfEnviado, 'BBVA', 2026, 11);
      expect(component.subiendo).toBe(false);
      expect(component.pdfFile).toBeNull();
      expect(component.corridaResultado).toEqual(run);
      expect(component.activeTab).toBe('conciliado');
      expect(serviceSpy.listarCorridas).toHaveBeenCalled();
    });

    it('con error de negocio: muestra el mensaje y apaga subiendo', () => {
      serviceSpy.correr.and.returnValue(throwError(() => ({ error: { error: 'ESTADO_CUENTA_INCONSISTENTE' } })));

      component.correr();

      expect(component.correrError).toBe('ESTADO_CUENTA_INCONSISTENTE');
      expect(component.subiendo).toBe(false);
    });

    it('no permite correr 2 veces en simultáneo', () => {
      component.subiendo = true;

      component.correr();

      expect(serviceSpy.correr).not.toHaveBeenCalled();
    });
  });

  describe('verCorrida()', () => {
    it('con éxito: reemplaza corridaResultado y resetea activeTab', () => {
      const run = fakeRun({ estado: 'reemplazada' });
      serviceSpy.obtenerCorrida.and.returnValue(of(run));
      component.activeTab = 'falta';

      component.verCorrida({ runId: 'run-1' } as ConciliacionRealRunListItem);

      expect(serviceSpy.obtenerCorrida).toHaveBeenCalledWith('run-1');
      expect(component.corridaResultado).toEqual(run);
      expect(component.activeTab).toBe('conciliado');
      expect(component.detalleLoading).toBe(false);
    });

    it('con error: setea detalleError', () => {
      serviceSpy.obtenerCorrida.and.returnValue(throwError(() => ({ error: { error: 'Corrida de conciliación no encontrada' } })));

      component.verCorrida({ runId: 'run-x' } as ConciliacionRealRunListItem);

      expect(component.detalleError).toBe('Corrida de conciliación no encontrada');
      expect(component.detalleLoading).toBe(false);
    });
  });

  describe('lineasActivas / sobraIdsActivos / countFor() — las 6 pestañas', () => {
    beforeEach(() => { component.corridaResultado = fakeRun(); });

    it('filtra las líneas por la pestaña activa', () => {
      component.activeTab = 'conciliado';
      expect(component.lineasActivas.map(l => l.idx)).toEqual([1, 2]);

      component.activeTab = 'diferencia';
      expect(component.lineasActivas.map(l => l.idx)).toEqual([3]);

      component.activeTab = 'ambiguo';
      expect(component.lineasActivas.map(l => l.idx)).toEqual([4]);

      component.activeTab = 'falta';
      expect(component.lineasActivas.map(l => l.idx)).toEqual([5]);

      component.activeTab = 'fuera_mes';
      expect(component.lineasActivas.map(l => l.idx)).toEqual([6]);
    });

    it('"sobra" no tiene líneas (vive en sobraIds, no en lineas[])', () => {
      component.activeTab = 'sobra';
      expect(component.lineasActivas).toEqual([]);
      expect(component.sobraIdsActivos).toEqual(['mov-sobra-1']);
    });

    it('countFor() lee el resumen — "fuera_mes" mapea a resumen.fueraDeMes', () => {
      expect(component.countFor('conciliado')).toBe(2);
      expect(component.countFor('diferencia')).toBe(1);
      expect(component.countFor('ambiguo')).toBe(1);
      expect(component.countFor('falta')).toBe(1);
      expect(component.countFor('sobra')).toBe(1);
      expect(component.countFor('fuera_mes')).toBe(1);
    });

    it('countFor() sin corrida activa: 0 para cualquier pestaña', () => {
      component.corridaResultado = null;
      expect(component.countFor('conciliado')).toBe(0);
    });
  });

  describe('puedeRevertir() / revertir()', () => {
    it('false sin corrida', () => {
      expect(component.puedeRevertir(null)).toBe(false);
    });

    it('false si la corrida no está "aplicada"', () => {
      expect(component.puedeRevertir(fakeRun({ estado: 'revertida' }))).toBe(false);
    });

    it('false sin permiso banks:admin', () => {
      authServiceSpy.hasPermission.and.returnValue(false);
      expect(component.puedeRevertir(fakeRun({ estado: 'aplicada' }))).toBe(false);
    });

    it('true con corrida aplicada y permiso banks:admin', () => {
      expect(component.puedeRevertir(fakeRun({ estado: 'aplicada' }))).toBe(true);
    });

    it('revertir(): con éxito actualiza corridaResultado y recarga el historial', () => {
      const run = fakeRun({ estado: 'aplicada' });
      const revertida = { ...run, estado: 'revertida' as const };
      serviceSpy.revertirCorrida.and.returnValue(of(revertida));
      serviceSpy.listarCorridas.calls.reset();
      serviceSpy.listarCorridas.and.returnValue(of([]));

      component.revertir(run);

      expect(serviceSpy.revertirCorrida).toHaveBeenCalledWith('run-1');
      expect(component.corridaResultado).toEqual(revertida);
      expect(component.revirtiendo).toBe(false);
      expect(serviceSpy.listarCorridas).toHaveBeenCalled();
    });

    it('revertir(): con error de negocio muestra el mensaje', () => {
      const run = fakeRun({ estado: 'aplicada' });
      serviceSpy.revertirCorrida.and.returnValue(
        throwError(() => ({ error: { error: "Solo se puede revertir la corrida 'aplicada' más reciente" } })),
      );

      component.revertir(run);

      expect(component.revertError).toBe("Solo se puede revertir la corrida 'aplicada' más reciente");
      expect(component.revirtiendo).toBe(false);
    });

    it('revertir(): sin permiso banks:admin no llama al servicio', () => {
      authServiceSpy.hasPermission.and.returnValue(false);

      component.revertir(fakeRun({ estado: 'aplicada' }));

      expect(serviceSpy.revertirCorrida).not.toHaveBeenCalled();
    });

    it('revertir(): no permite 2 veces en simultáneo', () => {
      component.revirtiendo = true;

      component.revertir(fakeRun({ estado: 'aplicada' }));

      expect(serviceSpy.revertirCorrida).not.toHaveBeenCalled();
    });
  });

  it('cerrar(): emite closed', () => {
    const spy = spyOn(component.closed, 'emit');

    component.cerrar();

    expect(spy).toHaveBeenCalled();
  });
});
