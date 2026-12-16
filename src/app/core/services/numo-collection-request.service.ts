import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

// numo-collection-request.service.ts — solicitud-cobro-numo-shopify (PR3, Phase 6.1).
// Envuelve los 8 endpoints de numo-collection-request.routes.js (numo-backend, bajo
// /api/numo-collection-requests). Este dominio NUNCA pasa por Kore ni por el CSV de
// ShopifyReporte (ver spec.md "Purpose") — es independiente de collection-request.service.ts
// (bandeja Kore), aunque comparte el mismo patrón ApiService.get/post/patch/uploadFiles que
// el resto de los servicios de este módulo (ver bank-conciliacion-real.service.ts).

// ── Interfaces — mismo shape EXACTO que NumoCollectionRequest.model.js ──────────────────

/** Mismo enum que numo-collection-request.service.js (backend) líneas 46-116. Default
 *  'tarjeta_nacional' cuando se omite. feeManualPct solo aplica/es obligatoria cuando
 *  formaPago === 'msi' — el backend la exige como FRACCIÓN (0 < x < 1), no porcentaje. */
export type NumoFormaPago =
  | 'tarjeta_nacional'
  | 'tarjeta_internacional'
  | 'amex'
  | 'usdc'
  | 'oxxo'
  | 'msi';

export interface NumoCxc {
  erpId:         string;
  serie:         string | null;
  folioExterno:  string | null;
  cliente:       string | null;
  total:         number | null;
  saldo:         number | null;
  montoVenta:    number;
  pedidoShopify: string | null;
  formaPago?:    NumoFormaPago;
  feeManualPct?: number | null;
}

/** Input para create() — subset editable por el usuario antes de mandar al backend
 *  (_normalizarCxcs del servicio del backend aplica defaults: montoVenta default=saldo). */
export interface NumoCxcInput {
  erpId:         string;
  serie?:        string | null;
  folioExterno?: string | null;
  cliente?:      string | null;
  total?:        number | null;
  saldo?:        number | null;
  montoVenta?:   number | null;
  pedidoShopify?: string | null;
  formaPago?:    NumoFormaPago;
  feeManualPct?: number | null;
}

export interface NumoCollectionRequestCandidato {
  movementId:      string;
  fecha:           string | null;
  banco:           string | null;
  concepto:        string | null;
  deposito:        number | null;
  diferencia:      number | null;
  conceptoShopify: boolean;
  compartido:      boolean;
}

export interface NumoCollectionRequestComprobante {
  driveFileId:      string;
  driveWebViewLink: string | null;
  mimetype:         string | null;
  originalName:     string | null;
  uploadedAt:       string;
}

interface NumoActorSnapshot {
  userId: string | null;
  nombre: string | null;
}

export type NumoCollectionRequestStatus = 'buscando' | 'candidatos' | 'confirmando' | 'conciliada' | 'cancelada';

export interface NumoCollectionRequestHistorialEntry {
  at:      string;
  tipo:    string;
  detalle: string | null;
  por:     NumoActorSnapshot | null;
}

export interface NumoCollectionRequest {
  _id:              string;
  cxcs:             NumoCxc[];
  fechaVenta:       string;
  montoEsperado:    number;
  tolerancia:       number;
  ventana:          { desde: string; hasta: string };
  comprobantes:     NumoCollectionRequestComprobante[];
  status:           NumoCollectionRequestStatus;
  revisionManual:   { activo: boolean; motivo: string | null; por: NumoActorSnapshot | null; at: string | null };
  candidatos:       NumoCollectionRequestCandidato[];
  ultimaBusquedaAt: string | null;
  conciliacion:     { movementId: string | null; por: NumoActorSnapshot | null; at: string | null } | null;
  solicitante:      NumoActorSnapshot;
  canceladoPor:     NumoActorSnapshot | null;
  canceladoAt:      string | null;
  historial:        NumoCollectionRequestHistorialEntry[];
  createdAt:        string;
  updatedAt:        string;
}

export interface NumoCollectionRequestStats {
  buscando:   number;
  candidatos: number;
  conciliada: number;
  cancelada:  number;
}

export interface NumoCollectionRequestListFiltros {
  status?: NumoCollectionRequestStatus;
  [key: string]: unknown;
}

@Injectable({ providedIn: 'root' })
export class NumoCollectionRequestService {
  constructor(private api: ApiService) {}

  /** POST / (collections:shopify:write) — multipart: cxcs (JSON stringificado, mismo
   *  patrón que collection-request.routes.js) + fechaVenta + 1 solo comprobante bajo el
   *  campo "comprobante" (multer.single, a diferencia de la bandeja Kore que acepta varios). */
  create(cxcs: NumoCxcInput[], fechaVenta: string, comprobante: File): Observable<NumoCollectionRequest> {
    return this.api.uploadFiles<NumoCollectionRequest>(
      '/numo-collection-requests',
      [comprobante],
      'comprobante',
      { cxcs: JSON.stringify(cxcs), fechaVenta },
    );
  }

  /** GET / — bandeja completa (collections:shopify:confirm únicamente — ver spec.md "RBAC",
   *  un actor con solo collections:shopify:write nunca entra por acá, ver listMine()). */
  list(filtros: NumoCollectionRequestListFiltros = {}): Observable<NumoCollectionRequest[]> {
    return this.api.get<NumoCollectionRequest[]>('/numo-collection-requests', filtros);
  }

  /** GET /mias — solicitudes del usuario autenticado (collections:shopify:write o :confirm). */
  listMine(): Observable<NumoCollectionRequest[]> {
    return this.api.get<NumoCollectionRequest[]>('/numo-collection-requests/mias');
  }

  /** GET /stats — conteos por status, para las tarjetas de la bandeja. */
  stats(): Observable<NumoCollectionRequestStats> {
    return this.api.get<NumoCollectionRequestStats>('/numo-collection-requests/stats');
  }

  /** POST /:id/buscar — botón "Buscar ahora": reusa evaluarPendientes() del cron acotado
   *  a esta sola solicitud (RISK-001: el backend valida ownership, no acota acá). */
  buscarAhora(id: string): Observable<NumoCollectionRequest> {
    return this.api.post<NumoCollectionRequest>(`/numo-collection-requests/${id}/buscar`, {});
  }

  /** POST /:id/confirmar — SIEMPRE requiere collections:shopify:confirm, incluso con 1
   *  solo candidato (spec.md "Manual confirmation only"). */
  confirmar(id: string, movementId: string): Observable<NumoCollectionRequest> {
    return this.api.post<NumoCollectionRequest>(`/numo-collection-requests/${id}/confirmar`, { movementId });
  }

  /** POST /:id/cancelar — ownership (propia vs. cualquiera) se resuelve en el backend. */
  cancelar(id: string): Observable<NumoCollectionRequest> {
    return this.api.post<NumoCollectionRequest>(`/numo-collection-requests/${id}/cancelar`, {});
  }

  /** PATCH /:id/revision-manual — prender es libre; apagar (activo:false) requiere
   *  collections:shopify:confirm (spec.md "Store role can set but not clear the flag"). */
  setRevisionManual(id: string, activo: boolean, motivo: string | null = null): Observable<NumoCollectionRequest> {
    return this.api.patch<NumoCollectionRequest>(`/numo-collection-requests/${id}/revision-manual`, { activo, motivo });
  }

  /** PATCH /:id/cxcs — agrega CxC adicionales a una solicitud ya existente (solo válido en
   *  status 'buscando'/'candidatos'; el backend rechaza con 409 una CxC que ya pertenece a
   *  otra solicitud abierta/conciliada, incluyendo esta misma). Mismo shape de CxC que
   *  create(), mismo patrón de nombre que setRevisionManual() para un PATCH parcial. */
  agregarCxcs(id: string, cxcs: NumoCxcInput[]): Observable<NumoCollectionRequest> {
    return this.api.patch<NumoCollectionRequest>(`/numo-collection-requests/${id}/cxcs`, { cxcs });
  }
}
