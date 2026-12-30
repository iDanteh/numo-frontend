import { FichasEfectivoComponent } from './fichas-efectivo.component';

/** Lo cobrado en días anteriores va en su propio renglón y el total no cambia (2026-12-30, ficha 12022). */
describe('FichasEfectivoComponent: cobrado en días anteriores, separado', () => {
  const c: any = Object.create(FichasEfectivoComponent.prototype);
  const d = (concepto: string, importe: number, cobradoEl?: string, extra = {}) => ({ serie: 'A0', dia: '2026-12-28', concepto, importe, cobradoEl, ...extra });
  const totales = { efectivoFacturado: 0.1, consignacionFacturada: 208751.71, cobranzaEfectivo: 32978.29, cobroOtraSucursal: 640.87, ventaAgregada: 50, totalEntregar: 242420.97 };
  const detalle = [d('efectivoFacturado', 0.1), d('consignacionFacturada', 158246.24), d('consignacionFacturada', 7331.13, '2026-06-29'),
    d('consignacionFacturada', 43174.34, '2026-07-04'), d('cobranzaEfectivo', 32978.29), d('cobroOtraSucursal', 640.87), d('ventaAgregada', 50, '2026-12-20')];
  const claves = ['efectivoFacturado', 'consignacionFacturada', 'cobranzaEfectivo', 'cobroOtraSucursal', 'ventaAgregada'];
  const suma = (f: any) => claves.reduce((s, k) => s + c.importeRenglon(f, k), c.separado(f));

  it('se saca de Consignación y los renglones suman el mismo total', () => {
    const f = { totales, detalle };
    expect(c.importeRenglon(f, 'consignacionFacturada')).toBe(158246.24);
    expect(c.separado(f)).toBe(50505.47);
    expect(c.diasSeparados(f)).toEqual({ desde: '2026-06-29', hasta: '2026-07-04' });
    expect(suma(f)).toBeCloseTo(totales.totalEntregar, 2);
  });

  it('sin permiso del anexo sale igual, con lo que manda el servidor', () => {
    const f = { totales, diasAnteriores: detalle.filter(x => x.cobradoEl && x.concepto !== 'ventaAgregada') };
    expect(c.importeRenglon(f, 'consignacionFacturada')).toBe(158246.24);
    expect(suma(f)).toBeCloseTo(totales.totalEntregar, 2);
  });

  it('sin cobros de días anteriores no hay renglón y nada cambia', () => {
    const f = { totales: { ...totales, consignacionFacturada: 158246.24 }, detalle: detalle.filter(x => !x.cobradoEl) };
    expect(c.diasSeparados(f)).toBeNull();
    expect(c.importeRenglon(f, 'consignacionFacturada')).toBe(158246.24);
  });
});
