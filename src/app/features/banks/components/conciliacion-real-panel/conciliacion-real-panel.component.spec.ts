import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of, throwError, Subject } from 'rxjs';

import { ConciliacionRealPanelComponent } from './conciliacion-real-panel.component';
import { BankConciliacionRealService } from '../../../../core/services/bank-conciliacion-real.service';
import { AuthService } from '../../../../core/services/auth.service';
import {
  ConciliacionRealRun, ConciliacionRealRunListItem, ConciliacionRealCorrerResponse,
} from '../../../../core/models/conciliacion-real.model';

function fakeCorrerResponse(
  overrides: Partial<ConciliacionRealCorrerResponse> = {},
): ConciliacionRealCorrerResponse {
  return { ...fakeRun(overrides), archivoDuplicado: null, ...overrides };
}

function fakeRun(overrides: Partial<ConciliacionRealRun> = {}): ConciliacionRealRun {
  return {
    runId: 'run-1', banco: 'BBVA', year: 2026, month: 11,
    archivo: { nombre: 'estado.pdf', sha256: 'abc' },
    usuario: { userId: 'u-1', nombre: 'Ana' },
    estado: 'aplicada',
    error: null,
    recuperacionCarreraCron: null,
    resumen: { conciliado: 2, registrado: 0, diferencia: 1, ambiguo: 1, falta: 1, sobra: 1, fueraDeMes: 1 },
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
      'correr', 'listarCorridas', 'obtenerCorrida', 'revertirCorrida', 'exportarNoConciliados',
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
      // Rediseño: la plantilla ahora usa app-bank-seccion-numerada/app-bank-pdf-dropzone
      // (banks/shared/components) — mismo criterio que el resto de los specs de Bancos
      // que aíslan el componente bajo prueba de sus hijos reales (ver banks.component.spec.ts).
      schemas: [NO_ERRORS_SCHEMA],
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

  // WARNING de resiliencia (revisión 4R): badge "Match por orden" para líneas de
  // Capa 1f (match heurístico, no determinístico) — visible solo en esa categoría.
  it('muestra el badge "Match por orden" solo en líneas con capa==="1f"', () => {
    serviceSpy.listarCorridas.and.returnValue(of([]));
    abrir();
    component.corridaResultado = fakeRun({
      resumen: { conciliado: 2, registrado: 0, diferencia: 0, ambiguo: 0, falta: 0, sobra: 0, fueraDeMes: 0 },
      lineas: [
        { idx: 1, fecha: '2026-11-01T00:00:00Z', concepto: 'SPEI', deposito: 100, retiro: null, saldo: 500, numeroAutorizacion: '123', referenciaNumerica: '456', resultado: 'conciliado', movementIds: ['m-1'], capa: '1a', diferencia: 0 },
        { idx: 2, fecha: '2026-11-02T00:00:00Z', concepto: 'ORDEN DIA', deposito: 200, retiro: null, saldo: 700, numeroAutorizacion: null, referenciaNumerica: null, resultado: 'conciliado', movementIds: ['m-2'], capa: '1f', diferencia: 0 },
      ],
    });
    component.activeTab = 'conciliado';
    fixture.detectChanges();

    const badges = (fixture.nativeElement as HTMLElement).querySelectorAll('.crp-linea-capa-heuristica');
    expect(badges.length).toBe(1);
    expect(badges[0].textContent?.trim()).toBe('Match por orden');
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

  // Rediseño (dropzone compartido app-bank-pdf-dropzone, banks/shared/components):
  // unifica "elegir por click" y "arrastrar y soltar" en un solo evento de salida
  // (archivoSeleccionado) — antes había 2 caminos de código (input nativo con
  // (change) + lo que hubiera sido un 2do handler para drag&drop); ahora hay uno solo.
  describe('onPdfSeleccionado()', () => {
    it('guarda el archivo recibido del dropzone', () => {
      const file = new File(['%PDF-1.4'], 'estado.pdf', { type: 'application/pdf' });

      component.onPdfSeleccionado(file);

      expect(component.pdfFile).toBe(file);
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
      const run = fakeCorrerResponse();
      const pdfEnviado = component.pdfFile!;
      serviceSpy.correr.and.returnValue(of(run));
      serviceSpy.listarCorridas.calls.reset();
      serviceSpy.listarCorridas.and.returnValue(of([]));

      component.correr();

      expect(serviceSpy.correr).toHaveBeenCalledWith(pdfEnviado, 'BBVA', 2026, 11);
      expect(component.subiendo).toBe(false);
      expect(component.pdfFile).toBeNull();
      expect(component.corridaResultado).toEqual(run);
      expect(component.archivoDuplicadoAviso).toBeNull();
      expect(component.activeTab).toBe('conciliado');
      expect(serviceSpy.listarCorridas).toHaveBeenCalled();
    });

    it('con éxito y archivo duplicado: guarda el aviso sin bloquear la corrida', () => {
      const duplicado = { runId: 'run-viejo', banco: 'BBVA', year: 2026, month: 9, fecha: '2026-11-01T00:00:00Z' };
      serviceSpy.correr.and.returnValue(of(fakeCorrerResponse({ archivoDuplicado: duplicado })));
      serviceSpy.listarCorridas.calls.reset();
      serviceSpy.listarCorridas.and.returnValue(of([]));

      component.correr();

      expect(component.archivoDuplicadoAviso).toEqual(duplicado);
      expect(component.corridaResultado).not.toBeNull();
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

  // ── Fix 1 (BLOCKER): timeout + cancelación en correr() ──────────────────────────────────
  describe('Fix 1 (BLOCKER) — correr() con timeout', () => {
    beforeEach(() => {
      component.pdfFile = new File(['%PDF-1.4'], 'estado.pdf', { type: 'application/pdf' });
      component.banco = 'BBVA';
      component.year = 2026;
      component.month = 11;
    });

    it('si el backend nunca responde, el timeout corta la espera, muestra error claro y permite reintentar', fakeAsync(() => {
      const nuncaResponde$ = new Subject<ConciliacionRealCorrerResponse>();
      serviceSpy.correr.and.returnValue(nuncaResponde$.asObservable());

      component.correr();
      expect(component.subiendo).toBe(true);

      // Justo antes del timeout: todavía no debe haberse resuelto.
      tick(299999);
      expect(component.subiendo).toBe(true);
      expect(component.correrError).toBeNull();

      tick(1); // cruza el umbral de TIMEOUT_CORRER_MS (300000ms)

      expect(component.subiendo).toBe(false);
      expect(component.correrError).toContain('tardó demasiado');
      // Reintentable: el pdf no se limpió y subiendo quedó en false (el botón vuelve a habilitarse).
      expect(component.pdfFile).not.toBeNull();

      nuncaResponde$.complete();
    }));
  });

  // ── Fix 2 (CRITICAL): cancelación de requests en vuelo (cierre/destroy) ─────────────────
  describe('Fix 2 (CRITICAL) — cancela correr()/verCorrida()/revertir() en vuelo al cerrar o destruirse', () => {
    it('cerrar(): una respuesta tardía de correr() ya no pisa el estado tras el cierre explícito', () => {
      const run$ = new Subject<ConciliacionRealCorrerResponse>();
      serviceSpy.correr.and.returnValue(run$.asObservable());
      component.pdfFile = new File(['%PDF-1.4'], 'estado.pdf', { type: 'application/pdf' });
      component.banco = 'BBVA'; component.year = 2026; component.month = 11;

      component.correr();
      component.cerrar(); // el usuario cierra el panel ANTES de que responda el backend

      run$.next(fakeCorrerResponse());
      run$.complete();

      expect(component.corridaResultado).toBeNull();
    });

    it('visible pasa a false por el backdrop (sin pasar por cerrar()) también cancela la respuesta en vuelo', () => {
      const run$ = new Subject<ConciliacionRealCorrerResponse>();
      serviceSpy.correr.and.returnValue(run$.asObservable());
      component.pdfFile = new File(['%PDF-1.4'], 'estado.pdf', { type: 'application/pdf' });

      component.correr();

      // banks.component.html cierra el panel por el backdrop sin invocar cerrar()/closed —
      // solo cambia el Input `visible` a false (ver banks.component.html:2680).
      component.visible = false;
      component.ngOnChanges({
        visible: { currentValue: false, previousValue: true, firstChange: false, isFirstChange: () => false },
      });

      run$.next(fakeCorrerResponse());

      expect(component.corridaResultado).toBeNull();
    });

    it('ngOnDestroy(): cancela una verCorrida() en vuelo — la respuesta tardía ya ni se procesa', () => {
      const run$ = new Subject<ConciliacionRealRun>();
      serviceSpy.obtenerCorrida.and.returnValue(run$.asObservable());

      component.verCorrida({ runId: 'run-1' } as ConciliacionRealRunListItem);
      expect(component.detalleLoading).toBe(true);

      component.ngOnDestroy();
      run$.next(fakeRun());

      // La suscripción fue cortada por takeUntil ANTES de que next() pudiera entregarse —
      // ni siquiera se apaga detalleLoading, porque el callback nunca se ejecuta.
      expect(component.detalleLoading).toBe(true);
      expect(component.corridaResultado).toBeNull();
    });

    it('ngOnDestroy(): cancela un revertir() en vuelo', () => {
      const run$ = new Subject<ConciliacionRealRun>();
      serviceSpy.revertirCorrida.and.returnValue(run$.asObservable());
      const run = fakeRun({ estado: 'aplicada' });

      component.revertir(run);
      expect(component.revirtiendo).toBe(true);

      component.ngOnDestroy();
      run$.next({ ...run, estado: 'revertida' });

      expect(component.revirtiendo).toBe(true);
      expect(component.corridaResultado).toBeNull();
    });
  });

  // ── Fix 3 (CRITICAL): revertir() reconcilia el estado real ante error de red ────────────
  describe('Fix 3 (CRITICAL) — revertir(): reconciliación de estado ante error no estructurado', () => {
    it('error de negocio estructurado (err.error.error presente): NO re-consulta, muestra el mensaje directo', () => {
      const run = fakeRun({ estado: 'aplicada' });
      component.corridaResultado = run;
      serviceSpy.revertirCorrida.and.returnValue(
        throwError(() => ({ error: { error: "Solo se puede revertir la corrida 'aplicada' más reciente" } })),
      );

      component.revertir(run);

      expect(serviceSpy.obtenerCorrida).not.toHaveBeenCalled();
      expect(component.revertError).toBe("Solo se puede revertir la corrida 'aplicada' más reciente");
      expect(component.corridaResultado).toBe(run);
    });

    it('error de red genérico (sin err.error.error): re-consulta el estado real y lo refleja en pantalla', () => {
      const run = fakeRun({ estado: 'aplicada' });
      component.corridaResultado = run;
      serviceSpy.revertirCorrida.and.returnValue(throwError(() => ({ status: 0 })));
      const estadoReal = { ...run, estado: 'revertida' as const };
      serviceSpy.obtenerCorrida.and.returnValue(of(estadoReal));

      component.revertir(run);

      expect(serviceSpy.obtenerCorrida).toHaveBeenCalledWith('run-1');
      expect(component.corridaResultado).toEqual(estadoReal);
      expect(component.revertError).toContain('revertida');
    });

    it('si la re-consulta TAMBIÉN falla: dice explícitamente que el estado es INCIERTO, sin asumir éxito ni fallo', () => {
      const run = fakeRun({ estado: 'aplicada' });
      component.corridaResultado = run;
      serviceSpy.revertirCorrida.and.returnValue(throwError(() => ({ status: 0 })));
      serviceSpy.obtenerCorrida.and.returnValue(throwError(() => ({ status: 0 })));

      component.revertir(run);

      expect(component.revertError).toContain('INCIERTO');
      // No se asume ni éxito ni fallo: el estado previo no se reemplaza por una suposición.
      expect(component.corridaResultado).toBe(run);
    });
  });

  // ── Fix 4 (CRITICAL): condición de carrera filtro vs. request en vuelo ──────────────────
  describe('Fix 4 (CRITICAL) — descarta respuestas que ya no pertenecen al filtro actual', () => {
    it('correr(): si el banco cambia mientras el request está en vuelo, la respuesta tardía se descarta', () => {
      const run$ = new Subject<ConciliacionRealCorrerResponse>();
      serviceSpy.correr.and.returnValue(run$.asObservable());
      component.pdfFile = new File(['%PDF-1.4'], 'estado.pdf', { type: 'application/pdf' });
      component.banco = 'BBVA'; component.year = 2026; component.month = 11;

      component.correr();
      component.banco = 'Banamex'; // el usuario cambia el filtro antes de que responda

      run$.next(fakeCorrerResponse({ banco: 'BBVA' }));

      expect(component.corridaResultado).toBeNull();
      expect(component.subiendo).toBe(false); // igual se apaga el loading, solo se descarta el resultado
    });

    it('verCorrida(): descarta la respuesta si el año cambia mientras estaba en vuelo', () => {
      const run$ = new Subject<ConciliacionRealRun>();
      serviceSpy.obtenerCorrida.and.returnValue(run$.asObservable());

      component.verCorrida({ runId: 'run-1' } as ConciliacionRealRunListItem);
      component.year = component.year + 1;

      run$.next(fakeRun());

      expect(component.corridaResultado).toBeNull();
      expect(component.detalleLoading).toBe(false);
    });

    it('revertir(): descarta la respuesta si el mes cambia mientras estaba en vuelo', () => {
      const run$ = new Subject<ConciliacionRealRun>();
      serviceSpy.revertirCorrida.and.returnValue(run$.asObservable());
      const run = fakeRun({ estado: 'aplicada' });

      component.revertir(run);
      component.month = component.month === 12 ? 1 : component.month + 1;

      run$.next({ ...run, estado: 'revertida' });

      expect(component.corridaResultado).toBeNull();
      expect(component.revirtiendo).toBe(false);
    });

    // `[disabled]` combinado con `[(ngModel)]` en el mismo elemento lo consume la propia
    // directiva NgModel (no es un binding DOM directo) — su `setDisabledState()` real se
    // aplica dentro de un microtask interno de Angular Forms, así que hace falta esperar esa
    // estabilización antes de leer `.disabled` (mismo gotcha ya documentado en
    // banks.component.spec.ts:577-593, "selects de año/mes quedan deshabilitados...").
    it('el template deshabilita banco/año/mes mientras subiendo/detalleLoading/revirtiendo', async () => {
      serviceSpy.listarCorridas.and.returnValue(of([]));
      abrir();
      fixture.detectChanges();

      component.subiendo = true;
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const select = (fixture.nativeElement as HTMLElement).querySelector('.crp-select') as HTMLSelectElement;
      const input  = (fixture.nativeElement as HTMLElement).querySelector('.crp-input-year') as HTMLInputElement;
      expect(select.disabled).toBe(true);
      expect(input.disabled).toBe(true);
    });

    it('el header de resultado muestra el banco/año/mes del run mostrado (verificación visual)', () => {
      serviceSpy.listarCorridas.and.returnValue(of([]));
      abrir();
      component.corridaResultado = fakeRun({ banco: 'BBVA', year: 2026, month: 11 });

      expect(() => fixture.detectChanges()).not.toThrow();

      const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(texto).toContain('BBVA');
      expect(texto).toContain('Noviembre');
      expect(texto).toContain('2026');
    });
  });

  // ── Exportar no-matcheados (Excel) — mismo patrón de blob-download que
  // netpay-reporte-panel.component.spec.ts#exportar() ─────────────────────────────────────
  describe('exportarNoConciliados()', () => {
    it('el botón "Exportar no-matcheados" es visible en cuanto hay un resultado cargado', () => {
      serviceSpy.listarCorridas.and.returnValue(of([]));
      abrir();
      component.corridaResultado = fakeRun();

      fixture.detectChanges();

      const boton = (fixture.nativeElement as HTMLElement).querySelector('.btn-exportar-no-matcheados');
      expect(boton).toBeTruthy();
      expect(boton?.textContent).toContain('Exportar no-matcheados');
    });

    it('éxito: llama al servicio con el runId y dispara la descarga del blob', () => {
      const run = fakeRun();
      const blob = new Blob(['excel']);
      serviceSpy.exportarNoConciliados.and.returnValue(of(blob));
      const createObjectURLSpy = spyOn(URL, 'createObjectURL').and.returnValue('blob:fake');
      spyOn(URL, 'revokeObjectURL');

      component.exportarNoConciliados(run);

      expect(serviceSpy.exportarNoConciliados).toHaveBeenCalledWith('run-1');
      expect(createObjectURLSpy).toHaveBeenCalledWith(blob);
      expect(component.exportandoNoConciliados).toBe(false);
      expect(component.exportNoConciliadosError).toBeNull();
    });

    it('error entregado como Blob (mismo patrón que netpay-reporte-panel): lo lee como texto y muestra el mensaje real', (done) => {
      const run = fakeRun();
      const errorBlob = new Blob([JSON.stringify({ error: 'Corrida de conciliación no encontrada' })], { type: 'application/json' });
      serviceSpy.exportarNoConciliados.and.returnValue(throwError(() => ({ error: errorBlob })));

      component.exportarNoConciliados(run);

      setTimeout(() => {
        expect(component.exportNoConciliadosError).toBe('Corrida de conciliación no encontrada');
        expect(component.exportandoNoConciliados).toBe(false);
        done();
      }, 50);
    });

    it('no permite exportar 2 veces en simultáneo', () => {
      component.exportandoNoConciliados = true;

      component.exportarNoConciliados(fakeRun());

      expect(serviceSpy.exportarNoConciliados).not.toHaveBeenCalled();
    });
  });
});
