import { NumoCollectionRequestListComponent } from './numo-collection-request-list.component';
import { NumoCollectionRequest } from '../../../../core/services/numo-collection-request.service';

// numo-collection-request-list.component.spec.ts — solicitud-cobro-numo-shopify.
// No existía spec propio para este presentacional antes de "Agregar CxC" — se crea acá,
// cubriendo primero puedeAgregarCxc()/onAgregarCxc() (lo que motivó este archivo) y de paso
// un smoke test mínimo del resto, instanciando directo (sin TestBed), igual que el resto
// de specs de este módulo.

function buildSolicitud(overrides: Partial<NumoCollectionRequest> = {}): NumoCollectionRequest {
  return {
    _id: 'req-1',
    cxcs: [],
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

describe('NumoCollectionRequestListComponent', () => {
  let comp: NumoCollectionRequestListComponent;

  beforeEach(() => {
    comp = new NumoCollectionRequestListComponent();
    comp.currentUserId = 'u-1';
  });

  describe('puedeAgregarCxc() — visibilidad por status + ownership/permiso', () => {
    it('status "conciliada": nunca permite, ni con collections:shopify:confirm', () => {
      comp.canConfirm = true;
      const s = buildSolicitud({ status: 'conciliada' });
      expect(comp.puedeAgregarCxc(s)).toBe(false);
    });

    it('status "cancelada": nunca permite', () => {
      comp.canConfirm = true;
      const s = buildSolicitud({ status: 'cancelada' });
      expect(comp.puedeAgregarCxc(s)).toBe(false);
    });

    it('status "confirmando": nunca permite (a diferencia de puedeCancelar())', () => {
      comp.canConfirm = true;
      const s = buildSolicitud({ status: 'confirmando' });
      expect(comp.puedeAgregarCxc(s)).toBe(false);
    });

    it('status "buscando" + collections:shopify:confirm: permite aunque no sea propia', () => {
      comp.canConfirm = true;
      comp.canWrite = false;
      const s = buildSolicitud({ status: 'buscando', solicitante: { userId: 'otro', nombre: 'Otro' } });
      expect(comp.puedeAgregarCxc(s)).toBe(true);
    });

    it('status "candidatos" + dueño con collections:shopify:write: permite', () => {
      comp.canConfirm = false;
      comp.canWrite = true;
      const s = buildSolicitud({ status: 'candidatos', solicitante: { userId: 'u-1', nombre: 'Yo' } });
      expect(comp.puedeAgregarCxc(s)).toBe(true);
    });

    it('status "buscando" + NO dueño + sin collections:shopify:confirm: no permite', () => {
      comp.canConfirm = false;
      comp.canWrite = true;
      const s = buildSolicitud({ status: 'buscando', solicitante: { userId: 'otro', nombre: 'Otro' } });
      expect(comp.puedeAgregarCxc(s)).toBe(false);
    });

    it('sin ningún permiso (ni canConfirm ni canWrite): no permite aunque sea propia', () => {
      comp.canConfirm = false;
      comp.canWrite = false;
      const s = buildSolicitud({ status: 'buscando', solicitante: { userId: 'u-1', nombre: 'Yo' } });
      expect(comp.puedeAgregarCxc(s)).toBe(false);
    });
  });

  describe('onAgregarCxc()', () => {
    it('emite la solicitud completa cuando puedeAgregarCxc() y no está busy', () => {
      comp.canConfirm = true;
      const s = buildSolicitud({ status: 'buscando' });
      const spy = spyOn(comp.agregarCxc, 'emit');

      comp.onAgregarCxc(s);

      expect(spy).toHaveBeenCalledWith(s);
    });

    it('no emite si la fila está busy', () => {
      comp.canConfirm = true;
      const s = buildSolicitud({ status: 'buscando' });
      comp.busyIds = new Set([s._id]);
      const spy = spyOn(comp.agregarCxc, 'emit');

      comp.onAgregarCxc(s);

      expect(spy).not.toHaveBeenCalled();
    });

    it('no emite si no cumple puedeAgregarCxc()', () => {
      comp.canConfirm = false;
      comp.canWrite = false;
      const s = buildSolicitud({ status: 'buscando' });
      const spy = spyOn(comp.agregarCxc, 'emit');

      comp.onAgregarCxc(s);

      expect(spy).not.toHaveBeenCalled();
    });
  });
});
