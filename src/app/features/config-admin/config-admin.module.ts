import { NgModule }      from '@angular/core';
import { CommonModule }  from '@angular/common';
import { FormsModule }   from '@angular/forms';
import { RouterModule }  from '@angular/router';

import { ConfigAdminComponent } from './config-admin.component';
// 2026-12-17 — Alertas de efectivo (solo administrador).
import { AlertasEfectivoConfigComponent } from './alertas-efectivo-config.component';

@NgModule({
  declarations: [ConfigAdminComponent, AlertasEfectivoConfigComponent],
  imports: [
    CommonModule,
    FormsModule,
    RouterModule.forChild([{ path: '', component: ConfigAdminComponent }]),
  ],
})
export class ConfigAdminModule {}
