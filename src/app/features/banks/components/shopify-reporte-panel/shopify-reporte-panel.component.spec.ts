import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { of, throwError, Subject } from 'rxjs';

import { ShopifyReportePanelComponent } from './shopify-reporte-panel.component';
import { BankService } from '../../../../core/services/bank.service';
import { DateRangePopoverComponent } from '../../../../shared/components/date-range-popover/date-range-popover.component';
import {
  ShopifyReporte, ShopifyReporteUploadResultado, ShopifyCandidatoMovimiento,
} from '../../../../core/models/shopify-reporte.model';

function fakeReporte(overrides: Partial<ShopifyReporte> = {}): ShopifyReporte {
  return {
    _id: 'rep-1',
    payoutId: '147466256569',
    payoutDate: '2026-11-01T00:00:00.000Z',
    montoNeto: 1000,
    montoBruto: 1050,
    feeTotal: 50,
    tieneFeeEstimado: false,
    huella: 'abc123',
    moneda: 'MXN',
    items: [],
    estatus: 'discrepancia',
    motivoDiscrepancia: 'sin_candidato',
    movementIdConfirmado: null,
    confirmadoPor: null,
    confirmadoEn: null,
    resueltoManualPor: null,
    resueltoManualEn: null,
    justificacion: null,
    descartadoPor: null,
    descartadoEn: null,
    descartadoMotivo: null,
    revertido: null,
    eliminado: false,
    eliminadoPor: null,
    eliminadoEn: null,
    eliminadoMotivo: null,
    cargadoPor: null,
    cargadoEn: null,
    nombreArchivoOriginal: null,
    ...overrides,
  };
}

describe('ShopifyReportePanelComponent (PR3, TestBed, Chrome real vía Karma)', () => {
  let bankServiceSpy: jasmine.SpyObj<BankService>;
  let component: ShopifyReportePanelComponent;
  let fixture: import('@angular/core/testing').ComponentFixture<ShopifyReportePanelComponent>;

  beforeEach(async () => {
    bankServiceSpy = jasmine.createSpyObj<BankService>('BankService', [
      'listarShopifyReportes', 'uploadShopifyReporte', 'obtenerShopifyReporteDetalle',
      'buscarCandidatosShopifyReporte', 'reevaluarShopifyReporte', 'resolverShopifyReporte',
      'rechazarShopifyReporte', 'eliminarShopifyReporte', 'restaurarShopifyReporte',
    ]);
    bankServiceSpy.listarShopifyReportes.and.returnValue(of({ reportes: [] }));

    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule],
      declarations: [ShopifyReportePanelComponent, DateRangePopoverComponent],
      providers: [{ provide: BankService, useValue: bankServiceSpy }],
    }).compileComponents();

    fixture = TestBed.createComponent(ShopifyReportePanelComponent);
    component = fixture.componentInstance;
  });

  function mostrar(): void {
    component.visible = true;
    component.ngOnChanges({ visible: {} as any });
    fixture.detectChanges();
  }

  it('al mostrarse (visible:true), carga la lista de reportes', () => {
    mostrar();
    expect(bankServiceSpy.listarShopifyReportes).toHaveBeenCalledWith(undefined, undefined, undefined, undefined, undefined);
    expect(component.view).toBe('lista');
  });

  it('cargarLista(): expone el error legible del backend', () => {
    bankServiceSpy.listarShopifyReportes.and.returnValue(throwError(() => ({ error: { error: 'Boom' } })));
    mostrar();
    expect(component.listaError).toBe('Boom');
    expect(component.loadingLista).toBeFalse();
  });

  it('cambiarFiltro(): reconsulta con el estatus elegido', () => {
    mostrar();
    bankServiceSpy.listarShopifyReportes.calls.reset();
    component.cambiarFiltro('discrepancia');
    expect(bankServiceSpy.listarShopifyReportes).toHaveBeenCalledWith('discrepancia', undefined, undefined, undefined, undefined);
  });

  it('toggleMostrarOcultos(): alterna y reconsulta', () => {
    mostrar();
    bankServiceSpy.listarShopifyReportes.calls.reset();
    component.toggleMostrarOcultos();
    expect(component.mostrarOcultos).toBeTrue();
    expect(bankServiceSpy.listarShopifyReportes).toHaveBeenCalledWith(undefined, true, undefined, undefined, undefined);
  });

  describe('subir()', () => {
    it('sube el CSV, muestra el resultado síncrono y refresca la lista', () => {
      mostrar();
      bankServiceSpy.listarShopifyReportes.calls.reset();
      const resultado: ShopifyReporteUploadResultado = {
        payouts: [{ payoutId: '147466256569', payoutDate: '2026-11-01T00:00:00.000Z', montoNeto: 1000, estatusCarga: 'creado' }],
        pendientes: { filas: [], total: 0, montoNeto: 0 },
        resumen: { total: 1, creados: 1, yaCargados: 0, conflictos: 0, errores: 0 },
      };
      bankServiceSpy.uploadShopifyReporte.and.returnValue(of(resultado));
      const file = new File(['Payout ID,Amount'], 'export.csv', { type: 'text/csv' });

      component['_setFile'](file);

      expect(bankServiceSpy.uploadShopifyReporte).toHaveBeenCalledWith(file);
      expect(component.uploadResultado).toEqual(resultado);
      expect(component.uploading).toBeFalse();
      expect(component.selectedFile).toBeNull();
      expect(bankServiceSpy.listarShopifyReportes).toHaveBeenCalled();
    });

    it('expone el error legible si la carga falla', () => {
      mostrar();
      bankServiceSpy.uploadShopifyReporte.and.returnValue(throwError(() => ({ error: { error: 'CSV inválido' } })));
      component['_setFile'](new File(['x'], 'export.csv'));

      expect(component.uploadError).toBe('CSV inválido');
      expect(component.uploading).toBeFalse();
    });
  });

  describe('abrirDetalle() / volver()', () => {
    it('abrirDetalle(): cambia a la vista detalle con el reporte dado', () => {
      mostrar();
      const rep = fakeReporte();
      component.abrirDetalle(rep);
      expect(component.view).toBe('detalle');
      expect(component.reporteActivo).toEqual(rep);
    });

    it('volver(): regresa a la lista y recarga', () => {
      mostrar();
      component.abrirDetalle(fakeReporte());
      bankServiceSpy.listarShopifyReportes.calls.reset();
      component.volver();
      expect(component.view).toBe('lista');
      expect(component.reporteActivo).toBeNull();
      expect(bankServiceSpy.listarShopifyReportes).toHaveBeenCalled();
    });
  });

  describe('reevaluar()', () => {
    it('reemplaza reporteActivo con el resultado de reevaluarReporte', () => {
      mostrar();
      component.abrirDetalle(fakeReporte());
      const actualizado = fakeReporte({ estatus: 'confirmado_automatico', motivoDiscrepancia: null });
      bankServiceSpy.reevaluarShopifyReporte.and.returnValue(of({ reporte: actualizado, candidatos: [] }));

      component.reevaluar();

      expect(bankServiceSpy.reevaluarShopifyReporte).toHaveBeenCalledWith('rep-1');
      expect(component.reporteActivo).toEqual(actualizado);
      expect(component.reevaluando).toBeFalse();
    });
  });

  describe('Resolver', () => {
    it('abrirResolver(): carga candidatos en modo=ventana', () => {
      mostrar();
      component.abrirDetalle(fakeReporte());
      const candidatos: ShopifyCandidatoMovimiento[] = [
        { _id: 'mov-1', banco: 'BBVA', fecha: '2026-11-02T00:00:00.000Z', concepto: 'DEP SHOPIFY', deposito: 1000, diferencia: 0, conceptoShopify: true },
      ];
      bankServiceSpy.buscarCandidatosShopifyReporte.and.returnValue(of({ candidatos }));

      component.abrirResolver();

      expect(bankServiceSpy.buscarCandidatosShopifyReporte).toHaveBeenCalledWith('rep-1', 'ventana');
      expect(component.resolverCandidatos).toEqual(candidatos);
      expect(component.resolviendo).toBeTrue();
    });

    it('puedeResolver(): false sin justificación', () => {
      component.resolverJustificacion = '   ';
      expect(component.puedeResolver()).toBeFalse();
    });

    it('confirmarResolver(): manda justificacion + a lo sumo 1 movementId seleccionado', () => {
      mostrar();
      component.abrirDetalle(fakeReporte());
      component.resolverJustificacion = 'Depósito verificado a mano';
      component.toggleSeleccionCandidato('mov-1');
      const resuelto = fakeReporte({ estatus: 'resuelto_manual', motivoDiscrepancia: null });
      bankServiceSpy.resolverShopifyReporte.and.returnValue(of({ reporte: resuelto, movimientos: [] }));

      component.confirmarResolver();

      expect(bankServiceSpy.resolverShopifyReporte).toHaveBeenCalledWith('rep-1', {
        justificacion: 'Depósito verificado a mano', movementIds: ['mov-1'],
      });
      expect(component.reporteActivo).toEqual(resuelto);
      expect(component.resolviendo).toBeFalse();
    });

    it('toggleSeleccionCandidato(): elegir uno nuevo reemplaza al anterior (cardinalidad 1)', () => {
      component.toggleSeleccionCandidato('mov-1');
      component.toggleSeleccionCandidato('mov-2');
      expect([...component.resolverSeleccion]).toEqual(['mov-2']);
    });
  });

  describe('Rechazar', () => {
    it('puedeRechazar(): false sin motivo (motivo OBLIGATORIO, deviation vs. Netpay)', () => {
      component.rechazarMotivo = '';
      expect(component.puedeRechazar()).toBeFalse();
    });

    it('confirmarRechazar(): manda el motivo y actualiza reporteActivo', () => {
      mostrar();
      component.abrirDetalle(fakeReporte());
      component.rechazarMotivo = 'Duplicado';
      const rechazado = fakeReporte({ estatus: 'rechazado' });
      bankServiceSpy.rechazarShopifyReporte.and.returnValue(of({ reporte: rechazado }));

      component.confirmarRechazar();

      expect(bankServiceSpy.rechazarShopifyReporte).toHaveBeenCalledWith('rep-1', 'Duplicado');
      expect(component.reporteActivo).toEqual(rechazado);
    });

    it('confirmarRechazar(): no llama al backend si no hay motivo', () => {
      mostrar();
      component.abrirDetalle(fakeReporte());
      component.rechazarMotivo = '  ';
      component.confirmarRechazar();
      expect(bankServiceSpy.rechazarShopifyReporte).not.toHaveBeenCalled();
    });
  });

  describe('Ocultar / Restaurar', () => {
    it('confirmarOcultar(): marca eliminado y cierra el diálogo', () => {
      mostrar();
      component.abrirDetalle(fakeReporte());
      component.togglePedirOcultar();
      const oculto = fakeReporte({ eliminado: true });
      bankServiceSpy.eliminarShopifyReporte.and.returnValue(of({ reporte: oculto }));

      component.confirmarOcultar();

      expect(bankServiceSpy.eliminarShopifyReporte).toHaveBeenCalledWith('rep-1', undefined);
      expect(component.reporteActivo).toEqual(oculto);
      expect(component.pideOcultar).toBeFalse();
    });

    it('restaurar(): limpia eliminado', () => {
      mostrar();
      component.abrirDetalle(fakeReporte({ eliminado: true }));
      const restaurado = fakeReporte({ eliminado: false });
      bankServiceSpy.restaurarShopifyReporte.and.returnValue(of({ reporte: restaurado }));

      component.restaurar();

      expect(bankServiceSpy.restaurarShopifyReporte).toHaveBeenCalledWith('rep-1');
      expect(component.reporteActivo).toEqual(restaurado);
    });
  });

  // ── Fix 1 (BLOCKER, review 4R sdd/shopify-conciliacion-payouts): subir() sin timeout ──────
  describe('Fix 1 (BLOCKER) — subir() con timeout', () => {
    it('si el backend nunca responde, el timeout corta la espera, muestra error claro y permite reintentar', fakeAsync(() => {
      mostrar();
      const nuncaResponde$ = new Subject<ShopifyReporteUploadResultado>();
      bankServiceSpy.uploadShopifyReporte.and.returnValue(nuncaResponde$.asObservable());
      const file = new File(['Payout ID,Amount'], 'export.csv', { type: 'text/csv' });

      component['_setFile'](file);
      expect(component.uploading).toBeTrue();

      // Justo antes del timeout: todavía no debe haberse resuelto.
      tick(299999);
      expect(component.uploading).toBeTrue();
      expect(component.uploadError).toBeNull();

      tick(1); // cruza el umbral del timeout (300000ms)

      expect(component.uploading).toBeFalse();
      expect(component.uploadError).toContain('tardó demasiado');
      // Reintentable: el archivo no se limpió (a diferencia del camino de éxito).
      expect(component.selectedFile).not.toBeNull();

      nuncaResponde$.complete();
    }));
  });

  // ── Fix 2 (CRITICAL, review 4R sdd/shopify-conciliacion-payouts): condición de carrera ────
  describe('Fix 2 (CRITICAL) — cargarLista() descarta respuestas que ya no pertenecen al filtro actual', () => {
    it('si el filtro cambia mientras el request está en vuelo, la respuesta tardía se descarta', () => {
      mostrar();
      const lista$ = new Subject<{ reportes: ShopifyReporte[] }>();
      bankServiceSpy.listarShopifyReportes.and.returnValue(lista$.asObservable());

      component.filtroEstatus = 'discrepancia';
      component.cargarLista();
      component.filtroEstatus = 'confirmado_automatico'; // el usuario cambia el filtro antes de que responda

      lista$.next({ reportes: [fakeReporte()] });

      // El estado sigue siendo el que ya había antes de este request (lista vacía del mostrar() inicial).
      expect(component.reportes).toEqual([]);
      expect(component.loadingLista).toBeFalse();
    });

    it('búsqueda debounced: una respuesta tardía de un término anterior no pisa el resultado del término nuevo', () => {
      mostrar();
      const lista$ = new Subject<{ reportes: ShopifyReporte[] }>();
      bankServiceSpy.listarShopifyReportes.and.returnValue(lista$.asObservable());

      component.search = 'abc';
      component.cargarLista();
      component.search = 'xyz'; // el usuario sigue escribiendo antes de que responda la búsqueda anterior

      lista$.next({ reportes: [fakeReporte()] });

      expect(component.reportes).toEqual([]);
    });
  });

  // ── Fix 3 (CRITICAL, review 4R sdd/shopify-conciliacion-payouts): el panel nunca se ───────
  // destruye al cerrar el sidebar de Netpay (banks.component.ts#closeNetpayPanel() no toca
  // tab/fuenteReportes) — hay que cancelar los requests en vuelo cuando `visible` pasa a false,
  // sin depender de ngOnDestroy (que acá nunca se dispara por ese cierre).
  describe('Fix 3 (CRITICAL) — cancela requests en vuelo cuando `visible` pasa a false o se destruye', () => {
    function ocultar(): void {
      component.visible = false;
      component.ngOnChanges({
        visible: { currentValue: false, previousValue: true, firstChange: false, isFirstChange: () => false },
      });
    }

    it('visible pasa a false (sin pasar por ngOnDestroy): cancela un subir() en vuelo', () => {
      mostrar();
      const subir$ = new Subject<ShopifyReporteUploadResultado>();
      bankServiceSpy.uploadShopifyReporte.and.returnValue(subir$.asObservable());
      component['_setFile'](new File(['x'], 'export.csv'));
      expect(component.uploading).toBeTrue();

      ocultar();

      subir$.next({
        payouts: [], pendientes: { filas: [], total: 0, montoNeto: 0 },
        resumen: { total: 0, creados: 0, yaCargados: 0, conflictos: 0, errores: 0 },
      });

      // La suscripción fue cortada por takeUntil ANTES de que next() pudiera entregarse.
      expect(component.uploading).toBeTrue();
      expect(component.uploadResultado).toBeNull();
    });

    it('visible pasa a false: cancela un cargarLista() en vuelo', () => {
      mostrar();
      const lista$ = new Subject<{ reportes: ShopifyReporte[] }>();
      bankServiceSpy.listarShopifyReportes.and.returnValue(lista$.asObservable());
      component.cargarLista();
      expect(component.loadingLista).toBeTrue();

      ocultar();

      lista$.next({ reportes: [fakeReporte()] });

      expect(component.loadingLista).toBeTrue();
      expect(component.reportes).toEqual([]);
    });

    it('ngOnDestroy(): también cancela un cargarLista() en vuelo', () => {
      mostrar();
      const lista$ = new Subject<{ reportes: ShopifyReporte[] }>();
      bankServiceSpy.listarShopifyReportes.and.returnValue(lista$.asObservable());
      component.cargarLista();
      expect(component.loadingLista).toBeTrue();

      component.ngOnDestroy();

      lista$.next({ reportes: [fakeReporte()] });

      expect(component.loadingLista).toBeTrue();
      expect(component.reportes).toEqual([]);
    });

    it('la búsqueda debounced sigue funcionando tras un ciclo ocultar/mostrar (no se completa el Subject del debounce al ocultar)', fakeAsync(() => {
      mostrar();
      ocultar();
      mostrar();

      bankServiceSpy.listarShopifyReportes.calls.reset();
      component.onBuscarChange('shopify');
      tick(400);

      expect(bankServiceSpy.listarShopifyReportes).toHaveBeenCalled();
    }));
  });

  // ── Nota no bloqueante (review 4R sdd/shopify-conciliacion-payouts): elegir un 2do CSV ────
  // mientras hay una carga en curso se descartaba en silencio.
  describe('Nota no bloqueante — seleccionar otro CSV durante una carga en curso', () => {
    it('avisa y NO reemplaza el archivo en curso ni dispara un 2do subir()', () => {
      mostrar();
      const subir$ = new Subject<ShopifyReporteUploadResultado>();
      bankServiceSpy.uploadShopifyReporte.and.returnValue(subir$.asObservable());
      const primero = new File(['a'], 'primero.csv');
      const segundo = new File(['b'], 'segundo.csv');

      component['_setFile'](primero);
      expect(component.uploading).toBeTrue();
      bankServiceSpy.uploadShopifyReporte.calls.reset();

      component['_setFile'](segundo);

      expect(bankServiceSpy.uploadShopifyReporte).not.toHaveBeenCalled();
      expect(component.selectedFile).toBe(primero);
      expect(component.uploadError).toContain('carga en curso');
    });
  });
});
