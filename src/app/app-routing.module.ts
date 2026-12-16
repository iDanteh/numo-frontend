import { NgModule }     from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard }       from './core/guards/auth.guard';
import { RoleGuard }       from './core/guards/role.guard';
import { PermissionGuard } from './core/guards/permission.guard';
import { LoginComponent }        from './features/login/login.component';
import { UnauthorizedComponent } from './features/unauthorized/unauthorized.component';
import { LandingComponent }      from './features/landing/landing.component';
import { KioscoEntradaComponent } from './features/espacios/kiosco-entrada.component';

// Exportado para que app-routing.module.spec.ts pueda inspeccionar la forma
// de las rutas (orden, guards) sin disparar los loadChildren() dinámicos.
export const routes: Routes = [
  // Ruta pública — vista de login
  { path: 'login', component: LoginComponent },

  // Página de acceso denegado
  { path: 'unauthorized', component: UnauthorizedComponent },

  // Rutas protegidas
  // Ruta raíz — antes redirigía siempre a /banks; ahora LandingComponent
  // resuelve a la primera sección para la que el usuario tenga permiso (ver
  // AuthService.getLandingPage()), así un rol tienda (sin banks:read) no cae
  // en /unauthorized por default. A propósito NO es un guard (canActivate) —
  // ver el comentario en landing.component.ts (NG0200 por dependencia
  // circular con Router si se resuelve como guard en esta ruta).
  { path: '', pathMatch: 'full', component: LandingComponent },
  {
    path: 'banks',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['banks:read'] },
    loadChildren: () => import('./features/banks/banks.module').then(m => m.BanksModule),
  },
  {
    path: 'account-plan',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['account-plan:read'] },
    loadChildren: () => import('./features/account-plan/account-plan.module').then(m => m.AccountPlanModule),
  },
  {
    path: 'collection-requests',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['collections:read'] },
    loadChildren: () => import('./features/collection-requests/collection-request.module').then(m => m.CollectionRequestModule),
  },
  {
    path: 'numo-collection-requests',
    canActivate: [AuthGuard, PermissionGuard],
    // OR: 'collections:shopify:write' (tienda, crea/ve lo propio) o 'collections:shopify:confirm'
    // (cobranza/contabilidad, ve y confirma toda la bandeja) — spec.md "Permissions".
    data: { permissions: ['collections:shopify:write', 'collections:shopify:confirm'] },
    loadChildren: () => import('./features/numo-collection-requests/numo-collection-request.module').then(m => m.NumoCollectionRequestModule),
  },
  {
    path: 'users',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['users:manage'] },
    loadChildren: () => import('./features/users/users.module').then(m => m.UsersModule),
  },
  {
    path: 'config',
    canActivate: [AuthGuard, PermissionGuard],
    // 'loyalty:config' habilita entrar solo para ver/editar la sección de Lealtad embebida
    // (ConfigAdminComponent la gatea aparte con showLealtad()); no da acceso al resto del catálogo.
    data: { permissions: ['config:manage', 'loyalty:config'] },
    loadChildren: () => import('./features/config-admin/config-admin.module').then(m => m.ConfigAdminModule),
  },
  {
    path: 'dashboard',
    canActivate: [AuthGuard],
    loadChildren: () => import('./features/dashboard/dashboard.module').then(m => m.DashboardModule),
  },
  {
    path: 'cfdis',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['visor:read'] },
    loadChildren: () => import('./features/cfdis/cfdis.module').then(m => m.CfdisModule),
  },
  {
    path: 'sat',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['visor:sat'] },
    loadChildren: () => import('./features/sat/sat.module').then(m => m.SatModule),
  },
  {
    path: 'import',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['erp:manage'] },
    loadChildren: () => import('./features/import/import.module').then(m => m.ImportModule),
  },
  {
    path: 'ejercicios',
    canActivate: [AuthGuard],
    loadChildren: () => import('./features/ejercicios/ejercicios.module').then(m => m.EjerciciosModule),
  },
  {
    path: 'entities',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['entities:read'] },
    loadChildren: () => import('./features/entities/entities.module').then(m => m.EntitiesModule),
  },
  {
    path: 'polizas',
    canActivate: [AuthGuard],
    loadChildren: () => import('./features/polizas/polizas.module').then(m => m.PolizasModule),
  },
  {
    path: 'reportes',
    canActivate: [AuthGuard, PermissionGuard],
    // 'reportes:por-facturar' también entra (solo a su reporte — cada ruta hija
    // exige su propio permiso, ver ReportesModule).
    data: { permissions: ['visor:reports', 'reportes:por-facturar', 'reportes:fichas-efectivo', 'reportes:cuentas-clientes'] },
    loadChildren: () => import('./features/reportes/reportes.module').then(m => m.ReportesModule),
  },
  {
    path: 'system-monitor',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['system:monitor:read'] },
    loadChildren: () => import('./features/system-monitor/system-monitor.module').then(m => m.SystemMonitorModule),
  },
  // sistema-lealtad — la pública ('/lealtad/consulta') va SIEMPRE antes que
  // la de staff ('/lealtad'): sin guard (D14, mismo precedente que
  // login/unauthorized/LandingComponent), debe renderizar sin layout de
  // staff incluso con una sesión ya autenticada (ver AppComponent.isPublicLealtad).
  {
    path: 'lealtad/consulta',
    loadChildren: () => import('./features/lealtad/public/lealtad-public.module').then(m => m.LealtadPublicModule),
  },
  {
    path: 'lealtad',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['loyalty:read'] },
    loadChildren: () => import('./features/lealtad/lealtad.module').then(m => m.LealtadModule),
  },
  {
    path: 'polizas-auditoria',
    canActivate: [AuthGuard, PermissionGuard],
    data: { permissions: ['polizas:audit:read'] },
    loadChildren: () => import('./features/poliza-auditoria/poliza-auditoria.module').then(m => m.PolizaAuditoriaModule),
  },
  // Entrada al panel del Kiosco de facturación desde su enlace directo (el kiosco manda aquí).
  // Sin guards a propósito: el componente inicia sesión regresando a esta misma página y revisa
  // kiosco:admin (ver kiosco-entrada.component.ts).
  { path: 'espacios/kiosco', component: KioscoEntradaComponent },
  // Mismo criterio que la ruta raíz — sin esto, una URL no encontrada también
  // caía siempre en /banks sin importar el permiso del usuario.
  { path: '**', component: LandingComponent },
];

@NgModule({
  imports: [RouterModule.forRoot(routes, { useHash: true })],
  exports: [RouterModule],
})
export class AppRoutingModule {}
