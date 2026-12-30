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

  it('se desglosa por tipo y el desglose suma lo separado', () => {
    const r = [{ clave: 'efectivoFacturado', etiqueta: 'Efectivo facturado' }, { clave: 'consignacionFacturada', etiqueta: 'Consignación facturada' },
      { clave: 'cobranzaEfectivo', etiqueta: 'Cobranza facturado' }, { clave: 'cobroOtraSucursal', etiqueta: 'Cobros de otras sucursales' }, { clave: 'devoluciones', etiqueta: 'Menos', resta: true }];
    const x: any = Object.create(FichasEfectivoComponent.prototype);
    x.renglonesDe = () => r;
    const f = { totales, detalle: [d('efectivoFacturado', 9016.09, '2026-12-24'), d('efectivoFacturado', 1973.68), d('consignacionFacturada', 60046.15, '2026-12-24'), d('cobroOtraSucursal', 1908.71, '2026-12-24'), d('cobranzaEfectivo', 27373.63)] };
    const partes = x.separadoPorConcepto(f);
    expect(partes.map((p: any) => [p.etiqueta, p.importe])).toEqual([['Efectivo facturado', 9016.09], ['Consignación facturada', 60046.15], ['Cobros de otras sucursales', 1908.71]]);
    expect(partes.reduce((s: number, p: any) => s + p.importe, 0)).toBeCloseTo(70970.95, 2);
    expect(x.separado(f)).toBe(70970.95);
  });

  it('lo cobrado 1 o 2 días antes se queda en su renglón; desde 3 días se separa', () => {
    const f = { totales: { ...totales, consignacionFacturada: 111 }, detalle: [d('consignacionFacturada', 1), d('consignacionFacturada', 10, '2026-12-27'), d('consignacionFacturada', 100, '2026-12-26')] };
    expect(c.diasSeparados(f)).toBeNull();
    expect(c.importeRenglon(f, 'consignacionFacturada')).toBe(111);
    f.detalle.push(d('consignacionFacturada', 1000, '2026-12-25'));
    f.totales.consignacionFacturada = 1111;
    expect(c.separado(f)).toBe(1000);
    expect(c.importeRenglon(f, 'consignacionFacturada')).toBe(111);
    const sinAnexo = { totales: f.totales, diasAnteriores: f.detalle.filter(x => x.cobradoEl) };
    expect(c.separado(sinAnexo)).toBe(1000);
  });
});
