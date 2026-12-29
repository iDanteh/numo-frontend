import { LineaConCruce, MovimientoConCxcs, CxcConPolizas, CxcPoliza } from '../../../../core/models/conciliacion-manual.model';
import { FASE_A_GRUPO, calcularFaseB, formatearSerieFolio, clasificarPorUmbral, UMBRAL_LOS_DEMAS } from './conciliacion-manual-ui.util';
import { DiferenciaUmbral } from '../../../../core/services/diferencia-umbral.service';

const POLIZA: CxcPoliza = { polizaId: 1, polizaNumero: 100, folioContpaq: null };

function linea(overrides: Partial<LineaConCruce> = {}): LineaConCruce {
  return {
    idx: 0, resultado: 'registrado', fecha: '2026-10-01', concepto: 'X',
    deposito: 100, retiro: null, diferencia: null, movimientos: [],
    ...overrides,
  };
}

function movimiento(overrides: Partial<MovimientoConCxcs> = {}): MovimientoConCxcs {
  return {
    movementId: 'mov-1', folioNumo: 'NM-1', ficha: null, fichaEfectivoLinks: [], saldoErp: null,
    justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null,
    identificadoPorFuenteEspecial: false, status: null, cxcs: [],
    ...overrides,
  };
}

function cxc(overrides: Partial<CxcConPolizas> = {}): CxcConPolizas {
  return { erpId: null, serie: 'E0', folioExterno: '1', folioFiscal: null, polizas: [], ...overrides };
}

describe('conciliacion-manual-ui.util', () => {
  describe('calcularFaseB', () => {
    it('(a) resultado === "diferencia" manda sobre todo, sin importar movimientos/cxcs', () => {
      const l = linea({
        resultado: 'diferencia',
        movimientos: [movimiento({ cxcs: [cxc({ polizas: [POLIZA] })] })],
      });
      expect(calcularFaseB(l)).toEqual({ estado: 'diferencia', poliza: null, totalPolizas: 0 });
    });

    it('(b) movimientos vacío -> no_aplica', () => {
      const l = linea({ resultado: 'falta', movimientos: [] });
      expect(calcularFaseB(l)).toEqual({ estado: 'no_aplica', poliza: null, totalPolizas: 0 });
    });

    it('(c) movimientos con ficha pero sin cxcs -> no_aplica', () => {
      const l = linea({ movimientos: [movimiento({ ficha: 'F-001', cxcs: [] })] });
      expect(calcularFaseB(l)).toEqual({ estado: 'no_aplica', poliza: null, totalPolizas: 0 });
    });

    it('(d) sin ficha y sin cxcs -> en_espera', () => {
      const l = linea({ movimientos: [movimiento({ ficha: null, cxcs: [] })] });
      expect(calcularFaseB(l)).toEqual({ estado: 'en_espera', poliza: null, totalPolizas: 0 });
    });

    it('(e) todas las CxC con al menos una póliza -> contabilizada', () => {
      const l = linea({
        movimientos: [movimiento({ cxcs: [cxc({ polizas: [POLIZA] }), cxc({ polizas: [POLIZA] })] })],
      });
      const resultado = calcularFaseB(l);
      expect(resultado.estado).toBe('contabilizada');
      expect(resultado.poliza).toEqual(POLIZA);
      expect(resultado.totalPolizas).toBe(2);
    });

    it('(f) ninguna CxC con póliza -> sin_poliza', () => {
      const l = linea({
        movimientos: [movimiento({ cxcs: [cxc({ polizas: [] }), cxc({ polizas: [] })] })],
      });
      expect(calcularFaseB(l)).toEqual({ estado: 'sin_poliza', poliza: null, totalPolizas: 0 });
    });

    it('(g) mezcla (algunas CxC con póliza, otras sin) -> en_espera', () => {
      const l = linea({
        movimientos: [movimiento({ cxcs: [cxc({ polizas: [POLIZA] }), cxc({ polizas: [] })] })],
      });
      const resultado = calcularFaseB(l);
      expect(resultado.estado).toBe('en_espera');
      expect(resultado.poliza).toEqual(POLIZA);
      expect(resultado.totalPolizas).toBe(1);
    });

    // Casos especiales (traspaso-interno / compensacion-interes-bancario / Netpay):
    // NUNCA tienen una CxC real que facturar -- "sin CxC"/"CxC sin póliza" es el
    // estado FINAL, no "en espera" (bug real, mismo síntoma que el backend).
    it('(h) identificadoPorFuenteEspecial con cero cxcs (traspaso-interno/compensación) -> no_aplica, no en_espera', () => {
      const l = linea({
        movimientos: [movimiento({ identificadoPorFuenteEspecial: true, ficha: null, cxcs: [] })],
      });
      expect(calcularFaseB(l)).toEqual({ estado: 'no_aplica', poliza: null, totalPolizas: 0 });
    });

    it('(i) identificadoPorFuenteEspecial con CxC sintética sin póliza (Netpay) -> no_aplica, no sin_poliza', () => {
      const l = linea({
        movimientos: [movimiento({ identificadoPorFuenteEspecial: true, cxcs: [cxc({ polizas: [] })] })],
      });
      expect(calcularFaseB(l)).toEqual({ estado: 'no_aplica', poliza: null, totalPolizas: 0 });
    });

    it('(j) identificadoPorFuenteEspecial manda sobre "diferencia"=false pero NO sobre resultado==="diferencia" (caso (a) sigue intacto)', () => {
      const l = linea({
        movimientos: [movimiento({ identificadoPorFuenteEspecial: false, cxcs: [] })],
      });
      expect(calcularFaseB(l)).toEqual({ estado: 'en_espera', poliza: null, totalPolizas: 0 });
    });
  });

  describe('FASE_A_GRUPO', () => {
    it('agrupa las 6 categorías de resultado en los 3 baldes de Fase A', () => {
      expect(FASE_A_GRUPO.conciliado).toBe('conciliado');
      expect(FASE_A_GRUPO.registrado).toBe('pendiente');
      expect(FASE_A_GRUPO.diferencia).toBe('pendiente');
      expect(FASE_A_GRUPO.ambiguo).toBe('pendiente');
      expect(FASE_A_GRUPO.falta).toBe('sin_conciliar');
      expect(FASE_A_GRUPO.fuera_mes).toBe('sin_conciliar');
    });
  });

  describe('formatearSerieFolio', () => {
    it('arma serie-folio a partir de serie/folioExterno', () => {
      expect(formatearSerieFolio('E0', '260700017')).toBe('E0-260700017');
    });

    it('serie null: no deja un guión huérfano, usa solo el folio', () => {
      expect(formatearSerieFolio(null, '123')).toBe('123');
    });

    it('folioExterno null: no deja un guión huérfano, usa solo la serie', () => {
      expect(formatearSerieFolio('E0', null)).toBe('E0');
    });

    it('ambos null -> "Sin Serie-Folio", no un guión pelado', () => {
      expect(formatearSerieFolio(null, null)).toBe('Sin Serie-Folio');
    });
  });

  describe('clasificarPorUmbral', () => {
    function umbral(nombre: string, limiteSuperior: number): DiferenciaUmbral {
      return { _id: nombre, nombre, limiteSuperior, creadoPor: { userId: null, nombre: null } };
    }

    it('1 umbral: diferencia dentro del límite cae en ese umbral', () => {
      expect(clasificarPorUmbral(0.5, [umbral('Centavos', 1)])).toBe('Centavos');
    });

    it('1 umbral: diferencia igual o mayor al límite -> "Los demás" (límite EXCLUSIVO)', () => {
      expect(clasificarPorUmbral(1, [umbral('Centavos', 1)])).toBe(UMBRAL_LOS_DEMAS);
    });

    it('2+ umbrales desordenados: cae en el primero (de menor a mayor) que aplica', () => {
      const umbrales = [umbral('Menores', 50), umbral('Centavos', 1)]; // a propósito desordenados
      expect(clasificarPorUmbral(0.5, umbrales)).toBe('Centavos');
      expect(clasificarPorUmbral(25, umbrales)).toBe('Menores');
    });

    it('diferencia 0: cae en el umbral más bajo', () => {
      expect(clasificarPorUmbral(0, [umbral('Centavos', 1)])).toBe('Centavos');
    });

    it('diferencia negativa: usa el valor absoluto', () => {
      expect(clasificarPorUmbral(-0.5, [umbral('Centavos', 1)])).toBe('Centavos');
    });

    it('lista vacía -> siempre "Los demás"', () => {
      expect(clasificarPorUmbral(0.01, [])).toBe(UMBRAL_LOS_DEMAS);
    });

    it('ningún umbral alcanza -> "Los demás"', () => {
      expect(clasificarPorUmbral(1000, [umbral('Centavos', 1), umbral('Menores', 50)])).toBe(UMBRAL_LOS_DEMAS);
    });
  });
});
