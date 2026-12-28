import { SharedModule } from '../../shared/shared.module';
import { NgModule }           from '@angular/core';
import { CommonModule }       from '@angular/common';
import { RouterModule }       from '@angular/router';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { ReportesHubComponent }  from './reportes-hub.component';
import { PagosBancoComponent }   from './pagos-banco/pagos-banco.component';
import { DepositoIngresosComponent } from './depositos-ingresos/deposito-ingresos.component';
import { SugerenciasConciliacionPanelComponent } from './pagos-banco/components/sugerencias-conciliacion-panel/sugerencias-conciliacion-panel.component';
import { CierreMesComponent } from './cierre-mes/cierre-mes.component';
import { PorFacturarComponent } from './por-facturar/por-facturar.component';
import { EstadisticaPorFacturarComponent } from './estadistica-por-facturar/estadistica-por-facturar.component';
import { FichasEfectivoComponent } from './fichas-efectivo/fichas-efectivo.component';
import { MoverAFichaComponent } from './fichas-efectivo/mover-a-ficha.component';
import { VentasHistorialComponent } from './fichas-efectivo/ventas-historial.component';
import { CuentasClientesComponent } from './cuentas-clientes/cuentas-clientes.component';
import { CatalogoClientesComponent } from './cuentas-clientes/catalogo-clientes.component';
import { PosiblesProveedoresComponent } from './cuentas-clientes/posibles-proveedores.component';
import { FaltantesEstadoCuentaComponent } from './cuentas-clientes/faltantes-estado-cuenta.component';
import { FichaClienteComponent } from './cuentas-clientes/ficha-cliente.component';
import { PermissionGuard } from '../../core/guards/permission.guard';

// Cada reporte exige su permiso: "Por facturar" tiene uno propio y asignable
// por rol (2026-10-23, pedido del usuario); los demás siguen con visor:reports.
const VISOR_REPORTS = { canActivate: [PermissionGuard], data: { permissions: ['visor:reports'] } };

@NgModule({
  declarations: [ReportesHubComponent, PagosBancoComponent, DepositoIngresosComponent, SugerenciasConciliacionPanelComponent, CierreMesComponent, PorFacturarComponent, EstadisticaPorFacturarComponent, VentasHistorialComponent, MoverAFichaComponent, FichasEfectivoComponent, CuentasClientesComponent, CatalogoClientesComponent, FichaClienteComponent, PosiblesProveedoresComponent, FaltantesEstadoCuentaComponent],
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    // <app-modal> (2026-11-05: denominación y cancelación de fichas en ventana flotante).
    SharedModule,
    RouterModule.forChild([
      { path: '',                  component: ReportesHubComponent },
      { path: 'pagos-banco',       component: PagosBancoComponent, ...VISOR_REPORTS },
      { path: 'depositos-ingresos', component: DepositoIngresosComponent, ...VISOR_REPORTS },
      { path: 'cierre-de-mes',     component: CierreMesComponent, ...VISOR_REPORTS },
      { path: 'por-facturar',      component: PorFacturarComponent, canActivate: [PermissionGuard], data: { permissions: ['reportes:por-facturar'] } },
      // 2026-10-29: mismo permiso que "Por facturar".
      { path: 'estadistica-por-facturar', component: EstadisticaPorFacturarComponent, canActivate: [PermissionGuard], data: { permissions: ['reportes:por-facturar'] } },
      // 2026-11-04: fichas de efectivo — permiso propio que solo el administrador asigna.
      { path: 'fichas-efectivo', component: FichasEfectivoComponent, canActivate: [PermissionGuard], data: { permissions: ['reportes:fichas-efectivo'] } },
      // 2026-12-10: rastro cuenta → cliente y sugerencias de no identificados.
      { path: 'cuentas-clientes', component: CuentasClientesComponent, canActivate: [PermissionGuard], data: { permissions: ['reportes:cuentas-clientes'] } },
    ]),
  ],
})
export class ReportesModule {}
