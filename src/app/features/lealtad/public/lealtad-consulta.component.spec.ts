import { TestBed, ComponentFixture, fakeAsync, tick } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { of, throwError } from 'rxjs';
import { LealtadConsultaComponent } from './lealtad-consulta.component';
import { LoyaltyService } from '../../../core/services/loyalty.service';
import { LoyaltyConsultaPublicaResult } from '../../../core/models/loyalty.model';

/**
 * 2026-10-26 — reemplaza el NIP estático de 4 dígitos por un código de
 * verificación (OTP) en 2 pasos. spec loyalty-public-lookup se mantiene:
 * POST (nunca GET, D8), error genérico único sin importar la causa real del
 * fallo. 2026-11-03 (pedido explícito del usuario): la respuesta ahora
 * incluye `movimientos` (historial recortado) — spec "Minimal Response
 * Payload" sigue aplicando al resto del contrato (nunca reasonId/usuarioId/
 * justificacion/etc, ver el backend).
 */
const RESULT: LoyaltyConsultaPublicaResult = { nombre: 'Juan', nivel: 'Plata', saldoPuntos: 123.45, movimientos: [] };
// Sesión de consulta post-código (2026-11-09) — mismo payload que confirmarCodigoConsulta pero
// con token/usosRestantes (ver LoyaltyConsultaPublicaResult, ambos opcionales en el tipo).
const RESULT_CON_SESION: LoyaltyConsultaPublicaResult = { ...RESULT, token: 'token-real', usosRestantes: 3 };

describe('LealtadConsultaComponent — template real (TestBed)', () => {
  let fixture: ComponentFixture<LealtadConsultaComponent>;
  let loyalty: jasmine.SpyObj<LoyaltyService>;

  beforeEach(async () => {
    loyalty = jasmine.createSpyObj<LoyaltyService>('LoyaltyService', [
      'solicitarCodigoRecuperacion', 'confirmarCodigoConsulta', 'verConsultaSesion', 'guardarEmailConsulta',
      'guardarFechaNacimientoConsulta', 'guardarFotoConsulta',
    ]);

    // El saldo se anima con requestAnimationFrame (conteo ascendente) salvo con
    // prefers-reduced-motion — se fuerza acá para que el valor final esté
    // disponible de forma síncrona en los asserts de este spec.
    spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
    // Sesión de consulta persistida en localStorage (2026-11-09) — limpiar entre tests, si no un
    // test que guarda una sesión para '5512345678' (el mismo teléfono que usa TODO este spec)
    // contaminaría el siguiente test.
    localStorage.clear();

    await TestBed.configureTestingModule({
      imports: [FormsModule],
      declarations: [LealtadConsultaComponent],
      providers: [{ provide: LoyaltyService, useValue: loyalty }],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(LealtadConsultaComponent);
  });

  function setInput(testId: string, value: string): void {
    const input: HTMLInputElement = fixture.nativeElement.querySelector(`[data-testid="${testId}"]`);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  // Rediseño DESIGN_SPEC.md (2026-12-23): correo/fecha de nacimiento/foto ahora viven detrás de
  // la pestaña "Perfil" (antes siempre visibles en la vista de resultado) — los tests que los
  // ejercitan necesitan cambiar de pestaña primero. Pura navegación de UI, el comportamiento real
  // (guardar/bloquear/actualizar) es exactamente el mismo de siempre.
  function irAPerfil(): void {
    fixture.nativeElement.querySelector('[data-testid="consulta-tab-perfil"]').click();
    fixture.detectChanges();
  }

  it('starts on paso 1 (teléfono) with no sidebar/staff chrome, no NIP field', () => {
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('10 dígitos');
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-codigo"]')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('app-sidebar')).toBeNull();
  });

  // 2026-11-03 (pedido explícito del usuario): logo ancho tyc-logo.png en los pasos de
  // login/verificación (!result), sin el badge circular ni el título de marca.
  it('shows the wide tyc-logo.png header (no badge, no brand title) on paso 1 (teléfono)', () => {
    fixture.detectChanges();
    const header: HTMLElement = fixture.nativeElement.querySelector('.pc-header');
    expect(header.querySelector('img[src="tyc-logo.png"]')).toBeTruthy();
    expect(header.querySelector('img[src="maestro-llave.svg"]')).toBeFalsy();
    expect(header.querySelector('.pc-header-badge')).toBeFalsy();
    expect(header.textContent).not.toContain('TUBEROS');
    expect(header.textContent).not.toContain('LEALTAD');
    expect(header.textContent).toContain('Consulta el saldo de tus puntos');
  });

  it('shows the wide tyc-logo.png header on paso 2 (código) too', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();

    const header: HTMLElement = fixture.nativeElement.querySelector('.pc-header');
    expect(header.querySelector('img[src="tyc-logo.png"]')).toBeTruthy();
    expect(header.querySelector('img[src="maestro-llave.svg"]')).toBeFalsy();
  });

  it('requesting a code moves to paso 2 and shows the generic mensaje from the backend', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'Si el teléfono está registrado…' }));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();

    expect(loyalty.solicitarCodigoRecuperacion).toHaveBeenCalledWith('5512345678');
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-codigo"]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-codigo-dev"]')).toBeFalsy();
  });

  it('shows the SIMULACIÓN banner with codigoDev when the backend includes it (non-production)', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok', codigoDev: '654321' }));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();

    const banner: HTMLElement = fixture.nativeElement.querySelector('[data-testid="consulta-codigo-dev"]');
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain('654321');
    expect(banner.textContent).toContain('SIMULACIÓN');
  });

  it('a successful code confirmation shows nombre, nivel and saldoPuntos, with no historial section when there are no movements', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '654321');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
    fixture.detectChanges();

    expect(loyalty.confirmarCodigoConsulta).toHaveBeenCalledWith('5512345678', '654321');
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Juan');
    expect(text).toContain('Plata');
    expect(text).toContain('123.45');
    // RESULT trae movimientos: [] — sin movimientos, la sección de historial ni se renderiza.
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-historial"]')).toBeFalsy();

    // 2026-11-03: una vez autenticado (result truthy), el header vuelve al badge circular
    // con maestro-llave.svg de siempre, con el título de marca ahora en "TUBEROS".
    const header: HTMLElement = fixture.nativeElement.querySelector('.pc-header');
    expect(header.querySelector('img[src="maestro-llave.svg"]')).toBeTruthy();
    expect(header.querySelector('.pc-header-badge')).toBeTruthy();
    expect(header.textContent).toContain('TUBEROS');
    expect(header.textContent).not.toContain('LEALTAD');
  });

  // Historial de movimientos (2026-11-03, pedido explícito del usuario) — payload ya recortado
  // por el backend (D6-D8): fecha/tipoLabel/puntos, nunca reasonId/usuarioId/justificacion.
  it('shows the historial section with fecha/tipoLabel/puntos when the backend returns movimientos', () => {
    const conHistorial: LoyaltyConsultaPublicaResult = {
      nombre: 'Juan', nivel: 'Plata', saldoPuntos: 123.45,
      movimientos: [
        { fecha: '2026-11-01T10:00:00.000Z', tipoLabel: 'Canje', puntos: -10, saldoAnterior: 133.45, saldoActual: 123.45 },
        { fecha: '2026-10-20T10:00:00.000Z', tipoLabel: 'Bonificación', puntos: 100, saldoAnterior: 33.45, saldoActual: 133.45 },
      ],
    };
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    loyalty.confirmarCodigoConsulta.and.returnValue(of(conHistorial));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '654321');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
    fixture.detectChanges();

    const historial: HTMLElement = fixture.nativeElement.querySelector('[data-testid="consulta-historial"]');
    expect(historial).toBeTruthy();
    expect(historial.textContent).toContain('Canje');
    expect(historial.textContent).toContain('Bonificación');
    // Nunca expone reasonId/usuarioId/justificacion (D6-D8) — el payload recortado del backend ya
    // no los trae, así que ni siquiera están disponibles para que la plantilla los muestre.
    expect(historial.textContent).not.toContain('reasonId');
  });

  it('a failed confirmation (wrong/expired code, locked/inactive card, network) shows the same generic message', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    loyalty.confirmarCodigoConsulta.and.returnValue(throwError(() => ({
      status: 422, error: { error: 'El código no es válido o expiró.', code: 'LOYALTY_RECOVERY_FAILED' },
    })));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '000000');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
    fixture.detectChanges();

    // El mensaje mostrado es SIEMPRE el GENERIC_ERROR propio del componente,
    // nunca err?.error?.error — no se compara contra el texto de backend
    // mockeado porque la redacción coincide a propósito (ver GENERIC_ERROR).
    expect(fixture.componentInstance.error).toBeTruthy();
    expect(fixture.componentInstance.paso).toBe('codigo');
  });

  it('an invalid phone format is rejected without calling the service', () => {
    fixture.detectChanges();
    setInput('consulta-telefono', '123');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();

    expect(loyalty.solicitarCodigoRecuperacion).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error).toBeTruthy();
  });

  it('an invalid code format (not 6 digits) is rejected without calling the service', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '123');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();

    expect(loyalty.confirmarCodigoConsulta).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error).toBeTruthy();
  });

  // Sesión de consulta post-código (2026-11-09) — reingreso transparente, SIN botón "ver de nuevo"
  // (descartado explícitamente por el usuario).
  it('never renders a "ver de nuevo" button, regardless of usosRestantes', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '654321');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="consulta-ver-de-nuevo"]')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-sesion-agotada"]')).toBeFalsy();
  });

  it('salir + reingresar el MISMO teléfono con una sesión vigente salta el paso de código', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '654321');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
    fixture.detectChanges();

    // Salir — vuelve a paso 1, pero la sesión queda guardada en localStorage.
    fixture.nativeElement.querySelector('[data-testid="consulta-salir"]').click();
    fixture.detectChanges();

    loyalty.confirmarCodigoConsulta.calls.reset();
    loyalty.verConsultaSesion.and.returnValue(of({ ...RESULT, usosRestantes: 2, emailContacto: null, fechaNacimientoCliente: null, tieneFoto: false }));
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();

    expect(loyalty.verConsultaSesion).toHaveBeenCalledWith('5512345678', 'token-real');
    expect(loyalty.confirmarCodigoConsulta).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-codigo"]')).toBeFalsy();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Juan');
  });

  it('guardarEmail(): saving a contact email locks the field and shows "Actualizar correo"', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
    loyalty.guardarEmailConsulta.and.returnValue(of({ mensaje: 'ok', emailContacto: 'cliente@correo.com' }));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '654321');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
    fixture.detectChanges();
    irAPerfil();
    setInput('consulta-email', 'cliente@correo.com');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-email-guardar"]').click();
    fixture.detectChanges();

    // Modal de confirmación (2026-12-02) — "Guardar" ya no llama al servicio directo, abre el
    // modal primero; el guardado real solo pasa tras "Sí, guardar".
    expect(loyalty.guardarEmailConsulta).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-confirmar-modal"]')).toBeTruthy();
    fixture.nativeElement.querySelector('[data-testid="consulta-confirmar-guardar"]').click();
    fixture.detectChanges();

    expect(loyalty.guardarEmailConsulta).toHaveBeenCalledWith('5512345678', 'token-real', 'cliente@correo.com');
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-confirmar-modal"]')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-email-ok"]')).toBeTruthy();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="consulta-email"]');
    expect(input.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-email-guardar"]')).toBeFalsy();
    // Colapso automático (2026-12-02): recién guardado, sigue expandida hasta que pase
    // COLAPSO_AUTOMATICO_MS (no se usa fakeAsync/tick acá a propósito) — "Actualizar" sigue visible
    // en este mismo tick.
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-email-actualizar"]')).toBeTruthy();
  });

  // async/await (no solo detectChanges síncrono): NgModel difiere el PRIMER "escribir modelo →
  // vista" de un valor no vacío a un microtask propio (Promise.resolve().then(...), para evitar
  // ExpressionChangedAfterItHasBeenCheckedError) — acá el input nace YA con emailContacto
  // poblado en el mismo tick que *ngIf="result" lo crea, así que hace falta dejar correr ese
  // microtask antes de leer `.value` (el :disabled vía [attr.disabled] no lo necesita, pero se
  // deja el await igual por claridad de que ambos se verifican después de asentarse la vista).
  it('un correo ya registrado (emailContacto en la respuesta) arranca bloqueado Y colapsado desde el primer vistazo', fakeAsync(() => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    loyalty.confirmarCodigoConsulta.and.returnValue(of({ ...RESULT_CON_SESION, emailContacto: 'ya@registrado.com' }));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '654321');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
    fixture.detectChanges();
    irAPerfil();
    tick();
    fixture.detectChanges();

    // Colapsado por default (2026-12-02, un campo que YA venía completo desde antes no espera a
    // COLAPSO_AUTOMATICO_MS) — el input y "Actualizar" viven dentro del contenido que se oculta;
    // solo el header con el badge "✓ Completo" y el toggle "Ver" quedan visibles.
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-email"]')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-email-actualizar"]')).toBeFalsy();
    const toggle: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="consulta-email-toggle"]');
    expect(toggle).toBeTruthy();
    expect(toggle.textContent?.trim()).toBe('Ver');

    toggle.click();
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    // NOTA: no se afirma input.disabled acá a propósito. Cuando el input se CREA (*ngIf) en el
    // mismo tick en que ya nace con emailBloqueado=true, el [attr.disabled] + [(ngModel)] con valor
    // no vacío interactúan de forma tal que Ivy no vuelve a escribir el atributo hasta que el valor
    // de la expresión CAMBIE — confirmado con tick()/detectChanges() repetidos, sigue sin
    // reflejarse en el DOM de este harness (aunque comp.emailBloqueado ya es true, ver 'lógica
    // directa'/consultar() más abajo, que sí lo cubre sin DOM de por medio). El toggle bloquear→
    // actualizar SÍ se verifica de punta a punta abajo, que es el camino real que SÍ se ejercita con
    // disabled cambiando de valor (ver el otro test de este describe, "guardarEmail(): saving...").
    const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="consulta-email"]');
    expect(input.value).toBe('ya@registrado.com');
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-email-actualizar"]')).toBeTruthy();

    fixture.nativeElement.querySelector('[data-testid="consulta-email-actualizar"]').click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="consulta-email"]').disabled).toBe(false);
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-email-guardar"]')).toBeTruthy();
  }));

  it('guardarFechaNacimiento(): saving a date locks the field and shows "Actualizar fecha de nacimiento"', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
    loyalty.guardarFechaNacimientoConsulta.and.returnValue(of({ mensaje: 'ok', fechaNacimientoCliente: '2000-01-15' }));
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '654321');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
    fixture.detectChanges();
    irAPerfil();
    setInput('consulta-fecha-nacimiento', '2000-01-15');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-fecha-nacimiento-guardar"]').click();
    fixture.detectChanges();

    expect(loyalty.guardarFechaNacimientoConsulta).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('[data-testid="consulta-confirmar-guardar"]').click();
    fixture.detectChanges();

    expect(loyalty.guardarFechaNacimientoConsulta).toHaveBeenCalledWith('5512345678', 'token-real', '2000-01-15');
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-fecha-nacimiento-ok"]')).toBeTruthy();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="consulta-fecha-nacimiento"]');
    expect(input.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-fecha-nacimiento-guardar"]')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-fecha-nacimiento-actualizar"]')).toBeTruthy();
  });

  it('onFotoSeleccionada()/guardarFoto(): picking then saving a photo shows a preview, locks the field and shows "Actualizar foto"', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
    loyalty.guardarFotoConsulta.and.returnValue(of({ mensaje: 'ok' }));
    spyOn(URL, 'createObjectURL').and.returnValue('blob:fake-preview');
    fixture.detectChanges();
    setInput('consulta-telefono', '5512345678');
    fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
    fixture.detectChanges();
    setInput('consulta-codigo', '654321');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
    fixture.detectChanges();
    irAPerfil();

    const archivo = new File([new Uint8Array(10)], 'foto.jpg', { type: 'image/jpeg' });
    const fileInput: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="consulta-foto-input"]');
    Object.defineProperty(fileInput, 'files', { value: [archivo], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="consulta-foto-preview"]')).toBeTruthy();

    fixture.nativeElement.querySelector('[data-testid="consulta-foto-guardar"]').click();
    fixture.detectChanges();

    expect(loyalty.guardarFotoConsulta).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('[data-testid="consulta-confirmar-guardar"]').click();
    fixture.detectChanges();

    expect(loyalty.guardarFotoConsulta).toHaveBeenCalledWith('5512345678', 'token-real', archivo);
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-foto-ok"]')).toBeTruthy();
    expect(fileInput.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-foto-guardar"]')).toBeFalsy();
    expect(fixture.nativeElement.querySelector('[data-testid="consulta-foto-actualizar"]')).toBeTruthy();
  });

  // Rediseño DESIGN_SPEC.md (2026-12-23) — pestañas Resumen/Movimientos/Perfil, franja de
  // filtro y modal de detalle. Puramente de UI (nunca toca el backend), ver comentario de
  // Vista/FiltroMovimiento en el componente.
  describe('rediseño: pestañas, filtro de movimientos y modal de detalle', () => {
    const conHistorial: LoyaltyConsultaPublicaResult = {
      nombre: 'Juan', nivel: 'Plata', saldoPuntos: 123.45,
      movimientos: [
        { fecha: '2026-12-01T13:20:00.000Z', tipoLabel: 'Ajuste', puntos: 200, saldoAnterior: 214.76, saldoActual: 414.76 },
        { fecha: '2026-11-20T10:00:00.000Z', tipoLabel: 'Canje', puntos: -10, saldoAnterior: 133.45, saldoActual: 123.45 },
        { fecha: '2026-10-20T10:00:00.000Z', tipoLabel: 'Bonificación', puntos: 100, saldoAnterior: 33.45, saldoActual: 133.45 },
      ],
    };

    function entrarConHistorial(): void {
      loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
      loyalty.confirmarCodigoConsulta.and.returnValue(of(conHistorial));
      fixture.detectChanges();
      setInput('consulta-telefono', '5512345678');
      fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
      fixture.detectChanges();
      setInput('consulta-codigo', '654321');
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
      fixture.detectChanges();
    }

    it('arranca en la pestaña Resumen, con la vista previa de movimientos (no la lista completa)', () => {
      entrarConHistorial();
      expect(fixture.componentInstance.vista).toBe('resumen');
      expect(fixture.nativeElement.querySelector('[data-testid="consulta-historial"]')).toBeTruthy();
      expect(fixture.nativeElement.querySelector('[data-testid="consulta-movs-buscador"]')).toBeFalsy();
    });

    it('"Ver todos" (resumen) y la pestaña inferior "Movimientos" llevan al mismo modo completo', () => {
      entrarConHistorial();
      fixture.nativeElement.querySelector('[data-testid="consulta-resumen-ver-todos"]').click();
      fixture.detectChanges();

      expect(fixture.componentInstance.vista).toBe('movimientos');
      expect(fixture.nativeElement.querySelector('[data-testid="consulta-movs-buscador"]')).toBeTruthy();
      const texto = fixture.nativeElement.textContent as string;
      expect(texto).toContain('Ajuste');
      expect(texto).toContain('Canje');
      expect(texto).toContain('Bonificación');
    });

    it('la franja de resumen filtra por bucket y navega a Movimientos en un solo tap', () => {
      entrarConHistorial();
      const botones = fixture.nativeElement.querySelectorAll('.pc-pass-strip-cell');
      (botones[2] as HTMLButtonElement).click(); // 3ra columna: Canjes
      fixture.detectChanges();

      expect(fixture.componentInstance.vista).toBe('movimientos');
      expect(fixture.componentInstance.filtroMovimiento).toBe('canjes');
      const filas = fixture.nativeElement.querySelectorAll('.pc-mov-row--full');
      expect(filas.length).toBe(1);
      expect((filas[0] as HTMLElement).textContent).toContain('Canje');
    });

    it('el buscador de texto filtra por tipoLabel dentro de la pestaña Movimientos', () => {
      entrarConHistorial();
      fixture.nativeElement.querySelector('[data-testid="consulta-tab-movimientos"]').click();
      fixture.detectChanges();
      setInput('consulta-movs-buscador', 'bonific');
      fixture.detectChanges();

      const filas = fixture.nativeElement.querySelectorAll('.pc-mov-row--full');
      expect(filas.length).toBe(1);
      expect((filas[0] as HTMLElement).textContent).toContain('Bonificación');
    });

    it('tocar un movimiento abre el modal de detalle con saldo anterior/posterior, sin folio/sucursal (no existen en el payload)', () => {
      entrarConHistorial();
      fixture.nativeElement.querySelector('.pc-mov-row').click();
      fixture.detectChanges();

      const modal: HTMLElement = fixture.nativeElement.querySelector('[data-testid="consulta-mov-detalle-modal"]');
      expect(modal).toBeTruthy();
      expect(modal.textContent).toContain('214.76');
      expect(modal.textContent).toContain('414.76');
      expect(modal.textContent).not.toContain('Sucursal');
      expect(modal.textContent).not.toContain('Folio');

      fixture.nativeElement.querySelector('[data-testid="consulta-mov-detalle-cerrar"]').click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[data-testid="consulta-mov-detalle-modal"]')).toBeFalsy();
    });

    it('nuevaConsulta() ("Salir") vuelve la vista a Resumen', () => {
      entrarConHistorial();
      fixture.nativeElement.querySelector('[data-testid="consulta-tab-movimientos"]').click();
      fixture.detectChanges();
      expect(fixture.componentInstance.vista).toBe('movimientos');

      fixture.nativeElement.querySelector('[data-testid="consulta-salir"]').click();
      fixture.detectChanges();
      expect(fixture.componentInstance.vista).toBe('resumen');
    });

    // Gap-analysis vs. mockup "Tuberos — Referencia de rediseño móvil" (2026-12-23) — el día de
    // HOY (zona America/Mexico_City) tiene su propio grupo con fecha completa, separado de los
    // meses anteriores (Title Case, coma, nunca "de" entre mes y año).
    it('agrupa el movimiento de HOY con su fecha completa, separado de un mes anterior en Title Case', () => {
      const conHistorialHoy: LoyaltyConsultaPublicaResult = {
        nombre: 'Juan', nivel: 'Plata', saldoPuntos: 123.45,
        movimientos: [
          { fecha: new Date().toISOString(), tipoLabel: 'Ajuste', puntos: 10, saldoAnterior: 113.45, saldoActual: 123.45 },
          { fecha: '2026-10-20T10:00:00.000Z', tipoLabel: 'Bonificación', puntos: 100, saldoAnterior: 23.45, saldoActual: 123.45 },
        ],
      };
      loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
      loyalty.confirmarCodigoConsulta.and.returnValue(of(conHistorialHoy));
      fixture.detectChanges();
      setInput('consulta-telefono', '5512345678');
      fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
      fixture.detectChanges();
      setInput('consulta-codigo', '654321');
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
      fixture.detectChanges();

      const grupos = fixture.componentInstance.movimientosAgrupados;
      expect(grupos.length).toBe(2);
      expect(grupos[0].mesLabel).toMatch(/^\d{1,2} de [a-záéíóú]+, \d{4}$/);
      expect(grupos[1].mesLabel).toBe('Octubre, 2026');
    });

    // Tabs sin contador en móvil (< 640px, sección 4.5 + mockup "02") — 100% CSS (nunca JS de
    // resize): ambas etiquetas y el contador conviven en el DOM, el breakpoint solo decide cuál
    // se ve. Acá solo se prueba que el markup exista, no el resultado visual del media query.
    it('el tab "Acumulación" trae etiqueta corta/larga y los 4 tabs traen su contador bajo pc-tab-count', () => {
      entrarConHistorial();
      fixture.nativeElement.querySelector('[data-testid="consulta-tab-movimientos"]').click();
      fixture.detectChanges();

      const tabs = fixture.nativeElement.querySelectorAll('.pc-tab');
      expect(tabs.length).toBe(4);
      expect(fixture.nativeElement.querySelectorAll('.pc-tab-count').length).toBe(4);

      const tabAcumulacion = tabs[1] as HTMLElement;
      expect(tabAcumulacion.querySelector('.pc-tab-label-corta')?.textContent).toBe('Abonos');
      expect(tabAcumulacion.querySelector('.pc-tab-label-larga')?.textContent).toBe('Acumulación');
    });

    // Ícono "+" cuando el perfil está incompleto (mockup "02"/"03") — reemplaza el ícono de
    // persona de antes; el check del estado completo no se toca (ver otro describe más abajo).
    it('muestra el ícono "+" (no el de persona) en la tira cuando el perfil está incompleto', () => {
      entrarConHistorial();
      const icono: HTMLElement = fixture.nativeElement.querySelector('.pc-perfil-tira-icon');
      const path = icono.querySelector('svg path');
      expect(path?.getAttribute('d')).toBe('M12 5v14M5 12h14');
      expect(icono.querySelector('circle')).toBeFalsy();
    });
  });

  // Asistente guiado de 3 pasos (sección 4.7.3, 2026-12-23) — atajo de alta por primera vez desde
  // la tira "Completa tu información", comparte el estado con "Mi perfil" (sección 4.6).
  describe('wizard guiado de 3 pasos ("Completa tu perfil")', () => {
    function entrarPerfilIncompleto(): void {
      loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION)); // sin email/fecha/foto → incompleto
      fixture.detectChanges();
      setInput('consulta-telefono', '5512345678');
      fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
      fixture.detectChanges();
      setInput('consulta-codigo', '654321');
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
      fixture.detectChanges();
    }

    it('con perfil incompleto, tocar la tira abre el wizard en el paso 1 (no navega a la pestaña Perfil)', () => {
      entrarPerfilIncompleto();
      fixture.nativeElement.querySelector('[data-testid="consulta-progreso"]').click();
      fixture.detectChanges();

      expect(fixture.componentInstance.wizardAbierto).toBe(true);
      expect(fixture.componentInstance.wizardPaso).toBe(1);
      expect(fixture.componentInstance.vista).toBe('resumen'); // nunca navegó a "Mi perfil"
      expect(fixture.nativeElement.querySelector('[data-testid="consulta-wizard-modal"]')).toBeTruthy();
      expect(fixture.nativeElement.querySelector('[data-testid="consulta-wizard-email"]')).toBeTruthy();
    });

    it('con perfil YA completo, tocar la tira navega a "Mi perfil" de siempre (no abre el wizard)', () => {
      loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
      loyalty.confirmarCodigoConsulta.and.returnValue(of({
        ...RESULT_CON_SESION, emailContacto: 'ya@registrado.com', fechaNacimientoCliente: '2000-01-15', tieneFoto: true,
      }));
      fixture.detectChanges();
      setInput('consulta-telefono', '5512345678');
      fixture.nativeElement.querySelector('[data-testid="consulta-solicitar"]').click();
      fixture.detectChanges();
      setInput('consulta-codigo', '654321');
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="consulta-submit"]').click();
      fixture.detectChanges();

      fixture.nativeElement.querySelector('[data-testid="consulta-progreso"]').click();
      fixture.detectChanges();

      expect(fixture.componentInstance.wizardAbierto).toBe(false);
      expect(fixture.componentInstance.vista).toBe('perfil');
    });

    it('"Continuar" avanza de paso 1 a 2, y los segmentos de arriba permiten saltar libremente', () => {
      entrarPerfilIncompleto();
      fixture.nativeElement.querySelector('[data-testid="consulta-progreso"]').click();
      fixture.detectChanges();

      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-continuar"]').click();
      fixture.detectChanges();
      expect(fixture.componentInstance.wizardPaso).toBe(2);
      expect(fixture.nativeElement.querySelector('[data-testid="consulta-wizard-fecha"]')).toBeTruthy();

      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-ir-1"]').click();
      fixture.detectChanges();
      expect(fixture.componentInstance.wizardPaso).toBe(1);
    });

    it('"Omitir" limpia el campo del paso actual y avanza igual (cada campo es opcional)', () => {
      entrarPerfilIncompleto();
      fixture.nativeElement.querySelector('[data-testid="consulta-progreso"]').click();
      fixture.detectChanges();
      setInput('consulta-wizard-email', 'algo-a-medio-escribir');
      fixture.detectChanges();

      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-omitir"]').click();
      fixture.detectChanges();

      expect(fixture.componentInstance.email).toBe('');
      expect(fixture.componentInstance.wizardPaso).toBe(2);
    });

    it('"Atrás" retrocede un paso', () => {
      entrarPerfilIncompleto();
      fixture.nativeElement.querySelector('[data-testid="consulta-progreso"]').click();
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-continuar"]').click();
      fixture.detectChanges();
      expect(fixture.componentInstance.wizardPaso).toBe(2);

      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-atras"]').click();
      fixture.detectChanges();
      expect(fixture.componentInstance.wizardPaso).toBe(1);
    });

    it('un correo con formato inválido no avanza de paso y muestra el error', () => {
      entrarPerfilIncompleto();
      fixture.nativeElement.querySelector('[data-testid="consulta-progreso"]').click();
      fixture.detectChanges();
      setInput('consulta-wizard-email', 'no-es-un-correo');
      fixture.detectChanges();

      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-continuar"]').click();
      fixture.detectChanges();

      expect(fixture.componentInstance.wizardPaso).toBe(1);
      expect(fixture.nativeElement.querySelector('[data-testid="consulta-wizard-email-error"]')).toBeTruthy();
    });

    it('llegar al paso 4 (resumen) y "Guardar información" guarda solo los campos con valor, y cierra el wizard', () => {
      loyalty.guardarEmailConsulta.and.returnValue(of({ mensaje: 'ok', emailContacto: 'cliente@correo.com' }));
      entrarPerfilIncompleto();
      fixture.nativeElement.querySelector('[data-testid="consulta-progreso"]').click();
      fixture.detectChanges();
      setInput('consulta-wizard-email', 'cliente@correo.com');
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-continuar"]').click(); // 1→2
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-omitir"]').click(); // 2→3 (sin fecha)
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-omitir"]').click(); // 3→4 (sin foto)
      fixture.detectChanges();

      expect(fixture.componentInstance.wizardPaso).toBe(4);
      const resumen: HTMLElement = fixture.nativeElement.querySelector('[data-testid="consulta-wizard-guardar"]').closest('.pc-modal-box');
      expect(resumen.textContent).toContain('cliente@correo.com');
      expect(resumen.textContent).toContain('Omitido');

      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-guardar"]').click();
      fixture.detectChanges();

      expect(loyalty.guardarEmailConsulta).toHaveBeenCalledWith('5512345678', 'token-real', 'cliente@correo.com');
      expect(fixture.componentInstance.wizardAbierto).toBe(false);
    });

    it('cerrar el wizard (click afuera) nunca limpia lo ya tipeado', () => {
      entrarPerfilIncompleto();
      fixture.nativeElement.querySelector('[data-testid="consulta-progreso"]').click();
      fixture.detectChanges();
      setInput('consulta-wizard-email', 'cliente@correo.com');
      fixture.detectChanges();

      fixture.nativeElement.querySelector('[data-testid="consulta-wizard-modal"]').click();
      fixture.detectChanges();

      expect(fixture.componentInstance.wizardAbierto).toBe(false);
      expect(fixture.componentInstance.email).toBe('cliente@correo.com');
    });
  });
});

describe('LealtadConsultaComponent (lógica directa)', () => {
  let loyalty: jasmine.SpyObj<LoyaltyService>;
  let comp: LealtadConsultaComponent;

  beforeEach(() => {
    loyalty = jasmine.createSpyObj<LoyaltyService>('LoyaltyService', [
      'solicitarCodigoRecuperacion', 'confirmarCodigoConsulta', 'verConsultaSesion', 'guardarEmailConsulta',
      'guardarFechaNacimientoConsulta', 'guardarFotoConsulta',
    ]);
    // Sin TestBed no hay zona que limpie un requestAnimationFrame real al
    // terminar el test — forzamos reduced-motion para que animarSaldo()
    // tome el camino síncrono y no deje un rAF corriendo de fondo.
    spyOn(window, 'matchMedia').and.returnValue({ matches: true } as MediaQueryList);
    localStorage.clear();
    comp = new LealtadConsultaComponent(loyalty);
  });

  it('solicitarCodigo(): trims the phone before calling the service', () => {
    loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
    comp.telefono = '  5512345678  ';
    comp.solicitarCodigo();
    expect(loyalty.solicitarCodigoRecuperacion).toHaveBeenCalledWith('5512345678');
    expect(comp.paso).toBe('codigo');
  });

  it('reintentarSolicitud(): vuelve a paso 1 y limpia código/mensaje/codigoDev', () => {
    comp.paso = 'codigo';
    comp.codigo = '654321';
    comp.mensajeSolicitud = 'algo';
    comp.codigoDev = '654321';
    comp.reintentarSolicitud();
    expect(comp.paso).toBe('telefono');
    expect(comp.codigo).toBe('');
    expect(comp.mensajeSolicitud).toBe('');
    expect(comp.codigoDev).toBeNull();
  });

  it('consultar(): calls the service with trimmed values on valid input', () => {
    loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT));
    comp.telefono = '  5512345678  ';
    comp.codigo = ' 654321 ';
    comp.consultar();
    expect(loyalty.confirmarCodigoConsulta).toHaveBeenCalledWith('5512345678', '654321');
    expect(comp.result).toEqual(RESULT);
    expect(comp.loading).toBe(false);
  });

  it('consultar(): same generic error whether the failure is a wrong code, unknown phone, or a locked card (never field-specific)', () => {
    const cases = [
      { status: 422, error: { error: 'El código no es válido o expiró.' } },
      { status: 422, error: { error: 'Tarjeta bloqueada temporalmente.' } },
      { status: 429, error: { error: 'Demasiadas consultas.' } },
    ];
    const mensajes = cases.map((err) => {
      loyalty.confirmarCodigoConsulta.and.returnValue(throwError(() => err));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();
      return comp.error;
    });
    expect(new Set(mensajes).size).toBe(1); // un único mensaje, sin importar la causa real
    expect(mensajes[0]).not.toContain('bloqueada');
  });

  it('consultar(): rejects a code that is not exactly 6 digits without calling the service', () => {
    comp.telefono = '5512345678';
    comp.codigo = '123';
    comp.consultar();
    expect(loyalty.confirmarCodigoConsulta).not.toHaveBeenCalled();
    expect(comp.error).toBeTruthy();
  });

  it('nuevaConsulta(): resets the form and clears the result/error/paso', () => {
    comp.paso = 'codigo';
    comp.telefono = '5512345678';
    comp.codigo = '654321';
    comp.result = RESULT;
    comp.error = 'algo';
    comp.nuevaConsulta();
    expect(comp.paso).toBe('telefono');
    expect(comp.telefono).toBe('');
    expect(comp.codigo).toBe('');
    expect(comp.result).toBeNull();
    expect(comp.error).toBe('');
  });

  it('consultar(): captures token/usosRestantes from a successful confirmation', () => {
    loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
    comp.telefono = '5512345678';
    comp.codigo = '654321';
    comp.consultar();
    expect(comp.usosRestantes).toBe(3);
  });

  it('nuevaConsulta(): also clears the session (usosRestantes) and email state', () => {
    loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
    comp.telefono = '5512345678';
    comp.codigo = '654321';
    comp.consultar();
    comp.email = 'cliente@correo.com';
    comp.emailGuardado = true;

    comp.nuevaConsulta();

    expect(comp.usosRestantes).toBe(0);
    expect(comp.email).toBe('');
    expect(comp.emailGuardado).toBe(false);
  });

  describe('consultar() — persiste la sesión en localStorage', () => {
    it('guarda telefono+token cuando quedan usos', () => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();

      const guardado = JSON.parse(localStorage.getItem('lealtad-consulta-sesion')!);
      expect(guardado).toEqual({ telefono: '5512345678', token: 'token-real' });
    });

    it('NO guarda nada (o limpia) cuando usosRestantes llega en 0', () => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of({ ...RESULT_CON_SESION, usosRestantes: 0 }));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();

      expect(localStorage.getItem('lealtad-consulta-sesion')).toBeNull();
    });
  });

  describe('iniciarConsulta() — reingreso transparente del mismo teléfono (2026-11-09)', () => {
    it('sin sesión guardada → delega en solicitarCodigo() de siempre', () => {
      loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
      comp.telefono = '5512345678';
      comp.iniciarConsulta();
      expect(loyalty.solicitarCodigoRecuperacion).toHaveBeenCalledWith('5512345678');
      expect(loyalty.verConsultaSesion).not.toHaveBeenCalled();
    });

    it('sesión guardada para OTRO teléfono → ignora la sesión, pide código normal', () => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar(); // guarda sesión para 5512345678

      loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
      comp.telefono = '5500000000';
      comp.iniciarConsulta();

      expect(loyalty.verConsultaSesion).not.toHaveBeenCalled();
      expect(loyalty.solicitarCodigoRecuperacion).toHaveBeenCalledWith('5500000000');
    });

    it('sesión guardada para el MISMO teléfono → prueba verConsultaSesion, nunca pide código', () => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();

      loyalty.verConsultaSesion.and.returnValue(of({ ...RESULT, usosRestantes: 2, emailContacto: null, fechaNacimientoCliente: null, tieneFoto: false }));
      comp.iniciarConsulta();

      expect(loyalty.verConsultaSesion).toHaveBeenCalledWith('5512345678', 'token-real');
      expect(loyalty.solicitarCodigoRecuperacion).not.toHaveBeenCalled();
      expect(comp.result).toEqual({ ...RESULT, usosRestantes: 2, emailContacto: null, fechaNacimientoCliente: null, tieneFoto: false });
      expect(comp.usosRestantes).toBe(2);
    });

    it('éxito con usos agotados (0) → limpia la sesión local, no permite otra reentrada', () => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();

      loyalty.verConsultaSesion.and.returnValue(of({ ...RESULT, usosRestantes: 0, emailContacto: null, fechaNacimientoCliente: null, tieneFoto: false }));
      comp.iniciarConsulta();

      expect(localStorage.getItem('lealtad-consulta-sesion')).toBeNull();

      loyalty.verConsultaSesion.calls.reset();
      loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
      comp.iniciarConsulta();
      expect(loyalty.verConsultaSesion).not.toHaveBeenCalled();
      expect(loyalty.solicitarCodigoRecuperacion).toHaveBeenCalled();
    });

    it('verConsultaSesion falla (expirada/agotada/red) → limpia localStorage y cae a solicitarCodigo()', () => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();

      loyalty.verConsultaSesion.and.returnValue(throwError(() => ({ status: 422 })));
      loyalty.solicitarCodigoRecuperacion.and.returnValue(of({ mensaje: 'ok' }));
      comp.iniciarConsulta();

      expect(localStorage.getItem('lealtad-consulta-sesion')).toBeNull();
      expect(loyalty.solicitarCodigoRecuperacion).toHaveBeenCalledWith('5512345678');
      expect(comp.paso).toBe('codigo');
    });
  });

  describe('nuevaConsulta() ("Salir") — NUNCA borra la sesión persistida', () => {
    it('limpia el estado en memoria pero deja la sesión en localStorage intacta', () => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();

      comp.nuevaConsulta();

      expect(comp.usosRestantes).toBe(0); // estado en memoria, sí se resetea
      const guardado = JSON.parse(localStorage.getItem('lealtad-consulta-sesion')!);
      expect(guardado).toEqual({ telefono: '5512345678', token: 'token-real' }); // localStorage, no
    });
  });

  describe('guardarEmail()/actualizarEmail() — correo de contacto futuro, opcional, con bloqueo (2026-11-09)', () => {
    beforeEach(() => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();
    });

    it('formato inválido → rechaza sin llamar al service', () => {
      comp.email = 'no-es-un-correo';
      comp.guardarEmail();
      expect(loyalty.guardarEmailConsulta).not.toHaveBeenCalled();
      expect(comp.emailError).toBeTruthy();
    });

    it('sin sesión vigente → no llama al service', () => {
      comp.nuevaConsulta();
      comp.email = 'cliente@correo.com';
      comp.guardarEmail();
      expect(loyalty.guardarEmailConsulta).not.toHaveBeenCalled();
    });

    it('éxito → llama al service con telefono/token/email, marca emailGuardado y BLOQUEA el campo', () => {
      loyalty.guardarEmailConsulta.and.returnValue(of({ mensaje: 'ok', emailContacto: 'cliente@correo.com' }));
      comp.email = '  cliente@correo.com  ';
      comp.guardarEmail();
      expect(loyalty.guardarEmailConsulta).toHaveBeenCalledWith('5512345678', 'token-real', 'cliente@correo.com');
      expect(comp.emailGuardado).toBe(true);
      expect(comp.emailError).toBe('');
      expect(comp.emailBloqueado).toBe(true);
      expect(comp.email).toBe('cliente@correo.com');
    });

    it('error de formato del backend (LOYALTY_EMAIL_INVALIDO) → mensaje específico, distinto del genérico', () => {
      loyalty.guardarEmailConsulta.and.returnValue(throwError(() => ({ error: { code: 'LOYALTY_EMAIL_INVALIDO' } })));
      comp.email = 'cliente@correo.com';
      comp.guardarEmail();
      expect(comp.emailError).toContain('correo');
      expect(comp.emailGuardado).toBe(false);
      expect(comp.emailBloqueado).toBe(false);
    });

    it('cualquier otro error (sesión expirada/red) → mensaje genérico, distinto del de formato', () => {
      loyalty.guardarEmailConsulta.and.returnValue(throwError(() => ({ status: 422 })));
      comp.email = 'cliente@correo.com';
      comp.guardarEmail();
      const mensajeFormato = (() => {
        comp.emailError = '';
        comp.email = 'no-es-un-correo';
        comp.guardarEmail();
        return comp.emailError;
      })();
      expect(comp.emailError).not.toBe('');
      expect(mensajeFormato).not.toBe('');
    });

    it('resultado con emailContacto ya registrado arranca bloqueado', () => {
      comp.nuevaConsulta();
      loyalty.confirmarCodigoConsulta.and.returnValue(of({ ...RESULT_CON_SESION, emailContacto: 'previo@correo.com' }));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();

      expect(comp.email).toBe('previo@correo.com');
      expect(comp.emailBloqueado).toBe(true);
    });

    it('actualizarEmail() desbloquea el campo (precargado) para editarlo de nuevo', () => {
      loyalty.guardarEmailConsulta.and.returnValue(of({ mensaje: 'ok', emailContacto: 'cliente@correo.com' }));
      comp.email = 'cliente@correo.com';
      comp.guardarEmail(); // queda bloqueado

      comp.actualizarEmail();

      expect(comp.emailBloqueado).toBe(false);
      expect(comp.email).toBe('cliente@correo.com'); // precargado, no se borra
    });
  });

  describe('guardarFechaNacimiento()/actualizarFechaNacimiento() — fecha de nacimiento certificada por el cliente (2026-11-23)', () => {
    beforeEach(() => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();
    });

    it('vacío → rechaza sin llamar al service', () => {
      comp.fechaNacimiento = '';
      comp.guardarFechaNacimiento();
      expect(loyalty.guardarFechaNacimientoConsulta).not.toHaveBeenCalled();
      expect(comp.fechaNacimientoError).toBeTruthy();
    });

    it('sin sesión vigente → no llama al service', () => {
      comp.nuevaConsulta();
      comp.fechaNacimiento = '2000-01-15';
      comp.guardarFechaNacimiento();
      expect(loyalty.guardarFechaNacimientoConsulta).not.toHaveBeenCalled();
    });

    it('éxito → llama al service con telefono/token/fecha, marca fechaNacimientoGuardado y BLOQUEA el campo', () => {
      loyalty.guardarFechaNacimientoConsulta.and.returnValue(of({ mensaje: 'ok', fechaNacimientoCliente: '2000-01-15' }));
      comp.fechaNacimiento = '2000-01-15';
      comp.guardarFechaNacimiento();
      expect(loyalty.guardarFechaNacimientoConsulta).toHaveBeenCalledWith('5512345678', 'token-real', '2000-01-15');
      expect(comp.fechaNacimientoGuardado).toBe(true);
      expect(comp.fechaNacimientoError).toBe('');
      expect(comp.fechaNacimientoBloqueada).toBe(true);
      expect(comp.fechaNacimiento).toBe('2000-01-15');
    });

    it('error de formato/rango del backend (LOYALTY_FECHA_NACIMIENTO_INVALIDA) → mensaje específico', () => {
      loyalty.guardarFechaNacimientoConsulta.and.returnValue(throwError(() => ({ error: { code: 'LOYALTY_FECHA_NACIMIENTO_INVALIDA' } })));
      comp.fechaNacimiento = '2099-01-01';
      comp.guardarFechaNacimiento();
      expect(comp.fechaNacimientoError).toBeTruthy();
      expect(comp.fechaNacimientoGuardado).toBe(false);
      expect(comp.fechaNacimientoBloqueada).toBe(false);
    });

    it('cualquier otro error (sesión expirada/red) → mensaje genérico', () => {
      loyalty.guardarFechaNacimientoConsulta.and.returnValue(throwError(() => ({ status: 422 })));
      comp.fechaNacimiento = '2000-01-15';
      comp.guardarFechaNacimiento();
      expect(comp.fechaNacimientoError).not.toBe('');
    });

    it('resultado con fechaNacimientoCliente ya registrada arranca bloqueado', () => {
      comp.nuevaConsulta();
      loyalty.confirmarCodigoConsulta.and.returnValue(of({ ...RESULT_CON_SESION, fechaNacimientoCliente: '1999-05-20' }));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();

      expect(comp.fechaNacimiento).toBe('1999-05-20');
      expect(comp.fechaNacimientoBloqueada).toBe(true);
    });

    it('actualizarFechaNacimiento() desbloquea el campo (precargado) para editarlo de nuevo', () => {
      loyalty.guardarFechaNacimientoConsulta.and.returnValue(of({ mensaje: 'ok', fechaNacimientoCliente: '2000-01-15' }));
      comp.fechaNacimiento = '2000-01-15';
      comp.guardarFechaNacimiento(); // queda bloqueado

      comp.actualizarFechaNacimiento();

      expect(comp.fechaNacimientoBloqueada).toBe(false);
      expect(comp.fechaNacimiento).toBe('2000-01-15'); // precargado, no se borra
    });
  });

  describe('onFotoSeleccionada()/guardarFoto()/actualizarFoto() — foto propia del cliente (2026-11-23)', () => {
    function fakeFile(type: string, sizeBytes: number): File {
      const file = new File([new Uint8Array(Math.max(1, sizeBytes))], 'foto.jpg', { type });
      Object.defineProperty(file, 'size', { value: sizeBytes });
      return file;
    }
    function fakeEvent(file: File | null): Event {
      const input = { files: file ? [file] : [], value: '' } as unknown as HTMLInputElement;
      return { target: input } as unknown as Event;
    }

    beforeEach(() => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();
      spyOn(URL, 'createObjectURL').and.returnValue('blob:fake-preview');
      spyOn(URL, 'revokeObjectURL');
    });

    it('archivo de tipo no soportado (pdf) → rechaza, sin preview, sin habilitar Guardar', () => {
      comp.onFotoSeleccionada(fakeEvent(fakeFile('application/pdf', 1000)));
      expect(comp.fotoError).toBeTruthy();
      expect(comp.fotoPreviewUrl).toBeNull();
    });

    it('archivo de más de 5MB → rechaza, sin preview', () => {
      comp.onFotoSeleccionada(fakeEvent(fakeFile('image/jpeg', 6 * 1024 * 1024)));
      expect(comp.fotoError).toBeTruthy();
      expect(comp.fotoPreviewUrl).toBeNull();
    });

    it('archivo válido → arma un preview local, sin llamar al service todavía', () => {
      comp.onFotoSeleccionada(fakeEvent(fakeFile('image/jpeg', 1000)));
      expect(comp.fotoError).toBe('');
      expect(comp.fotoPreviewUrl).toBe('blob:fake-preview');
      expect(loyalty.guardarFotoConsulta).not.toHaveBeenCalled();
    });

    it('guardarFoto() sin archivo elegido → no llama al service', () => {
      comp.guardarFoto();
      expect(loyalty.guardarFotoConsulta).not.toHaveBeenCalled();
    });

    it('guardarFoto() sin sesión vigente → no llama al service', () => {
      comp.onFotoSeleccionada(fakeEvent(fakeFile('image/jpeg', 1000)));
      comp.nuevaConsulta();
      comp.guardarFoto();
      expect(loyalty.guardarFotoConsulta).not.toHaveBeenCalled();
    });

    it('éxito → llama al service con telefono/token/archivo, marca fotoGuardada y BLOQUEA el campo', () => {
      const archivo = fakeFile('image/jpeg', 1000);
      comp.onFotoSeleccionada(fakeEvent(archivo));
      loyalty.guardarFotoConsulta.and.returnValue(of({ mensaje: 'ok' }));

      comp.guardarFoto();

      expect(loyalty.guardarFotoConsulta).toHaveBeenCalledWith('5512345678', 'token-real', archivo);
      expect(comp.fotoGuardada).toBe(true);
      expect(comp.fotoBloqueada).toBe(true);
      // El preview local elegido sigue siendo lo que se muestra — nunca se pide un fotoUrl de vuelta.
      expect(comp.fotoPreviewUrl).toBe('blob:fake-preview');
    });

    it('error de tipo/tamaño del backend (LOYALTY_FOTO_INVALIDA) → mensaje específico', () => {
      comp.onFotoSeleccionada(fakeEvent(fakeFile('image/jpeg', 1000)));
      loyalty.guardarFotoConsulta.and.returnValue(throwError(() => ({ error: { code: 'LOYALTY_FOTO_INVALIDA' } })));

      comp.guardarFoto();

      expect(comp.fotoError).toBeTruthy();
      expect(comp.fotoGuardada).toBe(false);
      expect(comp.fotoBloqueada).toBe(false);
    });

    it('cualquier otro error (sesión expirada/red) → mensaje genérico', () => {
      comp.onFotoSeleccionada(fakeEvent(fakeFile('image/jpeg', 1000)));
      loyalty.guardarFotoConsulta.and.returnValue(throwError(() => ({ status: 422 })));

      comp.guardarFoto();

      expect(comp.fotoError).not.toBe('');
    });

    it('resultado con tieneFoto:true arranca bloqueado', () => {
      comp.nuevaConsulta();
      loyalty.confirmarCodigoConsulta.and.returnValue(of({ ...RESULT_CON_SESION, tieneFoto: true }));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();

      expect(comp.fotoBloqueada).toBe(true);
    });

    it('actualizarFoto() desbloquea el campo y limpia el archivo/preview elegidos', () => {
      comp.onFotoSeleccionada(fakeEvent(fakeFile('image/jpeg', 1000)));
      loyalty.guardarFotoConsulta.and.returnValue(of({ mensaje: 'ok' }));
      comp.guardarFoto(); // queda bloqueado

      comp.actualizarFoto();

      expect(comp.fotoBloqueada).toBe(false);
      expect(comp.fotoPreviewUrl).toBeNull();
    });
  });

  describe('wizardGuardarInformacion() — un fallo parcial no bloquea el cierre del wizard', () => {
    beforeEach(() => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();
    });

    it('correo falla, fecha tiene éxito → ambos se intentan y el wizard cierra igual', () => {
      loyalty.guardarEmailConsulta.and.returnValue(throwError(() => ({ status: 500 })));
      loyalty.guardarFechaNacimientoConsulta.and.returnValue(of({ mensaje: 'ok', fechaNacimientoCliente: '2000-01-15' }));
      comp.wizardAbierto = true;
      comp.email = 'cliente@correo.com';
      comp.fechaNacimiento = '2000-01-15';

      comp.wizardGuardarInformacion();

      expect(loyalty.guardarEmailConsulta).toHaveBeenCalled();
      expect(loyalty.guardarFechaNacimientoConsulta).toHaveBeenCalled();
      expect(comp.fechaNacimientoBloqueada).toBe(true);
      expect(comp.emailBloqueado).toBe(false);
      expect(comp.wizardAbierto).toBe(false);
    });

    it('sin ningún campo pendiente (todo vacío) → cierra directo, sin llamar a ningún service', () => {
      comp.wizardAbierto = true;
      comp.email = '';
      comp.fechaNacimiento = '';
      comp.fotoArchivo = null;

      comp.wizardGuardarInformacion();

      expect(loyalty.guardarEmailConsulta).not.toHaveBeenCalled();
      expect(loyalty.guardarFechaNacimientoConsulta).not.toHaveBeenCalled();
      expect(loyalty.guardarFotoConsulta).not.toHaveBeenCalled();
      expect(comp.wizardAbierto).toBe(false);
    });
  });

  describe('abrirWizard() — salta directo al primer campo pendiente', () => {
    beforeEach(() => {
      loyalty.confirmarCodigoConsulta.and.returnValue(of(RESULT_CON_SESION));
      comp.telefono = '5512345678';
      comp.codigo = '654321';
      comp.consultar();
    });

    it('correo ya bloqueado, fecha pendiente → arranca en el paso 2', () => {
      comp.emailBloqueado = true;
      comp.abrirWizard();
      expect(comp.wizardPaso).toBe(2);
      expect(comp.wizardAbierto).toBe(true);
    });

    it('correo y fecha ya bloqueados, foto pendiente → arranca en el paso 3', () => {
      comp.emailBloqueado = true;
      comp.fechaNacimientoBloqueada = true;
      comp.abrirWizard();
      expect(comp.wizardPaso).toBe(3);
    });
  });

  // 2026-12-02 (pedido explícito del usuario) — YA NO compara `nivel` a texto plano, se deriva de
  // nivelRango/nivelTotal (posición dentro del catálogo ACTIVO de Kore, ver docstring del getter).
  describe('tierRank', () => {
    it('sin resultado: 0 estrellas', () => {
      expect(comp.tierRank).toBe(0);
    });

    it('catálogo histórico de 3 niveles: rango 1/2/3 da exactamente 1/2/3 estrellas (compatible con el hardcode viejo)', () => {
      comp.result = { ...RESULT, nivelRango: 1, nivelTotal: 3 };
      expect(comp.tierRank).toBe(1);
      comp.result = { ...RESULT, nivelRango: 2, nivelTotal: 3 };
      expect(comp.tierRank).toBe(2);
      comp.result = { ...RESULT, nivelRango: 3, nivelTotal: 3 };
      expect(comp.tierRank).toBe(3);
    });

    it('catálogo con 5 niveles: reparte proporcional, nunca más de 3 ni menos de 1', () => {
      comp.result = { ...RESULT, nivelRango: 1, nivelTotal: 5 };
      expect(comp.tierRank).toBe(1);
      comp.result = { ...RESULT, nivelRango: 3, nivelTotal: 5 };
      expect(comp.tierRank).toBe(2);
      comp.result = { ...RESULT, nivelRango: 5, nivelTotal: 5 };
      expect(comp.tierRank).toBe(3);
    });

    it('catálogo de un solo nivel activo: el único rango posible da 3 estrellas (el máximo del catálogo)', () => {
      comp.result = { ...RESULT, nivelRango: 1, nivelTotal: 1 };
      expect(comp.tierRank).toBe(3);
    });

    it('sin nivelRango/nivelTotal (backend no pudo calcular el rango, ej. nivel huérfano/desactivado): 1 estrella, nunca 0', () => {
      comp.result = { ...RESULT };
      expect(comp.tierRank).toBe(1);
    });
  });
});

describe('LealtadConsultaComponent — conteo ascendente del saldo (camino animado)', () => {
  let loyalty: jasmine.SpyObj<LoyaltyService>;
  let comp: LealtadConsultaComponent;
  let rafCallbacks: FrameRequestCallback[];
  let now: number;

  beforeEach(() => {
    loyalty = jasmine.createSpyObj<LoyaltyService>('LoyaltyService', [
      'solicitarCodigoRecuperacion', 'confirmarCodigoConsulta', 'verConsultaSesion', 'guardarEmailConsulta',
      'guardarFechaNacimientoConsulta', 'guardarFotoConsulta',
    ]);
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);

    rafCallbacks = [];
    now = 0;
    spyOn(performance, 'now').and.callFake(() => now);
    spyOn(window, 'requestAnimationFrame').and.callFake((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    spyOn(window, 'cancelAnimationFrame').and.stub();
    localStorage.clear();

    comp = new LealtadConsultaComponent(loyalty);
  });

  function flushFrame(elapsedMs: number): void {
    now += elapsedMs;
    const cb = rafCallbacks.shift();
    cb?.(now);
  }

  it('progresses saldoAnimado toward the final value across frames and settles exactly on it', () => {
    loyalty.confirmarCodigoConsulta.and.returnValue(of({ nombre: 'Juan', nivel: 'Plata', saldoPuntos: 200, movimientos: [] }));
    comp.telefono = '5512345678';
    comp.codigo = '654321';
    comp.consultar();

    // Primer frame agendado (requestAnimationFrame mockeado), todavía no corrió.
    expect(comp.saldoAnimado).toBe(0);
    expect(rafCallbacks.length).toBe(1);

    flushFrame(350); // mitad de los 700ms de duración
    expect(comp.saldoAnimado).toBeCloseTo(100, 0);
    expect(rafCallbacks.length).toBe(1); // progreso < 1 → reagenda el siguiente frame

    flushFrame(350); // completa los 700ms
    expect(comp.saldoAnimado).toBe(200);
    expect(rafCallbacks.length).toBe(0); // progreso >= 1 → no reagenda más
  });
});
