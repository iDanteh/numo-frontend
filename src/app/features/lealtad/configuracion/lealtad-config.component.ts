import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import {
  LoyaltyService, LoyaltyAdjustmentReason, LoyaltySucursal,
  LoyaltyActualizarSucursalPayload,
  LoyaltyPromotion, LoyaltyKoreConcepto, LoyaltyKoreFormaPago, LoyaltyKoreNivel,
  LoyaltyGuardarOtpWhatsappPayload, LoyaltyBackoffRegeneracionConfig,
  LoyaltyComprobanteComisionesConfig, LoyaltyComisionBonificacionConfig,
} from '../../../core/services/loyalty.service';
import { SocketService } from '../../../core/services/socket.service';
import { ConfigAuditLog } from '../../../core/models/config.model';

/** Entrada de historial ya resuelta para el panel. `claveLabel` quedó del bloque de % por nivel
 *  (REEMPLAZADO 2026-11-06 por "Niveles Kore", ver abajo — el % ya no lo configura Numo) — el tipo
 *  se mantiene opcional por si algún otro panel combinado lo necesita a futuro. */
export type LcHistoryEntry = ConfigAuditLog & { claveLabel?: string };

interface LcHistoryModalState {
  show:    boolean;
  titulo:  string;
  loading: boolean;
  error:   string;
  logs:    LcHistoryEntry[];
}

const EMPTY_HISTORY_MODAL: LcHistoryModalState = {
  show: false, titulo: '', loading: false, error: '', logs: [],
};

/**
 * Rediseño en categorías + buscador (2026-12-07, pedido explícito del usuario: la grilla plana
 * de ~18 tarjetas creció demasiado para escanear a simple vista). Primera versión usaba un
 * acordeón por categoría — el usuario la rechazó (acordeón + colores) y pidió en su lugar un
 * filtro de pills (2026-12-07, segunda iteración): una categoría seleccionada a la vez, sin
 * expandir/colapsar nada. `LcCategoria` es solo metadata del pill (id/título) — el contenido real
 * de cada tarjeta sigue siendo el markup `.lc-section` de siempre, sin tocar, solo reagrupado
 * visualmente vía CSS Grid `order` (ver cardOrder()/categoriaOrder() abajo).
 * `LcCardMeta` es metadata de búsqueda PARALELA a ese markup (título/descripción tal como se ven
 * en pantalla, copiados a mano) — no hay una sola fuente de verdad en el HTML porque cada tarjeta
 * tiene contenido completamente distinto (inputs, tablas, chips), no son datos homogéneos que se
 * puedan *ngFor. Si se edita el título/descripción visible de una tarjeta, hay que actualizar acá
 * también (test `lealtad-config.component.spec.ts` cubre que esto no se desalinee).
 */
interface LcCategoria { id: string; titulo: string; }
interface LcCardMeta { id: string; categoriaId: string; titulo: string; descripcion: string; }

const LC_CATEGORIAS: LcCategoria[] = [
  { id: 'otp',          titulo: 'Verificación por código (OTP)' },
  { id: 'whatsapp',     titulo: 'WhatsApp' },
  { id: 'canje',        titulo: 'Canje y puntos' },
  { id: 'kore',         titulo: 'Niveles y catálogos de Kore' },
  { id: 'ajustes',      titulo: 'Ajustes y promociones' },
  { id: 'comprobantes', titulo: 'Comprobantes y fotos' },
];

const LC_CARDS: LcCardMeta[] = [
  { id: 'consulta-codigo-max-mes', categoriaId: 'otp', titulo: 'Límite de consultas con código',
    descripcion: 'Cuántas veces por mes puede un cliente pedir y confirmar un código nuevo en la consulta pública de puntos.' },
  { id: 'sesion-consulta-usos-max', categoriaId: 'otp', titulo: 'Límite de consultas sin código',
    descripcion: 'Cuántas vistas extra puede hacer un cliente dentro de la misma sesión abierta por un código ya confirmado, sin pedir uno nuevo.' },
  { id: 'backoff-regeneracion', categoriaId: 'otp', titulo: 'Espera al regenerar el código (consulta pública)',
    descripcion: 'Cuánto debe esperar un cliente antes de poder pedir un código nuevo, según cuántas veces lo haya regenerado seguidas.' },
  { id: 'otp-envio-modo', categoriaId: 'otp', titulo: 'Modo de envío de código',
    descripcion: 'Simulado sigue devolviendo el código en la respuesta sin mandar WhatsApp real. Real usa el proveedor configurado.' },
  { id: 'otp-envio-proveedor', categoriaId: 'otp', titulo: 'Proveedor de envío de código',
    descripcion: 'Hoy solo whatsapp tiene credenciales reales configurables.' },
  { id: 'otp-whatsapp', categoriaId: 'whatsapp', titulo: 'Credenciales de WhatsApp',
    descripcion: 'Usadas para mandar el código OTP real: Phone Number ID, WABA ID, Token, App Secret, plantilla, webhook.' },
  { id: 'canje-codigo-vigencia', categoriaId: 'canje', titulo: 'Vigencia del código de canje',
    descripcion: 'Minutos que dura vigente el código de un solo uso para autorizar un canje de puntos como forma de pago en Kore.' },
  { id: 'permitir-saldo-negativo-canje', categoriaId: 'canje', titulo: 'Permitir saldo negativo en canje de puntos (venta)',
    descripcion: 'Si se activa, un cobro puede aplicar más puntos de los que tiene el cliente, dejando su saldo en negativo.' },
  { id: 'niveles-kore', categoriaId: 'kore', titulo: 'Niveles de Kore',
    descripcion: 'Kore gestiona el catálogo completo de niveles, incluyendo el % de acumulación.' },
  { id: 'participacion-sucursal', categoriaId: 'kore', titulo: 'Participación por sucursal',
    descripcion: 'Una sucursal puede dejar de acumular puntos y seguir permitiendo canjes, o viceversa.' },
  { id: 'conceptos-kore', categoriaId: 'kore', titulo: 'Conceptos de Kore (tipos de venta)',
    descripcion: 'Si cada tipo de venta acumula puntos es una decisión propia de Numo.' },
  { id: 'formas-pago-kore', categoriaId: 'kore', titulo: 'Formas de pago de Kore',
    descripcion: 'Acumula puntos y Es Puntos son decisiones propias de Numo sobre cada forma de pago.' },
  { id: 'motivos-ajuste', categoriaId: 'ajustes', titulo: 'Motivos de ajuste',
    descripcion: 'Un motivo desactivado deja de ofrecerse para nuevos ajustes de puntos.' },
  { id: 'catalogo-bonificaciones', categoriaId: 'ajustes', titulo: 'Catálogo de bonificaciones',
    descripcion: 'Bonos y regalos de puntos que se pueden aplicar como ajuste.' },
  { id: 'promociones', categoriaId: 'ajustes', titulo: 'Promociones',
    descripcion: 'Durante su periodo vigente, el % de bono se suma automáticamente al % de la categoría al acumular.' },
  { id: 'especialidades', categoriaId: 'ajustes', titulo: 'Especialidades',
    descripcion: 'Catálogo de referencia para altas futuras de clientes.' },
  { id: 'foto-clientes', categoriaId: 'comprobantes', titulo: 'Foto de clientes',
    descripcion: 'Carpeta de Google Drive donde se guardan las fotos de cliente.' },
  { id: 'comprobante-comisiones', categoriaId: 'comprobantes', titulo: 'Comprobante de Pago de comisiones',
    descripcion: 'RFC, teléfono, fax y correo que se imprimen en el encabezado del comprobante PDF de pago de comisiones.' },
  { id: 'comision-bonificacion', categoriaId: 'comprobantes', titulo: 'Bonificación de Pago de comisiones',
    descripcion: 'Opción A y Opción B de % efectivo/puntos que el cajero elige al pagar una comisión.' },
];

/** Sin tildes/acentos y en minúsculas, para que "codigo" matchee "código" y viceversa. */
function lcNormalizar(valor: string): string {
  return valor.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Entero distinto de 0, o null/vacío para modo manual (rediseño 2026-10-23) — mismo mensaje
 *  que el backend, para feedback instantáneo sin round-trip. Movido a nivel de módulo (2026-11-03,
 *  split de catálogo) — reusado por las dos instancias de ReasonCatalogoSeccion de abajo. */
const MENSAJE_PUNTOS_FIJOS_INVALIDO =
  'Puntos fijos debe ser un número entero distinto de 0 (o dejarse vacío para modo manual).';

function validarPuntosFijos(valor: number | null): string {
  if (valor == null) return '';
  return Number.isInteger(valor) && valor !== 0 ? '' : MENSAJE_PUNTOS_FIJOS_INVALIDO;
}

/**
 * Estado + CRUD de UNA sección del catálogo de motivos (split de catálogo, 2026-11-03, pedido
 * explícito del usuario): "Motivos de ajuste" y "Catálogo de bonificaciones" son dos secciones
 * separadas en la UI sobre el MISMO catálogo físico (`loyalty_adjustment_reasons`, ver
 * loyalty-config.service.js#listarReasons) — una instancia por `categoria`, fijada en el
 * constructor; el usuario nunca la elige en el formulario (la sección donde está parado la
 * determina). Clase aparte (en vez de duplicar 1:1 el bloque de estado/métodos que tenía esta
 * pantalla antes del split) para no triplicar la misma lógica de carga/crear/editar/activar.
 */
class ReasonCatalogoSeccion {
  list: LoyaltyAdjustmentReason[] = [];
  loading = false;
  error = '';
  showNuevo = false;
  // ── Colapsar/expandir la tarjeta (2026-11-20, pedido explícito del usuario) ──
  // Colapsada por default: compartido por "Motivos de ajuste" y "Catálogo de bonificaciones" —
  // ambas instancias de esta clase, cada una con su propio estado — ver mismo criterio en las
  // otras 4 tarjetas con tabla de esta pantalla (sucursales/promociones/catálogos Kore).
  colapsada = true;
  nuevo: { clave: string; nombre: string; puntosFijos: number | null } = { clave: '', nombre: '', puntosFijos: null };
  saving = false;
  editingId: number | null = null;
  edit: { nombre: string; puntosFijos: number | null } = { nombre: '', puntosFijos: null };

  constructor(
    private readonly categoria: 'ajuste' | 'bonificacion',
    private readonly loyalty: LoyaltyService,
    private readonly destroy$: Subject<void>,
  ) {}

  cargar(): void {
    this.loading = true;
    this.loyalty.listarReasons({ categoria: this.categoria }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => { this.list = r; this.loading = false; },
      error: (err) => {
        this.loading = false;
        this.error = err?.error?.error || 'No se pudo cargar el catálogo.';
      },
    });
  }

  abrirNuevo(): void {
    this.nuevo = { clave: '', nombre: '', puntosFijos: null };
    this.error = '';
    this.showNuevo = true;
  }

  cancelarNuevo(): void {
    this.showNuevo = false;
  }

  crear(): void {
    if (this.saving) return;
    const clave = this.nuevo.clave.trim();
    const nombre = this.nuevo.nombre.trim();
    if (!clave || !nombre) {
      this.error = 'Clave y nombre son obligatorios.';
      return;
    }
    const errorPuntos = validarPuntosFijos(this.nuevo.puntosFijos);
    if (errorPuntos) {
      this.error = errorPuntos;
      return;
    }
    this.error = '';
    this.saving = true;
    this.loyalty.crearReason({ clave, nombre, puntosFijos: this.nuevo.puntosFijos, categoria: this.categoria })
      .pipe(takeUntil(this.destroy$)).subscribe({
        next: (r) => {
          this.list = [...this.list, r];
          this.saving = false;
          this.showNuevo = false;
        },
        error: (err) => {
          this.saving = false;
          this.error = err?.error?.error || 'No se pudo crear el motivo.';
        },
      });
  }

  iniciarEdicion(reason: LoyaltyAdjustmentReason): void {
    this.editingId = reason.id;
    this.edit = { nombre: reason.nombre, puntosFijos: reason.puntosFijos ?? null };
    this.error = '';
  }

  cancelarEdicion(): void {
    this.editingId = null;
  }

  guardarEdicion(reason: LoyaltyAdjustmentReason): void {
    if (this.saving) return;
    const nombre = this.edit.nombre.trim();
    if (!nombre) {
      this.error = 'El nombre es obligatorio.';
      return;
    }
    const errorPuntos = validarPuntosFijos(this.edit.puntosFijos);
    if (errorPuntos) {
      this.error = errorPuntos;
      return;
    }
    this.error = '';
    this.saving = true;
    this.loyalty.editarReason(reason.id, { nombre, puntosFijos: this.edit.puntosFijos })
      .pipe(takeUntil(this.destroy$)).subscribe({
        next: (r) => {
          this.list = this.list.map(x => x.id === r.id ? r : x);
          this.saving = false;
          this.editingId = null;
        },
        error: (err) => {
          this.saving = false;
          this.error = err?.error?.error || 'No se pudo guardar el motivo.';
        },
      });
  }

  /** Colapsar/expandir la tarjeta — un solo boolean por instancia, sin estado compartido entre
   *  "Motivos de ajuste" y "Catálogo de bonificaciones" (cada sección guarda el suyo). */
  toggleColapsada(): void {
    this.colapsada = !this.colapsada;
  }

  /** Activar/desactivar sin pasar por el formulario de edición — igual criterio que el toggle de
   *  "Activa" de una tarjeta (tarjeta-detail). */
  toggleActivo(reason: LoyaltyAdjustmentReason): void {
    if (this.saving) return;
    this.saving = true;
    this.loyalty.editarReason(reason.id, { activo: !reason.activo })
      .pipe(takeUntil(this.destroy$)).subscribe({
        next: (r) => {
          this.list = this.list.map(x => x.id === r.id ? r : x);
          this.saving = false;
        },
        error: (err) => {
          this.saving = false;
          this.error = err?.error?.error || 'No se pudo actualizar el estatus del motivo.';
        },
      });
  }
}

/**
 * Configuración de Lealtad (loyalty:config, route guard ya aplicado en
 * lealtad-routing.module.ts) — reemplaza el placeholder de PR5. spec
 * loyalty-config:
 *  - Niveles Kore (2026-11-06, reemplaza el bloque de "% por nivel"): catálogo de solo lectura
 *    espejado de Kore (incluye el % de acumulación, autoritativo de Kore) — Numo solo puede marcar
 *    `esInicial` (qué nivel le toca a una tarjeta nueva).
 *  - Catálogo de motivos de ajuste: crear/editar/activar-desactivar. Un
 *    motivo desactivado deja de ofrecerse en nuevos AJUSTEs (ver
 *    movimiento-modal.component.ts#activeReasons) pero las entradas
 *    históricas conservan su reasonId intacto — nunca se borra un motivo.
 *  - Flags de sucursal: participaLealtad/permiteCanjeLealtad, cada uno
 *    editable de forma independiente.
 *  - Refresco en vivo: configUpdated$ filtrado a sectionClave==='lealtad',
 *    mismo criterio que movimiento-modal.component.ts/
 *    bank-corte-panel.component.ts:74-80.
 */
@Component({
  standalone: false,
  selector: 'app-lealtad-config',
  templateUrl: './lealtad-config.component.html',
  styleUrls: ['./lealtad-config.component.css'],
})
export class LealtadConfigComponent implements OnInit, OnDestroy {
  // ── Niveles Kore (2026-11-06, reemplaza el bloque de "% por nivel") ──
  // Kore pasa a gestionar el catálogo completo de niveles, INCLUYENDO el %
  // de acumulación — Numo ya no configura nada propio para esto. Mismo
  // espíritu que Conceptos Kore/Formas de pago Kore (tabla de solo lectura +
  // botón "Sincronizar con Kore"), con una sola diferencia: acá Numo puede
  // editar `esInicial` (qué nivel le toca a una tarjeta nueva).
  nivelesKore: LoyaltyKoreNivel[] = [];
  nivelesKoreLoading = false;
  nivelesKoreError = '';
  nivelesKoreSyncing = false;
  nivelesKoreSyncMensaje = '';
  nivelesKoreSavingId: number | null = null;
  // Colapsable (2026-12-02, pedido explícito del usuario) — mismo criterio que Conceptos/Formas
  // de pago de Kore: arranca colapsada, el botón de sync solo se muestra expandida.
  nivelesKoreColapsada = true;

  // ── Límite mensual de consultas con código (2026-11-09) ──
  // Blindaje adicional sobre la consulta pública: mismo criterio de UI exacto que Congelamiento
  // arriba (vacío/0 = sin límite, mismo patrón GET/PUT + "Ver historial").
  consultaCodigoMaxMes: number | null = null;
  consultaCodigoMaxMesLoading = false;
  consultaCodigoMaxMesSaving = false;
  consultaCodigoMaxMesError = '';

  // ── Límite de consultas SIN código (2026-11-20) ──
  // Vistas extra dentro de la sesión corta que abre confirmarCodigoConsulta, sin pedir un código
  // nuevo (ver loyalty-recovery.service.js#verConsultaSesion). A diferencia de Congelamiento/
  // Límite de consultas CON código arriba, acá 0 SÍ es un valor válido real (deshabilita las
  // vistas extra de verdad) — nunca "sin límite" (ver loyalty-config.service.js).
  sesionConsultaUsosMax: number | null = null;
  sesionConsultaUsosMaxLoading = false;
  sesionConsultaUsosMaxSaving = false;
  sesionConsultaUsosMaxError = '';

  // ── Backoff de regeneración del código OTP (2026-12-02, pedido explícito del usuario) ──
  // Los 5 campos viajan siempre juntos (sin secretos, sin patch parcial — a diferencia de
  // OtpWhatsapp). Defaults = los mismos valores que vivían hardcodeados antes de hacerse
  // configurable (ver loyalty-config.service.js), para que la grilla nunca arranque en null.
  backoffPaso2Seg: number | null = null;
  backoffPaso3Seg: number | null = null;
  backoffPaso4Seg: number | null = null;
  backoffPaso5Seg: number | null = null;
  backoffResetHoras: number | null = null;
  backoffRegeneracionLoading = false;
  backoffRegeneracionSaving = false;
  backoffRegeneracionError = '';

  // ── Vigencia del código de autorización de canje con Kore (2026-11-13) ──
  // Mismo criterio de UI que Congelamiento/Límite de consultas arriba, pero acá 0/vacío NO es
  // válido (siempre hace falta una vigencia real) — ver _validarCanjeCodigoVigenciaMin en el
  // backend. Nunca null: el backend siempre devuelve un entero positivo (default 5).
  canjeCodigoVigenciaMin: number | null = null;
  canjeCodigoVigenciaLoading = false;
  canjeCodigoVigenciaSaving = false;
  canjeCodigoVigenciaError = '';

  // ── Permitir saldo negativo en canje de puntos (venta), 2026-11-20, PROVISIONAL ──
  // Booleano, guardado inmediato al togglear (sin botón "Guardar" aparte) — mismo criterio de UI
  // que los toggles de sucursales/catálogos Kore más abajo. Config sensible (ver
  // loyalty-kore-venta.service.js#_procesarUnAbonoNuevo): default false siempre bloquea, igual
  // que hoy.
  permitirSaldoNegativoCanje = false;
  permitirSaldoNegativoCanjeLoading = false;
  permitirSaldoNegativoCanjeSaving = false;
  permitirSaldoNegativoCanjeError = '';

  // ── OTP envío (WhatsApp), 2026-11-23, pedido explícito del usuario ──
  // Modo y proveedor: campo + botón "Guardar" propio, mismo criterio de UI exacto que
  // Congelamiento/Límite de consultas arriba (NO guardado inmediato) — a diferencia de
  // Permitir saldo negativo arriba, acá no hay un solo boolean sino un selector/texto con su
  // propia validación de cliente antes del round-trip.
  otpEnvioModo: 'simulado' | 'real' = 'simulado';
  otpEnvioModoLoading = false;
  otpEnvioModoSaving = false;
  otpEnvioModoError = '';

  otpEnvioProveedor = '';
  otpEnvioProveedorLoading = false;
  otpEnvioProveedorSaving = false;
  otpEnvioProveedorError = '';

  // Credenciales de WhatsApp — 6 claves separadas en el backend (ver loyalty.service.ts),
  // tarjeta colapsable (mismo criterio que participacionSucursalColapsada: bloque grande, varios
  // campos). token/appSecret NUNCA se precargan con el placeholder enmascarado del GET — el admin
  // escribe el valor nuevo desde cero para reemplazarlo; si se dejan vacíos, NO viajan en el PUT
  // (true partial patch, ver guardarOtpWhatsapp() abajo) para no pisar el secreto real guardado.
  otpWhatsappPhoneNumberId = '';
  otpWhatsappWabaId = '';
  otpWhatsappToken = '';
  otpWhatsappAppSecret = '';
  otpWhatsappTemplateNombre = '';
  otpWhatsappTemplateIdioma = '';
  otpWhatsappWebhookVerifyToken = '';
  // Informativo, de solo lectura (no hay "revelar" para este grupo): si el GET trae el placeholder
  // enmascarado (no null), el secreto YA está configurado — se muestra como hint bajo el input vacío.
  otpWhatsappTokenConfigurado = false;
  otpWhatsappAppSecretConfigurado = false;
  otpWhatsappWebhookVerifyTokenConfigurado = false;
  otpWhatsappLoading = false;
  otpWhatsappSaving = false;
  otpWhatsappError = '';
  otpWhatsappColapsada = true;

  // ── Catálogos (Especialidades, 2026-10-23) ──
  // Fusionado acá (en vez de Configuraciones Globales genérico) para que toda la config de
  // Lealtad viva en una sola pantalla — ver config-admin.component.ts, que filtra 'lealtad' del
  // riel genérico. Cada agregar/quitar manda la lista COMPLETA (mismo criterio que el editor de
  // chips de tipo:'lista' en Configuraciones Globales), no hay botón "Guardar" aparte.
  especialidades: string[] = [];
  especialidadesLoading = false;
  especialidadesSaving = false;
  especialidadesError = '';
  nuevaEspecialidad = '';

  // ── Foto de clientes (2026-10-29) ──
  // Folder ID de Drive consumido por drive-loyalty-foto.service.js#folderId() — sin esto el
  // admin no tiene forma de setear la clave (sección 'lealtad' oculta del riel genérico de
  // Configuraciones Globales, ver config-admin.component.ts). Puede guardarse vacío ("no
  // configurado"): el propio servicio de Drive rechaza explícito recién al intentar subir una foto.
  fotoFolderId = '';
  fotoFolderIdLoading = false;
  fotoFolderIdSaving = false;
  fotoFolderIdError = '';

  // ── Comprobante de Pago de comisiones (2026-12-03, pedido explícito del usuario) ──────────────
  // RFC/teléfono/fax/correo de la empresa + nombres de Elaboró/Autoriza impresos en el PDF (ver
  // pago-comisiones-modal.component.ts). NO hay "Recibe" acá (2026-12-04, pedido explícito del
  // usuario: lo sacamos — ese campo no tiene sentido como default de empresa, el modal lo bloquea
  // siempre al nombre real del cliente). Caché de GlobalConfig por-proceso (ver
  // global-config.service.js): en este ambiente clusterizado (CLUSTER_WORKERS), un cambio guardado
  // acá puede tardar en reflejarse en otros workers hasta que reinicien — deuda ya conocida y
  // aceptada en el resto de Configuraciones Globales, no se resuelve en esta pantalla.
  comprobanteComisiones: LoyaltyComprobanteComisionesConfig = {
    rfc: '', telefono: '', fax: '', correo: '', elabora: '', autoriza: '',
  };
  comprobanteComisionesLoading = false;
  comprobanteComisionesSaving = false;
  comprobanteComisionesError = '';

  // ── Bonificación de Pago de comisiones (2026-12-24, pedido explícito del usuario: "habilitar la
  // opción de que el usuario seleccione... hazlo completamente configurable") — Opción A/B de %
  // efectivo+puntos (ver pago-comisiones-modal.component.ts). Default histórico 8/2/4/1 si nunca
  // se configuró (D11, mismo criterio que el resto de esta pantalla).
  comisionBonificacion: LoyaltyComisionBonificacionConfig = {
    opcionAEfectivo: 8, opcionAPuntos: 2, opcionBEfectivo: 4, opcionBPuntos: 1,
  };
  comisionBonificacionLoading = false;
  comisionBonificacionSaving = false;
  comisionBonificacionError = '';

  // ── Catálogo de motivos (split 2026-11-03, pedido explícito del usuario) ──
  // Dos secciones separadas sobre el mismo catálogo físico — ver ReasonCatalogoSeccion arriba.
  readonly motivosAjuste: ReasonCatalogoSeccion;
  readonly catalogoBonificaciones: ReasonCatalogoSeccion;

  // ── Promociones (ej. "Buen Fin") ──
  promociones: LoyaltyPromotion[] = [];
  promocionesLoading = false;
  promocionesError = '';
  showNuevaPromocion = false;
  nuevaPromocion: { nombre: string; fechaInicio: string; fechaFin: string; porcentajeBono: number | null } =
    { nombre: '', fechaInicio: '', fechaFin: '', porcentajeBono: null };
  promocionSaving = false;
  editingPromocionId: number | null = null;
  editPromocion: { nombre: string; fechaInicio: string; fechaFin: string; porcentajeBono: number | null } =
    { nombre: '', fechaInicio: '', fechaFin: '', porcentajeBono: null };
  // Colapsar/expandir la tarjeta (2026-11-20) — mismo criterio que participacionSucursalColapsada.
  promocionesColapsada = true;

  // ── Sucursales ──
  sucursales: LoyaltySucursal[] = [];
  sucursalesLoading = false;
  sucursalesError = '';
  sucursalSavingId: number | null = null;
  // Flash de confirmación tras guardar un flag (2026-10-19) — el toggle ya
  // comunica el estado, pero no había ninguna confirmación de que el guardado
  // async terminó bien (la fila solo se re-renderizaba en silencio).
  sucursalGuardadoId: number | null = null;
  sucursalGuardadoCampo: 'participa' | 'canje' | null = null;
  private sucursalGuardadoTimeout: ReturnType<typeof setTimeout> | null = null;

  // Flash de confirmación genérico para las tarjetas de config simples (un valor/formulario +
  // botón "Guardar") — 2026-12-02, pedido explícito del usuario: "el mensaje de confirmación al
  // actualizar alguna configuración... actualmente no se muestra". Mismo criterio de timing
  // (1200ms) que sucursalGuardadoId arriba, pero genérico por clave en vez de id+campo (acá no
  // hay una lista, solo 1 valor por tarjeta) — ver mostrarGuardadoConfig()/guardadoConfigClave.
  guardadoConfigClave: string | null = null;
  private guardadoConfigTimeout: ReturnType<typeof setTimeout> | null = null;
  // Colapsar/expandir la tarjeta (2026-11-20, pedido explícito del usuario): la tabla de
  // sucursales puede crecer mucho y empujaba otras tarjetas configurables fuera de la vista —
  // colapsada por default, mismo criterio en las otras 5 tarjetas con tabla de esta pantalla.
  participacionSucursalColapsada = true;

  // ── Catálogos Kore configurables (2026-10-26) ──
  // `acumulaPuntos`/`esPuntos` son decisión manual de Numo — los hints (koreAcumulaPuntosHint/
  // koreEsPuntosHint) son solo referencia informativa de lo que Kore reporta, nunca autoritativa
  // (ver memoria architecture_lealtad_kore_webhook_acumulacion: el entorno test de Kore ya se vio
  // desincronizado de producción).
  conceptosKore: LoyaltyKoreConcepto[] = [];
  conceptosKoreLoading = false;
  conceptosKoreError = '';
  conceptosKoreSyncing = false;
  conceptosKoreSyncMensaje = '';
  conceptosKoreSavingId: number | null = null;
  // Colapsar/expandir la tarjeta (2026-11-20) — mismo criterio que participacionSucursalColapsada.
  conceptosKoreColapsada = true;

  formasPagoKore: LoyaltyKoreFormaPago[] = [];
  formasPagoKoreLoading = false;
  formasPagoKoreError = '';
  formasPagoKoreSyncing = false;
  formasPagoKoreSyncMensaje = '';
  formasPagoKoreSavingId: number | null = null;
  // Colapsar/expandir la tarjeta (2026-11-20) — mismo criterio que participacionSucursalColapsada.
  formasPagoKoreColapsada = true;
  // Reemplaza al confirm() nativo (2026-11-18, pedido explícito del usuario) — mismo
  // app-confirm-modal que ya usan report-panel/poliza-list, en vez del diálogo genérico del navegador.
  showMarcarPuntosModal = false;
  formaPuntosPendiente: LoyaltyKoreFormaPago | null = null;

  // ── Historial de config (2026-10-29) ──
  // Panel único reusado por los 3 botones "Ver historial" de esta pantalla (% por nivel,
  // Especialidades, Foto de clientes) — mismo criterio que auditModal en config-admin.component.ts,
  // un solo modal a la vez en toda la pantalla.
  historyModal: LcHistoryModalState = { ...EMPTY_HISTORY_MODAL };

  // ── Categorías + buscador local (2026-12-07, pills — segunda iteración) ───────
  // `categorias`/`cardsMeta` son instancia (no las constantes de módulo directo) por el mismo
  // motivo que antes: las constantes de módulo son solo la plantilla/default, nunca se mutan.
  categorias: LcCategoria[] = LC_CATEGORIAS.map(c => ({ ...c }));
  private readonly cardsMeta: LcCardMeta[] = LC_CARDS;
  readonly totalTarjetas = LC_CARDS.length;
  searchQuery = '';
  /** 'todas' o el id de una LcCategoria — una sola categoría activa a la vez, nunca varias. */
  categoriaSeleccionada = 'todas';

  isSearching(): boolean {
    return this.searchQuery.trim().length > 0;
  }

  limpiarBusqueda(): void {
    this.searchQuery = '';
  }

  seleccionarCategoria(id: string): void {
    this.categoriaSeleccionada = id;
  }

  private categoriaMatch(categoriaId: string): boolean {
    return this.categoriaSeleccionada === 'todas' || this.categoriaSeleccionada === categoriaId;
  }

  /** Visibilidad de UNA tarjeta: debe pertenecer a la categoría seleccionada (o estar en "Todas"),
   *  y si además hay una búsqueda activa, matchear el texto. */
  cardVisible(id: string): boolean {
    const meta = this.cardsMeta.find(c => c.id === id);
    if (!meta) return true;
    if (!this.categoriaMatch(meta.categoriaId)) return false;
    if (!this.isSearching()) return true;
    const q = lcNormalizar(this.searchQuery.trim());
    return lcNormalizar(meta.titulo).includes(q) || lcNormalizar(meta.descripcion).includes(q);
  }

  /** Cuántas tarjetas tiene la categoría en total (para el contador de la pill) — independiente
   *  de la categoría/búsqueda activa actual. */
  categoriaCount(categoriaId: string): number {
    return this.cardsMeta.filter(c => c.categoriaId === categoriaId).length;
  }

  /** Ninguna tarjeta visible con la combinación categoría+búsqueda actual — mensaje de "sin
   *  resultados" (puede pasar con una pill de categoría + texto de búsqueda que no matchea nada
   *  en ella, no solo con "Todas"). */
  sinResultados(): boolean {
    return !this.cardsMeta.some(c => this.cardVisible(c.id));
  }

  // ── Orden visual por categoría (2026-12-07) ───────────────────────────────────
  // Las 18 tarjetas NO están contiguas en el DOM del HTML por categoría (quedaron en el orden
  // histórico en que se fueron agregando). En vez de reordenar físicamente ~1100 líneas de markup
  // con bindings/data-testids existentes (riesgo real de transcripción), se usa CSS Grid `order`:
  // cada tarjeta y cada encabezado de categoría se posiciona visualmente según el índice que ya
  // tiene en LC_CARDS/LC_CATEGORIAS (declarados arriba en el orden de agrupación final deseado),
  // sin mover un solo nodo del DOM. Ver lealtad-config.component.css para el resto del mecanismo.
  cardOrder(id: string): number {
    const i = this.cardsMeta.findIndex(c => c.id === id);
    return i === -1 ? 0 : i;
  }

  categoriaOrder(categoriaId: string): number {
    const i = this.cardsMeta.findIndex(c => c.categoriaId === categoriaId);
    return i === -1 ? 0 : i;
  }

  private destroy$ = new Subject<void>();

  constructor(private loyalty: LoyaltyService, private socket: SocketService) {
    this.motivosAjuste = new ReasonCatalogoSeccion('ajuste', loyalty, this.destroy$);
    this.catalogoBonificaciones = new ReasonCatalogoSeccion('bonificacion', loyalty, this.destroy$);
  }

  ngOnInit(): void {
    this.cargarConsultaCodigoMaxMes();
    this.cargarSesionConsultaUsosMax();
    this.cargarBackoffRegeneracion();
    this.cargarCanjeCodigoVigencia();
    this.cargarPermitirSaldoNegativoCanje();
    this.cargarOtpEnvioModo();
    this.cargarOtpEnvioProveedor();
    this.cargarOtpWhatsapp();
    this.cargarEspecialidades();
    this.cargarFotoFolderId();
    this.cargarComprobanteComisiones();
    this.cargarComisionBonificacion();
    this.motivosAjuste.cargar();
    this.catalogoBonificaciones.cargar();
    this.cargarSucursales();
    this.cargarPromociones();
    this.cargarConceptosKore();
    this.cargarFormasPagoKore();
    this.cargarNivelesKore();

    // Si otra sesión cambia un % de Lealtad mientras esta pantalla está
    // abierta, refresca sin recargar — mismo patrón que movimiento-modal.
    // (el % por nivel ya no vive en GlobalConfig, ver cargarNivelesKore — este
    // evento hoy solo es relevante para Especialidades)
    this.socket.configUpdated$
      .pipe(takeUntil(this.destroy$))
      .subscribe(({ sectionClave }) => {
        if (sectionClave === 'lealtad') {
          this.cargarEspecialidades();
        }
      });

    // Notificación en vivo (2026-11-10, pedido explícito del usuario — "relevante para el
    // registro de acumulaciones manuales": el staff consulta esta tabla para saber qué % va a
    // aplicar). Broadcast GLOBAL (sin sala) del webhook de catálogo de niveles de Kore.
    this.socket.lealtadNivelesKoreActualizado$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => this.cargarNivelesKore());
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.sucursalGuardadoTimeout) clearTimeout(this.sucursalGuardadoTimeout);
    if (this.guardadoConfigTimeout) clearTimeout(this.guardadoConfigTimeout);
  }

  /** Flash de confirmación genérico — ver guardadoConfigClave arriba. `clave` identifica la
   *  tarjeta en el template (ej. "consultaCodigoMaxMes"), no tiene relación con la clave real de
   *  GlobalConfig. */
  private mostrarGuardadoConfig(clave: string): void {
    this.guardadoConfigClave = clave;
    if (this.guardadoConfigTimeout) clearTimeout(this.guardadoConfigTimeout);
    this.guardadoConfigTimeout = setTimeout(() => {
      this.guardadoConfigClave = null;
    }, 1200);
  }

  // ── Niveles Kore (2026-11-06) ────────────────────────────────────────────

  private cargarNivelesKore(): void {
    this.nivelesKoreLoading = true;
    this.loyalty.listarNivelesKore().pipe(takeUntil(this.destroy$)).subscribe({
      next: (n) => { this.nivelesKore = n; this.nivelesKoreLoading = false; },
      error: (err) => {
        this.nivelesKoreLoading = false;
        this.nivelesKoreError = err?.error?.error || 'No se pudo cargar el catálogo de niveles de Kore.';
      },
    });
  }

  sincronizarNivelesKore(): void {
    if (this.nivelesKoreSyncing) return;
    this.nivelesKoreError = '';
    this.nivelesKoreSyncMensaje = '';
    this.nivelesKoreSyncing = true;
    this.loyalty.sincronizarNivelesKore().pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => {
        this.nivelesKoreSyncing = false;
        this.nivelesKoreSyncMensaje =
          `Sincronizado: ${r.nuevos} nuevos, ${r.actualizados} actualizados, ${r.desactivados} desactivados.`;
        this.cargarNivelesKore();
      },
      error: (err) => {
        this.nivelesKoreSyncing = false;
        this.nivelesKoreError = err?.error?.error || 'No se pudo sincronizar con Kore.';
      },
    });
  }

  /** Único campo editable por Numo. Mismo criterio que marcarComoPuntos() en Formas de pago Kore:
   *  marcar un nivel como inicial desmarca automáticamente cualquier otro (invariante del backend),
   *  así que siempre se recarga la lista completa al resolver en vez de parchear solo la fila. */
  toggleEsInicial(nivel: LoyaltyKoreNivel): void {
    if (this.nivelesKoreSavingId != null || nivel.esInicial) return;
    this.nivelesKoreError = '';
    this.nivelesKoreSavingId = nivel.id;
    this.loyalty.actualizarNivelKore(nivel.id, true).pipe(takeUntil(this.destroy$)).subscribe({
      next: () => {
        this.nivelesKoreSavingId = null;
        this.cargarNivelesKore();
      },
      error: (err) => {
        this.nivelesKoreSavingId = null;
        this.nivelesKoreError = err?.error?.error || 'No se pudo actualizar el nivel inicial.';
      },
    });
  }

  // ── Límite mensual de consultas con código ────────────────────────────────

  private cargarConsultaCodigoMaxMes(): void {
    this.consultaCodigoMaxMesLoading = true;
    this.loyalty.obtenerConsultaCodigoMaxMes().pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ max }) => { this.consultaCodigoMaxMes = max; this.consultaCodigoMaxMesLoading = false; },
      error: (err) => {
        this.consultaCodigoMaxMesLoading = false;
        this.consultaCodigoMaxMesError = err?.error?.error || 'No se pudo cargar la configuración de límite mensual.';
      },
    });
  }

  guardarConsultaCodigoMaxMes(): void {
    if (this.consultaCodigoMaxMesSaving) return;
    const valor = this.consultaCodigoMaxMes;
    // Mismo mensaje y criterio que _validarConsultaCodigoMaxMes en el backend.
    if (valor != null && (!Number.isInteger(valor) || valor < 0)) {
      this.consultaCodigoMaxMesError = 'El máximo de consultas con código por mes debe ser un número entero positivo (o 0/vacío para deshabilitar).';
      return;
    }
    this.consultaCodigoMaxMesError = '';
    this.consultaCodigoMaxMesSaving = true;
    this.loyalty.guardarConsultaCodigoMaxMes(valor).pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ max }) => {
        this.consultaCodigoMaxMes = max; this.consultaCodigoMaxMesSaving = false;
        this.mostrarGuardadoConfig('consultaCodigoMaxMes');
      },
      error: (err) => {
        this.consultaCodigoMaxMesSaving = false;
        this.consultaCodigoMaxMesError = err?.error?.error || 'No se pudo guardar la configuración de límite mensual.';
      },
    });
  }

  // ── Límite de consultas SIN código ────────────────────────────────────────

  private cargarSesionConsultaUsosMax(): void {
    this.sesionConsultaUsosMaxLoading = true;
    this.loyalty.obtenerSesionConsultaUsosMax().pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ max }) => { this.sesionConsultaUsosMax = max; this.sesionConsultaUsosMaxLoading = false; },
      error: (err) => {
        this.sesionConsultaUsosMaxLoading = false;
        this.sesionConsultaUsosMaxError = err?.error?.error || 'No se pudo cargar el límite de consultas sin código.';
      },
    });
  }

  guardarSesionConsultaUsosMax(): void {
    if (this.sesionConsultaUsosMaxSaving) return;
    const valor = this.sesionConsultaUsosMax;
    // Mismo mensaje y criterio que _validarSesionConsultaUsosMax en el backend — a diferencia de
    // Congelamiento/Límite de consultas CON código, acá vacío/null NO es válido (0 ya es el valor
    // explícito real para "deshabilitado").
    if (!Number.isInteger(valor) || (valor as number) < 0) {
      this.sesionConsultaUsosMaxError = 'El límite de consultas sin código debe ser un número entero mayor o igual a 0 (0 deshabilita las vistas extra).';
      return;
    }
    this.sesionConsultaUsosMaxError = '';
    this.sesionConsultaUsosMaxSaving = true;
    this.loyalty.guardarSesionConsultaUsosMax(valor as number).pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ max }) => {
        this.sesionConsultaUsosMax = max; this.sesionConsultaUsosMaxSaving = false;
        this.mostrarGuardadoConfig('sesionConsultaUsosMax');
      },
      error: (err) => {
        this.sesionConsultaUsosMaxSaving = false;
        this.sesionConsultaUsosMaxError = err?.error?.error || 'No se pudo guardar el límite de consultas sin código.';
      },
    });
  }

  // ── Backoff de regeneración del código OTP (2026-12-02) ───────────────────

  private cargarBackoffRegeneracion(): void {
    this.backoffRegeneracionLoading = true;
    this.loyalty.obtenerBackoffRegeneracionConfig().pipe(takeUntil(this.destroy$)).subscribe({
      next: (c) => {
        this.backoffPaso2Seg = c.paso2Seg;
        this.backoffPaso3Seg = c.paso3Seg;
        this.backoffPaso4Seg = c.paso4Seg;
        this.backoffPaso5Seg = c.paso5Seg;
        this.backoffResetHoras = c.resetHoras;
        this.backoffRegeneracionLoading = false;
      },
      error: (err) => {
        this.backoffRegeneracionLoading = false;
        this.backoffRegeneracionError = err?.error?.error || 'No se pudo cargar el backoff de regeneración del código.';
      },
    });
  }

  /** Mismo criterio de validación que _validarBackoffEntero en el backend — entero >= 0 en los 5
   *  campos, sin validación cruzada entre pasos (ej. que paso3 >= paso2). */
  guardarBackoffRegeneracion(): void {
    if (this.backoffRegeneracionSaving) return;
    const valores = {
      paso2Seg: this.backoffPaso2Seg, paso3Seg: this.backoffPaso3Seg, paso4Seg: this.backoffPaso4Seg,
      paso5Seg: this.backoffPaso5Seg, resetHoras: this.backoffResetHoras,
    };
    const invalido = Object.values(valores).some((v) => !Number.isInteger(v) || (v as number) < 0);
    if (invalido) {
      this.backoffRegeneracionError = 'Los 5 campos deben ser números enteros mayores o iguales a 0.';
      return;
    }
    this.backoffRegeneracionError = '';
    this.backoffRegeneracionSaving = true;
    this.loyalty.guardarBackoffRegeneracionConfig(valores as LoyaltyBackoffRegeneracionConfig).pipe(takeUntil(this.destroy$)).subscribe({
      next: (c) => {
        this.backoffPaso2Seg = c.paso2Seg;
        this.backoffPaso3Seg = c.paso3Seg;
        this.backoffPaso4Seg = c.paso4Seg;
        this.backoffPaso5Seg = c.paso5Seg;
        this.backoffResetHoras = c.resetHoras;
        this.backoffRegeneracionSaving = false;
        this.mostrarGuardadoConfig('backoffRegeneracion');
      },
      error: (err) => {
        this.backoffRegeneracionSaving = false;
        this.backoffRegeneracionError = err?.error?.error || 'No se pudo guardar el backoff de regeneración del código.';
      },
    });
  }

  // ── Vigencia del código de autorización de canje con Kore ─────────────────

  private cargarCanjeCodigoVigencia(): void {
    this.canjeCodigoVigenciaLoading = true;
    this.loyalty.obtenerCanjeCodigoVigenciaMin().pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ minutos }) => { this.canjeCodigoVigenciaMin = minutos; this.canjeCodigoVigenciaLoading = false; },
      error: (err) => {
        this.canjeCodigoVigenciaLoading = false;
        this.canjeCodigoVigenciaError = err?.error?.error || 'No se pudo cargar la vigencia del código de canje.';
      },
    });
  }

  guardarCanjeCodigoVigencia(): void {
    if (this.canjeCodigoVigenciaSaving) return;
    const valor = this.canjeCodigoVigenciaMin;
    // Mismo mensaje y criterio que _validarCanjeCodigoVigenciaMin en el backend — a diferencia de
    // Congelamiento/Límite de consultas, acá 0/vacío NO es un valor válido.
    if (!Number.isInteger(valor) || (valor as number) <= 0) {
      this.canjeCodigoVigenciaError = 'La vigencia del código de canje debe ser un número entero mayor a 0 (minutos).';
      return;
    }
    this.canjeCodigoVigenciaError = '';
    this.canjeCodigoVigenciaSaving = true;
    this.loyalty.guardarCanjeCodigoVigenciaMin(valor).pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ minutos }) => {
        this.canjeCodigoVigenciaMin = minutos; this.canjeCodigoVigenciaSaving = false;
        this.mostrarGuardadoConfig('canjeCodigoVigencia');
      },
      error: (err) => {
        this.canjeCodigoVigenciaSaving = false;
        this.canjeCodigoVigenciaError = err?.error?.error || 'No se pudo guardar la vigencia del código de canje.';
      },
    });
  }

  // ── Permitir saldo negativo en canje de puntos (venta), PROVISIONAL ───────

  private cargarPermitirSaldoNegativoCanje(): void {
    this.permitirSaldoNegativoCanjeLoading = true;
    this.loyalty.obtenerPermitirSaldoNegativoCanje().pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ habilitado }) => {
        this.permitirSaldoNegativoCanje = habilitado;
        this.permitirSaldoNegativoCanjeLoading = false;
      },
      error: (err) => {
        this.permitirSaldoNegativoCanjeLoading = false;
        this.permitirSaldoNegativoCanjeError = err?.error?.error || 'No se pudo cargar la configuración.';
      },
    });
  }

  /** Guardado inmediato al togglear (sin botón "Guardar" aparte) — mismo criterio de UI que
   *  toggleParticipa()/toggleAcumulaConcepto() más abajo (un solo boolean, sin formulario). */
  togglePermitirSaldoNegativoCanje(): void {
    if (this.permitirSaldoNegativoCanjeSaving) return;
    this.permitirSaldoNegativoCanjeError = '';
    this.permitirSaldoNegativoCanjeSaving = true;
    const nuevoValor = !this.permitirSaldoNegativoCanje;
    this.loyalty.guardarPermitirSaldoNegativoCanje(nuevoValor).pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ habilitado }) => {
        this.permitirSaldoNegativoCanje = habilitado;
        this.permitirSaldoNegativoCanjeSaving = false;
      },
      error: (err) => {
        this.permitirSaldoNegativoCanjeSaving = false;
        this.permitirSaldoNegativoCanjeError = err?.error?.error || 'No se pudo actualizar la configuración.';
      },
    });
  }

  // ── OTP envío (WhatsApp) ──────────────────────────────────────────────────

  private cargarOtpEnvioModo(): void {
    this.otpEnvioModoLoading = true;
    this.loyalty.obtenerOtpEnvioModo().pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ modo }) => { this.otpEnvioModo = modo; this.otpEnvioModoLoading = false; },
      error: (err) => {
        this.otpEnvioModoLoading = false;
        this.otpEnvioModoError = err?.error?.error || 'No se pudo cargar el modo de envío de código.';
      },
    });
  }

  guardarOtpEnvioModo(): void {
    if (this.otpEnvioModoSaving) return;
    const modo = this.otpEnvioModo;
    // Mismo mensaje y criterio que el backend (loyalty-config.service.js): modo debe ser
    // 'simulado' o 'real' — feedback instantáneo sin round-trip.
    if (modo !== 'simulado' && modo !== 'real') {
      this.otpEnvioModoError = 'El modo de envío de código debe ser uno de: simulado, real.';
      return;
    }
    this.otpEnvioModoError = '';
    this.otpEnvioModoSaving = true;
    this.loyalty.guardarOtpEnvioModo(modo).pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ modo: m }) => {
        this.otpEnvioModo = m; this.otpEnvioModoSaving = false;
        this.mostrarGuardadoConfig('otpEnvioModo');
      },
      error: (err) => {
        this.otpEnvioModoSaving = false;
        this.otpEnvioModoError = err?.error?.error || 'No se pudo guardar el modo de envío de código.';
      },
    });
  }

  private cargarOtpEnvioProveedor(): void {
    this.otpEnvioProveedorLoading = true;
    this.loyalty.obtenerOtpEnvioProveedor().pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ proveedor }) => { this.otpEnvioProveedor = proveedor; this.otpEnvioProveedorLoading = false; },
      error: (err) => {
        this.otpEnvioProveedorLoading = false;
        this.otpEnvioProveedorError = err?.error?.error || 'No se pudo cargar el proveedor de envío de código.';
      },
    });
  }

  guardarOtpEnvioProveedor(): void {
    if (this.otpEnvioProveedorSaving) return;
    const proveedor = this.otpEnvioProveedor.trim();
    // Mismo mensaje y criterio que el backend: proveedor no puede ser un string vacío.
    if (!proveedor) {
      this.otpEnvioProveedorError = 'proveedor es requerido.';
      return;
    }
    this.otpEnvioProveedorError = '';
    this.otpEnvioProveedorSaving = true;
    this.loyalty.guardarOtpEnvioProveedor(proveedor).pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ proveedor: p }) => {
        this.otpEnvioProveedor = p; this.otpEnvioProveedorSaving = false;
        this.mostrarGuardadoConfig('otpEnvioProveedor');
      },
      error: (err) => {
        this.otpEnvioProveedorSaving = false;
        this.otpEnvioProveedorError = err?.error?.error || 'No se pudo guardar el proveedor de envío de código.';
      },
    });
  }

  private cargarOtpWhatsapp(): void {
    this.otpWhatsappLoading = true;
    this.loyalty.obtenerOtpWhatsapp().pipe(takeUntil(this.destroy$)).subscribe({
      next: (c) => {
        this.otpWhatsappPhoneNumberId = c.phoneNumberId ?? '';
        this.otpWhatsappWabaId = c.wabaId ?? '';
        this.otpWhatsappTemplateNombre = c.templateNombre;
        this.otpWhatsappTemplateIdioma = c.templateIdioma;
        // Nunca precargar un secreto enmascarado como si fuera el valor real — igual criterio
        // que abrirEditarValor() en config-admin.component.ts.
        this.otpWhatsappToken = '';
        this.otpWhatsappAppSecret = '';
        this.otpWhatsappWebhookVerifyToken = '';
        this.otpWhatsappTokenConfigurado = c.token !== null;
        this.otpWhatsappAppSecretConfigurado = c.appSecret !== null;
        this.otpWhatsappWebhookVerifyTokenConfigurado = c.webhookVerifyToken !== null;
        this.otpWhatsappLoading = false;
      },
      error: (err) => {
        this.otpWhatsappLoading = false;
        this.otpWhatsappError = err?.error?.error || 'No se pudo cargar la configuración de WhatsApp.';
      },
    });
  }

  /** Partial patch real: los 4 campos no-secretos SIEMPRE viajan (se precargan desde GET); token/
   *  appSecret/webhookVerifyToken SOLO si el admin escribió algo nuevo — dejarlos vacíos significa
   *  "no tocar", nunca "borrar" (no hay forma de leer el secreto real de vuelta para confirmar un
   *  borrado intencional). */
  guardarOtpWhatsapp(): void {
    if (this.otpWhatsappSaving) return;
    this.otpWhatsappError = '';

    const payload: LoyaltyGuardarOtpWhatsappPayload = {
      phoneNumberId: this.otpWhatsappPhoneNumberId.trim(),
      wabaId: this.otpWhatsappWabaId.trim(),
      templateNombre: this.otpWhatsappTemplateNombre.trim(),
      templateIdioma: this.otpWhatsappTemplateIdioma.trim(),
    };
    const token = this.otpWhatsappToken.trim();
    const appSecret = this.otpWhatsappAppSecret.trim();
    const webhookVerifyToken = this.otpWhatsappWebhookVerifyToken.trim();
    if (token)              payload.token              = token;
    if (appSecret)          payload.appSecret           = appSecret;
    if (webhookVerifyToken) payload.webhookVerifyToken  = webhookVerifyToken;

    this.otpWhatsappSaving = true;
    this.loyalty.guardarOtpWhatsapp(payload).pipe(takeUntil(this.destroy$)).subscribe({
      next: (c) => {
        this.otpWhatsappPhoneNumberId = c.phoneNumberId ?? '';
        this.otpWhatsappWabaId = c.wabaId ?? '';
        this.otpWhatsappTemplateNombre = c.templateNombre;
        this.otpWhatsappTemplateIdioma = c.templateIdioma;
        this.otpWhatsappToken = '';
        this.otpWhatsappAppSecret = '';
        this.otpWhatsappWebhookVerifyToken = '';
        this.otpWhatsappTokenConfigurado = c.token !== null;
        this.otpWhatsappAppSecretConfigurado = c.appSecret !== null;
        this.otpWhatsappWebhookVerifyTokenConfigurado = c.webhookVerifyToken !== null;
        this.otpWhatsappSaving = false;
        this.mostrarGuardadoConfig('otpWhatsapp');
      },
      error: (err) => {
        this.otpWhatsappSaving = false;
        this.otpWhatsappError = err?.error?.error || 'No se pudo guardar la configuración de WhatsApp.';
      },
    });
  }

  toggleOtpWhatsapp(): void {
    this.otpWhatsappColapsada = !this.otpWhatsappColapsada;
  }

  // ── Catálogos (Especialidades) ───────────────────────────────────────────

  private cargarEspecialidades(): void {
    this.especialidadesLoading = true;
    this.loyalty.obtenerEspecialidades().pipe(takeUntil(this.destroy$)).subscribe({
      next: (e) => { this.especialidades = e; this.especialidadesLoading = false; },
      error: (err) => {
        this.especialidadesLoading = false;
        this.especialidadesError = err?.error?.error || 'No se pudo cargar el catálogo de especialidades.';
      },
    });
  }

  private guardarEspecialidadesLista(lista: string[]): void {
    if (this.especialidadesSaving) return;
    this.especialidadesError = '';
    this.especialidadesSaving = true;
    const anterior = this.especialidades;
    this.loyalty.guardarEspecialidades(lista).pipe(takeUntil(this.destroy$)).subscribe({
      next: (e) => { this.especialidades = e; this.especialidadesSaving = false; },
      error: (err) => {
        this.especialidades = anterior; // la UI ya había mostrado el chip nuevo/quitado — revertir si el guardado falla
        this.especialidadesSaving = false;
        this.especialidadesError = err?.error?.error || 'No se pudo guardar el catálogo de especialidades.';
      },
    });
  }

  agregarEspecialidad(): void {
    const valor = this.nuevaEspecialidad.trim();
    if (!valor) return;
    this.nuevaEspecialidad = '';
    this.guardarEspecialidadesLista([...this.especialidades, valor]);
  }

  quitarEspecialidad(index: number): void {
    this.guardarEspecialidadesLista(this.especialidades.filter((_, i) => i !== index));
  }

  // ── Foto de clientes ─────────────────────────────────────────────────────

  private cargarFotoFolderId(): void {
    this.fotoFolderIdLoading = true;
    this.loyalty.obtenerFotoFolderId().pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ folderId }) => { this.fotoFolderId = folderId; this.fotoFolderIdLoading = false; },
      error: (err) => {
        this.fotoFolderIdLoading = false;
        this.fotoFolderIdError = err?.error?.error || 'No se pudo cargar la configuración de Drive.';
      },
    });
  }

  guardarFotoFolderId(): void {
    if (this.fotoFolderIdSaving) return;
    this.fotoFolderIdError = '';
    this.fotoFolderIdSaving = true;
    this.loyalty.guardarFotoFolderId(this.fotoFolderId.trim()).pipe(takeUntil(this.destroy$)).subscribe({
      next: ({ folderId }) => {
        this.fotoFolderId = folderId; this.fotoFolderIdSaving = false;
        this.mostrarGuardadoConfig('fotoFolderId');
      },
      error: (err) => {
        this.fotoFolderIdSaving = false;
        this.fotoFolderIdError = err?.error?.error || 'No se pudo guardar la configuración de Drive.';
      },
    });
  }

  // ── Comprobante de Pago de comisiones ────────────────────────────────────

  private cargarComprobanteComisiones(): void {
    this.comprobanteComisionesLoading = true;
    this.loyalty.obtenerComprobanteComisionesConfig().pipe(takeUntil(this.destroy$)).subscribe({
      next: (cfg) => { this.comprobanteComisiones = cfg; this.comprobanteComisionesLoading = false; },
      error: (err) => {
        this.comprobanteComisionesLoading = false;
        this.comprobanteComisionesError = err?.error?.error || 'No se pudo cargar la configuración del comprobante.';
      },
    });
  }

  guardarComprobanteComisiones(): void {
    if (this.comprobanteComisionesSaving) return;
    this.comprobanteComisionesError = '';
    this.comprobanteComisionesSaving = true;
    const valores: LoyaltyComprobanteComisionesConfig = {
      rfc:             this.comprobanteComisiones.rfc.trim(),
      telefono:        this.comprobanteComisiones.telefono.trim(),
      fax:             this.comprobanteComisiones.fax.trim(),
      correo:          this.comprobanteComisiones.correo.trim(),
      elabora:         this.comprobanteComisiones.elabora.trim(),
      autoriza:        this.comprobanteComisiones.autoriza.trim(),
    };
    this.loyalty.guardarComprobanteComisionesConfig(valores).pipe(takeUntil(this.destroy$)).subscribe({
      next: (cfg) => {
        this.comprobanteComisiones = cfg; this.comprobanteComisionesSaving = false;
        this.mostrarGuardadoConfig('comprobanteComisiones');
      },
      error: (err) => {
        this.comprobanteComisionesSaving = false;
        this.comprobanteComisionesError = err?.error?.error || 'No se pudo guardar la configuración del comprobante.';
      },
    });
  }

  // ── Bonificación de Pago de comisiones ───────────────────────────────────

  private cargarComisionBonificacion(): void {
    this.comisionBonificacionLoading = true;
    this.loyalty.obtenerComisionBonificacionConfig().pipe(takeUntil(this.destroy$)).subscribe({
      next: (cfg) => { this.comisionBonificacion = cfg; this.comisionBonificacionLoading = false; },
      error: (err) => {
        this.comisionBonificacionLoading = false;
        this.comisionBonificacionError = err?.error?.error || 'No se pudo cargar la configuración de bonificación.';
      },
    });
  }

  guardarComisionBonificacion(): void {
    if (this.comisionBonificacionSaving) return;
    this.comisionBonificacionError = '';
    this.comisionBonificacionSaving = true;
    const valores: LoyaltyComisionBonificacionConfig = {
      opcionAEfectivo: Number(this.comisionBonificacion.opcionAEfectivo),
      opcionAPuntos:   Number(this.comisionBonificacion.opcionAPuntos),
      opcionBEfectivo: Number(this.comisionBonificacion.opcionBEfectivo),
      opcionBPuntos:   Number(this.comisionBonificacion.opcionBPuntos),
    };
    this.loyalty.guardarComisionBonificacionConfig(valores).pipe(takeUntil(this.destroy$)).subscribe({
      next: (cfg) => {
        this.comisionBonificacion = cfg; this.comisionBonificacionSaving = false;
        this.mostrarGuardadoConfig('comisionBonificacion');
      },
      error: (err) => {
        this.comisionBonificacionSaving = false;
        this.comisionBonificacionError = err?.error?.error || 'No se pudo guardar la configuración de bonificación.';
      },
    });
  }

  // ── Catálogo de motivos ──────────────────────────────────────────────────

  // Rediseño 2026-10-23 (reemplaza signoPermitido/porcentaje): describe el modo del motivo para
  // la tabla, en vez de mostrar el número crudo sin contexto. Compartido por las dos secciones
  // (ajuste/bonificacion) — no depende de categoria.
  modoLabel(reason: LoyaltyAdjustmentReason): string {
    return reason.puntosFijos == null
      ? 'Manual (se escribe el monto al aplicar)'
      : `Fijo: ${reason.puntosFijos > 0 ? '+' : ''}${reason.puntosFijos} puntos`;
  }

  // ── Sucursales ───────────────────────────────────────────────────────────

  private cargarSucursales(): void {
    this.sucursalesLoading = true;
    this.loyalty.listarSucursales().pipe(takeUntil(this.destroy$)).subscribe({
      next: (s) => { this.sucursales = s; this.sucursalesLoading = false; },
      error: (err) => {
        this.sucursalesLoading = false;
        this.sucursalesError = err?.error?.error || 'No se pudieron cargar las sucursales.';
      },
    });
  }

  /** spec loyalty-config "Flags are set independently" — cada bandera manda
   *  SU PROPIO payload, nunca ambas juntas, para no pisar la otra con el
   *  valor que tenía en memoria si llegara a estar desactualizado. */
  toggleParticipa(sucursal: LoyaltySucursal): void {
    this.cambiarFlagSucursal(sucursal, { participaLealtad: !sucursal.participaLealtad }, 'participa');
  }

  togglePermiteCanje(sucursal: LoyaltySucursal): void {
    this.cambiarFlagSucursal(sucursal, { permiteCanjeLealtad: !sucursal.permiteCanjeLealtad }, 'canje');
  }

  private cambiarFlagSucursal(
    sucursal: LoyaltySucursal,
    payload: LoyaltyActualizarSucursalPayload,
    campo: 'participa' | 'canje',
  ): void {
    if (this.sucursalSavingId != null) return;
    this.sucursalesError = '';
    this.sucursalSavingId = sucursal.id;
    this.loyalty.actualizarSucursal(sucursal.id, payload).pipe(takeUntil(this.destroy$)).subscribe({
      next: (s) => {
        this.sucursales = this.sucursales.map(x => x.id === s.id ? s : x);
        this.sucursalSavingId = null;
        this.mostrarGuardado(sucursal.id, campo);
      },
      error: (err) => {
        this.sucursalSavingId = null;
        this.sucursalesError = err?.error?.error || 'No se pudo actualizar la sucursal.';
      },
    });
  }

  private mostrarGuardado(id: number, campo: 'participa' | 'canje'): void {
    this.sucursalGuardadoId = id;
    this.sucursalGuardadoCampo = campo;
    if (this.sucursalGuardadoTimeout) clearTimeout(this.sucursalGuardadoTimeout);
    this.sucursalGuardadoTimeout = setTimeout(() => {
      this.sucursalGuardadoId = null;
      this.sucursalGuardadoCampo = null;
    }, 1200);
  }

  toggleParticipacionSucursal(): void {
    this.participacionSucursalColapsada = !this.participacionSucursalColapsada;
  }

  // ── Promociones (ej. "Buen Fin") ────────────────────────────────────────

  private cargarPromociones(): void {
    this.promocionesLoading = true;
    // Administración: traer todas, activas e inactivas (mismo criterio que
    // listarReasons() en esta pantalla, sin filtro de "solo activas").
    this.loyalty.listarPromociones().pipe(takeUntil(this.destroy$)).subscribe({
      next: (p) => { this.promociones = p; this.promocionesLoading = false; },
      error: (err) => {
        this.promocionesLoading = false;
        this.promocionesError = err?.error?.error || 'No se pudo cargar el catálogo de promociones.';
      },
    });
  }

  abrirNuevaPromocion(): void {
    this.nuevaPromocion = { nombre: '', fechaInicio: '', fechaFin: '', porcentajeBono: null };
    this.promocionesError = '';
    this.showNuevaPromocion = true;
  }

  cancelarNuevaPromocion(): void {
    this.showNuevaPromocion = false;
  }

  /** Comparación directa de string ISO 'YYYY-MM-DD' (no hace falta Date) y % en (0,100]. */
  private validarPromocion(p: { nombre: string; fechaInicio: string; fechaFin: string; porcentajeBono: number | null }): string {
    if (!p.nombre.trim()) return 'El nombre es obligatorio.';
    if (!p.fechaInicio || !p.fechaFin) return 'Captura fecha de inicio y fecha de fin.';
    if (p.fechaFin < p.fechaInicio) return 'La fecha de fin no puede ser anterior a la fecha de inicio.';
    const pct = p.porcentajeBono;
    if (pct == null || !Number.isFinite(pct) || pct <= 0 || pct > 100) {
      return 'El % de bono debe ser mayor a 0 y menor o igual a 100.';
    }
    return '';
  }

  crearPromocion(): void {
    if (this.promocionSaving) return;
    const error = this.validarPromocion(this.nuevaPromocion);
    if (error) {
      this.promocionesError = error;
      return;
    }
    this.promocionesError = '';
    this.promocionSaving = true;
    this.loyalty.crearPromocion({
      nombre: this.nuevaPromocion.nombre.trim(),
      fechaInicio: this.nuevaPromocion.fechaInicio,
      fechaFin: this.nuevaPromocion.fechaFin,
      porcentajeBono: this.nuevaPromocion.porcentajeBono as number,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (p) => {
        this.promociones = [...this.promociones, p];
        this.promocionSaving = false;
        this.showNuevaPromocion = false;
      },
      error: (err) => {
        this.promocionSaving = false;
        this.promocionesError = err?.error?.error || 'No se pudo crear la promoción.';
      },
    });
  }

  iniciarEdicionPromocion(promo: LoyaltyPromotion): void {
    this.editingPromocionId = promo.id;
    this.editPromocion = {
      nombre: promo.nombre, fechaInicio: promo.fechaInicio, fechaFin: promo.fechaFin,
      porcentajeBono: promo.porcentajeBono,
    };
    this.promocionesError = '';
  }

  cancelarEdicionPromocion(): void {
    this.editingPromocionId = null;
  }

  togglePromociones(): void {
    this.promocionesColapsada = !this.promocionesColapsada;
  }

  guardarEdicionPromocion(promo: LoyaltyPromotion): void {
    if (this.promocionSaving) return;
    const error = this.validarPromocion(this.editPromocion);
    if (error) {
      this.promocionesError = error;
      return;
    }
    this.promocionesError = '';
    this.promocionSaving = true;
    this.loyalty.editarPromocion(promo.id, {
      nombre: this.editPromocion.nombre.trim(),
      fechaInicio: this.editPromocion.fechaInicio,
      fechaFin: this.editPromocion.fechaFin,
      porcentajeBono: this.editPromocion.porcentajeBono as number,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (p) => {
        this.promociones = this.promociones.map(x => x.id === p.id ? p : x);
        this.promocionSaving = false;
        this.editingPromocionId = null;
      },
      error: (err) => {
        this.promocionSaving = false;
        this.promocionesError = err?.error?.error || 'No se pudo guardar la promoción.';
      },
    });
  }

  toggleActivaPromocion(promo: LoyaltyPromotion): void {
    if (this.promocionSaving) return;
    this.promocionesError = '';
    this.promocionSaving = true;
    this.loyalty.editarPromocion(promo.id, { activa: !promo.activa }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (p) => {
        this.promociones = this.promociones.map(x => x.id === p.id ? p : x);
        this.promocionSaving = false;
      },
      error: (err) => {
        this.promocionSaving = false;
        this.promocionesError = err?.error?.error || 'No se pudo actualizar el estatus de la promoción.';
      },
    });
  }

  // ── Catálogo de Conceptos Kore (tipos de venta) ─────────────────────────

  private cargarConceptosKore(): void {
    this.conceptosKoreLoading = true;
    this.loyalty.listarConceptosKore().pipe(takeUntil(this.destroy$)).subscribe({
      next: (c) => { this.conceptosKore = c; this.conceptosKoreLoading = false; },
      error: (err) => {
        this.conceptosKoreLoading = false;
        this.conceptosKoreError = err?.error?.error || 'No se pudo cargar el catálogo de conceptos de Kore.';
      },
    });
  }

  sincronizarConceptosKore(): void {
    if (this.conceptosKoreSyncing) return;
    this.conceptosKoreError = '';
    this.conceptosKoreSyncMensaje = '';
    this.conceptosKoreSyncing = true;
    this.loyalty.sincronizarConceptosKore().pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => {
        this.conceptosKoreSyncing = false;
        this.conceptosKoreSyncMensaje =
          `Sincronizado: ${r.nuevos} nuevos, ${r.actualizados} actualizados, ${r.desactivados} desactivados.`;
        this.cargarConceptosKore();
      },
      error: (err) => {
        this.conceptosKoreSyncing = false;
        this.conceptosKoreError = err?.error?.error || 'No se pudo sincronizar con Kore.';
      },
    });
  }

  toggleAcumulaConcepto(concepto: LoyaltyKoreConcepto): void {
    if (this.conceptosKoreSavingId != null) return;
    this.conceptosKoreError = '';
    this.conceptosKoreSavingId = concepto.id;
    this.loyalty.actualizarConceptoKore(concepto.id, !concepto.acumulaPuntos)
      .pipe(takeUntil(this.destroy$)).subscribe({
        next: (c) => {
          this.conceptosKore = this.conceptosKore.map(x => x.id === c.id ? c : x);
          this.conceptosKoreSavingId = null;
        },
        error: (err) => {
          this.conceptosKoreSavingId = null;
          this.conceptosKoreError = err?.error?.error || 'No se pudo actualizar el concepto.';
        },
      });
  }

  toggleNivelesKore(): void {
    this.nivelesKoreColapsada = !this.nivelesKoreColapsada;
  }

  toggleConceptosKore(): void {
    this.conceptosKoreColapsada = !this.conceptosKoreColapsada;
  }

  // ── Catálogo de Formas de pago Kore ──────────────────────────────────────

  private cargarFormasPagoKore(): void {
    this.formasPagoKoreLoading = true;
    this.loyalty.listarFormasPagoKore().pipe(takeUntil(this.destroy$)).subscribe({
      next: (f) => { this.formasPagoKore = f; this.formasPagoKoreLoading = false; },
      error: (err) => {
        this.formasPagoKoreLoading = false;
        this.formasPagoKoreError = err?.error?.error || 'No se pudo cargar el catálogo de formas de pago de Kore.';
      },
    });
  }

  sincronizarFormasPagoKore(): void {
    if (this.formasPagoKoreSyncing) return;
    this.formasPagoKoreError = '';
    this.formasPagoKoreSyncMensaje = '';
    this.formasPagoKoreSyncing = true;
    this.loyalty.sincronizarFormasPagoKore().pipe(takeUntil(this.destroy$)).subscribe({
      next: (r) => {
        this.formasPagoKoreSyncing = false;
        this.formasPagoKoreSyncMensaje =
          `Sincronizado: ${r.nuevos} nuevos, ${r.actualizados} actualizados, ${r.desactivados} desactivados.`;
        this.cargarFormasPagoKore();
      },
      error: (err) => {
        this.formasPagoKoreSyncing = false;
        this.formasPagoKoreError = err?.error?.error || 'No se pudo sincronizar con Kore.';
      },
    });
  }

  toggleAcumulaFormaPago(forma: LoyaltyKoreFormaPago): void {
    if (this.formasPagoKoreSavingId != null) return;
    this.formasPagoKoreError = '';
    this.formasPagoKoreSavingId = forma.id;
    this.loyalty.actualizarFormaPagoKore(forma.id, { acumulaPuntos: !forma.acumulaPuntos })
      .pipe(takeUntil(this.destroy$)).subscribe({
        next: (f) => {
          this.formasPagoKore = this.formasPagoKore.map(x => x.id === f.id ? f : x);
          this.formasPagoKoreSavingId = null;
        },
        error: (err) => {
          this.formasPagoKoreSavingId = null;
          this.formasPagoKoreError = err?.error?.error || 'No se pudo actualizar la forma de pago.';
        },
      });
  }

  toggleFormasPagoKore(): void {
    this.formasPagoKoreColapsada = !this.formasPagoKoreColapsada;
  }

  /** Marcar una forma de pago como "Puntos" desmarca automáticamente cualquier otra que lo fuera
   *  (invariante del backend) — por eso, a diferencia de toggleAcumulaFormaPago(), siempre se
   *  recarga la lista COMPLETA al resolver en vez de parchear solo la fila editada: otra fila
   *  (no la tocada acá) puede haber cambiado también. Confirmación nativa previa: un solo tap no
   *  debería poder desmarcar silenciosamente la forma de pago "Puntos" vigente. */
  marcarComoPuntos(forma: LoyaltyKoreFormaPago): void {
    if (this.formasPagoKoreSavingId != null || forma.esPuntos) return;
    this.formaPuntosPendiente = forma;
    this.showMarcarPuntosModal = true;
  }

  cancelarMarcarComoPuntos(): void {
    this.showMarcarPuntosModal = false;
    this.formaPuntosPendiente = null;
  }

  confirmarMarcarComoPuntos(): void {
    const forma = this.formaPuntosPendiente;
    this.showMarcarPuntosModal = false;
    this.formaPuntosPendiente = null;
    if (!forma) return;

    this.formasPagoKoreError = '';
    this.formasPagoKoreSavingId = forma.id;
    this.loyalty.actualizarFormaPagoKore(forma.id, { esPuntos: true })
      .pipe(takeUntil(this.destroy$)).subscribe({
        next: () => {
          this.formasPagoKoreSavingId = null;
          this.cargarFormasPagoKore();
        },
        error: (err) => {
          this.formasPagoKoreSavingId = null;
          this.formasPagoKoreError = err?.error?.error || 'No se pudo marcar la forma de pago como "Puntos".';
        },
      });
  }

  // ── Historial de config (2026-10-29) ────────────────────────────────────
  // Mismo patrón visual/funcional que abrirHistorial() en config-admin.component.ts
  // (ConfigAuditLog YA se escribe en cada setValue() del backend) — acá vía
  // loyalty.service.ts#obtenerHistorialConfig (loyalty:config), nunca
  // ConfigService.listAuditLog (config:manage, pantalla genérica).

  /** Especialidades / Foto de clientes: una sola clave por panel. */
  abrirHistorialClave(clave: string, titulo: string): void {
    this.historyModal = { ...EMPTY_HISTORY_MODAL, show: true, titulo, loading: true };
    this.loyalty.obtenerHistorialConfig(clave).pipe(takeUntil(this.destroy$)).subscribe({
      next: (logs) => { this.historyModal = { ...this.historyModal, logs, loading: false }; },
      error: (err) => {
        this.historyModal = {
          ...this.historyModal, loading: false,
          error: err?.error?.error || 'No se pudo cargar el historial.',
        };
      },
    });
  }

  cerrarHistorial(): void {
    this.historyModal = { ...EMPTY_HISTORY_MODAL };
  }

  accionLabel(accion: ConfigAuditLog['accion']): string {
    switch (accion) {
      case 'creado':           return 'Creado';
      case 'editado':          return 'Editado';
      case 'secreto_revelado': return 'Secreto revelado';
      default:                 return accion;
    }
  }
}
