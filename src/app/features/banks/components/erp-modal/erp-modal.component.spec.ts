import { SimpleChange } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { of, throwError, Subject } from 'rxjs';
import { ErpModalComponent } from './erp-modal.component';
import { BankService, BankMovement, ErpLink, ErpCxcAbonoPreview, ErpCxcAbonoMovimiento, ErpCxC, FichaEfectivoCandidata } from '../../../../core/services/bank.service';
import { AuthService } from '../../../../core/services/auth.service';
import { EntidadActivaService } from '../../../../core/services/entidad-activa.service';

// Instanciación directa (sin TestBed) — estos tests cubren solo lógica pura de
// modoSoloFicha/fichaObligatoriaCompleta/closeErpModal (2026-09-14), no requieren
// renderizar el template. El componente no tiene efectos secundarios en el constructor.
describe('ErpModalComponent — modo solo ficha (Transferencias entre cajas)', () => {
  let component: ErpModalComponent;
  let bankServiceSpy: jasmine.SpyObj<BankService>;
  let authServiceSpy: jasmine.SpyObj<AuthService>;
  let sanitizerSpy: jasmine.SpyObj<DomSanitizer>;
  let entidadActivaSpy: EntidadActivaService;

  function buildMovement(overrides: Partial<BankMovement> = {}): BankMovement {
    return {
      _id: 'mov-1',
      banco: 'BBVA',
      fecha: '2026-09-01T00:00:00Z',
      concepto: 'Depósito en efectivo',
      deposito: 1000,
      retiro: null,
      saldo: null,
      saldoCalculado: null,
      numeroAutorizacion: null,
      referenciaNumerica: null,
      status: 'identificado',
      categoria: null,
      folio: null,
      uuidXML: null,
      erpIds: [],
      erpLinks: [],
      saldoErp: null,
      identificadoPor: [],
      ficha: null,
      fichaBy: null,
      fichaNombre: null,
      fichaAt: null,
      fichaDriveFileId: null,
      fichaDriveWebViewLink: null,
      fichaDriveMimeType: null,
      createdAt: '2026-09-01T00:00:00Z',
      ...overrides,
    } as BankMovement;
  }

  function erpLinkTransferenciaCaja(erpId = 'CAJA-1'): ErpLink {
    return {
      erpId, saldoActual: 0, total: 0, folioFiscal: null,
      origen: 'transferencia-caja',
    } as ErpLink;
  }

  // AJUSTE 2026-12-17: segundo origen de modoSoloFicha, distinto de erpLinkTransferenciaCaja()
  // de arriba — este SÍ autocompleta movement.ficha en el backend al confirmar, así que NO
  // exige folio manual (ver folioManualRequerido en el .ts).
  function erpLinkFichaEfectivoTransferencia(erpId = 'FICHA-f-1'): ErpLink {
    return {
      erpId, saldoActual: 0, total: 0, folioFiscal: null,
      origen: 'ficha-efectivo-transferencia',
    } as ErpLink;
  }

  beforeEach(() => {
    bankServiceSpy = jasmine.createSpyObj<BankService>('BankService', [
      'listErpCuentas', 'setErpIds', 'setFicha', 'deleteFicha',
      'adjuntarImagenFicha', 'quitarImagenFicha', 'getFichaImagenBlob', 'buscarCfdis',
      'obtenerNetpayReportePorMovimiento', 'previewCxcAbonos',
      'buscarFichasEfectivoCandidatas', 'setFichaEfectivoIds', 'removeFichaEfectivoId',
    ]);
    authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['hasPermission', 'hasRole']);
    authServiceSpy.hasPermission.and.returnValue(true);
    authServiceSpy.hasRole.and.returnValue(false);
    sanitizerSpy = jasmine.createSpyObj<DomSanitizer>('DomSanitizer', ['bypassSecurityTrustResourceUrl']);
    // arquitectura-erp-modal-fichas-efectivo (2026-12-17): snapshot es un getter real, no un
    // método — no hay nada que espiar con jasmine.createSpyObj, basta un objeto liviano.
    entidadActivaSpy = { snapshot: { rfc: 'TEST-RFC000000', nombre: 'Entidad de prueba' } } as EntidadActivaService;
    // Default: cualquier movimiento normal (fuera de modo solo ficha) que llame
    // initModal() dispara loadErpCuentas() de verdad — necesita un Observable real.
    bankServiceSpy.listErpCuentas.and.returnValue(of({ data: [], pagination: { page: 1, totalPaginas: 1, total: 0 } }));
    // Default (conciliacion-manual-cxc-tags-identidad, PR4): cualquier erpLink/ErpCxC real
    // con serie/folioExterno dispara el preview de abonos de Kore al abrir el modal o al
    // vincular — default neutro para que los specs que no prueban este feature no revienten
    // (mismo criterio que listErpCuentas arriba). Los tests propios del feature pisan esto.
    bankServiceSpy.previewCxcAbonos.and.returnValue(of({
      estado: 'sin_coincidencia', sugerencia: null, movimientos: [], abonosSeleccionadosKore: [],
    }));
    // Default neutro (mismo criterio que arriba): initModal() dispara buscarFichasEfectivo()
    // sola (simplificación del usuario, 2026-12-17) — sin esto, cualquier test de este
    // describe que llame initModal() rompería al suscribirse a un Observable `undefined`.
    bankServiceSpy.buscarFichasEfectivoCandidatas.and.returnValue(of([]));

    component = new ErpModalComponent(bankServiceSpy, authServiceSpy, sanitizerSpy, entidadActivaSpy);
  });

  describe('modoSoloFicha', () => {
    it('es false sin movimiento', () => {
      component.movement = null;
      expect(component.modoSoloFicha).toBeFalse();
    });

    it('es false con erpIds vinculados que NO son de transferencia entre cajas', () => {
      component.movement = buildMovement({
        erpIds: ['cxc-1'],
        erpLinks: [{ erpId: 'cxc-1', saldoActual: 100, total: 100, folioFiscal: 'F-1' } as ErpLink],
      });
      expect(component.modoSoloFicha).toBeFalse();
    });

    it('es true cuando algún erpLink viene de transferencia-caja', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
      });
      expect(component.modoSoloFicha).toBeTrue();
    });

    it('es true cuando algún erpLink viene de ficha-efectivo-transferencia', () => {
      component.movement = buildMovement({
        erpIds: ['FICHA-f-1'],
        erpLinks: [erpLinkFichaEfectivoTransferencia()],
      });
      expect(component.modoSoloFicha).toBeTrue();
    });
  });

  describe('folioManualRequerido', () => {
    it('es true para transferencia-caja (folio físico, sin respaldo digital)', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
      });
      expect(component.folioManualRequerido).toBeTrue();
    });

    it('es false para ficha-efectivo-transferencia (el backend ya autocompleta movement.ficha)', () => {
      component.movement = buildMovement({
        erpIds: ['FICHA-f-1'],
        erpLinks: [erpLinkFichaEfectivoTransferencia()],
      });
      expect(component.folioManualRequerido).toBeFalse();
    });

    it('es false fuera de modo solo ficha (no aplica)', () => {
      component.movement = buildMovement(); // sin erpLinks de modo solo ficha
      expect(component.folioManualRequerido).toBeFalse();
    });
  });

  describe('fichaObligatoriaCompleta', () => {
    function movimientoTransferenciaCaja(overrides: Partial<BankMovement> = {}): BankMovement {
      return buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
        ...overrides,
      });
    }

    it('es true fuera del modo solo ficha, sin importar ficha/documento', () => {
      component.movement = buildMovement(); // sin erpLinks de transferencia-caja
      expect(component.modoSoloFicha).toBeFalse();
      expect(component.fichaObligatoriaCompleta).toBeTrue();
    });

    it('es false en modo solo ficha sin ficha ni documento', () => {
      component.movement = movimientoTransferenciaCaja();
      expect(component.fichaObligatoriaCompleta).toBeFalse();
    });

    it('es false en modo solo ficha con solo uno de los dos (ficha, sin documento)', () => {
      component.movement = movimientoTransferenciaCaja({ ficha: '12345' });
      expect(component.fichaObligatoriaCompleta).toBeFalse();
    });

    it('es false en modo solo ficha con solo uno de los dos (documento, sin ficha)', () => {
      component.movement = movimientoTransferenciaCaja({ fichaDriveWebViewLink: 'https://drive/x' });
      expect(component.fichaObligatoriaCompleta).toBeFalse();
    });

    it('es true en modo solo ficha con ambos completos', () => {
      component.movement = movimientoTransferenciaCaja({
        ficha: '12345',
        fichaDriveWebViewLink: 'https://drive/x',
      });
      expect(component.fichaObligatoriaCompleta).toBeTrue();
    });

    it('es true en modo solo ficha incompleto si el usuario no tiene permiso banks:ficha (no queda atrapado)', () => {
      authServiceSpy.hasPermission.and.callFake((p: string) => p !== 'banks:ficha');
      component.movement = movimientoTransferenciaCaja();
      expect(component.fichaObligatoriaCompleta).toBeTrue();
    });

    // AJUSTE 2026-12-17 (pedido explícito del usuario): ficha-efectivo-transferencia ya NO
    // exige folio manual — el backend lo autocompleta al confirmar (ver folioManualRequerido).
    function movimientoFichaEfectivoTransferencia(overrides: Partial<BankMovement> = {}): BankMovement {
      return buildMovement({
        erpIds: ['FICHA-f-1'],
        erpLinks: [erpLinkFichaEfectivoTransferencia()],
        ...overrides,
      });
    }

    it('ficha-efectivo-transferencia: es false sin comprobante, aunque ya tenga ficha autocompletada', () => {
      component.movement = movimientoFichaEfectivoTransferencia({ ficha: '12001/2026' });
      expect(component.fichaObligatoriaCompleta).toBeFalse();
    });

    it('ficha-efectivo-transferencia: es true con solo el comprobante, SIN exigir ficha', () => {
      component.movement = movimientoFichaEfectivoTransferencia({
        ficha: null, fichaDriveWebViewLink: 'https://drive/x',
      });
      expect(component.fichaObligatoriaCompleta).toBeTrue();
    });
  });

  describe('closeErpModal() — bloqueo en modo solo ficha', () => {
    let closedEmitted: boolean;

    beforeEach(() => {
      closedEmitted = false;
      component.closed.subscribe(() => { closedEmitted = true; });
    });

    it('NO cierra y setea fichaObligatoriaError si el modo solo ficha está incompleto', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
      });
      component.initModal();

      component.closeErpModal();

      expect(closedEmitted).toBeFalse();
      expect(component.showErpCloseConfirm).toBeFalse();
      expect(component.fichaObligatoriaError).toBeTruthy();
    });

    it('cierra normalmente si el modo solo ficha está completo y no hay cambios sin guardar', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
        ficha: '12345',
        fichaDriveWebViewLink: 'https://drive/x',
      });
      component.initModal();

      component.closeErpModal();

      expect(closedEmitted).toBeTrue();
    });

    it('fuera del modo solo ficha, el comportamiento normal de "cerrar sin guardar" no cambia', () => {
      component.movement = buildMovement(); // sin transferencia-caja
      component.initModal();
      component.fichaInput = '999'; // hasUnsavedFicha = true

      component.closeErpModal();

      expect(closedEmitted).toBeFalse();
      expect(component.showErpCloseConfirm).toBeTrue();
      expect(component.fichaObligatoriaError).toBeNull();
    });
  });

  describe('cancelarModoSoloFicha() (2026-09-14, pedido explícito del usuario tras probar el bloqueo)', () => {
    let closedEmitted: boolean;

    beforeEach(() => {
      closedEmitted = false;
      component.closed.subscribe(() => { closedEmitted = true; });
    });

    it('cierra el modal aunque el modo solo ficha esté incompleto (a diferencia de closeErpModal())', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
      });
      component.initModal();

      component.cancelarModoSoloFicha();

      expect(closedEmitted).toBeTrue();
    });

    it('descarta un desvincular sin guardar (erpIds vuelve a erpIdsOriginal)', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
      });
      component.initModal();
      component.unlinkCxC('CAJA-1', new Event('click'));
      expect(component.movement?.erpIds).not.toContain('CAJA-1');

      component.cancelarModoSoloFicha();

      expect(component.movement?.erpIds).toContain('CAJA-1');
      expect(closedEmitted).toBeTrue();
    });
  });

  describe('initModal() — no consulta el ERP en modo solo ficha', () => {
    it('no llama a listErpCuentas cuando el movimiento es de transferencia entre cajas', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
      });
      component.initModal();
      expect(bankServiceSpy.listErpCuentas).not.toHaveBeenCalled();
    });

    it('NO llama a listErpCuentas para un movimiento normal al abrir el modal (2026-10-12: carga perezosa, ya no trae todo el mes sin buscar)', () => {
      component.movement = buildMovement();
      component.initModal();
      expect(bankServiceSpy.listErpCuentas).not.toHaveBeenCalled();
    });
  });

  // Bug real (2026-10-22): un socket 'bank:movement:updated' (ej. tras subir la ficha) le
  // llega de vuelta al MISMO tab que lo originó (emitToBanco no excluye al socket emisor) —
  // banks.component.ts reacciona reasignando erpModalMovement = {...prev, ...updated}, una
  // referencia NUEVA para el MISMO _id, que antes disparaba initModal() y vaciaba el estado
  // de vinculación de CxC en curso. ngOnChanges() ahora distingue "actualización en vivo del
  // mismo movimiento" (no reinicializa) de "modal abierto para otro movimiento" (sí).
  describe('ngOnChanges() — guard contra reseteo por eco de socket (mismo movimiento)', () => {
    it('NO reinicializa el modal cuando llega una actualización del MISMO movimiento (mismo _id, referencia nueva)', () => {
      const mov1 = buildMovement();
      component.movement = mov1;
      component.ngOnChanges({ movement: new SimpleChange(null, mov1, true) });
      bankServiceSpy.listErpCuentas.calls.reset();

      component.erpSearch = 'algo que el usuario ya tipeó';
      (component as any).erpCxcCache.set('cxc-1', { erpId: 'cxc-1' });

      const mov1Actualizado = { ...mov1, fichaDriveWebViewLink: 'https://drive/x' };
      component.movement = mov1Actualizado;
      component.ngOnChanges({ movement: new SimpleChange(mov1, mov1Actualizado, false) });

      expect(component.erpSearch).toBe('algo que el usuario ya tipeó');
      expect((component as any).erpCxcCache.has('cxc-1')).toBeTrue();
      expect(bankServiceSpy.listErpCuentas).not.toHaveBeenCalled();
    });

    it('SÍ reinicializa el modal cuando el movimiento asignado es OTRO (_id distinto)', () => {
      const mov1 = buildMovement({ _id: 'mov-1' });
      component.movement = mov1;
      component.ngOnChanges({ movement: new SimpleChange(null, mov1, true) });
      component.erpSearch = 'búsqueda del movimiento anterior';

      const mov2 = buildMovement({ _id: 'mov-2' });
      component.movement = mov2;
      component.ngOnChanges({ movement: new SimpleChange(mov1, mov2, false) });

      expect(component.erpSearch).toBe('');
    });

    it('reinicializa en el primer bind (firstChange) aunque previousValue sea undefined', () => {
      const mov1 = buildMovement();
      component.movement = mov1;

      component.ngOnChanges({ movement: new SimpleChange(undefined, mov1, true) });

      expect(component.erpHasSearched).toBeFalse();
      expect(bankServiceSpy.listErpCuentas).not.toHaveBeenCalled(); // carga perezosa (2026-10-12)
    });
  });

  describe('carga perezosa de la lista de CxC (2026-10-12)', () => {
    it('initModal() abre en estado "sin buscar todavía" (erpHasSearched false, lista vacía)', () => {
      component.movement = buildMovement();
      component.initModal();
      expect(component.erpHasSearched).toBeFalse();
      expect(component.erpCxcList).toEqual([]);
      expect(bankServiceSpy.listErpCuentas).not.toHaveBeenCalled();
    });

    it('loadErpCuentas() (buscar, Enter o el debounce de tipeo) sí dispara la consulta y marca erpHasSearched', () => {
      component.movement = buildMovement();
      component.initModal();

      component.loadErpCuentas(1);

      expect(bankServiceSpy.listErpCuentas).toHaveBeenCalled();
      expect(component.erpHasSearched).toBeTrue();
    });

    it('onToggleSoloAnticipos() sigue disparando la búsqueda de inmediato (comportamiento pedido explícitamente, no se toca)', () => {
      // Caso real común (2026-11-30): cobranza/contabilidad tienen banks:erp:anticipos pero
      // NO banks:erp:solo-pendientes (nuevo) — sin esto, el gate de "Solo pendientes"
      // interferiría con el switch de anticipos para ese caso, que es el más frecuente.
      authServiceSpy.hasPermission.and.callFake((p: string) => p !== 'banks:erp:solo-pendientes');
      component.movement = buildMovement();
      component.initModal();
      bankServiceSpy.listErpCuentas.calls.reset();

      component.onToggleSoloAnticipos();

      expect(bankServiceSpy.listErpCuentas).toHaveBeenCalled();
      expect(component.erpHasSearched).toBeTrue();
    });

    it('las CxC ya vinculadas (erpLinks) siguen disponibles de inmediato al abrir, sin depender de la lista general', () => {
      component.movement = buildMovement({
        erpIds: ['cxc-1'],
        erpLinks: [{ erpId: 'cxc-1', saldoActual: 100, total: 100, folioFiscal: 'F-1', serie: 'A0', folioExterno: '001' } as ErpLink],
      });
      component.initModal();

      expect(bankServiceSpy.listErpCuentas).not.toHaveBeenCalled();
      expect(component.isCxCLinked('cxc-1')).toBeTrue();
      expect(component.erpLinkLabel('cxc-1')).toBe('A0-001');
    });
  });

  describe('loadErpCuentas() — gate de "Solo pendientes" (2026-11-30: reemplaza hasRole(\'admin\') por el permiso banks:erp:solo-pendientes)', () => {
    it('con banks:erp:solo-pendientes + "Solo pendientes" DESMARCADO + sin serie/folio/nombre: NO dispara el fetch masivo y avisa en erpError', () => {
      // authServiceSpy.hasPermission ya devuelve true por default (ver beforeEach).
      component.movement = buildMovement();
      component.initModal();
      component.erpSearch = '';
      component.erpSoloPendientes = false;

      component.loadErpCuentas(1);

      expect(bankServiceSpy.listErpCuentas).not.toHaveBeenCalled();
      expect(component.erpCxcList).toEqual([]);
      expect(component.erpError).toContain('Solo pendientes');
    });

    it('con banks:erp:solo-pendientes + "Solo pendientes" DESMARCADO + con criterio de búsqueda: sí dispara el fetch', () => {
      component.movement = buildMovement();
      component.initModal();
      component.erpSearch = 'A0-260802013';
      component.erpSoloPendientes = false;

      component.loadErpCuentas(1);

      expect(bankServiceSpy.listErpCuentas).toHaveBeenCalled();
    });

    it('con banks:erp:solo-pendientes + "Solo pendientes" marcado + sin criterio: mantiene el comportamiento actual (ya acotado a saldo pendiente, trae todo)', () => {
      component.movement = buildMovement();
      component.initModal();
      component.erpSearch = '';
      component.erpSoloPendientes = true;

      component.loadErpCuentas(1);

      expect(bankServiceSpy.listErpCuentas).toHaveBeenCalled();
    });

    it('sin banks:erp:solo-pendientes + "Solo pendientes" DESMARCADO + sin criterio: NO se ve afectado por el gate nuevo (browsing sin cambios)', () => {
      authServiceSpy.hasPermission.and.callFake((p: string) => p !== 'banks:erp:solo-pendientes');
      component.movement = buildMovement();
      component.initModal();
      component.erpSearch = '';
      component.erpSoloPendientes = false;

      component.loadErpCuentas(1);

      expect(bankServiceSpy.listErpCuentas).toHaveBeenCalled();
    });
  });

  describe('canGuardar / canAplicarCobro — exclusión mutua (bug real 2026-12-18: la excepción usaba hasRole(\'admin\') literal en vez del permiso banks:erp:solo-pendientes)', () => {
    it('con banks:cobro + banks:erp:solo-pendientes (sin rol admin) y algo cobrable: Guardar y Aplicar Cobro conviven', () => {
      // hasRole('admin') devuelve false por default (ver beforeEach) — simula exactamente al
      // usuario del bug real: el permiso se lo dieron puntual, sin el rol admin completo.
      component.movement = buildMovement({ erpIds: ['CXC-1'] });

      expect(component.canAplicarCobro).toBeTrue();
      expect(component.canGuardar).toBeTrue();
    });

    it('con banks:cobro y algo cobrable pero SIN banks:erp:solo-pendientes (ni rol admin): Guardar se oculta (exclusión mutua se preserva)', () => {
      authServiceSpy.hasPermission.and.callFake((p: string) => p !== 'banks:erp:solo-pendientes');
      component.movement = buildMovement({ erpIds: ['CXC-1'] });

      expect(component.canAplicarCobro).toBeTrue();
      expect(component.canGuardar).toBeFalse();
    });

    it('sin nada cobrable (banks:cobro sin CxC elegibles): Guardar sigue disponible aunque falte banks:erp:solo-pendientes', () => {
      authServiceSpy.hasPermission.and.callFake((p: string) => p !== 'banks:erp:solo-pendientes');
      component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [{ erpId: 'CXC-1', saldoActual: 0, total: 0, folioFiscal: null, origen: 'cfdi_liquidado' } as ErpLink] });

      expect(component.canAplicarCobro).toBeFalse(); // cfdi_liquidado nunca es cobrable
      expect(component.canGuardar).toBeTrue();
    });
  });

  describe('desvinculandoTransferenciaCajaSinGuardar (2026-09-14, bug real)', () => {
    it('es false recién abierto el modal (nada desvinculado todavía)', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
      });
      component.initModal();
      expect(component.desvinculandoTransferenciaCajaSinGuardar).toBeFalse();
    });

    it('es true tras quitar localmente el chip de transferencia caja (unlinkCxC), antes de Guardar', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
      });
      component.initModal();

      component.unlinkCxC('CAJA-1', new Event('click'));

      expect(component.modoSoloFicha).toBeFalse();
      expect(component.desvinculandoTransferenciaCajaSinGuardar).toBeTrue();
    });

    it('deshacerDesvincularTransferenciaCaja() restaura el erpId y vuelve a modoSoloFicha', () => {
      component.movement = buildMovement({
        erpIds: ['CAJA-1'],
        erpLinks: [erpLinkTransferenciaCaja()],
      });
      component.initModal();
      component.unlinkCxC('CAJA-1', new Event('click'));

      component.deshacerDesvincularTransferenciaCaja();

      expect(component.movement?.erpIds).toContain('CAJA-1');
      expect(component.modoSoloFicha).toBeTrue();
      expect(component.desvinculandoTransferenciaCajaSinGuardar).toBeFalse();
    });

    it('es false para un movimiento normal (sin transferencia caja de por medio)', () => {
      component.movement = buildMovement({
        erpIds: ['cxc-1'],
        erpLinks: [{ erpId: 'cxc-1', saldoActual: 100, total: 100, folioFiscal: 'F-1' } as ErpLink],
      });
      component.initModal();

      component.unlinkCxC('cxc-1', new Event('click'));

      expect(component.desvinculandoTransferenciaCajaSinGuardar).toBeFalse();
    });
  });

  // onFichaImagenSelected (2026-10-22, bug real reportado por el usuario): drag&drop y
  // pegado (Ctrl+V) para la ficha fueron eliminados — un paste de un valor copiado de
  // Excel en el buscador de CxC terminaba subiendo el bitmap de la celda como ficha
  // (`@HostListener('window:paste')` global, sin chequear dónde ocurrió el paste).
  // Selección manual de archivo, vía <input type="file">, es ahora el único camino.
  describe('onFichaImagenSelected()', () => {
    function fakeFileInputEvent(file: File | null): Event {
      const input = { files: file ? [file] : [], value: 'C:\\fakepath\\comprobante.png' } as unknown as HTMLInputElement;
      return { target: input } as unknown as Event;
    }

    function fakeImageFile(): File {
      return new File(['contenido'], 'comprobante.png', { type: 'image/png' });
    }

    it('archivo elegido explícitamente, sin documento todavía, con permiso: lo sube', () => {
      component.movement = buildMovement({ fichaDriveWebViewLink: null });
      bankServiceSpy.adjuntarImagenFicha.and.returnValue(of({
        _id: 'mov-1', fichaDriveFileId: 'f-1', fichaDriveWebViewLink: 'https://drive/x', fichaDriveMimeType: 'image/png',
      }));
      const file  = fakeImageFile();
      const event = fakeFileInputEvent(file);

      component.onFichaImagenSelected(event);

      expect(bankServiceSpy.adjuntarImagenFicha).toHaveBeenCalledWith('mov-1', file);
    });

    it('sin archivo seleccionado: no sube nada', () => {
      component.movement = buildMovement({ fichaDriveWebViewLink: null });
      const event = fakeFileInputEvent(null);

      component.onFichaImagenSelected(event);

      expect(bankServiceSpy.adjuntarImagenFicha).not.toHaveBeenCalled();
    });

    it('limpia el value del input tras procesar la selección (permite re-elegir el mismo archivo)', () => {
      component.movement = buildMovement({ fichaDriveWebViewLink: null });
      bankServiceSpy.adjuntarImagenFicha.and.returnValue(of({
        _id: 'mov-1', fichaDriveFileId: 'f-1', fichaDriveWebViewLink: 'https://drive/x', fichaDriveMimeType: 'image/png',
      }));
      const event = fakeFileInputEvent(fakeImageFile());

      component.onFichaImagenSelected(event);

      expect((event.target as HTMLInputElement).value).toBe('');
    });
  });

  // 2026-09-24: _esAnticipoDeCxC() solo miraba erpCxcCache (la sesión actual del
  // modal) — un anticipo vinculado automáticamente por el backend (webhook de Kore
  // / reconciliación, sin que nadie abra el modal) no quedaba cacheado, así que al
  // reabrir el modal esa CxC no se reconocía como anticipo y podía colarse en
  // cobroIds como "cobrable". Fix: mismo fallback a movement.erpLinks que ya usa
  // _origenDeCxC().
  describe('cobroIds — anticipo vinculado sin abrir el modal (fallback a movement.erpLinks)', () => {
    function erpLinkAnticipo(erpId: string): ErpLink {
      return { erpId, saldoActual: 250, total: 250, folioFiscal: null, origen: 'anticipo' } as ErpLink;
    }

    it('erpCxcCache vacío (recién reabierto) + erpLinks con origen:anticipo -> se excluye de cobroIds aunque esté seleccionada para cobro', () => {
      component.movement = buildMovement({ erpIds: ['OPA-00370'], erpLinks: [erpLinkAnticipo('OPA-00370')] });
      component.erpIdsOriginal = ['OPA-00370']; // ya vinculada de una sesión anterior
      component.cobroSeleccionIds = new Set(['OPA-00370']); // el usuario la marcó para cobrar

      expect(component.cobroIds).not.toContain('OPA-00370');
    });

    it('sigue funcionando el camino de la sesión actual (erpCxcCache) cuando SÍ está cacheado', () => {
      component.movement = buildMovement({ erpIds: ['CXC-nueva'], erpLinks: [] });
      (component as any).erpCxcCache.set('CXC-nueva', { esAnticipo: true });

      expect(component.cobroIds).not.toContain('CXC-nueva');
    });

    it('una CxC normal (origen "manual", ni en cache ni anticipo en erpLinks) SÍ es cobrable', () => {
      component.movement = buildMovement({
        erpIds: ['CXC-normal'],
        erpLinks: [{ erpId: 'CXC-normal', saldoActual: 100, total: 100, folioFiscal: null, origen: 'manual' } as ErpLink],
      });
      component.erpIdsOriginal = ['CXC-normal'];
      component.cobroSeleccionIds = new Set(['CXC-normal']);

      expect(component.cobroIds).toContain('CXC-normal');
    });
  });

  // Bug real 2026-10-20: cobro de 18 CxC donde erpCxcCache se vació (initModal() volvió
  // a correr, ej. el padre re-pasó [movement]) entre seleccionarlas y dar "Aplicar Cobro".
  // Las 18 cayeron en el branch de respaldo de confirmErp() (ninguna en cache/lista/links
  // previos), que devolvía saldoPagado/saldoPagadoTotal correctos pero se olvidaba de
  // desglosePorFormaPago/serie/folioExterno/tipoPago/origen — quedaban en Mongo como
  // []/null aunque el cobro real sí se aplicó contra Kore.
  describe('confirmErp() — branch de respaldo (erpId ni en cache, ni en lista, ni en links previos)', () => {
    it('usa los overrides de cobroSaldosErp para desglosePorFormaPago/saldos/catálogo, no los deja vacíos', () => {
      component.movement = buildMovement({ erpIds: ['CXC-huerfana'], erpLinks: [] });
      bankServiceSpy.setErpIds.and.returnValue(of({
        erpIds: ['CXC-huerfana'], erpLinks: [], historialVinculacion: [],
        saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
      } as any));

      component.setCobroSaldosErp({
        saldosActual: { 'CXC-huerfana': 530.05 },
        saldosPagado: { 'CXC-huerfana': 10156.23 },
        saldosPagadoTotal: { 'CXC-huerfana': 10156.23 },
        desglosePorFormaPago: {
          'CXC-huerfana': [{ formaPagoId: '5fa572ddee58480001d04586', formaPagoDescripcion: 'TRANSFERENCIA', monto: 10156.23, fecha: '2026-10-19T22:23:43.293Z' }],
        },
        serie: { 'CXC-huerfana': 'A0' },
        folioExterno: { 'CXC-huerfana': '260904722' },
        tipoPago: { 'CXC-huerfana': 'PPD' },
        origen: { 'CXC-huerfana': 'venta' },
        folioFiscal: { 'CXC-huerfana': 'C4E9D64B-F169-4BBA-B0EF-1EFA42E1F3CF' },
        total: { 'CXC-huerfana': 360.78 },
      });

      component.confirmErp();

      const erpLinksEnviados = bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[];
      expect(erpLinksEnviados).toEqual([{
        erpId: 'CXC-huerfana', saldoActual: 530.05, saldoPagado: 10156.23, saldoPagadoTotal: 10156.23,
        folioFiscal: 'C4E9D64B-F169-4BBA-B0EF-1EFA42E1F3CF', total: 360.78,
        serie: 'A0', folioExterno: '260904722', tipoPago: 'PPD', origen: 'venta',
        desglosePorFormaPago: [{ formaPagoId: '5fa572ddee58480001d04586', formaPagoDescripcion: 'TRANSFERENCIA', monto: 10156.23, fecha: '2026-10-19T22:23:43.293Z' }],
      } as unknown as ErpLink]);
    });

    it('sin catálogo en el override (defensivo, no debería pasar en la práctica): cae a null/0, no revienta', () => {
      component.movement = buildMovement({ erpIds: ['CXC-huerfana'], erpLinks: [] });
      bankServiceSpy.setErpIds.and.returnValue(of({
        erpIds: ['CXC-huerfana'], erpLinks: [], historialVinculacion: [],
        saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
      } as any));

      component.setCobroSaldosErp({
        saldosActual: { 'CXC-huerfana': 530.05 },
        saldosPagado: { 'CXC-huerfana': 10156.23 },
        saldosPagadoTotal: { 'CXC-huerfana': 10156.23 },
        desglosePorFormaPago: {
          'CXC-huerfana': [{ formaPagoId: '5fa572ddee58480001d04586', formaPagoDescripcion: 'TRANSFERENCIA', monto: 10156.23, fecha: '2026-10-19T22:23:43.293Z' }],
        },
      });

      component.confirmErp();

      const erpLinksEnviados = bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[];
      expect(erpLinksEnviados).toEqual([{
        erpId: 'CXC-huerfana', saldoActual: 530.05, saldoPagado: 10156.23, saldoPagadoTotal: 10156.23,
        folioFiscal: null, total: 0, serie: null, folioExterno: null, tipoPago: null, origen: null,
        desglosePorFormaPago: [{ formaPagoId: '5fa572ddee58480001d04586', formaPagoDescripcion: 'TRANSFERENCIA', monto: 10156.23, fecha: '2026-10-19T22:23:43.293Z' }],
      } as unknown as ErpLink]);
    });

    it('sin cobroSaldosErp (no viene de un cobro): desglosePorFormaPago queda [] por falta de dato, no por el bug', () => {
      component.movement = buildMovement({ erpIds: ['CXC-huerfana'], erpLinks: [] });
      bankServiceSpy.setErpIds.and.returnValue(of({
        erpIds: ['CXC-huerfana'], erpLinks: [], historialVinculacion: [],
        saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
      } as any));

      component.confirmErp();

      const erpLinksEnviados = bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[];
      expect(erpLinksEnviados[0].desglosePorFormaPago).toEqual([]);
      expect(erpLinksEnviados[0].saldoActual).toBe(0);
    });
  });

  // Bug real 2026-10-20 (segundo bug, mismo folio): confirmado por el usuario — relacionó
  // las 18 CxC con "Guardar" una por una (reabriendo el modal ERP, sin pasar por cobro-panel)
  // porque guardar las 18 de un tirón no funcionaba. Cada "Guardar" encontraba la CxC en
  // cache/lista (folioFiscal/serie/total/tipoPago se rellenaban bien desde Kore en vivo) pero
  // sin cobroSaldosErp (no hay cobro, solo un alta/edición manual) pisaba a null/[] el
  // saldoPagado/saldoPagadoTotal/desglosePorFormaPago que esa CxC YA tenía de un cobro
  // confirmado antes — borraba en silencio el historial de pago.
  describe('confirmErp() — "Guardar" sin cobro no debe borrar saldoPagado/desglose ya confirmados (cached/inPage)', () => {
    function erpCxcKore(id: string): any {
      return {
        id, serie: 'A0', folio: '260906033', serieExterna: 'A0', folioExterno: '260904708',
        tipoPago: 'PPD', subtotal: 9212.31, impuesto: 1473.97, total: 10686.28,
        saldoActual: 530.05, fechaVencimiento: null, folioFiscal: '1C79231C-0198-48B0-9DC0-6C4C94B374FA',
        origen: 'venta',
      };
    }

    it('rama cached: sin override, conserva saldoPagado/saldoPagadoTotal/desglose del erpLink previo', () => {
      const linkPrevio: ErpLink = {
        erpId: 'CXC-1', saldoActual: 530.05, saldoPagado: 10156.23, saldoPagadoTotal: 10156.23,
        folioFiscal: null, total: 0, serie: null, folioExterno: null, tipoPago: null, origen: null,
        desglosePorFormaPago: [{ formaPagoId: 'fp1', formaPagoDescripcion: 'TRANSFERENCIA', monto: 10156.23, fecha: '2026-10-19T22:23:43.293Z' }],
      } as unknown as ErpLink;
      component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [linkPrevio] });
      (component as any).erpCxcCache.set('CXC-1', erpCxcKore('CXC-1'));
      bankServiceSpy.setErpIds.and.returnValue(of({
        erpIds: ['CXC-1'], erpLinks: [], historialVinculacion: [],
        saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
      } as any));

      component.confirmErp();

      const link = (bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[])[0] as any;
      expect(link.saldoPagado).toBe(10156.23);
      expect(link.saldoPagadoTotal).toBe(10156.23);
      expect(link.desglosePorFormaPago).toEqual(linkPrevio.desglosePorFormaPago as any);
      // el catálogo SÍ se refresca contra Kore en vivo
      expect(link.folioFiscal).toBe('1C79231C-0198-48B0-9DC0-6C4C94B374FA');
      expect(link.serie).toBe('A0');
    });

    it('rama inPage: mismo criterio que cached', () => {
      const linkPrevio: ErpLink = {
        erpId: 'CXC-2', saldoActual: 413.88, saldoPagado: 7930.42, saldoPagadoTotal: 7930.42,
        folioFiscal: null, total: 0, serie: null, folioExterno: null, tipoPago: null, origen: null,
        desglosePorFormaPago: [{ formaPagoId: 'fp1', formaPagoDescripcion: 'TRANSFERENCIA', monto: 7930.42, fecha: '2026-10-19T22:23:43.293Z' }],
      } as unknown as ErpLink;
      component.movement = buildMovement({ erpIds: ['CXC-2'], erpLinks: [linkPrevio] });
      component.erpCxcList = [erpCxcKore('CXC-2')];
      bankServiceSpy.setErpIds.and.returnValue(of({
        erpIds: ['CXC-2'], erpLinks: [], historialVinculacion: [],
        saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
      } as any));

      component.confirmErp();

      const link = (bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[])[0] as any;
      expect(link.saldoPagado).toBe(7930.42);
      expect(link.saldoPagadoTotal).toBe(7930.42);
      expect(link.desglosePorFormaPago).toEqual(linkPrevio.desglosePorFormaPago as any);
    });

    it('rama cached: un cobro real (con override) sigue pisando el valor previo, no lo conserva', () => {
      const linkPrevio: ErpLink = {
        erpId: 'CXC-1', saldoActual: 530.05, saldoPagado: 100, saldoPagadoTotal: 100,
        folioFiscal: null, total: 0, serie: null, folioExterno: null, tipoPago: null, origen: null,
        desglosePorFormaPago: [{ formaPagoId: 'fp-viejo', formaPagoDescripcion: 'EFECTIVO', monto: 100, fecha: '2026-01-01T00:00:00Z' }],
      } as unknown as ErpLink;
      component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [linkPrevio] });
      (component as any).erpCxcCache.set('CXC-1', erpCxcKore('CXC-1'));
      bankServiceSpy.setErpIds.and.returnValue(of({
        erpIds: ['CXC-1'], erpLinks: [], historialVinculacion: [],
        saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
      } as any));

      component.setCobroSaldosErp({
        saldosActual: { 'CXC-1': 420.05 },
        saldosPagado: { 'CXC-1': 10220 },
        saldosPagadoTotal: { 'CXC-1': 10220 },
        desglosePorFormaPago: {
          'CXC-1': [{ formaPagoId: 'fp-nuevo', formaPagoDescripcion: 'TRANSFERENCIA', monto: 10120, fecha: '2026-10-20T00:00:00Z' }],
        },
      });

      component.confirmErp();

      const link = (bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[])[0] as any;
      expect(link.saldoPagado).toBe(10220);
      expect(link.desglosePorFormaPago).toEqual([{ formaPagoId: 'fp-nuevo', formaPagoDescripcion: 'TRANSFERENCIA', monto: 10120, fecha: '2026-10-20T00:00:00Z' }]);
    });

    it('rama cached: CxC nueva (sin erpLink previo) sigue sin inventar saldoPagado — queda null/[]', () => {
      component.movement = buildMovement({ erpIds: ['CXC-nueva'], erpLinks: [] });
      (component as any).erpCxcCache.set('CXC-nueva', erpCxcKore('CXC-nueva'));
      bankServiceSpy.setErpIds.and.returnValue(of({
        erpIds: ['CXC-nueva'], erpLinks: [], historialVinculacion: [],
        saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
      } as any));

      component.confirmErp();

      const link = (bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[])[0] as any;
      expect(link.saldoPagado).toBeNull();
      expect(link.saldoPagadoTotal).toBeNull();
      expect(link.desglosePorFormaPago).toEqual([]);
    });
  });

  // Fix 3 (2026-09-25, pedido explícito del usuario): ver folios de un reporte Netpay
  // confirmado directamente desde este modal, sin depender de abrir el panel de Netpay ni de
  // exportar el Excel.
  describe('esErpIdNetpayReporte()', () => {
    it('es true para un erpLink con origen netpay-reporte', () => {
      component.movement = buildMovement({
        erpIds: ['NETPAYRPT-CLAVE-1'],
        erpLinks: [{ erpId: 'NETPAYRPT-CLAVE-1', saldoActual: 1000, total: 1000, folioFiscal: null, origen: 'netpay-reporte' } as ErpLink],
      });
      expect(component.esErpIdNetpayReporte('NETPAYRPT-CLAVE-1')).toBeTrue();
    });

    it('es false para una CxC normal', () => {
      component.movement = buildMovement({
        erpIds: ['cxc-1'],
        erpLinks: [{ erpId: 'cxc-1', saldoActual: 100, total: 100, folioFiscal: 'F-1' } as ErpLink],
      });
      expect(component.esErpIdNetpayReporte('cxc-1')).toBeFalse();
    });
  });

  describe('initModal() — folios de reporte Netpay confirmado (Fix 3)', () => {
    function erpLinkNetpayReporte(erpId = 'NETPAYRPT-CLAVE-1'): ErpLink {
      return { erpId, saldoActual: 1000, total: 1000, folioFiscal: null, origen: 'netpay-reporte' } as ErpLink;
    }

    it('trae el reporte por movementId cuando hay un erpLink de origen netpay-reporte', () => {
      const reporte = { _id: 'rep-1', folios: [] } as any;
      bankServiceSpy.obtenerNetpayReportePorMovimiento.and.returnValue(of({ reporte }));
      component.movement = buildMovement({
        erpIds: ['NETPAYRPT-CLAVE-1'],
        erpLinks: [erpLinkNetpayReporte()],
      });

      component.initModal();

      expect(bankServiceSpy.obtenerNetpayReportePorMovimiento).toHaveBeenCalledWith('mov-1');
      expect(component.netpayReporte).toEqual(reporte);
    });

    it('404 (sin reporte para este movimiento): queda en null en silencio, no rompe initModal()', () => {
      bankServiceSpy.obtenerNetpayReportePorMovimiento.and.returnValue(throwError(() => ({ error: { error: 'Reporte Netpay para este movimiento no encontrado' } })));
      component.movement = buildMovement({
        erpIds: ['NETPAYRPT-CLAVE-1'],
        erpLinks: [erpLinkNetpayReporte()],
      });

      component.initModal();

      expect(component.netpayReporte).toBeNull();
    });

    it('no consulta nada para un movimiento normal (sin erpLink de origen netpay-reporte)', () => {
      component.movement = buildMovement();
      component.initModal();
      expect(bankServiceSpy.obtenerNetpayReportePorMovimiento).not.toHaveBeenCalled();
      expect(component.netpayReporte).toBeNull();
    });
  });

  // Fix 2026-10-07 (pedido explícito del usuario): el chip de un erpId NETPAYRPT-<claveRastreo>
  // caía al '—' genérico (nunca tiene serie/folioExterno de Kore) — ahora muestra la clave de
  // rastreo en vez de dejarla solo visible al hacer hover sobre el chip.
  describe('erpLinkLabel() — erpId sintético de Netpay', () => {
    it('devuelve "Netpay <claveRastreo>" cuando el erpId es de origen netpay-reporte y hay netpayReporte cargado', () => {
      component.movement = buildMovement({
        erpIds: ['NETPAYRPT-ABC123'],
        erpLinks: [{ erpId: 'NETPAYRPT-ABC123', saldoActual: 1000, total: 1000, folioFiscal: null, origen: 'netpay-reporte' } as ErpLink],
      });
      component.netpayReporte = { _id: 'rep-1', claveRastreo: 'ABC123', folios: [] } as any;

      expect(component.erpLinkLabel('NETPAYRPT-ABC123')).toBe('Netpay ABC123');
    });

    it('cae al "—" si es de origen netpay-reporte pero netpayReporte todavía no cargó (ej. 404)', () => {
      component.movement = buildMovement({
        erpIds: ['NETPAYRPT-ABC123'],
        erpLinks: [{ erpId: 'NETPAYRPT-ABC123', saldoActual: 1000, total: 1000, folioFiscal: null, origen: 'netpay-reporte' } as ErpLink],
      });
      component.netpayReporte = null;

      expect(component.erpLinkLabel('NETPAYRPT-ABC123')).toBe('—');
    });
  });

  // Shopify (PR3, design.md "erp-modal.component.ts | Modify: chip label `Shopify <payoutId>`
  // when origen starts with shopify-reporte") — sin consulta aparte al backend, el payoutId
  // se extrae directo del erpId sintético (ver esErpIdShopifyReporte/erpLinkLabel).
  describe('esErpIdShopifyReporte()', () => {
    it('es true para un erpLink con origen shopify-reporte (confirmado automático)', () => {
      component.movement = buildMovement({
        erpIds: ['SHOPIFYRPT-147466256569'],
        erpLinks: [{ erpId: 'SHOPIFYRPT-147466256569', saldoActual: 1000, total: 1000, folioFiscal: null, origen: 'shopify-reporte' } as ErpLink],
      });
      expect(component.esErpIdShopifyReporte('SHOPIFYRPT-147466256569')).toBeTrue();
    });

    it('es true para un erpLink con origen shopify-reporte-manual (resuelto manualmente)', () => {
      component.movement = buildMovement({
        erpIds: ['SHOPIFYRPT-147466256569-MANUAL'],
        erpLinks: [{ erpId: 'SHOPIFYRPT-147466256569-MANUAL', saldoActual: 1000, total: 1000, folioFiscal: null, origen: 'shopify-reporte-manual' } as ErpLink],
      });
      expect(component.esErpIdShopifyReporte('SHOPIFYRPT-147466256569-MANUAL')).toBeTrue();
    });

    it('es false para una CxC normal', () => {
      component.movement = buildMovement({
        erpIds: ['cxc-1'],
        erpLinks: [{ erpId: 'cxc-1', saldoActual: 100, total: 100, folioFiscal: 'F-1' } as ErpLink],
      });
      expect(component.esErpIdShopifyReporte('cxc-1')).toBeFalse();
    });
  });

  describe('erpLinkLabel() — erpId sintético de Shopify', () => {
    it('devuelve "Shopify <payoutId>" para el erpId de confirmación automática (sin -MANUAL)', () => {
      component.movement = buildMovement({
        erpIds: ['SHOPIFYRPT-147466256569'],
        erpLinks: [{ erpId: 'SHOPIFYRPT-147466256569', saldoActual: 1000, total: 1000, folioFiscal: null, origen: 'shopify-reporte' } as ErpLink],
      });
      expect(component.erpLinkLabel('SHOPIFYRPT-147466256569')).toBe('Shopify 147466256569');
    });

    it('devuelve "Shopify <payoutId>" para el erpId de resolución manual (recorta el sufijo -MANUAL)', () => {
      component.movement = buildMovement({
        erpIds: ['SHOPIFYRPT-147466256569-MANUAL'],
        erpLinks: [{ erpId: 'SHOPIFYRPT-147466256569-MANUAL', saldoActual: 1000, total: 1000, folioFiscal: null, origen: 'shopify-reporte-manual' } as ErpLink],
      });
      expect(component.erpLinkLabel('SHOPIFYRPT-147466256569-MANUAL')).toBe('Shopify 147466256569');
    });
  });

  // conciliacion-manual-cxc-tags-identidad (PR4): preview de abonos de Kore (GET
  // /erp/cxc-abonos) consultado al abrir el modal para una CxC ya vinculada (reopen) y al
  // vincular una CxC nueva — ver _cargarAbonoPreview()/getAbonoPreview() en el .ts.
  describe('conciliacion-manual-cxc-tags-identidad (PR4) — preview de abonos de Kore', () => {
    function movimientoKore(key: string, total: number, esPropio: boolean, formaPagoDescripcion = 'TRANSFERENCIA'): ErpCxcAbonoMovimiento {
      return {
        key, fecha: '2026-11-01T00:00:00Z', total, serie: 'A0', folio: '0001', esPropio,
        formasPago: [{ formaPagoId: 'fp-1', formaPagoDescripcion, monto: total, adicionales: [] }],
      };
    }

    function previewConfiable(saldoErpAportado = 1000, saldoPagado: number | null = 1000): ErpCxcAbonoPreview {
      return {
        estado: 'confiable',
        sugerencia: { saldoErpAportado, saldoPagadoTotal: saldoErpAportado, saldoPagado },
        movimientos: [movimientoKore('kore-1', saldoErpAportado, true)],
        abonosSeleccionadosKore: [],
      };
    }

    function erpLinkVinculada(erpId = 'CXC-1'): ErpLink {
      return { erpId, saldoActual: 0, total: 1000, folioFiscal: 'F-1', serie: 'A0', folioExterno: '260904700' } as ErpLink;
    }

    describe('initModal() — reopen de una CxC real ya vinculada', () => {
      it('llama previewCxcAbonos con serie/folioExterno/movementId del erpLink', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable()));
        component.movement = buildMovement({ _id: 'mov-9', erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });

        component.initModal();

        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledWith('A0', '260904700', 'mov-9');
      });

      it('estado confiable: precarga la sugerencia como editable, premarca esPropio y NO abre el selector de entrada', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable(1234.5, 1234.5)));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });

        component.initModal();

        const st = component.getAbonoPreview('CXC-1')!;
        expect(st.estado).toBe('confiable');
        expect(st.montoAportado).toBe(1234.5);
        expect(st.aporteFuente).toBe('kore-tag');
        expect(st.mostrarSelector).toBeFalse();
        expect(st.seleccionadas.has('kore-1')).toBeTrue();
      });

      it('el usuario SIEMPRE puede abrir el selector manual aunque el match sea confiable', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable()));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        component.toggleSelectorManual('CXC-1');

        expect(component.getAbonoPreview('CXC-1')!.mostrarSelector).toBeTrue();
      });

      it('sin banks:erp:solo-pendientes: ni siquiera se consulta el preview de abonos (toda la sección queda oculta, pedido explícito del usuario 2026-11-30)', () => {
        authServiceSpy.hasPermission.and.callFake((p: string) => p !== 'banks:erp:solo-pendientes');
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable()));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });

        component.initModal();

        expect(bankServiceSpy.previewCxcAbonos).not.toHaveBeenCalled();
        expect(component.getAbonoPreview('CXC-1')).toBeUndefined();

        // Defensa en profundidad: toggleSelectorManual() tampoco hace nada, aunque de
        // alguna forma se lo llamara (el botón ya está oculto por el template).
        component.toggleSelectorManual('CXC-1');
        expect(component.getAbonoPreview('CXC-1')).toBeUndefined();
      });

      ['ambigua', 'sin_coincidencia', 'cxc_no_encontrada'].forEach(estado => {
        it(`estado ${estado}: no hay sugerencia confiable — el selector manual se muestra directamente`, () => {
          bankServiceSpy.previewCxcAbonos.and.returnValue(of({
            estado: estado as ErpCxcAbonoPreview['estado'], sugerencia: null,
            movimientos: [movimientoKore('kore-1', 500, true), movimientoKore('kore-2', 300, false)],
            abonosSeleccionadosKore: [],
          }));
          component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });

          component.initModal();

          const st = component.getAbonoPreview('CXC-1')!;
          expect(st.estado).toBe(estado as ErpCxcAbonoPreview['estado']);
          expect(st.mostrarSelector).toBeTrue();
          expect(st.movimientos.length).toBe(2);
          expect(st.seleccionadas.size).toBe(0); // sin reopen previo, nada premarcado solo
        });
      });

      it('toggleSelectorManual colapsa/expande igual en estados sin sugerencia confiable (pedido 2026-11-30: botón para achicar la lista de abonos)', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'sin_coincidencia', sugerencia: null,
          movimientos: [movimientoKore('kore-1', 500, true)],
          abonosSeleccionadosKore: [],
        }));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        expect(component.getAbonoPreview('CXC-1')!.mostrarSelector).toBeTrue();

        component.toggleSelectorManual('CXC-1');
        expect(component.getAbonoPreview('CXC-1')!.mostrarSelector).toBeFalse();

        component.toggleSelectorManual('CXC-1');
        expect(component.getAbonoPreview('CXC-1')!.mostrarSelector).toBeTrue();
      });

      it('kore_no_disponible (fallo real de red): cae a selección manual, sin romper initModal()', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(throwError(() => ({ error: { error: 'timeout' } })));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });

        component.initModal();

        const st = component.getAbonoPreview('CXC-1')!;
        expect(st.estado).toBe('kore_no_disponible');
        expect(st.mostrarSelector).toBeTrue();
        expect(st.loading).toBeFalse();
      });

      it('reopen: abonosSeleccionadosKore del servidor premarca esas keys SIN importar el estado devuelto esta vez (incluso kore_no_disponible/cxc_no_encontrada)', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'cxc_no_encontrada', sugerencia: null, movimientos: [], abonosSeleccionadosKore: ['kore-viejo'],
        }));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });

        component.initModal();

        expect(component.getAbonoPreview('CXC-1')!.seleccionadas.has('kore-viejo')).toBeTrue();
      });

      it('reopen gana sobre esPropio: si hay abonosSeleccionadosKore previo, NO premarca esPropio aunque el estado sea confiable', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'confiable',
          sugerencia: { saldoErpAportado: 1000, saldoPagadoTotal: 1000, saldoPagado: 1000 },
          movimientos: [movimientoKore('kore-1', 1000, true), movimientoKore('kore-viejo', 1000, false)],
          abonosSeleccionadosKore: ['kore-viejo'],
        }));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });

        component.initModal();

        const st = component.getAbonoPreview('CXC-1')!;
        expect(st.seleccionadas.has('kore-viejo')).toBeTrue();
        expect(st.seleccionadas.has('kore-1')).toBeFalse();
      });

      it('no consulta el preview para un erpLink de transferencia-caja (sin serie/folioExterno real de Kore)', () => {
        component.movement = buildMovement({
          erpIds: ['CAJA-1'],
          erpLinks: [{ erpId: 'CAJA-1', saldoActual: 0, total: 0, folioFiscal: null, origen: 'transferencia-caja' } as ErpLink],
        });

        component.initModal();

        expect(bankServiceSpy.previewCxcAbonos).not.toHaveBeenCalled();
        expect(component.getAbonoPreview('CAJA-1')).toBeUndefined();
      });
    });

    describe('cache del preview de abonos (2026-11-30, pedido explícito del usuario — evitar reconsultar Kore innecesariamente)', () => {
      it('reabrir el mismo movimiento (mismo _id) no vuelve a llamar previewCxcAbonos si ya hay un preview resuelto', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable()));
        component.movement = buildMovement({ _id: 'mov-9', erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(1);

        component.movement = buildMovement({ _id: 'mov-9', erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(1);
      });

      it('actualizarAbonoPreview() fuerza una reconsulta aunque ya haya un preview cacheado para esa CxC', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable()));
        component.movement = buildMovement({ _id: 'mov-9', erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(1);

        component.actualizarAbonoPreview('CXC-1');

        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(2);
      });

      it('cambiar a OTRO movimiento (distinto _id) sí limpia el cache y vuelve a consultar Kore', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable()));
        component.movement = buildMovement({ _id: 'mov-9', erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(1);

        component.movement = buildMovement({ _id: 'mov-otro', erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(2);
        expect(component.getAbonoPreview('CXC-1')).toBeDefined();
      });

      it('no dispara una segunda consulta para la misma CxC mientras la primera sigue en curso (ni siquiera forzada)', () => {
        const subject = new Subject<ErpCxcAbonoPreview>();
        bankServiceSpy.previewCxcAbonos.and.returnValue(subject.asObservable());
        component.movement = buildMovement({ _id: 'mov-9', erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });

        component.initModal();
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(1);
        expect(component.getAbonoPreview('CXC-1')!.loading).toBeTrue();

        // Reopen del modal (mismo movimiento) mientras la request anterior sigue pendiente —
        // no debería disparar una segunda request para el mismo erpId.
        component.initModal();
        // "Actualizar" (force: true) tampoco debería colarse mientras hay una en curso.
        component.actualizarAbonoPreview('CXC-1');
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(1);

        subject.next(previewConfiable());
        subject.complete();

        const st = component.getAbonoPreview('CXC-1')!;
        expect(st.loading).toBeFalse();
        expect(st.estado).toBe('confiable');
      });

      it('actualizarAbonoPreview(): si no puede resolver serie/folioExterno, deja un mensaje de error sin llamar a Kore', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable()));
        component.movement = buildMovement({ _id: 'mov-9', erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(1);

        // Edge case: el erpLink ya no trae serie/folioExterno, y esta CxC no viene de
        // toggleCxC() (no hay entrada en erpCxcCache) — actualizarAbonoPreview() no tiene de
        // dónde resolver la consulta.
        component.movement!.erpLinks = [
          { erpId: 'CXC-1', saldoActual: 0, total: 1000, folioFiscal: 'F-1', serie: null, folioExterno: null } as unknown as ErpLink,
        ];

        component.actualizarAbonoPreview('CXC-1');

        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(1);
        expect(component.getAbonoPreview('CXC-1')!.errorActualizar).toContain('No se pudo identificar');
      });
    });

    describe('concurrencia limitada en la carga inicial (2026-11-30, pedido explícito del usuario — evitar ráfaga de requests a Kore y salto de layout)', () => {
      function erpLinkVinculadaN(n: number): ErpLink {
        return {
          erpId: `CXC-${n}`, saldoActual: 0, total: 1000, folioFiscal: `F-${n}`,
          serie: 'A0', folioExterno: `26090470${n}`,
        } as ErpLink;
      }

      it('con 3 CxC vinculadas, como máximo 2 consultas a Kore están en vuelo a la vez — la 3ra arranca recién cuando una de las 2 primeras resuelve', () => {
        const subjectsPorFolio = new Map<string, Subject<ErpCxcAbonoPreview>>();
        bankServiceSpy.previewCxcAbonos.and.callFake((_serie: string, folio: string) => {
          const subject = new Subject<ErpCxcAbonoPreview>();
          subjectsPorFolio.set(folio, subject);
          return subject.asObservable();
        });
        component.movement = buildMovement({
          _id: 'mov-concurrencia',
          erpIds: ['CXC-1', 'CXC-2', 'CXC-3'],
          erpLinks: [erpLinkVinculadaN(1), erpLinkVinculadaN(2), erpLinkVinculadaN(3)],
        });

        component.initModal();

        // Las 3 filas muestran el skeleton (loading) desde el primer render...
        expect(component.getAbonoPreview('CXC-1')!.loading).toBeTrue();
        expect(component.getAbonoPreview('CXC-2')!.loading).toBeTrue();
        expect(component.getAbonoPreview('CXC-3')!.loading).toBeTrue();
        // ...pero solo las primeras 2 dispararon la consulta real a Kore (concurrencia = 2).
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(2);
        expect(subjectsPorFolio.has('260904701')).toBeTrue();
        expect(subjectsPorFolio.has('260904702')).toBeTrue();
        expect(subjectsPorFolio.has('260904703')).toBeFalse();

        // Al resolver una de las 2 primeras, recién ahí se dispara la 3ra (sale de la cola).
        subjectsPorFolio.get('260904701')!.next(previewConfiable());
        subjectsPorFolio.get('260904701')!.complete();

        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(3);
        expect(subjectsPorFolio.has('260904703')).toBeTrue();
        expect(component.getAbonoPreview('CXC-1')!.loading).toBeFalse();
        expect(component.getAbonoPreview('CXC-3')!.loading).toBeTrue();

        subjectsPorFolio.get('260904702')!.next(previewConfiable());
        subjectsPorFolio.get('260904702')!.complete();
        subjectsPorFolio.get('260904703')!.next(previewConfiable());
        subjectsPorFolio.get('260904703')!.complete();
      });

      it('toggleCxC() y actualizarAbonoPreview() disparan de inmediato, sin pasar por la cola de concurrencia de initModal()', () => {
        const subjectsPorFolio = new Map<string, Subject<ErpCxcAbonoPreview>>();
        bankServiceSpy.previewCxcAbonos.and.callFake((_serie: string, folio: string) => {
          const subject = new Subject<ErpCxcAbonoPreview>();
          subjectsPorFolio.set(folio, subject);
          return subject.asObservable();
        });
        component.movement = buildMovement({
          _id: 'mov-concurrencia-2',
          erpIds: ['CXC-1', 'CXC-2', 'CXC-3'],
          erpLinks: [erpLinkVinculadaN(1), erpLinkVinculadaN(2), erpLinkVinculadaN(3)],
        });

        component.initModal();
        // Las 2 primeras de la cola ya están en vuelo (concurrencia = 2); la 3ra sigue en cola.
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(2);

        // Una CxC nueva marcada por el usuario en esta sesión (toggleCxC) no espera en la cola.
        component.toggleCxC('CXC-nueva', {
          id: 'CXC-nueva', serie: 'A0', folio: '0009', serieExterna: 'A0', folioExterno: 'FOLIO-NUEVA',
          tipoPago: 'PPD', subtotal: 100, impuesto: 16, total: 116, saldoActual: 116, fechaVencimiento: null,
        } as ErpCxC);

        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(3);
        expect(component.getAbonoPreview('CXC-nueva')!.loading).toBeTrue();
      });

      it('bug real de revisión (resilience, 2026-11-30): cambiar de movimiento ANTES de que la cola del anterior drene cancela esa cola — una respuesta tardía del movimiento viejo no pisa el preview ya resuelto del movimiento nuevo', () => {
        const calls: { folio: string; subject: Subject<ErpCxcAbonoPreview> }[] = [];
        bankServiceSpy.previewCxcAbonos.and.callFake((_serie: string, folio: string) => {
          const subject = new Subject<ErpCxcAbonoPreview>();
          calls.push({ folio, subject });
          return subject.asObservable();
        });

        // Movimiento A, 3 CxC vinculadas: CXC-1 y CXC-2 arrancan de inmediato (concurrencia=2),
        // CXC-3 queda esperando turno en la cola (nunca llega a dispararse).
        component.movement = buildMovement({
          _id: 'mov-A',
          erpIds: ['CXC-1', 'CXC-2', 'CXC-3'],
          erpLinks: [erpLinkVinculadaN(1), erpLinkVinculadaN(2), erpLinkVinculadaN(3)],
        });
        component.initModal();
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(2);

        // Cambia a movimiento B (distinto _id) ANTES de que nada de la cola de A resuelva.
        component.movement = buildMovement({
          _id: 'mov-B',
          erpIds: ['CXC-1'],
          erpLinks: [erpLinkVinculadaN(1)],
        });
        component.initModal();

        // B dispara su propia consulta para CXC-1 (cache por movimiento ya probado en otro
        // test) — es la 3ra llamada total, independiente de la cola vieja de A.
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(3);
        const callB = calls[2];
        callB.subject.next(previewConfiable(777, 777));
        callB.subject.complete();
        expect(component.getAbonoPreview('CXC-1')!.loading).toBeFalse();
        expect(component.getAbonoPreview('CXC-1')!.montoAportado).toBe(777);

        // Ahora resuelve TARDE la request vieja de A para CXC-1 (calls[0], ya en vuelo cuando
        // se cambió de movimiento). Con la cola de A cancelada (_previewQueueSub.unsubscribe()
        // en initModal()), esto no debe tener ningún efecto sobre el preview ya resuelto de B.
        calls[0].subject.next(previewConfiable(111, 111));
        calls[0].subject.complete();
        expect(component.getAbonoPreview('CXC-1')!.montoAportado).toBe(777);

        // Y la 3ra de A, que ni siquiera había arrancado (seguía esperando turno), nunca debe
        // dispararse — la cola vieja quedó completamente cancelada, no solo "pausada".
        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledTimes(3);
      });
    });

    describe('toggleCxC() — CxC nueva de esta sesión también dispara el preview', () => {
      function erpCxcNueva(id = 'CXC-nueva'): ErpCxC {
        return {
          id, serie: 'A0', folio: '0001', serieExterna: 'A0', folioExterno: '260904701',
          tipoPago: 'PPD', subtotal: 800, impuesto: 128, total: 928, saldoActual: 928,
          fechaVencimiento: null,
        };
      }

      it('llama previewCxcAbonos con la serieExterna/folioExterno de la ErpCxC recién marcada', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable()));
        component.movement = buildMovement({ _id: 'mov-7', erpIds: [], erpLinks: [] });
        component.initModal();

        component.toggleCxC('CXC-nueva', erpCxcNueva());

        expect(bankServiceSpy.previewCxcAbonos).toHaveBeenCalledWith('A0', '260904701', 'mov-7');
        expect(component.getAbonoPreview('CXC-nueva')).toBeDefined();
      });

      it('desmarcar esa misma CxC en la sesión actual limpia su preview', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable()));
        component.movement = buildMovement({ erpIds: [], erpLinks: [] });
        component.initModal();
        component.toggleCxC('CXC-nueva', erpCxcNueva());

        component.toggleCxC('CXC-nueva');

        expect(component.getAbonoPreview('CXC-nueva')).toBeUndefined();
      });
    });

    describe('toggleAbonoMovimiento() — selección manual recalcula el monto y pasa aporteFuente a seleccion-manual', () => {
      it('marcar una línea bancaria suma su total a montoAportado y montoPagadoBancario', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'sin_coincidencia', sugerencia: null,
          movimientos: [movimientoKore('kore-1', -500, false), movimientoKore('kore-2', -300, false, 'EFECTIVO')],
          abonosSeleccionadosKore: [],
        }));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        component.toggleAbonoMovimiento('CXC-1', 'kore-1');

        const st = component.getAbonoPreview('CXC-1')!;
        expect(st.montoAportado).toBe(500);
        expect(st.montoPagadoBancario).toBe(500); // TRANSFERENCIA es bancaria
        expect(st.aporteFuente).toBe('seleccion-manual');
      });

      it('una forma de pago no bancaria (EFECTIVO) suma a montoAportado pero NO a montoPagadoBancario', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'sin_coincidencia', sugerencia: null,
          movimientos: [movimientoKore('kore-2', -300, false, 'EFECTIVO')],
          abonosSeleccionadosKore: [],
        }));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        component.toggleAbonoMovimiento('CXC-1', 'kore-2');

        const st = component.getAbonoPreview('CXC-1')!;
        expect(st.montoAportado).toBe(300);
        expect(st.montoPagadoBancario).toBe(0);
      });

      it('pedido explícito del usuario (2026-11-30): un movimiento con saldo POSITIVO (cargo, no abono) no se puede agregar a la selección', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'sin_coincidencia', sugerencia: null,
          movimientos: [movimientoKore('kore-pos', 500, false)],
          abonosSeleccionadosKore: [],
        }));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        component.toggleAbonoMovimiento('CXC-1', 'kore-pos');

        const st = component.getAbonoPreview('CXC-1')!;
        expect(st.seleccionadas.has('kore-pos')).toBeFalse();
        // No-op completo: ni siquiera se recalcula el monto (nada cambió realmente).
        expect(st.montoAportado).toBeNull();
      });

      it('movimientosSeleccionables() excluye los de saldo positivo, deja solo los negativos', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'sin_coincidencia', sugerencia: null,
          movimientos: [movimientoKore('kore-neg', -500, false), movimientoKore('kore-pos', 300, false)],
          abonosSeleccionadosKore: [],
        }));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        const st = component.getAbonoPreview('CXC-1')!;
        const seleccionables = component.movimientosSeleccionables(st);

        expect(seleccionables.map(m => m.key)).toEqual(['kore-neg']);
      });

      it('editar la sugerencia confiable (destildar la línea auto-marcada) pasa aporteFuente a seleccion-manual', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable(1000, 1000)));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();
        expect(component.getAbonoPreview('CXC-1')!.aporteFuente).toBe('kore-tag');

        component.toggleAbonoMovimiento('CXC-1', 'kore-1'); // la destilda (estaba premarcada por esPropio)

        const st = component.getAbonoPreview('CXC-1')!;
        expect(st.aporteFuente).toBe('seleccion-manual');
        expect(st.montoAportado).toBe(0);
      });

      it('bug real (2026-11-30): una línea con total en signo negativo (ej. reversa de Kore) se normaliza a positivo, igual que la inferencia automática del backend', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'sin_coincidencia', sugerencia: null,
          movimientos: [movimientoKore('kore-neg', -500, false)],
          abonosSeleccionadosKore: [],
        }));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        component.toggleAbonoMovimiento('CXC-1', 'kore-neg');

        const st = component.getAbonoPreview('CXC-1')!;
        expect(st.montoAportado).toBe(500);
        expect(st.montoPagadoBancario).toBe(500); // TRANSFERENCIA es bancaria
      });
    });

    describe('abonoMismatch() — warning no bloqueante cuando la suma no cuadra con el depósito', () => {
      it('es true cuando el monto aportado difiere del depósito bancario', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable(500, 500)));
        component.movement = buildMovement({ deposito: 1000, erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        expect(component.abonoMismatch('CXC-1')).toBeTrue();
      });

      it('es false cuando el monto aportado coincide con el depósito bancario', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable(1000, 1000)));
        component.movement = buildMovement({ deposito: 1000, erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        expect(component.abonoMismatch('CXC-1')).toBeFalse();
      });

      it('es false mientras el preview todavía está cargando (no corta el guardado)', () => {
        component.movement = buildMovement({ deposito: 1000, erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        // Estado "cargando" directo — mismo shape que el set() inicial de
        // _cargarAbonoPreview(), antes de que resuelva el Observable.
        component.abonoPreview.set('CXC-1', { loading: true, estado: null, movimientos: [], seleccionadas: new Set(), aporteFuente: 'kore-tag', mostrarSelector: false, montoAportado: 500, montoPagadoBancario: 500 });

        expect(component.abonoMismatch('CXC-1')).toBeFalse();
      });
    });

    describe('confirmErp() — el payload del PUT manda aporteFuente/abonosSeleccionadosKore/saldoErpAportado correctos', () => {
      it('sugerencia confiable SIN editar: aporteFuente kore-tag, saldoPagadoTotal/saldoErpAportado = sugerencia, abonosSeleccionadosKore = esPropio', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable(1234.5, 1200)));
        bankServiceSpy.setErpIds.and.returnValue(of({
          erpIds: ['CXC-1'], erpLinks: [], historialVinculacion: [],
          saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
        } as any));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();

        component.confirmErp();

        const link = (bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[])[0] as any;
        expect(link.aporteFuente).toBe('kore-tag');
        expect(link.saldoErpAportado).toBe(1234.5);
        expect(link.saldoPagadoTotal).toBe(1234.5);
        expect(link.saldoPagado).toBe(1200);
        expect(link.abonosSeleccionadosKore).toEqual(['kore-1']);
      });

      it('selección manual (sin match confiable): aporteFuente seleccion-manual, montos = suma de lo marcado', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'sin_coincidencia', sugerencia: null,
          movimientos: [movimientoKore('kore-1', -500, false), movimientoKore('kore-2', -300, false, 'EFECTIVO')],
          abonosSeleccionadosKore: [],
        }));
        bankServiceSpy.setErpIds.and.returnValue(of({
          erpIds: ['CXC-1'], erpLinks: [], historialVinculacion: [],
          saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
        } as any));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();
        component.toggleAbonoMovimiento('CXC-1', 'kore-1');
        component.toggleAbonoMovimiento('CXC-1', 'kore-2');

        component.confirmErp();

        const link = (bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[])[0] as any;
        expect(link.aporteFuente).toBe('seleccion-manual');
        expect(link.saldoErpAportado).toBe(800);
        expect(link.saldoPagadoTotal).toBe(800);
        expect(link.saldoPagado).toBe(500); // solo la línea TRANSFERENCIA es bancaria
        expect(link.abonosSeleccionadosKore).toEqual(jasmine.arrayContaining(['kore-1', 'kore-2']));
        // Gap cerrado 2026-12-01: antes la selección manual nunca armaba desglosePorFormaPago.
        expect(link.desglosePorFormaPago).toEqual([
          { formaPagoId: 'fp-1', formaPagoDescripcion: 'TRANSFERENCIA', monto: 500, fecha: '2026-11-01T00:00:00Z' },
          { formaPagoId: 'fp-1', formaPagoDescripcion: 'EFECTIVO', monto: 300, fecha: '2026-11-01T00:00:00Z' },
        ]);
      });

      it('un cobro real aplicado (cobroSaldos) sigue mandando sus propios montos — el preview NO los pisa', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of(previewConfiable(1234.5, 1200)));
        bankServiceSpy.setErpIds.and.returnValue(of({
          erpIds: ['CXC-1'], erpLinks: [], historialVinculacion: [],
          saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
        } as any));
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [erpLinkVinculada()] });
        component.initModal();
        component.setCobroSaldosErp({
          saldosActual: { 'CXC-1': 0 },
          saldosPagado: { 'CXC-1': 9999 },
          saldosPagadoTotal: { 'CXC-1': 9999 },
          desglosePorFormaPago: { 'CXC-1': [] },
        });

        component.confirmErp();

        const link = (bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[])[0] as any;
        expect(link.saldoPagado).toBe(9999);
        expect(link.saldoPagadoTotal).toBe(9999);
      });

      it('preview sin monto utilizable (estado sin sugerencia, nada seleccionado): no pisa saldoPagado/saldoPagadoTotal previos', () => {
        bankServiceSpy.previewCxcAbonos.and.returnValue(of({
          estado: 'kore_no_disponible', sugerencia: null, movimientos: [], abonosSeleccionadosKore: [],
        }));
        bankServiceSpy.setErpIds.and.returnValue(of({
          erpIds: ['CXC-1'], erpLinks: [], historialVinculacion: [],
          saldoErp: 0, uuidXML: null, status: 'identificado', identificadoPor: [],
        } as any));
        const linkPrevio = { ...erpLinkVinculada(), saldoPagado: 777, saldoPagadoTotal: 777 } as ErpLink;
        component.movement = buildMovement({ erpIds: ['CXC-1'], erpLinks: [linkPrevio] });
        component.initModal();

        component.confirmErp();

        const link = (bankServiceSpy.setErpIds.calls.mostRecent().args[1] as ErpLink[])[0] as any;
        expect(link.saldoPagado).toBe(777);
        expect(link.saldoPagadoTotal).toBe(777);
        expect(link.saldoErpAportado).toBeNull();
        expect(link.aporteFuente).toBe('seleccion-manual');
      });
    });
  });
});

// arquitectura-erp-modal-fichas-efectivo (2026-12-17): suite propia, instanciación directa
// igual que el describe de arriba (el componente no tiene efectos secundarios en el
// constructor) — cubre búsqueda/vincular/desvincular de Fichas de efectivo y que el flujo
// normal de CxC no se rompa cuando no hay ninguna ficha de efectivo pendiente.
describe('ErpModalComponent — Fichas de efectivo (arquitectura-erp-modal-fichas-efectivo)', () => {
  let component: ErpModalComponent;
  let bankServiceSpy: jasmine.SpyObj<BankService>;
  let authServiceSpy: jasmine.SpyObj<AuthService>;
  let sanitizerSpy: jasmine.SpyObj<DomSanitizer>;
  let entidadActivaSpy: EntidadActivaService;

  function buildMovement(overrides: Partial<BankMovement> = {}): BankMovement {
    return {
      _id: 'mov-1',
      banco: 'BBVA',
      fecha: '2026-09-01T00:00:00Z',
      concepto: 'Depósito en efectivo',
      deposito: 1000,
      retiro: null,
      saldo: null,
      saldoCalculado: null,
      numeroAutorizacion: null,
      referenciaNumerica: null,
      status: 'no_identificado',
      categoria: null,
      folio: null,
      uuidXML: null,
      erpIds: [],
      erpLinks: [],
      fichaEfectivoIds: [],
      fichaEfectivoLinks: [],
      saldoErp: null,
      identificadoPor: [],
      ficha: null,
      fichaBy: null,
      fichaNombre: null,
      fichaAt: null,
      fichaDriveFileId: null,
      fichaDriveWebViewLink: null,
      fichaDriveMimeType: null,
      createdAt: '2026-09-01T00:00:00Z',
      ...overrides,
    } as BankMovement;
  }

  function buildCandidata(overrides: Partial<FichaEfectivoCandidata> = {}): FichaEfectivoCandidata {
    return {
      id: 'ficha-1', folio: 42, anio: 2026, sucursal: 'Sucursal Centro', centroCostoId: 1,
      importe: 500, fechaInicio: '2026-12-01T00:00:00Z', fechaFin: '2026-12-01T23:59:00Z',
      createdAt: '2026-12-01T00:00:00Z',
      ...overrides,
    };
  }

  beforeEach(() => {
    bankServiceSpy = jasmine.createSpyObj<BankService>('BankService', [
      'listErpCuentas', 'setErpIds', 'setFicha', 'deleteFicha',
      'adjuntarImagenFicha', 'quitarImagenFicha', 'getFichaImagenBlob', 'buscarCfdis',
      'obtenerNetpayReportePorMovimiento', 'previewCxcAbonos',
      'buscarFichasEfectivoCandidatas', 'setFichaEfectivoIds', 'removeFichaEfectivoId',
    ]);
    authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['hasPermission', 'hasRole']);
    authServiceSpy.hasPermission.and.returnValue(true);
    authServiceSpy.hasRole.and.returnValue(false);
    sanitizerSpy = jasmine.createSpyObj<DomSanitizer>('DomSanitizer', ['bypassSecurityTrustResourceUrl']);
    entidadActivaSpy = { snapshot: { rfc: 'TEST-RFC000000', nombre: 'Entidad de prueba' } } as EntidadActivaService;
    bankServiceSpy.listErpCuentas.and.returnValue(of({ data: [], pagination: { page: 1, totalPaginas: 1, total: 0 } }));
    bankServiceSpy.previewCxcAbonos.and.returnValue(of({
      estado: 'sin_coincidencia', sugerencia: null, movimientos: [], abonosSeleccionadosKore: [],
    }));
    // Default neutro (igual criterio que listErpCuentas arriba): initModal() ahora dispara
    // buscarFichasEfectivo() sola (simplificación del usuario, 2026-12-17: sin filtros, la
    // lista de vigentes se carga al abrir el modal) — sin este default, cualquier test de
    // este describe que llame initModal() rompería al suscribirse a `undefined`.
    bankServiceSpy.buscarFichasEfectivoCandidatas.and.returnValue(of([]));

    component = new ErpModalComponent(bankServiceSpy, authServiceSpy, sanitizerSpy, entidadActivaSpy);
  });

  describe('buscarFichasEfectivo() — auto-fetch sin filtros desde initModal()', () => {
    it('initModal() la dispara sola: usa el rfc de EntidadActivaService y vuelca el resultado', () => {
      const candidata = buildCandidata();
      bankServiceSpy.buscarFichasEfectivoCandidatas.and.returnValue(of([candidata]));
      component.movement = buildMovement();

      component.initModal();

      expect(bankServiceSpy.buscarFichasEfectivoCandidatas).toHaveBeenCalledWith(
        jasmine.objectContaining({ rfc: 'TEST-RFC000000' }),
      );
      expect(component.fichaEfectivoCandidatas).toEqual([candidata]);
      expect(component.fichaEfectivoHasSearched).toBeTrue();
      expect(component.fichaEfectivoLoading).toBeFalse();
    });

    it('sin empresa activa, no llama al backend y setea un error', () => {
      entidadActivaSpy = { snapshot: null } as EntidadActivaService;
      component = new ErpModalComponent(bankServiceSpy, authServiceSpy, sanitizerSpy, entidadActivaSpy);
      component.movement = buildMovement();

      component.initModal();

      expect(bankServiceSpy.buscarFichasEfectivoCandidatas).not.toHaveBeenCalled();
      expect(component.fichaEfectivoError).toContain('empresa');
    });

    it('error del backend se refleja en fichaEfectivoError', () => {
      bankServiceSpy.buscarFichasEfectivoCandidatas.and.returnValue(
        throwError(() => ({ error: { error: 'Ficha de efectivo no encontrada' } })),
      );
      component.movement = buildMovement();

      component.initModal();

      expect(component.fichaEfectivoError).toBe('Ficha de efectivo no encontrada');
      expect(component.fichaEfectivoLoading).toBeFalse();
    });

    it('botón "Actualizar" (buscarFichasEfectivo público) refresca la misma lista sin filtros', () => {
      component.movement = buildMovement();
      component.initModal();
      const candidataNueva = buildCandidata({ id: 'ficha-2', folio: 99 });
      bankServiceSpy.buscarFichasEfectivoCandidatas.and.returnValue(of([candidataNueva]));

      component.buscarFichasEfectivo();

      expect(bankServiceSpy.buscarFichasEfectivoCandidatas).toHaveBeenCalledWith({ rfc: 'TEST-RFC000000' });
      expect(component.fichaEfectivoCandidatas).toEqual([candidataNueva]);
    });
  });

  describe('toggleFichaEfectivo() / unlinkFichaEfectivo() — edición en memoria, sin persistir', () => {
    it('vincula una candidata: la agrega a fichaEfectivoIds y queda disponible para el chip', () => {
      const candidata = buildCandidata();
      component.movement = buildMovement();
      component.initModal();

      component.toggleFichaEfectivo(candidata);

      expect(component.movement!.fichaEfectivoIds).toEqual(['ficha-1']);
      expect(component.isFichaEfectivoLinked('ficha-1')).toBeTrue();
      expect(component.fichaEfectivoLinkLabel('ficha-1')).toContain('42/2026');
      expect(component.fichaEfectivoLinkImporte('ficha-1')).toBe(500);
      expect(component.hasUnsavedFichaEfectivo).toBeTrue();
      expect(bankServiceSpy.setFichaEfectivoIds).not.toHaveBeenCalled();
    });

    it('toggle de una ya vinculada la desvincula (toggle simétrico)', () => {
      const candidata = buildCandidata();
      component.movement = buildMovement();
      component.initModal();
      component.toggleFichaEfectivo(candidata);

      component.toggleFichaEfectivo(candidata);

      expect(component.movement!.fichaEfectivoIds).toEqual([]);
      expect(component.hasUnsavedFichaEfectivo).toBeFalse();
    });

    it('unlinkFichaEfectivo() quita una ficha ya persistida de una sesión anterior', () => {
      component.movement = buildMovement({
        fichaEfectivoIds: ['ficha-1'],
        fichaEfectivoLinks: [{ fichaEfectivoId: 'ficha-1', folio: 42, anio: 2026, sucursal: 'Centro', centroCostoId: 1, importe: 500 }],
      });
      component.initModal();

      component.unlinkFichaEfectivo('ficha-1', new MouseEvent('click'));

      expect(component.movement!.fichaEfectivoIds).toEqual([]);
      expect(component.hasUnsavedFichaEfectivo).toBeTrue();
    });

    it('hasUnsavedFichaEfectivo es false al abrir el modal con fichas ya vinculadas sin tocar nada', () => {
      component.movement = buildMovement({ fichaEfectivoIds: ['ficha-1'] });
      component.initModal();

      expect(component.hasUnsavedFichaEfectivo).toBeFalse();
    });
  });

  describe('confirmErp() — integración con fichas de efectivo', () => {
    it('sin cambios de ficha pendientes, NO llama a setFichaEfectivoIds (comportamiento idéntico al de siempre)', () => {
      bankServiceSpy.setErpIds.and.returnValue(of({
        _id: 'mov-1', erpIds: [], erpLinks: [], historialVinculacion: [], saldoErp: null,
        uuidXML: null, status: 'no_identificado', identificadoPor: [],
      }));
      component.movement = buildMovement();
      component.initModal();

      component.confirmErp();

      expect(bankServiceSpy.setErpIds).toHaveBeenCalled();
      expect(bankServiceSpy.setFichaEfectivoIds).not.toHaveBeenCalled();
    });

    it('con una ficha recién vinculada, guarda CxC primero y encadena el PUT de fichas de efectivo', () => {
      bankServiceSpy.setErpIds.and.returnValue(of({
        _id: 'mov-1', erpIds: [], erpLinks: [], historialVinculacion: [], saldoErp: null,
        uuidXML: null, status: 'no_identificado', identificadoPor: [],
      }));
      bankServiceSpy.setFichaEfectivoIds.and.returnValue(of({
        _id: 'mov-1', fichaEfectivoIds: ['ficha-1'],
        fichaEfectivoLinks: [{ fichaEfectivoId: 'ficha-1', folio: 42, anio: 2026, sucursal: 'Centro', centroCostoId: 1, importe: 500 }],
        historialVinculacion: [], saldoErp: 500, uuidXML: null, status: 'identificado', identificadoPor: [],
        fichaEfectivoEstado: { estado: 'vinculado', vinculadoEn: '2026-12-17T00:00:00Z' },
      }));
      component.movement = buildMovement();
      component.initModal();
      component.toggleFichaEfectivo(buildCandidata());

      component.confirmErp();

      expect(bankServiceSpy.setFichaEfectivoIds).toHaveBeenCalledWith('mov-1', ['ficha-1']);
      expect(component.movement!.saldoErp).toBe(500);
      expect(component.movement!.status).toBe('identificado');
      expect(component.hasUnsavedFichaEfectivo).toBeFalse();
    });

    it('si el PUT de fichas de efectivo falla, muestra error y no revienta', () => {
      bankServiceSpy.setErpIds.and.returnValue(of({
        _id: 'mov-1', erpIds: [], erpLinks: [], historialVinculacion: [], saldoErp: null,
        uuidXML: null, status: 'no_identificado', identificadoPor: [],
      }));
      bankServiceSpy.setFichaEfectivoIds.and.returnValue(
        throwError(() => ({ error: { error: 'Ficha de efectivo no encontrada o no vigente' } })),
      );
      component.movement = buildMovement();
      component.initModal();
      component.toggleFichaEfectivo(buildCandidata());

      component.confirmErp();

      expect(component.confirmErpError).toBe('Ficha de efectivo no encontrada o no vigente');
      expect(component.erpSaving).toBeFalse();
    });
  });
});
