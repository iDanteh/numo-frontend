import { TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { of, throwError } from 'rxjs';

import { NumoCollectionRequestComponent } from './numo-collection-request.component';
import {
  NumoCollectionRequestService, NumoCollectionRequest, NumoCollectionRequestStats,
} from '../../core/services/numo-collection-request.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';

// numo-collection-request.component.spec.ts — solicitud-cobro-numo-shopify (PR3, Phase 8.1).
// Mismo criterio que collection-request.component.spec.ts: la mayoría de los tests
// instancian el componente DIRECTO (`new NumoCollectionRequestComponent(...)`), sin
// TestBed/fixture — así se puede testear la lógica de estado/permisos sin tener que
// declarar los 2 componentes hijo (list/create-dialog) que el template referencia. Un único
// test de renderizado real (TestBed + fixture.detectChanges()) cubre que la plantilla del
// shell no se rompe con el estado inicial (loading=true, showCreateDialog=false — ninguno
// de los 2 hijos llega a instanciarse con esas condiciones, así que no hace falta
// declararlos para ese smoke test tampoco).

function buildSolicitud(overrides: Partial<NumoCollectionRequest> = {}): NumoCollectionRequest {
  return {
    _id: 'req-1',
    cxcs: [{
      erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente Uno',
      total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null,
    }],
    fechaVenta: '2026-12-01T00:00:00.000Z',
    montoEsperado: 965.7,
    tolerancia: 19.3,
    ventana: { desde: '2026-11-30T00:00:00.000Z', hasta: '2026-12-13T00:00:00.000Z' },
    comprobantes: [{ driveFileId: 'f1', driveWebViewLink: null, mimetype: 'image/png', originalName: 'foto.png', uploadedAt: '2026-12-01T00:00:00.000Z' }],
    status: 'buscando',
    revisionManual: { activo: false, motivo: null, por: null, at: null },
    candidatos: [],
    ultimaBusquedaAt: null,
    conciliacion: null,
    solicitante: { userId: 'u-1', nombre: 'Tienda Uno' },
    canceladoPor: null,
    canceladoAt: null,
    historial: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

const EMPTY_STATS: NumoCollectionRequestStats = { buscando: 0, candidatos: 0, conciliada: 0, cancelada: 0 };

describe('NumoCollectionRequestComponent', () => {
  let svc: jasmine.SpyObj<NumoCollectionRequestService>;
  let auth: jasmine.SpyObj<AuthService>;
  let toast: jasmine.SpyObj<ToastService>;
  let comp: NumoCollectionRequestComponent;

  beforeEach(() => {
    svc = jasmine.createSpyObj<NumoCollectionRequestService>('NumoCollectionRequestService', [
      'list', 'listMine', 'stats', 'buscarAhora', 'confirmar', 'cancelar', 'setRevisionManual', 'create', 'agregarCxcs',
    ]);
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['hasPermission'], {
      currentUser: { id: 'u-1' } as any,
    });
    toast = jasmine.createSpyObj<ToastService>('ToastService', ['success', 'error', 'warning', 'info']);

    svc.list.and.returnValue(of([]));
    svc.listMine.and.returnValue(of([]));
    svc.stats.and.returnValue(of(EMPTY_STATS));
    auth.hasPermission.and.returnValue(false);

    comp = new NumoCollectionRequestComponent(svc, auth, toast);
  });

  // ── Smoke test de renderizado real (único con TestBed/fixture de este archivo) ─────────
  it('renderiza el shell sin romperse en el estado inicial', async () => {
    // NO_ERRORS_SCHEMA: Angular valida elementos desconocidos en TODO el template al
    // compilar, sin importar que *ngIf los mantenga fuera del DOM en este estado inicial
    // (NG0304) — este smoke test cubre solo el shell del container, no los 2 hijos
    // (list/create-dialog, con su propia spec), así que no hace falta declararlos acá.
    await TestBed.configureTestingModule({
      declarations: [NumoCollectionRequestComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: NumoCollectionRequestService, useValue: svc },
        { provide: AuthService, useValue: auth },
        { provide: ToastService, useValue: toast },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(NumoCollectionRequestComponent);
    expect(() => fixture.detectChanges()).not.toThrow();
  });

  describe('ngOnInit()', () => {
    it('sin collections:shopify:confirm: usa listMine()', () => {
      auth.hasPermission.and.callFake((p: string) => p === 'collections:shopify:write');

      comp.ngOnInit();

      expect(comp.canConfirm).toBe(false);
      expect(comp.canWrite).toBe(true);
      expect(svc.listMine).toHaveBeenCalled();
      expect(svc.list).not.toHaveBeenCalled();
    });

    it('con collections:shopify:confirm: usa list() (bandeja completa)', () => {
      auth.hasPermission.and.callFake((p: string) => p === 'collections:shopify:confirm');

      comp.ngOnInit();

      expect(comp.canConfirm).toBe(true);
      expect(svc.list).toHaveBeenCalled();
      expect(svc.listMine).not.toHaveBeenCalled();
    });

    it('carga stats() además de la bandeja', () => {
      comp.ngOnInit();
      expect(svc.stats).toHaveBeenCalled();
      expect(comp.stats).toEqual(EMPTY_STATS);
    });
  });

  describe('reload()', () => {
    it('con éxito: guarda las solicitudes y apaga loading', () => {
      const solicitud = buildSolicitud();
      svc.listMine.and.returnValue(of([solicitud]));

      comp.reload();

      expect(comp.solicitudes).toEqual([solicitud]);
      expect(comp.loading).toBe(false);
      expect(comp.loadError).toBeNull();
    });

    it('con error: setea loadError y apaga loading', () => {
      svc.listMine.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));

      comp.reload();

      expect(comp.loadError).toBe('No autorizado');
      expect(comp.loading).toBe(false);
    });
  });

  describe('crear solicitud', () => {
    it('openCreate()/closeCreate() alternan showCreateDialog', () => {
      comp.openCreate();
      expect(comp.showCreateDialog).toBe(true);
      comp.closeCreate();
      expect(comp.showCreateDialog).toBe(false);
    });

    it('onCreated(): antepone la nueva solicitud, cierra el diálogo y avisa por toast', () => {
      comp.showCreateDialog = true;
      comp.solicitudes = [buildSolicitud({ _id: 'req-vieja' })];
      const nueva = buildSolicitud({ _id: 'req-nueva' });

      comp.onCreated(nueva);

      expect(comp.showCreateDialog).toBe(false);
      expect(comp.solicitudes.map(s => s._id)).toEqual(['req-nueva', 'req-vieja']);
      expect(svc.stats).toHaveBeenCalled();
      expect(toast.success).toHaveBeenCalled();
    });

    // RESILIENCE-001: un loadError viejo (de una carga previa fallida) ocultaba para
    // siempre el listado (*ngIf="!loading && !loadError"), incluso después de crear una
    // solicitud nueva con éxito — la única salida era navegar fuera o refrescar.
    it('onCreated(): limpia un loadError previo — la fila nueva queda visible', () => {
      comp.loadError = 'No se pudieron cargar las solicitudes.';
      const nueva = buildSolicitud({ _id: 'req-nueva' });

      comp.onCreated(nueva);

      expect(comp.loadError).toBeNull();
      expect(comp.solicitudes.map(s => s._id)).toContain('req-nueva');
    });
  });

  describe('acciones de fila', () => {
    it('buscarAhora(): marca busy, llama al servicio y reemplaza la fila al resolver', () => {
      const solicitud = buildSolicitud({ status: 'candidatos' });
      comp.solicitudes = [buildSolicitud()];
      svc.buscarAhora.and.returnValue(of(solicitud));

      comp.buscarAhora('req-1');

      expect(svc.buscarAhora).toHaveBeenCalledWith('req-1');
      expect(comp.busyIds.has('req-1')).toBe(false); // ya resolvió (of() es síncrono)
      expect(comp.solicitudes[0]).toEqual(solicitud);
    });

    it('cancelar(): con error, setea actionError y avisa por toast, libera busyIds', () => {
      svc.cancelar.and.returnValue(throwError(() => ({ error: { error: 'No se puede cancelar una solicitud ya conciliada' } })));

      comp.cancelar('req-1');

      expect(comp.actionError).toBe('No se puede cancelar una solicitud ya conciliada');
      expect(toast.error).toHaveBeenCalledWith('No se puede cancelar una solicitud ya conciliada');
      expect(comp.busyIds.has('req-1')).toBe(false);
    });

    it('confirmar(): delega en svc.confirmar(id, movementId)', () => {
      const actualizada = buildSolicitud({ status: 'conciliada' });
      svc.confirmar.and.returnValue(of(actualizada));

      comp.confirmar({ id: 'req-1', movementId: 'mov-1' });

      expect(svc.confirmar).toHaveBeenCalledWith('req-1', 'mov-1');
      expect(comp.solicitudes.find(s => s._id === 'req-1')).toBeUndefined(); // no estaba en la lista, no explota
    });

    it('toggleRevisionManual(): invierte el valor actual', () => {
      const req = buildSolicitud({ revisionManual: { activo: false, motivo: null, por: null, at: null } });
      svc.setRevisionManual.and.returnValue(of({ ...req, revisionManual: { ...req.revisionManual, activo: true } }));

      comp.toggleRevisionManual(req);

      expect(svc.setRevisionManual).toHaveBeenCalledWith('req-1', true);
    });
  });

  describe('Agregar CxC a una solicitud existente', () => {
    it('openAddCxc()/closeAddCxc() alternan showAddCxcDialog y guardan/limpian addCxcTarget', () => {
      const s = buildSolicitud();

      comp.openAddCxc(s);
      expect(comp.showAddCxcDialog).toBe(true);
      expect(comp.addCxcTarget).toBe(s);

      comp.closeAddCxc();
      expect(comp.showAddCxcDialog).toBe(false);
      expect(comp.addCxcTarget).toBeNull();
    });

    it('onCxcsAgregadas(): sin addCxcTarget, no llama al servicio', () => {
      comp.addCxcTarget = null;
      comp.onCxcsAgregadas([]);
      expect(svc.agregarCxcs).not.toHaveBeenCalled();
    });

    it('onCxcsAgregadas(): llama svc.agregarCxcs(id, cxcs) con el payload recibido del diálogo', () => {
      const target = buildSolicitud({ _id: 'req-1' });
      comp.addCxcTarget = target;
      const nuevaCxc = { erpId: 'erp-2', serie: 'M0', folioExterno: '456', cliente: 'Cliente Dos', total: 500, saldo: 500, montoVenta: 500, pedidoShopify: null };
      svc.agregarCxcs.and.returnValue(of(buildSolicitud({ _id: 'req-1', status: 'buscando' })));

      comp.onCxcsAgregadas([nuevaCxc]);

      expect(svc.agregarCxcs).toHaveBeenCalledWith('req-1', [nuevaCxc]);
    });

    it('onCxcsAgregadas(): con éxito, reemplaza SOLO esa fila, recarga stats(), cierra el diálogo y avisa por toast', () => {
      comp.solicitudes = [buildSolicitud({ _id: 'req-1', status: 'candidatos' }), buildSolicitud({ _id: 'req-otra', status: 'buscando' })];
      comp.addCxcTarget = comp.solicitudes[0];
      comp.showAddCxcDialog = true;
      const actualizada = buildSolicitud({ _id: 'req-1', status: 'buscando' });
      svc.agregarCxcs.and.returnValue(of(actualizada));

      comp.onCxcsAgregadas([]);

      expect(comp.solicitudes.find(s => s._id === 'req-1')).toEqual(actualizada);
      expect(comp.solicitudes.find(s => s._id === 'req-otra')?.status).toBe('buscando');
      expect(svc.stats).toHaveBeenCalled();
      expect(comp.showAddCxcDialog).toBe(false);
      expect(comp.addCxcTarget).toBeNull();
      expect(toast.success).toHaveBeenCalled();
      expect(comp.busyIds.has('req-1')).toBe(false);
    });

    it('onCxcsAgregadas(): con error, setea actionError, avisa por toast, libera busyIds y deja el diálogo abierto', () => {
      const target = buildSolicitud({ _id: 'req-1' });
      comp.addCxcTarget = target;
      comp.showAddCxcDialog = true;
      svc.agregarCxcs.and.returnValue(throwError(() => ({ error: { error: 'La(s) CxC erp-2 ya pertenece(n) a otra solicitud abierta o conciliada.' } })));

      comp.onCxcsAgregadas([]);

      expect(comp.actionError).toBe('La(s) CxC erp-2 ya pertenece(n) a otra solicitud abierta o conciliada.');
      expect(toast.error).toHaveBeenCalledWith('La(s) CxC erp-2 ya pertenece(n) a otra solicitud abierta o conciliada.');
      expect(comp.busyIds.has('req-1')).toBe(false);
      expect(comp.showAddCxcDialog).toBe(true);
    });

    // RESILIENCE-002 (corrección post-revisión 4R): si el PATCH falla DESPUÉS de haberse
    // aplicado en el backend (timeout, o el 409 "cambió de estado"/"ya está en esta misma
    // solicitud"), la fila no debe quedar mostrando el estado viejo — no existe un GET /:id
    // individual, así que el mecanismo elegido es reusar la misma lista accesible de
    // reload() (list()/listMine() según canConfirm) y reemplazar la fila si la solicitud
    // sigue apareciendo ahí.
    it('onCxcsAgregadas(): con error, refresca la fila con el estado real vía listMine()', () => {
      const target = buildSolicitud({ _id: 'req-1', status: 'buscando' });
      comp.solicitudes = [target, buildSolicitud({ _id: 'req-otra' })];
      comp.addCxcTarget = target;
      comp.showAddCxcDialog = true;
      svc.agregarCxcs.and.returnValue(throwError(() => ({ error: { error: 'La solicitud cambió de estado mientras tanto.' } })));
      const fresca = buildSolicitud({ _id: 'req-1', status: 'candidatos' });
      svc.listMine.and.returnValue(of([fresca, buildSolicitud({ _id: 'req-otra' })]));

      comp.onCxcsAgregadas([]);

      expect(svc.listMine).toHaveBeenCalled();
      expect(comp.solicitudes.find(s => s._id === 'req-1')).toEqual(fresca);
      expect(comp.actionError).toBe('La solicitud cambió de estado mientras tanto.');
      expect(toast.error).toHaveBeenCalledWith('La solicitud cambió de estado mientras tanto.');
    });

    it('onCxcsAgregadas(): con error, si la solicitud ya no aparece en la lista, deja la fila como estaba (no bloquea la UI)', () => {
      const target = buildSolicitud({ _id: 'req-1', status: 'buscando' });
      comp.solicitudes = [target];
      comp.addCxcTarget = target;
      svc.agregarCxcs.and.returnValue(throwError(() => ({ error: { error: 'No encontrada' } })));
      svc.listMine.and.returnValue(of([])); // ya no aparece (borrada / cambió de dueño)

      comp.onCxcsAgregadas([]);

      expect(comp.solicitudes).toEqual([target]);
      expect(comp.actionError).toBe('No encontrada');
    });

    it('onCxcsAgregadas(): con error, si el refresh de la lista también falla, no explota y deja el actionError original', () => {
      const target = buildSolicitud({ _id: 'req-1' });
      comp.solicitudes = [target];
      comp.addCxcTarget = target;
      svc.agregarCxcs.and.returnValue(throwError(() => ({ error: { error: 'Timeout' } })));
      svc.listMine.and.returnValue(throwError(() => ({ error: { error: 'No se pudieron cargar las solicitudes.' } })));

      expect(() => comp.onCxcsAgregadas([])).not.toThrow();
      expect(comp.solicitudes).toEqual([target]);
      expect(comp.actionError).toBe('Timeout');
    });
  });

  describe('currentUserId', () => {
    it('lee auth.currentUser.id', () => {
      expect(comp.currentUserId).toBe('u-1');
    });
  });

  // RESILIENCE-001: botón "Reintentar" visible en el estado de error, como vía de
  // recuperación explícita sin depender de crear algo nuevo ni de refrescar el navegador.
  describe('botón "Reintentar" en el estado de error', () => {
    it('aparece cuando loadError está seteado y llama a reload() al clickearlo', async () => {
      // ngOnInit llama reload() automáticamente en el primer detectChanges() — forzamos el
      // error directo en el servicio para llegar al estado loadError sin pisarlo a mano.
      svc.listMine.and.returnValue(throwError(() => ({ error: { error: 'No se pudieron cargar las solicitudes.' } })));

      await TestBed.configureTestingModule({
        declarations: [NumoCollectionRequestComponent],
        schemas: [NO_ERRORS_SCHEMA],
        providers: [
          { provide: NumoCollectionRequestService, useValue: svc },
          { provide: AuthService, useValue: auth },
          { provide: ToastService, useValue: toast },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(NumoCollectionRequestComponent);
      const instance = fixture.componentInstance;
      fixture.detectChanges();

      expect(instance.loadError).toBe('No se pudieron cargar las solicitudes.');

      const boton: HTMLButtonElement | null = fixture.nativeElement.querySelector('.ncr-retry-btn');
      expect(boton).withContext('el botón Reintentar debe existir cuando loadError está seteado').not.toBeNull();

      spyOn(instance, 'reload');
      boton!.click();
      expect(instance.reload).toHaveBeenCalled();
    });
  });
});
