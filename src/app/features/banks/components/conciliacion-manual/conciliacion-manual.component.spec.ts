import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of, throwError, Subject, NEVER } from 'rxjs';

import { ConciliacionManualComponent } from './conciliacion-manual.component';
import { BankConciliacionRealService } from '../../../../core/services/bank-conciliacion-real.service';
import { BankService } from '../../../../core/services/bank.service';
import { DiferenciaUmbralService } from '../../../../core/services/diferencia-umbral.service';
import { ConciliacionRealRunListItem } from '../../../../core/models/conciliacion-real.model';
import { CruceConPolizasResponse, ConciliacionBorradorSnapshot } from '../../../../core/models/conciliacion-manual.model';

function fakeBankServiceSpy(): jasmine.SpyObj<BankService> {
  return jasmine.createSpyObj<BankService>('BankService', ['setJustificacionManual', 'deleteJustificacionManual']);
}

function fakeUmbralServiceSpy(): jasmine.SpyObj<DiferenciaUmbralService> {
  const spy = jasmine.createSpyObj<DiferenciaUmbralService>('DiferenciaUmbralService', ['listar', 'crear', 'actualizar', 'eliminar']);
  spy.listar.and.returnValue(of([]));
  return spy;
}

function fakeItem(overrides: Partial<ConciliacionRealRunListItem> = {}): ConciliacionRealRunListItem {
  return {
    runId: 'run-1', banco: 'BBVA', year: 2026, month: 10,
    archivo: { nombre: 'estado.pdf', sha256: 'abc' },
    usuario: { userId: 'u-1', nombre: 'Ana' },
    estado: 'aplicada',
    error: null,
    recuperacionCarreraCron: null,
    resumen: { conciliado: 2, registrado: 0, diferencia: 0, ambiguo: 0, falta: 0, sobra: 0, fueraDeMes: 0 },
    revertidaPor: null,
    revertidaEn: null,
    createdAt: '2026-10-10T00:00:00Z',
    updatedAt: '2026-10-10T00:00:00Z',
    ...overrides,
  } as ConciliacionRealRunListItem;
}

const FAKE_CRUCE: CruceConPolizasResponse = {
  runId: 'run-1', banco: 'BBVA', year: 2026, month: 10,
  lineas: [{
    idx: 0, resultado: 'registrado', fecha: '2026-10-02', concepto: 'PAGO E0', deposito: 1234.56, retiro: null, diferencia: null,
    movimientos: [{
      movementId: 'mov-1',
      folioNumo: 'NM-000123',
      ficha: null,
      fichaEfectivoLinks: [],
      saldoErp: null,
      justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null,
      identificadoPorFuenteEspecial: false, status: null,
      cxcs: [{ erpId: 'CXC-1', serie: 'E0', folioExterno: '260700017', folioFiscal: null, polizas: [] }],
    }],
  }],
};

describe('ConciliacionManualComponent (TestBed, Chrome real vía Karma)', () => {
  let serviceSpy: jasmine.SpyObj<BankConciliacionRealService>;
  let bankServiceSpy: jasmine.SpyObj<BankService>;
  let umbralServiceSpy: jasmine.SpyObj<DiferenciaUmbralService>;
  let component: ConciliacionManualComponent;
  let fixture: import('@angular/core/testing').ComponentFixture<ConciliacionManualComponent>;

  beforeEach(async () => {
    serviceSpy = jasmine.createSpyObj<BankConciliacionRealService>('BankConciliacionRealService', [
      'listarCorridas', 'obtenerCrucePolizas', 'exportarPolizaNi', 'obtenerCruceSinEstadoCuenta',
      'listarSnapshotsBorrador', 'guardarSnapshotBorrador',
    ]);
    serviceSpy.listarCorridas.and.returnValue(of([fakeItem()]));
    // Default: cualquier auto-selección de la corrida más reciente (ver
    // `_cargarHistorial`) que dispare `fixture.detectChanges()` tiene una
    // respuesta real con la que trabajar, sin que cada test deba configurarla.
    serviceSpy.obtenerCrucePolizas.and.returnValue(of(FAKE_CRUCE));
    // Default: verSinEstadoCuenta() siempre dispara _cargarSnapshotsBorrador() en
    // paralelo -- sin esto, cualquier test de ese modo que no la configure explícita
    // recibiría `undefined` en vez de un Observable.
    serviceSpy.listarSnapshotsBorrador.and.returnValue(of([]));
    bankServiceSpy = fakeBankServiceSpy();
    umbralServiceSpy = fakeUmbralServiceSpy();

    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule],
      declarations: [ConciliacionManualComponent],
      providers: [
        { provide: BankConciliacionRealService, useValue: serviceSpy },
        { provide: BankService, useValue: bankServiceSpy },
        { provide: DiferenciaUmbralService, useValue: umbralServiceSpy },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      ],
      schemas: [NO_ERRORS_SCHEMA], // child components (tabla/cruce-detalle) ya tienen specs propios
    }).compileComponents();

    fixture = TestBed.createComponent(ConciliacionManualComponent);
    component = fixture.componentInstance;
  });

  it('ngOnInit: carga el historial del banco/año/mes por defecto', () => {
    fixture.detectChanges();
    expect(serviceSpy.listarCorridas).toHaveBeenCalledWith(component.banco, component.year, component.month);
    expect(component.historial.length).toBe(1);
  });

  it('ngOnInit: carga los umbrales de Diferencia (una sola vez, no dependen de banco/mes)', () => {
    const UMBRAL = { _id: 'u-1', nombre: 'Centavos', limiteSuperior: 1, creadoPor: { userId: null, nombre: null } };
    umbralServiceSpy.listar.and.returnValue(of([UMBRAL]));

    fixture.detectChanges();

    expect(umbralServiceSpy.listar).toHaveBeenCalledTimes(1);
    expect(component.umbrales).toEqual([UMBRAL]);
  });

  it('error al cargar umbrales: no rompe la pantalla, queda lista vacía', () => {
    umbralServiceSpy.listar.and.returnValue(throwError(() => ({ error: { error: 'boom' } })));
    fixture.detectChanges();
    expect(component.umbrales).toEqual([]);
    expect(component.historial.length).toBe(1); // el resto de la pantalla sigue funcionando
  });

  it('historial vacío: no es error, solo lista vacía (y no intenta auto-seleccionar nada)', () => {
    serviceSpy.listarCorridas.and.returnValue(of([]));
    fixture.detectChanges();
    expect(component.historial).toEqual([]);
    expect(component.historialError).toBeNull();
    expect(component.runIdSeleccionado).toBeNull();
    expect(serviceSpy.obtenerCrucePolizas).not.toHaveBeenCalled();
  });

  it('error al cargar historial: setea historialError con el mensaje del backend', () => {
    serviceSpy.listarCorridas.and.returnValue(throwError(() => ({ error: { error: 'boom' } })));
    fixture.detectChanges();
    expect(component.historialError).toBe('boom');
  });

  it('ngOnInit: con historial existente, auto-selecciona la corrida más reciente (mismo flujo que verCruce)', () => {
    fixture.detectChanges();

    expect(serviceSpy.obtenerCrucePolizas).toHaveBeenCalledWith('run-1');
    expect(component.runIdSeleccionado).toBe('run-1');
    expect(component.cruce).toEqual(FAKE_CRUCE);
  });

  it('auto-selección: prefiere la corrida "aplicada" aunque no sea la primera del array (más reciente por createdAt desc)', () => {
    serviceSpy.listarCorridas.and.returnValue(of([
      fakeItem({ runId: 'run-mas-nueva-pero-fallida', estado: 'fallida' }),
      fakeItem({ runId: 'run-aplicada', estado: 'aplicada' }),
    ]));

    fixture.detectChanges();

    expect(serviceSpy.obtenerCrucePolizas).toHaveBeenCalledWith('run-aplicada');
    expect(component.runIdSeleccionado).toBe('run-aplicada');
  });

  it('onFiltroChange: limpia la corrida/cruce/historial seleccionados sincrónicamente (condición de carrera: ' +
     'un ítem del banco/mes anterior no debe quedar clickeable mientras carga el nuevo), y al llegar la ' +
     'respuesta auto-selecciona la corrida más reciente', () => {
    fixture.detectChanges();
    expect(component.runIdSeleccionado).toBe('run-1'); // ya auto-seleccionada por ngOnInit

    const historial$ = new Subject<ConciliacionRealRunListItem[]>();
    serviceSpy.listarCorridas.and.returnValue(historial$.asObservable());

    component.banco = 'Banamex';
    component.onFiltroChange();

    // Sincrónico, ANTES de que responda el historial del nuevo filtro.
    expect(component.runIdSeleccionado).toBeNull();
    expect(component.cruce).toBeNull();
    expect(component.historial).toEqual([]);
    expect(serviceSpy.listarCorridas).toHaveBeenCalledWith('Banamex', component.year, component.month);

    historial$.next([fakeItem({ runId: 'run-2' })]);

    expect(component.runIdSeleccionado).toBe('run-2');
    expect(component.cruce).toEqual(FAKE_CRUCE);
  });

  it('verCruce: pide el cruce con pólizas del runId elegido y lo expone', () => {
    fixture.detectChanges();
    serviceSpy.obtenerCrucePolizas.and.returnValue(of(FAKE_CRUCE));

    component.verCruce(fakeItem({ runId: 'run-1' }));

    expect(serviceSpy.obtenerCrucePolizas).toHaveBeenCalledWith('run-1');
    expect(component.runIdSeleccionado).toBe('run-1');
    expect(component.cruce).toEqual(FAKE_CRUCE);
    expect(component.cruceLoading).toBe(false);
  });

  it('verCruce: error -> cruceError con el mensaje del backend, cruce queda null', () => {
    fixture.detectChanges();
    serviceSpy.obtenerCrucePolizas.and.returnValue(throwError(() => ({ error: { error: 'No se encontró la corrida' } })));

    component.verCruce(fakeItem({ runId: 'run-1' }));

    expect(component.cruceError).toBe('No se encontró la corrida');
    expect(component.cruce).toBeNull();
  });

  it('verCruce: una respuesta tardía de una corrida YA NO seleccionada no pisa el cruce actual', () => {
    fixture.detectChanges();
    const respuesta$ = new Subject<CruceConPolizasResponse>();
    serviceSpy.obtenerCrucePolizas.and.returnValue(respuesta$.asObservable());

    component.verCruce(fakeItem({ runId: 'run-viejo' }));
    // El usuario elige OTRA corrida antes de que la primera responda.
    component.runIdSeleccionado = 'run-nuevo';

    respuesta$.next(FAKE_CRUCE);

    expect(component.cruce).toBeNull();
  });

  // Conciliación Manual SIN estado de cuenta cargado (decisión de sesión 2026-12-24,
  // "Opción B"): vista en vivo sobre BankMovement, sin ConciliacionRealRun detrás --
  // `runIdSeleccionado` se mantiene null a propósito, `modoSinEstadoCuenta` es la señal
  // explícita de que el bloque principal (loading/error/tabla) debe mostrarse.
  describe('verSinEstadoCuenta (modo "sin estado de cuenta")', () => {
    const FAKE_CRUCE_SIN_ESTADO: CruceConPolizasResponse = { ...FAKE_CRUCE, runId: null };

    it('pide el cruce sin estado de cuenta y lo expone, sin tocar runIdSeleccionado', () => {
      serviceSpy.listarCorridas.and.returnValue(of([])); // sin corridas reales para este banco/mes
      fixture.detectChanges();
      serviceSpy.obtenerCruceSinEstadoCuenta.and.returnValue(of(FAKE_CRUCE_SIN_ESTADO));

      component.verSinEstadoCuenta();

      expect(serviceSpy.obtenerCruceSinEstadoCuenta).toHaveBeenCalledWith(component.banco, component.year, component.month);
      expect(component.runIdSeleccionado).toBeNull();
      expect(component.modoSinEstadoCuenta).toBe(true);
      expect(component.cruce).toEqual(FAKE_CRUCE_SIN_ESTADO);
      expect(component.cruceLoading).toBe(false);
    });

    it('error -> cruceError con el mensaje del backend, cruce queda null', () => {
      serviceSpy.listarCorridas.and.returnValue(of([]));
      fixture.detectChanges();
      serviceSpy.obtenerCruceSinEstadoCuenta.and.returnValue(throwError(() => ({ error: { error: 'boom' } })));

      component.verSinEstadoCuenta();

      expect(component.cruceError).toBe('boom');
      expect(component.cruce).toBeNull();
    });

    it('onFiltroChange resetea modoSinEstadoCuenta (volver al estado vacío normal al cambiar de banco/mes)', () => {
      serviceSpy.listarCorridas.and.returnValue(of([]));
      fixture.detectChanges();
      serviceSpy.obtenerCruceSinEstadoCuenta.and.returnValue(of(FAKE_CRUCE_SIN_ESTADO));
      component.verSinEstadoCuenta();
      expect(component.modoSinEstadoCuenta).toBe(true);

      component.banco = 'Banamex';
      component.onFiltroChange();

      expect(component.modoSinEstadoCuenta).toBe(false);
    });

    it('verCruce (elegir una corrida real) resetea modoSinEstadoCuenta a false', () => {
      serviceSpy.listarCorridas.and.returnValue(of([]));
      fixture.detectChanges();
      serviceSpy.obtenerCruceSinEstadoCuenta.and.returnValue(of(FAKE_CRUCE_SIN_ESTADO));
      component.verSinEstadoCuenta();
      expect(component.modoSinEstadoCuenta).toBe(true);

      serviceSpy.obtenerCrucePolizas.and.returnValue(of(FAKE_CRUCE));
      component.verCruce(fakeItem({ runId: 'run-1' }));

      expect(component.modoSinEstadoCuenta).toBe(false);
      expect(component.runIdSeleccionado).toBe('run-1');
    });

    it('guardarJustificacionManual, en este modo, recarga vía verSinEstadoCuenta (no verCruce)', () => {
      serviceSpy.listarCorridas.and.returnValue(of([]));
      fixture.detectChanges();
      serviceSpy.obtenerCruceSinEstadoCuenta.and.returnValue(of(FAKE_CRUCE_SIN_ESTADO));
      component.verSinEstadoCuenta();
      serviceSpy.obtenerCruceSinEstadoCuenta.calls.reset();
      bankServiceSpy.setJustificacionManual.and.returnValue(of({
        _id: 'mov-1', justificacionManual: 'nota', justificacionManualBy: 'u-1',
        justificacionManualNombre: 'Ana', justificacionManualAt: '2026-12-22T10:00:00.000Z',
      }));

      component.guardarJustificacionManual({ movimiento: FAKE_CRUCE.lineas[0].movimientos[0], nota: 'nota' });

      expect(serviceSpy.obtenerCruceSinEstadoCuenta).toHaveBeenCalledWith(component.banco, component.year, component.month);
      expect(serviceSpy.obtenerCrucePolizas).not.toHaveBeenCalled();
    });
  });

  // "Guardar progreso" + lista de snapshots (decisión de sesión 2026-12-29,
  // persistencia sin estado de cuenta) -- solo tiene sentido en modoSinEstadoCuenta.
  describe('snapshots de borrador (guardar progreso)', () => {
    const FAKE_SNAPSHOT: ConciliacionBorradorSnapshot = {
      dia: '2026-12-29T12:00:00.000Z', origen: 'manual', usuario: { userId: 'u-1', nombre: 'Ana' },
      resumen: { registrado: 3, diferencia: 1, total: 4 },
    };

    function entrarEnModoSinEstadoCuenta(): void {
      serviceSpy.listarCorridas.and.returnValue(of([]));
      fixture.detectChanges();
      serviceSpy.obtenerCruceSinEstadoCuenta.and.returnValue(of({ ...FAKE_CRUCE, runId: null }));
      component.verSinEstadoCuenta();
    }

    it('verSinEstadoCuenta: también carga la lista de snapshots guardados', () => {
      serviceSpy.listarSnapshotsBorrador.and.returnValue(of([FAKE_SNAPSHOT]));

      entrarEnModoSinEstadoCuenta();

      expect(serviceSpy.listarSnapshotsBorrador).toHaveBeenCalledWith(component.banco, component.year, component.month);
      expect(component.snapshotsBorrador).toEqual([FAKE_SNAPSHOT]);
      expect(component.snapshotsBorradorLoading).toBe(false);
    });

    it('carga de snapshots: error -> snapshotsBorradorError con el mensaje del backend', () => {
      serviceSpy.listarSnapshotsBorrador.and.returnValue(throwError(() => ({ error: { error: 'boom' } })));

      entrarEnModoSinEstadoCuenta();

      expect(component.snapshotsBorradorError).toBe('boom');
    });

    it('guardarProgresoBorrador: llama al servicio y, al resolver, recarga la lista de snapshots', () => {
      entrarEnModoSinEstadoCuenta();
      serviceSpy.listarSnapshotsBorrador.calls.reset();
      serviceSpy.listarSnapshotsBorrador.and.returnValue(of([FAKE_SNAPSHOT]));
      serviceSpy.guardarSnapshotBorrador.and.returnValue(of(FAKE_SNAPSHOT));

      component.guardarProgresoBorrador();

      expect(serviceSpy.guardarSnapshotBorrador).toHaveBeenCalledWith(component.banco, component.year, component.month);
      expect(serviceSpy.listarSnapshotsBorrador).toHaveBeenCalledWith(component.banco, component.year, component.month);
      expect(component.snapshotsBorrador).toEqual([FAKE_SNAPSHOT]);
      expect(component.guardandoSnapshotBorrador).toBe(false);
      expect(component.guardarSnapshotBorradorError).toBeNull();
    });

    it('guardarProgresoBorrador: error -> guardarSnapshotBorradorError con el mensaje del backend, no recarga la lista', () => {
      entrarEnModoSinEstadoCuenta();
      serviceSpy.listarSnapshotsBorrador.calls.reset();
      serviceSpy.guardarSnapshotBorrador.and.returnValue(throwError(() => ({ error: { error: 'No se pudo guardar' } })));

      component.guardarProgresoBorrador();

      expect(component.guardarSnapshotBorradorError).toBe('No se pudo guardar');
      expect(component.guardandoSnapshotBorrador).toBe(false);
      expect(serviceSpy.listarSnapshotsBorrador).not.toHaveBeenCalled();
    });

    it('onFiltroChange: resetea guardandoSnapshotBorrador aunque la petición en vuelo nunca responda ' +
       '(bug real: takeUntil(_cancelarEnVuelo$) cancela el Observable sin next/error, el botón quedaba ' +
       'en "Guardando…" para siempre)', () => {
      entrarEnModoSinEstadoCuenta();
      serviceSpy.guardarSnapshotBorrador.and.returnValue(NEVER);

      component.guardarProgresoBorrador();
      expect(component.guardandoSnapshotBorrador).toBe(true);

      component.banco = 'Banamex';
      component.onFiltroChange();

      expect(component.guardandoSnapshotBorrador).toBe(false);
    });

    it('panel "Progreso guardado" colapsado por default; el toggle lo muestra/oculta', () => {
      entrarEnModoSinEstadoCuenta();
      expect(component.mostrarProgresoBorrador).toBe(false);

      component.mostrarProgresoBorrador = !component.mostrarProgresoBorrador;
      expect(component.mostrarProgresoBorrador).toBe(true);

      component.mostrarProgresoBorrador = !component.mostrarProgresoBorrador;
      expect(component.mostrarProgresoBorrador).toBe(false);
    });

    it('onFiltroChange: vuelve a colapsar el panel "Progreso guardado"', () => {
      entrarEnModoSinEstadoCuenta();
      component.mostrarProgresoBorrador = true;

      component.banco = 'Banamex';
      component.onFiltroChange();

      expect(component.mostrarProgresoBorrador).toBe(false);
    });

    // Aviso "sin estado de cuenta" (pedido explícito del usuario, 2026-12-30): a
    // diferencia de "Progreso guardado", éste NO se resetea al cambiar de banco/mes --
    // es una preferencia de sesión del usuario ("no quiero que me estorbe"), no algo
    // atado al contexto que se esté viendo.
    it('aviso "sin estado de cuenta" expandido por default; el botón lo colapsa/reabre', () => {
      entrarEnModoSinEstadoCuenta();
      expect(component.sinEstadoCuentaBannerColapsado).toBe(false);

      component.sinEstadoCuentaBannerColapsado = true;
      expect(component.sinEstadoCuentaBannerColapsado).toBe(true);

      component.sinEstadoCuentaBannerColapsado = false;
      expect(component.sinEstadoCuentaBannerColapsado).toBe(false);
    });

    it('onFiltroChange NO resetea el colapso del aviso "sin estado de cuenta" (preferencia de sesión)', () => {
      entrarEnModoSinEstadoCuenta();
      component.sinEstadoCuentaBannerColapsado = true;

      component.banco = 'Banamex';
      component.onFiltroChange();

      expect(component.sinEstadoCuentaBannerColapsado).toBe(true);
    });

    it('onFiltroChange: limpia snapshotsBorrador y sus errores', () => {
      entrarEnModoSinEstadoCuenta();
      component.snapshotsBorrador = [FAKE_SNAPSHOT];
      component.snapshotsBorradorError = 'algo';
      component.guardarSnapshotBorradorError = 'algo';

      component.banco = 'Banamex';
      component.onFiltroChange();

      expect(component.snapshotsBorrador).toEqual([]);
      expect(component.snapshotsBorradorError).toBeNull();
      expect(component.guardarSnapshotBorradorError).toBeNull();
    });
  });

  describe('historial drawer: carrera cerrar/reabrir', () => {
    it('reabrir el drawer dentro de los 200ms de haberlo cerrado cancela el cierre pendiente', fakeAsync(() => {
      fixture.detectChanges();

      component.abrirHistorialDrawer();
      expect(component.historialDrawerAbierto).toBe(true);

      component.cerrarHistorialDrawer();
      tick(50); // el usuario reabre ANTES de que el timeout de 200ms dispare
      component.abrirHistorialDrawer();

      tick(200); // deja pasar el timeout original del primer cierre
      expect(component.historialDrawerAbierto).toBe(true);
      expect(component.historialDrawerVisible).toBe(true);
    }));

    it('sin reapertura, cerrar el drawer sí lo cierra tras los 200ms (comportamiento normal intacto)', fakeAsync(() => {
      fixture.detectChanges();

      component.abrirHistorialDrawer();
      component.cerrarHistorialDrawer();
      tick(200);

      expect(component.historialDrawerAbierto).toBe(false);
    }));
  });

  // Justificación manual (pedido explícito del usuario, 2026-12-22): único punto de
  // escritura de esta pantalla, delegado a BankService (no BankConciliacionRealService,
  // que sigue siendo exclusivamente de lectura).
  describe('justificación manual', () => {
    const MOV = FAKE_CRUCE.lineas[0].movimientos[0];

    it('guardarJustificacionManual: llama a bankService.setJustificacionManual y, al resolver, recarga el cruce', () => {
      fixture.detectChanges(); // auto-selecciona run-1
      bankServiceSpy.setJustificacionManual.and.returnValue(of({
        _id: 'mov-1', justificacionManual: 'nota', justificacionManualBy: 'u-1',
        justificacionManualNombre: 'Ana', justificacionManualAt: '2026-12-22T10:00:00.000Z',
      }));
      serviceSpy.obtenerCrucePolizas.calls.reset();

      component.guardarJustificacionManual({ movimiento: MOV, nota: 'nota' });

      expect(bankServiceSpy.setJustificacionManual).toHaveBeenCalledWith('mov-1', 'nota');
      expect(serviceSpy.obtenerCrucePolizas).toHaveBeenCalledWith('run-1'); // recarga la corrida vigente
      expect(component.justificacionError).toBeNull();
    });

    it('guardarJustificacionManual: error -> justificacionError con el mensaje del backend, no recarga', () => {
      fixture.detectChanges();
      bankServiceSpy.setJustificacionManual.and.returnValue(throwError(() => ({ error: { error: 'Este movimiento ya tiene una CxC o ficha vinculada' } })));
      serviceSpy.obtenerCrucePolizas.calls.reset();

      component.guardarJustificacionManual({ movimiento: MOV, nota: 'nota' });

      expect(component.justificacionError).toBe('Este movimiento ya tiene una CxC o ficha vinculada');
      expect(serviceSpy.obtenerCrucePolizas).not.toHaveBeenCalled();
    });

    it('eliminarJustificacionManual: llama a bankService.deleteJustificacionManual y, al resolver, recarga el cruce', () => {
      fixture.detectChanges();
      bankServiceSpy.deleteJustificacionManual.and.returnValue(of({
        _id: 'mov-1', justificacionManual: null, justificacionManualBy: null,
        justificacionManualNombre: null, justificacionManualAt: null,
      }));
      serviceSpy.obtenerCrucePolizas.calls.reset();

      component.eliminarJustificacionManual(MOV);

      expect(bankServiceSpy.deleteJustificacionManual).toHaveBeenCalledWith('mov-1');
      expect(serviceSpy.obtenerCrucePolizas).toHaveBeenCalledWith('run-1');
    });

    it('eliminarJustificacionManual: error -> justificacionError con el mensaje del backend', () => {
      fixture.detectChanges();
      bankServiceSpy.deleteJustificacionManual.and.returnValue(throwError(() => ({ error: { error: 'Solo el usuario que la registró o un administrador puede eliminarla' } })));

      component.eliminarJustificacionManual(MOV);

      expect(component.justificacionError).toBe('Solo el usuario que la registró o un administrador puede eliminarla');
    });
  });

  // ── Export Póliza NI (2026-12-22) — modal propio para el folio (reemplaza el
  // window.prompt() genérico de la primera versión) + mismo patrón de blob-download
  // que conciliacion-real-panel.component.spec.ts#exportarNoConciliados() ────────────
  describe('exportarPolizaNi() / confirmarExportPolizaNi()', () => {
    it('sin corrida seleccionada: no abre el modal', () => {
      component.exportarPolizaNi();
      expect(component.exportFolioModalAbierto).toBe(false);
      expect(serviceSpy.exportarPolizaNi).not.toHaveBeenCalled();
    });

    it('con corrida seleccionada: abre el modal con el campo de folio vacío', () => {
      fixture.detectChanges(); // auto-selecciona run-1
      component.exportFolioInput = 'resto-de-una-vez-anterior';

      component.exportarPolizaNi();

      expect(component.exportFolioModalAbierto).toBe(true);
      expect(component.exportFolioInput).toBe('');
      expect(serviceSpy.exportarPolizaNi).not.toHaveBeenCalled();
    });

    it('cerrarExportFolioModal: cierra el modal sin llamar al servicio', () => {
      fixture.detectChanges();
      component.exportarPolizaNi();

      component.cerrarExportFolioModal();

      expect(component.exportFolioModalAbierto).toBe(false);
      expect(serviceSpy.exportarPolizaNi).not.toHaveBeenCalled();
    });

    it('Escape cierra el modal de folio (tiene prioridad sobre el drawer de historial)', () => {
      fixture.detectChanges();
      component.exportarPolizaNi();

      component.onEscapeKey();

      expect(component.exportFolioModalAbierto).toBe(false);
    });

    it('folio no numérico o menor a 1: muestra error dentro del modal, sin llamar al servicio ni cerrarlo', () => {
      fixture.detectChanges();
      component.exportarPolizaNi();
      component.exportFolioInput = 'abc';

      component.confirmarExportPolizaNi();

      expect(serviceSpy.exportarPolizaNi).not.toHaveBeenCalled();
      expect(component.exportPolizaNiError).toContain('entero mayor a 0');
      expect(component.exportFolioModalAbierto).toBe(true);
    });

    it('éxito: cierra el modal, llama al servicio con runId y folio, y dispara la descarga del blob', () => {
      fixture.detectChanges();
      component.exportarPolizaNi();
      component.exportFolioInput = '198';
      const blob = new Blob(['excel']);
      serviceSpy.exportarPolizaNi.and.returnValue(of(blob));
      const createObjectURLSpy = spyOn(URL, 'createObjectURL').and.returnValue('blob:fake');
      spyOn(URL, 'revokeObjectURL');

      component.confirmarExportPolizaNi();

      expect(component.exportFolioModalAbierto).toBe(false);
      expect(serviceSpy.exportarPolizaNi).toHaveBeenCalledWith('run-1', 198);
      expect(createObjectURLSpy).toHaveBeenCalledWith(blob);
      expect(component.exportandoPolizaNi).toBe(false);
      expect(component.exportPolizaNiError).toBeNull();
    });

    it('error entregado como Blob: lo lee como texto y muestra el mensaje real', (done) => {
      fixture.detectChanges();
      component.exportarPolizaNi();
      component.exportFolioInput = '198';
      const errorBlob = new Blob([JSON.stringify({ error: 'No hay depósitos pendientes de póliza NI en esta corrida' })], { type: 'application/json' });
      serviceSpy.exportarPolizaNi.and.returnValue(throwError(() => ({ error: errorBlob })));

      component.confirmarExportPolizaNi();

      setTimeout(() => {
        expect(component.exportPolizaNiError).toBe('No hay depósitos pendientes de póliza NI en esta corrida');
        expect(component.exportandoPolizaNi).toBe(false);
        done();
      }, 50);
    });

    it('no permite abrir el modal 2 veces mientras ya está exportando', () => {
      fixture.detectChanges();
      component.exportandoPolizaNi = true;

      component.exportarPolizaNi();

      expect(component.exportFolioModalAbierto).toBe(false);
    });
  });
});

describe('ConciliacionManualComponent — runId por query param (botón "Ver en Conciliación Manual", bug real 2026-12-22: no redirigía a la corrida específica)', () => {
  async function crear(queryParams: Record<string, string>, lista: ConciliacionRealRunListItem[]) {
    const serviceSpy = jasmine.createSpyObj<BankConciliacionRealService>('BankConciliacionRealService', [
      'listarCorridas', 'obtenerCrucePolizas',
    ]);
    serviceSpy.listarCorridas.and.returnValue(of(lista));
    serviceSpy.obtenerCrucePolizas.and.returnValue(of(FAKE_CRUCE));

    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule],
      declarations: [ConciliacionManualComponent],
      providers: [
        { provide: BankConciliacionRealService, useValue: serviceSpy },
        { provide: BankService, useValue: fakeBankServiceSpy() },
        { provide: DiferenciaUmbralService, useValue: fakeUmbralServiceSpy() },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } } },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    const fixture = TestBed.createComponent(ConciliacionManualComponent);
    return { fixture, component: fixture.componentInstance, serviceSpy };
  }

  it('runId+banco+year+month en query params: arranca con ESE filtro (no con el de hoy) y selecciona esa corrida', async () => {
    const corridaPedida = fakeItem({ runId: 'run-pedida', banco: 'Banamex', year: 2025, month: 3 });
    const otraDelMismoMes = fakeItem({ runId: 'run-otra', banco: 'Banamex', year: 2025, month: 3, estado: 'reemplazada' });
    const { fixture, component, serviceSpy } = await crear(
      { runId: 'run-pedida', banco: 'Banamex', year: '2025', month: '3' },
      [otraDelMismoMes, corridaPedida],
    );

    fixture.detectChanges();

    expect(component.banco).toBe('Banamex');
    expect(component.year).toBe(2025);
    expect(component.month).toBe(3);
    expect(serviceSpy.listarCorridas).toHaveBeenCalledWith('Banamex', 2025, 3);
    expect(serviceSpy.obtenerCrucePolizas).toHaveBeenCalledWith('run-pedida');
    expect(component.runIdSeleccionado).toBe('run-pedida');
  });

  it('runId pedido NO está en la lista (link viejo / corrida ya no existe): cae al criterio normal de "más reciente aplicada"', async () => {
    const aplicada = fakeItem({ runId: 'run-aplicada', estado: 'aplicada' });
    const { fixture, component, serviceSpy } = await crear(
      { runId: 'run-ya-no-existe', banco: 'BBVA', year: '2026', month: '10' },
      [aplicada],
    );

    fixture.detectChanges();

    expect(serviceSpy.obtenerCrucePolizas).toHaveBeenCalledWith('run-aplicada');
    expect(component.runIdSeleccionado).toBe('run-aplicada');
  });

  it('sin query params (navegación normal al módulo): se comporta igual que siempre, filtro de hoy', async () => {
    const { fixture, component } = await crear({}, [fakeItem()]);
    const hoy = new Date();

    fixture.detectChanges();

    expect(component.banco).toBe('BBVA');
    expect(component.year).toBe(hoy.getFullYear());
    expect(component.month).toBe(hoy.getMonth() + 1);
  });
});
