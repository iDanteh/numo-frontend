import { TestBed, ComponentFixture, fakeAsync, tick } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { of, throwError, Subject } from 'rxjs';
import { LealtadConfigComponent } from './lealtad-config.component';
import { LoyaltyService } from '../../../core/services/loyalty.service';
import { SocketService } from '../../../core/services/socket.service';
import {
  LoyaltyAdjustmentReason, LoyaltySucursal, LoyaltyPromotion,
  LoyaltyKoreConcepto, LoyaltyKoreFormaPago, LoyaltyKoreNivel,
} from '../../../core/models/loyalty.model';

/**
 * RED (PR7, Phase 7 task 7.1-7.2) — reemplaza el placeholder de PR5. Cubre
 * spec loyalty-config: Niveles Kore (2026-11-06, reemplaza "% por nivel" —
 * catálogo de solo lectura espejado de Kore, Numo solo marca esInicial),
 * catálogo de motivos CRUD (activo/inactivo independiente de histórico),
 * flags de sucursal independientes, refresco en vivo por configUpdated$
 * filtrado a sectionClave==='lealtad' (mismo criterio que
 * movimiento-modal.component.ts / bank-corte-panel.component.ts).
 */
const NIVELES_KORE: LoyaltyKoreNivel[] = [
  { id: 1, koreId: 'n1', nombre: 'Bronce', porcentaje: 1, color: '#CD7F32', esInicial: true, activo: true },
  { id: 2, koreId: null, nombre: 'Plata', porcentaje: null, color: null, esInicial: false, activo: true },
];
// Split de catálogo (2026-11-03): REASONS[0] es 'bonificacion' (sección "Catálogo de
// bonificaciones"), REASONS[1] es 'ajuste' (sección "Motivos de ajuste") — a propósito distintas,
// para que las pruebas de cada sección (motivosAjuste/catalogoBonificaciones) usen la fila correcta.
const REASONS: LoyaltyAdjustmentReason[] = [
  { id: 1, clave: 'bono', nombre: 'Bono', activo: true, puntosFijos: null, categoria: 'bonificacion' },
  { id: 2, clave: 'viejo', nombre: 'Motivo viejo', activo: false, puntosFijos: null, categoria: 'ajuste' },
];
const SUCURSALES: LoyaltySucursal[] = [
  { id: 1, clave: 'MTY', sucursal: 'Monterrey', participaLealtad: true, permiteCanjeLealtad: true, serieFacturacion: null },
];
const PROMOCIONES: LoyaltyPromotion[] = [
  { id: 1, nombre: 'Buen Fin', fechaInicio: '2026-11-15', fechaFin: '2026-11-18', porcentajeBono: 5, activa: true },
];
const CONCEPTOS_KORE: LoyaltyKoreConcepto[] = [
  { id: 1, koreId: 'k1', nombre: 'COBRO TICKET SENCILLO', abreviatura: 'CBT', tipo: 'ENTRADA', acumulaPuntos: true, activo: true },
  { id: 2, koreId: 'k2', nombre: 'CIERRE CAJA', abreviatura: 'CIC', tipo: 'SALIDA', acumulaPuntos: false, activo: true },
];
const FORMAS_PAGO_KORE: LoyaltyKoreFormaPago[] = [
  { id: 1, koreId: 'f1', nombre: 'EFECTIVO', acumulaPuntos: true, esPuntos: false, koreAcumulaPuntosHint: true, koreEsPuntosHint: false, activo: true },
  { id: 2, koreId: 'f2', nombre: 'PUNTOS', acumulaPuntos: false, esPuntos: true, koreAcumulaPuntosHint: false, koreEsPuntosHint: true, activo: true },
];

function crearServicioSpy(): jasmine.SpyObj<LoyaltyService> {
  const svc = jasmine.createSpyObj<LoyaltyService>('LoyaltyService', [
    'obtenerEspecialidades', 'guardarEspecialidades',
    'obtenerFotoFolderId', 'guardarFotoFolderId',
    'obtenerConsultaCodigoMaxMes', 'guardarConsultaCodigoMaxMes',
    'obtenerSesionConsultaUsosMax', 'guardarSesionConsultaUsosMax',
    'obtenerBackoffRegeneracionConfig', 'guardarBackoffRegeneracionConfig',
    'obtenerCanjeCodigoVigenciaMin', 'guardarCanjeCodigoVigenciaMin',
    'obtenerPermitirSaldoNegativoCanje', 'guardarPermitirSaldoNegativoCanje',
    'obtenerOtpEnvioModo', 'guardarOtpEnvioModo',
    'obtenerOtpEnvioProveedor', 'guardarOtpEnvioProveedor',
    'obtenerOtpWhatsapp', 'guardarOtpWhatsapp',
    'listarReasons', 'crearReason', 'editarReason',
    'listarSucursales', 'actualizarSucursal',
    'listarPromociones', 'crearPromocion', 'editarPromocion',
    'listarConceptosKore', 'sincronizarConceptosKore', 'actualizarConceptoKore',
    'listarFormasPagoKore', 'sincronizarFormasPagoKore', 'actualizarFormaPagoKore',
    'listarNivelesKore', 'sincronizarNivelesKore', 'actualizarNivelKore',
    'obtenerHistorialConfig',
    'obtenerComprobanteComisionesConfig', 'guardarComprobanteComisionesConfig',
    'obtenerComisionBonificacionConfig', 'guardarComisionBonificacionConfig',
  ]);
  svc.obtenerHistorialConfig.and.returnValue(of([]));
  // Comprobante de Pago de comisiones (hallazgo 2026-12-07): este spy nunca incluyó estos 2
  // métodos pese a que cargarComprobanteComisiones() los llama siempre en ngOnInit — tsc no lo
  // detecta (mismo gotcha ya documentado: "Verificar Karma real, no solo tsc/build"), y por eso
  // las 168 pruebas de la suite "template real (TestBed)" ya fallaban ANTES de este rediseño con
  // "obtenerComprobanteComisionesConfig is not a function". Sin relación con el acordeón/buscador.
  svc.obtenerComprobanteComisionesConfig.and.returnValue(of({
    rfc: '', telefono: '', fax: '', correo: '', elabora: '', autoriza: '',
  }));
  // Mismo gotcha que arriba (2026-12-24): cargarComisionBonificacion() también se llama siempre en
  // ngOnInit, el spy debe incluirlo o toda esta suite falla con "is not a function".
  svc.obtenerComisionBonificacionConfig.and.returnValue(of({
    opcionAEfectivo: 8, opcionAPuntos: 2, opcionBEfectivo: 4, opcionBPuntos: 1,
  }));
  svc.obtenerEspecialidades.and.returnValue(of(['Comercial', 'Industrial']));
  svc.obtenerFotoFolderId.and.returnValue(of({ folderId: '' }));
  svc.obtenerConsultaCodigoMaxMes.and.returnValue(of({ max: null }));
  svc.obtenerSesionConsultaUsosMax.and.returnValue(of({ max: 3 }));
  svc.obtenerBackoffRegeneracionConfig.and.returnValue(of({
    paso2Seg: 30, paso3Seg: 120, paso4Seg: 600, paso5Seg: 1800, resetHoras: 24,
  }));
  svc.obtenerCanjeCodigoVigenciaMin.and.returnValue(of({ minutos: 5 }));
  svc.obtenerPermitirSaldoNegativoCanje.and.returnValue(of({ habilitado: false }));
  svc.obtenerOtpEnvioModo.and.returnValue(of({ modo: 'simulado' }));
  svc.obtenerOtpEnvioProveedor.and.returnValue(of({ proveedor: 'whatsapp' }));
  svc.obtenerOtpWhatsapp.and.returnValue(of({
    phoneNumberId: null, wabaId: null, token: null, appSecret: null,
    templateNombre: 'verificacion_codigo', templateIdioma: 'es_MX', webhookVerifyToken: null,
  }));
  // Split de catálogo (2026-11-03): el componente llama listarReasons({categoria}) dos veces (una
  // por sección) — el fake filtra REASONS por esa categoria, igual que haría el backend real.
  svc.listarReasons.and.callFake((filtro?: any) =>
    of(REASONS.filter(r => !filtro?.categoria || r.categoria === filtro.categoria).map(r => ({ ...r }))));
  svc.listarSucursales.and.returnValue(of(SUCURSALES.map(s => ({ ...s }))));
  svc.listarPromociones.and.returnValue(of(PROMOCIONES.map(p => ({ ...p }))));
  svc.listarConceptosKore.and.returnValue(of(CONCEPTOS_KORE.map(c => ({ ...c }))));
  svc.listarFormasPagoKore.and.returnValue(of(FORMAS_PAGO_KORE.map(f => ({ ...f }))));
  svc.listarNivelesKore.and.returnValue(of(NIVELES_KORE.map(n => ({ ...n }))));
  return svc;
}

function crearSocketStub(): any {
  // Notificación en vivo (2026-11-10) — `lealtadNivelesKoreActualizado$` agregado junto con
  // `configUpdated$`, mismo criterio (broadcast global, Subject real para poder simular el evento).
  return { configUpdated$: new Subject(), lealtadNivelesKoreActualizado$: new Subject() };
}

describe('LealtadConfigComponent — template real (TestBed)', () => {
  let fixture: ComponentFixture<LealtadConfigComponent>;
  let loyalty: jasmine.SpyObj<LoyaltyService>;
  let socket: any;

  beforeEach(async () => {
    loyalty = crearServicioSpy();
    socket = crearSocketStub();

    await TestBed.configureTestingModule({
      imports: [FormsModule],
      declarations: [LealtadConfigComponent],
      providers: [
        { provide: LoyaltyService, useValue: loyalty },
        { provide: SocketService, useValue: socket },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(LealtadConfigComponent);
  });

  it('renders the Kore niveles catalog, the reasons catalog (incl. inactive), sucursales and promociones', () => {
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Bronce');
    expect(text).toContain('Bono');
    expect(text).toContain('Motivo viejo');
    expect(text).toContain('Monterrey');
    expect(text).toContain('Buen Fin');
  });

  it('serieFacturacion (2026-10-19, pedido explícito del usuario): muestra "Sucursal (Serie)", ej. "CEDIS (A0)"', () => {
    loyalty.listarSucursales.and.returnValue(of([
      { id: 2, clave: 'CEDIS', sucursal: 'CEDIS', participaLealtad: true, permiteCanjeLealtad: true, serieFacturacion: 'A0' },
    ]));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('CEDIS (A0)');
  });

  it('serieFacturacion ausente: muestra solo el nombre de la sucursal, sin paréntesis vacíos', () => {
    fixture.detectChanges(); // SUCURSALES por default trae serieFacturacion: null
    expect(fixture.nativeElement.textContent).toContain('Monterrey');
    expect(fixture.nativeElement.textContent).not.toContain('Monterrey (');
  });

  it('shows deactivated reasons as "Inactivo" without removing them from the catalog', () => {
    fixture.detectChanges();
    const badges: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('.tl-badge'));
    const texts = badges.map(b => b.textContent?.trim());
    expect(texts).toContain('Activo');
    expect(texts).toContain('Inactivo');
  });

  it('niveles-kore-sync: clicking "Sincronizar con Kore" calls sincronizarNivelesKore and reloads the list', () => {
    fixture.detectChanges();
    // Colapsable (2026-12-02) — el botón de sync solo se renderiza expandida, mismo criterio que
    // Conceptos/Formas de pago de Kore.
    fixture.componentInstance.nivelesKoreColapsada = false;
    fixture.detectChanges();
    loyalty.sincronizarNivelesKore.and.returnValue(of({ nuevos: 1, actualizados: 1, desactivados: 0 }));
    const btn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="niveles-kore-sync"]');
    btn.click();
    expect(loyalty.sincronizarNivelesKore).toHaveBeenCalled();
    expect(loyalty.listarNivelesKore).toHaveBeenCalledTimes(2); // ngOnInit + tras sincronizar
  });

  it('nivel-marcar-inicial: clicking the button on a non-inicial row calls actualizarNivelKore(id, true)', () => {
    fixture.detectChanges();
    loyalty.actualizarNivelKore.and.returnValue(of({ ...NIVELES_KORE[1], esInicial: true }));
    const btn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="nivel-marcar-inicial-2"]');
    btn.click();
    expect(loyalty.actualizarNivelKore).toHaveBeenCalledWith(2, true);
  });

  it('toggling a sucursal checkbox calls actualizarSucursal with only that flag', () => {
    loyalty.actualizarSucursal.and.returnValue(of({ ...SUCURSALES[0], participaLealtad: false }));
    fixture.detectChanges();
    const checkbox: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="sucursal-participa-1"]');
    checkbox.dispatchEvent(new Event('change'));
    expect(loyalty.actualizarSucursal).toHaveBeenCalledWith(1, { participaLealtad: false });
  });

  // Permitir saldo negativo en canje (2026-11-20, PROVISIONAL, nuevo) — toggle de guardado
  // inmediato, mismo patrón de template que el checkbox de sucursales de arriba.
  it('toggling the "permitir saldo negativo" checkbox calls guardarPermitirSaldoNegativoCanje with the flipped value', () => {
    loyalty.guardarPermitirSaldoNegativoCanje.and.returnValue(of({ habilitado: true }));
    fixture.detectChanges();
    const checkbox: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="permitir-saldo-negativo-canje"]');
    checkbox.dispatchEvent(new Event('change'));
    expect(loyalty.guardarPermitirSaldoNegativoCanje).toHaveBeenCalledWith(true);
  });

  it('live refresh: reloads especialidades when configUpdated$ fires for sectionClave "lealtad"', () => {
    fixture.detectChanges();
    loyalty.obtenerEspecialidades.calls.reset();
    socket.configUpdated$.next({ sectionClave: 'lealtad', clave: 'ESPECIALIDADES' });
    expect(loyalty.obtenerEspecialidades).toHaveBeenCalledTimes(1);
  });

  it('live refresh: ignores configUpdated$ for other sections', () => {
    fixture.detectChanges();
    loyalty.obtenerEspecialidades.calls.reset();
    socket.configUpdated$.next({ sectionClave: 'bancos', clave: 'CORTE_PERIODO_COBRANZA' });
    expect(loyalty.obtenerEspecialidades).not.toHaveBeenCalled();
  });

  // Notificación en vivo (2026-11-10, pedido explícito del usuario): broadcast GLOBAL del webhook
  // de catálogo de niveles de Kore — refresca la tabla "Niveles Kore".
  it('live refresh: reloads Niveles Kore when lealtadNivelesKoreActualizado$ fires', () => {
    fixture.detectChanges();
    loyalty.listarNivelesKore.calls.reset();
    socket.lealtadNivelesKoreActualizado$.next({ nivelId: 1 });
    expect(loyalty.listarNivelesKore).toHaveBeenCalledTimes(1);
  });

  it('renders the Kore conceptos/formas de pago/niveles catalogs, including the hint badges', () => {
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('COBRO TICKET SENCILLO');
    expect(text).toContain('EFECTIVO');
    expect(text).toContain('Es "Puntos"');
    expect(text).toContain('Nivel inicial');
    expect(text).toContain('Pendiente de Kore'); // Plata: koreId:null, fila transicional
  });

  // Foto de clientes (2026-10-29, nuevo) — Folder ID de Drive para drive-loyalty-foto.service.js.
  describe('Foto de clientes (FOTO_CLIENTE_FOLDER_ID)', () => {
    it('precarga el formulario con el valor actual (el input se renderiza visible, sin loading)', () => {
      loyalty.obtenerFotoFolderId.and.returnValue(of({ folderId: 'abc123' }));
      fixture.detectChanges();

      // Nota: esta suite usa NO_ERRORS_SCHEMA sin un <form> envolvente — leer el valor que
      // Angular escribió en el DOM vía [(ngModel)] no es confiable acá (mismo motivo por el que
      // el resto de esta suite nunca lee pct-bronce/pct-plata.value, solo el componente). La
      // precarga real del modelo (comp.fotoFolderId) ya se cubre en el describe de "lógica
      // directa" de abajo — acá solo se confirma que el campo se renderiza (sin el loading).
      expect(fixture.componentInstance.fotoFolderId).toBe('abc123');
      const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="foto-folder-id-input"]');
      expect(input).toBeTruthy();
      expect(fixture.nativeElement.querySelector('.lc-loading')).toBeFalsy();
    });

    it('editar el input y hacer click en "Guardar" llama a guardarFotoFolderId con el valor recortado', () => {
      fixture.detectChanges();
      loyalty.guardarFotoFolderId.and.returnValue(of({ folderId: 'nuevo-id' }));
      const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="foto-folder-id-input"]');
      input.value = '  nuevo-id  ';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const btn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="foto-folder-id-guardar"]');
      btn.click();

      expect(loyalty.guardarFotoFolderId).toHaveBeenCalledWith('nuevo-id');
    });
  });

  // OTP envío (WhatsApp), 2026-11-23, nuevo — modo/proveedor con su propio botón "Guardar" (mismo
  // criterio de UI que Congelamiento arriba), credenciales de WhatsApp en tarjeta colapsable.
  describe('OTP envío: modo (OTP_ENVIO_MODO)', () => {
    it('precarga el selector con el valor actual (sin loading)', () => {
      loyalty.obtenerOtpEnvioModo.and.returnValue(of({ modo: 'real' }));
      fixture.detectChanges();

      expect(fixture.componentInstance.otpEnvioModo).toBe('real');
      expect(fixture.nativeElement.querySelector('[data-testid="otp-envio-modo"]')).toBeTruthy();
      expect(fixture.nativeElement.querySelector('.lc-loading')).toBeFalsy();
    });

    it('cambiar el selector y hacer click en "Guardar" llama a guardarOtpEnvioModo con el valor elegido', () => {
      fixture.detectChanges();
      loyalty.guardarOtpEnvioModo.and.returnValue(of({ modo: 'real' }));
      const select: HTMLSelectElement = fixture.nativeElement.querySelector('[data-testid="otp-envio-modo"]');
      select.value = 'real';
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      const btn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="otp-envio-modo-guardar"]');
      btn.click();

      expect(loyalty.guardarOtpEnvioModo).toHaveBeenCalledWith('real');
    });
  });

  describe('OTP envío: proveedor (OTP_ENVIO_PROVEEDOR)', () => {
    it('precarga el input con el valor actual (sin loading)', () => {
      loyalty.obtenerOtpEnvioProveedor.and.returnValue(of({ proveedor: 'whatsapp' }));
      fixture.detectChanges();

      expect(fixture.componentInstance.otpEnvioProveedor).toBe('whatsapp');
      expect(fixture.nativeElement.querySelector('[data-testid="otp-envio-proveedor"]')).toBeTruthy();
      expect(fixture.nativeElement.querySelector('.lc-loading')).toBeFalsy();
    });

    it('editar el input y hacer click en "Guardar" llama a guardarOtpEnvioProveedor con el valor capturado', () => {
      fixture.detectChanges();
      loyalty.guardarOtpEnvioProveedor.and.returnValue(of({ proveedor: 'whatsapp' }));
      const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="otp-envio-proveedor"]');
      input.value = 'whatsapp';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const btn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="otp-envio-proveedor-guardar"]');
      btn.click();

      expect(loyalty.guardarOtpEnvioProveedor).toHaveBeenCalledWith('whatsapp');
    });
  });

  describe('OTP envío: credenciales de WhatsApp (tarjeta colapsable)', () => {
    it('arranca colapsada por default', () => {
      fixture.detectChanges();
      expect(fixture.componentInstance.otpWhatsappColapsada).toBe(true);
      const panel: HTMLElement = fixture.nativeElement.querySelector('#lc-otp-whatsapp-panel');
      expect(panel.classList.contains('lc-collapse-body--open')).toBe(false);
    });

    it('expandir y guardar solo el Phone Number ID (campos secretos vacíos) NO manda token/appSecret', () => {
      loyalty.guardarOtpWhatsapp.and.returnValue(of({
        phoneNumberId: '999', wabaId: null, token: null, appSecret: null,
        templateNombre: 'verificacion_codigo', templateIdioma: 'es_MX', webhookVerifyToken: null,
      }));
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="otp-whatsapp-colapsar"]').click();
      fixture.detectChanges();

      const phoneInput: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="otp-whatsapp-phone-number-id"]');
      phoneInput.value = '999';
      phoneInput.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      fixture.nativeElement.querySelector('[data-testid="otp-whatsapp-guardar"]').click();

      expect(loyalty.guardarOtpWhatsapp).toHaveBeenCalledWith({
        phoneNumberId: '999', wabaId: '', templateNombre: 'verificacion_codigo', templateIdioma: 'es_MX',
      });
    });

    it('renderiza el campo de Webhook Verify Token y manda el valor escrito en el PUT', () => {
      loyalty.guardarOtpWhatsapp.and.returnValue(of({
        phoneNumberId: null, wabaId: null, token: null, appSecret: null,
        templateNombre: 'verificacion_codigo', templateIdioma: 'es_MX', webhookVerifyToken: '••••••••',
      }));
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="otp-whatsapp-colapsar"]').click();
      fixture.detectChanges();

      const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="otp-whatsapp-webhook-verify-token"]');
      expect(input).toBeTruthy();
      input.value = 'mi-verify-token';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      fixture.nativeElement.querySelector('[data-testid="otp-whatsapp-guardar"]').click();

      const payloadEnviado = loyalty.guardarOtpWhatsapp.calls.mostRecent().args[0];
      expect(payloadEnviado.webhookVerifyToken).toBe('mi-verify-token');
    });
  });

  // Límite mensual de consultas con código (2026-11-09, nuevo) — blindaje adicional sobre la
  // consulta pública (ver loyalty-config.service.js#guardarConsultaCodigoMaxMes).
  describe('Límite de consultas con código (CONSULTA_CODIGO_MAX_MES)', () => {
    it('precarga el formulario con el valor actual (el input se renderiza visible, sin loading)', () => {
      loyalty.obtenerConsultaCodigoMaxMes.and.returnValue(of({ max: 1 }));
      fixture.detectChanges();

      expect(fixture.componentInstance.consultaCodigoMaxMes).toBe(1);
      const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="consulta-codigo-max-mes"]');
      expect(input).toBeTruthy();
      expect(fixture.nativeElement.querySelector('.lc-loading')).toBeFalsy();
    });

    it('editar el input y hacer click en "Guardar" llama a guardarConsultaCodigoMaxMes con el valor capturado', () => {
      fixture.detectChanges();
      loyalty.guardarConsultaCodigoMaxMes.and.returnValue(of({ max: 2 }));
      const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="consulta-codigo-max-mes"]');
      input.value = '2';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const btn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="consulta-codigo-max-mes-guardar"]');
      btn.click();

      expect(loyalty.guardarConsultaCodigoMaxMes).toHaveBeenCalledWith(2);
    });
  });

  // Vigencia del código de autorización de canje con Kore (2026-11-13, nuevo) — a diferencia de
  // Congelamiento/Límite de consultas arriba, acá 0/vacío NO es válido (ver
  // loyalty-config.service.js#_validarCanjeCodigoVigenciaMin).
  describe('Vigencia del código de canje (CANJE_CODIGO_VIGENCIA_MIN)', () => {
    it('precarga el formulario con el valor actual (el input se renderiza visible, sin loading)', () => {
      loyalty.obtenerCanjeCodigoVigenciaMin.and.returnValue(of({ minutos: 5 }));
      fixture.detectChanges();

      expect(fixture.componentInstance.canjeCodigoVigenciaMin).toBe(5);
      const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="canje-codigo-vigencia"]');
      expect(input).toBeTruthy();
      expect(fixture.nativeElement.querySelector('.lc-loading')).toBeFalsy();
    });

    it('editar el input y hacer click en "Guardar" llama a guardarCanjeCodigoVigenciaMin con el valor capturado', () => {
      fixture.detectChanges();
      loyalty.guardarCanjeCodigoVigenciaMin.and.returnValue(of({ minutos: 10 }));
      const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="canje-codigo-vigencia"]');
      input.value = '10';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const btn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="canje-codigo-vigencia-guardar"]');
      btn.click();

      expect(loyalty.guardarCanjeCodigoVigenciaMin).toHaveBeenCalledWith(10);
    });

    it('0 no se manda al backend: queda un error visible y el botón no dispara el guardado', () => {
      fixture.detectChanges();
      const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="canje-codigo-vigencia"]');
      input.value = '0';
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const btn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="canje-codigo-vigencia-guardar"]');
      btn.click();
      fixture.detectChanges();

      expect(loyalty.guardarCanjeCodigoVigenciaMin).not.toHaveBeenCalled();
      expect(fixture.nativeElement.querySelector('.lc-error')?.textContent).toContain('mayor a 0');
    });
  });

  // Historial de configuración (2026-10-29) — botón "Ver historial" en Especialidades/Foto de
  // clientes/Congelamiento (% por nivel ya NO tiene este botón, ver Niveles Kore). El audit log ya
  // existe en el backend (ConfigAuditLog); esto solo cubre que el botón llama a la clave correcta y
  // que el panel se muestra con los datos mockeados.
  describe('Historial de configuración', () => {
    it('botón de Especialidades llama al historial con la clave ESPECIALIDADES', () => {
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="especialidades-historial"]').click();
      expect(loyalty.obtenerHistorialConfig).toHaveBeenCalledWith('ESPECIALIDADES');
    });

    it('botón de Foto de clientes llama al historial con la clave FOTO_CLIENTE_FOLDER_ID', () => {
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="foto-folder-id-historial"]').click();
      expect(loyalty.obtenerHistorialConfig).toHaveBeenCalledWith('FOTO_CLIENTE_FOLDER_ID');
    });

    it('botón de Modo de envío de código llama al historial con la clave OTP_ENVIO_MODO', () => {
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="otp-envio-modo-historial"]').click();
      expect(loyalty.obtenerHistorialConfig).toHaveBeenCalledWith('OTP_ENVIO_MODO');
    });

    it('botón de Proveedor de envío de código llama al historial con la clave OTP_ENVIO_PROVEEDOR', () => {
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="otp-envio-proveedor-historial"]').click();
      expect(loyalty.obtenerHistorialConfig).toHaveBeenCalledWith('OTP_ENVIO_PROVEEDOR');
    });

    it('las 7 claves de credenciales de WhatsApp tienen cada una su propio botón de historial', () => {
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="otp-whatsapp-colapsar"]').click();
      fixture.detectChanges();

      const casos: [string, string][] = [
        ['otp-whatsapp-phone-number-id-historial', 'OTP_WHATSAPP_PHONE_NUMBER_ID'],
        ['otp-whatsapp-waba-id-historial', 'OTP_WHATSAPP_WABA_ID'],
        ['otp-whatsapp-token-historial', 'OTP_WHATSAPP_TOKEN'],
        ['otp-whatsapp-app-secret-historial', 'OTP_WHATSAPP_APP_SECRET'],
        ['otp-whatsapp-template-nombre-historial', 'OTP_WHATSAPP_TEMPLATE_NOMBRE'],
        ['otp-whatsapp-template-idioma-historial', 'OTP_WHATSAPP_TEMPLATE_IDIOMA'],
        ['otp-whatsapp-webhook-verify-token-historial', 'OTP_WHATSAPP_WEBHOOK_VERIFY_TOKEN'],
      ];
      casos.forEach(([testId, clave]) => {
        loyalty.obtenerHistorialConfig.calls.reset();
        fixture.nativeElement.querySelector(`[data-testid="${testId}"]`).click();
        expect(loyalty.obtenerHistorialConfig).toHaveBeenCalledWith(clave);
      });
    });

    it('cerrar el panel lo quita del DOM', () => {
      fixture.detectChanges();
      fixture.nativeElement.querySelector('[data-testid="especialidades-historial"]').click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.lc-history-panel')).toBeTruthy();

      fixture.nativeElement.querySelector('.lc-icon-btn').click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.lc-history-panel')).toBeFalsy();
    });
  });

  // Colapsar/expandir tarjetas con tabla (2026-11-20, pedido explícito del usuario): "Participación
  // por sucursal", "Conceptos de Kore", "Formas de pago de Kore", "Promociones", "Motivos de
  // ajuste" y "Catálogo de bonificaciones" — las 6 tarjetas .lc-section--wide CON tabla, a
  // propósito SIN incluir "Niveles de Kore" (no se pidió para esa). Mismo mecanismo de acordeón
  // (grid-template-rows) que .cfg-impact-body de config-admin.component.css: el contenido sigue en
  // el DOM (no se desmonta con *ngIf) para no romper los tests existentes de arriba que leen
  // checkboxes/texto de estas mismas tablas sin expandir antes — "colapsado" se verifica por la
  // AUSENCIA de la clase --open (que es la que da la altura real al panel), no por su remoción.
  describe('Colapsar/expandir tarjetas con tabla', () => {
    const casos: { testId: string; panelId: string; obtenerColapsado: (c: LealtadConfigComponent) => boolean }[] = [
      { testId: 'sucursales-colapsar', panelId: 'lc-sucursales-panel', obtenerColapsado: c => c.participacionSucursalColapsada },
      { testId: 'conceptos-kore-colapsar', panelId: 'lc-conceptos-kore-panel', obtenerColapsado: c => c.conceptosKoreColapsada },
      { testId: 'formas-pago-kore-colapsar', panelId: 'lc-formas-pago-kore-panel', obtenerColapsado: c => c.formasPagoKoreColapsada },
      { testId: 'promociones-colapsar', panelId: 'lc-promociones-panel', obtenerColapsado: c => c.promocionesColapsada },
      { testId: 'motivo-ajuste-colapsar', panelId: 'lc-motivo-ajuste-panel', obtenerColapsado: c => c.motivosAjuste.colapsada },
      { testId: 'bonificacion-colapsar', panelId: 'lc-bonificacion-panel', obtenerColapsado: c => c.catalogoBonificaciones.colapsada },
    ];

    casos.forEach(({ testId, panelId, obtenerColapsado }) => {
      it(`[${testId}] arranca colapsada por default: sin la clase --open y aria-expanded="false"`, () => {
        fixture.detectChanges();
        expect(obtenerColapsado(fixture.componentInstance)).toBe(true);

        const panel: HTMLElement = fixture.nativeElement.querySelector('#' + panelId);
        expect(panel).toBeTruthy();
        expect(panel.classList.contains('lc-collapse-body--open')).toBe(false);

        const btn: HTMLButtonElement = fixture.nativeElement.querySelector(`[data-testid="${testId}"]`);
        expect(btn).toBeTruthy();
        expect(btn.getAttribute('aria-expanded')).toBe('false');

        // Fix inert (2026-11-20, hallazgo de review-reliability): colapsado por CSS puro deja el
        // contenido enfocable/operable vía teclado/lector de pantalla pese a medir 0px de alto. El
        // subárbol debe quedar fuera del tab order/árbol de accesibilidad/clicks mientras colapsada.
        expect((panel as any).inert).toBe(true);
      });

      it(`[${testId}] el botón invierte el estado y actualiza aria-expanded + la clase --open del panel`, () => {
        fixture.detectChanges();
        const btn: HTMLButtonElement = fixture.nativeElement.querySelector(`[data-testid="${testId}"]`);
        const panel: HTMLElement = fixture.nativeElement.querySelector('#' + panelId);

        btn.click();
        fixture.detectChanges();
        expect(obtenerColapsado(fixture.componentInstance)).toBe(false);
        expect(btn.getAttribute('aria-expanded')).toBe('true');
        expect(panel.classList.contains('lc-collapse-body--open')).toBe(true);
        expect((panel as any).inert).toBe(false);
        expect(panel.hasAttribute('inert')).toBe(false);

        btn.click();
        fixture.detectChanges();
        expect(obtenerColapsado(fixture.componentInstance)).toBe(true);
        expect(btn.getAttribute('aria-expanded')).toBe('false');
        expect(panel.classList.contains('lc-collapse-body--open')).toBe(false);
        expect((panel as any).inert).toBe(true);
        expect(panel.hasAttribute('inert')).toBe(true);
      });
    });
  });
});

describe('LealtadConfigComponent (lógica directa)', () => {
  let loyalty: jasmine.SpyObj<LoyaltyService>;
  let socket: any;
  let comp: LealtadConfigComponent;

  beforeEach(() => {
    loyalty = crearServicioSpy();
    socket = crearSocketStub();
    comp = new LealtadConfigComponent(loyalty, socket);
  });

  it('ngOnInit(): loads niveles Kore, reasons (split by categoria) and sucursales', () => {
    comp.ngOnInit();
    expect(comp.nivelesKore.length).toBe(2);
    expect(comp.nivelesKore[0].nombre).toBe('Bronce');
    expect(comp.motivosAjuste.list.length).toBe(1);
    expect(comp.motivosAjuste.list[0].clave).toBe('viejo');
    expect(comp.catalogoBonificaciones.list.length).toBe(1);
    expect(comp.catalogoBonificaciones.list[0].clave).toBe('bono');
    expect(comp.sucursales.length).toBe(1);
  });

  it('sincronizarNivelesKore(): calls the service and reloads the list on success', () => {
    loyalty.sincronizarNivelesKore.and.returnValue(of({ nuevos: 1, actualizados: 0, desactivados: 0 }));
    comp.ngOnInit();
    loyalty.listarNivelesKore.calls.reset();
    comp.sincronizarNivelesKore();
    expect(loyalty.sincronizarNivelesKore).toHaveBeenCalled();
    expect(loyalty.listarNivelesKore).toHaveBeenCalledTimes(1);
    expect(comp.nivelesKoreSyncMensaje).toContain('1 nuevos');
  });

  it('sincronizarNivelesKore(): surfaces the backend error message on failure', () => {
    loyalty.sincronizarNivelesKore.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
    comp.ngOnInit();
    comp.sincronizarNivelesKore();
    expect(comp.nivelesKoreError).toBe('No autorizado');
  });

  it('toggleEsInicial(): calls actualizarNivelKore(id, true) and reloads the list, ignores a row already marked', () => {
    loyalty.actualizarNivelKore.and.returnValue(of({ ...NIVELES_KORE[1], esInicial: true }));
    comp.ngOnInit();
    comp.toggleEsInicial(comp.nivelesKore[1]);
    expect(loyalty.actualizarNivelKore).toHaveBeenCalledWith(2, true);

    loyalty.actualizarNivelKore.calls.reset();
    comp.toggleEsInicial(comp.nivelesKore[0]); // ya es esInicial:true, no debe llamar al service
    expect(loyalty.actualizarNivelKore).not.toHaveBeenCalled();
  });

  // Foto de clientes (2026-10-29, nuevo) — Folder ID de Drive para drive-loyalty-foto.service.js.
  describe('Foto de clientes (FOTO_CLIENTE_FOLDER_ID)', () => {
    it('ngOnInit(): carga el folderId actual', () => {
      loyalty.obtenerFotoFolderId.and.returnValue(of({ folderId: 'abc123' }));
      comp.ngOnInit();
      expect(comp.fotoFolderId).toBe('abc123');
      expect(comp.fotoFolderIdLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerFotoFolderId.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.fotoFolderIdError).toBe('No autorizado');
      expect(comp.fotoFolderIdLoading).toBe(false);
    });

    it('guardarFotoFolderId(): recorta espacios antes de llamar al servicio', () => {
      loyalty.guardarFotoFolderId.and.returnValue(of({ folderId: 'nuevo-id' }));
      comp.ngOnInit();
      comp.fotoFolderId = '  nuevo-id  ';
      comp.guardarFotoFolderId();
      expect(loyalty.guardarFotoFolderId).toHaveBeenCalledWith('nuevo-id');
      expect(comp.fotoFolderId).toBe('nuevo-id');
      expect(comp.fotoFolderIdSaving).toBe(false);
    });

    it('guardarFotoFolderId(): acepta guardar vacío ("no configurado")', () => {
      loyalty.guardarFotoFolderId.and.returnValue(of({ folderId: '' }));
      comp.ngOnInit();
      comp.fotoFolderId = '   ';
      comp.guardarFotoFolderId();
      expect(loyalty.guardarFotoFolderId).toHaveBeenCalledWith('');
    });

    it('guardarFotoFolderId(): surfaces the backend error message on failure', () => {
      loyalty.guardarFotoFolderId.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      comp.guardarFotoFolderId();
      expect(comp.fotoFolderIdError).toBe('No autorizado');
      expect(comp.fotoFolderIdSaving).toBe(false);
    });
  });

  // OTP envío: modo (2026-11-23, nuevo) — 'simulado'/'real', mismo criterio de validación de
  // cliente (espejo del backend) que el resto de esta sección.
  describe('OTP envío: modo (OTP_ENVIO_MODO)', () => {
    it('ngOnInit(): carga el modo actual', () => {
      loyalty.obtenerOtpEnvioModo.and.returnValue(of({ modo: 'real' }));
      comp.ngOnInit();
      expect(comp.otpEnvioModo).toBe('real');
      expect(comp.otpEnvioModoLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerOtpEnvioModo.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.otpEnvioModoError).toBe('No autorizado');
      expect(comp.otpEnvioModoLoading).toBe(false);
    });

    it('guardarOtpEnvioModo(): llama al servicio con el modo capturado y refleja la respuesta', () => {
      loyalty.guardarOtpEnvioModo.and.returnValue(of({ modo: 'real' }));
      comp.ngOnInit();
      comp.otpEnvioModo = 'real';
      comp.guardarOtpEnvioModo();
      expect(loyalty.guardarOtpEnvioModo).toHaveBeenCalledWith('real');
      expect(comp.otpEnvioModo).toBe('real');
      expect(comp.otpEnvioModoSaving).toBe(false);
    });

    it('guardarOtpEnvioModo(): rechaza un modo fuera de simulado/real sin llamar al servicio (mismo mensaje que el backend)', () => {
      comp.ngOnInit();
      comp.otpEnvioModo = 'otro' as any;
      comp.guardarOtpEnvioModo();
      expect(loyalty.guardarOtpEnvioModo).not.toHaveBeenCalled();
      expect(comp.otpEnvioModoError).toBe('El modo de envío de código debe ser uno de: simulado, real.');
    });

    it('guardarOtpEnvioModo(): surfaces the backend error message on failure', () => {
      loyalty.guardarOtpEnvioModo.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      comp.guardarOtpEnvioModo();
      expect(comp.otpEnvioModoError).toBe('No autorizado');
      expect(comp.otpEnvioModoSaving).toBe(false);
    });
  });

  // OTP envío: proveedor (2026-11-23, nuevo).
  describe('OTP envío: proveedor (OTP_ENVIO_PROVEEDOR)', () => {
    it('ngOnInit(): carga el proveedor actual', () => {
      loyalty.obtenerOtpEnvioProveedor.and.returnValue(of({ proveedor: 'whatsapp' }));
      comp.ngOnInit();
      expect(comp.otpEnvioProveedor).toBe('whatsapp');
      expect(comp.otpEnvioProveedorLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerOtpEnvioProveedor.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.otpEnvioProveedorError).toBe('No autorizado');
      expect(comp.otpEnvioProveedorLoading).toBe(false);
    });

    it('guardarOtpEnvioProveedor(): recorta espacios antes de llamar al servicio', () => {
      loyalty.guardarOtpEnvioProveedor.and.returnValue(of({ proveedor: 'whatsapp' }));
      comp.ngOnInit();
      comp.otpEnvioProveedor = '  whatsapp  ';
      comp.guardarOtpEnvioProveedor();
      expect(loyalty.guardarOtpEnvioProveedor).toHaveBeenCalledWith('whatsapp');
    });

    it('guardarOtpEnvioProveedor(): rechaza un valor vacío sin llamar al servicio (mismo mensaje que el backend)', () => {
      comp.ngOnInit();
      comp.otpEnvioProveedor = '   ';
      comp.guardarOtpEnvioProveedor();
      expect(loyalty.guardarOtpEnvioProveedor).not.toHaveBeenCalled();
      expect(comp.otpEnvioProveedorError).toBe('proveedor es requerido.');
    });

    it('guardarOtpEnvioProveedor(): surfaces the backend error message on failure', () => {
      loyalty.guardarOtpEnvioProveedor.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      comp.otpEnvioProveedor = 'whatsapp';
      comp.guardarOtpEnvioProveedor();
      expect(comp.otpEnvioProveedorError).toBe('No autorizado');
      expect(comp.otpEnvioProveedorSaving).toBe(false);
    });
  });

  // Credenciales de WhatsApp (2026-11-23, nuevo; webhookVerifyToken sumado 2026-11-30) — 7 claves
  // separadas en el backend. El caso crítico es el partial patch real de los secretos: si el admin
  // no toca token/appSecret/webhookVerifyToken, el PUT NUNCA debe incluir esas claves (mandar el
  // placeholder enmascarado como valor nuevo corrompería el secreto real guardado).
  describe('Credenciales de WhatsApp (OTP_WHATSAPP_*)', () => {
    it('ngOnInit(): precarga los 4 campos no-secretos y deja token/appSecret/webhookVerifyToken vacíos aunque el backend ya tenga un valor guardado', () => {
      loyalty.obtenerOtpWhatsapp.and.returnValue(of({
        phoneNumberId: '123', wabaId: 'waba-1', token: '••••••••', appSecret: '••••••••',
        templateNombre: 'plantilla_custom', templateIdioma: 'es_AR', webhookVerifyToken: '••••••••',
      }));
      comp.ngOnInit();
      expect(comp.otpWhatsappPhoneNumberId).toBe('123');
      expect(comp.otpWhatsappWabaId).toBe('waba-1');
      expect(comp.otpWhatsappTemplateNombre).toBe('plantilla_custom');
      expect(comp.otpWhatsappTemplateIdioma).toBe('es_AR');
      // Nunca precargar el placeholder enmascarado como si fuera el valor real.
      expect(comp.otpWhatsappToken).toBe('');
      expect(comp.otpWhatsappAppSecret).toBe('');
      expect(comp.otpWhatsappWebhookVerifyToken).toBe('');
      expect(comp.otpWhatsappTokenConfigurado).toBe(true);
      expect(comp.otpWhatsappAppSecretConfigurado).toBe(true);
      expect(comp.otpWhatsappWebhookVerifyTokenConfigurado).toBe(true);
      expect(comp.otpWhatsappLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerOtpWhatsapp.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.otpWhatsappError).toBe('No autorizado');
      expect(comp.otpWhatsappLoading).toBe(false);
    });

    it('guardarOtpWhatsapp(): deja token/appSecret/webhookVerifyToken SIN TOCAR (no se mandan en el PUT) cuando se dejan vacíos', () => {
      loyalty.guardarOtpWhatsapp.and.returnValue(of({
        phoneNumberId: '999', wabaId: 'waba-1', token: '••••••••', appSecret: null,
        templateNombre: 'verificacion_codigo', templateIdioma: 'es_MX', webhookVerifyToken: null,
      }));
      comp.ngOnInit();
      comp.otpWhatsappPhoneNumberId = '999';
      comp.otpWhatsappWabaId = 'waba-1';
      // token/appSecret/webhookVerifyToken quedan como el admin los dejó: vacíos (no tocados).
      comp.guardarOtpWhatsapp();

      expect(loyalty.guardarOtpWhatsapp).toHaveBeenCalledWith({
        phoneNumberId: '999', wabaId: 'waba-1',
        templateNombre: 'verificacion_codigo', templateIdioma: 'es_MX',
      });
      const payloadEnviado = loyalty.guardarOtpWhatsapp.calls.mostRecent().args[0];
      expect(payloadEnviado.token).toBeUndefined();
      expect(payloadEnviado.appSecret).toBeUndefined();
      expect(payloadEnviado.webhookVerifyToken).toBeUndefined();
    });

    it('guardarOtpWhatsapp(): SÍ manda token/appSecret/webhookVerifyToken cuando el admin escribe un valor nuevo', () => {
      loyalty.guardarOtpWhatsapp.and.returnValue(of({
        phoneNumberId: null, wabaId: null, token: '••••••••', appSecret: '••••••••',
        templateNombre: 'verificacion_codigo', templateIdioma: 'es_MX', webhookVerifyToken: '••••••••',
      }));
      comp.ngOnInit();
      comp.otpWhatsappToken = '  token-nuevo  ';
      comp.otpWhatsappAppSecret = 'secret-nuevo';
      comp.otpWhatsappWebhookVerifyToken = '  verify-nuevo  ';
      comp.guardarOtpWhatsapp();

      const payloadEnviado = loyalty.guardarOtpWhatsapp.calls.mostRecent().args[0];
      expect(payloadEnviado.token).toBe('token-nuevo');
      expect(payloadEnviado.appSecret).toBe('secret-nuevo');
      expect(payloadEnviado.webhookVerifyToken).toBe('verify-nuevo');
    });

    it('guardarOtpWhatsapp(): tras guardar, refleja la respuesta y vuelve a dejar los secretos vacíos', () => {
      loyalty.guardarOtpWhatsapp.and.returnValue(of({
        phoneNumberId: '1', wabaId: '2', token: '••••••••', appSecret: '••••••••',
        templateNombre: 'verificacion_codigo', templateIdioma: 'es_MX', webhookVerifyToken: '••••••••',
      }));
      comp.ngOnInit();
      comp.otpWhatsappToken = 'token-nuevo';
      comp.otpWhatsappWebhookVerifyToken = 'verify-nuevo';
      comp.guardarOtpWhatsapp();

      expect(comp.otpWhatsappToken).toBe('');
      expect(comp.otpWhatsappAppSecret).toBe('');
      expect(comp.otpWhatsappWebhookVerifyToken).toBe('');
      expect(comp.otpWhatsappTokenConfigurado).toBe(true);
      expect(comp.otpWhatsappWebhookVerifyTokenConfigurado).toBe(true);
      expect(comp.otpWhatsappSaving).toBe(false);
    });

    it('guardarOtpWhatsapp(): surfaces the backend error message on failure', () => {
      loyalty.guardarOtpWhatsapp.and.returnValue(throwError(() => ({ error: { error: 'proveedor es requerido.' } })));
      comp.ngOnInit();
      comp.guardarOtpWhatsapp();
      expect(comp.otpWhatsappError).toBe('proveedor es requerido.');
      expect(comp.otpWhatsappSaving).toBe(false);
    });

    it('toggleOtpWhatsapp(): invierte el estado de colapsado', () => {
      comp.ngOnInit();
      expect(comp.otpWhatsappColapsada).toBe(true);
      comp.toggleOtpWhatsapp();
      expect(comp.otpWhatsappColapsada).toBe(false);
      comp.toggleOtpWhatsapp();
      expect(comp.otpWhatsappColapsada).toBe(true);
    });
  });

  // Límite mensual de consultas con código (2026-11-09, nuevo) — blindaje adicional sobre la
  // consulta pública (ver loyalty-config.service.js#guardarConsultaCodigoMaxMes).
  describe('Límite de consultas con código (CONSULTA_CODIGO_MAX_MES)', () => {
    it('ngOnInit(): carga el máximo actual', () => {
      loyalty.obtenerConsultaCodigoMaxMes.and.returnValue(of({ max: 1 }));
      comp.ngOnInit();
      expect(comp.consultaCodigoMaxMes).toBe(1);
      expect(comp.consultaCodigoMaxMesLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerConsultaCodigoMaxMes.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.consultaCodigoMaxMesError).toBe('No autorizado');
      expect(comp.consultaCodigoMaxMesLoading).toBe(false);
    });

    it('guardarConsultaCodigoMaxMes(): llama al servicio con el valor capturado y refleja la respuesta', () => {
      loyalty.guardarConsultaCodigoMaxMes.and.returnValue(of({ max: 2 }));
      comp.ngOnInit();
      comp.consultaCodigoMaxMes = 2;
      comp.guardarConsultaCodigoMaxMes();
      expect(loyalty.guardarConsultaCodigoMaxMes).toHaveBeenCalledWith(2);
      expect(comp.consultaCodigoMaxMes).toBe(2);
      expect(comp.consultaCodigoMaxMesSaving).toBe(false);
    });

    it('guardarConsultaCodigoMaxMes(): acepta null para deshabilitar (mismo criterio que el backend)', () => {
      loyalty.guardarConsultaCodigoMaxMes.and.returnValue(of({ max: null }));
      comp.ngOnInit();
      comp.consultaCodigoMaxMes = null;
      comp.guardarConsultaCodigoMaxMes();
      expect(loyalty.guardarConsultaCodigoMaxMes).toHaveBeenCalledWith(null);
    });

    it('guardarConsultaCodigoMaxMes(): acepta 0 para deshabilitar', () => {
      loyalty.guardarConsultaCodigoMaxMes.and.returnValue(of({ max: null }));
      comp.ngOnInit();
      comp.consultaCodigoMaxMes = 0;
      comp.guardarConsultaCodigoMaxMes();
      expect(loyalty.guardarConsultaCodigoMaxMes).toHaveBeenCalledWith(0);
    });

    it('guardarConsultaCodigoMaxMes(): rechaza un valor no entero sin llamar al servicio (mismo mensaje que el backend)', () => {
      comp.ngOnInit();
      comp.consultaCodigoMaxMes = 1.5;
      comp.guardarConsultaCodigoMaxMes();
      expect(loyalty.guardarConsultaCodigoMaxMes).not.toHaveBeenCalled();
      expect(comp.consultaCodigoMaxMesError).toContain('entero positivo');
    });

    it('guardarConsultaCodigoMaxMes(): rechaza un valor negativo sin llamar al servicio', () => {
      comp.ngOnInit();
      comp.consultaCodigoMaxMes = -3;
      comp.guardarConsultaCodigoMaxMes();
      expect(loyalty.guardarConsultaCodigoMaxMes).not.toHaveBeenCalled();
      expect(comp.consultaCodigoMaxMesError).toContain('entero positivo');
    });

    it('guardarConsultaCodigoMaxMes(): surfaces the backend error message on failure', () => {
      loyalty.guardarConsultaCodigoMaxMes.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      comp.guardarConsultaCodigoMaxMes();
      expect(comp.consultaCodigoMaxMesError).toBe('No autorizado');
      expect(comp.consultaCodigoMaxMesSaving).toBe(false);
    });
  });

  // Límite de consultas SIN código (2026-11-20, nuevo) — vistas extra dentro de la sesión corta
  // post-código (ver loyalty-config.service.js#guardarSesionConsultaUsosMax). A diferencia de
  // CONSULTA_CODIGO_MAX_MES, acá vacío/null NO son válidos (0 ya es el valor explícito real para
  // "deshabilitado de verdad", no se confunde con "sin configurar").
  describe('Límite de consultas sin código (SESION_CONSULTA_USOS_MAX)', () => {
    it('ngOnInit(): carga el máximo actual', () => {
      loyalty.obtenerSesionConsultaUsosMax.and.returnValue(of({ max: 3 }));
      comp.ngOnInit();
      expect(comp.sesionConsultaUsosMax).toBe(3);
      expect(comp.sesionConsultaUsosMaxLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerSesionConsultaUsosMax.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.sesionConsultaUsosMaxError).toBe('No autorizado');
      expect(comp.sesionConsultaUsosMaxLoading).toBe(false);
    });

    it('guardarSesionConsultaUsosMax(): llama al servicio con el valor capturado y refleja la respuesta', () => {
      loyalty.guardarSesionConsultaUsosMax.and.returnValue(of({ max: 5 }));
      comp.ngOnInit();
      comp.sesionConsultaUsosMax = 5;
      comp.guardarSesionConsultaUsosMax();
      expect(loyalty.guardarSesionConsultaUsosMax).toHaveBeenCalledWith(5);
      expect(comp.sesionConsultaUsosMax).toBe(5);
      expect(comp.sesionConsultaUsosMaxSaving).toBe(false);
    });

    it('guardarSesionConsultaUsosMax(): acepta 0 (deshabilita de verdad, no "sin límite")', () => {
      loyalty.guardarSesionConsultaUsosMax.and.returnValue(of({ max: 0 }));
      comp.ngOnInit();
      comp.sesionConsultaUsosMax = 0;
      comp.guardarSesionConsultaUsosMax();
      expect(loyalty.guardarSesionConsultaUsosMax).toHaveBeenCalledWith(0);
    });

    it('guardarSesionConsultaUsosMax(): rechaza null sin llamar al servicio (a diferencia de CONSULTA_CODIGO_MAX_MES, acá no deshabilita)', () => {
      comp.ngOnInit();
      comp.sesionConsultaUsosMax = null;
      comp.guardarSesionConsultaUsosMax();
      expect(loyalty.guardarSesionConsultaUsosMax).not.toHaveBeenCalled();
      expect(comp.sesionConsultaUsosMaxError).toContain('entero mayor o igual a 0');
    });

    it('guardarSesionConsultaUsosMax(): rechaza un valor no entero sin llamar al servicio', () => {
      comp.ngOnInit();
      comp.sesionConsultaUsosMax = 1.5;
      comp.guardarSesionConsultaUsosMax();
      expect(loyalty.guardarSesionConsultaUsosMax).not.toHaveBeenCalled();
      expect(comp.sesionConsultaUsosMaxError).toContain('entero mayor o igual a 0');
    });

    it('guardarSesionConsultaUsosMax(): rechaza un valor negativo sin llamar al servicio', () => {
      comp.ngOnInit();
      comp.sesionConsultaUsosMax = -3;
      comp.guardarSesionConsultaUsosMax();
      expect(loyalty.guardarSesionConsultaUsosMax).not.toHaveBeenCalled();
      expect(comp.sesionConsultaUsosMaxError).toContain('entero mayor o igual a 0');
    });

    it('guardarSesionConsultaUsosMax(): surfaces the backend error message on failure', () => {
      loyalty.guardarSesionConsultaUsosMax.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      comp.sesionConsultaUsosMax = 3;
      comp.guardarSesionConsultaUsosMax();
      expect(comp.sesionConsultaUsosMaxError).toBe('No autorizado');
      expect(comp.sesionConsultaUsosMaxSaving).toBe(false);
    });
  });

  // Backoff de regeneración del código OTP (2026-12-02, nuevo) — 5 campos simples, SIEMPRE viajan
  // juntos (sin secretos, sin patch parcial — a diferencia de OtpWhatsapp). Validación: entero >= 0
  // en los 5, sin cruzar validación entre pasos (mismo criterio que el backend).
  describe('Backoff de regeneración del código OTP (BACKOFF_REGENERACION_*)', () => {
    it('ngOnInit(): carga los 5 valores actuales', () => {
      loyalty.obtenerBackoffRegeneracionConfig.and.returnValue(of({
        paso2Seg: 30, paso3Seg: 120, paso4Seg: 600, paso5Seg: 1800, resetHoras: 24,
      }));
      comp.ngOnInit();
      expect(comp.backoffPaso2Seg).toBe(30);
      expect(comp.backoffPaso3Seg).toBe(120);
      expect(comp.backoffPaso4Seg).toBe(600);
      expect(comp.backoffPaso5Seg).toBe(1800);
      expect(comp.backoffResetHoras).toBe(24);
      expect(comp.backoffRegeneracionLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerBackoffRegeneracionConfig.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.backoffRegeneracionError).toBe('No autorizado');
      expect(comp.backoffRegeneracionLoading).toBe(false);
    });

    it('guardarBackoffRegeneracion(): llama al servicio con los 5 valores capturados y refleja la respuesta', () => {
      const nuevo = { paso2Seg: 5, paso3Seg: 10, paso4Seg: 15, paso5Seg: 20, resetHoras: 1 };
      loyalty.guardarBackoffRegeneracionConfig.and.returnValue(of(nuevo));
      comp.ngOnInit();
      comp.backoffPaso2Seg = 5; comp.backoffPaso3Seg = 10; comp.backoffPaso4Seg = 15;
      comp.backoffPaso5Seg = 20; comp.backoffResetHoras = 1;
      comp.guardarBackoffRegeneracion();
      expect(loyalty.guardarBackoffRegeneracionConfig).toHaveBeenCalledWith(nuevo);
      expect(comp.backoffPaso2Seg).toBe(5);
      expect(comp.backoffRegeneracionSaving).toBe(false);
    });

    it('guardarBackoffRegeneracion(): acepta 0 en cualquier campo (desactiva ese paso puntual)', () => {
      const nuevo = { paso2Seg: 0, paso3Seg: 120, paso4Seg: 600, paso5Seg: 1800, resetHoras: 24 };
      loyalty.guardarBackoffRegeneracionConfig.and.returnValue(of(nuevo));
      comp.ngOnInit();
      comp.backoffPaso2Seg = 0;
      comp.guardarBackoffRegeneracion();
      expect(loyalty.guardarBackoffRegeneracionConfig).toHaveBeenCalledWith(nuevo);
    });

    it('guardarBackoffRegeneracion(): rechaza un valor no entero sin llamar al servicio', () => {
      comp.ngOnInit();
      comp.backoffPaso3Seg = 1.5;
      comp.guardarBackoffRegeneracion();
      expect(loyalty.guardarBackoffRegeneracionConfig).not.toHaveBeenCalled();
      expect(comp.backoffRegeneracionError).toContain('enteros mayores o iguales a 0');
    });

    it('guardarBackoffRegeneracion(): rechaza un valor negativo sin llamar al servicio', () => {
      comp.ngOnInit();
      comp.backoffResetHoras = -1;
      comp.guardarBackoffRegeneracion();
      expect(loyalty.guardarBackoffRegeneracionConfig).not.toHaveBeenCalled();
      expect(comp.backoffRegeneracionError).toContain('enteros mayores o iguales a 0');
    });

    it('guardarBackoffRegeneracion(): surfaces the backend error message on failure', () => {
      loyalty.guardarBackoffRegeneracionConfig.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      comp.guardarBackoffRegeneracion();
      expect(comp.backoffRegeneracionError).toBe('No autorizado');
      expect(comp.backoffRegeneracionSaving).toBe(false);
    });
  });

  // 2026-12-24 — revisión review-reliability: guardarComisionBonificacion() no tenía ningún test
  // más allá del stub necesario para que ngOnInit no reviente (ver crearServicioSpy arriba). Esta
  // config controla dinero real (% efectivo) y puntos reales pagados en Pago de comisiones.
  describe('Bonificación de Pago de comisiones (COMISION_BONIFICACION_*)', () => {
    it('ngOnInit(): carga las 2 opciones configuradas', () => {
      loyalty.obtenerComisionBonificacionConfig.and.returnValue(of({
        opcionAEfectivo: 8, opcionAPuntos: 2, opcionBEfectivo: 4, opcionBPuntos: 1,
      }));
      comp.ngOnInit();
      expect(comp.comisionBonificacion).toEqual({
        opcionAEfectivo: 8, opcionAPuntos: 2, opcionBEfectivo: 4, opcionBPuntos: 1,
      });
      expect(comp.comisionBonificacionLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerComisionBonificacionConfig.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.comisionBonificacionError).toBe('No autorizado');
      expect(comp.comisionBonificacionLoading).toBe(false);
    });

    it('guardarComisionBonificacion(): llama al servicio con los 4 valores convertidos a número', () => {
      const nuevo = { opcionAEfectivo: 10, opcionAPuntos: 3, opcionBEfectivo: 5, opcionBPuntos: 2 };
      loyalty.guardarComisionBonificacionConfig.and.returnValue(of(nuevo));
      comp.ngOnInit();
      // Simula lo que ngModel deja en el objeto si el input vino de un <input type="number">
      // (string) — la coerción Number(...) del método debe normalizarlo antes de mandarlo.
      comp.comisionBonificacion = {
        opcionAEfectivo: '10' as any, opcionAPuntos: '3' as any,
        opcionBEfectivo: '5' as any, opcionBPuntos: '2' as any,
      };
      comp.guardarComisionBonificacion();
      expect(loyalty.guardarComisionBonificacionConfig).toHaveBeenCalledWith(nuevo);
      expect(comp.comisionBonificacion).toEqual(nuevo);
      expect(comp.comisionBonificacionSaving).toBe(false);
    });

    it('guardarComisionBonificacion(): no hace nada si ya hay un guardado en curso (doble-submit)', () => {
      comp.ngOnInit();
      comp.comisionBonificacionSaving = true;
      comp.guardarComisionBonificacion();
      expect(loyalty.guardarComisionBonificacionConfig).not.toHaveBeenCalled();
    });

    it('guardarComisionBonificacion(): surfaces the backend error message on failure', () => {
      loyalty.guardarComisionBonificacionConfig.and.returnValue(throwError(() => ({ error: { error: 'Valor inválido' } })));
      comp.ngOnInit();
      comp.guardarComisionBonificacion();
      expect(comp.comisionBonificacionError).toBe('Valor inválido');
      expect(comp.comisionBonificacionSaving).toBe(false);
    });
  });

  // Vigencia del código de autorización de canje con Kore (2026-11-13, nuevo) — a diferencia de
  // Congelamiento/Límite de consultas arriba, acá 0/vacío/null NO son válidos (ver
  // loyalty-config.service.js#_validarCanjeCodigoVigenciaMin: siempre hace falta un entero > 0).
  describe('Vigencia del código de canje (CANJE_CODIGO_VIGENCIA_MIN)', () => {
    it('ngOnInit(): carga la vigencia actual', () => {
      loyalty.obtenerCanjeCodigoVigenciaMin.and.returnValue(of({ minutos: 5 }));
      comp.ngOnInit();
      expect(comp.canjeCodigoVigenciaMin).toBe(5);
      expect(comp.canjeCodigoVigenciaLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerCanjeCodigoVigenciaMin.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.canjeCodigoVigenciaError).toBe('No autorizado');
      expect(comp.canjeCodigoVigenciaLoading).toBe(false);
    });

    it('guardarCanjeCodigoVigencia(): llama al servicio con el valor capturado y refleja la respuesta', () => {
      loyalty.guardarCanjeCodigoVigenciaMin.and.returnValue(of({ minutos: 10 }));
      comp.ngOnInit();
      comp.canjeCodigoVigenciaMin = 10;
      comp.guardarCanjeCodigoVigencia();
      expect(loyalty.guardarCanjeCodigoVigenciaMin).toHaveBeenCalledWith(10);
      expect(comp.canjeCodigoVigenciaMin).toBe(10);
      expect(comp.canjeCodigoVigenciaSaving).toBe(false);
    });

    it('guardarCanjeCodigoVigencia(): rechaza null sin llamar al servicio (acá, a diferencia de Congelamiento, no hay "deshabilitado")', () => {
      comp.ngOnInit();
      comp.canjeCodigoVigenciaMin = null;
      comp.guardarCanjeCodigoVigencia();
      expect(loyalty.guardarCanjeCodigoVigenciaMin).not.toHaveBeenCalled();
      expect(comp.canjeCodigoVigenciaError).toContain('mayor a 0');
    });

    it('guardarCanjeCodigoVigencia(): rechaza 0 sin llamar al servicio', () => {
      comp.ngOnInit();
      comp.canjeCodigoVigenciaMin = 0;
      comp.guardarCanjeCodigoVigencia();
      expect(loyalty.guardarCanjeCodigoVigenciaMin).not.toHaveBeenCalled();
      expect(comp.canjeCodigoVigenciaError).toContain('mayor a 0');
    });

    it('guardarCanjeCodigoVigencia(): rechaza un valor no entero sin llamar al servicio', () => {
      comp.ngOnInit();
      comp.canjeCodigoVigenciaMin = 1.5;
      comp.guardarCanjeCodigoVigencia();
      expect(loyalty.guardarCanjeCodigoVigenciaMin).not.toHaveBeenCalled();
      expect(comp.canjeCodigoVigenciaError).toContain('mayor a 0');
    });

    it('guardarCanjeCodigoVigencia(): rechaza un valor negativo sin llamar al servicio', () => {
      comp.ngOnInit();
      comp.canjeCodigoVigenciaMin = -3;
      comp.guardarCanjeCodigoVigencia();
      expect(loyalty.guardarCanjeCodigoVigenciaMin).not.toHaveBeenCalled();
      expect(comp.canjeCodigoVigenciaError).toContain('mayor a 0');
    });

    it('guardarCanjeCodigoVigencia(): surfaces the backend error message on failure', () => {
      loyalty.guardarCanjeCodigoVigenciaMin.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      comp.canjeCodigoVigenciaMin = 10;
      comp.guardarCanjeCodigoVigencia();
      expect(comp.canjeCodigoVigenciaError).toBe('No autorizado');
      expect(comp.canjeCodigoVigenciaSaving).toBe(false);
    });
  });

  // Permitir saldo negativo en canje de puntos (venta), 2026-11-20, PROVISIONAL, nuevo — booleano
  // con guardado inmediato (sin botón "Guardar" aparte), ver
  // loyalty-kore-venta.service.js#_procesarUnAbonoNuevo en el backend.
  describe('Permitir saldo negativo en canje (PERMITIR_SALDO_NEGATIVO_CANJE)', () => {
    it('ngOnInit(): carga el valor actual', () => {
      loyalty.obtenerPermitirSaldoNegativoCanje.and.returnValue(of({ habilitado: true }));
      comp.ngOnInit();
      expect(comp.permitirSaldoNegativoCanje).toBe(true);
      expect(comp.permitirSaldoNegativoCanjeLoading).toBe(false);
    });

    it('ngOnInit(): error al cargar expone un mensaje', () => {
      loyalty.obtenerPermitirSaldoNegativoCanje.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      expect(comp.permitirSaldoNegativoCanjeError).toBe('No autorizado');
      expect(comp.permitirSaldoNegativoCanjeLoading).toBe(false);
    });

    it('togglePermitirSaldoNegativoCanje(): llama al servicio con el valor invertido y refleja la respuesta', () => {
      loyalty.guardarPermitirSaldoNegativoCanje.and.returnValue(of({ habilitado: true }));
      comp.ngOnInit();
      comp.permitirSaldoNegativoCanje = false;
      comp.togglePermitirSaldoNegativoCanje();
      expect(loyalty.guardarPermitirSaldoNegativoCanje).toHaveBeenCalledWith(true);
      expect(comp.permitirSaldoNegativoCanje).toBe(true);
      expect(comp.permitirSaldoNegativoCanjeSaving).toBe(false);
    });

    it('togglePermitirSaldoNegativoCanje(): surfaces the backend error message on failure', () => {
      loyalty.guardarPermitirSaldoNegativoCanje.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
      comp.ngOnInit();
      comp.togglePermitirSaldoNegativoCanje();
      expect(comp.permitirSaldoNegativoCanjeError).toBe('No autorizado');
      expect(comp.permitirSaldoNegativoCanjeSaving).toBe(false);
    });
  });

  // Split de catálogo (2026-11-03): la lógica CRUD vive en ReasonCatalogoSeccion, compartida por
  // ambas secciones — se ejercita a fondo vía motivosAjuste (categoria='ajuste') y se confirma
  // aparte que catalogoBonificaciones (categoria='bonificacion') manda su propia categoria fija.
  it('motivosAjuste.crear(): requires clave and nombre before calling the service', () => {
    comp.ngOnInit();
    comp.motivosAjuste.nuevo = { clave: '', nombre: '', puntosFijos: null };
    comp.motivosAjuste.crear();
    expect(loyalty.crearReason).not.toHaveBeenCalled();
    expect(comp.motivosAjuste.error).toBeTruthy();
  });

  it('motivosAjuste.crear(): on success appends the new reason, closes the form, and sends categoria="ajuste"', () => {
    const nuevo: LoyaltyAdjustmentReason = { id: 3, clave: 'descuento', nombre: 'Descuento', activo: true, puntosFijos: null, categoria: 'ajuste' };
    loyalty.crearReason.and.returnValue(of(nuevo));
    comp.ngOnInit();
    comp.motivosAjuste.showNuevo = true;
    comp.motivosAjuste.nuevo = { clave: 'descuento', nombre: 'Descuento', puntosFijos: null };
    comp.motivosAjuste.crear();
    expect(loyalty.crearReason).toHaveBeenCalledWith({ clave: 'descuento', nombre: 'Descuento', puntosFijos: null, categoria: 'ajuste' });
    expect(comp.motivosAjuste.list).toContain(nuevo);
    expect(comp.motivosAjuste.showNuevo).toBe(false);
  });

  it('catalogoBonificaciones.crear(): sends categoria="bonificacion"', () => {
    const nueva: LoyaltyAdjustmentReason = { id: 4, clave: 'regalo2', nombre: 'Regalo 2', activo: true, puntosFijos: 50, categoria: 'bonificacion' };
    loyalty.crearReason.and.returnValue(of(nueva));
    comp.ngOnInit();
    comp.catalogoBonificaciones.nuevo = { clave: 'regalo2', nombre: 'Regalo 2', puntosFijos: 50 };
    comp.catalogoBonificaciones.crear();
    expect(loyalty.crearReason).toHaveBeenCalledWith({ clave: 'regalo2', nombre: 'Regalo 2', puntosFijos: 50, categoria: 'bonificacion' });
    expect(comp.catalogoBonificaciones.list).toContain(nueva);
  });

  it('motivosAjuste.toggleActivo(): flips activo via editarReason and replaces the row in place', () => {
    const actualizado: LoyaltyAdjustmentReason = { ...REASONS[1], activo: true };
    loyalty.editarReason.and.returnValue(of(actualizado));
    comp.ngOnInit();
    comp.motivosAjuste.toggleActivo(comp.motivosAjuste.list[0]);
    expect(loyalty.editarReason).toHaveBeenCalledWith(2, { activo: true });
    expect(comp.motivosAjuste.list[0].activo).toBe(true);
  });

  it('motivosAjuste.guardarEdicion(): requires a non-empty nombre', () => {
    comp.ngOnInit();
    comp.motivosAjuste.iniciarEdicion(comp.motivosAjuste.list[0]);
    comp.motivosAjuste.edit.nombre = '  ';
    comp.motivosAjuste.guardarEdicion(comp.motivosAjuste.list[0]);
    expect(loyalty.editarReason).not.toHaveBeenCalled();
  });

  it('motivosAjuste.guardarEdicion(): on success updates the row and exits edit mode', () => {
    const actualizado: LoyaltyAdjustmentReason = { ...REASONS[1], nombre: 'Corrección renombrada' };
    loyalty.editarReason.and.returnValue(of(actualizado));
    comp.ngOnInit();
    comp.motivosAjuste.iniciarEdicion(comp.motivosAjuste.list[0]);
    comp.motivosAjuste.edit.nombre = 'Corrección renombrada';
    comp.motivosAjuste.guardarEdicion(comp.motivosAjuste.list[0]);
    expect(comp.motivosAjuste.list[0].nombre).toBe('Corrección renombrada');
    expect(comp.motivosAjuste.editingId).toBeNull();
  });

  it('toggleParticipa(): calls actualizarSucursal with only participaLealtad flipped', () => {
    loyalty.actualizarSucursal.and.returnValue(of({ ...SUCURSALES[0], participaLealtad: false }));
    comp.ngOnInit();
    comp.toggleParticipa(comp.sucursales[0]);
    expect(loyalty.actualizarSucursal).toHaveBeenCalledWith(1, { participaLealtad: false });
  });

  it('togglePermiteCanje(): calls actualizarSucursal with only permiteCanjeLealtad flipped (independent flags, spec "Flags are set independently")', () => {
    loyalty.actualizarSucursal.and.returnValue(of({ ...SUCURSALES[0], permiteCanjeLealtad: false }));
    comp.ngOnInit();
    comp.togglePermiteCanje(comp.sucursales[0]);
    expect(loyalty.actualizarSucursal).toHaveBeenCalledWith(1, { permiteCanjeLealtad: false });
  });

  it('surfaces the backend error message on a failed sucursal update', () => {
    loyalty.actualizarSucursal.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
    comp.ngOnInit();
    comp.toggleParticipa(comp.sucursales[0]);
    expect(comp.sucursalesError).toBe('No autorizado');
  });

  it('ngOnDestroy(): unsubscribes from configUpdated$', () => {
    comp.ngOnInit();
    comp.ngOnDestroy();
    loyalty.obtenerEspecialidades.calls.reset();
    socket.configUpdated$.next({ sectionClave: 'lealtad', clave: 'ESPECIALIDADES' });
    expect(loyalty.obtenerEspecialidades).not.toHaveBeenCalled();
  });

  it('ngOnDestroy(): unsubscribes from lealtadNivelesKoreActualizado$', () => {
    comp.ngOnInit();
    comp.ngOnDestroy();
    loyalty.listarNivelesKore.calls.reset();
    socket.lealtadNivelesKoreActualizado$.next({ nivelId: 1 });
    expect(loyalty.listarNivelesKore).not.toHaveBeenCalled();
  });

  it('mostrarGuardado(): flags the toggled row/field as saved and clears the flag after the timeout', fakeAsync(() => {
    loyalty.actualizarSucursal.and.returnValue(of({ ...SUCURSALES[0], participaLealtad: false }));
    comp.ngOnInit();
    comp.toggleParticipa(comp.sucursales[0]);

    expect(comp.sucursalGuardadoId).toBe(1);
    expect(comp.sucursalGuardadoCampo).toBe('participa');

    tick(1200);
    expect(comp.sucursalGuardadoId).toBeNull();
    expect(comp.sucursalGuardadoCampo).toBeNull();
  }));

  it('ngOnDestroy(): clears a pending save-confirmation timeout so it cannot fire after destroy', fakeAsync(() => {
    loyalty.actualizarSucursal.and.returnValue(of({ ...SUCURSALES[0], permiteCanjeLealtad: false }));
    comp.ngOnInit();
    comp.togglePermiteCanje(comp.sucursales[0]);
    expect(comp.sucursalGuardadoId).toBe(1);

    comp.ngOnDestroy();
    tick(1200); // si el timeout no se hubiera limpiado, esto lo dispararía igual

    expect(comp.sucursalGuardadoId).toBe(1); // se mantiene como quedó al destruir
    expect(comp.sucursalGuardadoCampo).toBe('canje');
  }));

  // ── Motivos con puntosFijos (rediseño 2026-10-23) ──────────────────────────

  it('motivosAjuste.crear(): incluye puntosFijos (null por default) en el payload enviado', () => {
    const nuevo: LoyaltyAdjustmentReason = { id: 3, clave: 'descuento', nombre: 'Descuento', activo: true, puntosFijos: null, categoria: 'ajuste' };
    loyalty.crearReason.and.returnValue(of(nuevo));
    comp.ngOnInit();
    comp.motivosAjuste.nuevo = { clave: 'descuento', nombre: 'Descuento', puntosFijos: null };
    comp.motivosAjuste.crear();
    expect(loyalty.crearReason).toHaveBeenCalledWith({ clave: 'descuento', nombre: 'Descuento', puntosFijos: null, categoria: 'ajuste' });
  });

  it('motivosAjuste.crear(): con puntosFijos configurado lo incluye en el payload (ej. "Bono" = 100)', () => {
    const nuevo: LoyaltyAdjustmentReason = { id: 3, clave: 'bono', nombre: 'Bono', activo: true, puntosFijos: 100, categoria: 'ajuste' };
    loyalty.crearReason.and.returnValue(of(nuevo));
    comp.ngOnInit();
    comp.motivosAjuste.nuevo = { clave: 'bono', nombre: 'Bono', puntosFijos: 100 };
    comp.motivosAjuste.crear();
    expect(loyalty.crearReason).toHaveBeenCalledWith({ clave: 'bono', nombre: 'Bono', puntosFijos: 100, categoria: 'ajuste' });
  });

  it('motivosAjuste.crear(): acepta puntosFijos negativo (ej. "Comisión por mora" = -200)', () => {
    const nuevo: LoyaltyAdjustmentReason = { id: 4, clave: 'mora', nombre: 'Comisión por mora', activo: true, puntosFijos: -200, categoria: 'ajuste' };
    loyalty.crearReason.and.returnValue(of(nuevo));
    comp.ngOnInit();
    comp.motivosAjuste.nuevo = { clave: 'mora', nombre: 'Comisión por mora', puntosFijos: -200 };
    comp.motivosAjuste.crear();
    expect(loyalty.crearReason).toHaveBeenCalledWith({ clave: 'mora', nombre: 'Comisión por mora', puntosFijos: -200, categoria: 'ajuste' });
  });

  it('motivosAjuste.crear(): rechaza puntosFijos en 0 sin llamar al servicio (mismo mensaje que el backend)', () => {
    comp.ngOnInit();
    comp.motivosAjuste.nuevo = { clave: 'promo', nombre: 'Promo', puntosFijos: 0 };
    comp.motivosAjuste.crear();
    expect(loyalty.crearReason).not.toHaveBeenCalled();
    expect(comp.motivosAjuste.error).toContain('entero distinto de 0');
  });

  it('motivosAjuste.guardarEdicion(): incluye puntosFijos en el payload', () => {
    const actualizado: LoyaltyAdjustmentReason = { ...REASONS[1], puntosFijos: 20 };
    loyalty.editarReason.and.returnValue(of(actualizado));
    comp.ngOnInit();
    comp.motivosAjuste.iniciarEdicion(comp.motivosAjuste.list[0]);
    comp.motivosAjuste.edit.puntosFijos = 20;
    comp.motivosAjuste.guardarEdicion(comp.motivosAjuste.list[0]);
    expect(loyalty.editarReason).toHaveBeenCalledWith(2, { nombre: 'Motivo viejo', puntosFijos: 20 });
    expect(comp.motivosAjuste.list[0].puntosFijos).toBe(20);
  });

  it('motivosAjuste.guardarEdicion(): rechaza puntosFijos en 0 sin llamar al servicio', () => {
    comp.ngOnInit();
    comp.motivosAjuste.iniciarEdicion(comp.motivosAjuste.list[0]);
    comp.motivosAjuste.edit.puntosFijos = 0;
    comp.motivosAjuste.guardarEdicion(comp.motivosAjuste.list[0]);
    expect(loyalty.editarReason).not.toHaveBeenCalled();
    expect(comp.motivosAjuste.error).toContain('entero distinto de 0');
  });

  it('motivosAjuste.iniciarEdicion(): inicializa edit.puntosFijos con el valor actual del motivo', () => {
    const conPuntosFijos: LoyaltyAdjustmentReason = { id: 9, clave: 'x', nombre: 'X', activo: true, puntosFijos: 7, categoria: 'ajuste' };
    comp.ngOnInit();
    comp.motivosAjuste.iniciarEdicion(conPuntosFijos);
    expect(comp.motivosAjuste.edit.puntosFijos).toBe(7);
  });

  // ── Promociones (feature nueva) ───────────────────────────────────────────

  it('ngOnInit(): also loads promociones', () => {
    comp.ngOnInit();
    expect(comp.promociones.length).toBe(1);
    expect(comp.promociones[0].nombre).toBe('Buen Fin');
  });

  it('cargarPromociones(): surfaces the backend error message on failure', () => {
    loyalty.listarPromociones.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
    comp.ngOnInit();
    expect(comp.promocionesError).toBe('No autorizado');
  });

  it('crearPromocion(): requires nombre, fechas and a valid porcentajeBono before calling the service', () => {
    comp.ngOnInit();
    comp.nuevaPromocion = { nombre: '', fechaInicio: '', fechaFin: '', porcentajeBono: null };
    comp.crearPromocion();
    expect(loyalty.crearPromocion).not.toHaveBeenCalled();
    expect(comp.promocionesError).toBeTruthy();
  });

  it('crearPromocion(): rejects fechaFin before fechaInicio', () => {
    comp.ngOnInit();
    comp.nuevaPromocion = { nombre: 'Buen Fin', fechaInicio: '2026-11-18', fechaFin: '2026-11-15', porcentajeBono: 5 };
    comp.crearPromocion();
    expect(loyalty.crearPromocion).not.toHaveBeenCalled();
    expect(comp.promocionesError).toContain('fecha');
  });

  it('crearPromocion(): rejects an out-of-range porcentajeBono', () => {
    comp.ngOnInit();
    comp.nuevaPromocion = { nombre: 'Buen Fin', fechaInicio: '2026-11-15', fechaFin: '2026-11-18', porcentajeBono: 150 };
    comp.crearPromocion();
    expect(loyalty.crearPromocion).not.toHaveBeenCalled();
  });

  it('crearPromocion(): on success appends the new promotion and closes the form', () => {
    const nueva: LoyaltyPromotion = { id: 2, nombre: 'Navidad', fechaInicio: '2026-12-01', fechaFin: '2026-12-25', porcentajeBono: 8, activa: true };
    loyalty.crearPromocion.and.returnValue(of(nueva));
    comp.ngOnInit();
    comp.showNuevaPromocion = true;
    comp.nuevaPromocion = { nombre: 'Navidad', fechaInicio: '2026-12-01', fechaFin: '2026-12-25', porcentajeBono: 8 };
    comp.crearPromocion();
    expect(loyalty.crearPromocion).toHaveBeenCalledWith({ nombre: 'Navidad', fechaInicio: '2026-12-01', fechaFin: '2026-12-25', porcentajeBono: 8 });
    expect(comp.promociones).toContain(nueva);
    expect(comp.showNuevaPromocion).toBe(false);
  });

  it('iniciarEdicionPromocion(): loads the promotion fields into editPromocion', () => {
    comp.ngOnInit();
    comp.iniciarEdicionPromocion(comp.promociones[0]);
    expect(comp.editingPromocionId).toBe(1);
    expect(comp.editPromocion).toEqual({ nombre: 'Buen Fin', fechaInicio: '2026-11-15', fechaFin: '2026-11-18', porcentajeBono: 5 });
  });

  it('guardarEdicionPromocion(): validates like crearPromocion() before calling the service', () => {
    comp.ngOnInit();
    comp.iniciarEdicionPromocion(comp.promociones[0]);
    comp.editPromocion.porcentajeBono = 0;
    comp.guardarEdicionPromocion(comp.promociones[0]);
    expect(loyalty.editarPromocion).not.toHaveBeenCalled();
    expect(comp.promocionesError).toBeTruthy();
  });

  it('guardarEdicionPromocion(): on success updates the row and exits edit mode', () => {
    const actualizada: LoyaltyPromotion = { ...PROMOCIONES[0], porcentajeBono: 12 };
    loyalty.editarPromocion.and.returnValue(of(actualizada));
    comp.ngOnInit();
    comp.iniciarEdicionPromocion(comp.promociones[0]);
    comp.editPromocion.porcentajeBono = 12;
    comp.guardarEdicionPromocion(comp.promociones[0]);
    expect(loyalty.editarPromocion).toHaveBeenCalledWith(1, { nombre: 'Buen Fin', fechaInicio: '2026-11-15', fechaFin: '2026-11-18', porcentajeBono: 12 });
    expect(comp.promociones[0].porcentajeBono).toBe(12);
    expect(comp.editingPromocionId).toBeNull();
  });

  it('toggleActivaPromocion(): flips activa via editarPromocion (PATCH solo ese campo) and replaces the row in place', () => {
    const actualizada: LoyaltyPromotion = { ...PROMOCIONES[0], activa: false };
    loyalty.editarPromocion.and.returnValue(of(actualizada));
    comp.ngOnInit();
    comp.toggleActivaPromocion(comp.promociones[0]);
    expect(loyalty.editarPromocion).toHaveBeenCalledWith(1, { activa: false });
    expect(comp.promociones[0].activa).toBe(false);
  });

  it('toggleActivaPromocion(): surfaces the backend error message on failure', () => {
    loyalty.editarPromocion.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
    comp.ngOnInit();
    comp.toggleActivaPromocion(comp.promociones[0]);
    expect(comp.promocionesError).toBe('No autorizado');
  });

  it('cancelarNuevaPromocion()/abrirNuevaPromocion(): toggle del form, reseteando nuevaPromocion', () => {
    comp.ngOnInit();
    comp.abrirNuevaPromocion();
    expect(comp.showNuevaPromocion).toBe(true);
    comp.cancelarNuevaPromocion();
    expect(comp.showNuevaPromocion).toBe(false);
  });

  it('cancelarEdicionPromocion(): exits edit mode without saving', () => {
    comp.ngOnInit();
    comp.iniciarEdicionPromocion(comp.promociones[0]);
    comp.cancelarEdicionPromocion();
    expect(comp.editingPromocionId).toBeNull();
    expect(loyalty.editarPromocion).not.toHaveBeenCalled();
  });

  // ── Catálogos Kore configurables (2026-10-26) ───────────────────────────

  it('ngOnInit(): also loads conceptos and formas de pago de Kore', () => {
    comp.ngOnInit();
    expect(comp.conceptosKore.length).toBe(2);
    expect(comp.formasPagoKore.length).toBe(2);
  });

  it('sincronizarConceptosKore(): on success shows the summary message and reloads the full list', () => {
    loyalty.sincronizarConceptosKore.and.returnValue(of({ nuevos: 1, actualizados: 2, desactivados: 0 }));
    comp.ngOnInit();
    loyalty.listarConceptosKore.calls.reset();
    comp.sincronizarConceptosKore();
    expect(comp.conceptosKoreSyncMensaje).toContain('1 nuevos');
    expect(loyalty.listarConceptosKore).toHaveBeenCalledTimes(1);
  });

  it('sincronizarConceptosKore(): surfaces the backend error message on failure', () => {
    loyalty.sincronizarConceptosKore.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));
    comp.ngOnInit();
    comp.sincronizarConceptosKore();
    expect(comp.conceptosKoreError).toBe('No autorizado');
  });

  it('toggleAcumulaConcepto(): PATCH con acumulaPuntos invertido y reemplaza la fila', () => {
    const actualizado: LoyaltyKoreConcepto = { ...CONCEPTOS_KORE[0], acumulaPuntos: false };
    loyalty.actualizarConceptoKore.and.returnValue(of(actualizado));
    comp.ngOnInit();
    comp.toggleAcumulaConcepto(comp.conceptosKore[0]);
    expect(loyalty.actualizarConceptoKore).toHaveBeenCalledWith(1, false);
    expect(comp.conceptosKore[0].acumulaPuntos).toBe(false);
  });

  it('sincronizarFormasPagoKore(): on success shows the summary message and reloads the full list', () => {
    loyalty.sincronizarFormasPagoKore.and.returnValue(of({ nuevos: 0, actualizados: 1, desactivados: 1 }));
    comp.ngOnInit();
    loyalty.listarFormasPagoKore.calls.reset();
    comp.sincronizarFormasPagoKore();
    expect(comp.formasPagoKoreSyncMensaje).toContain('1 desactivados');
    expect(loyalty.listarFormasPagoKore).toHaveBeenCalledTimes(1);
  });

  it('toggleAcumulaFormaPago(): PATCH solo con acumulaPuntos invertido', () => {
    const actualizada: LoyaltyKoreFormaPago = { ...FORMAS_PAGO_KORE[0], acumulaPuntos: false };
    loyalty.actualizarFormaPagoKore.and.returnValue(of(actualizada));
    comp.ngOnInit();
    comp.toggleAcumulaFormaPago(comp.formasPagoKore[0]);
    expect(loyalty.actualizarFormaPagoKore).toHaveBeenCalledWith(1, { acumulaPuntos: false });
    expect(comp.formasPagoKore[0].acumulaPuntos).toBe(false);
  });

  it('marcarComoPuntos(): abre el modal de confirmación, sin llamar al servicio todavía', () => {
    comp.ngOnInit();
    comp.marcarComoPuntos(comp.formasPagoKore[0]);
    expect(comp.showMarcarPuntosModal).toBe(true);
    expect(comp.formaPuntosPendiente).toBe(comp.formasPagoKore[0]);
    expect(loyalty.actualizarFormaPagoKore).not.toHaveBeenCalled();
  });

  it('cancelarMarcarComoPuntos(): cierra el modal sin llamar al servicio', () => {
    comp.ngOnInit();
    comp.marcarComoPuntos(comp.formasPagoKore[0]);
    comp.cancelarMarcarComoPuntos();
    expect(comp.showMarcarPuntosModal).toBe(false);
    expect(comp.formaPuntosPendiente).toBeNull();
    expect(loyalty.actualizarFormaPagoKore).not.toHaveBeenCalled();
  });

  it('confirmarMarcarComoPuntos(): hace PATCH {esPuntos:true} y recarga la lista COMPLETA (otra fila pudo cambiar)', () => {
    loyalty.actualizarFormaPagoKore.and.returnValue(of({ ...FORMAS_PAGO_KORE[0], esPuntos: true }));
    comp.ngOnInit();
    loyalty.listarFormasPagoKore.calls.reset();
    comp.marcarComoPuntos(comp.formasPagoKore[0]);
    comp.confirmarMarcarComoPuntos();
    expect(loyalty.actualizarFormaPagoKore).toHaveBeenCalledWith(1, { esPuntos: true });
    expect(loyalty.listarFormasPagoKore).toHaveBeenCalledTimes(1);
    expect(comp.showMarcarPuntosModal).toBe(false);
  });

  it('marcarComoPuntos(): no hace nada si la fila ya es "Puntos" (sin abrir modal ni PATCH)', () => {
    comp.ngOnInit();
    comp.marcarComoPuntos(comp.formasPagoKore[1]); // FORMAS_PAGO_KORE[1].esPuntos === true
    expect(comp.showMarcarPuntosModal).toBe(false);
    expect(loyalty.actualizarFormaPagoKore).not.toHaveBeenCalled();
  });

  // ── Historial de configuración (2026-10-29) ─────────────────────────────

  it('abrirHistorialClave(): carga el historial de la clave pedida en historyModal', () => {
    const logs = [{
      id: 1, configId: 5, usuarioId: '1', usuarioNombre: 'Admin', accion: 'editado' as const,
      valorAnterior: 'a', valorNuevo: 'b', fecha: '2026-10-20T00:00:00.000Z',
    }];
    loyalty.obtenerHistorialConfig.and.returnValue(of(logs));

    comp.abrirHistorialClave('ESPECIALIDADES', 'Especialidades');

    expect(loyalty.obtenerHistorialConfig).toHaveBeenCalledWith('ESPECIALIDADES');
    expect(comp.historyModal.titulo).toBe('Especialidades');
    expect(comp.historyModal.logs).toEqual(logs);
    expect(comp.historyModal.loading).toBe(false);
    expect(comp.historyModal.show).toBe(true);
  });

  it('abrirHistorialClave(): surfaces the backend error message on failure', () => {
    loyalty.obtenerHistorialConfig.and.returnValue(throwError(() => ({ error: { error: 'No autorizado' } })));

    comp.abrirHistorialClave('FOTO_CLIENTE_FOLDER_ID', 'Foto de clientes');

    expect(comp.historyModal.error).toBe('No autorizado');
    expect(comp.historyModal.loading).toBe(false);
  });

  it('cerrarHistorial(): resetea historyModal al estado vacío', () => {
    loyalty.obtenerHistorialConfig.and.returnValue(of([{
      id: 1, configId: 1, usuarioId: null, usuarioNombre: null, accion: 'editado' as const,
      valorAnterior: 'a', valorNuevo: 'b', fecha: '2026-10-20T00:00:00.000Z',
    }]));
    comp.abrirHistorialClave('ESPECIALIDADES', 'Especialidades');

    comp.cerrarHistorial();

    expect(comp.historyModal.show).toBe(false);
    expect(comp.historyModal.logs).toEqual([]);
  });
});

// ── Categorías (pills) + buscador local (2026-12-07, pedido explícito del usuario) ──────────────
// Primera iteración agrupaba las 18 tarjetas en un acordeón por categoría — el usuario la
// rechazó explícitamente (acordeón + colores) y pidió en su lugar un filtro de pills: una sola
// categoría seleccionada a la vez (o "Todas"), que filtra la grilla al instante vía cardVisible(),
// combinable con el buscador de texto. El agrupamiento visual se sigue resolviendo con CSS Grid
// `order` (cardOrder()/categoriaOrder()), SIN reordenar el DOM.
describe('LealtadConfigComponent — categorías (pills) + buscador local', () => {
  let loyalty: jasmine.SpyObj<LoyaltyService>;
  let socket: any;
  let comp: LealtadConfigComponent;

  beforeEach(() => {
    loyalty = crearServicioSpy();
    socket = crearSocketStub();
    comp = new LealtadConfigComponent(loyalty, socket);
  });

  it('arranca sin buscar, con "Todas" seleccionada y las 6 categorías disponibles', () => {
    expect(comp.isSearching()).toBe(false);
    expect(comp.categoriaSeleccionada).toBe('todas');
    expect(comp.categorias.length).toBe(6);
    expect(comp.totalTarjetas).toBe(19);
  });

  it('con "Todas" seleccionada y sin buscar: cardVisible() es true para cualquier tarjeta, exista o no en el catálogo', () => {
    expect(comp.cardVisible('otp-whatsapp')).toBe(true);
    expect(comp.cardVisible('id-que-no-existe')).toBe(true);
  });

  it('categoriaCount() cuenta las tarjetas de una categoría (ej. "otp" tiene 5)', () => {
    expect(comp.categoriaCount('otp')).toBe(5);
    expect(comp.categoriaCount('whatsapp')).toBe(1);
  });

  it('seleccionarCategoria() filtra cardVisible() a solo las tarjetas de esa categoría', () => {
    comp.seleccionarCategoria('whatsapp');
    expect(comp.categoriaSeleccionada).toBe('whatsapp');
    expect(comp.cardVisible('otp-whatsapp')).toBe(true);
    expect(comp.cardVisible('niveles-kore')).toBe(false); // pertenece a "kore", no a "whatsapp"
  });

  it('seleccionarCategoria("todas") vuelve a mostrar todas las tarjetas', () => {
    comp.seleccionarCategoria('kore');
    expect(comp.cardVisible('otp-whatsapp')).toBe(false);
    comp.seleccionarCategoria('todas');
    expect(comp.cardVisible('otp-whatsapp')).toBe(true);
    expect(comp.cardVisible('niveles-kore')).toBe(true);
  });

  it('buscar un texto que matchea el título de una sola tarjeta: filtra esa tarjeta sola (con "Todas" seleccionada)', () => {
    comp.searchQuery = 'whatsapp';
    expect(comp.isSearching()).toBe(true);
    expect(comp.cardVisible('otp-whatsapp')).toBe(true);
    expect(comp.cardVisible('niveles-kore')).toBe(false);
  });

  it('categoría + búsqueda se combinan: una tarjeta de OTRA categoría nunca es visible aunque matchee el texto', () => {
    comp.seleccionarCategoria('kore');
    comp.searchQuery = 'whatsapp'; // "otp-whatsapp" matchea el texto pero es de la categoría "whatsapp"
    expect(comp.cardVisible('otp-whatsapp')).toBe(false);
    expect(comp.cardVisible('niveles-kore')).toBe(false); // es de "kore", pero no matchea el texto
  });

  it('la búsqueda ignora acentos/mayúsculas (lcNormalizar): "codigo" matchea "código"', () => {
    comp.searchQuery = 'codigo';
    expect(comp.cardVisible('otp-envio-modo')).toBe(true); // título real: "Modo de envío de código"
  });

  it('la búsqueda también matchea por descripción, no solo por título', () => {
    comp.searchQuery = 'drive';
    expect(comp.cardVisible('foto-clientes')).toBe(true); // descripción menciona "Google Drive"
  });

  it('sinResultados() refleja la combinación categoría+búsqueda actual, no solo la búsqueda', () => {
    expect(comp.sinResultados()).toBe(false); // "Todas", sin buscar
    comp.searchQuery = 'whatsapp';
    expect(comp.sinResultados()).toBe(false); // hay match
    comp.searchQuery = 'texto-que-no-matchea-nada';
    expect(comp.sinResultados()).toBe(true);

    comp.searchQuery = '';
    comp.seleccionarCategoria('whatsapp');
    expect(comp.sinResultados()).toBe(false); // categoría con tarjetas, sin buscar
    comp.searchQuery = 'niveles'; // no existe ninguna tarjeta "niveles" dentro de "whatsapp"
    expect(comp.sinResultados()).toBe(true);
  });

  it('limpiarBusqueda() solo vacía el query — no toca la categoría seleccionada', () => {
    comp.seleccionarCategoria('whatsapp');
    comp.searchQuery = 'whatsapp';
    comp.limpiarBusqueda();
    expect(comp.searchQuery).toBe('');
    expect(comp.isSearching()).toBe(false);
    expect(comp.categoriaSeleccionada).toBe('whatsapp'); // se mantiene
    expect(comp.cardVisible('otp-whatsapp')).toBe(true);
    expect(comp.cardVisible('niveles-kore')).toBe(false); // sigue acotado a "whatsapp"
  });

  it('cardOrder() y categoriaOrder() devuelven índices estables y consistentes entre sí (agrupamiento visual vía CSS order)', () => {
    const ordenPrimeraTarjetaWhatsapp = comp.cardOrder('otp-whatsapp');
    const ordenCategoriaWhatsapp = comp.categoriaOrder('whatsapp');
    expect(ordenPrimeraTarjetaWhatsapp).toBe(ordenCategoriaWhatsapp); // única tarjeta de esa categoría
    expect(comp.cardOrder('id-que-no-existe')).toBe(0);
    expect(comp.categoriaOrder('id-que-no-existe')).toBe(0);
    // Las 5 tarjetas de "otp" deben tener orden estrictamente creciente entre sí (orden declarado en LC_CARDS).
    const ordenesOtp = ['consulta-codigo-max-mes', 'sesion-consulta-usos-max', 'backoff-regeneracion', 'otp-envio-modo', 'otp-envio-proveedor']
      .map(id => comp.cardOrder(id));
    expect(ordenesOtp).toEqual([...ordenesOtp].sort((a, b) => a - b));
    expect(new Set(ordenesOtp).size).toBe(5);
  });
});

describe('LealtadConfigComponent — categorías (pills) + buscador local (template real)', () => {
  let fixture: ComponentFixture<LealtadConfigComponent>;
  let loyalty: jasmine.SpyObj<LoyaltyService>;
  let socket: any;

  beforeEach(async () => {
    loyalty = crearServicioSpy();
    socket = crearSocketStub();

    await TestBed.configureTestingModule({
      imports: [FormsModule],
      declarations: [LealtadConfigComponent],
      providers: [
        { provide: LoyaltyService, useValue: loyalty },
        { provide: SocketService, useValue: socket },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(LealtadConfigComponent);
  });

  it('arranca con la pill "Todas" activa y todas las tarjetas visibles en el DOM', () => {
    fixture.detectChanges();
    const pillTodas: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="lc-categoria-todas"]');
    expect(pillTodas).toBeTruthy();
    expect(pillTodas.classList.contains('lc-pill--active')).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Phone Number ID'); // tarjeta de "whatsapp"
    expect(fixture.nativeElement.textContent).toContain('Nivel inicial'); // tarjeta de "kore", también visible con "Todas"
  });

  // El filtro por pill usa *ngIf (cardVisible()) sobre cada <section>, igual que el buscador —
  // una tarjeta fuera de la categoría activa se saca del DOM de verdad, por eso acá textContent
  // sí es la forma correcta de verificarlo (a diferencia del acordeón rechazado, acá no queda
  // nada oculto-pero-presente en el DOM).
  it('click en la pill "WhatsApp" activa esa pill y deja solo esa tarjeta en el DOM', () => {
    fixture.detectChanges();
    const pillWhatsapp: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="lc-categoria-whatsapp"]');
    expect(pillWhatsapp).toBeTruthy();
    expect(pillWhatsapp.classList.contains('lc-pill--active')).toBe(false);

    pillWhatsapp.click();
    fixture.detectChanges();

    expect(pillWhatsapp.classList.contains('lc-pill--active')).toBe(true);
    const pillTodas: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="lc-categoria-todas"]');
    expect(pillTodas.classList.contains('lc-pill--active')).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Phone Number ID'); // tarjeta de "whatsapp"
    expect(fixture.nativeElement.textContent).not.toContain('Nivel inicial'); // tarjeta de "kore", se saca del DOM
  });

  it('click en "Todas" después de filtrar por una categoría vuelve a mostrar todo', () => {
    fixture.detectChanges();
    const pillWhatsapp: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="lc-categoria-whatsapp"]');
    const pillTodas: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="lc-categoria-todas"]');
    pillWhatsapp.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Nivel inicial');

    pillTodas.click();
    fixture.detectChanges();
    expect(pillTodas.classList.contains('lc-pill--active')).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Nivel inicial');
  });

  it('escribir en el buscador filtra tarjetas por *ngIf (las que no matchean salen del DOM)', () => {
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="lc-buscador"]');
    input.value = 'whatsapp';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Phone Number ID'); // matchea "whatsapp"
    expect(fixture.nativeElement.textContent).not.toContain('Nivel inicial'); // "Niveles de Kore" no matchea, se saca del DOM
  });

  it('buscar un texto sin ningún resultado muestra el mensaje de "sin resultados"', () => {
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="lc-buscador"]');
    input.value = 'texto-que-no-matchea-nada-de-nada';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const msg: HTMLElement = fixture.nativeElement.querySelector('[data-testid="lc-sin-resultados"]');
    expect(msg).toBeTruthy();
  });

  it('el botón de limpiar búsqueda vacía el query y restaura las tarjetas de la categoría activa', () => {
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="lc-buscador"]');
    input.value = 'whatsapp';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Nivel inicial'); // filtrado por el texto

    fixture.nativeElement.querySelector('.lc-search-clear').click();
    fixture.detectChanges();

    expect(fixture.componentInstance.searchQuery).toBe('');
    expect(fixture.nativeElement.textContent).toContain('Nivel inicial'); // "Todas" sigue activa, vuelve a aparecer
  });
});
