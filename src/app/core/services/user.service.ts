import { Injectable }   from '@angular/core';
import { HttpClient }   from '@angular/common/http';
import { Observable }   from 'rxjs';
import { environment }  from '../../../environments/environment';

/**
 * Registro de usuario tal como lo devuelve el backend (PostgreSQL via Sequelize).
 * `id` es el PK entero de la tabla `users`.
 */
export interface AppUserRecord {
  id:        number;
  auth0Sub:  string;
  nombre:    string;
  email:     string;
  role:      string;          // flexible: valor definido en src/shared/config/rbac.js
  isActive:  boolean;
  lastLogin: string | null;
  createdAt: string;
  // Empresas fijas asignadas a este usuario, elegidas desde la pantalla de
  // Roles (selección múltiple) — [] = puede elegir cualquier empresa. Un
  // usuario puede tener varias.
  empresaRfcs?: string[];
  // Permisos extra asignados directo a este usuario, ADEMÁS de los que ya le
  // da su rol — puramente aditivo, nunca revoca lo que el rol concede.
  extraPermissions?: string[];
  // Sucursales (ids de centros de costo) que puede consultar. Por ahora solo
  // Fichas de efectivo; solo el administrador las asigna. todasSucursales =
  // todas; [] sin ella = NINGUNA (2026-11-06).
  sucursalIds?: number[];
  todasSucursales?: boolean;
  // Ajustes de Lealtad (ids de LoyaltyAdjustmentReason) que puede VER este usuario — en
  // Configuración de Tuberos y en el selector de motivo al aplicar un AJUSTE. Solo el
  // administrador los asigna. A diferencia de sucursales, el default es TRUE (el catálogo ya es
  // visible para todos hoy; ver User.js en el backend).
  ajustesVisiblesIds?: number[];
  todosLosAjustes?: boolean;
}

/** Rol con permisos retornado por GET /api/users/roles */
export interface RoleOption {
  value:       string;
  label:       string;
  permissions: string[];   // ['*'] = acceso total (admin)
  isSystem?:   boolean;
  // Ajustes de Lealtad (ids) que ve CUALQUIER usuario con este rol — base aditiva que se combina
  // con lo propio de cada persona (AppUserRecord#ajustesVisiblesIds), nunca lo revoca. Default
  // false/[] (2026-12-29): un rol nuevo no ve nada hasta configurarlo.
  ajustesVisiblesIds?: number[];
  todosLosAjustes?: boolean;
}

/** Permiso del catálogo retornado por GET /api/users/permissions */
export interface PermissionOption {
  key:    string;
  label:  string;
  module: string;
}

@Injectable({ providedIn: 'root' })
export class UserService {
  private api = `${environment.apiUrl}/users`;

  constructor(private http: HttpClient) {}

  listUsers(): Observable<AppUserRecord[]> {
    return this.http.get<AppUserRecord[]>(this.api);
  }

  // ── Roles ──────────────────────────────────────────────────────────────────

  getRoles(): Observable<RoleOption[]> {
    return this.http.get<RoleOption[]>(`${this.api}/roles`);
  }

  createRoleDef(data: { value: string; label: string; permissions: string[] }): Observable<RoleOption> {
    return this.http.post<RoleOption>(`${this.api}/roles`, data);
  }

  patchRoleDef(value: string, data: { label?: string; permissions?: string[]; ajustesVisiblesIds?: number[]; todosLosAjustes?: boolean }): Observable<RoleOption> {
    return this.http.patch<RoleOption>(`${this.api}/roles/${value}`, data);
  }

  deleteRoleDef(value: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.api}/roles/${value}`);
  }

  // ── Permisos ────────────────────────────────────────────────────────────────

  getPermissions(): Observable<PermissionOption[]> {
    return this.http.get<PermissionOption[]>(`${this.api}/permissions`);
  }

  createPermDef(data: PermissionOption): Observable<PermissionOption> {
    return this.http.post<PermissionOption>(`${this.api}/permissions`, data);
  }

  deletePermDef(key: string): Observable<{ message: string }> {
    return this.http.delete<{ message: string }>(`${this.api}/permissions/${key}`);
  }

  // ── Usuarios ────────────────────────────────────────────────────────────────

  /** Actualiza el rol asignado a un usuario. */
  updateRole(id: number, role: string): Observable<AppUserRecord> {
    return this.http.patch<AppUserRecord>(`${this.api}/${id}/role`, { role });
  }

  toggleActive(id: number): Observable<AppUserRecord> {
    return this.http.patch<AppUserRecord>(`${this.api}/${id}/toggle`, {});
  }

  /** Reemplaza la lista completa de empresas fijas de un usuario ([] = sin restricción). */
  updateEmpresas(id: number, empresaRfcs: string[]): Observable<AppUserRecord> {
    return this.http.patch<AppUserRecord>(`${this.api}/${id}/empresas`, { empresaRfcs });
  }

  /**
   * Reemplaza la lista completa de permisos extra de un usuario ([] = ninguno
   * extra). Puramente aditivo: se suman a los permisos de su rol, nunca los
   * reemplazan ni los revocan.
   */
  /** Reemplaza las sucursales que puede consultar el usuario (todas=true → todas; [] → ninguna). Solo administrador. */
  updateSucursales(id: number, sucursalIds: number[], todas = false): Observable<AppUserRecord> {
    return this.http.patch<AppUserRecord>(`${this.api}/${id}/sucursales`, { sucursalIds, todas });
  }

  updateExtraPermissions(id: number, extraPermissions: string[]): Observable<AppUserRecord> {
    return this.http.patch<AppUserRecord>(`${this.api}/${id}/permissions`, { extraPermissions });
  }

  /** Reemplaza los ajustes de Lealtad que puede ver el usuario (todos=true → catálogo completo; [] → ninguno). Solo administrador. */
  updateAjustesVisibles(id: number, ajustesVisiblesIds: number[], todos = false): Observable<AppUserRecord> {
    return this.http.patch<AppUserRecord>(`${this.api}/${id}/ajustes-visibles`, { ajustesVisiblesIds, todos });
  }
}
