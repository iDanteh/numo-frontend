import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';

import { BankConciliacionRealService } from './bank-conciliacion-real.service';
import { ApiService } from './api.service';
import { environment } from '../../../environments/environment';
import { ConciliacionRealRun, ConciliacionRealRunListItem } from '../models/conciliacion-real.model';
import {
  CruceConPolizasResponse, ConciliacionBorradorSnapshot, PolizaConMovimientosDetalle,
} from '../models/conciliacion-manual.model';

const FAKE_RUN: ConciliacionRealRun = {
  runId: 'run-1', banco: 'BBVA', year: 2026, month: 11,
  archivo: { nombre: 'estado.pdf', sha256: 'abc123' },
  usuario: { userId: 'u-1', nombre: 'Ana' },
  estado: 'aplicada',
  error: null,
  recuperacionCarreraCron: null,
  resumen: { conciliado: 3, registrado: 0, diferencia: 1, ambiguo: 0, falta: 2, sobra: 1, fueraDeMes: 0 },
  lineas: [],
  sobraIds: ['mov-1'],
  revertidaPor: null,
  revertidaEn: null,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

describe('BankConciliacionRealService (Fase 6, TestBed, Chrome real vía Karma)', () => {
  let service: BankConciliacionRealService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [BankConciliacionRealService, ApiService],
    });
    service = TestBed.inject(BankConciliacionRealService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('correr(): hace POST multipart a /banks/conciliacion-real/correr con el pdf + banco/year/month', () => {
    const pdf = new File(['%PDF-1.4'], 'estado.pdf', { type: 'application/pdf' });
    let resultado: ConciliacionRealRun | undefined;

    service.correr(pdf, 'BBVA', 2026, 11).subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/banks/conciliacion-real/correr`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body instanceof FormData).toBe(true);
    const body = req.request.body as FormData;
    expect(body.get('pdf')).toBe(pdf);
    expect(body.get('banco')).toBe('BBVA');
    expect(body.get('year')).toBe('2026');
    expect(body.get('month')).toBe('11');
    req.flush(FAKE_RUN);

    expect(resultado).toEqual(FAKE_RUN);
  });

  it('listarCorridas(): hace GET a /banks/conciliacion-real/corridas con banco/year/month como query params', () => {
    const lista: ConciliacionRealRunListItem[] = [
      { ...FAKE_RUN } as ConciliacionRealRunListItem,
    ];
    let resultado: ConciliacionRealRunListItem[] | undefined;

    service.listarCorridas('BBVA', 2026, 11).subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(
      r => r.url === `${environment.apiUrl}/banks/conciliacion-real/corridas`
        && r.params.get('banco') === 'BBVA'
        && r.params.get('year') === '2026'
        && r.params.get('month') === '11',
    );
    expect(req.request.method).toBe('GET');
    req.flush(lista);

    expect(resultado).toEqual(lista);
  });

  it('obtenerCorrida(): hace GET a /banks/conciliacion-real/corridas/:runId', () => {
    let resultado: ConciliacionRealRun | undefined;

    service.obtenerCorrida('run-1').subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/banks/conciliacion-real/corridas/run-1`);
    expect(req.request.method).toBe('GET');
    req.flush(FAKE_RUN);

    expect(resultado).toEqual(FAKE_RUN);
  });

  it('obtenerCorrida(): escapa el runId en la URL', () => {
    let resultado: ConciliacionRealRun | undefined;
    service.obtenerCorrida('run/raro con espacio').subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(
      `${environment.apiUrl}/banks/conciliacion-real/corridas/${encodeURIComponent('run/raro con espacio')}`,
    );
    req.flush(FAKE_RUN);

    expect(resultado).toEqual(FAKE_RUN);
  });

  it('revertirCorrida(): hace POST a /banks/conciliacion-real/corridas/:runId/revertir', () => {
    const revertida: ConciliacionRealRun = { ...FAKE_RUN, estado: 'revertida' };
    let resultado: ConciliacionRealRun | undefined;

    service.revertirCorrida('run-1').subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/banks/conciliacion-real/corridas/run-1/revertir`);
    expect(req.request.method).toBe('POST');
    req.flush(revertida);

    expect(resultado).toEqual(revertida);
  });

  // change conciliacion-manual-fase-c (2026-12-16)
  it('obtenerCrucePolizas(): hace GET a /banks/conciliacion-real/corridas/:runId/cruce-polizas', () => {
    const cruce: CruceConPolizasResponse = {
      runId: 'run-1', banco: 'BBVA', year: 2026, month: 10,
      lineas: [
        {
          idx: 0, resultado: 'registrado', fecha: '2026-10-02', concepto: 'PAGO E0', deposito: 1234.56, retiro: null, diferencia: null,
          movimientos: [{
            movementId: 'mov-1',
            folioNumo: 'NM-000123',
            ficha: null,
            fichaEfectivoLinks: [],
            saldoErp: null,
            justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null,
            identificadoPorFuenteEspecial: false, status: null,
            cxcs: [{
              erpId: 'CXC-1', serie: 'E0', folioExterno: '260700017', folioFiscal: '19D73BD8-...',
              polizas: [{ polizaId: 348, polizaNumero: 802, folioContpaq: { folio: 802, tipo: 'contado' } }],
            }],
          }],
        },
      ],
    };
    let resultado: CruceConPolizasResponse | undefined;

    service.obtenerCrucePolizas('run-1').subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/banks/conciliacion-real/corridas/run-1/cruce-polizas`);
    expect(req.request.method).toBe('GET');
    req.flush(cruce);

    expect(resultado).toEqual(cruce);
  });

  it('obtenerCrucePolizas(): escapa el runId en la URL', () => {
    let resultado: CruceConPolizasResponse | undefined;
    service.obtenerCrucePolizas('run/raro con espacio').subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(
      `${environment.apiUrl}/banks/conciliacion-real/corridas/${encodeURIComponent('run/raro con espacio')}/cruce-polizas`,
    );
    const fake: CruceConPolizasResponse = { runId: 'x', banco: 'BBVA', year: 2026, month: 10, lineas: [] };
    req.flush(fake);

    expect(resultado).toEqual(fake);
  });

  // Conciliación Manual sin estado de cuenta (decisión de sesión 2026-12-24, "Opción B")
  it('obtenerCruceSinEstadoCuenta(): hace GET a /banks/conciliacion-real/cruce-sin-estado-cuenta con banco/year/month como query params', () => {
    const cruce: CruceConPolizasResponse = { runId: null, banco: 'BBVA', year: 2026, month: 10, lineas: [] };
    let resultado: CruceConPolizasResponse | undefined;

    service.obtenerCruceSinEstadoCuenta('BBVA', 2026, 10).subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(
      r => r.url === `${environment.apiUrl}/banks/conciliacion-real/cruce-sin-estado-cuenta`
        && r.params.get('banco') === 'BBVA'
        && r.params.get('year') === '2026'
        && r.params.get('month') === '10',
    );
    expect(req.request.method).toBe('GET');
    req.flush(cruce);

    expect(resultado).toEqual(cruce);
  });

  // Conciliación Bancaria: persistencia sin estado de cuenta (decisión de sesión 2026-12-29)
  it('listarSnapshotsBorrador(): hace GET a /banks/conciliacion-real/snapshot-borrador con banco/year/month como query params', () => {
    const snapshots: ConciliacionBorradorSnapshot[] = [
      { dia: '2026-12-29T12:00:00.000Z', origen: 'manual', usuario: { userId: 'u-1', nombre: 'Ana' }, resumen: { registrado: 3, diferencia: 1, total: 4 } },
    ];
    let resultado: ConciliacionBorradorSnapshot[] | undefined;

    service.listarSnapshotsBorrador('BBVA', 2026, 12).subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(
      r => r.url === `${environment.apiUrl}/banks/conciliacion-real/snapshot-borrador`
        && r.params.get('banco') === 'BBVA'
        && r.params.get('year') === '2026'
        && r.params.get('month') === '12',
    );
    expect(req.request.method).toBe('GET');
    req.flush(snapshots);

    expect(resultado).toEqual(snapshots);
  });

  it('guardarSnapshotBorrador(): hace POST a /banks/conciliacion-real/snapshot-borrador con banco/year/month en el body', () => {
    const snapshot: ConciliacionBorradorSnapshot = {
      dia: '2026-12-29T12:00:00.000Z', origen: 'manual', usuario: { userId: 'u-1', nombre: 'Ana' }, resumen: { registrado: 3, diferencia: 1, total: 4 },
    };
    let resultado: ConciliacionBorradorSnapshot | undefined;

    service.guardarSnapshotBorrador('BBVA', 2026, 12).subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/banks/conciliacion-real/snapshot-borrador`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ banco: 'BBVA', year: 2026, month: 12 });
    req.flush(snapshot);

    expect(resultado).toEqual(snapshot);
  });

  // "Ver movimientos de la póliza" (pedido explícito del usuario, 2026-12-30)
  it('obtenerMovimientosPoliza(): hace GET a /banks/conciliacion-real/polizas/:polizaId/movimientos con serie/folioExterno como query params', () => {
    const detalle: PolizaConMovimientosDetalle = {
      polizaId: 348, polizaNumero: 802, tipo: 'I', fecha: '2026-10-15', estado: 'contabilizada',
      movimientos: [{
        id: 1, orden: 1, cuenta: { codigo: '401-01', nombre: 'Ventas' }, concepto: 'Venta',
        debe: 0, haber: 100, centroCosto: null, serieVentaTicket: 'E0', folioVentaTicket: '260700017',
        facturaUuid: 'uuid-1', esLaLineaBuscada: true,
      }],
    };
    let resultado: PolizaConMovimientosDetalle | undefined;

    service.obtenerMovimientosPoliza(348, 'E0', '260700017').subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(
      r => r.url === `${environment.apiUrl}/banks/conciliacion-real/polizas/348/movimientos`
        && r.params.get('serie') === 'E0'
        && r.params.get('folioExterno') === '260700017',
    );
    expect(req.request.method).toBe('GET');
    req.flush(detalle);

    expect(resultado).toEqual(detalle);
  });

  it('obtenerMovimientosPoliza(): sin serie/folioExterno, no manda esos query params (ApiService los filtra por null)', () => {
    const detalle: PolizaConMovimientosDetalle = {
      polizaId: 348, polizaNumero: 802, tipo: 'I', fecha: '2026-10-15', estado: 'contabilizada', movimientos: [],
    };

    service.obtenerMovimientosPoliza(348, null, null).subscribe();

    const req = httpMock.expectOne(
      r => r.url === `${environment.apiUrl}/banks/conciliacion-real/polizas/348/movimientos`,
    );
    expect(req.request.params.has('serie')).toBe(false);
    expect(req.request.params.has('folioExterno')).toBe(false);
    req.flush(detalle);
  });
});
