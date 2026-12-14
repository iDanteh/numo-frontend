import { of, throwError } from 'rxjs';

import { NumoCollectionRequestAddCxcDialogComponent } from './numo-collection-request-add-cxc-dialog.component';
import { BankService } from '../../../../core/services/bank.service';
import { NumoCollectionRequest } from '../../../../core/services/numo-collection-request.service';
import { ErpCxC } from '../../../../core/models/bank.model';

// numo-collection-request-add-cxc-dialog.component.spec.ts — solicitud-cobro-numo-shopify.
// Mismo criterio de instanciación directa (sin TestBed) que
// numo-collection-request-create-dialog.component.spec.ts.

function fakeCxc(overrides: Partial<ErpCxC> = {}): ErpCxC {
  return {
    id: 'erp-2', serie: 'M0', folio: '456', serieExterna: 'M0', folioExterno: '456',
    tipoPago: null, subtotal: 400, impuesto: 100, total: 500, saldoActual: 500,
    fechaVencimiento: null, folioFiscal: null, nombrePersona: 'Cliente Dos',
    nombreTipoMovimiento: null, personaId: null, esAnticipo: false, origen: 'kore',
    ...overrides,
  };
}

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
    comprobantes: [],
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

describe('NumoCollectionRequestAddCxcDialogComponent', () => {
  let bankService: jasmine.SpyObj<BankService>;
  let comp: NumoCollectionRequestAddCxcDialogComponent;

  beforeEach(() => {
    bankService = jasmine.createSpyObj<BankService>('BankService', ['resolverCuentaPorSerieFolio']);
    comp = new NumoCollectionRequestAddCxcDialogComponent(bankService);
    comp.solicitud = buildSolicitud();
  });

  describe('buscarCxc()', () => {
    it('sin guion en el input: muestra error de formato y NO llama al backend', () => {
      comp.cxcSearchInput = '123456';

      comp.buscarCxc();

      expect(comp.searchError).toContain('SERIE-FOLIO');
      expect(bankService.resolverCuentaPorSerieFolio).not.toHaveBeenCalled();
    });

    it('con "SERIE-FOLIO": llama resolverCuentaPorSerieFolio(serie, folio) y agrega la fila', () => {
      bankService.resolverCuentaPorSerieFolio.and.returnValue(of(fakeCxc()));

      comp.cxcSearchInput = 'M0-456';
      comp.buscarCxc();

      expect(bankService.resolverCuentaPorSerieFolio).toHaveBeenCalledWith('M0', '456');
      expect(comp.cxcs.length).toBe(1);
      expect(comp.cxcs[0].erpId).toBe('erp-2');
      expect(comp.cxcs[0].montoVenta).toBe(500); // default = saldoActual
      expect(comp.cxcs[0].formaPago).toBe('tarjeta_nacional'); // default
      expect(comp.cxcs[0].feeManualPctUi).toBeNull();
      expect(comp.cxcSearchInput).toBe('');
    });

    // Duplicado ya presente en la solicitud EXISTENTE (no en la sesión del diálogo) —
    // rechazo client-side antes de llegar al 409 del backend.
    it('CxC que ya pertenece a la solicitud existente: rechaza el duplicado sin agregarla', () => {
      bankService.resolverCuentaPorSerieFolio.and.returnValue(of(fakeCxc({ id: 'erp-1' })));

      comp.cxcSearchInput = 'M0-123';
      comp.buscarCxc();

      expect(comp.cxcs.length).toBe(0);
      expect(comp.searchError).toContain('ya pertenece');
    });

    // Duplicado agregado en la MISMA sesión del diálogo (segunda búsqueda de la misma CxC).
    it('CxC ya agregada en esta sesión del diálogo: rechaza el duplicado sin agregarla de nuevo', () => {
      bankService.resolverCuentaPorSerieFolio.and.returnValue(of(fakeCxc()));
      comp.cxcSearchInput = 'M0-456';
      comp.buscarCxc();

      comp.cxcSearchInput = 'M0-456';
      comp.buscarCxc();

      expect(comp.cxcs.length).toBe(1);
      expect(comp.searchError).toContain('ya fue agregada');
    });

    it('error de backend: muestra el mensaje del error', () => {
      bankService.resolverCuentaPorSerieFolio.and.returnValue(
        throwError(() => ({ error: { error: 'No se pudo determinar el rango de fecha para este folio.' } })),
      );

      comp.cxcSearchInput = 'M0-999';
      comp.buscarCxc();

      expect(comp.searchError).toBe('No se pudo determinar el rango de fecha para este folio.');
      expect(comp.cxcs.length).toBe(0);
    });
  });

  describe('removeCxc()', () => {
    it('quita la CxC por erpId', () => {
      comp.cxcs = [{ _key: 'erp-2', erpId: 'erp-2', serie: 'M0', folioExterno: '456', cliente: 'Cliente', total: 500, saldo: 500, montoVenta: 500, pedidoShopify: null }];
      comp.removeCxc('erp-2');
      expect(comp.cxcs.length).toBe(0);
    });
  });

  describe('confirmar()', () => {
    it('sin ninguna CxC agregada: no emite nada', () => {
      const spy = spyOn(comp.agregadas, 'emit');
      comp.confirmar();
      expect(spy).not.toHaveBeenCalled();
    });

    it('con CxC agregadas: emite el payload sin _key (formaPago default, feeManualPct null)', () => {
      comp.cxcs = [{ _key: 'erp-2', erpId: 'erp-2', serie: 'M0', folioExterno: '456', cliente: 'Cliente Dos', total: 500, saldo: 500, montoVenta: 500, pedidoShopify: null, formaPago: 'tarjeta_nacional', feeManualPctUi: null }];
      const spy = spyOn(comp.agregadas, 'emit');

      comp.confirmar();

      expect(spy).toHaveBeenCalledWith([
        { erpId: 'erp-2', serie: 'M0', folioExterno: '456', cliente: 'Cliente Dos', total: 500, saldo: 500, montoVenta: 500, pedidoShopify: null, formaPago: 'tarjeta_nacional', feeManualPct: null },
      ]);
    });

    // Este diálogo NUNCA llama al servicio directo — el container es quien hace el PATCH
    // real (ver numo-collection-request.component.ts#onCxcsAgregadas).
    it('nunca invoca ningún método del servicio de solicitudes', () => {
      comp.cxcs = [{ _key: 'erp-2', erpId: 'erp-2', serie: 'M0', folioExterno: '456', cliente: 'Cliente Dos', total: 500, saldo: 500, montoVenta: 500, pedidoShopify: null, formaPago: 'tarjeta_nacional', feeManualPctUi: null }];
      expect(() => comp.confirmar()).not.toThrow();
    });

    // Forma de pago / % de comisión msi — mismo contrato que create-dialog.
    it('bloquea con confirmarError si una fila está en msi y falta el % de comisión', () => {
      comp.cxcs = [{ _key: 'erp-2', erpId: 'erp-2', serie: 'M0', folioExterno: '456', cliente: 'Cliente Dos', total: 500, saldo: 500, montoVenta: 500, pedidoShopify: null, formaPago: 'msi', feeManualPctUi: null }];
      const spy = spyOn(comp.agregadas, 'emit');

      comp.confirmar();

      expect(comp.confirmarError).toContain('% de comisión');
      expect(spy).not.toHaveBeenCalled();
    });

    it('fila msi con % válido convierte porcentaje->fracción en el payload emitido (8.5 -> 0.085)', () => {
      comp.cxcs = [{ _key: 'erp-2', erpId: 'erp-2', serie: 'M0', folioExterno: '456', cliente: 'Cliente Dos', total: 500, saldo: 500, montoVenta: 500, pedidoShopify: null, formaPago: 'msi', feeManualPctUi: 8.5 }];
      const spy = spyOn(comp.agregadas, 'emit');

      comp.confirmar();

      expect(spy).toHaveBeenCalledWith([
        { erpId: 'erp-2', serie: 'M0', folioExterno: '456', cliente: 'Cliente Dos', total: 500, saldo: 500, montoVenta: 500, pedidoShopify: null, formaPago: 'msi', feeManualPct: 0.085 },
      ]);
    });
  });

  describe('cerrar()', () => {
    it('emite closed', () => {
      const spy = spyOn(comp.closed, 'emit');
      comp.cerrar();
      expect(spy).toHaveBeenCalled();
    });
  });
});
