import { of, throwError } from 'rxjs';
import { PagoComisionesModalComponent } from './pago-comisiones-modal.component';
import { LoyaltyService } from '../../../core/services/loyalty.service';
import { LoyaltyCard, LoyaltyComisionesPreview } from '../../../core/models/loyalty.model';

// 2026-12-24 — revisión review-reliability (BLOCKER): este componente no tenía NINGÚN test pese a
// mover dinero real (efectivo entregado al cliente) y puntos de lealtad. Instanciación directa
// (sin TestBed), mismo criterio que tarjetas-list.component.spec.ts#"lógica directa": la lógica
// bajo prueba no depende del template, y evita tener que declarar <app-modal> acá.
describe('PagoComisionesModalComponent (lógica directa)', () => {
  let loyalty: jasmine.SpyObj<LoyaltyService>;
  let comp: PagoComisionesModalComponent;

  const CARD: LoyaltyCard = {
    id: '1', telefono: '5512345678', nombre: 'Juan Pérez', nivel: 'Bronce', saldoPuntos: 100, activa: true,
  };

  const CARD_CON_VENDEDOR: LoyaltyCard = {
    ...CARD, id: '2', vendedorId: 'V-9', vendedorNombre: 'Ana Vendedora',
  };

  const PREVIEW: LoyaltyComisionesPreview = {
    serieFolio: 'A0-260605320', subtotal: 1000, total: 1160,
    bonificacionPuntos: 20, efectivo: 80, centroCostoNombre: 'TYC HIDALGO',
  } as LoyaltyComisionesPreview;

  beforeEach(() => {
    loyalty = jasmine.createSpyObj<LoyaltyService>('LoyaltyService', [
      'listar', 'obtenerComisionBonificacionConfig', 'previewComisiones',
      'registrarPagoComisiones', 'previewComprobantePago',
    ]);
    loyalty.obtenerComisionBonificacionConfig.and.returnValue(of({
      opcionAEfectivo: 8, opcionAPuntos: 2, opcionBEfectivo: 4, opcionBPuntos: 1,
    }));
    comp = new PagoComisionesModalComponent(loyalty);
    comp.selectedCard = CARD;
  });

  describe('consultar() — validación de SERIE_FOLIO_RE', () => {
    it('formato inválido: no consulta a Kore, expone un error claro', () => {
      comp.serieFolio = 'esto-no-es-un-folio';
      comp.consultar();

      expect(loyalty.previewComisiones).not.toHaveBeenCalled();
      expect(comp.error).toContain('SERIE-FOLIO');
      expect(comp.preview).toBeNull();
    });

    it('formato válido: consulta con la tarjeta y la opción de bonificación elegidas', () => {
      loyalty.previewComisiones.and.returnValue(of(PREVIEW));
      comp.serieFolio = 'A0-260605320';
      comp.opcionBonificacion = 'B';

      comp.consultar();

      expect(loyalty.previewComisiones).toHaveBeenCalledWith('1', 'A0-260605320', 'B');
      expect(comp.preview).toEqual(PREVIEW);
      expect(comp.previewing).toBe(false);
      expect(comp.error).toBe('');
    });

    it('sin tarjeta elegida: no hace nada (el botón está deshabilitado en el template, pero se blinda igual)', () => {
      comp.selectedCard = null;
      comp.serieFolio = 'A0-260605320';
      comp.consultar();
      expect(loyalty.previewComisiones).not.toHaveBeenCalled();
    });

    it('ya hay una consulta en curso: una segunda llamada no dispara otra petición', () => {
      comp.previewing = true;
      comp.serieFolio = 'A0-260605320';
      comp.consultar();
      expect(loyalty.previewComisiones).not.toHaveBeenCalled();
    });

    it('Kore rechaza la consulta: expone el mensaje del backend', () => {
      loyalty.previewComisiones.and.returnValue(throwError(() => ({ error: { error: 'CxC con saldo pendiente' } })));
      comp.serieFolio = 'A0-260605320';

      comp.consultar();

      expect(comp.error).toBe('CxC con saldo pendiente');
      expect(comp.previewing).toBe(false);
    });
  });

  // 2026-12-24, pedido explícito del usuario: cambiar de opción invalida cualquier preview ya
  // calculado -- los montos (puntos/efectivo) dependen del % elegido, nunca se confirma con el
  // preview de la opción vieja.
  // 2026-12-28, pedido explícito del usuario: precargar "Agente" con el vendedor ya asignado al
  // cliente (LoyaltyCard.vendedorNombre) — ese campo ya resuelve a nivel de modelo la prioridad
  // Kore-webhook-gana-sobre-import, acá solo se lee. Sigue editable, el cajero puede corregirlo.
  describe('elegirCard() / cambiarCard() — precarga de "Agente"', () => {
    it('cliente con vendedor asignado: precarga el campo agente con vendedorNombre', () => {
      comp.elegirCard(CARD_CON_VENDEDOR);
      expect(comp.agente).toBe('Ana Vendedora');
    });

    it('cliente sin vendedor asignado: deja el campo agente vacío para captura manual', () => {
      comp.elegirCard(CARD);
      expect(comp.agente).toBe('');
    });

    it('cambiar de tarjeta limpia el agente precargado de la tarjeta anterior', () => {
      comp.elegirCard(CARD_CON_VENDEDOR);
      expect(comp.agente).toBe('Ana Vendedora');

      comp.cambiarCard();

      expect(comp.agente).toBe('');
    });
  });

  describe('onOpcionBonificacionChange()', () => {
    it('invalida un preview ya consultado, obligando a volver a consultar', () => {
      comp.preview = PREVIEW;
      comp.onOpcionBonificacionChange();
      expect(comp.preview).toBeNull();
    });
  });

  describe('confirmar() — validaciones y doble-submit', () => {
    beforeEach(() => {
      comp.preview = PREVIEW;
      comp.agente = 'Juan Vendedor';
      comp.justificacionEfectivo = 'Pago autorizado por gerencia';
    });

    it('justificación < 5 caracteres: no registra nada, expone el error', () => {
      comp.justificacionEfectivo = 'no';
      comp.confirmar();

      expect(loyalty.registrarPagoComisiones).not.toHaveBeenCalled();
      expect(comp.error).toContain('justificación');
    });

    it('agente vacío: no registra nada, expone el error', () => {
      comp.agente = '   ';
      comp.confirmar();

      expect(loyalty.registrarPagoComisiones).not.toHaveBeenCalled();
      expect(comp.error).toContain('agente');
    });

    it('sin preview todavía: no hace nada', () => {
      comp.preview = null;
      comp.confirmar();
      expect(loyalty.registrarPagoComisiones).not.toHaveBeenCalled();
    });

    it('ya hay un guardado en curso: una segunda llamada no dispara otra petición', () => {
      comp.saving = true;
      comp.confirmar();
      expect(loyalty.registrarPagoComisiones).not.toHaveBeenCalled();
    });

    it('payload válido: registra el pago con los datos capturados y emite registered', () => {
      const result: any = { movimientoEfectivo: { id: 42, cardId: '1' }, remanentePuntosNoRecuperado: 0 };
      loyalty.registrarPagoComisiones.and.returnValue(of(result));
      const emitted: any[] = [];
      comp.registered.subscribe((r) => emitted.push(r));

      comp.confirmar();

      expect(loyalty.registrarPagoComisiones).toHaveBeenCalledWith('1', {
        serieFolio: 'A0-260605320',
        opcionBonificacion: 'A',
        justificacionEfectivo: 'Pago autorizado por gerencia',
        agente: 'Juan Vendedor',
        // "recibe" nunca se setea en este test (lo asigna elegirCard(), no confirmar()) -- un
        // string vacío se normaliza a null, mismo criterio que agente/justificacion en el servicio.
        recibe: null,
      } as any);
      expect(emitted).toEqual([result]);
      expect(comp.saving).toBe(false);
    });

    it('el backend rechaza el registro: expone el mensaje y no emite registered', () => {
      loyalty.registrarPagoComisiones.and.returnValue(throwError(() => ({ error: { error: 'Ya se pagó una comisión sobre esta venta' } })));
      let emitted = false;
      comp.registered.subscribe(() => { emitted = true; });

      comp.confirmar();

      expect(comp.error).toBe('Ya se pagó una comisión sobre esta venta');
      expect(comp.saving).toBe(false);
      expect(emitted).toBe(false);
    });
  });
});
