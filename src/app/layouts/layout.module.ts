import { NgModule }        from '@angular/core';
import { CommonModule }    from '@angular/common';
import { RouterModule }    from '@angular/router';
import {
  LucideDynamicIcon,
  provideLucideIcons,
  LucideLandmark,
  LucideCamera,
  LucideLayoutDashboard,
  LucideFiles,
  LucideDownload,
  LucideUpload,
  LucideListTree,
  LucideLayers,
  LucideFileInput,
  LucideHandCoins,
  LucideArrowLeftRight,
  LucidePercent,
  LucideCalendarRange,
  LucideReceiptText,
  LucideBarChart3,
  LucideLock,
  LucideUsers,
  LucideBuilding2,
  LucideSettings,
  LucideActivity,
  LucideFileSearch,
  LucideLogOut,
  LucideChevronDown,
  LucideChevronRight,
  LucidePanelLeft,
  LucidePanelLeftClose,
  LucideBell,
  LucideCreditCard,
  LucideShoppingCart,
} from '@lucide/angular';
import { SharedModule } from '../shared/shared.module';
import { SidebarComponent } from './sidebar/sidebar.component';
import { NotificationBellComponent } from './notification-bell/notification-bell.component';
import { AvisoCredencialesSatComponent } from './aviso-credenciales-sat/aviso-credenciales-sat.component';

@NgModule({
  declarations: [SidebarComponent, NotificationBellComponent, AvisoCredencialesSatComponent],
  // SharedModule: trae SpaceSwitcherComponent (app-space-switcher), usado en
  // sidebar.component.html desde sistema-lealtad — mismo switcher que usa
  // LealtadShellComponent (que ya importa SharedModule por su cuenta).
  imports:      [CommonModule, RouterModule, LucideDynamicIcon, SharedModule],
  providers:    [provideLucideIcons(
    LucideLandmark,
    LucideCamera,
    LucideLayoutDashboard,
    LucideFiles,
    LucideDownload,
    LucideUpload,
    LucideListTree,
    LucideLayers,
    LucideFileInput,
    LucideHandCoins,
    LucideArrowLeftRight,
    LucidePercent,
    LucideCalendarRange,
    LucideReceiptText,
    LucideBarChart3,
    LucideLock,
    LucideUsers,
    LucideBuilding2,
    LucideSettings,
    LucideActivity,
    LucideFileSearch,
    LucideLogOut,
    LucideChevronDown,
    LucideChevronRight,
    LucidePanelLeft,
    LucidePanelLeftClose,
    LucideBell,
    // sistema-lealtad — SpaceSwitcherComponent (SharedModule) renderiza la
    // entrada "Lealtad" del dropdown en este shell; LayoutModule es eager y
    // se fusiona al injector raíz, así que necesita su propio ícono acá
    // (LealtadModule, lazy, ya trae LucideCreditCard en el suyo).
    LucideCreditCard,
    // solicitud-cobro-numo-shopify (PR3): ítem "Cobros Numo-Shopify" del sidebar
    // (sidebar.component.ts) — @lucide/angular exige registrar cada ícono explícito
    // vía provideLucideIcons(), no hay resolución dinámica por nombre de string.
    LucideShoppingCart,
  )],
  exports:      [SidebarComponent, NotificationBellComponent, AvisoCredencialesSatComponent],
})
export class LayoutModule {}
