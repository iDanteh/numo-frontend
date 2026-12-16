import { Injectable, OnDestroy, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { AuthService as Auth0Service, User } from '@auth0/auth0-angular';
import { BehaviorSubject, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SocketService } from './socket.service';
import { EntidadActivaService } from './entidad-activa.service';
import { PeriodoActivoService } from './periodo-activo.service';

const NOMBRE_CLAIM = 'https://cfdi-comparator/nombre';
const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000;   // 1 hora
const LAST_ACTIVE_KEY = 'numo_last_active';
const AUTH_IN_PROGRESS_KEY = 'numo_auth_in_progress';

export interface AppUser {
  id: string;
  name: string;
  email: string;
  role: string;
  permissions: string[];   // ['*'] = acceso total; [] = sin permisos cargados
  picture: string | null;
  // Empresas fijas asignadas a este usuario (ver User.empresaRfcs en backend)
  // — si no está vacío, solo puede elegir/usar estas (ver EntidadActivaService).
  empresas: { rfc: string; nombre: string }[];
  // Sucursales (ids de centros de costo) permitidas. Por ahora solo Fichas de
  // efectivo (2026-11-05). todasSucursales = todas; [] sin ella = ninguna
  // (2026-11-06). El backend también lo valida.
  sucursalIds?: number[];
  todasSucursales?: boolean;
}

const GUEST: AppUser = {
  id: '', name: '', email: '', role: 'tienda', permissions: [], picture: null,
  empresas: [], sucursalIds: [], todasSucursales: false,
};

/**
 * AuthService — wrapper sobre @auth0/auth0-angular.
 *
 * Tras autenticarse, consulta GET /api/users/me para obtener el rol real
 * almacenado en la base de datos. Expone roleLoaded$ para que los guards
 * esperen a tener el rol antes de decidir el acceso.
 *
 * Además gestiona el timeout de inactividad: si el usuario no ha tenido
 * actividad en la última hora (p. ej. cerró la ventana), se limpia la
 * sesión local y se le redirige al login.
 */
@Injectable({ providedIn: 'root' })
export class AuthService implements OnDestroy {

  private _isAuth = false;
  private _isLoading = true;
  private _user: AppUser = GUEST;

  private _roleLoaded = new BehaviorSubject<boolean>(false);
  private _activityTimer: ReturnType<typeof setInterval> | null = null;

  readonly isAuthenticated$: Observable<boolean>;
  readonly isLoading$: Observable<boolean>;
  readonly roleLoaded$: Observable<boolean> = this._roleLoaded.asObservable();

  constructor(
    private auth0: Auth0Service,
    private http: HttpClient,
    private socket: SocketService,
    private router: Router,
    private entidadActivaSvc: EntidadActivaService,
    private periodoActivoSvc: PeriodoActivoService,
    @Inject(PLATFORM_ID) private platformId: object,
  ) {
    this.isAuthenticated$ = this.auth0.isAuthenticated$;
    this.isLoading$ = this.auth0.isLoading$;

    this.auth0.isLoading$.subscribe(v => (this._isLoading = v));

    this.auth0.user$.subscribe(u => {
      this._user = u ? this.mapUser(u) : GUEST;
    });

    this.auth0.isAuthenticated$.subscribe(authenticated => {
      this._isAuth = authenticated;

      if (authenticated) {
        // Si la sesión expiró por inactividad Y el usuario no acaba de
        // hacer login activo, cerrar la sesión local sin redirigir a Auth0.
        if (this.isSessionExpired() && !this.isAuthInProgress()) {
          this.auth0.logout({ openUrl: false });
          return;
        }
        // Login activo recién completado: establecer timestamp de inmediato
        // para que el guard no evalúe la sesión como expirada antes de que
        // loadDbRole() (async) tenga oportunidad de hacerlo.
        if (this.isAuthInProgress()) {
          this.refreshLastActive();
        }
        this.loadDbRole();
      } else {
        this._user = GUEST;
        this._roleLoaded.next(false);
        this.stopActivityTimer();
      }
    });
    if (isPlatformBrowser(this.platformId)) {
      this.setupStorageListener();
    }
  }

  ngOnDestroy(): void {
    this.stopActivityTimer();
  }

  // ── Gestión de sesión por inactividad ─────────────────────────────────────

  /** Devuelve true si han pasado más de INACTIVITY_TIMEOUT_MS sin actividad.
   *  Si no existe la clave (primer carga o SSO automático) no se considera expirada. */
  isSessionExpired(): boolean {
    if (!isPlatformBrowser(this.platformId)) return false;
    const stored = localStorage.getItem(LAST_ACTIVE_KEY);
    if (!stored) return false;   // sin clave = SSO reconnect o primera visita, no expirar
    return Date.now() - Number(stored) > INACTIVITY_TIMEOUT_MS;
  }

  /** Actualiza el timestamp de última actividad. */
  refreshLastActive(): void {
    if (isPlatformBrowser(this.platformId)) {
      localStorage.setItem(LAST_ACTIVE_KEY, Date.now().toString());
    }
  }

  private isAuthInProgress(): boolean {
    if (!isPlatformBrowser(this.platformId)) return false;
    return sessionStorage.getItem(AUTH_IN_PROGRESS_KEY) === '1';
  }

  private readonly onUserActivity = (): void => {
    this.refreshLastActive();
  };

  /** Refresca el timestamp cada 5 min mientras la sesión esté activa. */
  private startActivityTimer(): void {
    this.stopActivityTimer();

    if (isPlatformBrowser(this.platformId)) {
      const events = ['mousemove', 'click', 'keydown', 'scroll'];

      events.forEach(event => {
        window.addEventListener(event, this.onUserActivity);
      });

      // Verificar inactividad cada minuto
      this._activityTimer = setInterval(() => {
        if (this._isAuth && this.isSessionExpired()) {
          this.logout();
        }
      }, 60 * 1000);

      window.addEventListener('beforeunload', this.onBeforeUnload);
    }
  }

  private stopActivityTimer(): void {
    if (this._activityTimer !== null) {
      clearInterval(this._activityTimer);
      this._activityTimer = null;
    }

    if (isPlatformBrowser(this.platformId)) {
      const events = ['mousemove', 'click', 'keydown', 'scroll'];

      events.forEach(event => {
        window.removeEventListener(event, this.onUserActivity);
      });

      window.removeEventListener('beforeunload', this.onBeforeUnload);
    }
  }

  private readonly onBeforeUnload = (): void => {
    this.refreshLastActive();
  };

  // ── Lógica interna ────────────────────────────────────────────────────────

  private mapUser(u: User): AppUser {
    return {
      id: u.sub ?? '',
      name: (u[NOMBRE_CLAIM] as string) || u.nickname || '',
      email: u.email ?? '',
      role: 'tienda',   // rol provisional; se sobreescribe con loadDbRole()
      permissions: [],
      picture: u.picture ?? null,
      empresas: [],
      sucursalIds: [],
      todasSucursales: false,
    };
  }

  private loadDbRole(): void {
    // El login activo ya se completó; limpiar el flag de progreso
    if (isPlatformBrowser(this.platformId)) {
      sessionStorage.removeItem(AUTH_IN_PROGRESS_KEY);
    }

    this.http.get<{ role: string; nombre: string; permissions: string[]; empresas: { rfc: string; nombre: string }[]; sucursalIds?: number[]; todasSucursales?: boolean }>(`${environment.apiUrl}/users/me`).subscribe({
      next: (data) => {
        this._user = {
          ...this._user,
          role: data.role,
          name: data.nombre || this._user.name,
          permissions: data.permissions ?? [],
          empresas: data.empresas ?? [],
          sucursalIds: data.sucursalIds ?? [],
          todasSucursales: data.todasSucursales === true,
        };
        this._aplicarEmpresaFija(data.empresas ?? []);
        this.refreshLastActive();
        this.startActivityTimer();
        this._roleLoaded.next(true);
        this.initSocket();
      },
      error: () => {
        // Si falla la carga del rol, no bloquear la app — queda como tienda
        this._roleLoaded.next(true);
      },
    });
  }

  // 2026-10-14 (fix de seguridad): el servidor ahora exige el access token real en
  // el handshake de Socket.IO (ver socket.service.ts#connect) — se pide acá, con el
  // mismo criterio de "no bloquear la app" que ya usa la carga de /users/me arriba:
  // si falla, el socket simplemente no conecta (sin tiempo real), el resto de la
  // app sigue funcionando igual.
  private initSocket(): void {
    this.getAccessToken().subscribe({
      next: (token) => {
        this.socket.connect(token);
        if (this._user.id) {
          this.socket.identify(this._user.id);
        }
      },
      error: () => {},
    });
    // El evento incluye el nuevo rol + sus permisos, sin necesidad de HTTP adicional.
    // Solo se redirige si la ruta en la que el usuario está parado DEJÓ de serle
    // accesible con los nuevos permisos — si le quitaron o agregaron permisos de
    // OTRAS secciones pero sigue pudiendo ver la actual, se queda donde estaba
    // (antes se le sacaba de cualquier página con cada cambio de rol, así ganara
    // o perdiera acceso, lo cual era molesto y no necesario).
    this.socket.roleUpdated$.subscribe(({ role, permissions, empresas }) => {
      this._user = { ...this._user, role, permissions, empresas: empresas ?? this._user.empresas };
      if (empresas !== undefined) this._aplicarEmpresaFija(empresas);
      const required = this._currentRouteRequiredPermissions();
      const stillAllowed = !required || required.length === 0 || required.some(p => this.hasPermission(p));
      if (!stillAllowed) {
        this.router.navigate([this.getLandingPage()]);
      }
    });
  }

  // Si el usuario tiene empresas fijas asignadas, GET /entities ya solo le
  // devuelve esas — aquí solo nos asegura que quede UNA seleccionada de
  // entrada: si la que tenía activa ya no está en su lista (o no tenía
  // ninguna), pasa a la primera asignada. Con una sola asignada, queda fija
  // de hecho (es la única opción en el selector). Lista vacía = sin
  // restricción, no se toca la selección actual.
  private _aplicarEmpresaFija(empresas: { rfc: string; nombre: string }[]): void {
    if (empresas.length === 0) return;
    const actual = this.entidadActivaSvc.snapshot;
    if (actual && empresas.some(e => e.rfc === actual.rfc)) return;
    this.entidadActivaSvc.set(empresas[0]);
  }

  /**
   * Permisos que exige la sección raíz en la que el usuario está parado ahora
   * mismo (ej. '/banks/detalle/123' → 'banks'), leídos directo de la config de
   * rutas (`data.permissions` en app-routing.module.ts) — no de la ruta activada,
   * para no depender de que el módulo lazy ya esté cargado. `null`/vacío si esa
   * ruta no exige ningún permiso especial (dashboard, ejercicios, polizas...).
   */
  private _currentRouteRequiredPermissions(): string[] | null {
    const urlTree = this.router.parseUrl(this.router.url);
    const firstSegment = urlTree.root.children['primary']?.segments[0]?.path;
    if (!firstSegment) return null;
    const routeConfig = this.router.config.find(r => r.path === firstSegment);
    return (routeConfig?.data?.['permissions'] as string[] | undefined) ?? null;
  }

  private setupStorageListener(): void {
    if (!isPlatformBrowser(this.platformId)) return;

    window.addEventListener('storage', (event) => {

      if (event.key === 'logout-event') {
        if (this._isAuth) {
          this.logout();
        }
      }

      if (event.key === LAST_ACTIVE_KEY) {
        if (this.isSessionExpired() && this._isAuth) {
          this.logout();
        }
      }

      // También detectar logout manual en otra pestaña
      if (event.key === LAST_ACTIVE_KEY && event.newValue === null) {
        if (this._isAuth) {
          this.logout();
        }
      }
    });
  }

  // ── API pública ───────────────────────────────────────────────────────────

  get isLoading(): boolean { return this._isLoading; }
  get isAuthenticated(): boolean { return this._isAuth; }
  get currentUser(): AppUser { return this._user; }

  /** `destino`: ruta a la que Auth0 regresa después de iniciar sesión (appState.target). */
  login(destino?: string): void {
    if (isPlatformBrowser(this.platformId)) {
      sessionStorage.setItem(AUTH_IN_PROGRESS_KEY, '1');
    }
    this.auth0.loginWithRedirect(destino ? { appState: { target: destino } } : undefined);
  }

  private _loggingOut = false;

  logout(): void {
    if (this._loggingOut) return;
    this._loggingOut = true;

    if (isPlatformBrowser(this.platformId)) {
      localStorage.removeItem(LAST_ACTIVE_KEY);
      localStorage.removeItem('numo_caja_sesion_id');
      localStorage.removeItem('numo_kore_token');
      this.periodoActivoSvc.clear();
      localStorage.setItem('logout-event', Date.now().toString());
      sessionStorage.removeItem(AUTH_IN_PROGRESS_KEY);
    }

    this.stopActivityTimer();

    this.auth0.logout({
      logoutParams: { returnTo: window.location.origin }
    });
  }

  hasRole(...roles: string[]): boolean {
    return roles.includes(this._user.role);
  }

  /** Devuelve true si el rol del usuario tiene el permiso indicado. */
  hasPermission(permission: string): boolean {
    const perms = this._user.permissions ?? [];
    return perms.includes('*') || perms.includes(permission);
  }

  /**
   * Devuelve la ruta de destino adecuada para el usuario tras el login (o al
   * cambiarle el rol en caliente vía socket, ver initSocket()), en orden de
   * prioridad según sus permisos — mismo mapeo permiso→ruta que
   * app-routing.module.ts (data.permissions de cada ruta protegida).
   *
   * '/dashboard' no exige ningún permiso especial (solo AuthGuard), así que
   * sirve de último recurso universal: cualquier usuario autenticado siempre
   * tiene un destino válido, nunca debería terminar en /unauthorized por esto.
   */
  // 2026-11-17, bug real: un rol con SOLO `loyalty:read` (o cualquiera de los otros 4 permisos
  // agregados acá) caía siempre en el fallback '/dashboard' — esa ruta no exige ningún permiso
  // (solo AuthGuard, ver app-routing.module.ts) pero su contenido depende de otros módulos
  // (Bancos, etc.), así que ese rol veía la pantalla en blanco. Esta lista debe reflejar CADA
  // ruta con PermissionGuard en app-routing.module.ts — si se agrega una ruta nueva con permiso
  // propio ahí, agregarla acá también o un rol que solo tenga ESE permiso va a repetir el bug.
  getLandingPage(): string {
    if (this.hasPermission('banks:read'))        return '/banks';
    if (this.hasPermission('collections:read'))  return '/collection-requests';
    if (this.hasPermission('account-plan:read')) return '/account-plan';
    if (this.hasPermission('visor:read'))        return '/cfdis';
    if (this.hasPermission('visor:sat'))         return '/sat';
    if (this.hasPermission('users:manage'))      return '/users';
    if (this.hasPermission('erp:manage'))        return '/import';
    if (this.hasPermission('entities:read'))     return '/entities';
    if (this.hasPermission('loyalty:read'))      return '/lealtad';
    if (this.hasPermission('config:manage') || this.hasPermission('loyalty:config')) return '/config';
    if (this.hasPermission('visor:reports') || this.hasPermission('reportes:por-facturar')
      || this.hasPermission('reportes:fichas-efectivo') || this.hasPermission('reportes:cuentas-clientes'))  return '/reportes';
    if (this.hasPermission('system:monitor:read')) return '/system-monitor';
    if (this.hasPermission('polizas:audit:read'))  return '/polizas-auditoria';
    // Ningún permiso de módulo reconocido (2026-11-17, pedido explícito del usuario): antes caía
    // en '/dashboard' (técnicamente accesible, sin PermissionGuard, pero sin nada propio que
    // mostrarle a un rol así) — ahora va a la página de acceso denegado.
    return '/unauthorized';
  }

  getAccessToken(): Observable<string> {
    return this.auth0.getAccessTokenSilently();
  }
}
