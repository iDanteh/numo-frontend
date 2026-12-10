import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import {
  ConciliacionRealRun, ConciliacionRealRunListItem,
} from '../models/conciliacion-real.model';

/**
 * Conciliación Bancaria contra Estado de Cuenta Real — Fase 6 (frontend), topic Engram
 * sdd/conciliacion-bancaria-estado-cuenta-real. Consume los 4 endpoints de Fase 5
 * (numo-backend: bank.routes.js, sección "Conciliación contra el estado de cuenta real").
 * Mismo patrón que el resto de los servicios de este módulo (ApiService.get/post/
 * uploadFiles en vez de HttpClient directo — ver loyalty.service.ts/sat.service.ts).
 */
@Injectable({ providedIn: 'root' })
export class BankConciliacionRealService {
  constructor(private api: ApiService) {}

  /** POST /banks/conciliacion-real/correr (banks:import) — multipart: pdf + banco/year/month.
   *  Mismo criterio de FormData que loyalty.service.ts#generarConcentrado: ApiService.uploadFiles()
   *  arma el multipart con un solo File bajo el campo 'pdf' (nombre exacto que espera
   *  `uploadEstadoCuenta.single('pdf')` en bank.routes.js) + los 3 campos extra como texto. */
  correr(pdf: File, banco: string, year: number, month: number): Observable<ConciliacionRealRun> {
    return this.api.uploadFiles<ConciliacionRealRun>(
      '/banks/conciliacion-real/correr',
      [pdf],
      'pdf',
      { banco, year: String(year), month: String(month) },
    );
  }

  /** GET /banks/conciliacion-real/corridas (banks:read) — historial de un banco+mes. */
  listarCorridas(banco: string, year: number, month: number): Observable<ConciliacionRealRunListItem[]> {
    return this.api.get<ConciliacionRealRunListItem[]>(
      '/banks/conciliacion-real/corridas',
      { banco, year, month },
    );
  }

  /** GET /banks/conciliacion-real/corridas/:runId (banks:read) — detalle completo (con líneas). */
  obtenerCorrida(runId: string): Observable<ConciliacionRealRun> {
    return this.api.get<ConciliacionRealRun>(
      `/banks/conciliacion-real/corridas/${encodeURIComponent(runId)}`,
    );
  }

  /** POST /banks/conciliacion-real/corridas/:runId/revertir (banks:admin). */
  revertirCorrida(runId: string): Observable<ConciliacionRealRun> {
    return this.api.post<ConciliacionRealRun>(
      `/banks/conciliacion-real/corridas/${encodeURIComponent(runId)}/revertir`,
      {},
    );
  }
}
