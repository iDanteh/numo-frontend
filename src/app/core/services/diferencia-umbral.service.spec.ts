import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';

import { DiferenciaUmbralService, DiferenciaUmbral } from './diferencia-umbral.service';
import { ApiService } from './api.service';
import { environment } from '../../../environments/environment';

const FAKE_UMBRAL: DiferenciaUmbral = {
  _id: 'umb-1', nombre: 'Centavos', limiteSuperior: 1, creadoPor: { userId: 'u-1', nombre: 'Ana' },
};

describe('DiferenciaUmbralService (Tarea 4, TestBed, Chrome real vía Karma)', () => {
  let service: DiferenciaUmbralService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [DiferenciaUmbralService, ApiService],
    });
    service = TestBed.inject(DiferenciaUmbralService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('listar(): hace GET a /banks/diferencia-umbrales', () => {
    let resultado: DiferenciaUmbral[] | undefined;
    service.listar().subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/banks/diferencia-umbrales`);
    expect(req.request.method).toBe('GET');
    req.flush([FAKE_UMBRAL]);

    expect(resultado).toEqual([FAKE_UMBRAL]);
  });

  it('crear(): hace POST a /banks/diferencia-umbrales con nombre y limiteSuperior', () => {
    let resultado: DiferenciaUmbral | undefined;
    service.crear({ nombre: 'Centavos', limiteSuperior: 1 }).subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/banks/diferencia-umbrales`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ nombre: 'Centavos', limiteSuperior: 1 });
    req.flush(FAKE_UMBRAL);

    expect(resultado).toEqual(FAKE_UMBRAL);
  });

  it('actualizar(): hace PUT a /banks/diferencia-umbrales/:id', () => {
    let resultado: DiferenciaUmbral | undefined;
    service.actualizar('umb-1', { nombre: 'Centavos (v2)', limiteSuperior: 2 }).subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/banks/diferencia-umbrales/umb-1`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ nombre: 'Centavos (v2)', limiteSuperior: 2 });
    req.flush({ ...FAKE_UMBRAL, nombre: 'Centavos (v2)', limiteSuperior: 2 });

    expect(resultado?.nombre).toBe('Centavos (v2)');
  });

  it('eliminar(): hace DELETE a /banks/diferencia-umbrales/:id', () => {
    let resultado: DiferenciaUmbral | undefined;
    service.eliminar('umb-1').subscribe(r => { resultado = r; });

    const req = httpMock.expectOne(`${environment.apiUrl}/banks/diferencia-umbrales/umb-1`);
    expect(req.request.method).toBe('DELETE');
    req.flush(FAKE_UMBRAL);

    expect(resultado).toEqual(FAKE_UMBRAL);
  });
});
