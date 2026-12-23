import { Component, OnDestroy } from '@angular/core';
import { LoyaltyService, LoyaltyConsultaPublicaResult } from '../../../core/services/loyalty.service';
import { LoyaltyConsultaMovimientoPublico } from '../../../core/models/loyalty.model';
import { TELEFONO_RE } from '../lealtad.constants';

const CODIGO_RE = /^\d{6}$/;
// Validación de formato en el cliente, solo para evitar un viaje de red con algo obviamente mal
// tipeado — el backend reigualmente valida (ver EMAIL_RE en loyalty-recovery.service.js).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Spec loyalty-public-lookup "Generic Error, No Field Disclosure" — UN SOLO
// mensaje para teléfono desconocido, código incorrecto/expirado o formato
// inválido. Nunca distinguir la causa. Tarjeta inactiva es la ÚNICA
// excepción (2026-12-02, ver TARJETA_INACTIVA_ERROR abajo y la docstring de
// TarjetaInactivaError en loyalty-recovery.service.js).
const GENERIC_ERROR = 'El código no es válido o expiró. Solicita uno nuevo.';

// Distinto de GENERIC_ERROR a propósito (2026-12-02, pedido explícito del usuario) — se distingue
// por `code` (LOYALTY_TARJETA_INACTIVA), nunca mostrando el texto que manda el backend (misma
// convención que el resto de esta pantalla para errores que SÍ se distinguen, ver EMAIL_ERROR_*).
const TARJETA_INACTIVA_ERROR = 'Tu tarjeta está inactiva, por eso no podemos mostrarte tu saldo de puntos en este momento. Acude a tu sucursal más cercana para reactivarla y seguir acumulando.';

// El error de formato de email SÍ se distingue (2026-11-09) — no es parte del threat model de
// enumeración/fuerza bruta (no revela nada sobre teléfono/sesión), es validación de formulario
// común. Nunca se muestra el texto que manda el backend (misma convención que el resto de esta
// pantalla): branch por `code`, mensaje propio en los dos casos.
const EMAIL_ERROR_FORMATO = 'Ingresa un correo electrónico válido.';
const EMAIL_ERROR_GENERICO = 'No pudimos guardar tu correo. Intenta de nuevo.';

// Fecha de nacimiento (2026-11-23) — mismo criterio que email: validación de formato en el
// cliente solo para evitar un viaje de red vacío, el backend es la fuente de verdad real (fecha
// real, no futura, no > ~120 años, ver FECHA_NACIMIENTO_RE en loyalty-recovery.service.js).
const FECHA_NACIMIENTO_ERROR_FORMATO = 'Ingresa tu fecha de nacimiento.';
const FECHA_NACIMIENTO_ERROR_GENERICO = 'No pudimos guardar tu fecha de nacimiento. Intenta de nuevo.';

// Foto propia del cliente (2026-11-23) — mismo filtro de tipo/tamaño que el backend
// (uploadFotoClientePublico en loyalty-public.routes.js), repetido acá a propósito para evitar
// un viaje de red con un archivo que de entrada no va a pasar.
const FOTO_MIME_RE = /^image\/(jpeg|png|webp)$/;
const FOTO_MAX_BYTES = 5 * 1024 * 1024;
const FOTO_ERROR_TIPO = 'La foto debe ser JPG, PNG o WEBP.';
const FOTO_ERROR_TAMANIO = 'La foto no puede pesar más de 5MB.';
const FOTO_ERROR_GENERICO = 'No pudimos guardar tu foto. Intenta de nuevo.';

// Colapso automático al completar un campo (2026-12-02) — NO inmediato: si colapsara en el mismo
// tick que aparece "¡Listo, guardamos tu X!", el cliente nunca llegaría a leer ese mensaje (vive
// dentro del mismo contenedor que se oculta al colapsar). El mismo retraso se usa para los 3
// campos (correo/fecha de nacimiento/foto).
const COLAPSO_AUTOMATICO_MS = 1500;

type Paso = 'telefono' | 'codigo';

// Rediseño de la vista (2026-12-23, DESIGN_SPEC.md) — pestañas Resumen/Movimientos/Perfil,
// buscador y filtro del historial, y modal de detalle de un movimiento. Puramente de
// PRESENTACIÓN: ningún método de abajo toca el backend ni cambia un contrato de red, solo
// recorta/agrupa `result.movimientos` (ya en memoria) de distinta forma para la plantilla.
type Vista = 'resumen' | 'movimientos' | 'perfil';
type FiltroMovimiento = 'todos' | 'acumulacion' | 'ajustes' | 'canjes';

// Meses en español hardcodeados a propósito (2026-12-23) — Angular `formatDate`/`date` con
// `MMMM` requiere locale data de Angular registrada (`registerLocaleData`) para nombres de mes en
// español; no hay evidencia de que esta app la registre globalmente (el resto de esta pantalla
// solo usa formatos numéricos como 'dd/MM/yyyy', que no la necesitan). Evita un crash en
// producción ("Missing locale data") por depender de un registro que puede no existir.
const MESES_ES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/**
 * Consulta pública (/lealtad/consulta, sin guard — ver app-routing.module.ts
 * D14). POST, nunca GET (D8: el middleware de tráfico registra la URL
 * completa en respuestas de error, y un GET filtraría el teléfono/código
 * ahí). Respuesta: nombre, nivel, saldoPuntos y, desde 2026-11-03 (pedido
 * explícito del usuario), un historial recortado de movimientos
 * (fecha/tipoLabel/puntos/saldoAnterior/saldoActual) — spec "Minimal
 * Response Payload" sigue aplicando al resto del contrato: NUNCA
 * reasonId/usuarioId/justificacion/referenciaExterna ni otro campo interno
 * (ver loyalty-ledger.service.js#listarMovimientosPublicos en el backend).
 *
 * 2026-10-26: reemplaza el NIP estático de 4 dígitos por un código de
 * verificación (OTP) enviado por el proveedor de mensajería, en 2 pasos
 * (`solicitarCodigoRecuperacion` + `confirmarCodigoConsulta`, ver
 * loyalty.service.ts), todavía en modo SIMULACIÓN (sin proveedor real
 * conectado, ver banner `codigoDev`). El NIP estático sigue existiendo solo
 * para uso interno de staff (tarjeta-detail), no se toca acá. El flujo
 * público "recuperar NIP olvidado" (RecuperarNipComponent, modelo original
 * de esta pantalla de 2 pasos) se eliminó el mismo día — ver memoria
 * project_lealtad_consulta_publica_otp.
 *
 * Reingreso transparente (2026-11-09, pedido explícito del usuario — reemplaza un botón "Ver de
 * nuevo" que se había construido antes y se descartó): al confirmar el código, el token de sesión
 * se persiste en `localStorage` (ver guardarSesionLocal/leerSesionLocal/borrarSesionLocal). Si el
 * cliente sale ("Salir") y vuelve a tipear el MISMO celular, `iniciarConsulta()` prueba
 * `verConsultaSesion()` ANTES de pedir un código nuevo — si todavía hay usos/vigencia, salta
 * directo al saldo, sin botón ni paso intermedio. Si el backend lo rechaza (expiró/se agotó/nunca
 * existió), cae al camino de siempre (pedir código) de forma transparente, mismo error genérico.
 * `nuevaConsulta()` ("Salir") limpia el estado visible pero NUNCA el `localStorage` — si lo
 * borrara, el reingreso del mismo número nunca podría saltarse el código.
 */
@Component({
  standalone: false,
  selector: 'app-lealtad-consulta',
  templateUrl: './lealtad-consulta.component.html',
  styleUrls: ['./lealtad-consulta.component.css'],
})
export class LealtadConsultaComponent implements OnDestroy {
  paso: Paso = 'telefono';
  telefono = '';
  codigo = '';
  loading = false;
  error = '';
  // true cuando `error` es TARJETA_INACTIVA_ERROR (2026-12-02) — el template usa esto, no el
  // texto, para decidir si muestra el bloque con la mascota en vez del paso normal.
  tarjetaInactiva = false;
  result: LoyaltyConsultaPublicaResult | null = null;

  mensajeSolicitud = '';
  /** SIMULACIÓN TEMPORAL — ver loyalty-recovery.service.js#solicitarCodigo. */
  codigoDev: string | null = null;

  // ── Backoff incremental al regenerar el código (2026-12-02) ───────────────────────────────────
  // > 0 mientras el cliente debe esperar antes de poder pedir un código nuevo (ver
  // esperaSegundos en la respuesta de solicitarCodigoRecuperacion) — el botón de la pantalla
  // 'telefono' queda deshabilitado con una cuenta regresiva en vivo hasta llegar a 0.
  esperaSegundos = 0;
  private esperaIntervalId: ReturnType<typeof setInterval> | null = null;

  // ── Sesión de consulta post-código (2026-11-09) ───────────────────────────
  // Token emitido por confirmarCodigoConsulta/verConsultaSesion — null cuando no hay sesión
  // vigente (recién llegado, sesión agotada/expirada, o tras "Salir"). Persistido en localStorage
  // (ver guardarSesionLocal) para que el reingreso del MISMO teléfono lo recupere — ver docstring
  // de la clase.
  private sesionToken: string | null = null;
  usosRestantes = 0;

  email = '';
  emailLoading = false;
  emailError = '';
  emailGuardado = false;
  // Correo ya registrado (de esta sesión o de una anterior, ver emailContacto en la respuesta del
  // backend) — bloqueado/opaco hasta que el cliente pide "Actualizar" (2026-11-09).
  emailBloqueado = false;
  // Colapsado/expandido (2026-12-02, pedido explícito del usuario) — SOLO relevante una vez
  // completo: mientras el campo está pendiente, la caja siempre se ve expandida (no hay nada que
  // ocultar todavía, ver *ngIf="xBloqueado" del botón de toggle en el template). Si el dato YA
  // venía guardado al cargar (iniciarConsulta()/consultar()), colapsa de entrada, sin retraso. Si
  // se acaba de guardar en esta sesión (guardarEmail()), colapsa recién tras COLAPSO_AUTOMATICO_MS
  // — inmediato ocultaría el "¡Listo, guardamos tu X!" antes de que el cliente llegue a leerlo,
  // porque vive en el mismo contenedor que se oculta al colapsar. Se vuelve a expandir al pedir
  // "Actualizar", y el cliente puede igual expandirla manualmente para revisar el valor.
  emailColapsado = false;
  private emailColapsoTimeout: ReturnType<typeof setTimeout> | null = null;

  // ── Fecha de nacimiento certificada por el cliente (2026-11-23) — mismo patrón que email ──────
  fechaNacimiento = '';
  fechaNacimientoLoading = false;
  fechaNacimientoError = '';
  fechaNacimientoGuardado = false;
  fechaNacimientoBloqueada = false;
  fechaNacimientoColapsado = false;
  private fechaNacimientoColapsoTimeout: ReturnType<typeof setTimeout> | null = null;

  // ── Foto propia del cliente (2026-11-23) — mismo patrón bloqueado/editar que email, con un
  // preview local del archivo elegido ANTES de subirlo (nunca se muestra el fotoUrl/link de Drive
  // que devuelve el backend de staff — acá ni siquiera se expone, ver tieneFoto más abajo). ────
  fotoArchivo: File | null = null;
  fotoPreviewUrl: string | null = null;
  fotoLoading = false;
  fotoError = '';
  fotoGuardada = false;
  // true si el cliente ya tenía una foto guardada (tieneFoto en la respuesta del backend) o si
  // recién la subió en esta misma sesión — bloqueado/opaco hasta que pide "Actualizar".
  fotoBloqueada = false;
  fotoColapsado = false;
  private fotoColapsoTimeout: ReturnType<typeof setTimeout> | null = null;

  // ── Modal de confirmación antes de guardar (2026-12-02, pedido explícito del usuario) ─────────
  // No reemplaza la validación de formato de cada campo (sigue pasando ANTES de abrir el modal,
  // en solicitarConfirmacionX() de abajo) — solo confirma la intención del cliente antes de
  // disparar la llamada real. No se reusa <app-confirm-modal> de SharedModule a propósito: este
  // módulo (LealtadPublicModule) está deliberadamente aislado del shell de staff (ver docstring de
  // la clase), así que el modal se hand-rollea acá mismo, mismo criterio que el resto del CSS
  // propio de esta pantalla (.pc-*/.rn-*).
  confirmModal: { campo: 'email' | 'fechaNacimiento' | 'foto' } | null = null;

  // Clave única de localStorage — un solo teléfono con sesión activa a la vez (pantalla de un solo
  // uso por dispositivo, no hace falta soportar varios simultáneos).
  private static readonly SESION_STORAGE_KEY = 'lealtad-consulta-sesion';

  // Conteo ascendente del saldo (único momento "de producto" de todo el
  // módulo — un cliente real viendo su puntaje). Respeta
  // prefers-reduced-motion igual que el resto de Lealtad: si está activo,
  // se muestra el valor final directo sin animar.
  saldoAnimado = 0;
  private saldoAnimFrame: number | null = null;

  // ── Rediseño DESIGN_SPEC.md (2026-12-23) — estado de UI puro, ver comentario de Vista/
  // FiltroMovimiento arriba. Nunca persistido, se resetea en nuevaConsulta() como el resto del
  // estado visible. ─────────────────────────────────────────────────────────────────────────
  vista: Vista = 'resumen';
  busquedaMovimientos = '';
  filtroMovimiento: FiltroMovimiento = 'todos';
  movimientoDetalle: LoyaltyConsultaMovimientoPublico | null = null;

  // ── Asistente guiado de 3 pasos (2026-12-23, sección 4.7.3 de DESIGN_SPEC.md, mockup "03.
  // Modal sin registro") — atajo de ALTA por primera vez, NO reemplaza la pestaña "Mi perfil"
  // (sección 4.6, los 3 `pc-email-box` de siempre): comparte exactamente el mismo estado
  // (email/fechaNacimiento/fotoArchivo/*Bloqueado(a)/*Error/*Guardado) y los mismos
  // guardarX()/onFotoSeleccionada() — nunca duplica esa lógica, solo la encadena. ───────────────
  wizardAbierto = false;
  wizardPaso: 1 | 2 | 3 | 4 = 1;

  constructor(private loyalty: LoyaltyService) {}

  // 'Acumulación de puntos'/'Bonificación'/'Migración' comparten bucket (suman puntos, mismo
  // color/ícono en el spec) — 'Ajuste' y 'Canje' son los otros 2 baldes. Nunca null/'otro': los 5
  // tipoLabel reales del backend (ver TIPO_LABELS_PUBLICOS en loyalty-ledger.service.js) ya caen
  // en alguno de los 3 a propósito.
  private static bucketDeTipo(tipoLabel: string): FiltroMovimiento {
    if (tipoLabel === 'Ajuste') return 'ajustes';
    if (tipoLabel === 'Canje') return 'canjes';
    return 'acumulacion';
  }

  cambiarVista(v: Vista): void { this.vista = v; }

  /** Handler de la tira "Completa tu información" (sección 4.4) — completo navega a la pestaña
   *  Perfil de siempre ("Ver ›"); incompleto abre el wizard guiado en vez de navegar
   *  ("Agregar ›", pedido explícito del usuario tras ver el mockup). */
  onTocarPerfilTira(): void {
    if (this.perfilCamposCompletos === this.perfilCamposTotal) this.cambiarVista('perfil');
    else this.abrirWizard();
  }

  /** Abre el wizard saltando directo al primer campo pendiente — si no falta ninguno (caso raro,
   *  tira ya debería mostrar "Ver" en vez de "Agregar"), arranca en el paso 1 por default. */
  abrirWizard(): void {
    if (!this.emailBloqueado) this.wizardPaso = 1;
    else if (!this.fechaNacimientoBloqueada) this.wizardPaso = 2;
    else if (!this.fotoBloqueada) this.wizardPaso = 3;
    else this.wizardPaso = 1;
    this.wizardAbierto = true;
  }

  /** Solo cierra — nunca limpia lo ya tipeado: todavía no se guardó nada acá, así que no hay
   *  riesgo, y así no se pierde si el cliente lo vuelve a abrir más tarde. */
  cerrarWizard(): void {
    this.wizardAbierto = false;
  }

  /** Los 3 segmentos de arriba son clicables — salto libre, sin validar el paso que se abandona. */
  wizardIrAPaso(n: 1 | 2 | 3 | 4): void {
    this.wizardPaso = n;
  }

  wizardAtras(): void {
    if (this.wizardPaso > 1) this.wizardPaso = (this.wizardPaso - 1) as 1 | 2 | 3;
  }

  /** Limpia el campo del paso actual a su estado vacío (cada campo es opcional) y avanza como
   *  wizardContinuar() — queda vacío, que siempre es válido, así que nunca bloquea el avance. */
  wizardOmitir(): void {
    if (this.wizardPaso === 1) {
      this.email = '';
      this.emailError = '';
    } else if (this.wizardPaso === 2) {
      this.fechaNacimiento = '';
      this.fechaNacimientoError = '';
    } else if (this.wizardPaso === 3) {
      this.fotoArchivo = null;
      this.limpiarPreviewFoto();
      this.fotoError = '';
    }
    this.wizardContinuar();
  }

  /** Valida el campo del paso actual SOLO si tiene algo tipeado (cada campo es opcional, vacío
   *  siempre es válido) reusando las mismas constantes de formato que el resto del archivo —
   *  fecha de nacimiento (input type="date") y foto (ya validada en onFotoSeleccionada()) no
   *  necesitan ninguna validación adicional acá. Si es inválido, deja el error visible y NO
   *  avanza. */
  wizardContinuar(): void {
    if (this.wizardPaso === 1) {
      const email = this.email.trim();
      if (email && !EMAIL_RE.test(email)) {
        this.emailError = EMAIL_ERROR_FORMATO;
        return;
      }
    }
    if (this.wizardPaso < 4) this.wizardPaso = (this.wizardPaso + 1) as 2 | 3 | 4;
  }

  /** Paso 4 ("Guardar información") — encadena guardarEmail()/guardarFechaNacimiento()/
   *  guardarFoto() SOLO para los campos que tengan valor y no estén ya bloqueados (evita pisar un
   *  dato ya guardado en una sesión anterior). Si no quedó nada pendiente de guardar (todo
   *  omitido o ya completo), cierra directo. Un fallo parcial en alguno no bloquea el cierre del
   *  wizard — el *Error correspondiente queda visible si el cliente abre "Mi perfil" después, y
   *  puede reintentar ese campo desde ahí, como siempre. */
  wizardGuardarInformacion(): void {
    const tareas: Array<(onDone: () => void) => void> = [];
    if (this.email.trim() && !this.emailBloqueado) tareas.push((onDone) => this.guardarEmail(onDone));
    if (this.fechaNacimiento.trim() && !this.fechaNacimientoBloqueada) tareas.push((onDone) => this.guardarFechaNacimiento(onDone));
    if (this.fotoArchivo && !this.fotoBloqueada) tareas.push((onDone) => this.guardarFoto(onDone));

    if (!tareas.length) {
      this.cerrarWizard();
      return;
    }

    const ejecutar = (indice: number): void => {
      if (indice >= tareas.length) {
        this.cerrarWizard();
        return;
      }
      tareas[indice](() => ejecutar(indice + 1));
    };
    ejecutar(0);
  }

  /** Atajo de la franja de 3 columnas (sección 4.3) — filtra Y navega a la pestaña Movimientos en
   *  un solo tap, como pide el spec ("cada columna filtra el historial"). */
  filtrarPorBucket(f: FiltroMovimiento): void {
    this.filtroMovimiento = f;
    this.vista = 'movimientos';
  }

  limpiarFiltrosMovimientos(): void {
    this.busquedaMovimientos = '';
    this.filtroMovimiento = 'todos';
  }

  abrirDetalleMovimiento(m: LoyaltyConsultaMovimientoPublico): void { this.movimientoDetalle = m; }
  cerrarDetalleMovimiento(): void { this.movimientoDetalle = null; }

  /** Los últimos 4 (orden ya descendente del backend) — modo "vista previa" de la pestaña Resumen
   *  (sección 4.5). Nunca aplica buscador/filtro: esos solo viven en la pestaña Movimientos. */
  get movimientosRecientes(): LoyaltyConsultaMovimientoPublico[] {
    return this.result?.movimientos.slice(0, 4) ?? [];
  }

  /** Suma SOLO de los movimientos ya cargados (máximo 20, ver listarMovimientosPublicos en el
   *  backend) — deliberadamente NO es un total histórico/de por vida, el payload de este endpoint
   *  anónimo nunca trae más que eso. La plantilla lo rotula como "recientes", nunca como "total". */
  get resumenPorBucket(): Record<FiltroMovimiento, { puntos: number; conteo: number }> {
    const acc: Record<FiltroMovimiento, { puntos: number; conteo: number }> = {
      todos: { puntos: 0, conteo: 0 },
      acumulacion: { puntos: 0, conteo: 0 },
      ajustes: { puntos: 0, conteo: 0 },
      canjes: { puntos: 0, conteo: 0 },
    };
    for (const m of this.result?.movimientos ?? []) {
      const bucket = LealtadConsultaComponent.bucketDeTipo(m.tipoLabel);
      acc[bucket].puntos += m.puntos;
      acc[bucket].conteo += 1;
      acc.todos.puntos += m.puntos;
      acc.todos.conteo += 1;
    }
    return acc;
  }

  get movimientosFiltrados(): LoyaltyConsultaMovimientoPublico[] {
    const texto = this.busquedaMovimientos.trim().toLowerCase();
    return (this.result?.movimientos ?? []).filter((m) => {
      if (this.filtroMovimiento !== 'todos' && LealtadConsultaComponent.bucketDeTipo(m.tipoLabel) !== this.filtroMovimiento) {
        return false;
      }
      return !texto || m.tipoLabel.toLowerCase().includes(texto);
    });
  }

  // Día actual en zona America/Mexico_City, como 'YYYY-MM-DD' (2026-12-23) — mismo criterio que
  // tarjeta-detail.component.ts#periodoActualMexico(): compara por el día real en México, nunca
  // por el huso horario del navegador del cliente (puede estar consultando desde otro país). El
  // locale 'en-CA' formatea directo como YYYY-MM-DD, listo para comparar como string o partir.
  private static diaMx(fecha: Date): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(fecha);
  }

  /** Agrupa `movimientosFiltrados` para los subencabezados cronológicos (sección 4.5, mockup
   *  "02. Historial y filtros") — conserva el orden descendente que ya trae el backend, sin
   *  reordenar nada. El día de HOY (en México, ver diaMx) tiene su propio grupo con la fecha
   *  completa ("22 de diciembre, 2026"); cualquier otro día, aunque sea del mismo mes en curso,
   *  colapsa a "Mes, Año" (Title Case, coma — nunca "de" entre mes y año, ver mockup). */
  get movimientosAgrupados(): { mesLabel: string; items: LoyaltyConsultaMovimientoPublico[] }[] {
    const grupos: { mesLabel: string; items: LoyaltyConsultaMovimientoPublico[] }[] = [];
    const hoyMx = LealtadConsultaComponent.diaMx(new Date());
    for (const m of this.movimientosFiltrados) {
      const fecha = new Date(m.fecha);
      const diaMx = LealtadConsultaComponent.diaMx(fecha);
      const [anio, mes, dia] = diaMx.split('-');
      const nombreMes = MESES_ES[Number(mes) - 1];
      const mesLabel = diaMx === hoyMx
        ? `${Number(dia)} de ${nombreMes}, ${anio}`
        : `${nombreMes.charAt(0).toUpperCase()}${nombreMes.slice(1)}, ${anio}`;
      const ultimo = grupos[grupos.length - 1];
      if (ultimo && ultimo.mesLabel === mesLabel) {
        ultimo.items.push(m);
      } else {
        grupos.push({ mesLabel, items: [m] });
      }
    }
    return grupos;
  }

  /** Avatar con foto real (sección 4.3) — el backend NUNCA devuelve la URL de Drive a este
   *  endpoint anónimo (`tieneFoto` es solo un booleano, ver loyalty-recovery.service.js), así que
   *  solo existe un avatar real en la MISMA sesión en que el cliente acaba de subirla (preview
   *  local, `fotoPreviewUrl`). Un reingreso con `tieneFoto: true` pero sin preview en memoria cae
   *  al criterio "sin foto" del spec — nunca se muestra una caja/ícono sustituto. */
  get avatarUrl(): string | null {
    return this.fotoPreviewUrl;
  }

  // Parte entera/decimal del saldo animado separadas (sección 4.3: peso visual distinto para
  // cada una) — se calculan acá, no con `.split('.')` encadenado sobre un pipe en la plantilla,
  // para que el formato quede en un solo lugar testeable.
  get saldoParteEntera(): string {
    return Math.trunc(this.saldoAnimado).toLocaleString('es-MX');
  }

  get saldoParteDecimal(): string {
    return (Math.abs(this.saldoAnimado) % 1).toFixed(2).slice(1); // ".XX"
  }

  // Rating visual de 3 estrellas (mockup de diseño) — 2026-12-02 (pedido explícito del usuario):
  // YA NO compara `nivel` a texto plano (`=== 'Oro'`/`'Plata'`). Kore es dueño del catálogo de
  // niveles (ver LoyaltyKoreNivel/listarNivelesKore en el backend) y puede renombrar o agregar
  // niveles cuando quiera — ese hardcode se rompía en silencio apenas pasara. Ahora se deriva de
  // `nivelRango`/`nivelTotal` (posición del nivel dentro del catálogo ACTIVO, calculada
  // server-side en loyalty-recovery.service.js#_rangoNivelParaRespuesta, ordenado por `porcentaje`
  // ascendente — ver loyalty-config.service.js#obtenerRangoNivel). Escala proporcionalmente a las
  // 3 estrellas fijas de la UI: con el catálogo histórico de 3 niveles (Bronce/Plata/Oro) da
  // exactamente 1/2/3, igual que antes; con más o menos niveles reparte proporcional. Fallback a 1
  // estrella (nunca 0, sigue siendo un nivel válido) si el backend no pudo calcular el rango.
  get tierRank(): number {
    if (!this.result) return 0;
    const { nivelRango, nivelTotal } = this.result;
    if (!nivelRango || !nivelTotal) return 1;
    return Math.min(3, Math.max(1, Math.ceil((nivelRango / nivelTotal) * 3)));
  }

  // ── Píldora de progreso de perfil (2026-12-02, pedido explícito del usuario) ─────────────────
  // Puramente de UI, incentivo visual sin recompensa de puntos — se deriva de los mismos 3 flags
  // *Bloqueado/*Bloqueada que ya existían (reflejan si el dato llegó YA guardado del backend o se
  // acaba de guardar en esta sesión), sin pedir ni exponer ningún campo nuevo.
  readonly perfilCamposTotal = 3;

  get perfilCamposCompletos(): number {
    return [this.emailBloqueado, this.fechaNacimientoBloqueada, this.fotoBloqueada].filter(Boolean).length;
  }

  /** Handler del botón de envío en paso 'telefono' (2026-11-09, reemplaza la llamada directa a
   *  solicitarCodigo()). Si hay una sesión guardada en localStorage para ESTE MISMO teléfono,
   *  prueba `verConsultaSesion()` primero — éxito salta directo al saldo sin pasar por el paso de
   *  código; fallo (sesión inválida/expirada/agotada) cae al camino de siempre. Sin sesión
   *  guardada (o de otro teléfono), delega 100% en solicitarCodigo() de siempre — esa función es
   *  la única dueña de la validación de formato del teléfono, no se duplica acá. */
  iniciarConsulta(): void {
    if (this.loading) return;
    const telefono = this.telefono.trim();
    const tokenGuardado = this.leerSesionLocal(telefono);

    if (!tokenGuardado) {
      this.solicitarCodigo();
      return;
    }

    this.error = '';
    this.tarjetaInactiva = false;
    this.loading = true;
    this.loyalty.verConsultaSesion(telefono, tokenGuardado).subscribe({
      next: (res) => {
        this.loading = false;
        this.result = res;
        this.usosRestantes = res.usosRestantes;
        this.email = res.emailContacto ?? '';
        this.emailBloqueado = !!res.emailContacto;
        this.emailColapsado = this.emailBloqueado;
        this.fechaNacimiento = res.fechaNacimientoCliente ?? '';
        this.fechaNacimientoBloqueada = !!res.fechaNacimientoCliente;
        this.fechaNacimientoColapsado = this.fechaNacimientoBloqueada;
        this.fotoBloqueada = !!res.tieneFoto;
        this.fotoColapsado = this.fotoBloqueada;
        this.animarSaldo(res.saldoPuntos);
        if (this.usosRestantes > 0) {
          this.sesionToken = tokenGuardado;
          this.guardarSesionLocal(telefono, tokenGuardado);
        } else {
          this.sesionToken = null;
          this.borrarSesionLocal();
        }
      },
      // Tarjeta inactiva (2026-12-02) es la ÚNICA excepción que se distingue acá — mostrarlo
      // directo evita gastar un código real (SMS/WhatsApp) en un cliente que de todas formas
      // nunca va a poder ver su saldo. Cualquier otra causa (sesión expirada/agotada/inválida)
      // sigue cayendo al camino normal de pedir un código nuevo, como siempre.
      error: (err: { error?: { code?: string } }) => {
        this.loading = false;
        this.borrarSesionLocal();
        if (err?.error?.code === 'LOYALTY_TARJETA_INACTIVA') {
          this.error = TARJETA_INACTIVA_ERROR;
          this.tarjetaInactiva = true;
          return;
        }
        this.solicitarCodigo();
      },
    });
  }

  // ── Persistencia de la sesión en el dispositivo (2026-11-09) ──────────────────────────────
  // try/catch defensivo: localStorage puede fallar (modo privado del navegador, cuota, bloqueo de
  // sitio) — nunca debe romper el flujo real, en el peor caso el cliente simplemente vuelve a
  // pedir un código la próxima vez, como si esta feature no existiera.
  private guardarSesionLocal(telefono: string, token: string): void {
    try {
      localStorage.setItem(
        LealtadConsultaComponent.SESION_STORAGE_KEY,
        JSON.stringify({ telefono, token }),
      );
    } catch { /* no crítico, ver comentario de arriba */ }
  }

  private leerSesionLocal(telefono: string): string | null {
    try {
      const raw = localStorage.getItem(LealtadConsultaComponent.SESION_STORAGE_KEY);
      if (!raw) return null;
      const datos = JSON.parse(raw) as { telefono?: string; token?: string };
      return datos.telefono === telefono && datos.token ? datos.token : null;
    } catch {
      return null;
    }
  }

  private borrarSesionLocal(): void {
    try { localStorage.removeItem(LealtadConsultaComponent.SESION_STORAGE_KEY); } catch { /* no crítico */ }
  }

  solicitarCodigo(): void {
    if (this.loading) return;
    const telefono = this.telefono.trim();
    this.error = '';
    this.tarjetaInactiva = false;

    if (!TELEFONO_RE.test(telefono)) {
      this.error = 'Ingresa un celular válido de 10 dígitos.';
      return;
    }

    this.loading = true;
    this.loyalty.solicitarCodigoRecuperacion(telefono).subscribe({
      next: (res) => {
        this.loading = false;
        // Backoff incremental (2026-12-02): bloqueado → NO se generó ningún código, nos quedamos
        // en el paso 'telefono' con una cuenta regresiva en vez de avanzar a 'codigo'.
        if (res.esperaSegundos && res.esperaSegundos > 0) {
          this.mensajeSolicitud = res.mensaje;
          this.iniciarEsperaRegeneracion(res.esperaSegundos);
          return;
        }
        this.mensajeSolicitud = res.mensaje;
        this.codigoDev = res.codigoDev ?? null;
        this.paso = 'codigo';
      },
      // El endpoint de solicitud nunca responde error por "no encontrado"
      // (anti-enumeración) — un error acá es de verdad infraestructura/red.
      error: () => {
        this.loading = false;
        this.error = 'No pudimos procesar tu solicitud. Intenta de nuevo en unos minutos.';
      },
    });
  }

  consultar(): void {
    if (this.loading) return;
    const codigo = this.codigo.trim();
    this.error = '';
    this.tarjetaInactiva = false;

    if (!CODIGO_RE.test(codigo)) {
      this.error = GENERIC_ERROR;
      return;
    }

    const telefono = this.telefono.trim();
    this.loading = true;
    this.loyalty.confirmarCodigoConsulta(telefono, codigo).subscribe({
      next: (res) => {
        this.loading = false;
        this.result = res;
        // Sesión de consulta (2026-11-09) — token en texto plano UNA sola vez, igual que
        // codigoDev arriba: se persiste en localStorage (ver guardarSesionLocal), nunca se loguea.
        this.sesionToken = res.token ?? null;
        this.usosRestantes = res.usosRestantes ?? 0;
        this.email = res.emailContacto ?? '';
        this.emailBloqueado = !!res.emailContacto;
        this.emailColapsado = this.emailBloqueado;
        this.fechaNacimiento = res.fechaNacimientoCliente ?? '';
        this.fechaNacimientoBloqueada = !!res.fechaNacimientoCliente;
        this.fechaNacimientoColapsado = this.fechaNacimientoBloqueada;
        this.fotoBloqueada = !!res.tieneFoto;
        this.fotoColapsado = this.fotoBloqueada;
        this.animarSaldo(res.saldoPuntos);
        if (this.sesionToken && this.usosRestantes > 0) {
          this.guardarSesionLocal(telefono, this.sesionToken);
        } else {
          this.borrarSesionLocal();
        }
      },
      // Nunca propagar err?.error?.error acá (a diferencia del resto de la
      // app, house convention) — el backend siempre manda el mismo mensaje
      // para 422 (D8), pero esta pantalla no distingue NI siquiera un 429 o
      // un error de red: un solo texto, sin importar la causa. Tarjeta
      // inactiva (2026-12-02) es la ÚNICA excepción — se distingue por
      // `code`, nunca mostrando el texto que manda el backend.
      error: (err: { error?: { code?: string } }) => {
        this.loading = false;
        const esInactiva = err?.error?.code === 'LOYALTY_TARJETA_INACTIVA';
        this.error = esInactiva ? TARJETA_INACTIVA_ERROR : GENERIC_ERROR;
        this.tarjetaInactiva = esInactiva;
      },
    });
  }

  /** Valida formato y abre el modal de confirmación (2026-12-02, pedido explícito del usuario) —
   *  la validación de formato sigue pasando ACÁ, antes de mostrar nada; el modal solo confirma la
   *  intención, nunca la reemplaza. El guardado real sigue siendo guardarEmail() de siempre,
   *  disparado por confirmarGuardado() tras el "Sí, guardar" del modal. */
  solicitarConfirmacionEmail(): void {
    if (this.emailLoading || !this.sesionToken) return;
    const email = this.email.trim();
    this.emailError = '';
    this.emailGuardado = false;

    if (!EMAIL_RE.test(email)) {
      this.emailError = EMAIL_ERROR_FORMATO;
      return;
    }
    this.confirmModal = { campo: 'email' };
  }

  /** Deja o actualiza un correo de contacto futuro (2026-11-09) — opcional, el cliente puede
   *  ignorarlo. Requiere la sesión abierta por consultar()/iniciarConsulta(), pero NO la consume
   *  (no toca usosRestantes). Al guardar con éxito, el campo vuelve a quedar bloqueado/opaco y la
   *  caja se contrae sola (2026-12-02) — ver actualizarEmail() para desbloquearla/expandirla de
   *  nuevo. Nunca se llama directo desde el template — ver solicitarConfirmacionEmail() arriba.
   *  `onDone` (2026-12-23, opcional): se llama en next Y en error — permite que
   *  wizardGuardarInformacion() encadene este guardado con los otros 2, sin duplicar esta lógica. */
  guardarEmail(onDone?: () => void): void {
    if (this.emailLoading || !this.sesionToken) { onDone?.(); return; }
    const email = this.email.trim();
    this.emailError = '';
    this.emailGuardado = false;

    if (!EMAIL_RE.test(email)) {
      this.emailError = EMAIL_ERROR_FORMATO;
      onDone?.();
      return;
    }

    this.emailLoading = true;
    this.loyalty.guardarEmailConsulta(this.telefono.trim(), this.sesionToken, email).subscribe({
      next: (res) => {
        this.emailLoading = false;
        this.emailGuardado = true;
        this.email = res.emailContacto;
        this.emailBloqueado = true;
        if (this.emailColapsoTimeout) clearTimeout(this.emailColapsoTimeout);
        this.emailColapsoTimeout = setTimeout(() => { this.emailColapsado = true; }, COLAPSO_AUTOMATICO_MS);
        onDone?.();
      },
      // Acá SÍ se distingue el `code` (no el texto) — formato inválido no es parte del threat
      // model de enumeración (ver EMAIL_ERROR_FORMATO arriba), cualquier otra causa (sesión
      // expirada/agotada, red) comparte el mensaje genérico de siempre.
      error: (err: { error?: { code?: string } }) => {
        this.emailLoading = false;
        this.emailError = err?.error?.code === 'LOYALTY_EMAIL_INVALIDO' ? EMAIL_ERROR_FORMATO : EMAIL_ERROR_GENERICO;
        onDone?.();
      },
    });
  }

  /** Desbloquea un correo ya registrado para editarlo (2026-11-09) — el valor actual queda
   *  precargado en el input, el cliente lo modifica y vuelve a llamar guardarEmail(). Expande la
   *  caja de nuevo (2026-12-02) — no tendría sentido dejarla contraída mientras se edita. */
  actualizarEmail(): void {
    this.emailBloqueado = false;
    this.emailColapsado = false;
    if (this.emailColapsoTimeout) clearTimeout(this.emailColapsoTimeout);
    this.emailError = '';
    this.emailGuardado = false;
  }

  /** Valida formato y abre el modal de confirmación (2026-12-02) — mismo criterio que
   *  solicitarConfirmacionEmail(): la validación sigue pasando acá, el modal solo confirma. */
  solicitarConfirmacionFechaNacimiento(): void {
    if (this.fechaNacimientoLoading || !this.sesionToken) return;
    const fechaNacimiento = this.fechaNacimiento.trim();
    this.fechaNacimientoError = '';
    this.fechaNacimientoGuardado = false;

    if (!fechaNacimiento) {
      this.fechaNacimientoError = FECHA_NACIMIENTO_ERROR_FORMATO;
      return;
    }
    this.confirmModal = { campo: 'fechaNacimiento' };
  }

  /** Deja o actualiza la fecha de nacimiento que el cliente certifica él mismo (2026-11-23) —
   *  mismo patrón que guardarEmail(): opcional, requiere la sesión abierta, NO la consume. Nunca
   *  se llama directo desde el template — ver solicitarConfirmacionFechaNacimiento() arriba. */
  guardarFechaNacimiento(onDone?: () => void): void {
    if (this.fechaNacimientoLoading || !this.sesionToken) { onDone?.(); return; }
    const fechaNacimiento = this.fechaNacimiento.trim();
    this.fechaNacimientoError = '';
    this.fechaNacimientoGuardado = false;

    if (!fechaNacimiento) {
      this.fechaNacimientoError = FECHA_NACIMIENTO_ERROR_FORMATO;
      onDone?.();
      return;
    }

    this.fechaNacimientoLoading = true;
    this.loyalty.guardarFechaNacimientoConsulta(this.telefono.trim(), this.sesionToken, fechaNacimiento).subscribe({
      next: (res) => {
        this.fechaNacimientoLoading = false;
        this.fechaNacimientoGuardado = true;
        this.fechaNacimiento = res.fechaNacimientoCliente;
        this.fechaNacimientoBloqueada = true;
        if (this.fechaNacimientoColapsoTimeout) clearTimeout(this.fechaNacimientoColapsoTimeout);
        this.fechaNacimientoColapsoTimeout = setTimeout(() => { this.fechaNacimientoColapsado = true; }, COLAPSO_AUTOMATICO_MS);
        onDone?.();
      },
      // Mismo criterio que guardarEmail(): se distingue el `code` de formato/rango inválido (no es
      // parte del threat model de enumeración), cualquier otra causa comparte el mensaje genérico.
      error: (err: { error?: { code?: string } }) => {
        this.fechaNacimientoLoading = false;
        this.fechaNacimientoError = err?.error?.code === 'LOYALTY_FECHA_NACIMIENTO_INVALIDA'
          ? FECHA_NACIMIENTO_ERROR_FORMATO : FECHA_NACIMIENTO_ERROR_GENERICO;
        onDone?.();
      },
    });
  }

  /** Desbloquea una fecha de nacimiento ya registrada para editarla (2026-11-23) — el valor actual
   *  queda precargado, el cliente lo modifica y vuelve a llamar guardarFechaNacimiento(). Expande
   *  la caja de nuevo (2026-12-02). */
  actualizarFechaNacimiento(): void {
    this.fechaNacimientoBloqueada = false;
    this.fechaNacimientoColapsado = false;
    if (this.fechaNacimientoColapsoTimeout) clearTimeout(this.fechaNacimientoColapsoTimeout);
    this.fechaNacimientoError = '';
    this.fechaNacimientoGuardado = false;
  }

  /** Handler de `<input type="file">` (2026-11-23) — valida tipo/tamaño EN EL CLIENTE (mismo
   *  criterio que el backend, ver FOTO_MIME_RE/FOTO_MAX_BYTES arriba, solo para evitar un viaje
   *  de red con un archivo que de entrada no va a pasar) y arma un preview local con
   *  `URL.createObjectURL` — nunca se sube nada todavía, eso lo hace guardarFoto(). */
  onFotoSeleccionada(event: Event): void {
    const input = event.target as HTMLInputElement;
    const archivo = input.files?.[0] ?? null;
    this.fotoError = '';
    this.fotoGuardada = false;
    this.limpiarPreviewFoto();

    if (!archivo) {
      this.fotoArchivo = null;
      return;
    }
    if (!FOTO_MIME_RE.test(archivo.type)) {
      this.fotoError = FOTO_ERROR_TIPO;
      this.fotoArchivo = null;
      input.value = '';
      return;
    }
    if (archivo.size > FOTO_MAX_BYTES) {
      this.fotoError = FOTO_ERROR_TAMANIO;
      this.fotoArchivo = null;
      input.value = '';
      return;
    }

    this.fotoArchivo = archivo;
    this.fotoPreviewUrl = URL.createObjectURL(archivo);
  }

  /** Abre el modal de confirmación para la foto ya elegida (2026-12-02) — mismo criterio que
   *  solicitarConfirmacionEmail(): la foto ya pasó la validación de tipo/tamaño en
   *  onFotoSeleccionada(), acá solo se confirma la intención de subirla. */
  solicitarConfirmacionFoto(): void {
    if (this.fotoLoading || !this.sesionToken || !this.fotoArchivo) return;
    this.confirmModal = { campo: 'foto' };
  }

  /** Sube la foto ya elegida con onFotoSeleccionada() (2026-11-23) — mismo patrón bloqueado/
   *  editar que guardarEmail()/guardarFechaNacimiento(): opcional, requiere la sesión abierta, NO
   *  la consume. Nunca pide un fotoUrl de vuelta (D6-D8, payload mínimo) — el preview local ya
   *  elegido sigue siendo la única imagen que se muestra, incluso después de guardar con éxito.
   *  Nunca se llama directo desde el template — ver solicitarConfirmacionFoto() arriba. */
  guardarFoto(onDone?: () => void): void {
    if (this.fotoLoading || !this.sesionToken || !this.fotoArchivo) { onDone?.(); return; }
    this.fotoError = '';
    this.fotoGuardada = false;

    this.fotoLoading = true;
    this.loyalty.guardarFotoConsulta(this.telefono.trim(), this.sesionToken, this.fotoArchivo).subscribe({
      next: () => {
        this.fotoLoading = false;
        this.fotoGuardada = true;
        this.fotoBloqueada = true;
        if (this.fotoColapsoTimeout) clearTimeout(this.fotoColapsoTimeout);
        this.fotoColapsoTimeout = setTimeout(() => { this.fotoColapsado = true; }, COLAPSO_AUTOMATICO_MS);
        onDone?.();
      },
      // Mismo criterio que guardarEmail()/guardarFechaNacimiento(): se distingue el `code` de
      // tipo/tamaño inválido, cualquier otra causa comparte el mensaje genérico.
      error: (err: { error?: { code?: string } }) => {
        this.fotoLoading = false;
        this.fotoError = err?.error?.code === 'LOYALTY_FOTO_INVALIDA' ? FOTO_ERROR_TIPO : FOTO_ERROR_GENERICO;
        onDone?.();
      },
    });
  }

  /** Desbloquea una foto ya registrada para reemplazarla (2026-11-23) — a diferencia de email/
   *  fecha de nacimiento no hay valor previo para precargar (nunca se expone el fotoUrl de Drive
   *  a este endpoint anónimo, ver tieneFoto): el cliente simplemente elige un archivo nuevo.
   *  Expande la caja de nuevo (2026-12-02). */
  actualizarFoto(): void {
    this.fotoBloqueada = false;
    this.fotoColapsado = false;
    if (this.fotoColapsoTimeout) clearTimeout(this.fotoColapsoTimeout);
    this.fotoError = '';
    this.fotoGuardada = false;
    this.fotoArchivo = null;
    this.limpiarPreviewFoto();
  }

  /** Toggle manual de colapsar/expandir (2026-12-02) — solo visible en el template una vez el
   *  campo ya está completo (ver *ngIf="xBloqueado" del botón). */
  toggleEmailColapsado(): void { this.emailColapsado = !this.emailColapsado; }
  toggleFechaNacimientoColapsado(): void { this.fechaNacimientoColapsado = !this.fechaNacimientoColapsado; }
  toggleFotoColapsado(): void { this.fotoColapsado = !this.fotoColapsado; }

  /** Dispara el guardado real tras el "Sí, guardar" del modal (2026-12-02) — delega 100% en
   *  guardarEmail()/guardarFechaNacimiento()/guardarFoto() de siempre, la validación de formato ya
   *  pasó en solicitarConfirmacionX() antes de abrir el modal. */
  confirmarGuardado(): void {
    const campo = this.confirmModal?.campo;
    this.confirmModal = null;
    if (campo === 'email') this.guardarEmail();
    else if (campo === 'fechaNacimiento') this.guardarFechaNacimiento();
    else if (campo === 'foto') this.guardarFoto();
  }

  cancelarConfirmacion(): void {
    this.confirmModal = null;
  }

  private limpiarPreviewFoto(): void {
    if (this.fotoPreviewUrl) {
      URL.revokeObjectURL(this.fotoPreviewUrl);
      this.fotoPreviewUrl = null;
    }
  }

  reintentarSolicitud(): void {
    this.paso = 'telefono';
    this.codigo = '';
    this.error = '';
    this.tarjetaInactiva = false;
    this.mensajeSolicitud = '';
    this.codigoDev = null;
  }

  /** Arranca (o reinicia) la cuenta regresiva del backoff de regeneración (2026-12-02) — un
   *  `setInterval` de 1s que decrementa `esperaSegundos` hasta 0, momento en el que el botón de
   *  "Enviar código de verificación" vuelve a habilitarse solo. */
  private iniciarEsperaRegeneracion(segundos: number): void {
    this.cancelarEsperaRegeneracion();
    this.esperaSegundos = segundos;
    this.esperaIntervalId = setInterval(() => {
      this.esperaSegundos--;
      if (this.esperaSegundos <= 0) {
        this.cancelarEsperaRegeneracion();
      }
    }, 1000);
  }

  private cancelarEsperaRegeneracion(): void {
    if (this.esperaIntervalId != null) {
      clearInterval(this.esperaIntervalId);
      this.esperaIntervalId = null;
    }
  }

  /** Formato mm:ss para la cuenta regresiva del template (ej. "0:30", "10:00"). */
  formatearEspera(segundos: number): string {
    const m = Math.floor(segundos / 60);
    const s = segundos % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  /** "Salir" — resetea el estado VISIBLE del componente (vuelve a paso 'telefono', limpia el
   *  teléfono tipeado, el resultado, etc.). NUNCA borra la sesión guardada en localStorage
   *  (ver resetSesionYEmail) — si la borrara, reingresar el MISMO teléfono nunca podría saltarse
   *  el código, que es justo el punto de la sesión post-código (ver docstring de la clase). */
  nuevaConsulta(): void {
    this.paso = 'telefono';
    this.telefono = '';
    this.codigo = '';
    this.result = null;
    this.error = '';
    this.tarjetaInactiva = false;
    this.mensajeSolicitud = '';
    this.codigoDev = null;
    this.resetSesionYEmail();
    this.cancelarAnimacionSaldo();
    this.saldoAnimado = 0;
    this.cancelarEsperaRegeneracion();
    this.esperaSegundos = 0;
    this.confirmModal = null;
    this.vista = 'resumen';
    this.limpiarFiltrosMovimientos();
    this.movimientoDetalle = null;
    this.wizardAbierto = false;
    this.wizardPaso = 1;
  }

  /** Limpia el estado EN MEMORIA de la sesión/email/fecha de nacimiento/foto (nunca el
   *  localStorage, ver nuevaConsulta). */
  private resetSesionYEmail(): void {
    this.sesionToken = null;
    this.usosRestantes = 0;
    this.email = '';
    this.emailError = '';
    this.emailGuardado = false;
    this.emailBloqueado = false;
    this.emailColapsado = false;
    if (this.emailColapsoTimeout) clearTimeout(this.emailColapsoTimeout);
    this.fechaNacimiento = '';
    this.fechaNacimientoError = '';
    this.fechaNacimientoGuardado = false;
    this.fechaNacimientoBloqueada = false;
    this.fechaNacimientoColapsado = false;
    if (this.fechaNacimientoColapsoTimeout) clearTimeout(this.fechaNacimientoColapsoTimeout);
    this.fotoArchivo = null;
    this.limpiarPreviewFoto();
    this.fotoError = '';
    this.fotoGuardada = false;
    this.fotoBloqueada = false;
    this.fotoColapsado = false;
    if (this.fotoColapsoTimeout) clearTimeout(this.fotoColapsoTimeout);
  }

  private animarSaldo(valor: number): void {
    this.cancelarAnimacionSaldo();
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      this.saldoAnimado = valor;
      return;
    }
    const duracion = 700;
    const inicio = performance.now();
    const paso = (ahora: number) => {
      const progreso = Math.min(1, (ahora - inicio) / duracion);
      this.saldoAnimado = valor * progreso;
      if (progreso < 1) {
        this.saldoAnimFrame = requestAnimationFrame(paso);
      } else {
        this.saldoAnimado = valor;
        this.saldoAnimFrame = null;
      }
    };
    this.saldoAnimFrame = requestAnimationFrame(paso);
  }

  private cancelarAnimacionSaldo(): void {
    if (this.saldoAnimFrame != null) {
      cancelAnimationFrame(this.saldoAnimFrame);
      this.saldoAnimFrame = null;
    }
  }

  ngOnDestroy(): void {
    this.cancelarAnimacionSaldo();
    this.limpiarPreviewFoto();
    this.cancelarEsperaRegeneracion();
    if (this.emailColapsoTimeout) clearTimeout(this.emailColapsoTimeout);
    if (this.fechaNacimientoColapsoTimeout) clearTimeout(this.fechaNacimientoColapsoTimeout);
    if (this.fotoColapsoTimeout) clearTimeout(this.fotoColapsoTimeout);
  }
}
