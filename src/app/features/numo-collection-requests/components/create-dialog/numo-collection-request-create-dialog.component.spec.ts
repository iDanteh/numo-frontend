import { of, throwError } from 'rxjs';

import { NumoCollectionRequestCreateDialogComponent } from './numo-collection-request-create-dialog.component';
import { BankService } from '../../../../core/services/bank.service';
import { NumoCollectionRequestService } from '../../../../core/services/numo-collection-request.service';
import { ErpCxC } from '../../../../core/models/bank.model';

// numo-collection-request-create-dialog.component.spec.ts — solicitud-cobro-numo-shopify
// (PR3, Phase 8.2). Mismo criterio de instanciación directa (sin TestBed) que
// collection-request.component.spec.ts — este diálogo no tiene hijos propios, así que ni
// siquiera hace falta el smoke test de renderizado de ese archivo.

function fakeCxc(overrides: Partial<ErpCxC> = {}): ErpCxC {
  return {
    id: 'erp-1', serie: 'M0', folio: '123', serieExterna: 'M0', folioExterno: '123',
    tipoPago: null, subtotal: 862, impuesto: 138, total: 1000, saldoActual: 1000,
    fechaVencimiento: null, folioFiscal: null, nombrePersona: 'Cliente Uno',
    nombreTipoMovimiento: null, personaId: null, esAnticipo: false, origen: 'kore',
    ...overrides,
  };
}

describe('NumoCollectionRequestCreateDialogComponent', () => {
  let bankService: jasmine.SpyObj<BankService>;
  let svc: jasmine.SpyObj<NumoCollectionRequestService>;
  let comp: NumoCollectionRequestCreateDialogComponent;

  beforeEach(() => {
    bankService = jasmine.createSpyObj<BankService>('BankService', ['resolverCuentaPorSerieFolio']);
    svc = jasmine.createSpyObj<NumoCollectionRequestService>('NumoCollectionRequestService', ['create']);
    comp = new NumoCollectionRequestCreateDialogComponent(bankService, svc);
  });

  describe('buscarCxc() — buscador Serie-Folio (un solo input, una sola llamada)', () => {
    it('sin guion en el input: muestra error de formato y NO llama al backend', () => {
      comp.cxcSearchInput = '123456';

      comp.buscarCxc();

      expect(comp.searchError).toContain('SERIE-FOLIO');
      expect(bankService.resolverCuentaPorSerieFolio).not.toHaveBeenCalled();
    });

    it('con "SERIE-FOLIO": llama resolverCuentaPorSerieFolio(serie, folio) — nunca buscarCfdis', () => {
      bankService.resolverCuentaPorSerieFolio.and.returnValue(of(fakeCxc()));

      comp.cxcSearchInput = 'M0-123';
      comp.buscarCxc();

      expect(bankService.resolverCuentaPorSerieFolio).toHaveBeenCalledWith('M0', '123');
      expect(comp.cxcs.length).toBe(1);
      expect(comp.cxcs[0].erpId).toBe('erp-1');
      expect(comp.cxcs[0].montoVenta).toBe(1000); // default = saldoActual
      expect(comp.cxcSearchInput).toBe(''); // se limpia tras agregar
    });

    it('CxC ya agregada: rechaza el duplicado sin agregarla de nuevo', () => {
      bankService.resolverCuentaPorSerieFolio.and.returnValue(of(fakeCxc()));
      comp.cxcSearchInput = 'M0-123';
      comp.buscarCxc();

      comp.cxcSearchInput = 'M0-123';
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

  describe('submit() — validación', () => {
    it('sin ninguna CxC agregada: bloquea el submit', () => {
      comp.comprobante = new File(['x'], 'foto.png', { type: 'image/png' });

      comp.submit();

      expect(comp.createError).toContain('CxC');
      expect(svc.create).not.toHaveBeenCalled();
    });

    it('sin foto (comprobante): bloquea el submit aunque haya CxC agregadas', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null }];
      comp.comprobante = null;

      comp.submit();

      expect(comp.createError).toContain('comprobante');
      expect(svc.create).not.toHaveBeenCalled();
    });

    it('con CxC + foto: NO llama al servicio todavía — abre el resumen de confirmación', () => {
      const foto = new File(['x'], 'foto.png', { type: 'image/png' });
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'tarjeta_nacional', feeManualPctUi: null }];
      comp.comprobante = foto;
      comp.fechaVenta = '2026-12-01';

      comp.submit();

      expect(svc.create).not.toHaveBeenCalled();
      expect(comp.showConfirmCrear).toBe(true);
    });

    it('confirmarCrear(): llama al servicio con el payload correcto (sin la _key local, formaPago default)', () => {
      const foto = new File(['x'], 'foto.png', { type: 'image/png' });
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'tarjeta_nacional', feeManualPctUi: null }];
      comp.comprobante = foto;
      comp.fechaVenta = '2026-12-01';
      svc.create.and.returnValue(of({} as any));

      comp.submit();
      comp.confirmarCrear();

      expect(svc.create).toHaveBeenCalledWith(
        [{ erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'tarjeta_nacional', feeManualPct: null }],
        '2026-12-01',
        foto,
      );
      expect(comp.showConfirmCrear).toBe(false);
    });

    it('cancelarConfirmarCrear(): cierra el resumen sin llamar al servicio', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null }];
      comp.comprobante = new File(['x'], 'foto.png', { type: 'image/png' });
      comp.submit();

      comp.cancelarConfirmarCrear();

      expect(comp.showConfirmCrear).toBe(false);
      expect(svc.create).not.toHaveBeenCalled();
    });

    it('con éxito: emite created y apaga creating', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null }];
      comp.comprobante = new File(['x'], 'foto.png', { type: 'image/png' });
      const creado = { _id: 'req-1' } as any;
      svc.create.and.returnValue(of(creado));
      const emitSpy = spyOn(comp.created, 'emit');

      comp.submit();
      comp.confirmarCrear();

      expect(emitSpy).toHaveBeenCalledWith(creado);
      expect(comp.creating).toBe(false);
    });

    // Caso explícito del tasks.md "error de CxC duplicada en solicitud abierta se muestra" —
    // mismo mensaje EXACTO que _rechazarCxcsDuplicadas() en el service del backend.
    it('error de CxC duplicada en solicitud abierta: se muestra el mensaje del backend', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null }];
      comp.comprobante = new File(['x'], 'foto.png', { type: 'image/png' });
      svc.create.and.returnValue(throwError(() => ({
        error: { error: 'La(s) CxC erp-1 ya pertenece(n) a otra solicitud abierta o conciliada.' },
      })));

      comp.submit();
      comp.confirmarCrear();

      expect(comp.createError).toBe('La(s) CxC erp-1 ya pertenece(n) a otra solicitud abierta o conciliada.');
      expect(comp.creating).toBe(false);
    });

    it('confirmarCrear(): no permite 2 llamadas en simultáneo', () => {
      comp.creating = true;
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null }];
      comp.comprobante = new File(['x'], 'foto.png', { type: 'image/png' });

      comp.confirmarCrear();

      expect(svc.create).not.toHaveBeenCalled();
    });
  });

  describe('totalMontoVenta (resumen de showConfirmCrear)', () => {
    it('suma montoVenta de todas las CxC agregadas', () => {
      comp.cxcs = [
        { _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 650.5, pedidoShopify: null },
        { _key: 'erp-2', erpId: 'erp-2', serie: 'M0', folioExterno: '124', cliente: 'Cliente', total: 400, saldo: 400, montoVenta: 349.5, pedidoShopify: null },
      ];

      expect(comp.totalMontoVenta).toBe(1000);
    });

    it('sin CxC agregadas: devuelve 0', () => {
      expect(comp.totalMontoVenta).toBe(0);
    });
  });

  describe('removeCxc() / cerrar()', () => {
    it('removeCxc(): quita la CxC por erpId', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null }];
      comp.removeCxc('erp-1');
      expect(comp.cxcs.length).toBe(0);
    });

    it('cerrar(): sin CxC ni comprobante, emite closed directo (nada que perder)', () => {
      const spy = spyOn(comp.closed, 'emit');
      comp.cerrar();
      expect(spy).toHaveBeenCalled();
    });

    it('cerrar(): no emite mientras creating=true (evita cerrar a media subida)', () => {
      comp.creating = true;
      const spy = spyOn(comp.closed, 'emit');
      comp.cerrar();
      expect(spy).not.toHaveBeenCalled();
    });

    it('cerrar(): con CxC agregadas, NO emite closed todavía — abre confirmación de descarte', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null }];
      const spy = spyOn(comp.closed, 'emit');

      comp.cerrar();

      expect(spy).not.toHaveBeenCalled();
      expect(comp.showConfirmDescartar).toBe(true);
    });

    it('cerrar(): con solo el comprobante seleccionado (sin CxC), también confirma antes de cerrar', () => {
      comp.comprobante = new File(['x'], 'foto.png', { type: 'image/png' });
      const spy = spyOn(comp.closed, 'emit');

      comp.cerrar();

      expect(spy).not.toHaveBeenCalled();
      expect(comp.showConfirmDescartar).toBe(true);
    });

    it('cancelarDescartar(): cierra la confirmación y sigue editando (no emite closed)', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null }];
      comp.cerrar();
      const spy = spyOn(comp.closed, 'emit');

      comp.cancelarDescartar();

      expect(comp.showConfirmDescartar).toBe(false);
      expect(spy).not.toHaveBeenCalled();
    });

    it('confirmarDescartar(): emite closed y cierra la confirmación', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null }];
      comp.cerrar();
      const spy = spyOn(comp.closed, 'emit');

      comp.confirmarDescartar();

      expect(spy).toHaveBeenCalled();
      expect(comp.showConfirmDescartar).toBe(false);
    });
  });

  // R3-003: new Date().toISOString().slice(0, 10) da la fecha de calendario en UTC, no la
  // local — en CDMX (UTC-6) después de las 18:00 hora local eso adelanta el default al día
  // siguiente. hoyLocalYyyyMmDd() debe usar los getters LOCALES de Date (getFullYear/
  // getMonth/getDate), no toISOString(). Se stubean los getters en vez de depender de la
  // zona horaria real de la máquina que corre Karma — así el test es determinístico en
  // cualquier CI, sin importar su TZ.
  describe('fechaVenta — default de fecha LOCAL, no UTC (R3-003)', () => {
    it('hoyLocalYyyyMmDd(): usa los getters locales, no toISOString() (que ya cruzó al día siguiente en UTC)', () => {
      // 19:00 hora CDMX (UTC-6) del 15-dic-2026 = 01:00 UTC del 16-dic-2026.
      const fechaFake = new Date('2026-12-16T01:00:00.000Z');
      spyOn(fechaFake, 'getFullYear').and.returnValue(2026);
      spyOn(fechaFake, 'getMonth').and.returnValue(11); // diciembre, 0-based
      spyOn(fechaFake, 'getDate').and.returnValue(15);

      const resultado = NumoCollectionRequestCreateDialogComponent.hoyLocalYyyyMmDd(fechaFake);

      expect(resultado).toBe('2026-12-15');
      // prueba negativa: el enfoque viejo (toISOString) daba el día SIGUIENTE en UTC.
      expect(fechaFake.toISOString().slice(0, 10)).toBe('2026-12-16');
    });

    it('fechaVenta por default usa hoyLocalYyyyMmDd(), no toISOString() directo', () => {
      expect(comp.fechaVenta).toBe(NumoCollectionRequestCreateDialogComponent.hoyLocalYyyyMmDd());
    });
  });

  // Forma de pago / % de comisión msi — contrato del backend (ver
  // numo-collection-request.service.js:46-116): formaPago default 'tarjeta_nacional',
  // feeManualPct solo relevante/obligatoria para 'msi' y SIEMPRE como fracción (0-1),
  // nunca como el % que captura el usuario (0-100).
  describe('formaPago / feeManualPct (msi)', () => {
    it('una fila nueva agregada por buscarCxc() queda en tarjeta_nacional por default', () => {
      bankService.resolverCuentaPorSerieFolio.and.returnValue(of(fakeCxc()));

      comp.cxcSearchInput = 'M0-123';
      comp.buscarCxc();

      expect(comp.cxcs[0].formaPago).toBe('tarjeta_nacional');
      expect(comp.cxcs[0].feeManualPctUi).toBeNull();
    });

    it('submit(): bloquea si una fila está en msi y falta el % de comisión', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'msi', feeManualPctUi: null }];
      comp.comprobante = new File(['x'], 'foto.png', { type: 'image/png' });

      comp.submit();

      expect(comp.createError).toContain('% de comisión');
      expect(svc.create).not.toHaveBeenCalled();
    });

    it('submit(): bloquea si el % de comisión msi está fuera del rango real de la tarifa (5%-12.5%)', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'msi', feeManualPctUi: 100 }];
      comp.comprobante = new File(['x'], 'foto.png', { type: 'image/png' });

      comp.submit();

      expect(comp.createError).toContain('% de comisión');
      expect(svc.create).not.toHaveBeenCalled();
    });

    it('submit(): bloquea un % por debajo del mínimo real (3%, < 5%)', () => {
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'msi', feeManualPctUi: 3 }];
      comp.comprobante = new File(['x'], 'foto.png', { type: 'image/png' });

      comp.submit();

      expect(comp.createError).toContain('% de comisión');
      expect(svc.create).not.toHaveBeenCalled();
    });

    it('submit()+confirmarCrear(): acepta los extremos del rango real (5% y 12.5%)', () => {
      const foto = new File(['x'], 'foto.png', { type: 'image/png' });
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'msi', feeManualPctUi: 5 }];
      comp.comprobante = foto;
      comp.fechaVenta = '2026-12-01';
      svc.create.and.returnValue(of({} as any));

      comp.submit();
      comp.confirmarCrear();

      expect(svc.create).toHaveBeenCalled();
    });

    it('confirmarCrear(): fila msi con % válido convierte porcentaje->fracción en el payload (8.5 -> 0.085)', () => {
      const foto = new File(['x'], 'foto.png', { type: 'image/png' });
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'msi', feeManualPctUi: 8.5 }];
      comp.comprobante = foto;
      comp.fechaVenta = '2026-12-01';
      svc.create.and.returnValue(of({} as any));

      comp.submit();
      comp.confirmarCrear();

      expect(svc.create).toHaveBeenCalledWith(
        [{ erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'msi', feeManualPct: 0.085 }],
        '2026-12-01',
        foto,
      );
    });

    it('confirmarCrear(): filas que NO son msi nunca mandan feeManualPct distinto de null', () => {
      const foto = new File(['x'], 'foto.png', { type: 'image/png' });
      comp.cxcs = [{ _key: 'erp-1', erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'oxxo', feeManualPctUi: 50 }];
      comp.comprobante = foto;
      comp.fechaVenta = '2026-12-01';
      svc.create.and.returnValue(of({} as any));

      comp.submit();
      comp.confirmarCrear();

      expect(svc.create).toHaveBeenCalledWith(
        [{ erpId: 'erp-1', serie: 'M0', folioExterno: '123', cliente: 'Cliente', total: 1000, saldo: 1000, montoVenta: 1000, pedidoShopify: null, formaPago: 'oxxo', feeManualPct: null }],
        '2026-12-01',
        foto,
      );
    });
  });
});
