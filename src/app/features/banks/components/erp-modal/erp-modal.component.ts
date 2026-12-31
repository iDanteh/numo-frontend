import { Component, Input, Output, EventEmitter, OnInit, OnChanges, OnDestroy, SimpleChanges, HostListener } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { from, of, Subject, Subscription } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, mergeMap, takeUntil } from 'rxjs/operators';
import {
  BankService, BankMovement, BankStatus, ErpCxC, ErpLink, DesgloseFormaPago, CfdiBusquedaResult,
  ErpCxcAbonoEstado, ErpCxcAbonoMovimiento, FichaEfectivoCandidata,
} from '../../../../core/services/bank.service';
import { AuthService } from '../../../../core/services/auth.service';
import { EntidadActivaService } from '../../../../core/services/entidad-activa.service';
import { NetpayReporte } from '../../../../core/models/netpay-reporte.model';

// conciliacion-manual-cxc-tags-identidad (PR4): estado local del preview de abonos de Kore
// para UNA CxC real vinculada (key = erpId, ver abonoPreview más abajo). Exportado para que
// el spec pueda tipar sus fixtures sin `any`.
export interface AbonoPreviewState {
  loading:              boolean;
  estado:               ErpCxcAbonoEstado | null;
  movimientos:          ErpCxcAbonoMovimiento[];
  // Keys de movimientos[] marcadas por el usuario (o premarcadas por reopen/esPropio) —
  // nunca se autoguarda sola, ver design.md "Inference never autosaves on its own".
  seleccionadas:        Set<string>;
  aporteFuente:         'kore-tag' | 'seleccion-manual';
  mostrarSelector:      boolean;
  montoAportado:        number | null;
  montoPagadoBancario:  number | null;
  // Fix reliability (2026-11-30): mensaje transitorio de actualizarAbonoPreview() cuando no
  // pudo resolver serie/folioExterno para esta CxC — puramente client-side, NO es un `estado`
  // de Kore (ese campo espeja el contrato del backend, ver ErpCxcAbonoEstado en bank.model.ts).
  errorActualizar?:     string | null;
}

@Component({
  standalone: false,
  selector: 'app-erp-modal',
  templateUrl: './erp-modal.component.html',
  styleUrls: ['./erp-modal.component.css'],
})
export class ErpModalComponent implements OnInit, OnChanges, OnDestroy {
  @Input() movement: BankMovement | null = null;

  @Output() closed          = new EventEmitter<void>();
  @Output() saved           = new EventEmitter<{ folio: string; hasErpIds: boolean }>();
  @Output() closeCobroPanel = new EventEmitter<void>();
  @Output() openCobro       = new EventEmitter<void>();
  @Output() movementUpdated = new EventEmitter<BankMovement>();

  showErpCloseConfirm     = false;
  erpSearch               = '';
  erpCxcList: ErpCxC[]   = [];
  erpLoading              = false;
  erpError: string | null = null;
  erpSaving               = false;
  // Bug real 2026-07-31: confirmErp() se tragaba cualquier error de setErpIds en silencio
  // (solo apagaba erpSaving/cobroActivado) — un cobranza sin banks:erp:link veía el cobro
  // aplicarse en Kore y el modal simplemente no confirmaba nada, sin ningún aviso de qué
  // pasó. Ahora el error queda visible acá.
  confirmErpError: string | null = null;
  erpPage                 = 1;
  erpTotalPaginas         = 1;
  erpTotalRegistros       = 0;
  // Pedido 2026-10-12: distingue "todavía no se buscó nada" (estado vacío inicial, invita
  // a buscar) de "se buscó y no hubo resultados" (0 resultados reales) — ver loadErpCuentas()
  // (lo pone en true apenas arranca una consulta real) e initModal() (lo resetea a false al
  // abrir el modal, ya que la lista general ahora es perezosa/on-demand).
  erpHasSearched           = false;
  private erpCxcCache     = new Map<string, ErpCxC>();
  // conciliacion-manual-cxc-tags-identidad (PR4): preview de abonos de Kore (GET
  // /erp/cxc-abonos) por CxC real vinculada — key = erpId. Cargado en initModal() (reopen,
  // para cada erpLink real) y en toggleCxC() (CxC nueva de esta sesión). Público: leído por
  // el template vía getAbonoPreview().
  abonoPreview            = new Map<string, AbonoPreviewState>();
  // Fix UX (sticky footer + colapsable, 2026-12-10, pedido explícito del usuario): con
  // muchas CxC vinculadas (o CxC con muchos abonos/movimientos) el bloque de cada una
  // (Revisar/corregir selección, sugerido por Kore, warning, Actualizar) empujaba el pie
  // del modal fuera de vista. Vive SOLO en el componente (nunca persiste, nunca viaja al
  // backend) — initModal() lo vacía en cada apertura (ver ahí), así una CxC nunca arranca
  // colapsada para un usuario que todavía no tocó el toggle de esta sesión.
  collapsedCxcIds         = new Set<string>();
  // Pedido explícito del usuario (2026-11-30): evitar reconsultar Kore si ya se tiene el
  // preview de esta CxC — guarda el _id del movimiento para el que abonoPreview está
  // poblado, así initModal() solo vacía el cache cuando el modal realmente cambia de
  // movimiento (no en cada cierre/reapertura del mismo, ver initModal()/_doCloseErpModal()).
  private _ultimoMovementIdPreview: string | null = null;
  erpSoloPendientes       = true;
  // 2026-08-05: solo lista — el ERP mezcla ventas normales dentro de origen=anticipo,
  // por eso el backend además filtra por esAnticipo===true (ver erp.routes.js). Qué hacer
  // al seleccionar/cobrar un anticipo queda pendiente, fuera de alcance por ahora.
  erpSoloAnticipos        = false;
  erpIdsOriginal: string[] = [];  // public: read by parent via @ViewChild for cobro flow

  // ── Fichas de efectivo (arquitectura-erp-modal-fichas-efectivo, 2026-12-17) ────────────
  // Mismo espíritu que erpIds/erpCxcCache: edición en memoria, persiste recién con "Guardar"
  // (confirmErp(), ver más abajo) — un PUT de reemplazo completo, igual que CxC. Coexiste con
  // erpIds/erpLinks y suma al mismo saldoErp (decisión explícita del usuario); no depende de
  // modoSoloFicha salvo por estar oculta en ese modo, igual que el resto de la sección de CxC.
  fichaEfectivoIdsOriginal: string[] = [];
  private fichaEfectivoCache = new Map<string, FichaEfectivoCandidata>();
  fichaEfectivoCandidatas: FichaEfectivoCandidata[] = [];
  fichaEfectivoLoading    = false;
  fichaEfectivoError: string | null = null;
  fichaEfectivoHasSearched = false;
  // Pedido explícito del usuario (2026-12-17, tras probar en ng serve): el buscador vive
  // colapsado detrás de un toggle en el pie del modal — empieza cerrado.
  fichaEfectivoPanelOpen = false;
  // Tipado `number | null` a propósito (NO string): es un <input type="number">, y
  // NumberValueAccessor de Angular escribe un número real (o null si se vacía) en el modelo
  // sin importar el tipo declarado — ver el bug real de spinner-colgado de la vuelta
  // anterior (fichaEfectivoAnio tipado string + .trim() sobre un number real). Declararlo
  // bien tipado evita repetir esa clase de bug.
  fichaEfectivoFiltroImporte: number | null = null;

  // Fix 3 (2026-09-25, pedido explícito del usuario): ver folios relacionados a un reporte
  // Netpay ya confirmado (ver netpay-reporte-panel.component.ts, Implementación 1 de "Netpay:
  // carga manual del reporte") directamente desde este modal, sin depender de abrir el panel
  // de Netpay ni de exportar el Excel. Se resuelve en initModal() cuando el movimiento trae
  // un erpLink con origen:'netpay-reporte' (ver esErpIdNetpayReporte) — 404 (sin reporte para
  // este movimiento) se maneja en silencio, queda null y la sección simplemente no se pinta.
  netpayReporte: NetpayReporte | null = null;

  // 2026-08-05: reportado por el usuario — Kore devuelve 0 resultados si se manda
  // origen=anticipo JUNTO con estadoCobro=pendiente (un anticipo trae saldoActual
  // negativo, no cuadra con el criterio de "pendiente" de Kore). Se excluyen mutuamente
  // acá, no en el template, para que también aplique a roles sin 'banks:erp:solo-pendientes'
  // (que no ven el checkbox "Solo pendientes") — igual quedan con erpSoloPendientes:true por
  // default, así que sin este ajuste nunca podrían ver anticipos.
  onToggleSoloPendientes(value: boolean): void {
    this.erpSoloPendientes = value;
    if (value) this.erpSoloAnticipos = false;
  }

  onToggleSoloAnticipos(): void {
    this.erpSoloAnticipos = !this.erpSoloAnticipos;
    // Mutuamente excluyentes (ver comentario 2026-08-05 arriba). Pedido 2026-08-13: al
    // desmarcar Anticipos, "Solo pendientes" vuelve a su default (true) en vez de quedar
    // apagado — sin esto, un usuario que probó Anticipos y volvió atrás se quedaba viendo
    // TODAS las CxC (pendientes + liquidadas) sin haberlo pedido.
    this.erpSoloPendientes = !this.erpSoloAnticipos;
    // A diferencia de "Solo pendientes" (requiere click en "Buscar"), este switch
    // dispara la búsqueda de inmediato — pedido explícito del usuario 2026-08-05.
    this.loadErpCuentas(1);
  }

  // CxC ya vinculadas (erpIdsOriginal) que el usuario marcó explícitamente para cobrar
  // OTRA vez en esta sesión — ver toggleCxC()/isCxCSelectedForCobro(). Nunca se tocan
  // solas: marcar/desmarcar una CxC ya vinculada no la desvincula (para eso existe el
  // botón "✕ Desvincular" de los chips de arriba, banks:erp:unlink).
  // Público: leído por cobro-panel vía @ViewChild para decidir qué CxC entran al cobro.
  cobroSeleccionIds = new Set<string>();

  fichaInput               = '';
  savingFicha              = false;
  deletingFicha            = false;
  fichaError: string | null = null;

  // Documento de respaldo del depósito (foto/PDF) — CORRECCIÓN 2026-09-04, pedido
  // explícito del usuario: es INDEPENDIENTE de la ficha (folio físico que tipea el
  // contador a mano). Se puede adjuntar/ver/quitar exista o no una ficha registrada
  // todavía — el nombre en Drive lo arma el backend con el folio consecutivo de NUMO
  // (mov.folio), nunca con el campo `ficha`.
  uploadingFichaImagen     = false;
  fichaImagenError: string | null = null;

  // Aviso de "modo solo ficha" (ver modoSoloFicha/fichaObligatoriaCompleta más abajo) al
  // intentar cerrar sin completar ambos requisitos — el template lo oculta apenas
  // fichaObligatoriaCompleta pasa a true, no hace falta limpiarlo a mano en cada acción.
  fichaObligatoriaError: string | null = null;

  // Quitar SOLO el documento de respaldo sin tocar el folio (pedido explícito del
  // usuario, 2026-09-04) — ver quitarFichaImagen().
  quitandoFichaImagen = false;

  // Visor propio del documento de respaldo de la ficha — mismo patrón que
  // collection-request.component.ts (showComprobanteModal/comprobanteUrl/_cargarComprobanteActual),
  // para no sacar al usuario de la vista con el webViewLink de Drive (Problema 2, 2026-09-03).
  showFichaImagenModal    = false;
  fichaImagenModalUrl: SafeResourceUrl | null = null;
  private fichaImagenModalRawUrl: string | null = null;
  fichaImagenModalLoading = false;
  fichaImagenModalMimetype: string | null = null;

  // Búsqueda de CFDIs (colección cfdis, solo source='ERP') por serie-folio — 2026-08-07,
  // permiso propio banks:cfdi:read. Mismo formato de entrada "SERIE-FOLIO" que el
  // buscador de CxC (parseErpSearch), pero contra Mongo directo, no contra Kore.
  cfdiSearchInput           = '';
  cfdiResultados: CfdiBusquedaResult[] = [];
  cfdiSearching             = false;
  cfdiSearchError: string | null = null;
  // Coordenadas viewport (position:fixed) del dropdown de resultados, hoisted fuera de
  // .erp-linked-bar/.modal-box (ambos recortarían un position:absolute anidado).
  cfdiResultsPos: { top: number; right: number } | null = null;
  // El click afuera no borra cfdiResultsPos (así no hay que recalcular el rect al
  // reabrir) — solo oculta el dropdown vía este flag. searchCfdis() lo vuelve a poner en
  // false al iniciar una búsqueda nueva, para que un resultado/error que llegue después
  // de que el usuario clickeó afuera SÍ se vuelva a mostrar (bug real encontrado en
  // revisión: sin esto, un error de red quedaba invisible si el usuario clickeaba
  // afuera mientras la búsqueda seguía en vuelo).
  cfdiDropdownDismissed = false;
  // Cancela la búsqueda anterior antes de iniciar una nueva Y al cambiar de movimiento/
  // cerrar el modal — bug real de revisión: este componente nunca se destruye entre
  // aperturas (banks.component.html usa [hidden], no *ngIf), así que takeUntil(destroy$)
  // por sí solo nunca corta una respuesta tardía de OTRO movimiento distinto.
  private cfdiSearchSub: Subscription | null = null;
  // Segunda parte (2026-08-07): vincular la CxC real de Kore detrás de un match de CFDI.
  // cfdiLinkingId marca qué fila del dropdown está resolviéndose (uuid del CFDI) — solo
  // puede haber una a la vez, mismo criterio de cancelación explícita que cfdiSearchSub.
  cfdiLinkingId: string | null = null;
  private cfdiLinkSub: Subscription | null = null;
  // Mismo criterio de cancelación explícita que cfdiSearchSub/cfdiLinkSub arriba — bug real
  // de revisión (resilience): esta cola es la única suscripción de larga duración de
  // initModal() que NO se cancelaba a mano. Sin esto, si el usuario cambia de movimiento
  // antes de que la cola del anterior drene, un ítem que seguía esperando turno resuelve
  // _previewRequest$ con this.movement ya apuntando al movimiento NUEVO, y si comparte
  // erpId con una CxC del movimiento nuevo, pisa silenciosamente su preview correcto.
  private _previewQueueSub: Subscription | null = null;

  erpMes:  number = new Date().getMonth() + 1;
  erpAnio: number = new Date().getFullYear();
  readonly erpMeses = [
    { value: 1,  label: 'Enero'      }, { value: 2,  label: 'Febrero'   },
    { value: 3,  label: 'Marzo'      }, { value: 4,  label: 'Abril'     },
    { value: 5,  label: 'Mayo'       }, { value: 6,  label: 'Junio'     },
    { value: 7,  label: 'Julio'      }, { value: 8,  label: 'Agosto'    },
    { value: 9,  label: 'Septiembre' }, { value: 10, label: 'Octubre'   },
    { value: 11, label: 'Noviembre'  }, { value: 12, label: 'Diciembre' },
  ];
  readonly erpAnios: number[] = (() => {
    const y = new Date().getFullYear();
    return [y - 2, y - 1, y, y + 1];
  })();

  private cobroActivado = false;
  private destroy$      = new Subject<void>();
  readonly erpSearch$   = new Subject<string>();
  readonly cfdiSearch$  = new Subject<string>();

  constructor(
    private bankService: BankService,
    public  auth:        AuthService,
    private sanitizer:   DomSanitizer,
    private entidadActiva: EntidadActivaService,
  ) {}

  ngOnChanges(changes: SimpleChanges): void {
    // Re-initialize when a new movement is assigned (modal opens).
    // ngOnChanges fires before ngOnInit on first render, when movement is still null — initModal() guards against that.
    const change = changes['movement'];
    if (!change || !this.movement) return;
    // Bug real (2026-10-22): un socket 'bank:movement:updated' (ej. tras subir la ficha,
    // ver adjuntarImagenFicha en el backend) le llega de vuelta al MISMO tab que originó el
    // cambio (emitToBanco usa la instancia global `io`, no excluye al socket emisor).
    // banks.component.ts reacciona reasignando erpModalMovement = {...prev, ...updated} —
    // referencia NUEVA para el MISMO _id — lo que antes disparaba initModal() y vaciaba
    // erpCxcCache/erpSearch/selección en curso a mitad de vincular CxC (ver comentario en
    // confirmErp(), reproducido con un cobro real de 18 CxC). Reinicializar solo cuando el
    // movimiento es realmente OTRO (o la primera vez) — una actualización en vivo del mismo
    // _id no debe pisar el estado de vinculación que el usuario ya armó.
    const prevId = (change.previousValue as BankMovement | null)?._id;
    const currId = this.movement._id;
    if (change.firstChange || !prevId || prevId !== currId) {
      this.initModal();
    }
  }

  ngOnInit(): void {
    this.erpSearch$.pipe(
      debounceTime(400),
      distinctUntilChanged(),
      takeUntil(this.destroy$),
    ).subscribe(() => this.loadErpCuentas(1));

    this.cfdiSearch$.pipe(
      debounceTime(400),
      distinctUntilChanged(),
      takeUntil(this.destroy$),
    ).subscribe(() => this.searchCfdis());
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    // Evita un leak del blob si el usuario cierra el modal ERP completo con el visor de
    // la imagen de ficha todavía abierto (este componente puede destruirse con
    // showFichaImagenModal en true).
    this._revokeFichaImagenModalUrl();
  }

  get erpFechaDesde(): string { return this.isoFirstDay(this.erpAnio, this.erpMes); }
  get erpFechaHasta(): string { return this.isoLastDay(this.erpAnio, this.erpMes); }

  // Fix 2026-10-14: T06:00:00Z = medianoche (00:00) hora México (UTC-6, sin horario de
  // verano desde 2022) del día 1. Antes usaba T00:00:00Z puro, lo que arrancaba el rango
  // 6hs antes de tiempo (incluía parte de la tarde/noche del último día del mes anterior).
  private isoFirstDay(year: number, month: number): string {
    const mm = String(month).padStart(2, '0');
    return `${year}-${mm}-01T06:00:00Z`;
  }

  // CORRECCIÓN 2026-10-14 (regresión del fix anterior, confirmada por el usuario con el
  // log "/cuentas-pendientes verificando completitud cruzada... totalCount=0"): a
  // diferencia de erp.controller.js/derivarFechas (endpoint distinto, documentado como
  // inclusivo de día completo sin importar la hora), /cuentas-pendientes SÍ compara el
  // instante exacto — usar T06:00:00Z del ÚLTIMO día cortaba el mes en la MEDIANOCHE de
  // ese día (su inicio, no su fin), perdiendo casi 24hs de cuentas reales. 23:59:59 hora
  // México del último día del mes cruza la medianoche UTC: equivale a T05:59:59Z del
  // día 1 del MES SIGUIENTE (se calcula con Date.UTC para que diciembre→enero y los años
  // bisiestos rueden solos, sin aritmética manual de fin de mes).
  private isoLastDay(year: number, month: number): string {
    const primerDiaSiguiente = new Date(Date.UTC(year, month, 1, 5, 59, 59));
    const yyyy = primerDiaSiguiente.getUTCFullYear();
    const mm   = String(primerDiaSiguiente.getUTCMonth() + 1).padStart(2, '0');
    const dd   = String(primerDiaSiguiente.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T05:59:59Z`;
  }

  get filteredCxC(): ErpCxC[] { return this.erpCxcList; }

  get hasUnsavedCxC(): boolean {
    const curr = (this.movement?.erpIds ?? []).slice().sort().join(',');
    const orig = [...this.erpIdsOriginal].sort().join(',');
    return curr !== orig;
  }

  get hasUnsavedFicha(): boolean { return this.fichaInput.trim() !== ''; }

  // Mismo criterio que hasUnsavedCxC — compara el arreglo actual contra el que había al
  // abrir el modal (fichaEfectivoIdsOriginal), ignorando orden.
  get hasUnsavedFichaEfectivo(): boolean {
    const curr = (this.movement?.fichaEfectivoIds ?? []).slice().sort().join(',');
    const orig = [...this.fichaEfectivoIdsOriginal].sort().join(',');
    return curr !== orig;
  }

  // Called by parent after setting [movement] input to initialize state
  initModal(): void {
    if (!this.movement) return;
    this.erpIdsOriginal    = [...(this.movement.erpIds ?? [])];
    this.fichaEfectivoIdsOriginal = [...(this.movement.fichaEfectivoIds ?? [])];
    this.fichaEfectivoCache.clear();
    this.fichaEfectivoCandidatas  = [];
    this.fichaEfectivoLoading     = false;
    this.fichaEfectivoError       = null;
    this.fichaEfectivoHasSearched = false;
    this.fichaEfectivoPanelOpen = false;
    this.fichaEfectivoFiltroImporte = null;
    // Simplificación explícita del usuario (2026-12-17): sin filtros que llenar — la lista
    // de fichas vigentes se carga sola al abrir el modal, igual que pasaría con un "Buscar"
    // sin parámetros.
    this.buscarFichasEfectivo();
    this.cobroSeleccionIds = new Set<string>();
    this.erpSearch         = '';
    this.erpSaving         = false;
    this.confirmErpError   = null;
    this.erpPage           = 1;
    this.erpTotalPaginas   = 1;
    this.erpCxcCache.clear();
    // Solo se vacía si el modal cambia a OTRO movimiento — reabrir el mismo movimiento
    // reusa lo ya consultado en vez de volver a pegarle a Kore (ver _ultimoMovementIdPreview).
    if (this._ultimoMovementIdPreview !== this.movement._id) {
      // Bug real de revisión (resilience): cancelar la cola vieja SOLO cuando el movimiento
      // realmente cambia, nunca al reabrir el mismo (acá adentro, no afuera) — si no, un
      // reopen del mismo movimiento con una request legítima todavía en vuelo la cortaría
      // de taquito, dejando ese preview en loading:true para siempre.
      this._previewQueueSub?.unsubscribe();
      this.abonoPreview.clear();
    }
    this._ultimoMovementIdPreview = this.movement._id;
    this.fichaInput        = '';
    this.savingFicha       = false;
    this.deletingFicha     = false;
    this.fichaError        = null;
    this.uploadingFichaImagen = false;
    this.fichaImagenError     = null;
    this.fichaObligatoriaError = null;
    this.quitandoFichaImagen  = false;
    this.showFichaImagenModal    = false;
    this.fichaImagenModalLoading = false;
    this.fichaImagenModalMimetype = null;
    this._revokeFichaImagenModalUrl();
    this.cfdiSearchSub?.unsubscribe();
    this.cfdiSearchSub     = null;
    this.cfdiSearchInput   = '';
    this.cfdiResultados    = [];
    this.cfdiSearching     = false;
    this.cfdiSearchError   = null;
    this.cfdiResultsPos    = null;
    this.cfdiDropdownDismissed = false;
    this.cfdiLinkSub?.unsubscribe();
    this.cfdiLinkSub       = null;
    this.cfdiLinkingId     = null;
    this.showErpCloseConfirm = false;
    this._clienteMarcarTodosOverride = null;
    this.netpayReporte = null;
    // Colapsado por CxC: nunca persiste entre aperturas del modal (ver comentario de la
    // declaración arriba) — se vacía siempre, incluso al reabrir el MISMO movimiento.
    this.collapsedCxcIds = new Set<string>();
    // Pedido 2026-10-12: antes acá se llamaba loadErpCuentas(1) apenas se abría el modal,
    // trayendo TODO el mes sin ningún filtro (hasta 12,833 cuentas en un rango chico, ver
    // comentario del backend en erp.routes.js) — esa era la causa real de la lentitud al
    // abrir, no la búsqueda por Serie-Folio/nombre (esa ya es rápida, se manda directo a
    // Kore). Ahora el modal abre "vacío" esperando que el usuario busque, y la consulta
    // pesada solo se dispara cuando hay una intención real de búsqueda: tipeando (debounce
    // de erpSearch$), clickeando "Buscar", Enter en el input, o el switch de Anticipos
    // (dispara solo a propósito, ver onToggleSoloAnticipos). Las CxC YA vinculadas a este
    // movimiento (erpIdsOriginal/movement.erpLinks, chips de arriba) no dependen de esta
    // lista — vienen directo del @Input movement, se siguen viendo de inmediato sin buscar.
    this.erpCxcList        = [];
    this.erpTotalRegistros = 0;
    this.erpLoading        = false;
    this.erpError          = null;
    this.erpHasSearched    = false;
    // Fix 3 (2026-09-25): si algún erpLink de este movimiento viene de un reporte Netpay
    // confirmado, trae sus folios para pintarlos acá mismo (ver template) — on-demand, solo
    // cuando aplica, nunca dispara una consulta a Kore (eso solo pasa desde el panel de
    // Netpay). 404 (sin reporte, ej. quedó huérfano tras una reversión) se ignora en
    // silencio — la sección simplemente no se muestra.
    if ((this.movement.erpLinks ?? []).some((l: ErpLink) => l.origen === 'netpay-reporte')) {
      this.bankService.obtenerNetpayReportePorMovimiento(this.movement._id)
        .pipe(takeUntil(this.destroy$))
        .subscribe({
          next: (res) => { this.netpayReporte = res.reporte; },
          error: () => { this.netpayReporte = null; },
        });
    }

    // conciliacion-manual-cxc-tags-identidad (PR4, reopen): para cada CxC real YA vinculada
    // (no transferencia-caja/netpay-reporte, esas son erpLinks sintéticos sin serie/
    // folioExterno de Kore) se consulta el preview de abonos — reconsulta Kore en vivo y
    // trae la selección previa guardada (abonosSeleccionadosKore) para premarcarla. No
    // aplica en modo solo ficha (ningún erpLink real que previsualizar ahí).
    //
    // Ajuste UX/perf (pedido explícito del usuario 2026-11-30): antes esto disparaba TODAS
    // las consultas a Kore en simultáneo apenas abría el modal — con varias CxC vinculadas
    // eso era una ráfaga de N requests a la vez (carga innecesaria sobre Kore) y cada fila
    // "saltaba" de layout en un momento distinto según cuándo resolvía la suya. Ahora:
    // (a) las CxC que todavía no tienen una entrada en abonoPreview (ni cacheada de un reopen
    // del mismo movimiento, ni ya en vuelo) se marcan en loading:true de UNA (síncrono), así
    // el skeleton de la fila aparece en el primer render para todas a la vez; (b) la consulta
    // real a Kore de esas mismas se encola con mergeMap(..., 2) — máximo 2 en simultáneo, el
    // resto espera su turno. Las CxC ya cacheadas (mismo movimiento) o ya en vuelo (p. ej. un
    // "Actualizar" disparado justo antes de cerrar) quedan afuera de esta cola — no se tocan.
    if (!this.modoSoloFicha && this.auth.hasPermission('banks:erp:read') && this.auth.hasPermission('banks:erp:solo-pendientes')) {
      const candidatos = (this.movement.erpLinks ?? []).filter((l: ErpLink) =>
        !this.esErpIdTransferenciaCaja(l.erpId) && !this.esErpIdNetpayReporte(l.erpId) &&
        !!l.serie && !!l.folioExterno && !this.abonoPreview.has(l.erpId),
      );
      for (const l of candidatos) {
        this.abonoPreview.set(l.erpId, {
          loading: true, estado: null, movimientos: [], seleccionadas: new Set<string>(),
          aporteFuente: 'kore-tag', mostrarSelector: false, montoAportado: null, montoPagadoBancario: null,
        });
      }
      // Ojo: NO cancelar acá _previewQueueSub incondicionalmente — ya se canceló arriba
      // SOLO si el movimiento cambió de verdad. Reabrir el mismo movimiento con candidatos
      // vacío (todo ya cacheado o en vuelo) debe dejar intacta cualquier request legítima
      // que siga pendiente de una apertura anterior del mismo movimiento.
      this._previewQueueSub = from(candidatos).pipe(
        mergeMap(l => this._previewRequest$(l.erpId, l.serie!, l.folioExterno!), 2),
        takeUntil(this.destroy$),
      ).subscribe();
    }
  }

  closeErpModal(): void {
    // Modo "solo ficha" (2026-09-14, pedido explícito del usuario): un movimiento ya
    // resuelto por Transferencia entre cajas no tiene ninguna CxC real que vincular, lo
    // único que falta es cargar el comprobante + el número de ficha — evaluado ANTES del
    // guard de "cerrar sin guardar" de abajo (que habla de CxC/ficha sin guardar, un
    // mensaje distinto) para no confundir los 2 casos.
    if (this.modoSoloFicha && !this.fichaObligatoriaCompleta) {
      this.fichaObligatoriaError = 'Cargá el comprobante y el número de ficha antes de continuar.';
      return;
    }
    if (this.hasUnsavedCxC || this.hasUnsavedFicha || this.hasUnsavedFichaEfectivo) {
      this.showErpCloseConfirm = true;
      return;
    }
    this._doCloseErpModal();
  }

  // Botón propio "Cancelar" del modo solo ficha (2026-09-14, pedido explícito del usuario
  // tras probarlo: la obligatoriedad de la X/backdrop no debía ser una trampa sin salida).
  // A diferencia de closeErpModal(), salta AMBOS guards a propósito — es una salida
  // explícita e intencional, coherente con "Cancelar" en cualquier otro modal de la app
  // (descarta sin confirmar de nuevo, la confirmación YA es este mismo click). El
  // movimiento queda tal cual estaba: si venía de "Pendientes de ficha" o del prompt de
  // Transferencias entre cajas, sigue apareciendo ahí para retomarlo después.
  cancelarModoSoloFicha(): void {
    this._doCloseErpModal();
  }

  discardErpChanges(): void {
    this.showErpCloseConfirm = false;
    this._doCloseErpModal();
  }

  private _doCloseErpModal(): void {
    if (this.movement) {
      this.movement.erpIds = [...this.erpIdsOriginal];
      this.movement.fichaEfectivoIds = [...this.fichaEfectivoIdsOriginal];
    }
    this.erpCxcList          = [];
    this.erpError            = null;
    this.erpSaving           = false;
    this.erpCxcCache.clear();
    this.fichaEfectivoCandidatas  = [];
    this.fichaEfectivoError       = null;
    this.fichaEfectivoHasSearched = false;
    this.fichaEfectivoPanelOpen   = false;
    this.fichaEfectivoFiltroImporte = null;
    this.fichaEfectivoCache.clear();
    // abonoPreview NO se vacía al cerrar (a propósito) — si se reabre el mismo movimiento,
    // initModal() reusa el cache; solo lo vacía si cambia a otro movimiento distinto.
    this.fichaInput          = '';
    this.savingFicha         = false;
    this.deletingFicha       = false;
    this.fichaError          = null;
    this.uploadingFichaImagen = false;
    this.fichaImagenError     = null;
    this.fichaObligatoriaError = null;
    this.quitandoFichaImagen  = false;
    this.showFichaImagenModal    = false;
    this.fichaImagenModalLoading = false;
    this.fichaImagenModalMimetype = null;
    this._revokeFichaImagenModalUrl();
    this.cfdiSearchSub?.unsubscribe();
    this.cfdiSearchSub       = null;
    this.cfdiSearchInput     = '';
    this.cfdiResultados      = [];
    this.cfdiResultsPos      = null;
    this.cfdiDropdownDismissed = false;
    this.cfdiLinkSub?.unsubscribe();
    this.cfdiLinkSub         = null;
    this.cfdiLinkingId       = null;
    this.showErpCloseConfirm = false;
    this.netpayReporte       = null;
    this.closed.emit();
  }

  getCxcFromCache(id: string): ErpCxC | undefined { return this.erpCxcCache.get(id); }

  // Public: parent calls this (via @ViewChild) before confirmErp() in cobro success flow
  activateCobro(): void { this.cobroActivado = true; }

  // Red de seguridad (bug real folio 068250, 2026-12-30): cobro-panel arma su pedido a Kore
  // a partir de un snapshot congelado (cobroItems) tomado al abrir el panel — mientras ese
  // panel está abierto, `movement.erpIds` sigue siendo un @Input() mutable, y CUALQUIER
  // actualización en tiempo real del mismo movimiento (ej. el listener global de socket
  // `bank:movement:updated` en banks.component.ts, disparado por algo sin relación a este
  // cobro) puede pisarlo con el valor que había en Mongo ANTES de esta transacción. Kore ya
  // confirmó el cobro completo del snapshot cuando esto se llama — si alguna CxC del
  // snapshot ya no está en el erpIds vivo, se restaura acá (nunca se inventa un dato nuevo:
  // se usa el mismo catálogo que cobro-panel ya tenía cacheado al armar el pedido a Kore).
  // Devuelve los ids restaurados (vacío = no hubo pérdida) para que el caller pueda avisar.
  restaurarCxCCobradas(items: { id: string; cxc: ErpCxC }[]): string[] {
    if (!this.movement) return [];
    const idsVivos = new Set(this.movement.erpIds ?? []);
    const faltantes = items.filter(i => i.id && !idsVivos.has(i.id));
    if (faltantes.length === 0) return [];
    for (const { id, cxc } of faltantes) this.erpCxcCache.set(id, cxc);
    this.movement.erpIds = [...idsVivos, ...faltantes.map(f => f.id)];
    return faltantes.map(f => f.id);
  }

  private _cobroSaldosErp: {
    saldosActual: Record<string, number>;
    saldosPagado: Record<string, number>;
    saldosPagadoTotal: Record<string, number>;
    desglosePorFormaPago: Record<string, DesgloseFormaPago[]>;
    serie?: Record<string, string | null>;
    folioExterno?: Record<string, string | null>;
    tipoPago?: Record<string, string | null>;
    origen?: Record<string, string | null>;
    folioFiscal?: Record<string, string | null>;
    total?: Record<string, number>;
  } | null = null;

  // Recibe el saldo restante (saldosActual), el monto acumulado bancario (saldosPagado —
  // transferencia/depósito en efectivo/cheque, alimenta el badge de la tabla), el monto
  // acumulado por TODAS las formas de pago (saldosPagadoTotal — alimenta saldoErp), la
  // bitácora de auditoría por forma de pago (desglosePorFormaPago) y el catálogo de la CxC
  // (serie/folioExterno/tipoPago/origen/folioFiscal/total — usado SOLO como fallback del
  // branch "huérfano" de confirmErp(), ver ahí) por CxC, calculados en el cobro panel.
  // confirmErp() lo consume una sola vez para actualizar cada erpLink.
  setCobroSaldosErp(saldos: {
    saldosActual: Record<string, number>;
    saldosPagado: Record<string, number>;
    saldosPagadoTotal: Record<string, number>;
    desglosePorFormaPago: Record<string, DesgloseFormaPago[]>;
    serie?: Record<string, string | null>;
    folioExterno?: Record<string, string | null>;
    tipoPago?: Record<string, string | null>;
    origen?: Record<string, string | null>;
    folioFiscal?: Record<string, string | null>;
    total?: Record<string, number>;
  }): void {
    this._cobroSaldosErp = saldos;
  }

  // Public: parent calls this (via @ViewChild) from cobro panel's apply-success handler
  confirmErp(): void {
    if (!this.movement || this.erpSaving) return;
    this.erpSaving      = true;
    this.confirmErpError = null;
    const mov = this.movement;
    const ids  = [...(mov.erpIds ?? [])];

    const cobroSaldos = this._cobroSaldosErp;
    this._cobroSaldosErp = null;

    const erpLinks: ErpLink[] = ids.map(erpId => {
      const overrideActual      = cobroSaldos?.saldosActual?.[erpId];
      const overridePagado      = cobroSaldos?.saldosPagado?.[erpId];
      const overridePagadoTotal = cobroSaldos?.saldosPagadoTotal?.[erpId];
      const overrideDesglose    = cobroSaldos?.desglosePorFormaPago?.[erpId];
      const overrideSerie        = cobroSaldos?.serie?.[erpId];
      const overrideFolioExterno = cobroSaldos?.folioExterno?.[erpId];
      const overrideTipoPago     = cobroSaldos?.tipoPago?.[erpId];
      const overrideOrigen       = cobroSaldos?.origen?.[erpId];
      const overrideFolioFiscal  = cobroSaldos?.folioFiscal?.[erpId];
      const overrideTotal        = cobroSaldos?.total?.[erpId];
      // Bug real 2026-10-20 (folio 051986, 18 CxC): las ramas cached/inPage pisaban
      // saldoPagado/saldoPagadoTotal/desglosePorFormaPago a null/[] cada vez que no venían
      // del cobro-panel (ej. reabrir el modal y dar "Guardar" CxC por CxC para una ya
      // identificada) — un "Guardar" normal, sin pasar por un cobro, borraba en silencio el
      // historial de pago ya confirmado de esa CxC. `prev` (el erpLink ya guardado en el
      // movimiento) es ahora el fallback de esos 3 campos en vez de null/[]: cached/inPage
      // siguen refrescando el catálogo (folioFiscal/serie/total/tipoPago/origen) desde Kore
      // en vivo, pero nunca inventan una pérdida de pago que no vino de un cobro real.
      const prev = (mov.erpLinks ?? []).find((l: ErpLink) => l.erpId === erpId);
      const cached = this.erpCxcCache.get(erpId);
      let link: ErpLink;
      if (cached) {
        link = {
          erpId,
          saldoActual:      overrideActual      !== undefined ? overrideActual      : cached.saldoActual,
          saldoPagado:      overridePagado      !== undefined ? overridePagado      : (prev?.saldoPagado ?? null),
          saldoPagadoTotal: overridePagadoTotal !== undefined ? overridePagadoTotal : (prev?.saldoPagadoTotal ?? null),
          folioFiscal:  cached.folioFiscal ?? null,
          total:        cached.total,
          serie:        cached.serie ?? null,
          folioExterno: cached.folioExterno ?? null,
          tipoPago:     cached.tipoPago ?? null,
          desglosePorFormaPago: overrideDesglose ?? prev?.desglosePorFormaPago ?? [],
          origen:       cached.origen ?? null,
        };
      } else {
        const inPage = this.erpCxcList.find(c => c.id === erpId);
        if (inPage) {
          link = {
            erpId,
            saldoActual:      overrideActual      !== undefined ? overrideActual      : inPage.saldoActual,
            saldoPagado:      overridePagado      !== undefined ? overridePagado      : (prev?.saldoPagado ?? null),
            saldoPagadoTotal: overridePagadoTotal !== undefined ? overridePagadoTotal : (prev?.saldoPagadoTotal ?? null),
            folioFiscal:  inPage.folioFiscal ?? null,
            total:        inPage.total,
            serie:        inPage.serie ?? null,
            folioExterno: inPage.folioExterno ?? null,
            tipoPago:     inPage.tipoPago ?? null,
            desglosePorFormaPago: overrideDesglose ?? prev?.desglosePorFormaPago ?? [],
            origen:       inPage.origen ?? null,
          };
        } else if (prev) {
          if (overrideActual !== undefined || overridePagado !== undefined || overridePagadoTotal !== undefined) {
            link = {
              ...prev,
              ...(overrideActual      !== undefined && { saldoActual: overrideActual }),
              ...(overridePagado      !== undefined && { saldoPagado: overridePagado }),
              ...(overridePagadoTotal !== undefined && { saldoPagadoTotal: overridePagadoTotal }),
              ...(overrideDesglose    !== undefined && { desglosePorFormaPago: overrideDesglose }),
            };
          } else {
            link = prev;
          }
        } else {
          // Bug real 2026-10-20/2026-10-22 (folios 051986/053520): este branch devolvía un
          // ErpLink incompleto — desglosePorFormaPago/serie/folioExterno/tipoPago/origen/
          // folioFiscal/total quedaban en null/0/[] aunque el cobro real sí se aplicó bien
          // (saldoPagado/saldoPagadoTotal SÍ salían bien, vienen de cobroSaldos, no de cache).
          // Reproducido con cobros reales que cayeron acá porque erpCxcCache se vació
          // (initModal() → clear()) entre seleccionar las CxC y aplicar el cobro. El trigger
          // conocido (paste de ficha disparando un eco de socket que reinicializaba el modal)
          // ya se cerró (ver onFichaPaste() removido y el guard de _id en ngOnChanges), pero
          // este fallback ahora también usa el catálogo real de la CxC (capturado en
          // _buildCobroSaldosErp(), cobro-panel.component.ts) en vez de hardcodear null/0 —
          // así, si ESTE branch se vuelve a disparar por cualquier otra causa futura, el
          // erpLink igual se guarda con los datos reales en vez de quedar vacío.
          console.warn(`[confirmErp] erpId ${erpId} no encontrado en cache, lista ni links previos`);
          link = {
            erpId, saldoActual: overrideActual ?? 0, saldoPagado: overridePagado ?? null,
            saldoPagadoTotal: overridePagadoTotal ?? null,
            folioFiscal: overrideFolioFiscal ?? null, total: overrideTotal ?? 0,
            serie: overrideSerie ?? null, folioExterno: overrideFolioExterno ?? null,
            tipoPago: overrideTipoPago ?? null, origen: overrideOrigen ?? null,
            desglosePorFormaPago: overrideDesglose ?? [],
          };
        }
      }

      // conciliacion-manual-cxc-tags-identidad (PR4): el preview de abonos de Kore (ver
      // getAbonoPreview()/_cargarAbonoPreview() arriba) solo pisa saldoPagado/
      // saldoPagadoTotal cuando esta CxC NO vino de un cobro real aplicado (cobroSaldos) —
      // el cobro-panel ya calcula esos montos con su propio mecanismo
      // (_buildCobroSaldosErp), que sigue siendo la fuente de verdad cuando existe. Si el
      // preview no llegó a producir un monto utilizable (estado sin sugerencia ni selección
      // todavía), se conserva el valor que `link` ya tenía (mismo criterio defensivo que el
      // bug de 2026-10-20 de arriba: nunca inventar una pérdida de un pago ya confirmado).
      // abonosSeleccionadosKore/aporteFuente sí se adjuntan siempre que el preview cargó —
      // el backend (bank.service.js#cleanLinks) los ignora en silencio si aporteFuente no es
      // exactamente 'kore-tag'/'seleccion-manual'.
      const hayCobroOverride = overrideActual !== undefined || overridePagado !== undefined || overridePagadoTotal !== undefined;
      const abono = !hayCobroOverride ? this.abonoPreview.get(erpId) : undefined;
      if (abono && !abono.loading && abono.estado) {
        return {
          ...link,
          saldoPagado:      abono.montoAportado != null ? abono.montoPagadoBancario : link.saldoPagado,
          saldoPagadoTotal: abono.montoAportado != null ? abono.montoAportado       : link.saldoPagadoTotal,
          saldoErpAportado: abono.montoAportado,
          abonosSeleccionadosKore: Array.from(abono.seleccionadas),
          aporteFuente:            abono.aporteFuente,
          // Gap cerrado 2026-12-01 (pedido explícito del usuario): antes la selección manual
          // nunca armaba desglosePorFormaPago (solo lo hacía el cobro-panel) — con 2+ abonos
          // de los que alguno no era bancario, esa porción no aparecía en NINGÚN renglón del
          // dropdown "IDs ERP"/"Otros" en banks.component.html. Mismo criterio ADITIVO que
          // cobro-panel#_buildCobroSaldosErp: nunca pisa la bitácora ya guardada.
          desglosePorFormaPago: [...(link.desglosePorFormaPago ?? []), ...this._desglosePorFormaPagoDesdeAbono(abono)],
        };
      }
      return link;
    });

    // arquitectura-erp-modal-fichas-efectivo (2026-12-17): fichas de efectivo se persisten
    // con su propio PUT (setErpIds no las toca) — encadenado DESPUÉS de que erp-ids ya haya
    // persistido, así setFichaEfectivoIds recalcula saldoErp/status viendo los erpLinks YA
    // actualizados en la DB (el orden importa: la última llamada es la que queda como fuente
    // de verdad de saldoErp/status/historialVinculacion/identificadoPor). Si no hay cambios
    // de ficha pendientes, el comportamiento es IDÉNTICO al de siempre (ni se llama).
    const fichaEfectivoIdsAGuardar = this.hasUnsavedFichaEfectivo ? [...this.fichaEfectivoIdsActuales] : null;

    this.bankService.setErpIds(mov._id, erpLinks)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => {
          mov.erpIds          = res.erpIds;
          mov.erpLinks        = res.erpLinks;
          mov.historialVinculacion = res.historialVinculacion;
          mov.saldoErp        = res.saldoErp;
          mov.uuidXML         = res.uuidXML;
          mov.status          = res.status;
          mov.identificadoPor = res.identificadoPor ?? [];
          this.erpIdsOriginal = [...res.erpIds];
          this.erpCxcList     = [];
          this.erpCxcCache.clear();

          if (fichaEfectivoIdsAGuardar) {
            this.bankService.setFichaEfectivoIds(mov._id, fichaEfectivoIdsAGuardar)
              .pipe(takeUntil(this.destroy$))
              .subscribe({
                next: (resFicha) => {
                  mov.fichaEfectivoIds   = resFicha.fichaEfectivoIds;
                  mov.fichaEfectivoLinks = resFicha.fichaEfectivoLinks;
                  mov.fichaEfectivoEstado = resFicha.fichaEfectivoEstado;
                  mov.historialVinculacion = resFicha.historialVinculacion;
                  mov.saldoErp        = resFicha.saldoErp;
                  mov.uuidXML         = resFicha.uuidXML;
                  mov.status          = resFicha.status;
                  mov.identificadoPor = resFicha.identificadoPor ?? [];
                  this.fichaEfectivoIdsOriginal = [...resFicha.fichaEfectivoIds];
                  this.fichaEfectivoCandidatas  = [];
                  this.fichaEfectivoCache.clear();
                  this._finalizarConfirmErp(mov, res.erpIds);
                },
                error: (err) => {
                  this.erpSaving        = false;
                  this.cobroActivado    = false;
                  this.confirmErpError  = err?.error?.error || 'La CxC se guardó, pero no se pudo guardar la vinculación de la ficha de efectivo.';
                },
              });
            return;
          }
          this._finalizarConfirmErp(mov, res.erpIds);
        },
        error: (err) => {
          this.erpSaving        = false;
          this.cobroActivado    = false;
          this.confirmErpError  = err?.error?.error || 'No se pudo guardar la vinculación de la CxC con el movimiento.';
        },
      });
  }

  private _finalizarConfirmErp(mov: BankMovement, erpIds: string[]): void {
    this.erpSaving = false;
    if (this.cobroActivado) {
      this.cobroActivado = false;
      this.closeCobroPanel.emit();
    }
    this.saved.emit({ folio: mov.folio ?? '', hasErpIds: erpIds?.length > 0 });
  }

  private parseErpSearch(search: string): { serieExterna: string; folioExterno: string } {
    const s = search.trim();
    if (!s) return { serieExterna: '', folioExterno: '' };
    const idx = s.indexOf('-');
    if (idx === -1) return { serieExterna: '', folioExterno: s };
    return { serieExterna: s.slice(0, idx), folioExterno: s.slice(idx + 1) };
  }

  // Pedido 2026-10-12: el buscador siempre manda (y muestra) erpSearch en mayúsculas —
  // ver onErpSearchInput() más abajo, bindeado al (ngModelChange) del input. Normalizamos
  // acá en vez de en el template para que quede en un único lugar y se refleje también
  // visualmente vía el [ngModel]="erpSearch" ya existente.
  onErpSearchInput(value: string): void {
    this.erpSearch = value.toUpperCase();
    this.erpSearch$.next(this.erpSearch);
  }

  // Folio de venta real: formato AAMMNNNNNN (ej. "260901542" = año 2026, mes 09,
  // consecutivo 01542) — los primeros 4 dígitos codifican año+mes del documento. Pedido
  // 2026-10-12: detectar este caso para auto-derivar el rango de fechas en loadErpCuentas()
  // en vez de depender del selector de mes manual.
  //
  // Los folios de anticipo (serie OPA, ej. "00758") son consecutivos cortos SIN fecha
  // codificada — confirmado con el usuario que SIEMPRE tienen menos de 8 dígitos, por eso
  // el largo mínimo alcanza para descartarlos sin ambigüedad. "Año plausible" se valida
  // contra erpAnios (el mismo rango hoy-2..hoy+1 ya disponible en el selector de mes): un
  // folio real no debería caer fuera de esa ventana.
  private _folioFechaCodificada(folioExterno: string): { anio: number; mes: number } | null {
    const f = folioExterno.trim();
    if (!/^\d{8,}$/.test(f)) return null;
    const anio = 2000 + parseInt(f.slice(0, 2), 10);
    const mes  = parseInt(f.slice(2, 4), 10);
    if (mes < 1 || mes > 12) return null;
    if (!this.erpAnios.includes(anio)) return null;
    return { anio, mes };
  }

  // Búsqueda de CFDIs por serie-folio (colección cfdis, solo source='ERP') — mismo
  // formato de entrada que parseErpSearch. Implementación de la primera parte del
  // pedido (2026-08-07): input + búsqueda + resultados visibles; la acción al elegir
  // un resultado queda para una segunda parte todavía sin definir.
  onCfdiSearchInput(): void {
    this.cfdiDropdownDismissed = false;
    this.cfdiSearch$.next(this.cfdiSearchInput);
  }

  onCfdiInputFocus(event: Event): void {
    const rect = (event.target as HTMLElement).getBoundingClientRect();
    this.cfdiResultsPos        = { top: rect.bottom + 4, right: window.innerWidth - rect.right };
    this.cfdiDropdownDismissed = false;
  }

  // Oculta el dropdown de resultados de CFDI al clickear afuera (NO borra cfdiResultsPos,
  // solo el flag — ver comentario de cfdiDropdownDismissed más arriba). Mismo criterio que
  // onDocumentClick() de banks.component.ts para erpDetailPos/historialPos. El input y el
  // dropdown ya paran la propagación en su propio (click), así que cualquier click que
  // llegue hasta acá es "afuera" por definición. 2 disparadores necesarios: el
  // @HostListener cubre clicks en el backdrop (que sí burbujean hasta document); el
  // .modal-box también lo llama directo en su propio (click), porque ese mismo div ya
  // hace stopPropagation() — sin eso, ningún click DENTRO del modal llegaría nunca a
  // document, y el dropdown jamás se cerraría al clickear otra parte del modal.
  @HostListener('document:click')
  closeCfdiDropdown(): void {
    this.cfdiDropdownDismissed = true;
  }

  searchCfdis(): void {
    // Cancela cualquier búsqueda anterior en vuelo ANTES de empezar una nueva — bug real de
    // revisión: sin esto, una respuesta tardía de un término de búsqueda viejo (o de un
    // movimiento distinto, ver cfdiSearchSub) podía sobrescribir resultados más nuevos.
    this.cfdiSearchSub?.unsubscribe();
    this.cfdiSearchSub = null;

    const { serieExterna, folioExterno } = this.parseErpSearch(this.cfdiSearchInput);
    if (!serieExterna && !folioExterno) {
      this.cfdiResultados  = [];
      this.cfdiSearchError = null;
      return;
    }
    this.cfdiSearching   = true;
    this.cfdiSearchError = null;
    this.cfdiSearchSub = this.bankService.buscarCfdis(serieExterna, folioExterno)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (resultados) => {
          this.cfdiResultados = resultados;
          this.cfdiSearching  = false;
        },
        error: () => {
          this.cfdiResultados  = [];
          this.cfdiSearching   = false;
          this.cfdiSearchError = 'No se pudo buscar el CFDI';
        },
      });
  }

  // Segunda parte del buscador de CFDI (2026-08-07): al elegir un match, resuelve la CxC
  // real de Kore por serie-folio (nunca usa el `total` del CFDI para el link — puede haber
  // pagos parciales que el CFDI no refleja) y la vincula con el MISMO mecanismo que ya usa
  // el listado normal (toggleCxC) — mismo comportamiento: queda en movement.erpIds,
  // aplicarLogicaErp() en el backend recalcula saldoErp/status/diferencia al guardar, y
  // sigue requiriendo el click en "Guardar" (banks:erp:link), no se auto-persiste.
  linkCfdiResult(cfdi: CfdiBusquedaResult): void {
    if (this.cfdiLinkingId || !cfdi.serie || !cfdi.folio) return;

    this.cfdiLinkSub?.unsubscribe();
    this.cfdiLinkingId   = cfdi.uuid;
    this.cfdiSearchError = null;
    this.cfdiLinkSub = this.bankService.resolverCuentaPorSerieFolio(cfdi.serie, cfdi.folio)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (cxc) => {
          this.cfdiLinkingId = null;
          // Bug real de revisión: toggleCxC() es un TOGGLE — si esta CxC ya estaba
          // vinculada (ej. el usuario repite la misma búsqueda), llamarlo de nuevo la
          // DESVINCULA en silencio, sin ningún aviso. El dropdown normal de checkboxes
          // muestra el estado marcado/desmarcado antes de clickear; este no, así que hay
          // que chequearlo a mano en vez de confiar en el toggle ciego.
          if ((this.movement?.erpIds ?? []).includes(cxc.id)) {
            this.cfdiSearchError = 'Esta CxC ya está vinculada a este depósito.';
            return;
          }
          this.toggleCxC(cxc.id, cxc);
          this.cfdiSearchInput       = '';
          this.cfdiResultados        = [];
          this.cfdiDropdownDismissed = true;
        },
        error: (err: { error?: { error?: string } }) => {
          this.cfdiLinkingId   = null;
          this.cfdiSearchError = err?.error?.error || 'No se pudo vincular esta CxC en Kore';
        },
      });
  }

  loadErpCuentas(page = 1): void {
    // Hueco de seguridad cerrado 2026-08-07: sin banks:erp:read no se debe ni intentar
    // la consulta (el backend la rechaza con 403 de todos modos, pero evita el request
    // fallido en cada apertura del modal para roles sin este permiso).
    if (!this.auth.hasPermission('banks:erp:read')) return;
    this.erpHasSearched = true;
    this.erpLoading = true;
    this.erpError   = null;
    this.erpPage    = page;

    // Pedido explícito del usuario (2026-11-30, corregido el mismo día): "Solo pendientes"
    // marcado YA acota la búsqueda a CxC con saldo (conjunto chico, seguro de traer entero).
    // Es con el checkbox DESMARCADO que se trae TODO Kore (pendientes + liquidadas, sin
    // acotar) — ahí es donde exigimos una CxC puntual (serie-folio o nombre) antes de
    // permitir el fetch masivo. Acotado a 'banks:erp:solo-pendientes' (2026-11-30, antes
    // `hasRole('admin')` hardcodeado) porque es el único permiso que ve/controla este
    // checkbox (ver template, y el 403 que el backend ya exige en /cuentas-pendientes); para
    // el resto, erpSoloPendientes sigue en su default `true` sin este gate, así que no
    // cambia el browsing que ya tenían.
    const s = this.erpSearch.trim();
    let serieExterna = '', folioExterno = '', nombrePersona = '';
    if (s) {
      if (s.includes('-')) {
        ({ serieExterna, folioExterno } = this.parseErpSearch(s));
      } else if (/^\d+$/.test(s)) {
        // El ERP exige serieExterna y folioExterno juntos — mandar solo el folio
        // da 400 ("serieExterna y folioExterno deben indicarse juntos").
        this.erpError   = 'Para buscar por folio usa el formato SERIE-FOLIO (ej. M0-260802013)';
        this.erpLoading = false;
        return;
      } else {
        nombrePersona = s;
      }
    }

    if (!this.erpSoloPendientes && this.auth.hasPermission('banks:erp:solo-pendientes') && !serieExterna && !folioExterno && !nombrePersona) {
      this.erpCxcList        = [];
      this.erpTotalRegistros = 0;
      this.erpTotalPaginas   = 1;
      this.erpLoading        = false;
      this.erpError          = 'Con "Solo pendientes" desactivado, indicá serie-folio o nombre del cliente para buscar una CxC puntual.';
      return;
    }

    // Auto-derivación de rango (pedido 2026-10-12): si el folio trae año+mes codificados
    // (ver _folioFechaCodificada), se busca directo en ESE mes en vez del mes que el
    // usuario tenga seleccionado en el selector manual — evita que haya que mover el
    // selector a mano para encontrar un folio cuyo mes ya se conoce por el propio folio.
    // Usamos variables LOCALES (fechaDesde/fechaHasta) en vez de pisar this.erpFechaDesde/
    // this.erpFechaHasta (atados a erpMes/erpAnio): el selector de mes visible no debe
    // cambiar de valor solo por esta búsqueda puntual.
    const fechaCodificada = folioExterno ? this._folioFechaCodificada(folioExterno) : null;
    const fechaDesde = fechaCodificada ? this.isoFirstDay(fechaCodificada.anio, fechaCodificada.mes) : this.erpFechaDesde;
    const fechaHasta = fechaCodificada ? this.isoLastDay(fechaCodificada.anio, fechaCodificada.mes) : this.erpFechaHasta;

    this._buscarErpCuentas(page, fechaDesde, fechaHasta, serieExterna, folioExterno, nombrePersona, fechaCodificada);
  }

  // Extraído de loadErpCuentas() para poder reintentar con el mes siguiente sin duplicar
  // la llamada al servicio ni el manejo de next/error (ver _folioFechaCodificada arriba).
  private _buscarErpCuentas(
    page: number, fechaDesde: string, fechaHasta: string,
    serieExterna: string, folioExterno: string, nombrePersona: string,
    fechaCodificada: { anio: number; mes: number } | null,
    reintentado = false,
  ): void {
    this.bankService.listErpCuentas(
      fechaDesde, fechaHasta,
      this.erpSoloPendientes, page,
      serieExterna, folioExterno, nombrePersona,
      this.erpSoloAnticipos,
    ).pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        const total = res.pagination.total ?? 0;
        // Reintento con el mes SIGUIENTE, una sola vez (pedido 2026-10-12): no sabemos
        // contra qué campo de fecha filtra Kore internamente (creación, vencimiento,
        // programada), así que el mes "real" puede estar corrido hacia adelante respecto
        // al codificado en el folio — nunca hacia atrás (una cuenta no puede vencer antes
        // de crearse). Si tras el reintento sigue en 0, se deja el estado vacío normal
        // (el usuario puede ajustar el selector de mes a mano y buscar de nuevo, como ya
        // puede hacer hoy).
        if (total === 0 && fechaCodificada && !reintentado) {
          const siguiente = fechaCodificada.mes === 12
            ? { anio: fechaCodificada.anio + 1, mes: 1 }
            : { anio: fechaCodificada.anio, mes: fechaCodificada.mes + 1 };
          this._buscarErpCuentas(
            page,
            this.isoFirstDay(siguiente.anio, siguiente.mes),
            this.isoLastDay(siguiente.anio, siguiente.mes),
            serieExterna, folioExterno, nombrePersona,
            siguiente, true,
          );
          return;
        }
        this.erpCxcList        = res.data;
        this.erpPage           = res.pagination.page;
        this.erpTotalPaginas   = res.pagination.totalPaginas ?? 1;
        this.erpTotalRegistros = total;
        this.erpLoading        = false;
      },
      error: (err) => {
        this.erpError   = err?.error?.error || 'Error al consultar el ERP';
        this.erpLoading = false;
      },
    });
  }

  erpPrevPage(): void { if (this.erpPage > 1) this.loadErpCuentas(this.erpPage - 1); }
  erpNextPage(): void { if (this.erpPage < this.erpTotalPaginas) this.loadErpCuentas(this.erpPage + 1); }

  // Navegación rápida de mes sin abrir el select — igual que erpPrevPage/erpNextPage,
  // recarga de inmediato. No cruza los límites de erpAnios (rango de años disponible).
  erpMesAnterior(): void {
    if (this.erpMes === 1) {
      if (!this.erpAnios.includes(this.erpAnio - 1)) return;
      this.erpMes  = 12;
      this.erpAnio -= 1;
    } else {
      this.erpMes -= 1;
    }
    this.loadErpCuentas(1);
  }

  erpMesSiguiente(): void {
    if (this.erpMes === 12) {
      if (!this.erpAnios.includes(this.erpAnio + 1)) return;
      this.erpMes  = 1;
      this.erpAnio += 1;
    } else {
      this.erpMes += 1;
    }
    this.loadErpCuentas(1);
  }

  // Historial: ¿esta CxC está vinculada a este movimiento (ahora o de antes)? No cambia
  // con el checkbox de la lista — solo lo cambia vincular una CxC nueva o desvincular
  // (chip "✕" de arriba). Gobierna el tinte verde de la fila, no el checkbox.
  isCxCLinked(id: string): boolean {
    return (this.movement?.erpIds ?? []).includes(id);
  }

  // ¿Esta CxC está marcada para un cobro EN ESTA SESIÓN? Para una CxC nueva (no estaba
  // vinculada al abrir el modal) coincide con isCxCLinked — marcarla la agrega como
  // vínculo nuevo. Para una CxC ya vinculada de antes, es independiente: arranca sin
  // marcar (aunque isCxCLinked sea true) y el usuario decide si la vuelve a cobrar.
  isCxCSelectedForCobro(id: string): boolean {
    if (this.erpIdsOriginal.includes(id)) return this.cobroSeleccionIds.has(id);
    return (this.movement?.erpIds ?? []).includes(id);
  }

  // Origen de una CxC vinculada: primero la sesión actual (erpCxcCache, antes de guardar),
  // si no está ahí cae a lo ya persistido de una sesión anterior (movement.erpLinks) —
  // mismo patrón de fallback que erpLinkLabel().
  private _origenDeCxC(id: string): string | null {
    const cached = this.erpCxcCache.get(id)?.origen;
    if (cached) return cached;
    return (this.movement?.erpLinks ?? []).find((l: ErpLink) => l.erpId === id)?.origen ?? null;
  }

  // Pedido 2026-08-13: un anticipo nunca es cobrable desde "Aplicar Cobro" — Guardar es
  // el único camino para persistirlo. Primero la sesión actual (erpCxcCache) — ahí SÍ vive
  // esAnticipo explícito; si no está cacheado, cae a lo ya persistido (movement.erpLinks,
  // origen:'anticipo') — mismo patrón de fallback que _origenDeCxC() de arriba. Necesario
  // desde que un anticipo puede quedar vinculado SIN que nadie abra el modal (backend:
  // anticipo-generado.service.js#_vincularAnticipoAlDeposito, correlación automática vía
  // webhook de Kore o reconciliación) — sin este fallback, al reabrir el modal esa CxC no
  // se reconocía como anticipo y podía colarse como "cobrable" en cobroIds.
  private _esAnticipoDeCxC(id: string): boolean {
    if (this.erpCxcCache.get(id)?.esAnticipo === true) return true;
    return (this.movement?.erpLinks ?? []).find((l: ErpLink) => l.erpId === id)?.origen === 'anticipo';
  }

  // CxC elegibles para un cobro ahora: nuevas de esta sesión, o ya vinculadas de antes
  // pero marcadas explícitamente para otra parcialidad. Fuente única para el botón
  // "Aplicar cobro" de abajo y para cobro-panel._cobroIds() (leído vía @ViewChild) —
  // así las dos partes de la pantalla nunca pueden desacordar en qué CxC se está cobrando.
  // Pedido 2026-08-10: las CxC de origen 'cfdi_liquidado' (vinculadas vía el buscador de
  // CFDI, sin verificación en vivo contra Kore) nunca son cobrables — se excluyen acá para
  // que la regla se propague sola a todo el flujo de cobro sin duplicar el filtro.
  get cobroIds(): string[] {
    const all = this.movement?.erpIds ?? [];
    const elegibles = this.erpIdsOriginal.length === 0
      ? all
      : all.filter(id => !this.erpIdsOriginal.includes(id) || this.cobroSeleccionIds.has(id));
    return elegibles.filter(id => this._origenDeCxC(id) !== 'cfdi_liquidado' && !this._esAnticipoDeCxC(id));
  }

  // Aplicar Cobro y Guardar son mutuamente excluyentes (pedido 2026-08-10): si el cobro
  // está disponible, su propio flujo ya persiste el vínculo al terminar (ver confirmErp(),
  // llamado por el panel de cobro tras aplicar con éxito) — mostrar Guardar además sería un
  // botón redundante. Cuando NO hay nada cobrable (ej. todo lo pendiente es de origen CFDI,
  // o el usuario no tiene banks:cobro), Guardar es el único camino para persistir.
  //
  // Excepción para admin (pedido 2026-08-25): admin puede necesitar vincular una CxC para
  // revisión/corrección SIN disparar el efecto real de aplicar el cobro contra Kore — a
  // diferencia de cobranza (para quien la exclusión sigue igual, ese rol siempre tiene que
  // terminar el flujo por Aplicar Cobro). Para admin, Guardar queda disponible ADEMÁS de
  // Aplicar Cobro cuando ambos aplican — no lo reemplaza, es una opción extra.
  //
  // Bug real (2026-12-18): la excepción estaba atada a hasRole('admin') literal, pero
  // banks:erp:solo-pendientes es, desde el 2026-11-30 (ver comentario de onToggleSoloPendientes
  // más arriba y BANKS_ERP_SOLO_PENDIENTES en rbac.js), EXACTAMENTE el permiso pensado para
  // reemplazar ese mismo hardcode y dárselo a una persona puntual sin asignarle el rol admin
  // completo. Un usuario con banks:erp:solo-pendientes + banks:cobro (sin rol admin) quedaba sin
  // Guardar — mismo criterio ya aplicado en este archivo para el checkbox "Solo pendientes": el
  // permiso es la fuente de verdad, el rol admin la tiene de regalo por el wildcard '*'.
  get canAplicarCobro(): boolean {
    return this.auth.hasPermission('banks:cobro') && this.cobroIds.length > 0;
  }

  // 2026-09-02 (bug real reportado por el usuario): antes exigía erpIds.length > 0 a secas,
  // así que sacar el ÚLTIMO vínculo (ej. desvincular una transferencia entre cajas para dejar
  // el movimiento como no identificado) hacía desaparecer este botón del DOM — sin él no había
  // forma de persistir esa desvinculación. Ahora también se habilita cuando hasUnsavedCxC es
  // true con erpIds vacío: hubo un cambio real (algo se sacó) que sigue siendo necesario
  // guardar, aunque el resultado final sea "sin nada vinculado".
  get canGuardar(): boolean {
    return this.auth.hasPermission('banks:erp:link')
      && (
        (this.movement?.erpIds ?? []).length > 0 || this.hasUnsavedCxC ||
        (this.movement?.fichaEfectivoIds ?? []).length > 0 || this.hasUnsavedFichaEfectivo
      )
      && (!this.canAplicarCobro || this.auth.hasPermission('banks:erp:solo-pendientes'));
  }

  // `cxcData` opcional: permite vincular una CxC que NO viene del listado paginado
  // normal (`erpCxcList`) — usado por linkCfdiResult(), que la resuelve contra Kore por
  // serie-folio a partir de un match del buscador de CFDI. Sin este parámetro, el
  // comportamiento es idéntico al de siempre (busca en erpCxcList).
  toggleCxC(id: string, cxcData?: ErpCxC): void {
    if (!this.movement) return;

    // CxC ya vinculada de una sesión anterior: el checkbox NUNCA la desvincula, solo
    // decide si se incluye en un cobro nuevo ahora (ver cobro-panel._cobroIds()).
    // Desvincularla de verdad es la acción aparte y explícita de los chips de arriba.
    if (this.erpIdsOriginal.includes(id)) {
      if (this.cobroSeleccionIds.has(id)) this.cobroSeleccionIds.delete(id);
      else this.cobroSeleccionIds.add(id);
      return;
    }

    const ids = this.movement.erpIds ?? [];
    if (ids.includes(id)) {
      this.movement.erpIds = ids.filter(x => x !== id);
      this.erpCxcCache.delete(id);
      this.abonoPreview.delete(id);
    } else {
      this.movement.erpIds = [...ids, id];
      const cxc = cxcData ?? this.erpCxcList.find(c => c.id === id);
      if (cxc) {
        this.erpCxcCache.set(id, cxc);
        // El usuario decidió marcar esta CxC a mano — su cliente pasa a ser la
        // referencia de "Marcar todos", aunque no sea la CxC más reciente del listado.
        this._clienteMarcarTodosOverride = cxc;
        // conciliacion-manual-cxc-tags-identidad (PR4): CxC nueva de esta sesión — preview
        // de abonos de Kore con su serie/folioExterno (serieExterna, no `serie` interno —
        // ver erp.routes.js#/cxc-abonos, el query param `serie` espera serieExterna).
        if (cxc.serieExterna && cxc.folioExterno) {
          this._cargarAbonoPreview(id, cxc.serieExterna, cxc.folioExterno);
        }
      }
    }
  }

  // "Marcar todos" no marca literalmente todo lo visible: toma como referencia la CxC
  // más reciente del listado (o la que el usuario haya marcado a mano más recientemente,
  // ver _clienteMarcarTodosOverride) y solo marca las CxC de ESE cliente — así una
  // búsqueda con resultados mezclados (ej. por folio) no marca cuentas de otra persona.
  private _clienteMarcarTodosOverride: ErpCxC | null = null;

  private _folioOrdenable(cxc: ErpCxC): number {
    const digitos = String(cxc.folioExterno ?? '').replace(/\D/g, '');
    return digitos ? parseInt(digitos, 10) : -Infinity;
  }

  private _mismoCliente(a: ErpCxC, ref: ErpCxC): boolean {
    if (ref.personaId) return a.personaId === ref.personaId;
    return !!a.nombrePersona && this._norm(a.nombrePersona) === this._norm(ref.nombrePersona ?? '');
  }

  private _norm(s: string): string {
    return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  }

  // CxC de referencia: la que el usuario marcó a mano más recientemente (si su cliente
  // sigue presente en el listado actual), si no, la más reciente del listado (mayor folioExterno).
  get clienteMarcarTodosRef(): ErpCxC | null {
    const override = this._clienteMarcarTodosOverride;
    if (override && this.filteredCxC.some(c => this._mismoCliente(c, override))) {
      return override;
    }
    if (!this.filteredCxC.length) return null;
    return this.filteredCxC.reduce((mas, actual) =>
      this._folioOrdenable(actual) > this._folioOrdenable(mas) ? actual : mas);
  }

  // Subconjunto del listado que pertenece al mismo cliente que la CxC más reciente.
  get cxcMarcarTodos(): ErpCxC[] {
    const ref = this.clienteMarcarTodosRef;
    if (!ref) return [];
    return this.filteredCxC.filter(c => this._mismoCliente(c, ref));
  }

  get allFilteredLinked(): boolean {
    const subset = this.cxcMarcarTodos;
    return subset.length > 0 && subset.every(c => this.isCxCSelectedForCobro(c.id));
  }

  toggleMarcarTodos(): void {
    if (!this.movement) return;
    const subset = this.cxcMarcarTodos;
    if (!subset.length) return;
    const marcarTodos = !this.allFilteredLinked;
    const ids = new Set(this.movement.erpIds ?? []);
    for (const cxc of subset) {
      // Ya vinculada de antes: el bulk-toggle tampoco la desvincula, solo mueve su
      // selección de cobro — mismo criterio que toggleCxC() para una sola CxC.
      if (this.erpIdsOriginal.includes(cxc.id)) {
        if (marcarTodos) this.cobroSeleccionIds.add(cxc.id);
        else this.cobroSeleccionIds.delete(cxc.id);
        continue;
      }
      if (marcarTodos) {
        ids.add(cxc.id);
        this.erpCxcCache.set(cxc.id, cxc);
      } else {
        ids.delete(cxc.id);
        this.erpCxcCache.delete(cxc.id);
      }
    }
    this.movement.erpIds = [...ids];
  }

  unlinkCxC(id: string, event: Event): void {
    event.stopPropagation();
    if (!this.movement) return;
    this.movement.erpIds = (this.movement.erpIds ?? []).filter(x => x !== id);
    this.erpCxcCache.delete(id);
    this.abonoPreview.delete(id);
  }

  // ── Fichas de efectivo (arquitectura-erp-modal-fichas-efectivo, 2026-12-17) ────────────

  get fichaEfectivoIdsActuales(): string[] { return this.movement?.fichaEfectivoIds ?? []; }

  toggleFichaEfectivoPanel(): void {
    this.fichaEfectivoPanelOpen = !this.fichaEfectivoPanelOpen;
  }

  // Filtro client-side por importe (pedido explícito del usuario: sin round-trip nuevo al
  // backend) — tolerancia de ±$1 MXN, MISMO criterio que ERP_TOLERANCE en erp-cuadre.util.js
  // (backend): los importes de fichas rara vez se tipean al centavo exacto, y ya es el
  // estándar de "cuadre" usado en todo el resto del sistema (status identificado, etc.) — más
  // consistente que inventar un criterio de match distinto solo para este filtro.
  private static readonly FILTRO_IMPORTE_TOLERANCIA = 1;

  get fichaEfectivoCandidatasFiltradas(): FichaEfectivoCandidata[] {
    const filtro = this.fichaEfectivoFiltroImporte;
    if (filtro == null) return this.fichaEfectivoCandidatas;
    return this.fichaEfectivoCandidatas.filter(f =>
      f.importe != null && Math.abs(f.importe - filtro) <= ErpModalComponent.FILTRO_IMPORTE_TOLERANCIA,
    );
  }

  // Simplificación explícita del usuario (2026-12-17): sin filtros de sucursal/folio/año/
  // fecha — siempre trae las VIGENTES más recientes (el backend ordena por createdAt desc).
  // Se llama sola desde initModal(); queda pública por si el template quiere un botón
  // "Actualizar" sin inputs.
  buscarFichasEfectivo(): void {
    if (!this.auth.hasPermission('banks:erp:read')) return;
    const rfc = this.entidadActiva.snapshot?.rfc;
    if (!rfc) {
      this.fichaEfectivoError = 'Selecciona una empresa para buscar fichas de efectivo.';
      return;
    }
    this.fichaEfectivoHasSearched = true;
    this.fichaEfectivoLoading = true;
    this.fichaEfectivoError   = null;

    this.bankService.buscarFichasEfectivoCandidatas({ rfc })
      .pipe(takeUntil(this.destroy$)).subscribe({
        next: (res) => {
          this.fichaEfectivoCandidatas = res;
          this.fichaEfectivoLoading    = false;
        },
        error: (err) => {
          this.fichaEfectivoError   = err?.error?.error || 'Error al buscar fichas de efectivo';
          this.fichaEfectivoLoading = false;
        },
      });
  }

  isFichaEfectivoLinked(id: string): boolean {
    return this.fichaEfectivoIdsActuales.includes(id);
  }

  // Mismo criterio simplificado que toggleCxC, sin la complejidad de cobro/preview de abonos
  // (las fichas de efectivo no tienen cobro parcial ni preview contra Kore) — toggle puro en
  // memoria, persiste recién con "Guardar" (confirmErp()).
  toggleFichaEfectivo(candidata: FichaEfectivoCandidata): void {
    if (!this.movement) return;
    const ids = this.fichaEfectivoIdsActuales;
    if (ids.includes(candidata.id)) {
      this.movement.fichaEfectivoIds = ids.filter(x => x !== candidata.id);
      this.fichaEfectivoCache.delete(candidata.id);
    } else {
      this.movement.fichaEfectivoIds = [...ids, candidata.id];
      this.fichaEfectivoCache.set(candidata.id, candidata);
    }
  }

  unlinkFichaEfectivo(id: string, event: Event): void {
    event.stopPropagation();
    if (!this.movement) return;
    this.movement.fichaEfectivoIds = this.fichaEfectivoIdsActuales.filter(x => x !== id);
    this.fichaEfectivoCache.delete(id);
  }

  // Label del chip: la candidata recién marcada en esta sesión (cache) tiene prioridad;
  // si no, cae a lo ya persistido de una sesión anterior (movement.fichaEfectivoLinks) —
  // mismo patrón de fallback que erpLinkLabel().
  fichaEfectivoLinkLabel(id: string): string {
    const cached = this.fichaEfectivoCache.get(id);
    if (cached) {
      return `Ficha ${cached.folio ?? '—'}/${cached.anio ?? '—'}` + (cached.sucursal ? ` · ${cached.sucursal}` : '');
    }
    const fromLinks = (this.movement?.fichaEfectivoLinks ?? []).find(l => l.fichaEfectivoId === id);
    if (fromLinks) {
      return `Ficha ${fromLinks.folio ?? '—'}/${fromLinks.anio ?? '—'}` + (fromLinks.sucursal ? ` · ${fromLinks.sucursal}` : '');
    }
    return '—';
  }

  fichaEfectivoLinkImporte(id: string): number | null {
    return this.fichaEfectivoCache.get(id)?.importe
      ?? (this.movement?.fichaEfectivoLinks ?? []).find(l => l.fichaEfectivoId === id)?.importe
      ?? null;
  }

  // Bug real 2026-09-14 (reportado por el usuario): quitar el chip "↔ Transferencia caja"
  // es un cambio SOLO LOCAL (como cualquier desvincular, unlinkCxC de arriba) — recién se
  // persiste (y dispara la reversión real en caja-transferencia-revert.service.js) al
  // presionar "Guardar". Al quedar sin ningún erpId de transferencia-caja, modoSoloFicha
  // pasa a false y TODA la sección de CxC/CFDI reaparece de golpe — el botón "Guardar"
  // quedaba perdido ahí en vez de ser evidente, así que el usuario cerraba el modal
  // creyendo que ya había quitado la identificación, cuando en realidad nunca se guardó
  // (cerrar sin guardar revierte erpIds a erpIdsOriginal) y la transferencia seguía
  // apareciendo en "Pendientes de ficha". Este aviso vive en .erp-ficha-card, con su
  // propio Guardar/Deshacer, para que no dependa de encontrar el botón genérico de abajo.
  get desvinculandoTransferenciaCajaSinGuardar(): boolean {
    const idsTransferenciaOriginales = this.erpIdsOriginal.filter(id => this.esErpIdTransferenciaCaja(id));
    if (idsTransferenciaOriginales.length === 0) return false;
    const actuales = new Set(this.movement?.erpIds ?? []);
    return idsTransferenciaOriginales.some(id => !actuales.has(id));
  }

  deshacerDesvincularTransferenciaCaja(): void {
    if (!this.movement) return;
    const idsTransferenciaOriginales = this.erpIdsOriginal.filter(id => this.esErpIdTransferenciaCaja(id));
    const actuales = new Set(this.movement.erpIds ?? []);
    idsTransferenciaOriginales.forEach(id => actuales.add(id));
    this.movement.erpIds = [...actuales];
  }

  // "Modo solo ficha" lo disparan 2 orígenes de erpLink sintético, no uno solo
  // (2026-12-17): 'transferencia-caja' (CAJA-<koreId>, Kore) y el reemplazo
  // 'ficha-efectivo-transferencia' (FICHA-<fichaEfectivoId>-<bancoIndex>, matcheo
  // automático contra Fichas de efectivo guardadas, ver
  // ficha-efectivo-transferencia-confirm.service.js) — mismo motivo en ambos casos:
  // el depósito ya lo explica otra cosa que NO es una CxC real, así que no tiene
  // sentido mostrar la sección de CxC/CFDI para ese movimiento.
  private static readonly ORIGENES_MODO_SOLO_FICHA = new Set(['transferencia-caja', 'ficha-efectivo-transferencia']);

  // Un erpId de este tipo (erpLink sintético, ver ORIGENES_MODO_SOLO_FICHA arriba) no es
  // una CxC real de Kore — separado de erpIdsReales() para no mostrarlo bajo el label
  // "CxC:" (mismo criterio que banks.component.ts#esTransferenciaCaja, aplicado acá por
  // eid individual porque el modal itera erpIds uno por uno en vez de recibir el
  // BankMovement completo cada vez). El nombre quedó igual que antes de agregar el 2do
  // origen (renombrarlo tocaría muchos lugares) — sigue significando "modo solo ficha".
  esErpIdTransferenciaCaja(eid: string): boolean {
    return (this.movement?.erpLinks ?? []).some((l: ErpLink) =>
      l.erpId === eid && !!l.origen && ErpModalComponent.ORIGENES_MODO_SOLO_FICHA.has(l.origen));
  }

  // Fix 3 (2026-09-25): mismo patrón que esErpIdTransferenciaCaja de arriba, para un erpLink
  // sintético NETPAYRPT-<claveRastreo> (ver netpay-reporte.service.js#confirmarReporte) — SÍ
  // es una CxC real conceptualmente vinculada a un depósito (a diferencia de transferencia
  // entre cajas), así que no se excluye de erpIdsReales()/CxC: solo sirve para decidir si se
  // consulta y pinta el bloque de folios de este reporte (ver initModal()/template).
  esErpIdNetpayReporte(eid: string): boolean {
    return (this.movement?.erpLinks ?? []).some((l: ErpLink) => l.erpId === eid && l.origen === 'netpay-reporte');
  }

  // Shopify (PR3, design.md "erp-modal.component.ts | Modify: chip label `Shopify <payoutId>`
  // when origen starts with shopify-reporte") — a diferencia de Netpay, acá NO hace falta
  // una consulta aparte al backend: el erpId sintético YA contiene el payoutId completo
  // (`SHOPIFYRPT-<payoutId>` o `SHOPIFYRPT-<payoutId>-MANUAL`, ver
  // shopify-reporte.service.js#_erpIdReporte/resolverReporte), así que se extrae por string
  // directo. `origen` cubre ambos: 'shopify-reporte' (automático) y 'shopify-reporte-manual'.
  esErpIdShopifyReporte(eid: string): boolean {
    return (this.movement?.erpLinks ?? [])
      .some((l: ErpLink) => l.erpId === eid && !!l.origen?.startsWith('shopify-reporte'));
  }

  private _payoutIdDeErpIdShopify(eid: string): string {
    return eid.replace(/^SHOPIFYRPT-/, '').replace(/-MANUAL$/, '');
  }

  erpIdsReales(): string[] {
    return (this.movement?.erpIds ?? []).filter(eid => !this.esErpIdTransferenciaCaja(eid));
  }

  erpIdsTransferenciaCaja(): string[] {
    return (this.movement?.erpIds ?? []).filter(eid => this.esErpIdTransferenciaCaja(eid));
  }

  // AJUSTE 2026-12-17 (pedido explícito del usuario): distingue, DENTRO de modoSoloFicha, cuál
  // de los 2 orígenes lo disparó. 'transferencia-caja' (Kore) nunca tiene un documento digital
  // de respaldo — el folio es FÍSICO, nadie lo conoce hasta que un humano lo escribe, así que
  // sigue pidiéndose a mano ("Paso 1"). 'ficha-efectivo-transferencia' en cambio YA sabe qué
  // Ficha de efectivo explica el depósito desde el momento del match — el backend autocompleta
  // movement.ficha al confirmar (ver ficha-efectivo-transferencia-confirm.service.js), así que
  // pedírselo de nuevo acá es redundante. false = no hace falta folio manual, solo comprobante.
  private esErpIdTransferenciaCajaManual(eid: string): boolean {
    return (this.movement?.erpLinks ?? []).some((l: ErpLink) => l.erpId === eid && l.origen === 'transferencia-caja');
  }

  get folioManualRequerido(): boolean {
    return this.erpIdsTransferenciaCaja().some(eid => this.esErpIdTransferenciaCajaManual(eid));
  }

  // "Modo solo ficha" (2026-09-14, pedido explícito del usuario): un movimiento resuelto
  // por Transferencia entre cajas nunca tiene una CxC real de Kore que vincular — auto-
  // detectado por dato (no importa por dónde se abrió el modal: panel de Transferencias,
  // "Pendientes de ficha", fila de la tabla, badge), así que reaparece igual en cualquier
  // reapertura futura del mismo movimiento. Oculta la sección de CxC/CFDI/Guardar/Aplicar
  // Cobro del template y evita la consulta al ERP en initModal() (ver más arriba).
  get modoSoloFicha(): boolean {
    return this.erpIdsTransferenciaCaja().length > 0;
  }

  // En modo solo ficha, "completo" = comprobante Y número de ficha cargados — usado por
  // closeErpModal() para bloquear el cierre hasta que ambos existan. Fuera de ese modo,
  // siempre true (no aplica ninguna obligatoriedad al flujo normal de CxC).
  //
  // Caso borde real (encontrado en revisión, no pedido explícitamente): sin banks:ficha,
  // .erp-ficha-card ni se renderiza (*ngIf del template) — bloquear el cierre igual dejaría
  // al usuario sin NINGUNA forma de completar el requisito, atrapado en el modal. Exento en
  // ese caso: no tiene sentido exigir algo que la propia UI no le permite hacer.
  get fichaObligatoriaCompleta(): boolean {
    if (!this.modoSoloFicha) return true;
    if (!this.auth.hasPermission('banks:ficha')) return true;
    // Ver folioManualRequerido arriba: 'ficha-efectivo-transferencia' ya trae el folio
    // autocompletado por el backend, así que acá solo se exige el comprobante.
    if (!this.folioManualRequerido) return !!this.movement?.fichaDriveWebViewLink;
    return !!this.movement?.ficha && !!this.movement?.fichaDriveWebViewLink;
  }

  erpLinkLabel(eid: string): string {
    const folio = (serie: string | null | undefined, fe: string | null | undefined) =>
      serie && fe ? `${serie}-${fe}` : null;

    const cached     = this.erpCxcCache.get(eid);
    const cachedFolio = folio(cached?.serie, cached?.folioExterno);
    if (cachedFolio) {
      return cached?.nombrePersona ? `${cachedFolio} · ${cached.nombrePersona}` : cachedFolio;
    }

    const fromLinks  = (this.movement?.erpLinks ?? []).find((l: ErpLink) => l.erpId === eid);
    const linkFolio  = folio(fromLinks?.serie, fromLinks?.folioExterno);
    if (linkFolio) return linkFolio;

    const fromList   = this.erpCxcList.find(c => c.id === eid);
    const listFolio  = folio(fromList?.serie, fromList?.folioExterno);
    if (listFolio) {
      return fromList?.nombrePersona ? `${listFolio} · ${fromList.nombrePersona}` : listFolio;
    }

    // Fix 2026-10-07 (pedido explícito del usuario): un erpId sintético NETPAYRPT-<claveRastreo>
    // nunca tiene serie/folioExterno de Kore (no es una CxC real, ver esErpIdNetpayReporte) —
    // sin este caso, el chip caía al '—' de abajo y la clave de rastreo solo era visible
    // pasando el mouse por encima (title, ver el html).
    if (this.esErpIdNetpayReporte(eid) && this.netpayReporte) {
      return `Netpay ${this.netpayReporte.claveRastreo}`;
    }

    if (this.esErpIdShopifyReporte(eid)) {
      return `Shopify ${this._payoutIdDeErpIdShopify(eid)}`;
    }

    return '—';
  }

  erpLinkTieneRetencion(eid: string): boolean {
    return (this.movement?.erpLinks ?? [])
      .some((l: ErpLink) => l.erpId === eid && l.tieneRetencion);
  }

  // ── conciliacion-manual-cxc-tags-identidad (PR4): preview de abonos de Kore ───────────

  getAbonoPreview(erpId: string): AbonoPreviewState | undefined {
    return this.abonoPreview.get(erpId);
  }

  // ── Colapsar/expandir por CxC (view-only, ver comentario de collapsedCxcIds) ──────────
  isCxcCollapsed(erpId: string): boolean {
    return this.collapsedCxcIds.has(erpId);
  }

  toggleCxcCollapse(erpId: string): void {
    if (this.collapsedCxcIds.has(erpId)) this.collapsedCxcIds.delete(erpId);
    else this.collapsedCxcIds.add(erpId);
  }

  // "Colapsar todo / Expandir todo" — par con muchas CxC vinculadas, el caso real que
  // motiva este control (ver erp-linked-bar en el template). Expandido cuenta como estado
  // por default: con 0 vinculadas, o si falta colapsar aunque sea una, el botón ofrece
  // "Colapsar todo".
  get allCxcCollapsed(): boolean {
    const ids = this.erpIdsReales();
    return ids.length > 0 && ids.every(id => this.collapsedCxcIds.has(id));
  }

  toggleCollapsarTodo(): void {
    if (this.allCxcCollapsed) {
      this.collapsedCxcIds.clear();
    } else {
      this.collapsedCxcIds = new Set(this.erpIdsReales());
    }
  }

  toggleSelectorManual(erpId: string): void {
    // Defensa en profundidad (2026-11-30): el botón ya está oculto sin este permiso (ver
    // template), pero el método no debe confiar solo en eso — mismo criterio que
    // loadErpCuentas() con banks:erp:read.
    if (!this.auth.hasPermission('banks:erp:solo-pendientes')) return;
    const st = this.abonoPreview.get(erpId);
    if (!st) return;
    st.mostrarSelector = !st.mostrarSelector;
  }

  // Botón "Actualizar" del template (pedido explícito del usuario 2026-11-30): fuerza una
  // reconsulta puntual a Kore aunque ya haya un preview cacheado para esta CxC. serie/
  // folioExterno pueden venir de una CxC ya vinculada (movement.erpLinks) o de una recién
  // marcada en esta sesión (erpCxcCache, todavía sin guardar — ver toggleCxC()).
  actualizarAbonoPreview(erpId: string): void {
    const cxc = this.erpCxcCache.get(erpId);
    if (cxc?.serieExterna && cxc?.folioExterno) {
      this._cargarAbonoPreview(erpId, cxc.serieExterna, cxc.folioExterno, true);
      return;
    }
    const link = (this.movement?.erpLinks ?? []).find((l: ErpLink) => l.erpId === erpId);
    if (link?.serie && link?.folioExterno) {
      this._cargarAbonoPreview(erpId, link.serie, link.folioExterno, true);
      return;
    }
    // Fix reliability (2026-11-30): sin serie/folioExterno no hay nada que consultar en
    // Kore — antes esto retornaba en silencio y el botón "Actualizar" quedaba sin feedback.
    const existente = this.abonoPreview.get(erpId);
    if (existente) {
      this.abonoPreview.set(erpId, {
        ...existente,
        errorActualizar: 'No se pudo identificar la CxC para actualizar su desglose.',
      });
    }
  }

  // El usuario revisa/corrige la selección (incluso una sugerencia 'confiable' ya
  // precargada) — spec: "el usuario puede abrir el selector y corregir/revisar
  // manualmente, la inferencia nunca se autoguarda sola". Cualquier toque acá pasa
  // aporteFuente a 'seleccion-manual', sin importar el estado original.
  toggleAbonoMovimiento(erpId: string, key: string): void {
    const st = this.abonoPreview.get(erpId);
    if (!st) return;
    if (st.seleccionadas.has(key)) {
      st.seleccionadas.delete(key);
    } else {
      // Pedido explícito del usuario (2026-11-30): solo los abonos reales (saldo negativo,
      // sombreados en verde) se pueden AGREGAR a la selección manual — un movimiento con
      // saldo positivo (cargo, no abono) nunca debe poder marcarse, ni siquiera llamando
      // este método directo. No aplica a destildar: una línea ya seleccionada (ej.
      // premarcada por esPropio antes de esta regla) siempre se puede sacar de la
      // selección, mismo criterio de "la inferencia siempre es editable".
      const m = st.movimientos.find(mv => mv.key === key);
      if (m && m.total >= 0) return;
      st.seleccionadas.add(key);
    }
    st.aporteFuente = 'seleccion-manual';
    this._recalcularMontoDesdeSeleccion(st);
  }

  // Filtra abono.movimientos a solo los seleccionables en el selector manual (saldo
  // negativo, sombreados en verde) — ver toggleAbonoMovimiento() para el guard espejo.
  movimientosSeleccionables(abono: AbonoPreviewState): ErpCxcAbonoMovimiento[] {
    return abono.movimientos.filter(m => m.total < 0);
  }

  // Warning NO bloqueante (design.md Requirement "Non-Blocking Mismatch Warning"): el
  // guardado debe poder completarse igual aunque la suma elegida no cuadre con el depósito.
  abonoMismatch(erpId: string): boolean {
    const st = this.abonoPreview.get(erpId);
    if (!st || st.loading || st.montoAportado == null || !this.movement) return false;
    const montoDeposito = Math.abs(this.movement.deposito ?? this.movement.retiro ?? 0);
    return Math.abs(st.montoAportado - montoDeposito) > 0.01;
  }

  // Mismo criterio literal que erp.routes.js#_esFormaPagoBancariaKore (backend) — replicado
  // acá porque el preview no vuelve a recalcular el lado bancario tras una selección manual
  // (design.md, "Trust of amounts": client-supplied, el backend confía en lo que se manda).
  private _esFormaPagoBancariaKore(nombre: string | null | undefined): boolean {
    const norm = (nombre ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
    return norm === 'TRANSFERENCIA' || norm === 'CHEQUE' || /DEPOSITO.*EFECTIVO/.test(norm);
  }

  // Requirement "Manual Payment Selection": "the sum of the picks MUST populate the three
  // amount fields" — suma literal de los `movimientos[]` marcados, sin la lógica de
  // reversas/retenciones/multi-depósito que sí usa la inferencia confiable del backend
  // (esa complejidad vive en _montoSaldoLinkPorMovimiento, server-side, y no se replica acá
  // a propósito: una vez que el usuario edita a mano, la suma literal es lo esperable).
  private _recalcularMontoDesdeSeleccion(st: AbonoPreviewState): void {
    let total = 0;
    let bancario = 0;
    for (const m of st.movimientos) {
      if (!st.seleccionadas.has(m.key)) continue;
      // saldoErpAportado/saldoPagado se tratan como monto pagado SIEMPRE positivo en todo el
      // resto del código (_montoSaldoLinkPorMovimiento/_montoSaldoLinkPorAutorizacion en el
      // backend ya normalizan con Math.abs) — replicado acá para que la selección manual sea
      // consistente con la inferencia automática.
      total += Math.abs(m.total ?? 0);
      if (m.formasPago.some(fp => this._esFormaPagoBancariaKore(fp.formaPagoDescripcion))) {
        bancario += Math.abs(m.total ?? 0);
      }
    }
    st.montoAportado       = total;
    st.montoPagadoBancario = bancario;
  }

  // Gap cerrado 2026-12-01: construye la bitácora de auditoría por forma de pago para la
  // selección manual de abonos — mismo dato que ya trae cada `ErpCxcAbonoMovimiento.formasPago`
  // (viene del preview de Kore, sin pedir nada nuevo), solo aplanado a `DesgloseFormaPago[]`.
  // `monto` se trata como SIEMPRE positivo (mismo criterio que `_recalcularMontoDesdeSeleccion`
  // de arriba — Kore reporta el abono en negativo). Filas en 0 se descartan (sin ruido).
  private _desglosePorFormaPagoDesdeAbono(abono: AbonoPreviewState): DesgloseFormaPago[] {
    const desglose: DesgloseFormaPago[] = [];
    for (const m of abono.movimientos) {
      if (!abono.seleccionadas.has(m.key)) continue;
      for (const fp of m.formasPago) {
        const monto = Math.abs(fp.monto ?? 0);
        if (monto <= 0) continue;
        desglose.push({
          formaPagoId:          fp.formaPagoId,
          formaPagoDescripcion: fp.formaPagoDescripcion,
          monto,
          fecha:                m.fecha ?? new Date().toISOString(),
        });
      }
    }
    return desglose;
  }

  // GET /erp/cxc-abonos — ver bank.service.ts#previewCxcAbonos. `serieExterna` es el valor
  // que el backend llama `serie` en la query (ErpLink.serie YA guarda ese mismo valor, ver
  // erp.routes.js#/cxc-abonos: `l.serie === serieExterna`; para una ErpCxC todavía no
  // vinculada es `cxc.serieExterna`, ver toggleCxC()).
  // `force` (pedido explícito del usuario 2026-11-30): sin forzar, si ya hay un preview
  // resuelto (no `loading`) para este erpId, se reusa tal cual en vez de reconsultar Kore —
  // ver botón "Actualizar" (actualizarAbonoPreview()) para la reconsulta manual puntual.
  private _cargarAbonoPreview(
    erpId: string, serieExterna: string | null | undefined, folioExterno: string | null | undefined,
    force = false,
  ): void {
    if (!this.movement || !serieExterna || !folioExterno) return;
    if (!this.auth.hasPermission('banks:erp:read')) return;
    // Fix reliability (2026-11-30): una consulta en vuelo (`loading: true`) bloquea CUALQUIER
    // request nueva para este erpId, forzada o no — antes el chequeo de "ya resuelto" solo
    // corría en la rama `!force`, así que una reconsulta forzada (o un reopen del modal
    // mientras un "Actualizar" previo seguía pendiente) disparaba una segunda request para la
    // misma CxC; sin orden entre ambas suscripciones, ganaba la que respondiera último, no la
    // más reciente en dispararse, y podía pisar el preview con datos desactualizados.
    const existente = this.abonoPreview.get(erpId);
    if (existente?.loading) return;
    if (!force && existente) return;

    this.abonoPreview.set(erpId, {
      loading: true, estado: null, movimientos: [], seleccionadas: new Set<string>(),
      aporteFuente: 'kore-tag', mostrarSelector: false, montoAportado: null, montoPagadoBancario: null,
    });
    this._previewRequest$(erpId, serieExterna, folioExterno).pipe(takeUntil(this.destroy$)).subscribe();
  }

  // Ajuste UX/perf (2026-11-30): request real de GET /erp/cxc-abonos + manejo de la
  // respuesta, extraído de _cargarAbonoPreview() para que initModal() pueda encolarlo con
  // mergeMap(..., 2) (concurrencia limitada en la carga masiva al reabrir) sin duplicar la
  // lógica de parseo de la respuesta. El llamador es responsable de marcar `loading: true`
  // en abonoPreview ANTES de suscribirse — acá solo se resuelve el estado final.
  private _previewRequest$(erpId: string, serieExterna: string, folioExterno: string) {
    const movementId = this.movement!._id;
    return this.bankService.previewCxcAbonos(serieExterna, folioExterno, movementId).pipe(
      map((res) => {
        // Reopen (design.md, Requirement "Reopen Preselects Saved Selection"): la selección
        // YA GUARDADA de una vinculación previa gana SIEMPRE sobre esPropio, independiente
        // del `estado` que haya devuelto esta vez.
        const previa = new Set(res.abonosSeleccionadosKore ?? []);
        const seleccionadas = previa.size > 0
          ? previa
          : new Set(res.estado === 'confiable' ? res.movimientos.filter(m => m.esPropio).map(m => m.key) : []);
        const st: AbonoPreviewState = {
          loading: false, estado: res.estado, movimientos: res.movimientos, seleccionadas,
          aporteFuente: res.estado === 'confiable' ? 'kore-tag' : 'seleccion-manual',
          mostrarSelector: res.estado !== 'confiable',
          montoAportado: res.sugerencia?.saldoErpAportado ?? null,
          montoPagadoBancario: res.sugerencia?.saldoPagado ?? null,
        };
        // Sin sugerencia confiable pero con una selección previa reabierta: adelantar el
        // monto ya conocido (en vez de dejarlo en null hasta que el usuario toque algo).
        if (res.sugerencia == null && seleccionadas.size > 0) this._recalcularMontoDesdeSeleccion(st);
        this.abonoPreview.set(erpId, st);
      }),
      catchError(() => {
        // design.md "Degraded Save On Kore Failure": la UI ofrece selección manual en vez de
        // romper el modal — acá no hay 'abonosSeleccionadosKore' del servidor (la llamada
        // misma falló), así que no hay nada que premarcar.
        this.abonoPreview.set(erpId, {
          loading: false, estado: 'kore_no_disponible', movimientos: [], seleccionadas: new Set<string>(),
          aporteFuente: 'seleccion-manual', mostrarSelector: true, montoAportado: null, montoPagadoBancario: null,
        });
        return of(void 0);
      }),
    );
  }

  // CORRECCIÓN 2026-09-04: saveFicha() ya NO adjunta ningún archivo — el documento
  // de respaldo es independiente del folio físico (ver onFichaImagenSelected() más
  // abajo, disponible exista o no una ficha registrada). Registrar la ficha es
  // ahora una acción puramente de texto.
  saveFicha(): void {
    if (!this.movement || this.savingFicha) return;
    const ficha = this.fichaInput.trim();
    if (!ficha) { this.fichaError = 'Ingresa el número de ficha'; return; }
    this.savingFicha = true;
    this.fichaError  = null;

    this.bankService.setFicha(this.movement._id, ficha).subscribe({
      next: (res: { _id: string; status: BankStatus; ficha: string; fichaBy: string | null; fichaNombre: string | null; fichaAt: string | null }) => {
        if (this.movement) {
          this.movement.ficha       = res.ficha;
          this.movement.fichaBy     = res.fichaBy;
          this.movement.fichaNombre = res.fichaNombre;
          this.movement.fichaAt     = res.fichaAt;
          this.movement.status      = res.status;
          this.movementUpdated.emit(this.movement);
        }
        this.fichaInput  = '';
        this.savingFicha = false;
      },
      error: (err: { error?: { error?: string } }) => {
        this.fichaError  = err?.error?.error || 'Error al registrar la ficha';
        this.savingFicha = false;
      },
    });
  }

  canDeleteFicha(): boolean {
    if (!this.movement?.ficha) return false;
    if (this.auth.hasPermission('banks:admin')) return true;
    const userId = this.auth.currentUser?.id ?? null;
    return !!userId && this.movement.fichaBy === userId;
  }

  // CORRECCIÓN 2026-09-04: deleteFicha() ya NO toca el documento adjunto — es
  // independiente del folio físico (nombrado en Drive con mov.folio, no con
  // `ficha`), así que borrar/corregir la ficha no debe hacerlo desaparecer.
  deleteFicha(): void {
    if (!this.movement || this.deletingFicha) return;
    this.deletingFicha = true;
    this.fichaError    = null;

    this.bankService.deleteFicha(this.movement._id).subscribe({
      next: (res: { _id: string; status: BankStatus; ficha: null; fichaBy: null; fichaNombre: null; fichaAt: null }) => {
        if (this.movement) {
          this.movement.ficha       = res.ficha;
          this.movement.fichaBy     = res.fichaBy;
          this.movement.fichaNombre = res.fichaNombre;
          this.movement.fichaAt     = res.fichaAt;
          this.movement.status      = res.status;
          this.movementUpdated.emit(this.movement);
        }
        this.deletingFicha = false;
      },
      error: (err: { error?: { error?: string } }) => {
        this.fichaError    = err?.error?.error || 'Error al eliminar la ficha';
        this.deletingFicha = false;
      },
    });
  }

  // Quita SOLO el documento de respaldo, sin tocar el folio (pedido explícito del
  // usuario, 2026-09-04) — corregir un archivo adjuntado por error no debería
  // obligar a borrar y volver a registrar la ficha entera. Al limpiar los 3 campos
  // acá, el botón de "adjuntar" (fila "ficha registrada") reaparece solo.
  quitarFichaImagen(): void {
    if (!this.movement || this.quitandoFichaImagen) return;
    this.quitandoFichaImagen = true;
    this.fichaImagenError    = null;
    const movementId = this.movement._id;

    this.bankService.quitarImagenFicha(movementId).subscribe({
      next: (res) => {
        if (this.movement && this.movement._id === movementId) {
          this.movement.fichaDriveFileId      = res.fichaDriveFileId;
          this.movement.fichaDriveWebViewLink = res.fichaDriveWebViewLink;
          this.movement.fichaDriveMimeType    = res.fichaDriveMimeType;
          this.movementUpdated.emit(this.movement);
        }
        this.quitandoFichaImagen = false;
      },
      error: (err: { error?: { error?: string } }) => {
        this.fichaImagenError    = err?.error?.error || 'No se pudo quitar el documento.';
        this.quitandoFichaImagen = false;
      },
    });
  }

  // Adjuntar el documento de respaldo del depósito — CORRECCIÓN 2026-09-04, pedido
  // explícito del usuario: funciona exista o no una ficha registrada (antes exigía
  // ficha primero). Gateado solo por permiso banks:ficha en el template, no por
  // canDeleteFicha() (ya no hay autoría de ficha que comparar sin ficha registrada).
  //
  // ÚNICO camino de carga desde 2026-10-22 (bug real reportado por el usuario): drag&drop
  // y pegado (Ctrl+V) fueron eliminados — un `@HostListener('window:paste')` global, sin
  // chequeo de foco, interceptaba el pegado de un valor copiado de Excel en el buscador de
  // CxC (`erp-search-input`): copiar una celda de Excel deja TAMBIÉN un bitmap de la celda
  // en el portapapeles junto con el texto, y ese listener tomaba el bitmap y lo subía como
  // ficha sin que el usuario lo pidiera — dejando serie/folioExterno/tipoPago/origen en
  // null en el erpLink real aplicado. Selección manual de archivo, siempre explícita.
  onFichaImagenSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file  = input.files?.[0] ?? null;
    input.value = ''; // permite volver a elegir el mismo archivo si el primer intento falló
    if (!file) return;
    this._subirFichaImagen(file);
  }

  // Mismos tipos que el `accept` del input de archivo — un solo lugar para no
  // desincronizar la validación del drop-zone con la del selector nativo.
  private static readonly FICHA_IMAGEN_TIPOS_PERMITIDOS = [
    'image/jpeg', 'image/png', 'image/webp', 'application/pdf',
  ];

  private _subirFichaImagen(file: File): void {
    if (!this.movement || this.uploadingFichaImagen) return;

    this.uploadingFichaImagen = true;
    this.fichaImagenError     = null;
    const movementId = this.movement._id;

    this.bankService.adjuntarImagenFicha(movementId, file).subscribe({
      next: (res) => {
        if (this.movement && this.movement._id === movementId) {
          this.movement.fichaDriveFileId      = res.fichaDriveFileId;
          this.movement.fichaDriveWebViewLink = res.fichaDriveWebViewLink;
          this.movement.fichaDriveMimeType    = res.fichaDriveMimeType;
          this.movementUpdated.emit(this.movement);
        }
        this.uploadingFichaImagen = false;
      },
      error: (err: { error?: { error?: string } }) => {
        this.fichaImagenError    = err?.error?.error || 'No se pudo adjuntar el documento.';
        this.uploadingFichaImagen = false;
      },
    });
  }

  // Visor propio del documento de respaldo (Problema 2, 2026-09-03) — mismo patrón que
  // collection-request.component.ts#_cargarComprobanteActual(): descarga vía blob (proxy
  // autenticado) en vez de abrir el webViewLink de Drive en pestaña nueva.
  verFichaImagen(): void {
    if (!this.movement?.fichaDriveWebViewLink) return;
    this.showFichaImagenModal    = true;
    this.fichaImagenModalLoading = true;
    this.fichaImagenModalMimetype = this.movement.fichaDriveMimeType;
    const movementId = this.movement._id;

    this.bankService.getFichaImagenBlob(movementId).pipe(takeUntil(this.destroy$)).subscribe({
      next: (blob) => {
        this._revokeFichaImagenModalUrl();
        this.fichaImagenModalRawUrl = URL.createObjectURL(blob);
        const urlParaVisor = this.fichaImagenModalMimetype === 'application/pdf'
          ? `${this.fichaImagenModalRawUrl}#navpanes=0`
          : this.fichaImagenModalRawUrl;
        this.fichaImagenModalUrl     = this.sanitizer.bypassSecurityTrustResourceUrl(urlParaVisor);
        this.fichaImagenModalLoading = false;
      },
      error: () => {
        this.fichaImagenModalLoading = false;
        this.showFichaImagenModal    = false;
        this.fichaImagenError        = 'No se pudo cargar el documento.';
      },
    });
  }

  closeFichaImagenModal(): void {
    this.showFichaImagenModal = false;
    this._revokeFichaImagenModalUrl();
  }

  private _revokeFichaImagenModalUrl(): void {
    if (this.fichaImagenModalRawUrl) URL.revokeObjectURL(this.fichaImagenModalRawUrl);
    this.fichaImagenModalRawUrl = null;
    this.fichaImagenModalUrl    = null;
  }
}
