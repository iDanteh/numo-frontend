import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { PermissionGuard } from './permission.guard';
import { AuthService } from '../services/auth.service';

function route(permissions: string[]): ActivatedRouteSnapshot {
  return { data: { permissions } } as unknown as ActivatedRouteSnapshot;
}

describe('PermissionGuard', () => {
  let guard: PermissionGuard;
  let router: jasmine.SpyObj<Router>;
  let isLoading$: BehaviorSubject<boolean>;
  let roleLoaded$: BehaviorSubject<boolean>;
  let auth: jasmine.SpyObj<AuthService> & { isAuthenticated: boolean };

  beforeEach(() => {
    isLoading$ = new BehaviorSubject<boolean>(false);
    roleLoaded$ = new BehaviorSubject<boolean>(true);
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['hasPermission']) as any;
    Object.defineProperty(auth, 'isAuthenticated', { get: () => true, configurable: true });
    (auth as any).isLoading$ = isLoading$;
    (auth as any).roleLoaded$ = roleLoaded$;

    TestBed.configureTestingModule({
      providers: [
        PermissionGuard,
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
      ],
    });
    guard = TestBed.inject(PermissionGuard);
  });

  it('allows navigation once roleLoaded$ emits true and the permission matches (happy path)', fakeAsync(() => {
    auth.hasPermission.and.returnValue(true);
    let result: boolean | undefined;
    guard.canActivate(route(['loyalty:read'])).subscribe(v => (result = v));
    tick();
    expect(result).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
  }));

  it('redirects to /unauthorized once roleLoaded$ emits true but the permission is missing', fakeAsync(() => {
    auth.hasPermission.and.returnValue(false);
    let result: boolean | undefined;
    guard.canActivate(route(['loyalty:read'])).subscribe(v => (result = v));
    tick();
    expect(result).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/unauthorized']);
  }));

  // Bug real (2026-12-31, esporádico): roleLoaded$ puede quedarse en `false` (p. ej. una renovación
  // silenciosa de token en Auth0) justo cuando el usuario navega. Sin el timeout, el
  // filter(loaded => loaded) de abajo nunca emite y la navegación queda colgada para siempre, sin
  // error ni redirect — el síntoma real reportado: la animación de transición termina pero el
  // usuario se queda en la página de origen.
  it('does NOT hang forever if roleLoaded$ never emits true — falls back to the current synchronous permission state once the timeout fires', fakeAsync(() => {
    roleLoaded$.next(false); // la ventana real: Auth0 acaba de resetearlo, nada lo vuelve a poner en true
    auth.hasPermission.and.returnValue(true);
    let result: boolean | undefined;
    guard.canActivate(route(['loyalty:read'])).subscribe(v => (result = v));

    tick(7999);
    expect(result).toBeUndefined(); // todavía esperando, no colgado silenciosamente ni resuelto antes de tiempo

    tick(1);
    expect(result).toBe(true); // a los 8s, cae al fallback y evalúa el permiso actual
  }));

  it('on timeout, still redirects to /unauthorized if the permission genuinely is not there', fakeAsync(() => {
    roleLoaded$.next(false);
    auth.hasPermission.and.returnValue(false);
    let result: boolean | undefined;
    guard.canActivate(route(['loyalty:read'])).subscribe(v => (result = v));

    tick(8000);
    expect(result).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/unauthorized']);
  }));
});
