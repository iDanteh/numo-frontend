import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import {
  ConciliacionRealRun, ConciliacionRealRunListItem, ConciliacionRealCorrerResponse,
} from '../models/conciliacion-real.model';
import {
  CruceConPolizasResponse, ConciliacionBorradorSnapshot, PolizaConMovimientosDetalle,
} from '../models/conciliacion-manual.model';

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
  correr(pdf: File, banco: string, year: number, month: number): Observable<ConciliacionRealCorrerResponse> {
    return this.api.uploadFiles<ConciliacionRealCorrerResponse>(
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

  /** GET /banks/conciliacion-real/corridas/:runId/export (banks:read, misma que ver el
   *  panel — sin gating extra) — Excel con las líneas NO matcheadas de la corrida. Mismo
   *  patrón que bank.service.ts#exportarNetpayReporte: ApiService.downloadBlob() con
   *  responseType:'blob'. */
  exportarNoConciliados(runId: string): Observable<Blob> {
    return this.api.downloadBlob(`/banks/conciliacion-real/corridas/${encodeURIComponent(runId)}/export`);
  }

  /** GET /banks/conciliacion-real/corridas/:runId/cruce-polizas (banks:read, misma
   *  gating que obtenerCorrida) — change conciliacion-manual-fase-c (2026-12-16):
   *  cruza el resultado de Fase A con el de Fase B por movimiento/CxC. Vista de
   *  solo lectura, submódulo "Conciliación Manual". */
  obtenerCrucePolizas(runId: string): Observable<CruceConPolizasResponse> {
    return this.api.get<CruceConPolizasResponse>(
      `/banks/conciliacion-real/corridas/${encodeURIComponent(runId)}/cruce-polizas`,
    );
  }

  /** GET /banks/conciliacion-real/cruce-sin-estado-cuenta?banco=&year=&month=
   *  (banks:read, misma gating que el resto de "Conciliación contra el estado de
   *  cuenta real") — decisión de sesión 2026-12-24 ("Opción B"): Conciliación
   *  Manual SIN estado de cuenta cargado, proyección en vivo sobre BankMovement
   *  (sin ConciliacionRealRun detrás). Mismo shape de respuesta que
   *  obtenerCrucePolizas(), con `runId: null`. */
  obtenerCruceSinEstadoCuenta(banco: string, year: number, month: number): Observable<CruceConPolizasResponse> {
    return this.api.get<CruceConPolizasResponse>(
      '/banks/conciliacion-real/cruce-sin-estado-cuenta',
      { banco, year, month },
    );
  }

  /** GET /banks/conciliacion-real/corridas/:runId/export-poliza-ni?folio=N (banks:read,
   *  misma gating que cruce-polizas) — pedido explícito del usuario (2026-12-22): Excel
   *  de Póliza NI (Depósitos No Identificados) de esta corrida, formato CONTPAQ con IVA
   *  desglosado + 2 pestañas de detalle. Deliberadamente separado de polizaSvc.dniExcel()
   *  (poliza.service.ts) -- esa es la feature polizas-dni, distinta y sin tocar acá. Sin
   *  estado: el folio se manda por querystring, capturado a mano antes de llamar esto. */
  exportarPolizaNi(runId: string, folio: number): Observable<Blob> {
    return this.api.downloadBlob(
      `/banks/conciliacion-real/corridas/${encodeURIComponent(runId)}/export-poliza-ni`,
      { folio },
    );
  }

  /** GET /banks/conciliacion-real/snapshot-borrador?banco=&year=&month= (banks:read,
   *  misma gating que el resto de "Conciliación contra el estado de cuenta real") --
   *  decisión de sesión 2026-12-29 ("Conciliación Bancaria: persistencia sin estado de
   *  cuenta"): lista los snapshots ya tomados (cron o manuales) de un banco+mes. */
  listarSnapshotsBorrador(banco: string, year: number, month: number): Observable<ConciliacionBorradorSnapshot[]> {
    return this.api.get<ConciliacionBorradorSnapshot[]>(
      '/banks/conciliacion-real/snapshot-borrador',
      { banco, year, month },
    );
  }

  /** POST /banks/conciliacion-real/snapshot-borrador (banks:read, misma gating) --
   *  decisión de sesión 2026-12-29: botón "Guardar progreso" de Conciliación Manual
   *  sin estado de cuenta. Toma un snapshot manual del cruce en vivo vigente. */
  guardarSnapshotBorrador(banco: string, year: number, month: number): Observable<ConciliacionBorradorSnapshot> {
    return this.api.post<ConciliacionBorradorSnapshot>(
      '/banks/conciliacion-real/snapshot-borrador',
      { banco, year, month },
    );
  }

  /** GET /banks/conciliacion-real/polizas/:polizaId/movimientos?serie=&folioExterno=
   *  (banks:read, misma gating que cruce-polizas) — pedido explícito del usuario
   *  (2026-12-30): "ver los movimientos que tiene registrados dicha póliza" desde
   *  Conciliación Manual, solo lectura. `serie`/`folioExterno` son los de la CxC que
   *  el usuario estaba viendo — el backend los usa para marcar `esLaLineaBuscada`,
   *  nunca se calcula acá. */
  obtenerMovimientosPoliza(
    polizaId: number, serie: string | null, folioExterno: string | null,
  ): Observable<PolizaConMovimientosDetalle> {
    return this.api.get<PolizaConMovimientosDetalle>(
      `/banks/conciliacion-real/polizas/${encodeURIComponent(polizaId)}/movimientos`,
      { serie, folioExterno },
    );
  }
}
