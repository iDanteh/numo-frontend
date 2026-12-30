import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { BaseChartDirective, provideCharts, withDefaultRegisterables } from 'ng2-charts';
import {
  LucideDynamicIcon,
  provideLucideIcons,
  LucideRefreshCw,
  LucideFileSpreadsheet,
  LucideLandmark,
  LucideUndo2,
  LucideEyeOff,
  LucideEye,
} from '@lucide/angular';
import { SharedModule } from '../../shared/shared.module';

import { BanksComponent }             from './banks.component';
import { ImportModalComponent }       from './components/import-modal/import-modal.component';
import { OcrModalComponent }          from './components/ocr-modal/ocr-modal.component';
import { MovementEditModalComponent } from './components/movement-edit-modal/movement-edit-modal.component';
import { ReportPanelComponent }       from './components/report-panel/report-panel.component';
import { RulesPanelComponent }        from './components/rules-panel/rules-panel.component';
import { DuplicatesModalComponent }   from './components/duplicates-modal/duplicates-modal.component';
import { SaldoInicialModalComponent } from './components/saldo-inicial-modal/saldo-inicial-modal.component';
import { BancoConfigModalComponent }  from './components/banco-config-modal/banco-config-modal.component';
import { AdminOpsPanelComponent }     from './components/admin-ops-panel/admin-ops-panel.component';
import { ErpModalComponent }          from './components/erp-modal/erp-modal.component';
import { CobroPanelComponent }        from './components/cobro-panel/cobro-panel.component';
import { BulkReclasifyModalComponent } from './components/bulk-reclasify-modal/bulk-reclasify-modal.component';
import { BankDashboardCarouselComponent } from './components/dashboard-carousel/bank-dashboard-carousel.component';
import { BankIndicadoresPanelComponent }  from './components/indicadores-panel/bank-indicadores-panel.component';
import { BankCobranzaPanelComponent }     from './components/cobranza-panel/bank-cobranza-panel.component';
import { BankCortePanelComponent }        from './components/corte-panel/bank-corte-panel.component';
import { TransferenciasCajaPanelComponent } from './components/transferencias-caja-panel/transferencias-caja-panel.component';
import { FichaPendientePanelComponent }     from './components/ficha-pendiente-panel/ficha-pendiente-panel.component';
import { NetpayPanelComponent }             from './components/netpay-panel/netpay-panel.component';
import { NetpayReportePanelComponent }      from './components/netpay-reporte-panel/netpay-reporte-panel.component';
import { ShopifyReportePanelComponent }     from './components/shopify-reporte-panel/shopify-reporte-panel.component';
import { NetpayRecordatorioComponent }      from './components/netpay-recordatorio/netpay-recordatorio.component';
import { ConciliacionRealPanelComponent }   from './components/conciliacion-real-panel/conciliacion-real-panel.component';
import { ConciliacionManualComponent }      from './components/conciliacion-manual/conciliacion-manual.component';
import { ConciliacionManualTablaComponent } from './components/conciliacion-manual/conciliacion-manual-tabla.component';
import { ConciliacionManualCruceDetalleComponent } from './components/conciliacion-manual/conciliacion-manual-cruce-detalle.component';
import { ConciliacionManualDiferenciaModalComponent } from './components/conciliacion-manual/conciliacion-manual-diferencia-modal.component';
import { ConciliacionManualVincularModalComponent } from './components/conciliacion-manual/conciliacion-manual-vincular-modal.component';
import { ConciliacionManualPolizaMovimientosModalComponent } from './components/conciliacion-manual/conciliacion-manual-poliza-movimientos-modal.component';
import { BankSeccionNumeradaComponent } from './shared/components/bank-seccion-numerada/bank-seccion-numerada.component';
import { BankPdfDropzoneComponent }     from './shared/components/bank-pdf-dropzone/bank-pdf-dropzone.component';

@NgModule({
  declarations: [
    BanksComponent,
    ImportModalComponent,
    OcrModalComponent,
    MovementEditModalComponent,
    ReportPanelComponent,
    RulesPanelComponent,
    DuplicatesModalComponent,
    SaldoInicialModalComponent,
    BancoConfigModalComponent,
    AdminOpsPanelComponent,
    ErpModalComponent,
    CobroPanelComponent,
    BulkReclasifyModalComponent,
    BankDashboardCarouselComponent,
    BankIndicadoresPanelComponent,
    BankCobranzaPanelComponent,
    BankCortePanelComponent,
    TransferenciasCajaPanelComponent,
    FichaPendientePanelComponent,
    NetpayPanelComponent,
    NetpayReportePanelComponent,
    ShopifyReportePanelComponent,
    NetpayRecordatorioComponent,
    ConciliacionRealPanelComponent,
    ConciliacionManualComponent,
    ConciliacionManualTablaComponent,
    ConciliacionManualCruceDetalleComponent,
    ConciliacionManualDiferenciaModalComponent,
    ConciliacionManualVincularModalComponent,
    ConciliacionManualPolizaMovimientosModalComponent,
    BankSeccionNumeradaComponent,
    BankPdfDropzoneComponent,
  ],
  imports: [
    CommonModule,
    ReactiveFormsModule,
    FormsModule,
    DragDropModule,
    SharedModule,
    LucideDynamicIcon,
    BaseChartDirective, // gráfico de tendencia del panel de Cortes (2026-10-22)
    RouterModule.forChild([
      { path: '', component: BanksComponent },
      // Ruta hermana de pantalla completa — change conciliacion-manual-fase-c
      // (2026-12-16, design.md "Frontend/Routing"). Resultante: /banks/conciliacion-manual.
      { path: 'conciliacion-manual', component: ConciliacionManualComponent },
    ]),
  ],
  providers: [
    // Solo los íconos del rediseño de botones de netpay-reporte-panel.component — NO es
    // la homologación completa de íconos de Bancos (esa quedó pausada por alcance/riesgo,
    // ver memoria del proyecto), es un agregado puntual y acotado.
    provideLucideIcons(
      LucideRefreshCw,
      LucideFileSpreadsheet,
      LucideLandmark,
      LucideUndo2,
      LucideEyeOff,
      LucideEye,
    ),
    provideCharts(withDefaultRegisterables()),
  ],
})
export class BanksModule {}
