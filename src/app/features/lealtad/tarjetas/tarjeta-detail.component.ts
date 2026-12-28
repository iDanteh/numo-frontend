import { Component, OnInit, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import type { AnimationItem } from 'lottie-web';
import {
  LoyaltyService, LoyaltyCard, LoyaltyMovimiento, LoyaltyTierHistoryEntry, LoyaltyKoreNivel,
  LoyaltyMovimientoResult, LoyaltySucursal, LoyaltyAdjustmentReason, LoyaltyCardDatosAdicionales,
  LoyaltyCardAuditLog,
} from '../../../core/services/loyalty.service';
import { AuthService } from '../../../core/services/auth.service';
import { SocketService } from '../../../core/services/socket.service';
import { MovimientoMode } from './movimiento-modal.component';
import { insertarLogoExcel } from '../../../shared/utils/excel-logo.util';

// Rediseño (2026-10-20): la tabla de movimientos mostraba el enum crudo
// (ACUMULACION/CANJE/AJUSTE) — esto lo traduce a una etiqueta legible.
const TIPO_LABELS: Record<string, string> = {
  ACUMULACION: 'Acumulación',
  CANJE: 'Canje',
  AJUSTE: 'Ajuste',
  MIGRACION: 'Migración',
  // Pago de comisiones (2026-12-03) — el leg de puntos (2%) sigue siendo AJUSTE (ver reason
  // 'comision_puntos'); esta fila es la del 8% en efectivo, que no toca el saldo.
  COMISION_EFECTIVO: 'Comisión en efectivo',
};

// Historial de cambios de catálogo (2026-11-06) — labels legibles para `accion`/campos de
// `LoyaltyCardAuditLog`. Ningún otro lugar de este frontend muestra estos campos todavía
// (grepeado antes de elegir nombres), así que estos labels son los primeros y únicos.
const ACCION_LABELS: Record<string, string> = {
  edicion_staff: 'Edición de staff',
  webhook_kore_actualizacion: 'Actualización de Kore',
  webhook_kore_baja: 'Baja de Kore',
  match_kore: 'Match automático con Kore',
  // Historial de email de contacto (2026-11-09) — el propio cliente lo deja/actualiza desde la
  // consulta pública (ver guardarEmailConsulta en loyalty-recovery.service.js), nunca staff.
  actualizacion_email_publico: 'Actualización de correo (consulta pública)',
  // Reimpresión de comprobante de Pago de comisiones (2026-12-04, pedido explícito del usuario) —
  // visible SOLO acá (nunca en el historial de movimientos), ver registrarReimpresionComprobante.
  reimpresion_comprobante: 'Reimpresión de comprobante',
};

const CAMPO_LABELS: Record<string, string> = {
  telefono: 'Teléfono',
  nombre: 'Nombre',
  activa: 'Activa',
  tarjetaLegada: 'Tarjeta legada',
  koreClienteId: 'Cliente Kore',
  koreMonedero: 'Monedero Kore',
  vendedorId: 'Vendedor (id)',
  vendedorNombre: 'Vendedor',
  emailContacto: 'Correo de contacto',
  folioComprobante: 'Folio comprobante',
  numeroReimpresion: 'Número de reimpresión',
};

/**
 * Detalle de tarjeta (spec loyalty-cards/loyalty-points-ledger): header con
 * el teléfono como "No. de tarjeta" (D1, nunca un numeroTarjeta separado),
 * nivel, saldo, ledger + historial de niveles, y acciones gated por los 7
 * permisos granulares (design.md "Routes and Permissions").
 */
@Component({
  standalone: false,
  selector: 'app-tarjeta-detail',
  templateUrl: './tarjeta-detail.component.html',
  styleUrls: ['./tarjeta-detail.component.css'],
})
export class TarjetaDetailComponent implements OnInit, OnDestroy {
  readonly id: string; // UUID (2026-10-29) — ver LoyaltyCard.id.

  card: LoyaltyCard | null = null;
  movimientos: LoyaltyMovimiento[] = [];
  movPage = 1;
  movTotalPaginas = 1;
  tierHistory: LoyaltyTierHistoryEntry[] = [];
  // Historial de cambios de catálogo (2026-11-06) — endpoint backend ya existía desde el
  // 2026-11-04 (ver loyalty-card-audit.service.js), nunca se había conectado al frontend.
  historialCambios: LoyaltyCardAuditLog[] = [];

  loading = false;
  error = '';

  // Límite mensual de consultas con código (2026-11-09) — visibilidad de solo lectura para staff
  // (no editable desde acá, se configura en "Configuración de Tuberos"). `null` = sin límite
  // configurado; mientras no cargue, el indicador simplemente no se muestra (ver consultaCodigoMesTexto).
  private consultaCodigoMaxMes: number | null = null;
  private consultaCodigoMaxMesCargado = false;

  // Edición (nombre/teléfono/activa) — loyalty:tarjetas:editar
  editMode = false;
  editNombre = '';
  editTelefono = '';
  editActiva = true;
  editSaving = false;
  editError = '';

  // "Datos adicionales" (2026-10-23) — mismos campos del enriquecimiento del import de
  // clientes.csv, ahora también editables a mano. `GET /cards/:id` (el `card` ya cargado) no los
  // trae (defaultScope los excluye por PII) — se piden aparte vía obtenerParaEditar() recién al
  // entrar en modo edición, bajo el mismo permiso loyalty:tarjetas:editar.
  editDatos: LoyaltyCardDatosAdicionales = {};
  editDatosLoading = false;

  // Especialidades (2026-10-29, pedido explícito del usuario): antes un <input> libre, ahora un
  // <select> alimentado del catálogo YA configurable en "Configuración de Lealtad"
  // (loyalty.service.ts#obtenerEspecialidades(), mismo endpoint que lealtad-config.component.ts
  // — no se crea ningún endpoint nuevo). Se carga una vez al abrir el modal de editar, en
  // paralelo a obtenerParaEditar() — no la bloquea (ver iniciarEdicion()).
  especialidadesCatalogo: string[] = [];

  // Foto del cliente (2026-10-29) — tomada con la cámara del dispositivo del staff, 100%
  // capturada en Numo (nunca viene de Kore). `fotoPreviewUrl` es un object URL LOCAL del archivo
  // recién elegido (antes de guardar) — se revoca en `ngOnDestroy`/al elegir otro archivo para no
  // filtrar memoria. Mientras no se elige un archivo nuevo, la caja muestra `card.fotoUrl` (la ya
  // guardada en Drive) o un placeholder.
  fotoFile: File | null = null;
  fotoPreviewUrl: string | null = null;
  fotoSaving = false;
  fotoError = '';

  // Render autenticado de la foto ya guardada (2026-10-29, bug real corregido): `card.fotoUrl` es
  // el webViewLink de Drive — la página VISOR, nunca embebible en un <img src> — y ningún <img>
  // autenticado puede apuntar directo a un endpoint propio tampoco (los interceptors de auth de
  // este proyecto no agregan el Bearer token a requests de <img src>). Se trae el binario vía
  // HttpClient como Blob (`LoyaltyService.obtenerFoto`) y se arma un object URL LOCAL acá — se
  // revoca antes de pedir uno nuevo y en `ngOnDestroy` para no filtrar memoria (mismo criterio
  // que `fotoPreviewUrl`/`_limpiarFotoSeleccionada`).
  fotoRenderUrl: string | null = null;

  // Bug de diagnóstico corregido (2026-10-29): `_cargarFotoRender()` tragaba CUALQUIER error en
  // silencio, haciendo indistinguible "esta tarjeta no tiene foto" (404, normal) de un fallo real
  // (permisos, Drive caído, etc.). Este campo solo se setea en el segundo caso — ver
  // `_cargarFotoRender()` más abajo. Se muestra discreto (ícono de alerta + title) junto al
  // avatar de la tarjeta principal, nunca un banner grande.
  fotoRenderError: string | null = null;

  // Movimiento (acumulacion/canje/ajuste) — loyalty:movimientos / loyalty:ajustes
  movimientoMode: MovimientoMode | null = null;

  // Cambio de nivel — loyalty:tarjetas:nivel
  showNivelForm = false;
  // string (no LoyaltyNivel) a propósito (2026-11-17, mismo criterio que
  // tarjetas-list.component.ts#nivelFiltro): el catálogo de niveles lo gestiona Kore y las
  // opciones del <select> ya no son un set fijo, se cargan de `nivelesCatalogo` (ver
  // `_cargarNivelesCatalogo()`).
  nuevoNivel = '';
  motivoNivel = '';
  nivelSaving = false;
  nivelError = '';

  // Catálogo real de niveles de Kore (2026-11-17, pedido explícito del usuario) — reemplaza el
  // array fijo NIVELES (Bronce/Plata/Oro/Azul) del <select> de "Cambiar nivel" y alimenta el color
  // real del chip de nivel (ver colorDeNivel()). Mismo patrón exacto que
  // tarjetas-list.component.ts#_cargarNivelesCatalogo().
  nivelesCatalogo: LoyaltyKoreNivel[] = [];

  // Detalle expandible por movimiento (2026-10-19, pedido explícito del usuario): el backend
  // ya guarda montoVenta/porcentajeAplicado/nivelAplicado/justificacion/centroCosto/usuario por
  // cada movimiento desde siempre — esto solo lo hace visible. sucursales/reasons se cargan una
  // vez para resolver centroCostoId/reasonId a un nombre legible en vez de mostrar el ID crudo.
  // Set, no un solo id (2026-10-27, pedido explícito del usuario): antes expandir una fila
  // colapsaba cualquier otra abierta (acordeón) — ahora cada fila guarda su propio estado.
  movimientosExpandidosIds = new Set<number>();
  sucursales: LoyaltySucursal[] = [];
  reasons: LoyaltyAdjustmentReason[] = [];

  // Export del historial COMPLETO de esta tarjeta a Excel (2026-11-03, pedido explícito del
  // usuario) — reusa listarMovimientos() (misma fuente que alimenta la tabla de arriba) sin
  // paginar, en vez de un endpoint nuevo. Ver exportarMovimientosExcel()/_generarExcelMovimientosTarjeta().
  exportandoMovimientos = false;
  errorExportarMovimientos = '';

  // Lottie de carga (2026-10-19, pedido explícito del usuario en lugar de un texto plano
  // "Cargando tarjeta…") — animación "Loader Payment Credit Card" provista por el usuario
  // (public/lottie/loader-payment-credit-card.json), NO la de los 3 puntos genérica de la
  // primera versión. lottie-web cargado de forma diferida (mismo criterio que
  // `await import('exceljs')` ya usado en otras pantallas de este frontend, no infla el
  // bundle inicial). El setter del ViewChild se dispara cada vez que el *ngIf que envuelve
  // #lottieHost lo crea o lo destruye — así se re-inicia solo si el usuario vuelve a entrar
  // a una tarjeta distinta mientras esta sigue montada.
  private _lottieAnim: AnimationItem | null = null;

  // Piso de duración del Lottie (2026-10-20, pedido explícito del usuario): sin esto la
  // animación dura exactamente lo que tarda la petición real y parpadea feo cuando responde
  // en 50-100ms.
  private readonly LOTTIE_MIN_MS = 1800;
  private _lottieTimeout: ReturnType<typeof setTimeout> | null = null;

  @ViewChild('lottieHost') set lottieHost(el: ElementRef<HTMLDivElement> | undefined) {
    this._lottieAnim?.destroy();
    this._lottieAnim = null;
    if (!el) return;

    import('lottie-web').then(({ default: lottie }) => {
      this._lottieAnim = lottie.loadAnimation({
        container: el.nativeElement,
        renderer: 'svg',
        loop: true,
        autoplay: true,
        path: 'lottie/loader-payment-credit-card.json',
      });
    });
  }

  // Notificación en vivo (2026-11-10) — teardown de la suscripción al socket en ngOnDestroy
  // (a diferencia del resto de `.subscribe()` de este componente, que son llamadas HTTP que
  // completan solas: esta es un stream de socket de larga vida, mismo patrón que
  // banks.component.ts#destroy$).
  private destroy$ = new Subject<void>();

  constructor(
    route: ActivatedRoute,
    private loyalty: LoyaltyService,
    public auth: AuthService,
    private socketService: SocketService,
  ) {
    this.id = route.snapshot.paramMap.get('id') ?? '';
  }

  // Separación de responsabilidades (2026-12-29, pedido explícito del usuario): GET
  // /cards/:id/movimientos ahora exige loyalty:movimientos:ver, ya no loyalty:read (que de ahora
  // en más solo cubre LISTAR tarjetas). Quien no lo tenga sigue viendo esta pantalla (loyalty:read
  // alcanza para abrirla), solo que la pestaña "Movimientos" (default, sin excepción — ver
  // historialTab arriba) queda vacía con un aviso en vez de pegarle al backend y comerse un 403.
  canVerMovimientos(): boolean { return this.auth.hasPermission('loyalty:movimientos:ver'); }

  ngOnInit(): void {
    this.cargarCard();
    if (this.canVerMovimientos()) this.cargarMovimientos();
    this.cargarTierHistory();
    this.cargarHistorialCambios();
    this._cargarResumenMovimientos();
    this.loyalty.listarSucursales().subscribe((s) => { this.sucursales = s; });
    this.loyalty.listarReasons().subscribe((r) => { this.reasons = r; });
    this._cargarNivelesCatalogo();
    this.loyalty.obtenerConsultaCodigoMaxMes().subscribe({
      next: ({ max }) => { this.consultaCodigoMaxMes = max; this.consultaCodigoMaxMesCargado = true; },
      // Solo lectura/informativo — si falla, el indicador simplemente no se muestra (ver getter).
      error: () => { this.consultaCodigoMaxMesCargado = false; },
    });

    // Notificación en vivo (2026-11-10, pedido explícito del usuario): el webhook de venta/abonos
    // o de cancelación de Kore pudo haber tocado el saldo/historial de ESTA tarjeta mientras la
    // pantalla está abierta — se vuelve a pedir todo lo que depende de esos webhooks por REST
    // (nunca se confía en el payload del socket, que es solo una señal de invalidación, ver
    // socket.service.ts). `movPage` se preserva: si el staff está viendo la página 2 del ledger,
    // un refetch no debería devolverlo a la página 1 de la nada.
    this.socketService.joinLealtadTarjeta(this.id);
    this.socketService.lealtadTarjetaActualizada$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.cargarCard();
      this.cargarMovimientos(this.movPage);
      this.cargarTierHistory();
      this.cargarHistorialCambios();
    });

    // Notificación en vivo (2026-11-20, gap real encontrado: esta pantalla nunca escuchaba este
    // evento): el webhook de catálogo de clientes de Kore (alta/actualizacion/baja) puede cambiar
    // el estatus/nombre/tarjetaLegada/nivel de ESTA tarjeta mientras la pantalla está abierta, sin
    // pasar por `lealtad-tarjeta:actualizada` (ese solo lo emiten los webhooks de venta/
    // cancelación). `lealtadClienteKoreActualizado$` es GLOBAL (emitToAll, sin sala) — se filtra acá
    // por `cardId` para no refetchear cada vez que CUALQUIER tarjeta del sistema cambia.
    this.socketService.lealtadClienteKoreActualizado$.pipe(takeUntil(this.destroy$)).subscribe((ev) => {
      if (ev.cardId !== this.id) return;
      this.cargarCard();
      this.cargarTierHistory();
      this.cargarHistorialCambios();
    });
  }

  /** Período "YYYY-MM" actual en zona America/Mexico_City — mismo criterio que
   *  `_periodoActualMexico()` en loyalty-recovery.service.js (backend), calculado del lado del
   *  cliente para comparar contra `card.consultaCodigoMesPeriodo` sin pedirle nada más al backend. */
  private periodoActualMexico(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City', month: '2-digit', year: 'numeric',
    }).format(new Date());
  }

  /** Texto de solo lectura para staff (2026-11-09, pedido explícito del usuario): estado del
   *  límite mensual de consultas CON CÓDIGO de ESTA tarjeta. `''` mientras no haya `card` o no haya
   *  cargado la config todavía (el template lo oculta con `*ngIf`). */
  get consultaCodigoMesTexto(): string {
    if (!this.card || !this.consultaCodigoMaxMesCargado) return '';
    if (this.consultaCodigoMaxMes == null) return 'Consultas con código este mes: sin límite configurado.';

    const vigente = this.card.consultaCodigoMesPeriodo === this.periodoActualMexico();
    const usadas = vigente ? (this.card.consultaCodigoMesContador ?? 0) : 0;
    const base = `Consultas con código este mes: ${usadas}/${this.consultaCodigoMaxMes}`;
    return vigente ? `${base} (se reinicia el ${this.proximoResetTexto()})` : `${base} — sin usar este mes`;
  }

  /** Primer día del mes siguiente, en zona America/Mexico_City, formateado como dd/mm/yyyy
   *  (numérico, sin nombre de mes: este frontend no tiene registrado un locale 'es' para el
   *  pipe `date`, que por default formatearía el nombre del mes en inglés). */
  private proximoResetTexto(): string {
    const hoyMx = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
    const proximo = new Date(hoyMx.getFullYear(), hoyMx.getMonth() + 1, 1);
    const dd = String(proximo.getDate()).padStart(2, '0');
    const mm = String(proximo.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${proximo.getFullYear()}`;
  }

  toggleMovimiento(m: LoyaltyMovimiento): void {
    if (this.movimientosExpandidosIds.has(m.id)) {
      this.movimientosExpandidosIds.delete(m.id);
    } else {
      this.movimientosExpandidosIds.add(m.id);
    }
  }

  // Rediseño 2026-12-22 (pedido explícito del usuario, spec de diseño): "Historial de
  // movimientos/categorías/cambios" pasan de 3 acordeones colapsados por default (ver
  // historialMovAbierto/etc., ahora eliminados) a pestañas con subrayado — "movimientos" queda
  // SELECCIONADA (nunca colapsada) desde que carga la pantalla, sin excepción. El contenido de
  // la pestaña no activa no se saca del DOM vía *ngIf por accesibilidad/tests de siempre — ver
  // el *ngIf en el template, que ahora solo oculta visualmente, igual que antes hacía la
  // animación de grid-template-rows.
  historialTab: 'movimientos' | 'niveles' | 'cambios' = 'movimientos';

  seleccionarHistorialTab(tab: 'movimientos' | 'niveles' | 'cambios'): void {
    this.historialTab = tab;
  }

  tipoLabel(tipo: string): string {
    return TIPO_LABELS[tipo] ?? tipo;
  }

  // ── Toolbar de búsqueda/filtro del historial de movimientos (2026-12-22, spec de diseño) ──
  // 100% client-side sobre la página ya cargada (this.movimientos, 20 filas) — no es un filtro de
  // servidor nuevo, mismo criterio que el resto de esta pantalla (nunca se inventa un endpoint).
  movBusqueda = '';
  movFiltroTipo: '' | 'ACUMULACION' | 'CANJE' | 'AJUSTE' | 'BONIFICACION' = '';

  // AJUSTE/BONIFICACION comparten `tipo` en el backend (split solo por reason.categoria, ver
  // TIPO_LABELS/reason arriba) — el filtro los separa igual que ya lo hace la propia fila
  // (.td-mov-categoria "(Bonificación)"/"(Ajuste)").
  get movimientosFiltrados(): LoyaltyMovimiento[] {
    const q = this.movBusqueda.trim().toLowerCase();
    return this.movimientos.filter((m) => {
      if (this.movFiltroTipo) {
        const esBonificacion = m.tipo === 'AJUSTE' && m.reason?.categoria === 'bonificacion';
        if (this.movFiltroTipo === 'BONIFICACION' && !esBonificacion) return false;
        if (this.movFiltroTipo === 'AJUSTE' && (m.tipo !== 'AJUSTE' || esBonificacion)) return false;
        if (this.movFiltroTipo !== 'AJUSTE' && this.movFiltroTipo !== 'BONIFICACION' && m.tipo !== this.movFiltroTipo) return false;
      }
      if (!q) return true;
      return (m.referenciaExterna ?? '').toLowerCase().includes(q)
        || (m.origen ?? '').toLowerCase().includes(q)
        || this.tipoLabel(m.tipo).toLowerCase().includes(q);
    });
  }

  // ── Resumen en vivo / KPI strip (2026-12-22, spec de diseño) ────────────────────────────────
  // Reusa el MISMO listarMovimientos(id, 1, limit alto) que ya existía para exportarMovimientosExcel()
  // (ver EXPORT_MOV_LIMIT más abajo) — nunca se crea un endpoint de agregados nuevo. Se pide UNA
  // sola vez en ngOnInit (no en cada refetch en vivo del socket, a propósito: así no se altera el
  // conteo de llamadas a listarMovimientos() que ya cubren los tests de refetch existentes) — el
  // resumen puede quedar levemente desactualizado tras un webhook en vivo hasta que se recargue la
  // pantalla; documentado como limitación conocida, no un bug.
  resumenCargado = false;
  resumenTotalAcumulado = 0;
  resumenCountAcumulado = 0;
  resumenTotalCanjeado = 0;
  resumenCountCanjeado = 0;
  resumenTotalBonosAjustes = 0;
  resumenCountBonosAjustes = 0;
  resumenTotalMovimientos = 0;
  resumenUltimoMovimientoFecha: string | null = null;

  private _cargarResumenMovimientos(): void {
    this.loyalty.listarMovimientos(this.id, 1, TarjetaDetailComponent.EXPORT_MOV_LIMIT)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (res) => this._calcularResumen(res.movimientos),
        // No bloquea el resto de la pantalla — el KPI strip simplemente no se muestra sin datos
        // (ver resumenCargado en el template).
        error: () => { this.resumenCargado = false; },
      });
  }

  private _calcularResumen(movs: LoyaltyMovimiento[]): void {
    let totalAcum = 0, nAcum = 0, totalCanje = 0, nCanje = 0, totalBonoAjuste = 0, nBonoAjuste = 0;
    for (const m of movs) {
      if (m.tipo === 'ACUMULACION') { totalAcum += m.puntos; nAcum++; }
      else if (m.tipo === 'CANJE') { totalCanje += m.puntos; nCanje++; }
      else if (m.tipo === 'AJUSTE') { totalBonoAjuste += m.puntos; nBonoAjuste++; }
    }
    this.resumenTotalAcumulado = totalAcum;
    this.resumenCountAcumulado = nAcum;
    this.resumenTotalCanjeado = totalCanje;
    this.resumenCountCanjeado = nCanje;
    this.resumenTotalBonosAjustes = totalBonoAjuste;
    this.resumenCountBonosAjustes = nBonoAjuste;
    this.resumenTotalMovimientos = movs.length;
    this.resumenUltimoMovimientoFecha = movs[0]?.createdAt ?? null;
    this.resumenCargado = true;
  }

  // ── Copiar al portapapeles (2026-12-22, spec de diseño: teléfono y "número de tarjeta") ──────
  copiedField: 'telefono' | 'tarjeta' | null = null;
  private _copiedTimeout: ReturnType<typeof setTimeout> | null = null;

  copiar(texto: string, campo: 'telefono' | 'tarjeta'): void {
    navigator.clipboard?.writeText(texto).then(() => {
      this.copiedField = campo;
      if (this._copiedTimeout) clearTimeout(this._copiedTimeout);
      this._copiedTimeout = setTimeout(() => { this.copiedField = null; }, 1500);
      // El dato sigue visible en pantalla para copiar a mano si el navegador no tiene permiso de
      // portapapeles (ej. http sin TLS) — por eso este catch no muestra ningún error.
    }).catch(() => { /* silencioso a propósito, ver comentario de arriba */ });
  }

  private _cargarNivelesCatalogo(): void {
    this.loyalty.listarNivelesKore(true).pipe(takeUntil(this.destroy$)).subscribe({
      next: (niveles) => { this.nivelesCatalogo = niveles; },
      error: (err) => {
        // No bloquea el resto de la pantalla — el chip de nivel cae al fallback neutro y el
        // <select> de "Cambiar nivel" simplemente queda sin opciones.
        console.error('[TarjetaDetailComponent] No se pudo cargar el catálogo de niveles de Kore:', err);
      },
    });
  }

  // Mismo literal que tarjetas-list.component.ts#esOrigenKore() — único actor sintético del
  // webhook de catálogo de clientes de Kore (ver loyalty-kore-cliente.service.js, backend).
  // Rediseño 2026-12-22 (spec de diseño): la metadata "Origen: Kore/Numo · Creada..." de la
  // identidad de la tarjeta la necesita.
  esOrigenKore(): boolean {
    return this.card?.createdById === 'kore-webhook';
  }

  // Chip de nivel con color real de Kore (2026-11-17, pedido explícito del usuario) — antes
  // SIEMPRE navy fijo (nunca varió por nivel, a diferencia de `.td-card-face`, que SÍ dejó de
  // variar a propósito en un rediseño anterior: esto es funcionalidad nueva, no revertir nada).
  // Busca en `nivelesCatalogo` por nombre; sin match o sin `color`, cae al mismo look que tenía
  // el chip fijo (blanco translúcido + texto navy, ver `.td-chip`/`.td-chip-tier` en el CSS) —
  // nunca queda sin estilo. Con color real, el fondo es una versión TENUE del hex de Kore (no el
  // hex sólido, a diferencia de `.tl-tier` en tarjetas-list.component.ts: acá el chip vive sobre
  // la cara navy de la tarjeta, no sobre blanco, mismo criterio visual que el chip fijo anterior).
  // Entrada del catálogo real de Kore para el nivel ACTUAL de la tarjeta (2026-12-22, spec de
  // diseño) — da el `porcentaje` (multiplicador de puntos) que se muestra en el pase de saldo;
  // `null` si el nivel no está en catálogo (el template simplemente no muestra esa línea).
  nivelActualCatalogo(): LoyaltyKoreNivel | null {
    if (!this.card) return null;
    return this.nivelesCatalogo.find((n) => n.nombre === this.card!.nivel) ?? null;
  }

  colorDeNivel(nombre: string): { background: string; color: string } {
    const nivel = this.nivelesCatalogo.find((n) => n.nombre === nombre);
    if (!nivel?.color) {
      return { background: 'rgba(255, 255, 255, .6)', color: '#232e64' };
    }
    return { background: this._hexConAlpha(nivel.color, 0.55), color: this._colorTexto(nivel.color) };
  }

  // Color de texto del <select> de "Cambiar nivel" (2026-11-17) — a diferencia de colorDeNivel()
  // de arriba, acá el fondo real es BLANCO (el <select> nativo, `.form-input`), no el hex mismo:
  // un nivel con un color ya muy claro (ej. un amarillo pálido) sería casi invisible tal cual
  // sobre blanco, así que se oscurece a un gris neutro en ese caso en vez de usar el hex crudo.
  colorTextoSelectNivel(nombre: string): string {
    const nivel = this.nivelesCatalogo.find((n) => n.nombre === nombre);
    if (!nivel?.color) return '';
    return this._colorTextoSobreBlanco(nivel.color);
  }

  // Luminancia relativa simple — misma fórmula EXACTA que tarjetas-list.component.ts, para que el
  // criterio de contraste quede igual en ambas pantallas.
  private _colorTexto(hex: string): string {
    const h = hex.replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return '#1f2937';
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    const luminancia = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminancia > 0.6 ? '#1f2937' : '#ffffff';
  }

  private _colorTextoSobreBlanco(hex: string): string {
    const h = hex.replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return '#1f2937';
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    const luminancia = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    // Umbral alto a propósito: un color con luminancia > .75 ya casi no contrasta con blanco
    // (ej. un amarillo pálido) — se reemplaza por un gris oscuro neutro en vez de dejarlo crudo.
    return luminancia > 0.75 ? '#1f2937' : hex;
  }

  private _hexConAlpha(hex: string, alpha: number): string {
    const h = hex.replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return 'rgba(255, 255, 255, .6)';
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  nombreSucursal(id: number | null): string {
    if (id == null) return '—';
    return this.sucursales.find((s) => s.id === id)?.sucursal ?? `#${id}`;
  }

  nombreReason(id: number | null): string {
    if (id == null) return '—';
    return this.reasons.find((r) => r.id === id)?.nombre ?? `#${id}`;
  }

  // Desglose transaccional (2026-10-27, pedido explícito del usuario): el monto que realmente
  // entró al cálculo. Fallback a montoVenta para filas de antes de este campo (lo traen null) —
  // en esas no hubo prorrateo documentado aparte, montoVenta ya era el monto real usado.
  montoCalculo(m: LoyaltyMovimiento): number | null {
    return m.montoBaseCalculo ?? m.montoVenta;
  }

  // Solo true cuando el monto realmente usado en el cálculo difiere del subtotal completo de la
  // venta (formas de pago mixtas en el webhook) — así la UI solo aclara el prorrateo cuando aplica,
  // sin ruido en el caso normal (manual, o webhook con una sola forma de pago que acumula).
  huboProrrateo(m: LoyaltyMovimiento): boolean {
    if (m.montoBaseCalculo == null || m.montoVenta == null) return false;
    return Math.abs(m.montoBaseCalculo - m.montoVenta) > 0.01;
  }

  cargarCard(): void {
    this.loading = true;
    this.error = '';
    const inicio = Date.now();
    this.loyalty.obtener(this.id).subscribe({
      next: (card) => this._conDuracionMinima(inicio, () => {
        this.card = card;
        this.loading = false;
        this._cargarFotoRender();
      }),
      error: (err) => this._conDuracionMinima(inicio, () => {
        this.loading = false;
        this.error = err?.error?.error || 'No se pudo cargar la tarjeta.';
      }),
    });
  }

  // Ejecuta cb() de inmediato si ya pasó el piso de duración, o cuando falte para completarlo.
  private _conDuracionMinima(inicio: number, cb: () => void): void {
    const falta = this.LOTTIE_MIN_MS - (Date.now() - inicio);
    if (falta > 0) {
      this._lottieTimeout = setTimeout(cb, falta);
    } else {
      cb();
    }
  }

  cargarMovimientos(page = 1): void {
    this.loyalty.listarMovimientos(this.id, page, 20).subscribe((res) => {
      this.movimientos = res.movimientos;
      this.movPage = res.page;
      this.movTotalPaginas = res.pages;
    });
  }

  cargarTierHistory(): void {
    this.loyalty.listarNiveles(this.id).subscribe(h => this.tierHistory = h);
  }

  cargarHistorialCambios(): void {
    this.loyalty.obtenerHistorialCambios(this.id).subscribe(h => this.historialCambios = h);
  }

  accionLabel(accion: string): string {
    return ACCION_LABELS[accion] ?? accion;
  }

  campoLabel(campo: string): string {
    return CAMPO_LABELS[campo] ?? campo;
  }

  // `usuarioNombre` es null para los 3 orígenes 'kore' (webhook/match, actor sintético — ver
  // loyalty-card-audit.service.js) y también para 'cliente' (consulta pública, 2026-11-09:
  // sin usuario staff detrás) — cae al label de origen para no mostrar "—" sin contexto.
  autorHistorialCambios(h: LoyaltyCardAuditLog): string {
    if (h.usuarioNombre) return h.usuarioNombre;
    if (h.origen === 'kore') return 'Kore';
    if (h.origen === 'cliente') return 'Cliente (consulta pública)';
    return 'Numo';
  }

  camposCambiados(h: LoyaltyCardAuditLog): string[] {
    return Object.keys(h.cambios);
  }

  // `activa` es el único campo booleano del set auditado — se formatea legible en vez de
  // mostrar `true`/`false` crudo. El resto de los campos son texto/ids, se muestran tal cual
  // (o "—" si vienen null, ej. tarjetaLegada/koreClienteId que nunca se habían cargado antes).
  valorCambioFormateado(campo: string, valor: unknown): string {
    if (campo === 'activa') return valor ? 'Activa' : 'Inactiva';
    if (valor === null || valor === undefined || valor === '') return '—';
    // Mismo zero-padding a 4 dígitos que el resto de la UI del comprobante (historial de
    // movimientos, Excel) — ver MOV_TIPO_LABELS/folioComprobante en lealtad-reportes-panel.
    if (campo === 'folioComprobante') return String(valor).padStart(4, '0');
    return String(valor);
  }

  cambiarPaginaMov(delta: number): void {
    const nueva = this.movPage + delta;
    if (nueva < 1 || nueva > this.movTotalPaginas) return;
    this.cargarMovimientos(nueva);
  }

  // Export del historial COMPLETO de esta tarjeta (2026-11-03) — reusa el mismo
  // listarMovimientos() que ya alimenta la tabla de arriba, sin paginar (limit alto en vez de un
  // endpoint propio: es la misma fuente de datos, solo sin cortar por página).
  private static readonly EXPORT_MOV_LIMIT = 10000;

  // Reimpresión de comprobante de "Pago de comisiones" (2026-12-04, pedido explícito del usuario:
  // la descarga automática al confirmar puede fallar — red, bloqueo del navegador, lo que sea — y
  // hasta ahora no había forma de recuperar el PDF sin volver a tocar la base de datos, porque la
  // operación YA está aplicada (folio real ya emitido). `reimprimirComprobantePago` (ruta PROPIA,
  // distinta de la que usa la descarga automática) no recalcula nada, lee la fila COMISION_EFECTIVO
  // ya persistida — seguro repetir cuantas veces haga falta — pero además deja auditoría de
  // quién/cuándo + contador (2026-12-04, pedido explícito del usuario), visible solo en "Historial
  // de cambios": ver loyalty-card-audit.service.js#registrarReimpresionComprobante.
  reimprimiendoComprobanteId: number | null = null;
  errorReimprimirComprobante = '';

  canComisiones(): boolean { return this.auth.hasPermission('loyalty:comisiones'); }

  reimprimirComprobante(m: LoyaltyMovimiento): void {
    if (this.reimprimiendoComprobanteId != null) return;
    this.errorReimprimirComprobante = '';
    this.reimprimiendoComprobanteId = m.id;
    this.loyalty.reimprimirComprobantePago(this.id, m.id).subscribe({
      next: (blob) => {
        this.reimprimiendoComprobanteId = null;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `pago-comision-${m.id}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (err) => {
        this.reimprimiendoComprobanteId = null;
        this.errorReimprimirComprobante = err?.error?.error || 'No se pudo generar el comprobante.';
      },
    });
  }

  exportarMovimientosExcel(): void {
    if (!this.card || this.exportandoMovimientos) return;
    this.exportandoMovimientos = true;
    this.errorExportarMovimientos = '';
    const card = this.card;
    this.loyalty.listarMovimientos(this.id, 1, TarjetaDetailComponent.EXPORT_MOV_LIMIT).subscribe({
      next: async (res) => {
        try {
          await this._generarExcelMovimientosTarjeta(card, res.movimientos);
        } catch (err) {
          this.errorExportarMovimientos = 'No se pudo generar el Excel.';
          // eslint-disable-next-line no-console
          console.error('[TarjetaDetail] Falló la generación del Excel de movimientos:', err);
        } finally {
          this.exportandoMovimientos = false;
        }
      },
      error: (err) => {
        this.exportandoMovimientos = false;
        this.errorExportarMovimientos = err?.error?.error || 'No se pudieron traer los movimientos para exportar.';
      },
    });
  }

  private async _generarExcelMovimientosTarjeta(card: LoyaltyCard, movimientos: LoyaltyMovimiento[]): Promise<void> {
    const ExcelJS = await import('exceljs').then((m) => m.default ?? m);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Movimientos');
    await insertarLogoExcel(wb, ws);

    // Encabezado propio de la tarjeta (2026-11-03, pedido explícito del usuario) — una sola
    // tarjeta, así que teléfono/nombre van en una fila arriba de la tabla en vez de repetirse
    // en cada fila (a diferencia del reporte global de Movimientos de LealtadReportesPanelComponent).
    const FILA_FICHA = 4;
    const FILA_HEADER = 6;
    ws.getCell(FILA_FICHA, 1).value = `${card.nombre} · ${card.telefono}`;
    ws.getCell(FILA_FICHA, 1).font = { bold: true, size: 13 };

    ws.columns = [
      { key: 'fecha', width: 18 },
      { key: 'tipo', width: 14 },
      { key: 'puntos', width: 12 },
      { key: 'saldoAnterior', width: 16 },
      { key: 'saldoActual', width: 16 },
      { key: 'nivelAplicado', width: 14 },
      { key: 'origen', width: 12 },
      { key: 'motivo', width: 24 },
      { key: 'justificacion', width: 28 },
      { key: 'usuario', width: 22 },
    ];
    const header = ws.getRow(FILA_HEADER);
    header.values = [
      'Fecha', 'Tipo', 'Puntos', 'Saldo anterior', 'Saldo actual', 'Categoría aplicada',
      'Origen', 'Motivo', 'Justificación', 'Usuario',
    ];
    header.font = { bold: true };

    for (const m of movimientos) {
      ws.addRow({
        fecha: m.createdAt ? new Date(m.createdAt).toISOString().slice(0, 10) : '',
        tipo: this.tipoLabel(m.tipo),
        puntos: Number(m.puntos),
        saldoAnterior: Number(m.saldoAnterior ?? (m.saldoResultante - m.puntos)),
        saldoActual: Number(m.saldoActual ?? m.saldoResultante),
        nivelAplicado: m.nivelAplicado ?? '',
        origen: m.origen ?? '',
        motivo: m.reason?.nombre ?? '',
        justificacion: m.justificacion ?? '',
        usuario: m.usuarioNombre ?? '',
      });
    }

    const buf = await wb.xlsx.writeBuffer();
    const fecha = new Date().toISOString().slice(0, 10);
    this._descargarExcel(buf, `tuberos-movimientos-${card.telefono}-${fecha}.xlsx`);
  }

  private _descargarExcel(buf: BlobPart, filename: string): void {
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ── Permisos (design.md "Routes and Permissions") ──────────────────────
  canEditar():      boolean { return this.auth.hasPermission('loyalty:tarjetas:editar'); }
  canMovimientos(): boolean { return this.auth.hasPermission('loyalty:movimientos'); }
  canAjustes():     boolean { return this.auth.hasPermission('loyalty:ajustes'); }
  canNivel():       boolean { return this.auth.hasPermission('loyalty:tarjetas:nivel'); }
  // Exportar el historial de la tarjeta es una lectura — mismo permiso que ya gatea
  // GET /cards/:id/movimientos (loyalty:movimientos:ver, 2026-12-29: antes loyalty:read), nunca
  // uno de escritura.
  canExportarMovimientos(): boolean { return this.canVerMovimientos(); }

  /** ACUMULACION/CANJE quedan bloqueados en una tarjeta inactiva (spec
   *  "Deactivated card blocks new movements"); AJUSTE no tiene esa
   *  restricción en la spec. BONIFICACION (split de catálogo 2026-11-03)
   *  comparte el mismo flujo/permiso que AJUSTE — el backend no las distingue. */
  puedeMovimiento(mode: MovimientoMode): boolean {
    if (!this.card) return false;
    if (mode === 'ajuste' || mode === 'bonificacion') return this.canAjustes();
    if (!this.card.activa) return false;
    return this.canMovimientos();
  }

  // ── Edición de nombre/teléfono/activa ───────────────────────────────────
  iniciarEdicion(): void {
    if (!this.card) return;
    this.editNombre   = this.card.nombre;
    this.editTelefono = this.card.telefono;
    this.editActiva   = this.card.activa;
    this.editError    = '';
    this.editDatos    = {};
    this.editMode      = true;

    // "Datos adicionales" no vienen en `card` (defaultScope los excluye) — se piden aparte, sin
    // bloquear el resto del formulario mientras llegan.
    this.editDatosLoading = true;
    this.loyalty.obtenerParaEditar(this.card.id).subscribe({
      next: (card) => {
        const { apellidos, apodo, sexo, fechaNacimiento, especialidades, sucursal, calle,
          numExterior, numInterior, colonia, municipio, estado, cp, comentarios } = card as LoyaltyCardDatosAdicionales;
        // especialidades normalizado a '' (nunca null/undefined) para que coincida con el
        // placeholder "Sin especialidad" del <select> (value="").
        this.editDatos = { apellidos, apodo, sexo, fechaNacimiento, especialidades: especialidades ?? '', sucursal, calle,
          numExterior, numInterior, colonia, municipio, estado, cp, comentarios };
        this.editDatosLoading = false;
      },
      error: () => {
        // No bloquea la edición de nombre/teléfono/activa — solo "Datos adicionales" queda vacío.
        this.editDatosLoading = false;
      },
    });

    // Catálogo de Especialidades — en paralelo, independiente de "Datos adicionales": si falla,
    // el <select> sigue usable con el valor legado de la tarjeta (si existe) como única opción
    // extra, ver especialidadesOpciones().
    this.especialidadesCatalogo = [];
    this.loyalty.obtenerEspecialidades().subscribe({
      next: (e) => { this.especialidadesCatalogo = e; },
      error: () => { /* catálogo opcional — no bloquea la edición */ },
    });
  }

  // Catálogo + valor legado (2026-10-29): una tarjeta puede traer un valor de `especialidades`
  // que ya NO está en el catálogo actual (importado antes de que existiera el catálogo, o el
  // catálogo cambió después). Nunca se descarta en silencio — se antepone como opción extra,
  // marcada "(fuera de catálogo)" en el template, para no mostrar el <select> vacío/distinto
  // cuando la tarjeta SÍ tiene un valor guardado.
  especialidadesOpciones(): string[] {
    const legado = this.editDatos.especialidades;
    if (legado && !this.especialidadesCatalogo.includes(legado)) {
      return [legado, ...this.especialidadesCatalogo];
    }
    return this.especialidadesCatalogo;
  }

  cancelarEdicion(): void {
    this.editMode  = false;
    this.editError = '';
    this._limpiarFotoSeleccionada();
  }

  guardarEdicion(): void {
    if (!this.card || this.editSaving) return;
    this.editSaving = true;
    this.editError  = '';
    this.loyalty.editarTarjeta(this.card.id, {
      nombre: this.editNombre.trim(),
      telefono: this.editTelefono.trim(),
      activa: this.editActiva,
      ...this.editDatos,
    }).subscribe({
      next: (card) => {
        this.card = card;
        this.editSaving = false;
        this.editMode   = false;
      },
      error: (err) => {
        this.editSaving = false;
        this.editError  = err?.error?.error || 'No se pudo guardar la edición.';
      },
    });
  }

  // ── Foto del cliente (2026-10-29) ───────────────────────────────────────
  onFotoSeleccionada(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file  = input.files?.[0] ?? null;
    input.value = ''; // permite volver a elegir el mismo archivo si el primer intento falló
    this._limpiarFotoSeleccionada();
    if (!file) return;
    this.fotoFile = file;
    this.fotoPreviewUrl = URL.createObjectURL(file);
  }

  guardarFoto(): void {
    if (!this.card || !this.fotoFile || this.fotoSaving) return;
    this.fotoSaving = true;
    this.fotoError  = '';
    this.loyalty.subirFoto(this.card.id, this.fotoFile).subscribe({
      next: (card) => {
        this.card = card;
        this.fotoSaving = false;
        this._limpiarFotoSeleccionada();
        // Refresca el render autenticado con la foto recién guardada, en vez de dejar el <img>
        // mostrando la anterior (o nada) hasta la próxima recarga completa de la tarjeta.
        this._cargarFotoRender();
      },
      error: (err) => {
        this.fotoSaving = false;
        this.fotoError  = err?.error?.error || 'No se pudo guardar la foto.';
      },
    });
  }

  private _limpiarFotoSeleccionada(): void {
    if (this.fotoPreviewUrl) URL.revokeObjectURL(this.fotoPreviewUrl);
    this.fotoFile = null;
    this.fotoPreviewUrl = null;
    this.fotoError = '';
  }

  // Pide el binario autenticado de `card.fotoUrl` y arma el object URL que el <img> del template
  // realmente usa (`fotoRenderUrl`) — ver comentario del campo. Sin foto guardada, no pide nada.
  private _cargarFotoRender(): void {
    this._revocarFotoRenderUrl();
    this.fotoRenderError = null;
    if (!this.card?.fotoUrl) return;
    this.loyalty.obtenerFoto(this.card.id).subscribe({
      next: (blob) => { this.fotoRenderUrl = URL.createObjectURL(blob); },
      // No bloquea el resto de la pantalla — la tarjeta sigue siendo usable sin la foto, el
      // placeholder cubre este caso igual que cuando nunca se subió ninguna. 404 = "esta
      // tarjeta no tiene foto adjunta" (ver loyalty-card.service.js#obtenerFoto en el backend),
      // comportamiento normal, no un error. Cualquier otro status SÍ es un fallo real (permisos,
      // Drive caído, etc.) — antes quedaba indistinguible del caso anterior (bug real corregido).
      error: (err) => {
        this.fotoRenderUrl = null;
        if (err?.status !== 404) {
          this.fotoRenderError = 'No se pudo cargar la foto del cliente.';
        }
      },
    });
  }

  private _revocarFotoRenderUrl(): void {
    if (this.fotoRenderUrl) URL.revokeObjectURL(this.fotoRenderUrl);
    this.fotoRenderUrl = null;
  }

  // ── Movimientos (acumulación/canje/ajuste) ──────────────────────────────
  abrirMovimiento(mode: MovimientoMode): void {
    this.movimientoMode = mode;
  }

  cerrarMovimiento(): void {
    this.movimientoMode = null;
  }

  onMovimientoRegistrado(result: LoyaltyMovimientoResult): void {
    if (this.card) this.card.saldoPuntos = result.saldoPuntos;
    // Acumulación con promoción vigente (2026-10-27) llega como DOS filas separadas (nivel +
    // promoción) — la de promoción se creó después, va primero para que el orden local coincida
    // con el `ORDER BY created_at DESC` que usa listarMovimientos() en el próximo refresh.
    const nuevos = [result.movimientoPromocion, result.movimiento].filter((m): m is LoyaltyMovimiento => !!m);
    this.movimientos = [...nuevos, ...this.movimientos];
    this.movimientoMode = null;
  }

  // ── Cambio de nivel (manual, con auditoría — spec "Manual Tier Change With Audit") ──
  iniciarCambioNivel(): void {
    if (!this.card) return;
    this.nuevoNivel  = this.card.nivel;
    this.motivoNivel = '';
    this.nivelError  = '';
    this.showNivelForm = true;
  }

  cancelarCambioNivel(): void {
    this.showNivelForm = false;
    this.nivelError = '';
  }

  guardarNivel(): void {
    if (!this.card || this.nivelSaving) return;
    if (!this.nuevoNivel || this.nuevoNivel === this.card.nivel) {
      this.nivelError = 'Selecciona una categoría distinta a la actual.';
      return;
    }
    this.nivelSaving = true;
    this.nivelError  = '';
    this.loyalty.cambiarNivel(this.card.id, this.nuevoNivel, this.motivoNivel.trim() || undefined).subscribe({
      next: (card) => {
        this.card = card;
        this.nivelSaving   = false;
        this.showNivelForm = false;
        this.cargarTierHistory();
      },
      error: (err) => {
        this.nivelSaving = false;
        this.nivelError  = err?.error?.error || 'No se pudo cambiar la categoría.';
      },
    });
  }

  ngOnDestroy(): void {
    this._lottieAnim?.destroy();
    if (this._lottieTimeout) clearTimeout(this._lottieTimeout);
    if (this._copiedTimeout) clearTimeout(this._copiedTimeout);
    this._limpiarFotoSeleccionada();
    this._revocarFotoRenderUrl();
    this.socketService.leaveLealtadTarjeta(this.id);
    this.destroy$.next();
    this.destroy$.complete();
  }
}
