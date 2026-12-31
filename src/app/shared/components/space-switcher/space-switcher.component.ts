import {
  Component,
  ElementRef,
  HostListener,
  Injector,
  Input,
  QueryList,
  ViewChild,
  ViewChildren,
  runInInjectionContext,
} from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { TransitionOverlayService } from '../transition-overlay/transition-overlay.service';
import { EspaciosService } from '../../../core/services/espacios.service';
import { SPACES, Space } from '../../config/spaces.config';

/**
 * Dropdown "Espacios de NUMO" — reemplaza el click directo que antes vivía
 * en SidebarComponent.switchToLealtad() / LealtadShellComponent.switchToNumo().
 * Vive en SharedModule (igual que TransitionOverlayComponent) porque lo usan
 * AMBOS shells: SidebarComponent (Numo) con currentSpaceId="numo" y
 * LealtadShellComponent (Lealtad) con currentSpaceId="lealtad".
 *
 * El filtro por permiso vive ACÁ (no en cada shell) a propósito: así ambos
 * shells comparten exactamente la misma lógica de visibilidad en vez de
 * duplicarla (mismo criterio que ADMINISTRACION_NAV compartido).
 */
@Component({
  standalone: false,
  selector: 'app-space-switcher',
  templateUrl: './space-switcher.component.html',
  styleUrls: ['./space-switcher.component.css'],
})
export class SpaceSwitcherComponent {
  /** 'numo' | 'lealtad' — espacio donde vive este switcher. Marca/deshabilita
   *  esa entrada en el menú: no debe poder "cambiarse" a sí mismo. */
  @Input() currentSpaceId = '';

  /** Solo relevante en el shell de Numo (rail colapsable) — Lealtad no tiene
   *  modo colapsado, así que queda en false por default. */
  @Input() collapsed = false;

  @ViewChild('trigger', { static: true }) private readonly triggerRef!: ElementRef<HTMLButtonElement>;
  @ViewChildren('itemBtn') private readonly itemButtons!: QueryList<ElementRef<HTMLButtonElement>>;

  open = false;
  activeIndex = -1;
  panelTop = 0;
  panelLeft = 0;
  panelWidth = 0;

  constructor(
    public readonly auth: AuthService,
    private readonly router: Router,
    private readonly overlay: TransitionOverlayService,
    private readonly elementRef: ElementRef<HTMLElement>,
    private readonly injector: Injector,
    private readonly espacios: EspaciosService,
  ) {}

  /** Mensaje si no se pudo abrir un espacio externo (p. ej. el kiosco no responde). */
  errorEspacio: string | null = null;
  /** Espacio externo que se está abriendo: evita pedir dos pases con doble clic. */
  abriendo: string | null = null;

  /** Espacios visibles para el usuario actual. Filtrado acá (no precalculado
   *  por cada shell) para no duplicar la lógica entre Numo y Lealtad. */
  get visibleSpaces(): Space[] {
    return SPACES.filter(s => !s.permission || this.auth.hasPermission(s.permission));
  }

  /** Espacio donde vive este switcher — fuente única para el trigger grande
   *  (logo/subtítulo), reemplaza el `ngSwitch` hardcodeado que antes repetía
   *  esta misma lógica acá y en el HTML (bug real: la rama 'lealtad' se
   *  había quedado con un ícono/texto genéricos en vez de los de Space). */
  get currentSpace(): Space | undefined {
    return SPACES.find(s => s.id === this.currentSpaceId);
  }

  isCurrent(space: Space): boolean {
    return space.id === this.currentSpaceId;
  }

  /** Fondo resaltado de la fila ACTUAL en el panel (accent del espacio al
   *  20% de opacidad) — vacío para las demás filas, así el CSS de hover
   *  normal sigue controlando su fondo. */
  rowBackground(space: Space): string {
    return this.isCurrent(space) ? this.hexToRgba(space.accent, 0.2) : '';
  }

  /** Color del ícono de check de la fila actual — blanco por default si el
   *  espacio no define uno propio. */
  checkColor(space: Space): string {
    return space.checkColor ?? '#fff';
  }

  private hexToRgba(hex: string, alpha: number): string {
    const normalized = hex.replace('#', '');
    const r = parseInt(normalized.substring(0, 2), 16);
    const g = parseInt(normalized.substring(2, 4), 16);
    const b = parseInt(normalized.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  toggle(): void {
    if (this.open) {
      this.close();
      return;
    }
    const rect = this.triggerRef.nativeElement.getBoundingClientRect();
    // position:fixed a propósito — mismo motivo que .sb__flyout/.nb__panel
    // (ver sus comentarios en sidebar.component.css/notification-bell.component.css):
    // .sb tiene overflow:hidden, así que position:absolute recortaría el panel.
    this.panelTop = rect.bottom + 4;
    this.panelLeft = rect.left;
    this.panelWidth = rect.width;
    this.open = true;
    this.activeIndex = -1;
  }

  close(): void {
    this.open = false;
    this.activeIndex = -1;
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.open) return;
    const target = event.target as Node | null;
    if (target && !this.elementRef.nativeElement.contains(target)) {
      this.close();
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open) this.close();
  }

  onMenuKeydown(event: KeyboardEvent): void {
    const items = this.visibleSpaces;
    if (!items.length) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.activeIndex = (this.activeIndex + 1) % items.length;
      this.focusActive();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.activeIndex = (this.activeIndex - 1 + items.length) % items.length;
      this.focusActive();
    } else if (event.key === 'Enter') {
      const space = items[this.activeIndex];
      if (space) {
        event.preventDefault();
        this.select(space);
      }
    }
  }

  async select(space: Space): Promise<void> {
    if (this.isCurrent(space)) return;
    if (space.pase) {
      await this.abrirExterno(space);
      return;
    }
    this.close();
    if (space.transitionVariant) await this.overlay.play(space.transitionVariant);
    // Bug real (2026-12-31): antes no se revisaba el resultado — si la
    // navegación se cancelaba en silencio (guard que no redirige a ningún
    // lado, chunk lazy que falla al cargar tras un deploy, etc.) la animación
    // ya había terminado y el usuario se quedaba en la página de origen sin
    // ningún aviso. `navigateByUrl` resuelve en `false` cuando se cancela y
    // puede rechazar la promesa si falla al cargar el módulo — ambos casos se
    // tratan igual acá.
    try {
      const navego = await this.router.navigateByUrl(this.resolveRoute(space));
      if (!navego) {
        this.errorEspacio = `No se pudo abrir ${space.nombre ?? space.label}. Intenta de nuevo.`;
        this.toggle(); // vuelve a abrir el menú para mostrar el aviso
      }
    } catch {
      this.errorEspacio = `No se pudo abrir ${space.nombre ?? space.label}. Intenta de nuevo.`;
      this.toggle();
    }
  }

  /**
   * Otra aplicación: NUMO da una url con un pase de un solo uso y el navegador se va a ella. El
   * telón se anima mientras llega el pase y se queda puesto hasta que cambia la página (la otra
   * aplicación abre con el mismo telón), así no se ve NUMO un instante antes de irse.
   */
  private async abrirExterno(space: Space): Promise<void> {
    if (this.abriendo) return;
    this.abriendo = space.id;
    this.errorEspacio = null;
    this.close();
    const telon = space.transitionVariant ? this.overlay.play(space.transitionVariant, { mantener: true }) : Promise.resolve();
    try {
      const [url] = await Promise.all([this.espacios.pase(space.pase!), telon]);
      this.espacios.irA(url);
    } catch {
      this.overlay.cerrar();
      this.errorEspacio = `No se pudo abrir ${space.nombre ?? space.label}. Intenta de nuevo.`;
      this.abriendo = null;
      this.toggle(); // vuelve a abrir el menú para mostrar el aviso
    }
  }

  private resolveRoute(space: Space): string {
    const route = space.route ?? '/';
    return typeof route === 'string'
      ? route
      : runInInjectionContext(this.injector, route);
  }

  private focusActive(): void {
    this.itemButtons?.toArray()[this.activeIndex]?.nativeElement.focus();
  }
}
