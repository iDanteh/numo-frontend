import { Component, OnInit, OnDestroy, HostListener, ViewChild, ElementRef } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Subject, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, switchMap, takeUntil } from 'rxjs/operators';
import {
  CollectionRequestService, CollectionRequest, AnalyzeComprobanteResult, CxCSolicitud,
  CollectionRequestListParams, CollectionRequestPagination, CollectionRequestStats,
  IdentificarPayload, FormaPagoSolicitud, AnticipoGenerado,
} from '../../core/services/collection-request.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { SocketService } from '../../core/services/socket.service';

type TabStatus = CollectionRequest['status'];
type AuthStage = 'searching' | 'match' | 'ambiguous' | 'notfound' | 'split';

// Construye el payload de identificar() a partir de la selección del usuario — función
// PURA (sin `this`, sin Angular) a propósito, para poder testearla sin TestBed/DI, igual
// que las funciones puras del backend (collection-request-asignaciones.js).
//  - splitMode=false (camino feliz, sin cambios): shorthand `{bankMovementId}`, nunca
//    manda `asignaciones` — byte-idéntico al payload de antes de este cambio.
//  - splitMode=true: `{asignaciones}`, una entrada por cada slot del Map, en su orden
//    de inserción. `null` si no hay nada que mandar todavía (guard defensivo — los
//    callers ya validan antes de llegar aquí).
//
// 2026-08-27 — 1 sola forma de pago repartida entre 2+ depósitos (caso real
// confirmado contra Kore: 1 formaPago, 2 comprobantes): la clave del Map deja de
// ser SIEMPRE el formaPagoDocId a secas — cuando hay varios depósitos para la
// MISMA forma de pago, cada slot usa una clave compuesta `${formaPagoDocId}::N`
// (ver splitSlots) para que el Map admita 2+ entradas sin pisarse. Acá se
// recorta el sufijo antes de mandarlo al backend — el resultado puede traer el
// MISMO formaPagoDocId repetido, a propósito (resolverAsignaciones ya lo soporta).
function _formaPagoDocIdDeSlotKey(slotKey: string): string {
  const i = slotKey.indexOf('::');
  return i === -1 ? slotKey : slotKey.slice(0, i);
}

export function buildIdentificarPayload(
  splitMode: boolean,
  singleMovementId: string | null,
  asignaciones: Map<string, string>,
): IdentificarPayload | null {
  if (!splitMode) {
    return singleMovementId ? { bankMovementId: singleMovementId } : null;
  }
  if (asignaciones.size === 0) return null;
  return {
    asignaciones: Array.from(asignaciones.entries()).map(([slotKey, bankMovementId]) => ({
      formaPagoDocId: _formaPagoDocIdDeSlotKey(slotKey), bankMovementId,
    })),
  };
}

const RECHAZO_MOTIVOS = [
  'No se encontró el movimiento en el banco',
  'El monto no coincide con el comprobante',
  'Comprobante ilegible o incompleto',
  'Otro motivo',
];

// Bancos activos en este Numo (mismo catálogo que usa banks.component.ts) —
// se ofrecen para que el usuario pueda cambiar de banco en la búsqueda manual
// si Kore lo mandó mal en la solicitud.
const BANCOS_DISPONIBLES = ['BBVA', 'Banamex', 'Santander', 'Azteca'];

// Ventana del auto-match inicial al abrir el modal. Deliberadamente asimétrica
// y amplia: una CxC puede saldarse con un depósito hecho días/semanas/meses
// antes (anticipos, pagos agrupados) — no tiene sentido asumir que el depósito
// cae cerca de la fecha en que Kore avisó la solicitud. Sigue siendo solo un
// punto de partida: la búsqueda manual permite cualquier rango.
const AUTO_SEARCH_DIAS_ANTES    = 60;
const AUTO_SEARCH_DIAS_DESPUES  = 15;

@Component({
  standalone: false,
  selector: 'app-collection-request',
  templateUrl: './collection-request.component.html',
})
export class CollectionRequestComponent implements OnInit, OnDestroy {

  solicitudes: CollectionRequest[] = [];
  loading  = false;
  // Bug real reportado por el usuario: tipear en el buscador a veces perdía el foco del
  // input a media escritura, obligando a volver a hacer clic. Causa: el template envolvía
  // TODA la página (stats+tabs+filtros+tabla, incluido el <input> del buscador) en
  // `*ngIf="!loading && !loadError"` — cada reload() (cada búsqueda, cambio de página,
  // filtro de fecha) pone `loading=true` un instante, Angular destruye ese subárbol
  // completo (el <input> real desaparece del DOM) y lo vuelve a crear de cero al
  // terminar — el navegador nunca recupera el foco solo. `initialLoading` (true SOLO
  // hasta que la primera carga responde, éxito o error) es el nuevo gate de ese
  // subárbol — una vez montado, sobrevive a cualquier `loading`/`loadError` posterior.
  initialLoading = true;
  loadError: string | null = null;

  activeTab: TabStatus = 'pendiente';

  // ── Búsqueda, rango de fecha y paginación real (2026-07-29) ─────────────────
  // Antes reload() pedía hasta 200 solicitudes SIN filtrar por status y
  // filteredSolicitudes las recortaba en memoria por pestaña — no escalaba (y
  // menos con search/fecha encima). Ahora activeTab/search/fecha viajan al
  // backend como filtros reales y el backend regresa solo la página pedida.
  searchTerm = '';
  private search$ = new Subject<string>();
  fechaInicio = '';
  fechaFin    = '';
  pagination: CollectionRequestPagination = { total: 0, page: 1, limit: 50, pages: 0 };

  // Reporte Excel descargable (solo Autorizadas/Rechazadas, ver descargarReporte) —
  // vive en la barra de filtros compartida, no depende de qué pestaña esté activa.
  generandoReporte = false;

  // Conteos (Pendientes/Identificadas/Rechazadas, "hoy", monto pendiente) —
  // con paginación real por status, this.solicitudes ya NO trae todos los
  // estatus a la vez, así que estos conteos se piden aparte (GET .../stats),
  // sobre el universo completo, no la página actual. Ver reloadStats().
  private statsData: CollectionRequestStats | null = null;

  readonly rechazoMotivos = RECHAZO_MOTIVOS;

  // ── Tab "Anticipos" (2026-09-10) ─────────────────────────────────────────────
  // Trazabilidad de anticipos que Kore genera por sobrepago — vive dentro del
  // mismo panel para que Kore/contabilidad revisen todo en un solo lugar, pero es
  // una entidad y una lista DISTINTAS de CollectionRequest (no encaja como un
  // status más de TabStatus), así que se maneja con su propio estado en vez de
  // forzarlo dentro de activeTab/solicitudes/reload().
  mostrandoAnticipos = false;
  anticipos: AnticipoGenerado[] = [];
  anticiposLoading = false;
  anticiposLoadError: string | null = null;
  anticiposPagination: CollectionRequestPagination = { total: 0, page: 1, limit: 50, pages: 0 };

  // ── Tab "Identificadas (todas)" (2026-09-22) ─────────────────────────────────
  // Solo lectura, visible SOLO con soloIdentificadas (collections:read:identificadas sin
  // write) — la bandeja GENERAL acotada a status=identificada (el backend fuerza ese
  // status para este permiso), SEPARADA de "Mis solicitudes" en vez de reemplazarla (ver
  // comentario en la declaración de soloIdentificadas). Mismo patrón que Anticipos: vive
  // en su propio flag en vez de activeTab, con su propio estado y paginación.
  mostrandoIdentificadasTodas = false;
  identificadasTodas: CollectionRequest[] = [];
  identificadasTodasLoading = false;
  identificadasTodasLoadError: string | null = null;
  identificadasTodasPagination: CollectionRequestPagination = { total: 0, page: 1, limit: 50, pages: 0 };

  // Con collections:write ve la bandeja completa (cobranza/contabilidad/admin);
  // sin ese permiso solo ve lo que él mismo solicitó (GET /mias, rol tienda).
  // Se calcula en ngOnInit (no como field initializer) porque los parameter
  // properties del constructor (this.auth) aún no están asignados en ese punto.
  canReview = false;

  // 2026-09-15 (permiso collections:read:identificadas): un rol con collections:read +
  // collections:read:identificadas, SIN collections:write, ve una pestaña EXTRA de solo
  // lectura ("Identificadas (todas)" — ver mostrandoIdentificadasTodas más abajo) con la
  // bandeja GENERAL acotada a status=identificada (el backend fuerza ese status para este
  // permiso, ver _resolverAccesoSolicitud en collection-request.routes.js).
  //
  // CORRECCIÓN 2026-09-22 (bug real reportado por el usuario): la versión anterior de
  // este flag hacía que veBandejaGeneral REEMPLAZARA "mis solicitudes" (listMine/
  // statsMine) por la bandeja general en cuanto soloIdentificadas era true — pensado
  // para un rol NUEVO que nunca genera sus propias solicitudes (ej. Cobranza solo
  // lectura). Pero nada impide asignar este permiso EXTRA a un usuario que YA es Tienda
  // (vía /users, extraPermissions) — para ese caso, reemplazar en vez de sumar le
  // ocultaba sus propias Pendientes/Rechazadas/Canceladas y en su lugar le mostraba las
  // Identificadas de TODA la empresa (no solo las suyas). Decisión confirmada con el
  // usuario: AMBAS vistas combinadas — "Mis solicitudes" (esta sección, sin cambios) SUMA
  // una pestaña aparte de solo lectura para la bandeja general, en vez de reemplazarla.
  // NUNCA gatea acciones (identificar/rechazar/"Buscar en banco" siguen exclusivas de
  // canReview/collections:write).
  soloIdentificadas = false;

  // ── Modal de conciliación (buscar en banco) ────────────────────────────────
  showAuthModal   = false;
  authTarget:     CollectionRequest | null = null;
  authStage:      AuthStage = 'searching';
  matchedMovement: any | null = null;
  showBankInline  = false;
  bankMovements:  any[] = [];
  authBusy        = false;

  // ── Reparto entre varios depósitos (multi-bank-movement, 2026-08-06) ──────────
  // Opt-in — el camino feliz de 1 solo movimiento (authStage 'match') NO pasa por
  // aquí y sigue mandando el atajo escalar {bankMovementId} de siempre (ver
  // buildIdentificarPayload). splitMode=true activa authStage 'split': una fila
  // por formaPago con su propio selector de movimiento — un mismo movimiento
  // puede asignarse a más de una forma de pago (depósito compartido).
  splitMode = false;
  asignaciones = new Map<string, string>(); // formaPagoDocId (o ::N) -> bankMovementId
  // Slots extra añadidos a mano para una forma bancaria en modo multi-formasPago
  // (ej. TRANSFERENCIA con 3 comprobantes necesita 3 Aut → 3 depósitos distintos).
  // Clave = formaPagoDocId, valor = nro de slots extra más allá del slot base.
  // Solo aplica cuando formasPago.length > 1; en el caso de 1 sola forma, el
  // conteo ya sale de comprobantes.length (splitSlots getter, rama de abajo).
  extraSlotsPerFormaPago = new Map<string, number>();

  // Combobox propio para "Asignar a…" dentro del reparto — el <select> nativo
  // se veía ajeno al resto del modal (su panel de opciones lo dibuja el SO/
  // navegador, sin poder aplicarle tipografía, radios ni el highlight de acento
  // del resto de la UI). Mismo patrón que fpDetailRow/fpDetailPos abajo: solo
  // un desplegable abierto a la vez, posición fija calculada desde el botón que
  // lo dispara. `width` extra (a diferencia de esos) porque este trigger es
  // full-width dentro de la tarjeta, no un badge angosto — el panel debe
  // calzar con su ancho real, no con un mínimo fijo.
  splitAssignOpenFor: string | null = null;
  splitAssignPos: { top: number; left: number; width: number } | null = null;

  // Mismo patrón que splitAssignOpenFor/splitAssignPos, pero al revés: acá el
  // movimiento YA está fijo (el que se encontró en la búsqueda manual) y lo
  // que se elige es a qué slot del reparto asignarlo. Guarda el `_id` del
  // movimiento sobre el que se clickeó "Asignar a…" desde la lista manual.
  manualRelateOpenFor: string | null = null;
  manualRelatePos: { top: number; left: number; width: number } | null = null;

  // Detalle de CxC (solo aplica con más de una): colapsado por defecto — es
  // información secundaria de auditoría, no hace falta abrir el modal con ella
  // ya desplegada. El usuario decide si quiere verla.
  showCxcDetail   = false;
  showFpDetail    = false;

  // Dropdowns "ver desglose" de la FILA de la bandeja (distintos de showFpDetail/
  // showCxcDetail, que son los disclosures inline dentro del modal "Buscar en banco"
  // para UNA sola solicitud). Guardan la solicitud completa (no solo un id) porque el
  // template del dropdown, hoisted fuera de la tabla, no tiene acceso al *ngFor de la fila.
  fpDetailRow:  CollectionRequest | null = null;
  fpDetailPos:  { top: number; left: number } | null = null;
  cxcDetailRow: CollectionRequest | null = null;
  cxcDetailPos: { top: number; left: number } | null = null;

  // Búsqueda manual — banco y rango editables por el usuario (a diferencia del
  // auto-match, que usa un banco/rango fijo). Se precargan con lo que ya se
  // intentó automáticamente, pero el usuario puede cambiarlos libremente.
  readonly bancosDisponibles = BANCOS_DISPONIBLES;
  manualBanco:       string = '';
  manualFechaDesde:  string = '';
  manualFechaHasta:  string = '';
  manualSearchTerm:  string = '';
  manualSearching    = false;

  // Análisis de los comprobantes ya guardados (OCR + matching, mismo motor que
  // OcrModalComponent) — ayuda a ubicar el depósito cuando la búsqueda manual
  // por banco/fecha no es suficiente. Un resultado POR comprobante — nunca se
  // combinan los montos extraídos entre archivos, cada uno puede corresponder
  // a un depósito distinto.
  ocrAnalyzing  = false;
  ocrResultados: AnalyzeComprobanteResult[] = [];

  // ── Modal de rechazo ────────────────────────────────────────────────────────
  showRejectModal = false;
  rejectTarget:    CollectionRequest | null = null;
  selectedReason:  string | null = null;
  rejectNote       = '';
  rejectShake      = false;
  rejectBusy       = false;

  // ── Modal de comprobante (galería — puede haber varios por solicitud) ────────
  showComprobanteModal = false;
  comprobanteUrl:  SafeResourceUrl | null = null;
  comprobanteMimetype: string | null = null;
  comprobanteLoading = false;
  comprobanteIndex = 0;
  comprobanteZoomed = false;
  private _comprobanteZoomFocus: { xFrac: number; yFrac: number } | null = null;
  comprobanteTotal = 0;
  // Público (no private): el template del modal de comprobante lo usa para mostrar a qué
  // solicitud pertenece (solicitudIdErp, folio, cliente) — ver openComprobante().
  comprobanteTarget: CollectionRequest | null = null;
  private comprobanteRawUrl: string | null = null;

  // ── Modal de confirmación genérico (<app-modal>, reemplaza confirm() nativo) ──
  showConfirmModal    = false;
  confirmModalTitle   = '';
  confirmModalMessage = '';
  confirmModalDanger  = false;
  private confirmModalAction: (() => void) | null = null;

  private destroy$ = new Subject<void>();

  // Bug real reportado por el usuario (2026-09-18): cambiar de pestaña rápido (ej.
  // Identificadas -> Pendientes) podía dejar la vista mostrando los datos de la pestaña
  // VIEJA — reload() disparaba un fetch$ nuevo con .subscribe() directo en cada llamada,
  // sin cancelar el anterior. Si "Identificadas" (bandeja grande, más lenta) seguía en
  // vuelo cuando ya se había vuelto a "Pendientes" (más chica, más rápida), esa respuesta
  // vieja llegaba DESPUÉS y pisaba this.solicitudes, mostrando identificadas con
  // activeTab='pendiente' hasta el próximo cambio de pestaña. switchMap cancela
  // automáticamente cualquier fetch en vuelo en cuanto llega uno nuevo — mismo patrón ya
  // usado en bank-indicadores-panel.component.ts/bank-cobranza-panel.component.ts.
  private reloadTrigger$ = new Subject<CollectionRequestListParams>();

  constructor(
    private svc:       CollectionRequestService,
    public  auth:      AuthService,
    private toast:     ToastService,
    private sanitizer: DomSanitizer,
    private socketSvc: SocketService,
  ) {
    // switchMap: cancela automáticamente cualquier fetch en vuelo en cuanto reload()
    // dispara uno nuevo — ver comentario en la declaración de reloadTrigger$ arriba.
    // Armado en el CONSTRUCTOR, no en ngOnInit(): reload() tiene que funcionar incluso
    // si ngOnInit() nunca corrió (ver los tests de este archivo que construyen el
    // componente con `new CollectionRequestComponent(...)` directo, sin TestBed, para
    // testear ramas de lógica sin el overhead de fixture.detectChanges() — con el wiring
    // en ngOnInit(), reload() disparaba un .next() sin ningún suscriptor todavía y el
    // fetch simplemente nunca pasaba).
    this.reloadTrigger$.pipe(
      switchMap(params => {
        const fetch$ = this.canReview ? this.svc.list(params) : this.svc.listMine(params);
        return fetch$.pipe(
          map(res => ({ res, err: null as any })),
          catchError(err => of({ res: null as any, err })),
        );
      }),
      takeUntil(this.destroy$),
    ).subscribe(({ res, err }) => {
      if (res) {
        this.solicitudes = res.data || [];
        this.pagination  = res.pagination;
      } else {
        this.loadError = err?.error?.error || 'No se pudieron cargar las solicitudes.';
      }
      this.loading = false;
      this.initialLoading = false;
    });
  }

  ngOnInit(): void {
    this.canReview = this.auth.hasPermission('collections:write');
    this.soloIdentificadas = !this.canReview && this.auth.hasPermission('collections:read:identificadas');

    this.reload();

    // Buscador — mismo debounce que usa Bancos (400ms) para no disparar una
    // consulta por cada tecla; distinctUntilChanged evita repetir la misma
    // búsqueda si el usuario borra y vuelve a escribir lo mismo.
    this._wireSearch();

    // Tiempo real: si otra sesión (u otro usuario) identifica/rechaza una
    // solicitud mientras esta bandeja está abierta, se refleja sin recargar.
    // Solo parchea la fila si ya está en el arreglo local — emitToAll llega a
    // todos los conectados, así que en "mis solicitudes" (rol tienda) puede
    // llegar un evento de una solicitud ajena, que simplemente se ignora.
    this.socketSvc.collectionRequestUpdated$.pipe(takeUntil(this.destroy$)).subscribe(updated => {
      const idx = this.solicitudes.findIndex(s => s._id === updated._id);
      if (idx === -1) return;
      if (updated.status === this.activeTab) {
        this.solicitudes[idx] = { ...this.solicitudes[idx], ...updated } as CollectionRequest;
        this.solicitudes = [...this.solicitudes];
      } else {
        // Cambió a un status que ya no es el de esta pestaña — con paginación real
        // por status (2026-07-29), la fila debe desaparecer de la vista. Antes se
        // ocultaba sola vía filteredSolicitudes (filtro en memoria); ahora
        // this.solicitudes YA es la página filtrada que regresó el backend.
        this.solicitudes = this.solicitudes.filter(s => s._id !== updated._id);
      }
      this.reloadStats();
      // Bandeja general de solo lectura (pestaña aparte) — best-effort, mismo criterio
      // simple que anticipoGenerado$ más abajo: si está abierta, se refresca sola.
      if (this.mostrandoIdentificadasTodas && updated.status === 'identificada') {
        this.reloadIdentificadasTodas(this.identificadasTodasPagination.page);
      }

      // Si el modal de conciliación está abierto justo para ESTA solicitud y OTRA
      // sesión la resolvió mientras tanto, cerrarlo con aviso — sin esto, el usuario
      // podía dar clic en "Autorizar"/"Identificar" sobre una solicitud ya resuelta y
      // solo enterarse por el error genérico del guard del backend (identificar()/
      // rechazar(), status !== 'pendiente'). closeAuthModal() ya respeta authBusy (no
      // cierra a media acción propia en curso) — no se duplica esa guardia aquí.
      //
      // resueltoPorUserId !== mi propio id — fix 2026-07-28: emitToAll manda este
      // evento a TODOS los conectados, incluida la MISMA pestaña que acaba de
      // resolver la solicitud. El socket suele llegar antes que la respuesta HTTP
      // de authorizeSolicitud()/rejectFromAuthModal() (que recién ahí cierra el
      // modal) — sin este chequeo, un usuario veía "ya fue identificada por <su
      // propio nombre> mientras la tenías abierta" sobre SU PROPIA acción exitosa.
      // Una cancelación SIEMPRE viene de Kore (nunca de esta misma sesión de
      // Numo), así que ahí el chequeo no aplica — siempre se avisa.
      const resueltoPorOtro = updated.status === 'cancelada'
        ? true
        : updated.resueltoPorUserId !== this.auth.currentUser.id;
      if (this.showAuthModal && this.authTarget?._id === updated._id && updated.status !== 'pendiente' && resueltoPorOtro) {
        const accion = updated.status === 'identificada' ? 'identificada'
          : updated.status === 'cancelada' ? 'cancelada' : 'rechazada';
        const quienNombre = updated.status === 'cancelada' ? updated.canceladoPorNombre : updated.resueltoPorNombre;
        const quien = quienNombre ? ` por ${quienNombre}` : (updated.status === 'cancelada' ? ' desde Kore' : ' en otra sesión');
        this.toast.warning(`Esta solicitud ya fue ${accion}${quien} mientras la tenías abierta.`);
        this.closeAuthModal();
      }
    });

    // Tiempo real: Kore crea la solicitud con un POST directo a Numo — este evento
    // avisa a quien tenga la bandeja abierta sin que tenga que recargar a mano.
    // En "mis solicitudes" (rol tienda) se descarta la que no sea propia — mismo
    // criterio que el handler de arriba, emitToAll llega a todos los conectados.
    this.socketSvc.collectionRequestCreated$.pipe(takeUntil(this.destroy$)).subscribe(created => {
      if (!this.canReview && created.solicitanteUserId !== this.auth.currentUser.id) return;
      if (this.solicitudes.some(s => s._id === created._id)) return;
      // Una solicitud nueva siempre nace 'pendiente' — solo se agrega a la vista si
      // esa es la pestaña activa (con paginación real por status, this.solicitudes
      // ya es la página filtrada; no tiene sentido insertar una fila que no
      // corresponde al filtro actual).
      if (created.status === this.activeTab) {
        // Al FINAL, no al principio — la bandeja (list()) ordena más antigua primero
        // (2026-07-24); una solicitud recién creada es la más nueva, así que le toca
        // el último lugar de la cola, no saltarse a las que ya estaban esperando.
        this.solicitudes = [...this.solicitudes, created];
      }
      this.reloadStats();
    });

    // Si un admin le cambia el rol a este usuario mientras tiene la bandeja
    // abierta, AuthService actualiza this.auth (permissions) en caliente pero
    // NO navega si la ruta actual sigue siendo accesible (collections:read se
    // conserva incluso bajando a tienda) — así que sin esto, un usuario que
    // pasó de admin/contabilidad/cobranza a tienda seguiría viendo la bandeja
    // completa (list) hasta recargar la página. Se recalcula canReview y, si
    // cambió, se recarga con el endpoint que corresponde al rol nuevo.
    // Tiempo real: Kore avisa un anticipo generado por sobrepago (webhook
    // asíncrono) — si el tab "Anticipos" está abierto, se refresca solo, sin que
    // el usuario tenga que recargar a mano para verlo aparecer.
    this.socketSvc.anticipoGenerado$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      if (this.mostrandoAnticipos) this.reloadAnticipos(this.anticiposPagination.page);
    });

    this.socketSvc.roleUpdated$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      const canReviewNow = this.auth.hasPermission('collections:write');
      const soloIdentificadasNow = !canReviewNow && this.auth.hasPermission('collections:read:identificadas');
      if (canReviewNow === this.canReview && soloIdentificadasNow === this.soloIdentificadas) return;
      this.canReview = canReviewNow;
      this.soloIdentificadas = soloIdentificadasNow;
      // Si perdió el permiso, no puede quedarse viendo una pestaña a la que ya no
      // tiene acceso (GET / la rechaza para quien solo tiene collections:read).
      if (!this.soloIdentificadas) this.mostrandoIdentificadasTodas = false;
      this.reload();
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.revokeComprobanteUrl();
  }

  // ── Carga de datos ────────────────────────────────────────────────────────────

  // `page` por default 1: cualquier cambio de filtro (pestaña, búsqueda, fecha)
  // vuelve a la primera página — mantener la página vieja de un filtro distinto
  // no tiene sentido y puede pedir un `skip` mayor que el total de resultados.
  reload(page: number = 1): void {
    this.loading   = true;
    this.loadError = null;
    const params: CollectionRequestListParams = {
      page,
      limit:       this.pagination.limit,
      status:      this.activeTab,
      search:      this.searchTerm  || undefined,
      fechaInicio: this.fechaInicio || undefined,
      fechaFin:    this.fechaFin    || undefined,
    };
    // Dispara el fetch vía reloadTrigger$ (switchMap, ver ngOnInit) en vez de suscribirse
    // acá directo — así un cambio de pestaña/filtro rápido cancela el fetch anterior en
    // vez de arriesgarse a que llegue tarde y pise la vista con datos de otra pestaña.
    this.reloadTrigger$.next(params);
    this.reloadStats();
  }

  changePage(page: number): void {
    if (page < 1 || page > this.pagination.pages || page === this.pagination.page) return;
    this.reload(page);
  }

  // Conteos globales (no acotados a la pestaña/página actual) — ver comentario
  // en la declaración de statsData más arriba. best-effort: si falla, se quedan
  // los conteos de la última carga exitosa; no vale la pena bloquear la tabla
  // completa por esto.
  private reloadStats(): void {
    const stats$ = this.canReview ? this.svc.stats() : this.svc.statsMine();
    stats$.pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => this.statsData = res,
      error: () => {},
    });
  }

  onSearchChange(): void {
    this.search$.next(this.searchTerm);
  }

  clearSearch(): void {
    this.searchTerm = '';
    this.reload(1);
    // Sin este next(''), distinctUntilChanged() se queda con el ÚLTIMO término buscado como
    // "valor anterior" — si la siguiente búsqueda coincide exacto con esa, quedaría bloqueada
    // en silencio (mismo gap encontrado y corregido en el buscador global de Bancos).
    this.search$.next('');
  }

  /**
   * Arma (o re-arma) la suscripción del buscador de la bandeja. Mismo endurecimiento
   * aplicado hoy al buscador global de Bancos (banks.component.ts): esta suscripción solo
   * DISPARA `reload(1)` — no encadena la llamada HTTP con switchMap como Bancos, así que
   * `reload()` ya tiene su propio `error:` aislado y un fallo de red acá nunca la mataba. Se
   * blinda igual de todas formas, por consistencia y para cubrir cualquier error sincrónico
   * inesperado dentro del callback: si algo se escapa, se loguea a consola y se re-arma sola
   * en vez de quedar muda hasta recargar la página.
   */
  private _wireSearch(): void {
    this.search$.pipe(
      debounceTime(400),
      distinctUntilChanged(),
      takeUntil(this.destroy$),
    ).subscribe({
      next: () => {
        try {
          this.reload(1);
        } catch (err) {
          console.error('[CollectionRequestComponent] buscador: error sincrónico en reload()', err);
        }
      },
      error: (err) => {
        console.error('[CollectionRequestComponent] buscador: la suscripción murió, re-armando', err);
        this._wireSearch();
      },
    });
  }

  // Reporte Excel — solo solicitudes resueltas (Autorizadas/Rechazadas), nunca
  // pendientes, sin importar la pestaña activa (el botón vive en la barra de
  // filtros compartida). canReview ya distingue cobranza/contabilidad/admin
  // (bandeja completa) de tienda (solo lo propio) en el resto del componente —
  // mismo criterio aquí. Mismo patrón de descarga que exportExcel() en
  // banks.component.ts: blob → URL.createObjectURL → click en <a> temporal → revoke.
  descargarReporte(): void {
    if (this.generandoReporte) return;
    this.generandoReporte = true;
    const params = {
      search:      this.searchTerm  || undefined,
      fechaInicio: this.fechaInicio || undefined,
      fechaFin:    this.fechaFin    || undefined,
    };
    const fetch$ = this.canReview ? this.svc.report(params) : this.svc.reportMine(params);
    fetch$.pipe(takeUntil(this.destroy$)).subscribe({
      next: (blob) => {
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        const fecha = new Date().toISOString().slice(0, 10);
        a.href     = url;
        a.download = `${this.canReview ? 'Solicitudes-Cobro' : 'Mis-Solicitudes-Cobro'}-${fecha}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        this.generandoReporte = false;
      },
      error: () => {
        this.generandoReporte = false;
        this.toast.error('No se pudo generar el reporte.');
      },
    });
  }

  // ── Tabs y stats ────────────────────────────────────────────────────────────

  countByStatus(status: TabStatus): number {
    return this.statsData?.counts[status] ?? 0;
  }

  get identificadasHoyCount(): number {
    return this.statsData?.identificadasHoy ?? 0;
  }

  get rechazadasHoyCount(): number {
    return this.statsData?.rechazadasHoy ?? 0;
  }

  get montoPendienteTotal(): number {
    return this.statsData?.montoPendienteTotal ?? 0;
  }

  setTab(tab: TabStatus): void {
    this.mostrandoAnticipos = false;
    this.mostrandoIdentificadasTodas = false;
    this.activeTab = tab;
    this.reload(1);
  }

  // ── Tab "Anticipos" ───────────────────────────────────────────────────────────
  verAnticipos(): void {
    this.mostrandoIdentificadasTodas = false;
    this.mostrandoAnticipos = true;
    if (this.anticipos.length === 0 && !this.anticiposLoadError) this.reloadAnticipos(1);
  }

  reloadAnticipos(page: number = 1): void {
    this.anticiposLoading   = true;
    this.anticiposLoadError = null;
    this.svc.anticiposGenerados({ page, limit: this.anticiposPagination.limit })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.anticipos           = res.data || [];
          this.anticiposPagination = res.pagination;
          this.anticiposLoading    = false;
        },
        error: (err) => {
          this.anticiposLoadError = err?.error?.error || 'No se pudieron cargar los anticipos generados.';
          this.anticiposLoading   = false;
        },
      });
  }

  changePageAnticipos(page: number): void {
    if (page < 1 || page > this.anticiposPagination.pages || page === this.anticiposPagination.page) return;
    this.reloadAnticipos(page);
  }

  // ── Tab "Identificadas (todas)" (2026-09-22) ─────────────────────────────────
  verIdentificadasTodas(): void {
    this.mostrandoAnticipos = false;
    this.mostrandoIdentificadasTodas = true;
    if (this.identificadasTodas.length === 0 && !this.identificadasTodasLoadError) this.reloadIdentificadasTodas(1);
  }

  // GET / (bandeja general) — el backend fuerza status=identificada para este permiso
  // (ver _resolverAccesoSolicitud en collection-request.routes.js) sin importar qué se
  // pida acá; se manda igual por claridad de intención en el request.
  reloadIdentificadasTodas(page: number = 1): void {
    this.identificadasTodasLoading   = true;
    this.identificadasTodasLoadError = null;
    this.svc.list({ page, limit: this.identificadasTodasPagination.limit, status: 'identificada' })
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          this.identificadasTodas           = res.data || [];
          this.identificadasTodasPagination = res.pagination;
          this.identificadasTodasLoading    = false;
        },
        error: (err) => {
          this.identificadasTodasLoadError = err?.error?.error || 'No se pudieron cargar las solicitudes identificadas.';
          this.identificadasTodasLoading   = false;
        },
      });
  }

  changePageIdentificadasTodas(page: number): void {
    if (page < 1 || page > this.identificadasTodasPagination.pages || page === this.identificadasTodasPagination.page) return;
    this.reloadIdentificadasTodas(page);
  }

  // Acepta tanto el objeto poblado (backend real) como el string crudo (guard de
  // tipo — solicitudCobroId/bankMovementIds vienen sin poblar en documentos sin
  // correlación automática, o si el populate no encontró el ref).
  solicitudFolio(a: AnticipoGenerado): string | null {
    const s = a.solicitudCobroId;
    return s && typeof s === 'object' ? s.solicitudIdErp : null;
  }

  bankMovementsLabel(a: AnticipoGenerado): string {
    const movs = a.bankMovementIds || [];
    if (movs.length === 0) return '—';
    return movs
      .map(m => (typeof m === 'object' ? `${m.banco} ${m.fecha ? new Date(m.fecha).toLocaleDateString('es-MX', { timeZone: 'UTC' }) : ''}`.trim() : m))
      .join(', ');
  }

  // ── Helpers de presentación (derivan de cxcs[]/formasPago[], no hay columnas
  // planas de banco/cliente/folio en el backend — ver CollectionRequest.model.js) ─

  initials(name: string | null): string {
    const n = name || '—';
    return n.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
  }

  avatarColor(index: number): string {
    const palette = ['#3b82f6', '#0ea5a3', '#e0792b', '#d04a7a', '#8b5cf6', '#16a34a'];
    return palette[index % palette.length];
  }

  bancoLabel(s: CollectionRequest): string {
    const bancos = Array.from(new Set(s.formasPago.map(f => f.bancoDescripcion).filter((b): b is string => !!b)));
    return bancos.length ? bancos.join(', ') : '—';
  }

  private primerBanco(s: CollectionRequest): string | null {
    return s.formasPago.find(f => !!f.bancoDescripcion)?.bancoDescripcion ?? null;
  }

  formaPagoLabel(s: CollectionRequest): string {
    if (s.formasPago.length === 0) return '—';
    if (s.formasPago.length === 1) return s.formasPago[0].formaPagoDescripcion;
    return `Múltiple (${s.formasPago.length})`;
  }

  /** Suma de los importes por forma de pago — para el renglón "Total" del desglose en el modal de conciliación. */
  formasPagoTotal(s: CollectionRequest): number {
    return s.formasPago.reduce((acc, f) => acc + f.importe, 0);
  }

  folioLabel(s: CollectionRequest): string {
    if (s.cxcs.length === 0) return '—';
    if (s.cxcs.length === 1) {
      const c = s.cxcs[0];
      return c.serie && c.folioExterno ? `${c.serie}-${c.folioExterno}` : (c.folioExterno || c.erpId);
    }
    return `${s.cxcs.length} CxC`;
  }

  clienteLabel(s: CollectionRequest): string {
    const nombres = Array.from(new Set(s.cxcs.map(c => c.nombrePersona).filter((n): n is string => !!n)));
    if (nombres.length === 0) return '—';
    if (nombres.length === 1) return nombres[0];
    return `${nombres[0]} y ${nombres.length - 1} más`;
  }

  private formatMoney(n: number): string {
    return n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  }

  // Monto que aporta una CxC individual a la solicitud: en Modo 2 (varias CxC) es
  // `montoAsignado`; en una solicitud de una sola CxC ese campo viene null y el monto
  // completo es directamente `total`. Mismo criterio en cualquier lugar que liste CxC.
  montoCxc(c: CxCSolicitud): number {
    return c.montoAsignado ?? c.total ?? 0;
  }

  cxcFolio(c: CxCSolicitud): string {
    return c.serie && c.folioExterno ? `${c.serie}-${c.folioExterno}` : (c.folioExterno || c.erpId);
  }

  // Copia un identificador (solicitudIdErp, folio de CxC, etc.) al portapapeles con
  // feedback inmediato — pensado para que el usuario pueda pegarlo directo en Kore o en
  // una conversación de soporte al rastrear una solicitud.
  copyToClipboard(text: string | null | undefined, label = 'Identificador'): void {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(
      () => this.toast.success(`${label} copiado: ${text}`),
      () => this.toast.error('No se pudo copiar al portapapeles.'),
    );
  }

  // ── Comprobante ────────────────────────────────────────────────────────────────

  // Cuántos comprobantes tiene una solicitud, sin importar si son legacy
  // (Mongo, uno) o nuevos (Drive, uno o varios) — tieneComprobante ya viene
  // UNIFICADO desde el backend, así que basta con tomar el máximo entre ambos.
  numComprobantes(s: CollectionRequest): number {
    return Math.max(s.comprobantes?.length ?? 0, s.comprobante?.tieneComprobante ? 1 : 0);
  }

  // Mismo criterio de unificación que _comprobantesUnificados() en el backend
  // (collection-request.service.js): comprobantes[] (Drive, uno o varios) tiene
  // prioridad; comprobante (legacy Mongo, un solo archivo) es el fallback para
  // solicitudes viejas. mimetype ya viaja en la respuesta de list()/listMine() — no hace
  // falta abrir el comprobante para saber si es imagen o PDF.
  private _comprobanteMimetypes(s: CollectionRequest): string[] {
    if (s.comprobantes?.length > 0) return s.comprobantes.map(c => c.mimetype || '');
    if (s.comprobante?.tieneComprobante) return [s.comprobante.mimetype || ''];
    return [];
  }

  // Ícono del botón "Ver" según el formato — a pedido del usuario, para saber si es
  // imagen o PDF sin tener que abrirlo. Con formatos mixtos (ej. 1 PDF + 1 imagen en la
  // misma solicitud) se queda con el clip genérico — no hay un solo ícono honesto ahí.
  comprobanteFormatIcon(s: CollectionRequest): string {
    const tipos = this._comprobanteMimetypes(s);
    if (tipos.length === 0) return '📎';
    if (tipos.every(m => m.startsWith('image/'))) return '🖼️';
    if (tipos.every(m => m === 'application/pdf')) return '📄';
    return '📎';
  }

  // Texto del tooltip — nombra el/los formato(s) reales en vez de dejar que el usuario
  // adivine por el ícono solo.
  comprobanteFormatLabel(s: CollectionRequest): string {
    const nombre = (m: string) => m.startsWith('image/') ? 'Imagen' : m === 'application/pdf' ? 'PDF' : (m || 'archivo');
    const unicos = Array.from(new Set(this._comprobanteMimetypes(s).map(nombre)));
    return unicos.join(', ') || 'sin formato';
  }

  openComprobante(s: CollectionRequest, index: number = 0): void {
    const total = this.numComprobantes(s);
    if (total === 0) return;
    this.comprobanteTarget    = s;
    this.comprobanteTotal     = total;
    this.comprobanteIndex     = Math.min(Math.max(index, 0), total - 1);
    this.comprobanteZoomed    = false;
    this.showComprobanteModal = true;
    this._cargarComprobanteActual();
  }

  comprobanteAnterior(): void {
    if (this.comprobanteIndex <= 0) return;
    this.comprobanteIndex--;
    this.comprobanteZoomed = false;
    this._cargarComprobanteActual();
  }

  comprobanteSiguiente(): void {
    if (this.comprobanteIndex >= this.comprobanteTotal - 1) return;
    this.comprobanteIndex++;
    this.comprobanteZoomed = false;
    this._cargarComprobanteActual();
  }

  // Al acercar, centra el scroll en el punto donde se hizo clic — sin esto,
  // ampliar la imagen siempre deja visible la esquina superior izquierda,
  // sin importar qué parte del comprobante se quiso leer.
  toggleComprobanteZoom(event: MouseEvent): void {
    const img = event.target as HTMLImageElement;
    const zoomingIn = !this.comprobanteZoomed;
    if (zoomingIn) {
      const rect = img.getBoundingClientRect();
      this._comprobanteZoomFocus = {
        xFrac: (event.clientX - rect.left) / rect.width,
        yFrac: (event.clientY - rect.top) / rect.height,
      };
    }
    this.comprobanteZoomed = zoomingIn;
    if (zoomingIn) requestAnimationFrame(() => this._centrarZoomComprobante(img));
  }

  private _centrarZoomComprobante(img: HTMLImageElement): void {
    const container = img.parentElement;
    const focus = this._comprobanteZoomFocus;
    if (!container || !focus) return;
    // Se usa el tamaño YA renderizado (post-zoom), no naturalWidth/naturalHeight:
    // fotos de comprobante suelen traer rotación EXIF, y el tamaño que el
    // navegador muestra en pantalla no siempre coincide con naturalWidth/Height
    // en ese caso — leer el rect real evita ese desfase.
    const containerRect = container.getBoundingClientRect();
    const imgRect = img.getBoundingClientRect();
    const clickX = imgRect.left - containerRect.left + container.scrollLeft + focus.xFrac * imgRect.width;
    const clickY = imgRect.top  - containerRect.top  + container.scrollTop  + focus.yFrac * imgRect.height;
    container.scrollLeft = Math.max(0, clickX - container.clientWidth  / 2);
    container.scrollTop  = Math.max(0, clickY - container.clientHeight / 2);
  }

  private _cargarComprobanteActual(): void {
    const s = this.comprobanteTarget;
    if (!s) return;
    this.comprobanteLoading  = true;
    this.comprobanteMimetype = s.comprobantes?.[this.comprobanteIndex]?.mimetype ?? s.comprobante?.mimetype ?? null;

    this.svc.getComprobanteBlob(s._id, this.comprobanteIndex).pipe(takeUntil(this.destroy$)).subscribe({
      next: (blob) => {
        this.revokeComprobanteUrl();
        this.comprobanteRawUrl = URL.createObjectURL(blob);
        // <iframe [src]> exige un SafeResourceUrl explícito — Angular lo rechaza
        // en runtime si se le pasa la blob URL cruda (contexto "resource URL").
        // "#navpanes=0" es un parámetro de apertura de PDF estándar (Adobe Open
        // Parameters, respetado por el visor nativo de Chrome/Edge) que oculta SOLO
        // el panel lateral de miniaturas — el toolbar (zoom, imprimir, descargar,
        // rotar) queda intacto. Se agrega nada más a la URL que ve el iframe;
        // comprobanteRawUrl se mantiene sin el fragmento porque es el que usa
        // revokeComprobanteUrl() para liberar el blob.
        const urlParaVisor = this.comprobanteMimetype === 'application/pdf'
          ? `${this.comprobanteRawUrl}#navpanes=0`
          : this.comprobanteRawUrl;
        this.comprobanteUrl = this.sanitizer.bypassSecurityTrustResourceUrl(urlParaVisor);
        this.comprobanteLoading = false;
      },
      error: () => {
        this.comprobanteLoading = false;
        this.toast.error('No se pudo cargar el comprobante.');
      },
    });
  }

  closeComprobanteModal(): void {
    this.showComprobanteModal = false;
    this.comprobanteTarget    = null;
    this.revokeComprobanteUrl();
  }

  private revokeComprobanteUrl(): void {
    if (this.comprobanteRawUrl) URL.revokeObjectURL(this.comprobanteRawUrl);
    this.comprobanteRawUrl = null;
    this.comprobanteUrl = null;
  }

  // ── Modal de conciliación ───────────────────────────────────────────────────

  // Banco/rango "de fábrica" para la búsqueda confiable de banco+fecha — banco
  // de la solicitud (si es uno de los activos, si no el primero de la lista;
  // Kore pudo mandarlo mal, por eso es editable) y una ventana amplia y
  // asimétrica alrededor de cuándo se creó la solicitud (NO ±5 días). Se usa
  // al abrir el modal, y también para reponer el terreno si el OCR corrió
  // primero y no encontró nada — no hay que confiar en un banco/fecha que el
  // OCR haya extraído mal para la búsqueda de respaldo.
  private resetBusquedaDefaults(s: CollectionRequest): void {
    const bancoSolicitud  = this.primerBanco(s);
    this.manualBanco      = bancoSolicitud && this.bancosDisponibles.includes(bancoSolicitud)
      ? bancoSolicitud : this.bancosDisponibles[0];
    const base            = new Date(s.createdAt);
    this.manualFechaDesde = new Date(base.getTime() - AUTO_SEARCH_DIAS_ANTES   * 86400000).toISOString().slice(0, 10);
    this.manualFechaHasta = new Date(base.getTime() + AUTO_SEARCH_DIAS_DESPUES * 86400000).toISOString().slice(0, 10);
    this.manualSearchTerm = '';
  }

  openAuthModal(s: CollectionRequest): void {
    this.authTarget      = s;
    this.matchedMovement = null;
    this.showBankInline  = false;
    this.showCxcDetail   = false;
    this.showFpDetail    = false;
    this.bankMovements   = [];
    this.ocrResultados   = [];
    this.ocrAnalyzing    = false;
    this.splitMode              = false;
    this.asignaciones           = new Map<string, string>();
    this.extraSlotsPerFormaPago = new Map<string, number>();

    this.resetBusquedaDefaults(s);
    this.showAuthModal = true;

    // Si la solicitud trae comprobante, el OCR entra primero — suele ser más
    // preciso que el auto-match por banco/fecha (usa la fecha/monto reales del
    // comprobante, no la fecha en que Kore avisó la solicitud). Si no hay
    // comprobante, o el análisis falla, se cae al auto-match de siempre.
    if (this.numComprobantes(s) > 0) {
      this.analizarComprobante();
    } else {
      this.runAutoSearch();
    }
  }

  closeAuthModal(): void {
    if (this.authBusy) return;
    this.showAuthModal = false;
    this.authTarget     = null;
  }

  // Puerto exacto de _esFormaBancaria()/_norm() en cobro-panel.component.ts —
  // NO se basa en si la forma trae banco seleccionado (bancoKoreId): "depósito
  // en efectivo" normalmente no exige elegir banco y aun así cuenta como
  // bancaria. Se basa en el TEXTO de la descripción: transferencia, cheque o
  // depósito en efectivo cuentan como bancaria; efectivo de caja, tarjeta,
  // compensación, etc. no, aunque sí liquiden la CxC — mismo criterio que usa
  // el backend al calcular erpLinks[].saldoPagado (ver esFormaBancaria en
  // collection-request-erp-links.js).
  private esFormaBancaria(f: { formaPagoDescripcion: string }): boolean {
    const desc = f.formaPagoDescripcion || '';
    if (/transferencia/i.test(desc)) return true;
    if (/cheque/i.test(desc)) return true;
    const norm = desc.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    return /deposito.*efectivo/.test(norm);
  }

  // Suma solo las formas de pago bancarias (transferencia/cheque/depósito en
  // efectivo) — cuando el banco registra esa porción como su PROPIO depósito
  // separado del resto (efectivo de caja, tarjeta, etc.).
  private montoBancario(s: CollectionRequest): number {
    return s.formasPago
      .filter(f => this.esFormaBancaria(f))
      .reduce((acc, f) => acc + f.importe, 0);
  }

  // Clasifica por qué un movimiento cuenta como candidato válido para la
  // BÚSQUEDA (a diferencia del auto-match automático — eliminado, ver
  // askAuthorize/identifyMovement/relateMovement: siempre requiere que un
  // humano confirme con "Autorizar e identificar"):
  //  - 'bancario'/'total': su depósito coincide con la porción bancaria de la
  //    solicitud o con el monto TOTAL.
  //  - 'ocr': coincide con lo que el OCR leyó de ALGUNO de los comprobantes —
  //    evidencia directa de lo realmente transferido, aunque no calce con el
  //    total de ESTA solicitud (un comprobante puede cubrir varias solicitudes,
  //    o solo una parte de esta si hay varios comprobantes/depósitos).
  //
  // NO se incluye un caso "excedente" (depósito mayor a lo solicitado, ej.
  // cliente deja saldo a propósito para futuras CxC) — se probó y se revirtió:
  // sin ninguna corroboración (comprobante/referencia), "cualquier depósito
  // mayor" hace match contra depósitos de OTRAS transacciones sin relación
  // (caso real: solicitud de $3,703.64 emparejada con un depósito ajeno de
  // $4,336.00). Ese caso de negocio sigue sin resolver — si se retoma, un
  // humano siempre puede usar "Relacionar" manualmente sobre cualquier
  // movimiento de la lista, con o sin este método.
  private matchKind(m: any, s: CollectionRequest): 'bancario' | 'total' | 'ocr' | null {
    const deposito = m.deposito ?? 0;
    const bancario = this.montoBancario(s);

    // Bug real 2026-07-31 (ver esMatchComprobante): la tolerancia era < 1 (casi un peso
    // completo) en las 3 comparaciones — un depósito a centavos de diferencia del monto
    // real contaba como "match exacto", agrupando montos genuinamente distintos como
    // "ambiguo". < 0.01 compara al centavo, con margen solo para el punto flotante de JS.
    if (Math.abs(deposito - bancario) < 0.01) return 'bancario';
    if (Math.abs(deposito - s.monto) < 0.01) return 'total';
    if (this.ocrResultados.some(r => r.extracted.monto != null && Math.abs(deposito - r.extracted.monto) < 0.01)) return 'ocr';
    return null;
  }

  private esMatchExacto(m: any, s: CollectionRequest): boolean {
    return this.matchKind(m, s) !== null;
  }

  // Coincidencia exclusiva del análisis por comprobante: el depósito debe coincidir con
  // el monto que el OCR extrajo de ESE comprobante específico — a diferencia de
  // matchKind()/esMatchExacto(), aquí NUNCA se compara contra el monto bancario/total de
  // toda la solicitud, porque un comprobante puede cubrir solo una parte de lo
  // solicitado (varios depósitos distintos) y comparar contra el total daría falsos
  // positivos (ver hallazgo 2026-07-09: la "sugerencia" salía del monto solicitado, no
  // de lo que decía la imagen del comprobante).
  private esMatchComprobante(m: any): boolean {
    const resultado = this.ocrResultados[m._comprobanteIndex];
    const monto = resultado?.extracted?.monto;
    if (monto == null) return false;
    // Bug real 2026-07-31: la tolerancia era < 1 (casi un peso completo) — un depósito
    // a 61 centavos de diferencia del monto leído del comprobante contaba como "match
    // exacto" (caso real: comprobante $1,490.88 vs depósito $1,490.27), metiendo ambos
    // en el mismo grupo de "ambiguo" aunque solo uno fuera realmente el mismo importe.
    // < 0.01 compara al centavo — el único margen que queda es para el error de punto
    // flotante de JS (0.1+0.2 !== 0.3), nunca para tratar montos distintos como iguales.
    return Math.abs((m.deposito ?? 0) - monto) < 0.01;
  }

  // Puede haber varios depósitos con el mismo importe (ej. 3 depósitos de
  // $10,000 el mismo día) — auto-seleccionar a ciegas el primero que cumpla el
  // criterio arriesgaría vincular la CxC al movimiento equivocado. Cuando hay
  // más de un candidato, NINGUNO se auto-selecciona: se marca 'ambiguo' y el
  // usuario elige a mano con "Relacionar" (banco/fecha/referencia como
  // desempate). Con exactamente 1 candidato, ese sí se auto-selecciona.
  private unicoCandidato(candidatos: any[]): any | 'ambiguo' | null {
    if (candidatos.length === 1) return candidatos[0];
    if (candidatos.length > 1)  return 'ambiguo';
    return null;
  }

  // Colapsa candidatos repetidos que apuntan al MISMO BankMovement (mismo
  // `_id`) — pasa cuando dos comprobantes distintos de la misma solicitud (ej.
  // una parte transferencia + otra cheque, con el mismo comprobante adjunto
  // para ambas) extraen exactamente el mismo monto/fecha y por lo tanto
  // sugieren el mismo depósito dos veces. Se conserva UNA fila por movimiento,
  // con el mejor score/nivel OCR entre los duplicados, y se juntan los índices
  // de TODOS los comprobantes que lo sugirieron en `_comprobanteIndices` (para
  // mostrar "comprobante #1, #2" en vez de una fila por cada uno). `_comprobanteIndex`
  // (singular) se conserva apuntando al de mejor score — esMatchComprobante()
  // sigue usándolo tal cual.
  private _dedupeBankMovements(movimientos: any[]): any[] {
    const porId = new Map<string, any>();
    for (const m of movimientos) {
      const existente = porId.get(m._id);
      if (!existente) {
        porId.set(m._id, { ...m, _comprobanteIndices: [m._comprobanteIndex] });
        continue;
      }
      existente._comprobanteIndices.push(m._comprobanteIndex);
      if ((m._ocrScore ?? -1) > (existente._ocrScore ?? -1)) {
        existente._ocrScore        = m._ocrScore;
        existente._ocrNivel        = m._ocrNivel;
        existente._ocrReasons      = m._ocrReasons;
        existente._comprobanteIndex = m._comprobanteIndex;
      }
    }
    return Array.from(porId.values());
  }

  // "1" o "1, 2" — usado por el badge de comprobante en el template.
  comprobanteIndicesLabel(m: any): string {
    const indices: number[] = m._comprobanteIndices ?? [m._comprobanteIndex];
    return indices.filter(i => i != null).map(i => i + 1).join(', ');
  }

  // Cuando el auto-match no encuentra nada, no tiene mucho sentido repetir la
  // misma búsqueda automática — se abre el panel de búsqueda manual (banco y
  // fechas editables, ya precargados con lo que se intentó).
  openManualSearch(): void {
    this.showBankInline = true;
  }

  // ── Reparto entre varios depósitos ──────────────────────────────────────────

  // Solo tiene sentido repartir si hay más de una forma de pago que asignar, O
  // (2026-08-27, caso real confirmado contra Kore) si hay 1 sola forma de pago
  // pero 2+ comprobantes adjuntos — el cliente pagó ese único monto con 2
  // depósitos bancarios separados y Kore no lo modela como 2 formasPago. Con 1
  // forma de pago y 1 comprobante, "repartir" es exactamente lo mismo que el
  // camino feliz de siempre (authStage 'match'/'ambiguous').
  get canSplit(): boolean {
    const nFormas = this.authTarget?.formasPago?.length ?? 0;
    if (nFormas > 1) return true;
    return nFormas === 1 && (this.authTarget?.comprobantes?.length ?? 0) > 1;
  }

  // Puerto de esFormaBancaria() de collection-request-erp-links.js (backend):
  // transferencia, cheque y depósito en efectivo tienen un depósito bancario
  // real que hay que referenciar; efectivo de caja, saldo a favor, etc., no.
  // Las formas no bancarias se omiten del reparto — el backend también las
  // exime del guard todo-o-nada (ver resolverAsignaciones.js).
  private static _esFormaBancaria(f: FormaPagoSolicitud): boolean {
    const desc = f.formaPagoDescripcion ?? '';
    if (/transferencia/i.test(desc)) return true;
    if (/cheque/i.test(desc)) return true;
    const norm = desc.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return /deposito.*efectivo/i.test(norm);
  }

  // Slots a asignar en el modo reparto — cada uno con su propia clave para el
  // Map `asignaciones`. Con 2+ formasPago: 1 slot base por forma BANCARIA más
  // los extra que el usuario añadió (addExtraSlotParaFormaPago); formas no
  // bancarias (efectivo de caja, saldo a favor) se omiten completamente. Con
  // 1 sola forma de pago y 2+ comprobantes: 1 slot por comprobante, todos
  // apuntando a la MISMA forma de pago — clave compuesta `formaPagoDocId::N`
  // (buildIdentificarPayload recorta el sufijo; el backend recibe el mismo
  // formaPagoDocId repetido, acumulando un movId por depósito).
  get splitSlots(): { key: string; formaPago: FormaPagoSolicitud; label: string; importe: number | null }[] {
    const formasPago = this.authTarget?.formasPago ?? [];
    if (formasPago.length > 1) {
      // Con 2+ formasPago: 1 slot base por forma BANCARIA + slots extra si el
      // usuario agregó más (addExtraSlotParaFormaPago). Formas no bancarias
      // (efectivo de caja, etc.) se omiten — no tienen depósito real.
      // Al agregar el primer slot extra la clave cambia de docId plano →
      // docId::0, docId::1… para que buildIdentificarPayload pueda acumular
      // múltiples movIds bajo el mismo formaPagoDocId en el backend.
      const slots: { key: string; formaPago: FormaPagoSolicitud; label: string; importe: number | null }[] = [];
      for (const f of formasPago) {
        if (!CollectionRequestComponent._esFormaBancaria(f)) continue;
        const extras = this.extraSlotsPerFormaPago.get(f._id) ?? 0;
        if (extras === 0) {
          slots.push({ key: f._id, formaPago: f, label: f.formaPagoDescripcion, importe: f.importe });
        } else {
          for (let i = 0; i <= extras; i++) {
            slots.push({
              key:       `${f._id}::${i}`,
              formaPago:  f,
              label:     `${f.formaPagoDescripcion} — depósito #${i + 1}`,
              importe:   i === 0 ? f.importe : null,
            });
          }
        }
      }
      return slots;
    }
    const f = formasPago[0];
    if (!f) return [];
    const n = Math.max(this.authTarget?.comprobantes?.length ?? 0, 2);
    return Array.from({ length: n }, (_, i) => ({
      key: `${f._id}::${i}`, formaPago: f, label: `${f.formaPagoDescripcion} — comprobante #${i + 1}`, importe: null,
    }));
  }

  // Bug real reportado por el usuario: los slots del reparto parpadeaban
  // constantemente, dificultando seleccionar el depósito. Causa: splitSlots es
  // un getter que arma un array (y objetos) NUEVOS en cada ciclo de detección
  // de cambios — sin trackBy, *ngFor los compara por identidad y destruye/
  // reconstruye el DOM de cada slot en cada CD, aunque el contenido no haya
  // cambiado. `key` (formaPagoDocId, o formaPagoDocId::N en el caso de varios
  // comprobantes) ya es estable entre renders — sirve tal cual de identidad.
  trackBySlotKey(_index: number, slot: { key: string }): string {
    return slot.key;
  }

  // Prende/apaga el modo reparto. Al apagarlo, se repone el authStage que
  // corresponde según lo que ya se tenía (match/ambiguous/notfound) — el
  // reparto es una desviación opt-in del flujo normal, no lo reemplaza.
  toggleSplitMode(): void {
    this.splitMode              = !this.splitMode;
    this.asignaciones           = new Map<string, string>();
    this.extraSlotsPerFormaPago = new Map<string, number>();
    if (this.splitMode) {
      this.authStage = 'split';
    } else {
      this.authStage = this.matchedMovement ? 'match' : (this.bankMovements.length > 0 ? 'ambiguous' : 'notfound');
    }
  }

  // Agrega un slot de depósito extra para una forma de pago bancaria en modo
  // multi-formasPago (caso real: TRANSFERENCIA + EFECTIVO con 3 comprobantes →
  // Kore exige 3 "Aut" values; el backend ya acumula los folios en autJuntos).
  //
  // Al pasar de 1 slot (key=docId) a 2+ (keys=docId::0, docId::1…), el slot
  // base cambia de clave: se migra cualquier asignación ya existente de la
  // clave plana a la sufijada ::0 para no perderla.
  addExtraSlotParaFormaPago(formaPagoDocId: string): void {
    const current = this.extraSlotsPerFormaPago.get(formaPagoDocId) ?? 0;
    if (current === 0) {
      const existing = this.asignaciones.get(formaPagoDocId);
      if (existing) {
        const next = new Map(this.asignaciones);
        next.delete(formaPagoDocId);
        next.set(`${formaPagoDocId}::0`, existing);
        this.asignaciones = next;
      }
    }
    const next = new Map(this.extraSlotsPerFormaPago);
    next.set(formaPagoDocId, current + 1);
    this.extraSlotsPerFormaPago = next;
  }

  // ¿El slot en `slotIndex` es el último de su forma de pago en splitSlots?
  // Usado en el template para mostrar "+ Agregar depósito" solo en el slot
  // final de cada forma bancaria (no en los intermedios).
  esUltimoSlotDeSuFormaPago(slotIndex: number): boolean {
    const slots = this.splitSlots;
    if (slotIndex >= slots.length - 1) return true;
    return slots[slotIndex].formaPago._id !== slots[slotIndex + 1].formaPago._id;
  }

  // Asigna (o quita, con movId === '') el movimiento elegido para un slot del
  // reparto — mismo movId puede repetirse en varios slots (depósito
  // compartido, ver calcularReconciliacion en el backend). Nueva instancia del
  // Map para que Angular detecte el cambio (mismo patrón que
  // `this.solicitudes = [...this.solicitudes]` en el resto del componente).
  asignarFormaPago(slotKey: string, movId: string): void {
    if (!movId) {
      this.asignaciones.delete(slotKey);
    } else {
      this.asignaciones.set(slotKey, movId);
    }
    this.asignaciones = new Map(this.asignaciones);
  }

  // Ancho mínimo del panel flotante de "Asignar a…" — el trigger (.sc-split-select/
  // .sc-rel-btn) suele ser una tarjeta angosta de la lista de reparto, y heredar
  // ese ancho exacto (rect.width) dejaba el concepto del movimiento cortado letra
  // por letra en varias líneas (bug real reportado con captura, panel ilegible).
  // Clampeado contra window.innerWidth para no salirse de la pantalla si el
  // trigger está pegado al borde derecho.
  private static readonly SPLIT_DROPDOWN_MIN_WIDTH = 320;

  private _splitDropdownPos(rect: DOMRect): { top: number; left: number; width: number } {
    const width = Math.max(rect.width, CollectionRequestComponent.SPLIT_DROPDOWN_MIN_WIDTH);
    const left  = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    return { top: rect.bottom + 4, left, width };
  }

  // Abre/cierra el combobox de "Asignar a…" de UN slot del reparto — mismo
  // patrón que toggleFpRowDetail (stopPropagation + posición desde el botón),
  // pero guardando la clave del slot en vez de la solicitud completa.
  toggleSplitAssign(slotKey: string, event: Event): void {
    event.stopPropagation();
    if (this.splitAssignOpenFor === slotKey) {
      this.splitAssignOpenFor = null;
      this.splitAssignPos = null;
    } else {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.splitAssignPos = this._splitDropdownPos(rect);
      this.splitAssignOpenFor = slotKey;
    }
  }

  // Bloqueado a propósito (decisión revertida por el usuario — antes solo
  // avisaba): si el movimiento ya está asignado a OTRO slot, no se permite
  // elegirlo de nuevo. El botón de la opción ya queda disabled en el template
  // (ver otroSlotConEsteMovimiento), este early return es la segunda barrera
  // real (por si el disabled del DOM se saltea con un click programático/test).
  selectSplitAssign(slotKey: string, movId: string): void {
    if (this.otroSlotConEsteMovimiento(movId, slotKey)) return;
    this.asignarFormaPago(slotKey, movId);
    this.splitAssignOpenFor = null;
    this.splitAssignPos = null;
  }

  // Bug real reportado por el usuario: el panel de "Asignar a…" (position:fixed,
  // calculado UNA sola vez al abrir) quedaba "congelado" en su lugar mientras
  // el usuario hacía scroll dentro de .modal-body — se desprendía visualmente
  // de su botón trigger. Se cierra en vez de reposicionar (mismo criterio ya
  // usado por onDocumentClick para el resto de los popovers de este archivo:
  // más simple que recalcular la posición en cada evento de scroll).
  closeSplitAssign(): void {
    this.splitAssignOpenFor = null;
    this.splitAssignPos = null;
    this.manualRelateOpenFor = null;
    this.manualRelatePos = null;
  }

  // 2026-08-31: usada para BLOQUEAR (decisión explícita del usuario, revierte
  // el aviso-no-bloqueante anterior) — si el movimiento que se está por elegir
  // ya está asignado a OTRO slot, devuelve el label de ESE slot (se muestra
  // como motivo + deshabilita la opción en el template); null si no hay
  // conflicto. Nota: `asignarFormaPago()` en sí sigue sin validar esto — el
  // bloqueo es solo en la INTERACCIÓN de este panel (selectSplitAssign), no
  // una invariante de datos; un estado ya guardado con el mismo movId en 2
  // slots (no debería darse en la práctica) no se toca ni se rompe por esto.
  otroSlotConEsteMovimiento(movId: string, slotKeyActual: string): string | null {
    for (const [slotKey, id] of this.asignaciones) {
      if (id === movId && slotKey !== slotKeyActual) {
        return this.splitSlots.find(s => s.key === slotKey)?.label ?? null;
      }
    }
    return null;
  }

  getAssignedMovement(slotKey: string): any | null {
    const movId = this.asignaciones.get(slotKey);
    return movId ? (this.bankMovements.find(m => m._id === movId) ?? null) : null;
  }

  // 2026-09-01 (pedido del usuario, ver también comprobanteIndexParaSlot): antes
  // de que el usuario asigne nada, ¿se puede saber igual qué comprobante es de
  // CUÁL forma de pago? Sí, por el MONTO — cada formaPago trae su propio
  // `importe` (lo que el ERP dice que se pagó con esa forma) y cada comprobante
  // trae su propio `extracted.monto` (lo que el OCR leyó de esa imagen); si
  // exactamente UN comprobante matchea el importe de ESTA forma de pago (y ese
  // mismo comprobante no matchea TAMBIÉN el importe de otra — importes
  // repetidos entre formasPago), es una correlación real, no una posición.
  // 0 matches (el OCR no leyó nada usable) o 2+ matches (ambiguo) → null, sin
  // adivinar — el llamador cae al criterio de la asignación ya confirmada.
  private comprobanteIndexPorMonto(t: CollectionRequest, formaPago: FormaPagoSolicitud): number | null {
    if (!this.ocrResultados?.length) return null;
    const propios = this.ocrResultados.filter(r =>
      r.extracted?.monto != null && Math.abs(r.extracted.monto - formaPago.importe) < 0.01);
    if (propios.length !== 1) return null;
    const monto = propios[0].extracted.monto as number;
    const otraFormaPagoTambienMatchea = t.formasPago.some(f =>
      f._id !== formaPago._id && Math.abs(monto - f.importe) < 0.01);
    return otraFormaPagoTambienMatchea ? null : propios[0].comprobanteIndex;
  }

  // 2026-09-01 (caso real: Cheque $728.12 matcheó por monto contra el comprobante
  // #0, pero Transferencia $55.00 no matchea con NINGÚN comprobante por monto —
  // el depósito real que la cubre no es por ese importe exacto, ej. cubre varias
  // CxC juntas). Paso 3 de comprobantesPorFormaPago(): si tras (1) monto y (2)
  // asignación queda EXACTAMENTE 1 forma de pago sin resolver y EXACTAMENTE 1
  // comprobante sin usar por ninguna otra — y hay tantos comprobantes como
  // formasPago — no puede ser otro: es deducción por eliminación, no una
  // posición adivinada (a diferencia del intento fallido del 09-01 con caso
  // Kore invertido, acá TODOS los demás ya están confirmados por evidencia
  // real antes de concluir el último).
  //
  // Se resuelven TODAS las formasPago juntas (no una por una) porque la
  // eliminación necesita saber qué comprobantes ya quedaron usados por las
  // demás antes de poder concluir cuál es el único que sobra.
  private comprobantesPorFormaPago(t: CollectionRequest): Map<string, number> {
    const resultado = new Map<string, number>();

    for (const f of t.formasPago) {
      const idx = this.comprobanteIndexPorMonto(t, f);
      if (idx != null) resultado.set(f._id, idx);
    }
    for (const f of t.formasPago) {
      if (resultado.has(f._id)) continue;
      // slotKey = f._id (sin extras) o f._id::0 (con extras, ver addExtraSlotParaFormaPago)
      const m = this.getAssignedMovement(f._id) ?? this.getAssignedMovement(`${f._id}::0`);
      const idx: number | null = m ? (m._comprobanteIndices?.[0] ?? m._comprobanteIndex ?? null) : null;
      if (idx != null) resultado.set(f._id, idx);
    }
    const totalComprobantes = t.comprobantes?.length ?? 0;
    if (totalComprobantes === t.formasPago.length) {
      const sinResolver = t.formasPago.filter(f => !resultado.has(f._id));
      if (sinResolver.length === 1) {
        const usados = new Set(resultado.values());
        const libres = Array.from({ length: totalComprobantes }, (_, i) => i).filter(i => !usados.has(i));
        if (libres.length === 1) resultado.set(sinResolver[0]._id, libres[0]);
      }
    }
    return resultado;
  }

  // 2026-09-01: con 1 sola forma de pago, el índice del slot YA es el índice
  // real del comprobante (splitSlots arma un slot por comprobante, ver ese
  // getter) — no hace falta nada más. Con 2+ formasPago no hay ningún campo en
  // el modelo que ligue un comprobante a una forma de pago (confirmado: un
  // caso real de Kore llegó con el orden de comprobantes invertido respecto a
  // formasPago), así que NO se puede usar el índice del slot ahí — se delega en
  // comprobantesPorFormaPago() (monto OCR → asignación confirmada → eliminación).
  comprobanteIndexParaSlot(t: CollectionRequest, slotKey: string, slotIndex: number): number | null {
    if (t.formasPago.length === 1) {
      return t.comprobantes?.[slotIndex] ? slotIndex : null;
    }
    const idx = this.comprobantesPorFormaPago(t).get(slotKey);
    return (idx != null && t.comprobantes?.[idx]) ? idx : null;
  }

  // 2026-09-01 (pedido del usuario: "hacé algo similar en los select para
  // relacionar los depósitos") — mismo criterio que comprobanteIndexParaSlot,
  // aplicado ahora al ORDEN del dropdown "Asignar a…": los movimientos que
  // vinieron del comprobante que le corresponde a ESTA forma de pago (por
  // monto OCR, por asignación ya confirmada, o por eliminación) aparecen
  // primero — el resto sigue disponible abajo, en su orden normal. Es solo
  // ORDEN/AGRUPACIÓN, nunca oculta candidatos: el usuario sigue viendo TODOS,
  // la decisión final sigue siendo suya.
  bankMovementsParaSlot(slotKey: string): { propios: any[]; resto: any[] } {
    if (!this.authTarget) return { propios: [], resto: this.bankMovements };
    const slotIndex = this.splitSlots.findIndex(s => s.key === slotKey);
    const idx = this.comprobanteIndexParaSlot(this.authTarget, slotKey, slotIndex);
    if (idx == null) return { propios: [], resto: this.bankMovements };
    const esPropio = (m: any) => (m._comprobanteIndices ?? [m._comprobanteIndex]).includes(idx);
    return {
      propios: this.bankMovements.filter(esPropio),
      resto:   this.bankMovements.filter(m => !esPropio(m)),
    };
  }

  // Espejo del guard "todo o nada" del backend (resolverAsignaciones) — el botón
  // de autorizar en modo reparto se deshabilita hasta que TODOS los slots
  // tengan un movimiento asignado.
  asignacionesCompletas(): boolean {
    if (!this.authTarget) return false;
    return this.splitSlots.every(s => this.asignaciones.has(s.key));
  }

  formasPagoSinAsignar(): number {
    if (!this.authTarget) return 0;
    return this.splitSlots.filter(s => !this.asignaciones.has(s.key)).length;
  }

  // Suma del monto depositado ya asignado en el reparto — un mismo movimiento
  // asignado a 2+ slots cuenta UNA sola vez (mismo criterio que el backend: un
  // depósito compartido no se duplica). Extraído de splitCoverageLabel() para
  // reusarlo también en splitDiferencia() sin duplicar el dedup.
  private montoDepositadoAsignado(): number {
    if (!this.authTarget) return 0;
    const vistos = new Set<string>();
    let total = 0;
    for (const movId of this.asignaciones.values()) {
      if (vistos.has(movId)) continue;
      vistos.add(movId);
      const mov = this.bankMovements.find(m => m._id === movId);
      if (mov) total += mov.deposito ?? 0;
    }
    return total;
  }

  // Diferencia explícita del match simple (1 depósito ↔ la solicitud) — 2026-11-24,
  // extraído del template a propósito: la resta inline no se podía testear sin
  // introducir TestBed por primera vez en este archivo (ver spec, suites existentes
  // instancian la clase a mano). Mismo criterio que splitDiferencia(): positiva =
  // depósito de más, negativa = depósito de menos, 0 sin authTarget.
  // Fix real 2026-12-02 (caso real: $115,313.28 Transferencia en 3 comprobantes +
  // $2,800.01 Efectivo, solicitud $118,113.29) — comparaba el depósito bancario contra
  // `authTarget.monto` COMPLETO, que incluye formas NO bancarias (Efectivo, Tarjeta, etc.).
  // Esas nunca van a aparecer en ningún depósito del banco, así que la comparación correcta
  // es contra `montoBancario()` (solo Transferencia/Cheque/Depósito en efectivo) — con una
  // sola forma de pago bancaria (el caso común) da exactamente lo mismo que antes.
  diferenciaMatch(m: any): number {
    return this.authTarget ? (m.deposito ?? 0) - this.montoBancario(this.authTarget) : 0;
  }

  // Preview LOCAL de "Cubre $X de $Y" mientras se arma el reparto — el backend
  // vuelve a calcular esto con calcularReconciliacion() al confirmar (fuente de
  // verdad); esta copia solo evita mandar la asignación a ciegas para ver el
  // avance.
  splitCoverageLabel(): string {
    if (!this.authTarget) return '';
    return `Cubre ${this.formatMoney(this.montoDepositadoAsignado())} de ${this.formatMoney(this.montoBancario(this.authTarget))}`;
  }

  // Diferencia explícita del reparto (positiva = sobra, negativa = falta) —
  // 2026-11-24, pedido explícito del usuario: ver de un vistazo si el reparto
  // arma exactamente el monto de la solicitud, no solo la frase de cobertura.
  // Mismo fix 2026-12-02 que diferenciaMatch(): contra montoBancario(), no monto total.
  splitDiferencia(): number {
    if (!this.authTarget) return 0;
    return this.montoDepositadoAsignado() - this.montoBancario(this.authTarget);
  }

  // Diferencia vigente sin importar en qué stage estemos — 0 cuando no aplica
  // (sin depósito confirmado todavía, ej. 'searching'/'notfound'/'ambiguous', o
  // reparto incompleto) o cuando cuadra exacto (mismo criterio de "sin ruido").
  // 2026-11-24 (pedido explícito del usuario): se muestra UNA sola vez por
  // solicitud en el bloque de OCR, no duplicada por stage.
  diferenciaActual(): number {
    if (this.authStage === 'match' && this.matchedMovement) {
      return this.diferenciaMatch(this.matchedMovement);
    }
    if (this.authStage === 'split' && this.asignacionesCompletas()) {
      return this.splitDiferencia();
    }
    return 0;
  }

  // 2026-12-02 (pedido explícito del usuario, tras probar en producción): "Sobran $X"/
  // "Faltan $X" no decía de qué lado estaba la diferencia (¿el depósito es mayor, o las
  // CxC suman más?) — la frase ahora ancla "el depósito" como sujeto explícito, sin
  // depender de que el usuario infiera la dirección de la palabra sola.
  diferenciaActualLabel(): string | null {
    const dif = this.diferenciaActual();
    if (!dif) return null;
    const texto = dif > 0 ? 'de más' : 'de menos';
    return `El depósito trae ${this.formatMoney(Math.abs(dif))} ${texto} que las CxC`;
  }

  private runAutoSearch(): void {
    if (!this.authTarget) return;
    const target = this.authTarget;
    this.authStage = 'searching';

    this.svc.listBankMovements({
      banco:       this.manualBanco || undefined,
      tipo:        'deposito',
      fechaInicio: this.manualFechaDesde,
      fechaFin:    this.manualFechaHasta,
      // Bug real 2026-07-31: solo 'no_identificado' dejaba fuera cualquier movimiento
      // 'reclasificado' ("Por conciliar") — ese status es un overlay de categoría sobre el
      // estado NATURAL no_identificado (aplicarLogicaErp nunca lo devuelve por sí solo, ver
      // bank.service.js resolveCategoriaEffects), no significa que ya tenga una CxC vinculada.
      // 'otros' se deja afuera a propósito: ese overlay marca un depósito que NUNCA
      // corresponderá a una CxC (nómina, traspaso interno, etc.).
      // 'nuevo' (2026-12-01, Conciliación Bancaria fase 1): un depósito recién importado
      // puede tardar hasta DIAS_GRACIA_NUEVO días en reclasificarse solo — sin incluirlo acá,
      // quedaría invisible para el match automático durante ese tiempo, justo cuando más
      // urge encontrarlo.
      status:      'nuevo,no_identificado,reclasificado',
      limit:       100,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        // Bug real 2026-07-31: sinCxcAjena() excluía un depósito que ya tenía una CxC
        // de OTRA solicitud vinculada — contradice la decisión explícita del usuario
        // (2026-07-30, ver receipt.service.js#findMatchingMovements) de que un depósito
        // parcialmente cubierto SÍ debe seguir apareciendo como candidato para cualquier
        // solicitud mientras no esté 'identificado'. Se quitó, igual que allá.
        const fetched     = res.data || [];
        const candidatos  = fetched.filter(m => this.esMatchExacto(m, target));
        const resultado   = this.unicoCandidato(candidatos);
        if (resultado === 'ambiguo') {
          // Mostrar SOLO los candidatos que realmente empatan en monto — no
          // los ~100 movimientos del rango completo (eso es lo que ofrece
          // "Búsqueda manual" si esta sugerencia no alcanza).
          this.bankMovements = candidatos;
          this.matchedMovement = null;
          this.authStage = 'ambiguous';
          this.showBankInline = true;
        } else if (resultado) {
          this.bankMovements = fetched;
          this.matchedMovement = resultado;
          this.authStage = 'match';
        } else {
          this.bankMovements = fetched;
          this.authStage = 'notfound';
        }
      },
      error: () => {
        this.bankMovements = [];
        this.authStage = 'notfound';
      },
    });
  }

  // Búsqueda manual: mismo endpoint, pero con banco/fechas/término que el
  // usuario controla — puede corregir el banco si Kore lo mandó mal, ampliar
  // el rango de fechas, o buscar por monto/referencia/concepto (parámetro
  // `search`, ya soportado por GET /api/banks/movements).
  buscarManual(): void {
    if (!this.authTarget) return;
    const target = this.authTarget;
    this.manualSearching = true;

    this.svc.listBankMovements({
      banco:       this.manualBanco || undefined,
      tipo:        'deposito',
      fechaInicio: this.manualFechaDesde || undefined,
      fechaFin:    this.manualFechaHasta || undefined,
      search:      this.manualSearchTerm || undefined,
      // Mismo fix que runAutoSearch() — 'reclasificado' ("Por conciliar") sigue sin CxC
      // vinculada, no debe excluirse de la búsqueda manual tampoco. 'nuevo' (2026-12-01,
      // Conciliación Bancaria fase 1): mismo motivo que runAutoSearch(), ver ahí.
      status:      'nuevo,no_identificado,reclasificado',
      // Bug real 2026-07-31: con 2 decimales tipeados la tolerancia por default es ±0.005
      // (prácticamente exacta al centavo) — el usuario pidió explícitamente un margen de
      // centavos reales para este buscador. 'amplia' usa el mismo criterio ya establecido
      // para el matching OCR de comprobantes (max($0.50, monto*0.5%)).
      montoTolerancia: 'amplia',
      limit:       100,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        // sinCxcAjena() se quitó acá también — ver comentario en runAutoSearch().
        // Bug real 2026-09-25 (reparto/multi-comprobante): reemplazar bankMovements
        // por completo acá borraba visualmente los slots que el OCR ya había
        // resuelto (#3/#4) en cuanto esta búsqueda manual no volvía a traer ese
        // mismo movimiento (banco/fechas/término distintos) — getAssignedMovement()
        // dejaba de encontrarlo aunque `asignaciones` seguía intacto. Se mergea
        // con el helper ya existente en vez de reemplazar, PERO SOLO en modo split:
        // fuera de reparto (bug real 2026-09-25 #2, regresión del fix anterior)
        // `bankMovements` ya viene de runAutoSearch() con el lote SIN filtrar por
        // monto (hasta 100 movimientos del rango de fechas, ver runAutoSearch),
        // así que mergear en vez de reemplazar acumulaba ahí cualquier otro
        // movimiento con el mismo importe exacto por coincidencia — unicoCandidato()
        // veía 2+ "exactos" y caía a 'ambiguo' aunque la búsqueda manual actual
        // sola hubiera resuelto un único candidato limpio. Fuera de reparto,
        // matchedMovement se guarda directo (no se vuelve a buscar por id en
        // bankMovements), así que no hace falta preservar nada — cada búsqueda
        // manual debe volver a ser una consulta limpia, como antes.
        this.bankMovements = this.splitMode
          ? this._dedupeBankMovements([...this.bankMovements, ...(res.data || [])])
          : (res.data || []);
        this.manualSearching = false;
        // Bug real 2026-09-25 (reparto/multi-comprobante): en modo split, esto pisaba
        // authStage a 'ambiguous'/'match' apenas la búsqueda manual traía un resultado
        // único o ambiguo por monto — el template decide QUÉ vista mostrar (split vs.
        // ambiguous vs. match) puramente por authStage (ver collection-request.component.html
        // ~681/657/593), así que el usuario perdía toda la vista de reparto (con los slots
        // ya resueltos por OCR) de un momento a otro. En modo split, la búsqueda manual solo
        // debe alimentar `bankMovements` — el usuario relaciona cada resultado a su slot con
        // "Asignar a…" (toggleManualRelate/selectManualRelateSlot), nunca se auto-resuelve.
        if (this.splitMode) return;
        const resultado = this.unicoCandidato(this.bankMovements.filter(m => this.esMatchExacto(m, target)));
        if (resultado === 'ambiguo') {
          this.matchedMovement = null;
          this.authStage = 'ambiguous';
        } else if (resultado) {
          this.matchedMovement = resultado;
          this.authStage = 'match';
        } else {
          this.matchedMovement = null;
        }
      },
      error: () => {
        this.manualSearching = false;
        this.bankMovements   = [];
      },
    });
  }

  toggleBankInline(): void {
    this.showBankInline = !this.showBankInline;
  }

  toggleCxcDetail(): void {
    this.showCxcDetail = !this.showCxcDetail;
  }

  toggleFpDetail(): void {
    this.showFpDetail = !this.showFpDetail;
  }

  // Dropdown de la fila (bandeja) — mismo patrón que toggleErpDetail en banks.component.ts:
  // stopPropagation para que el click del propio botón no dispare onDocumentClick antes de
  // abrir, posición calculada desde el botón que disparó el evento.
  toggleFpRowDetail(s: CollectionRequest, event: Event): void {
    event.stopPropagation();
    if (this.fpDetailRow === s) {
      this.fpDetailRow = null;
      this.fpDetailPos = null;
    } else {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.fpDetailPos = { top: rect.bottom + 4, left: rect.left };
      this.fpDetailRow = s;
    }
  }

  toggleCxcRowDetail(s: CollectionRequest, event: Event): void {
    event.stopPropagation();
    if (this.cxcDetailRow === s) {
      this.cxcDetailRow = null;
      this.cxcDetailPos = null;
    } else {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.cxcDetailPos = { top: rect.bottom + 4, left: rect.left };
      this.cxcDetailRow = s;
    }
  }

  // Corre OCR + matching sobre CADA comprobante ya guardado en la solicitud (no
  // hace falta volver a subirlos). Reusa el mismo motor que OcrModalComponent
  // en Bancos (Gemini/Vision/Tesseract + scoring por monto/fecha). Cada
  // comprobante se analiza de forma INDEPENDIENTE — nunca se combinan sus
  // montos extraídos entre sí — pero sus candidatos SÍ se juntan en una sola
  // lista visible (cada fila queda etiquetada con `_comprobanteIndex`), porque
  // hoy una solicitud solo puede identificarse contra UN movimiento a la vez.
  // Caso real (2026-07-17): una solicitud con una parte en transferencia y otra
  // en cheque puede traer el MISMO comprobante adjunto para ambas formas de
  // pago — el OCR extrae exactamente lo mismo de los dos, así que ambos
  // sugieren el mismo BankMovement. Sin dedupe, eso salía como "2 candidatos"
  // y unicoCandidato() (que solo mira length) lo trataba como ambiguo aunque
  // fuera el mismo movimiento — ver _dedupeBankMovements.
  analizarComprobante(): void {
    if (!this.authTarget) return;
    const target = this.authTarget;
    this.ocrAnalyzing = true;
    this.authStage    = 'searching';

    this.svc.analyzeComprobante(target._id).pipe(takeUntil(this.destroy$)).subscribe({
      next: (resultados) => {
        this.ocrAnalyzing  = false;
        this.ocrResultados = resultados;
        this.bankMovements = this._dedupeBankMovements(resultados.flatMap(r => r.candidates.map(c => ({
          ...c.movement, _ocrScore: c.score, _ocrNivel: c.nivel, _ocrReasons: c.reasons,
          _comprobanteIndex: r.comprobanteIndex,
        }))));
        this.showBankInline = true;

        // Precarga la búsqueda manual con lo que haya extraído el primer
        // comprobante que sí logró leer algo — sigue siendo solo un punto de
        // partida editable, no una verdad absoluta.
        const primero = resultados.find(r => r.extracted.monto != null || r.extracted.fecha) ?? resultados[0];
        if (primero?.extracted.fecha) {
          const base = new Date(primero.extracted.fecha);
          this.manualFechaDesde = new Date(base.getTime() - 5 * 86400000).toISOString().slice(0, 10);
          this.manualFechaHasta = new Date(base.getTime() + 5 * 86400000).toISOString().slice(0, 10);
        }
        const bancoDetectado = primero
          ? this._mapBancoOcr(primero.extracted.bancoOrigen) ?? this._mapBancoOcr(primero.extracted.bancoDestino)
          : null;
        if (bancoDetectado) this.manualBanco = bancoDetectado;
        this.manualSearchTerm = primero?.extracted.numeroAutorizacion || primero?.extracted.claveRastreo || primero?.extracted.referencia || '';

        // 2026-08-31 (2 bugs reales, reportados por el usuario con datos reales de
        // producción):
        //
        // Bug 1 (erpId 6a95cd3fdfc77cc5ff6ad724, $2,037.83 exacto + $728.12 nivel
        // "medio"): el bloque de abajo MEZCLA los candidatos de TODOS los
        // comprobantes en una sola lista plana y filtra global (exactos > 0 ?
        // exactos : altos) — el match EXACTO de un comprobante alcanzaba para
        // descartar por completo al candidato real de OTRO comprobante (válido,
        // pero no "exacto" ni "alto") sin que el usuario se entere.
        //
        // Bug 2 (erpId 6a9098b58a18a3b75d73a3bf, comprobante 0 con 4 candidatos —
        // 1 "alto" claro — y comprobante 1 con CERO candidatos): con el fix del
        // Bug 1 solo (exigía que CADA comprobante resolviera a un único candidato
        // propio), este caso no calificaba (comprobante 0 no es "único", tiene 4)
        // y volvía a caer en el código viejo — que de nuevo mezclaba todo, elegía
        // el "alto" del comprobante 0 como si fuera toda la solicitud, y jamás
        // mencionó que el comprobante 1 se quedó sin ningún candidato.
        //
        // Fix real (ambos bugs son la misma raíz: tratar "resolver la solicitud"
        // como "encontrar UN buen candidato en el pool combinado" en vez de
        // "resolver CADA comprobante por separado"): con 2+ comprobantes, NUNCA
        // se llega a 'match' directo — siempre se entra a reparto, sin importar
        // cuántas formasPago tenga la solicitud (el peligro de perder en
        // silencio un depósito es el mismo en los 2 casos).
        //
        // La PRECARGA automática de asignaciones (2026-08-31, caso real
        // erpId 6a9098b58a18a3b75d73a3bf, 2 formasPago con 2 comprobantes) SOLO
        // es segura con 1 sola forma de pago — ahí comprobanteIndex mapea 1:1 a
        // un slot de splitSlots (clave `${formaPagoDocId}::N`). Con 2+
        // formasPago, un comprobante no está atado a NINGUNA forma de pago en
        // el modelo de datos — asumir "comprobante i = forma de pago i" sería
        // adivinar, así que esos slots quedan vacíos A PROPÓSITO; los
        // candidatos de AMBOS comprobantes ya están en bankMovements (abajo),
        // disponibles para elegir a mano en el dropdown de cada slot — nada se
        // pierde, solo no se autocompleta.
        if (resultados.length > 1) {
          this.splitMode    = true;
          this.asignaciones = new Map<string, string>();
          if ((target.formasPago?.length ?? 0) === 1) {
            // Cada comprobante se resuelve con SU PROPIO pool de candidatos
            // (nunca mezclado con otros): primero un match exacto si lo hay
            // (gana aunque haya otros candidatos, como el comprobante de 4
            // candidatos del Bug 2); si no hay exacto, unicoCandidato() de su
            // lista completa (1 solo candidato total, aunque sea nivel "medio",
            // cuenta como resuelto — Bug 1; 0 candidatos o 2+ empatados sin uno
            // exacto, no resuelve — el usuario completa con "Asignar a…").
            const resolverUno = (r: typeof resultados[number]) => {
              const monto  = r.extracted?.monto;
              const exacto = monto != null
                ? r.candidates.find(c => Math.abs((c.movement.deposito ?? 0) - monto) < 0.01)
                : undefined;
              if (exacto) return exacto;
              const unico = this.unicoCandidato(r.candidates);
              return unico && unico !== 'ambiguo' ? unico : null;
            };
            this.splitSlots.forEach((slot, i) => {
              const c = resolverUno(resultados[i]);
              if (c) this.asignaciones.set(slot.key, c.movement._id);
            });
          }
          this.matchedMovement = null;
          this.authStage = 'split';
          return;
        }

        // Solo el monto que el OCR leyó de CADA comprobante — nunca el monto
        // bancario/total de la solicitud completa (ver esMatchComprobante): un
        // comprobante puede cubrir solo una parte de lo solicitado.
        const exactos = this.bankMovements.filter(m => this.esMatchComprobante(m));
        const altos   = this.bankMovements.filter(m => m._ocrNivel === 'alto');
        // Se evalúa primero el match exacto por monto; solo si no hay ninguno
        // se recurre a los de confianza OCR "alta" — igual que antes.
        const empatados = exactos.length > 0 ? exactos : altos;
        const resultado = this.unicoCandidato(empatados);
        if (resultado === 'ambiguo') {
          // Más de un candidato igual de válido (mismo importe, o varios con
          // confianza OCR "alta") — no se adivina. Se acota la lista visible a
          // solo los empatados (no los ~10 candidatos rankeados completos) y el
          // usuario elige a mano.
          this.bankMovements = empatados;
          this.matchedMovement = null;
          this.authStage = 'ambiguous';
        } else if (resultado) {
          this.matchedMovement = resultado;
          this.authStage = 'match';
        } else {
          // El OCR corrió bien pero no encontró nada con suficiente confianza —
          // su búsqueda es más angosta que la de siempre (usa el monto/fecha que
          // el OCR extrajo, con tolerancia chica; si se equivocó por poco, el
          // movimiento correcto ni siquiera entra a sus candidatos). Antes de
          // rendirse, se repone el banco/rango de fechas "de fábrica" (NO el que
          // el OCR haya detectado, por si se equivocó también en eso) y se cae a
          // la búsqueda confiable de banco+fecha — la misma que corría siempre
          // antes de que el OCR entrara primero.
          this.matchedMovement = null;
          this.resetBusquedaDefaults(target);
          this.runAutoSearch();
        }
      },
      error: (err) => {
        this.ocrAnalyzing = false;
        this.toast.error(err?.error?.error || 'No se pudo analizar el comprobante — se sigue con la búsqueda por banco y fecha.');
        // El OCR falló (servicio caído, comprobante ilegible, etc.) — no dejar
        // al usuario sin nada, caer al auto-match de banco/fecha de siempre.
        this.runAutoSearch();
      },
    });
  }

  // Coincidencia simple contra el catálogo de bancos activos (no un mapeo
  // exhaustivo Kore/OCR↔Numo) — si el nombre que dio el OCR incluye alguno de
  // los 4 bancos activos, se usa; si no, el usuario lo corrige a mano.
  private _mapBancoOcr(nombre: string | null): string | null {
    if (!nombre) return null;
    const norm = nombre.toUpperCase();
    return this.bancosDisponibles.find(b => norm.includes(b.toUpperCase())) ?? null;
  }

  askAuthorize(): void {
    if (!this.authTarget || !this.matchedMovement) return;
    const s = this.authTarget;
    this.askConfirm(
      'Autorizar e identificar',
      `Se identificará el movimiento en el banco y se autorizará el cobro de ${this.folioLabel(s)} por ` +
      `${this.formatMoney(s.monto)}. La acción quedará registrada.`,
      () => this.authorizeSolicitud(this.matchedMovement),
    );
  }

  identifyMovement(mov: any): void {
    if (!this.authTarget) return;
    const s = this.authTarget;
    this.askConfirm(
      'Identificar movimiento',
      `Se vinculará este movimiento del banco con ${this.folioLabel(s)} por ${this.formatMoney(s.monto)} ` +
      `y se autorizará el cobro.`,
      () => this.authorizeSolicitud(mov),
    );
  }

  // Confirma y autoriza el reparto entre varios depósitos (authStage 'split') —
  // contraparte de askAuthorize()/identifyMovement()/relateMovement() para el
  // camino de 1 solo movimiento. authorizeSolicitud(null) ignora el argumento
  // en modo reparto (splitMode=true) y manda `this.asignaciones` en su lugar.
  askAuthorizeSplit(): void {
    if (!this.authTarget || !this.asignacionesCompletas()) return;
    const s = this.authTarget;
    const nMovs = new Set(this.asignaciones.values()).size;
    this.askConfirm(
      'Autorizar e identificar',
      `Se identificará${nMovs === 1 ? '' : 'n'} ${nMovs === 1 ? 'el movimiento' : nMovs + ' movimientos'} en el ` +
      `banco y se autorizará el cobro de ${this.folioLabel(s)} por ${this.formatMoney(s.monto)}. La acción ` +
      `quedará registrada.`,
      () => this.authorizeSolicitud(null),
    );
  }

  relateMovement(mov: any): void {
    if (!this.authTarget) return;
    const s = this.authTarget;
    const diff = (mov.deposito ?? 0) - s.monto;
    let detail: string;
    if (Math.abs(diff) < 0.005) {
      detail = 'El monto coincide con la cuenta por cobrar.';
    } else if (diff > 0) {
      // Kore genera automáticamente un anticipo por el excedente (proceso async,
      // ver AnticipoGenerado/webhook 'collection-request:anticipo-generado') — ya no
      // se avisa acá (2026-12-02, pedido explícito del usuario: "ya no lo requerimos").
      detail = `El movimiento es mayor que la cuenta por cobrar por ${this.formatMoney(Math.abs(diff))}.`;
    } else {
      detail = `El movimiento es menor que la cuenta por cobrar por ${this.formatMoney(Math.abs(diff))}. Se registrará como pago parcial.`;
    }
    this.askConfirm(
      'Relacionar movimiento',
      `${detail} Se relacionará ${this.folioLabel(s)} (${this.formatMoney(s.monto)}) con este movimiento ` +
      `del banco (${this.formatMoney(mov.deposito ?? 0)}).`,
      () => this.authorizeSolicitud(mov),
    );
  }

  // Bug real reportado por el usuario: en modo reparto (splitMode), el botón
  // "Relacionar" de la búsqueda manual llamaba directo a relateMovement() →
  // authorizeSolicitud(mov) — el camino de UN SOLO movimiento, que ignora por
  // completo `asignaciones`/los slots del reparto. Acá en cambio se abre un
  // panel para elegir A QUÉ slot corresponde el movimiento encontrado —
  // mismo patrón que toggleSplitAssign, pero con los roles invertidos: el
  // movimiento ya está fijo (mov._id), lo que se elige es el slot.
  toggleManualRelate(mov: any, event: Event): void {
    event.stopPropagation();
    if (this.manualRelateOpenFor === mov._id) {
      this.manualRelateOpenFor = null;
      this.manualRelatePos = null;
    } else {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.manualRelatePos = this._splitDropdownPos(rect);
      this.manualRelateOpenFor = mov._id;
    }
  }

  selectManualRelateSlot(slotKey: string): void {
    if (!this.manualRelateOpenFor) return;
    // Bug real 2026-09-25: faltaba el mismo guard que ya tiene selectSplitAssign
    // — sin esto se podía buscar manualmente un depósito YA asignado a otro slot
    // y asignarlo TAMBIÉN acá, dejando el mismo movimiento bancario cubriendo 2
    // comprobantes distintos.
    if (this.otroSlotConEsteMovimiento(this.manualRelateOpenFor, slotKey)) return;
    this.asignarFormaPago(slotKey, this.manualRelateOpenFor);
    this.manualRelateOpenFor = null;
    this.manualRelatePos = null;
  }

  // ── Modal de confirmación genérico ───────────────────────────────────────────

  private askConfirm(title: string, message: string, action: () => void, danger = false): void {
    this.confirmModalTitle   = title;
    this.confirmModalMessage = message;
    this.confirmModalDanger  = danger;
    this.confirmModalAction  = action;
    this.showConfirmModal    = true;
  }

  confirmModalAccept(): void {
    const action = this.confirmModalAction;
    this.showConfirmModal   = false;
    this.confirmModalAction = null;
    if (action) action();
  }

  confirmModalCancel(): void {
    this.showConfirmModal   = false;
    this.confirmModalAction = null;
  }

  // `mov` es la SELECCIÓN de siempre (authStage 'match'/'ambiguous') — se ignora en
  // modo reparto (splitMode=true, ver askAuthorizeSplit), donde el payload sale de
  // `this.asignaciones` en su lugar. buildIdentificarPayload es la única fuente de
  // verdad sobre qué forma tiene el body — 1 solo movimiento sigue mandando el
  // atajo escalar {bankMovementId}, byte-idéntico al de antes de este cambio.
  private authorizeSolicitud(mov: any | null): void {
    if (!this.authTarget) return;
    const s = this.authTarget;
    const payload = buildIdentificarPayload(this.splitMode, mov?._id ?? null, this.asignaciones);
    if (!payload) return; // guard defensivo — los callers ya validan antes de llegar aquí
    this.authBusy = true;
    this.svc.identificar(s._id, payload).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        this.authBusy = false;
        this.closeAuthModal();
        this.toast.success(`Se identificó y concilió el cobro de ${this.folioLabel(s)} por ${this.formatMoney(s.monto)}.`);
        // Advertencia SIEMPRE informativa, nunca bloqueante (ver ReconciliacionCobro) —
        // solo aparece cuando lo depositado cubre MENOS de lo solicitado (abono parcial).
        if (res.reconciliacion?.mensaje) this.toast.warning(res.reconciliacion.mensaje);
        this.reload();
      },
      error: (err) => {
        this.authBusy = false;
        this.toast.error(err?.error?.error || 'No se pudo identificar la solicitud.');
      },
    });
  }

  // ── Modal de rechazo ────────────────────────────────────────────────────────

  rejectFromAuthModal(): void {
    const preset = this.authStage === 'notfound' ? RECHAZO_MOTIVOS[0] : undefined;
    const target = this.authTarget;
    this.closeAuthModal();
    if (target) this.openRejectModal(target, preset);
  }

  openRejectModal(s: CollectionRequest, presetReason?: string): void {
    this.rejectTarget   = s;
    this.selectedReason = presetReason || null;
    this.rejectNote      = '';
    this.showRejectModal = true;
  }

  closeRejectModal(): void {
    if (this.rejectBusy) return;
    this.showRejectModal = false;
    this.rejectTarget     = null;
  }

  selectReason(reason: string): void {
    this.selectedReason = reason;
  }

  askReject(): void {
    if (!this.rejectTarget) return;
    if (!this.selectedReason) {
      this.rejectShake = true;
      setTimeout(() => this.rejectShake = false, 300);
      return;
    }
    const s = this.rejectTarget;
    this.askConfirm(
      'Rechazar solicitud',
      `Se rechazará la solicitud de ${this.folioLabel(s)}. Motivo: ${this.selectedReason}.`,
      () => this.rejectSolicitud(),
      true,
    );
  }

  private rejectSolicitud(): void {
    if (!this.rejectTarget || !this.selectedReason) return;
    const s = this.rejectTarget;
    const motivo = this.rejectNote ? `${this.selectedReason} — ${this.rejectNote}` : this.selectedReason;
    this.rejectBusy = true;
    this.svc.rechazar(s._id, motivo).pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.rejectBusy = false;
        this.toast.error(`Se rechazó la solicitud de ${this.folioLabel(s)}.`);
        this.closeRejectModal();
        this.reload();
      },
      error: (err) => {
        this.rejectBusy = false;
        this.toast.error(err?.error?.error || 'No se pudo rechazar la solicitud.');
      },
    });
  }

  // ── Selector de rango de fechas (calendario) ─────────────────────────────────
  // Puerto del calendario hand-rolled de banks.component.ts (openDatePicker/
  // buildCalDays/onCalClick/etc.) — mismo look&feel, SIN librería nueva. Esta
  // vista solo necesita UN rango de fechas (createdAt), a diferencia de Bancos
  // (3 contextos: filtro principal + 2 reportes), así que se simplifica quitando
  // el enum `calendarContext` y las ramas que dependían de él.
  readonly CAL_MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  readonly CAL_DIAS = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá'];

  @ViewChild('dateRangeBtn') dateRangeBtnRef!: ElementRef<HTMLElement>;

  showDatePicker = false;
  calPopupTop  = 0;
  calPopupLeft = 0;
  calYear  = new Date().getFullYear();
  calMonth = new Date().getMonth();
  calDaysArr: { iso: string; day: number; inMonth: boolean }[] = [];
  pickerStart: string | null = null;
  pickerEnd:   string | null = null;
  pickerHover: string | null = null;

  // Drag del popup por el encabezado — cheap de portar y evita que el popup
  // tape algo debajo si el usuario lo quiere mover, igual que en Bancos.
  private calDragging    = false;
  private calDragMovedPx = 0;
  private calDragOffX    = 0;
  private calDragOffY    = 0;

  get calMonthLabel(): string {
    return `${this.CAL_MESES[this.calMonth]} ${this.calYear}`;
  }

  get dateRangeLabel(): string {
    if (!this.fechaInicio && !this.fechaFin) return 'Rango de fechas';
    const fmt = (s: string) => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
    if (this.fechaInicio && this.fechaFin) return `${fmt(this.fechaInicio)} – ${fmt(this.fechaFin)}`;
    return this.fechaInicio ? `Desde ${fmt(this.fechaInicio)}` : `Hasta ${fmt(this.fechaFin)}`;
  }

  openDatePicker(event: Event, el?: HTMLElement): void {
    event.stopPropagation();
    // Posicionar el popup respecto al viewport del botón (position:fixed escapa
    // cualquier contenedor con overflow:hidden o overflow:auto) — mismo criterio
    // que banks.component.ts.
    const btn  = el ?? this.dateRangeBtnRef.nativeElement;
    const rect = btn.getBoundingClientRect();
    this.calPopupTop  = rect.bottom + 6;
    this.calPopupLeft = rect.left;

    if (this.fechaInicio) {
      const d = new Date(this.fechaInicio + 'T12:00:00');
      this.calYear  = d.getFullYear();
      this.calMonth = d.getMonth();
    } else {
      const now = new Date();
      this.calYear  = now.getFullYear();
      this.calMonth = now.getMonth();
    }
    this.pickerStart = this.fechaInicio || null;
    this.pickerEnd   = this.fechaFin   || null;
    this.pickerHover = null;
    this.buildCalDays();
    this.showDatePicker = !this.showDatePicker;
  }

  buildCalDays(): void {
    const arr: { iso: string; day: number; inMonth: boolean }[] = [];
    const firstDow = new Date(this.calYear, this.calMonth, 1).getDay();
    for (let i = firstDow - 1; i >= 0; i--) {
      const d = new Date(this.calYear, this.calMonth, -i);
      arr.push({ iso: this.isoDate(d), day: d.getDate(), inMonth: false });
    }
    const lastDay = new Date(this.calYear, this.calMonth + 1, 0).getDate();
    for (let d = 1; d <= lastDay; d++) {
      arr.push({ iso: this.isoDate(new Date(this.calYear, this.calMonth, d)), day: d, inMonth: true });
    }
    const trailing = 42 - arr.length;
    for (let d = 1; d <= trailing; d++) {
      arr.push({ iso: this.isoDate(new Date(this.calYear, this.calMonth + 1, d)), day: d, inMonth: false });
    }
    this.calDaysArr = arr;
  }

  private isoDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  calPrev(): void {
    if (this.calMonth === 0) { this.calYear--; this.calMonth = 11; }
    else { this.calMonth--; }
    this.buildCalDays();
  }

  calNext(): void {
    if (this.calMonth === 11) { this.calYear++; this.calMonth = 0; }
    else { this.calMonth++; }
    this.buildCalDays();
  }

  onCalClick(iso: string): void {
    if (!this.pickerStart || this.pickerEnd) {
      this.pickerStart = iso;
      this.pickerEnd   = null;
      this.pickerHover = null;
    } else {
      const [s, e] = iso >= this.pickerStart
        ? [this.pickerStart, iso]
        : [iso, this.pickerStart];
      this.pickerStart = s;
      this.pickerEnd   = e;
      this.pickerHover = null;
      this.fechaInicio = s;
      this.fechaFin    = e;
      this.showDatePicker = false;
      // A diferencia de Bancos (que dispara loadMovements vía valueChanges del
      // form con debounceTime(0)), acá no hay reactive form para las fechas —
      // se recarga directo, un solo lugar que las asigna ambas.
      this.reload(1);
    }
  }

  onCalHover(iso: string): void {
    if (this.pickerStart && !this.pickerEnd) this.pickerHover = iso;
  }

  /** Devuelve [start, end] efectivos considerando hover para preview visual. */
  private calRange(): [string | null, string | null] {
    if (this.pickerEnd) return [this.pickerStart, this.pickerEnd];
    if (this.pickerStart && this.pickerHover) {
      return this.pickerStart <= this.pickerHover
        ? [this.pickerStart, this.pickerHover]
        : [this.pickerHover, this.pickerStart];
    }
    return [this.pickerStart, null];
  }

  isDayStart(iso: string): boolean  { return iso === this.calRange()[0]; }
  isDayEnd(iso: string): boolean    { return iso === this.calRange()[1]; }
  isDayInRange(iso: string): boolean {
    const [s, e] = this.calRange();
    return !!(s && e && iso > s && iso < e);
  }
  isDayToday(iso: string): boolean {
    return iso === this.isoDate(new Date());
  }

  clearDateRange(event?: Event): void {
    event?.stopPropagation();
    this.pickerStart = null;
    this.pickerEnd   = null;
    this.fechaInicio = '';
    this.fechaFin    = '';
    this.showDatePicker = false;
    this.reload(1);
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    // Si el usuario arrastró el calendario, suprimir el click que dispara
    // mouseup→click justo al soltar — mismo criterio que banks.component.ts.
    if (this.calDragMovedPx > 4) { this.calDragMovedPx = 0; return; }
    this.showDatePicker = false;
    this.fpDetailRow  = null;
    this.fpDetailPos  = null;
    this.cxcDetailRow = null;
    this.cxcDetailPos = null;
    this.splitAssignOpenFor = null;
    this.splitAssignPos = null;
    this.manualRelateOpenFor = null;
    this.manualRelatePos = null;
  }

  @HostListener('document:mousemove', ['$event'])
  onDocumentMouseMove(event: MouseEvent): void {
    if (!this.calDragging) return;
    const newLeft = event.clientX - this.calDragOffX;
    const newTop  = event.clientY - this.calDragOffY;
    // Mantener el popup dentro del viewport.
    this.calPopupLeft = Math.max(0, Math.min(newLeft, window.innerWidth  - 260));
    this.calPopupTop  = Math.max(0, Math.min(newTop,  window.innerHeight - 100));
    this.calDragMovedPx += Math.abs(event.movementX) + Math.abs(event.movementY);
  }

  @HostListener('document:mouseup')
  onDocumentMouseUp(): void {
    this.calDragging = false;
  }

  onCalDragStart(event: MouseEvent): void {
    if (event.button !== 0) return;
    this.calDragging    = true;
    this.calDragMovedPx = 0;
    this.calDragOffX    = event.clientX - this.calPopupLeft;
    this.calDragOffY    = event.clientY - this.calPopupTop;
    event.preventDefault(); // evita selección de texto durante el drag
    event.stopPropagation();
  }
}
