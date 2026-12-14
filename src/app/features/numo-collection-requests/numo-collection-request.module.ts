import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { SharedModule } from '../../shared/shared.module';

import { NumoCollectionRequestComponent } from './numo-collection-request.component';
import { NumoCollectionRequestListComponent } from './components/list/numo-collection-request-list.component';
import { NumoCandidatesPanelComponent } from './components/candidates-panel/numo-candidates-panel.component';
import { NumoCollectionRequestCreateDialogComponent } from './components/create-dialog/numo-collection-request-create-dialog.component';
import { NumoCollectionRequestAddCxcDialogComponent } from './components/add-cxc-dialog/numo-collection-request-add-cxc-dialog.component';

@NgModule({
  declarations: [
    NumoCollectionRequestComponent,
    NumoCollectionRequestListComponent,
    NumoCandidatesPanelComponent,
    NumoCollectionRequestCreateDialogComponent,
    NumoCollectionRequestAddCxcDialogComponent,
  ],
  imports: [
    CommonModule,
    FormsModule,
    SharedModule,
    RouterModule.forChild([{ path: '', component: NumoCollectionRequestComponent }]),
  ],
})
export class NumoCollectionRequestModule {}
