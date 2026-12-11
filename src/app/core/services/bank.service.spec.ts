import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { HttpClient } from '@angular/common/http';

import { BankService } from './bank.service';
import { ApiService } from './api.service';
import { environment } from '../../../environments/environment';
import { ShopifyReporte, ShopifyReporteUploadResultado } from '../models/shopify-reporte.model';

// PR3 (shopify-conciliacion-payouts): cubre SOLO los 9 métodos nuevos agregados a
// BankService para /shopify/reporte/* — el resto de BankService (netpay, cxc, etc.) no
// tiene spec propio todavía, fuera de alcance de esta batch (ver tasks.md Fase 3, "bank.service.spec.ts
// — 8/9 new Shopify methods (URL/payload)"). Mismo patrón TestBed+HttpTestingController que
// bank-conciliacion-real.service.spec.ts.
const FAKE_REPORTE: ShopifyReporte = {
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
};

describe('BankService — Shopify (PR3, TestBed, Chrome real vía Karma)', () => {
  let service: BankService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [BankService, ApiService, HttpClient],
    });
    service = TestBed.inject(BankService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('uploadShopifyReporte(): hace POST multipart a /shopify/reporte/upload con el CSV en el campo csvFile', () => {
    const csv = new File(['Payout ID,Amount'], 'export.csv', { type: 'text/csv' });
    const resultado: ShopifyReporteUploadResultado = {
      payouts: [], pendientes: { filas: [], total: 0, montoNeto: 0 },
      resumen: { total: 0, creados: 0, yaCargados: 0, conflictos: 0, errores: 0 },
    };
    let recibido: ShopifyReporteUploadResultado | undefined;

    service.uploadShopifyReporte(csv).subscribe(r => { recibido = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/erp/shopify/reporte/upload`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body instanceof FormData).toBe(true);
    expect((req.request.body as FormData).get('csvFile')).toBe(csv);
    req.flush(resultado);

    expect(recibido).toEqual(resultado);
  });

  it('listarShopifyReportes(): hace GET a /shopify/reporte con estatus/incluirEliminados/dateFrom/dateTo/search como query params', () => {
    service.listarShopifyReportes('discrepancia', true, '2026-11-01', '2026-11-30', '1474').subscribe();

    const req = httpMock.expectOne(
      r => r.url === `${environment.apiUrl}/erp/shopify/reporte`
        && r.params.get('estatus') === 'discrepancia'
        && r.params.get('incluirEliminados') === 'true'
        && r.params.get('dateFrom') === '2026-11-01'
        && r.params.get('dateTo') === '2026-11-30'
        && r.params.get('search') === '1474',
    );
    expect(req.request.method).toBe('GET');
    req.flush({ reportes: [FAKE_REPORTE] });
  });

  it('listarShopifyReportes(): sin argumentos no manda ningún query param', () => {
    service.listarShopifyReportes().subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/erp/shopify/reporte`);
    expect(req.request.params.keys().length).toBe(0);
    req.flush({ reportes: [] });
  });

  it('obtenerShopifyReporteDetalle(): hace GET a /shopify/reporte/:id', () => {
    let recibido: { reporte: ShopifyReporte } | undefined;
    service.obtenerShopifyReporteDetalle('rep-1').subscribe(r => { recibido = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/erp/shopify/reporte/rep-1`);
    expect(req.request.method).toBe('GET');
    req.flush({ reporte: FAKE_REPORTE });

    expect(recibido).toEqual({ reporte: FAKE_REPORTE });
  });

  it('buscarCandidatosShopifyReporte(): hace GET a /shopify/reporte/:id/candidatos sin modo por default', () => {
    service.buscarCandidatosShopifyReporte('rep-1').subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/erp/shopify/reporte/rep-1/candidatos`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.has('modo')).toBe(false);
    req.flush({ candidatos: [] });
  });

  it('buscarCandidatosShopifyReporte(): modo=ventana viaja como query param', () => {
    service.buscarCandidatosShopifyReporte('rep-1', 'ventana').subscribe();

    const req = httpMock.expectOne(
      r => r.url === `${environment.apiUrl}/erp/shopify/reporte/rep-1/candidatos` && r.params.get('modo') === 'ventana',
    );
    expect(req.request.method).toBe('GET');
    req.flush({ candidatos: [] });
  });

  it('reevaluarShopifyReporte(): hace POST a /shopify/reporte/:id/reevaluar sin body', () => {
    service.reevaluarShopifyReporte('rep-1').subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/erp/shopify/reporte/rep-1/reevaluar`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    req.flush({ reporte: FAKE_REPORTE, candidatos: [] });
  });

  it('resolverShopifyReporte(): hace POST a /shopify/reporte/:id/resolver con justificacion+movementIds', () => {
    service.resolverShopifyReporte('rep-1', { justificacion: 'ok', movementIds: ['mov-1'] }).subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/erp/shopify/reporte/rep-1/resolver`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ justificacion: 'ok', movementIds: ['mov-1'] });
    req.flush({ reporte: FAKE_REPORTE, movimientos: [] });
  });

  it('rechazarShopifyReporte(): hace POST a /shopify/reporte/:id/descartar con motivo', () => {
    service.rechazarShopifyReporte('rep-1', 'duplicado').subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/erp/shopify/reporte/rep-1/descartar`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ motivo: 'duplicado' });
    req.flush({ reporte: FAKE_REPORTE });
  });

  it('eliminarShopifyReporte(): hace POST a /shopify/reporte/:id/eliminar con motivo opcional', () => {
    service.eliminarShopifyReporte('rep-1').subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/erp/shopify/reporte/rep-1/eliminar`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ motivo: undefined });
    req.flush({ reporte: FAKE_REPORTE });
  });

  it('restaurarShopifyReporte(): hace POST a /shopify/reporte/:id/restaurar sin body', () => {
    service.restaurarShopifyReporte('rep-1').subscribe();

    const req = httpMock.expectOne(`${environment.apiUrl}/erp/shopify/reporte/rep-1/restaurar`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    req.flush({ reporte: FAKE_REPORTE });
  });
});
