import { Injectable } from '@angular/core';
import { CanActivate, ActivatedRouteSnapshot, Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { catchError, filter, map, switchMap, take, timeout } from 'rxjs/operators';
import { AuthService } from '../services/auth.service';

// Bug real (2026-12-31, esporádico): roleLoaded$ vuelve a `false` cada vez que
// Auth0 emite isAuthenticated=false (auth.service.ts), algo que puede pasar en
// una renovación silenciosa de token, no solo en un logout real. Si el click
// del usuario cae justo en esa ventana, el filter(loaded => loaded) de abajo
// se queda esperando una emisión en `true` que puede tardar o no llegar a
// tiempo — sin este timeout, el guard no emite NADA: no hay error, no hay
// redirect, la navegación queda colgada para siempre y el usuario se queda en
// la página de origen sin ningún aviso. Con el timeout, a los 8s se cae al
// mismo map() de abajo pero evaluando el estado SÍNCRONO actual de
// isAuthenticated/hasPermission — mismo chequeo de seguridad de siempre, no es
// un bypass: si el rol realmente no cargó, permissions sigue vacío y el map()
// redirige a /unauthorized igual que si roleLoaded$ hubiera emitido a tiempo.
const PERMISSION_WAIT_TIMEOUT_MS = 8000;

/**
 * PermissionGuard — protege rutas por permiso en lugar de por nombre de rol.
 *
 * Uso en routing:
 *   {
 *     path: 'users',
 *     canActivate: [AuthGuard, PermissionGuard],
 *     data: { permissions: ['users:manage'] },
 *     ...
 *   }
 *
 * Ventaja vs RoleGuard: al agregar un nuevo rol con el permiso 'users:manage',
 * automáticamente obtiene acceso sin tocar el archivo de rutas.
 */
@Injectable({ providedIn: 'root' })
export class PermissionGuard implements CanActivate {

  constructor(private auth: AuthService, private router: Router) {}

  canActivate(route: ActivatedRouteSnapshot): Observable<boolean> {
    const required: string[] = route.data['permissions'] ?? [];

    return this.auth.isLoading$.pipe(
      filter(loading => !loading),
      take(1),
      switchMap(() => this.auth.roleLoaded$),
      filter(loaded => loaded),
      take(1),
      timeout(PERMISSION_WAIT_TIMEOUT_MS),
      catchError(() => of(true)),
      map(() => {
        if (!this.auth.isAuthenticated) {
          this.router.navigate(['/login']);
          return false;
        }
        if (required.length === 0 || required.some(p => this.auth.hasPermission(p))) {
          return true;
        }
        this.router.navigate(['/unauthorized']);
        return false;
      }),
    );
  }
}
