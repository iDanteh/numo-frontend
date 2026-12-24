import { TestBed, ComponentFixture, fakeAsync, tick } from '@angular/core/testing';
import { ElementRef, NO_ERRORS_SCHEMA } from '@angular/core';
import { RouterModule, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { TarjetasListComponent } from './tarjetas-list.component';
import { LoyaltyService } from '../../../core/services/loyalty.service';
import { AuthService } from '../../../core/services/auth.service';
import { SocketService, LealtadClienteKoreActualizadoEvent } from '../../../core/services/socket.service';
import { LoyaltyCardListResult, LoyaltyPagoComisionesResult } from '../../../core/models/loyalty.model';

// Notificación en vivo (2026-11-17, bug real: la lista no se refrescaba sola cuando el webhook de
// clientes de Kore activaba/desactivaba una tarjeta) — mismo patrón de stub que
// tarjeta-detail.component.spec.ts#crearSocketSpy (objeto plano, no jasmine.createSpyObj:
// `lealtadClienteKoreActualizado$` es una propiedad `readonly`, no un método espiable).
function crearSocketSpy() {
  const lealtadClienteKoreActualizado$ = new Subject<LealtadClienteKoreActualizadoEvent>();
  return { lealtadClienteKoreActualizado$ };
}

/**
 * RED (PR6, task 6.2-6.3) — la UI real (búsqueda, filtros, tabla) no existe
 * todavía, el placeholder de PR5 solo tiene un <p> estático.
 */
const FIXTURE: LoyaltyCardListResult = {
  cards: [
    { id: '1', telefono: '5512345678', nombre: 'Juan Pérez', nivel: 'Bronce', saldoPuntos: 0, activa: true },
    { id: '2', telefono: '5598765432', nombre: 'Ana López', nivel: 'Plata', saldoPuntos: 340.5, activa: false },
  ],
  total: 2, page: 1, limit: 20, pages: 1,
};

// Origen (2026-10-27): una tarjeta creada por el webhook de catálogo de clientes de Kore, misma
// forma que persiste loyalty-kore-cliente.service.js (backend).
const FIXTURE_CON_ORIGEN: LoyaltyCardListResult = {
  cards: [
    { id: '1', telefono: '5512345678', nombre: 'Juan Pérez', nivel: 'Bronce', saldoPuntos: 0, activa: true, createdById: 'kore-webhook', createdByNombre: 'Kore (webhook catálogo)' },
    { id: '2', telefono: '5598765432', nombre: 'Ana López', nivel: 'Plata', saldoPuntos: 340.5, activa: false, createdById: 'user-1', createdByNombre: 'Alguien' },
  ],
  total: 2, page: 1, limit: 20, pages: 1,
};

describe('TarjetasListComponent — template real (TestBed)', () => {
  let fixture: ComponentFixture<TarjetasListComponent>;
  let loyalty: jasmine.SpyObj<LoyaltyService>;

  beforeEach(async () => {
    // Persistencia de filtros (2026-12-24): STORAGE_KEY es una constante de clase (static),
    // compartida entre tests -- sin esto, un test que persiste filtros contamina al siguiente.
    localStorage.clear();
    loyalty = jasmine.createSpyObj<LoyaltyService>('LoyaltyService', ['listar', 'listarNivelesKore']);
    loyalty.listar.and.returnValue(of(FIXTURE));
    // Catálogo real de niveles Kore (2026-11-17) — reemplaza el filtro hardcodeado
    // Bronce/Plata/Oro, ver tarjetas-list.component.ts#_cargarNivelesCatalogo().
    loyalty.listarNivelesKore.and.returnValue(of([]));
    const authStub = { hasPermission: () => true };

    await TestBed.configureTestingModule({
      imports: [RouterModule.forRoot([])],
      declarations: [TarjetasListComponent],
      providers: [
        { provide: LoyaltyService, useValue: loyalty },
        { provide: AuthService, useValue: authStub },
        { provide: SocketService, useValue: crearSocketSpy() },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(TarjetasListComponent);
  });

  it('renders the loaded cards in the table (phone, nombre, nivel, saldo)', () => {
    expect(() => fixture.detectChanges()).not.toThrow();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('5512345678');
    expect(text).toContain('Juan Pérez');
    expect(text).toContain('Ana López');
  });

  // Rename de terminología UI (2026-11-23, pedido explícito del usuario): "Nivel" → "Categoría"
  // en el texto visible del encabezado de la tabla y del filtro — los identificadores internos
  // (sortBy 'nivel', nivelFiltro, LoyaltyNivel, etc.) no cambian, ver tarjetas-list.component.html.
  it('muestra "Categoría" (no "Nivel") como encabezado de la tabla y como opción por defecto del filtro', () => {
    fixture.detectChanges();

    const headers: HTMLElement[] = fixture.nativeElement.querySelectorAll('.tl-th-sortable');
    const headerNivel = headers[2];
    expect(headerNivel.textContent).toContain('Categoría');
    expect(headerNivel.textContent).not.toContain('Nivel');

    const nivelSelect: HTMLSelectElement = fixture.nativeElement.querySelector('.tl-filter-select');
    expect(nivelSelect.options[0].textContent).toBe('Todas las categorías');
  });

  it('shows "+ Nueva tarjeta" only when loyalty:tarjetas:crear is granted', () => {
    const authNoPerm = TestBed.inject(AuthService) as any;
    authNoPerm.hasPermission = () => false;
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).not.toContain('Nueva tarjeta');
  });

  it('click en un header ordenable dispara una nueva consulta con sort/sortDir reales (compilador real, no solo lógica)', () => {
    fixture.detectChanges();
    loyalty.listar.calls.reset();

    const headers: HTMLElement[] = fixture.nativeElement.querySelectorAll('.tl-th-sortable');
    expect(headers.length).toBe(6); // Teléfono, Nombre, Nivel, Saldo, Estatus, Creada
    headers[3].click(); // Saldo
    fixture.detectChanges();

    expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ sort: 'saldo', sortDir: 'ASC' }));
    const arrows = fixture.nativeElement.querySelectorAll('.tl-sort-arrow--active');
    expect(arrows.length).toBe(1);
  });

  it('click en el header "Creada" ordena por createdAt (compilador real)', () => {
    fixture.detectChanges();
    loyalty.listar.calls.reset();

    const headers: HTMLElement[] = fixture.nativeElement.querySelectorAll('.tl-th-sortable');
    headers[5].click(); // Creada
    fixture.detectChanges();

    expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ sort: 'creado', sortDir: 'ASC' }));
  });

  it('muestra el origen (Kore/Numo) como subtítulo bajo el nombre, en toda fila (compilador real)', () => {
    loyalty.listar.and.returnValue(of(FIXTURE_CON_ORIGEN));
    fixture.detectChanges();

    const origenes: HTMLElement[] = fixture.nativeElement.querySelectorAll('.tl-origen');
    expect(origenes.length).toBe(2);
    expect(origenes[0].textContent).toContain('Kore (webhook)');
    expect(origenes[1].textContent).toContain('Numo (alta manual / import)');
  });

  it('el filtro de origen se manda a listar() al buscar (compilador real)', () => {
    fixture.detectChanges();
    loyalty.listar.calls.reset();

    fixture.componentInstance.origenFiltro = 'kore';
    fixture.detectChanges();
    const btn: HTMLElement = fixture.nativeElement.querySelector('.tl-filter-btn');
    btn.click();

    expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ origen: 'kore' }));
  });

  it('el filtro de nivel sale del catálogo real de Kore, no de un set fijo (compilador real)', () => {
    loyalty.listarNivelesKore.and.returnValue(of([
      { id: 1, koreId: 'k1', nombre: 'Bronce', porcentaje: 1, color: null, esInicial: true, activo: true },
      { id: 2, koreId: 'k2', nombre: 'Esmeralda', porcentaje: 10, color: null, esInicial: false, activo: true },
    ]));
    fixture.detectChanges();

    expect(loyalty.listarNivelesKore).toHaveBeenCalledWith(true);
    const nivelSelect: HTMLSelectElement = fixture.nativeElement.querySelector('.tl-filter-select');
    const valores = Array.from(nivelSelect.querySelectorAll('option')).map((o: any) => o.value);
    expect(valores).toContain('Esmeralda');
  });

  // Chip de nivel con color real de Kore (2026-11-17) — reemplaza los 3 modificadores CSS fijos
  // (.tl-tier--bronce/plata/oro), que dejaban sin color cualquier nivel nuevo no hardcodeado.
  it('pinta el chip de nivel con el color real de Kore cuando el catálogo lo trae (compilador real)', () => {
    loyalty.listarNivelesKore.and.returnValue(of([
      { id: 1, koreId: 'k1', nombre: 'Bronce', porcentaje: 1, color: '#CD7F32', esInicial: true, activo: true },
      { id: 2, koreId: 'k2', nombre: 'Plata', porcentaje: 2, color: null, esInicial: false, activo: true },
    ]));
    fixture.detectChanges();

    const chips: HTMLElement[] = fixture.nativeElement.querySelectorAll('.tl-tier');
    // FIXTURE.cards[0].nivel === 'Bronce' → color conocido del catálogo
    expect(chips[0].style.background.toLowerCase()).toContain('205, 127, 50'); // #CD7F32
    // FIXTURE.cards[1].nivel === 'Plata' → sin color en catálogo → fallback neutro
    expect(chips[1].style.background.toLowerCase()).toContain('229, 231, 235'); // #e5e7eb
  });

  it('colorDeNivel(): cae al fallback neutro si el nivel no existe en el catálogo', () => {
    fixture.detectChanges();
    expect(fixture.componentInstance.colorDeNivel('NivelInexistente')).toEqual({
      background: '#e5e7eb', color: '#374151',
    });
  });

  it('el botón de limpiar búsqueda solo aparece con texto escrito (compilador real)', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.tl-filter-clear')).toBeNull();

    fixture.componentInstance.search = 'abc';
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.tl-filter-clear')).not.toBeNull();
  });

  // Banda de filtros sticky (2026-12-24) — requiere TestBed real (ViewChild/ciclo de vida de
  // Angular), por eso vive en este describe y no en el de "lógica directa" de más abajo, que
  // instancia el componente a mano y nunca dispara ngAfterViewInit.
  describe('Sticky: ResizeObserver de la banda de filtros (2026-12-24)', () => {
    it('ngAfterViewInit publica --tl-filter-h en el host con el alto real de la banda', () => {
      fixture.detectChanges(); // dispara ngOnInit + ngAfterViewInit

      const alto = fixture.nativeElement.style.getPropertyValue('--tl-filter-h');
      expect(alto).toMatch(/^\d+(\.\d+)?px$/);
    });

    it('ngOnDestroy desconecta el ResizeObserver (no sigue observando tras destruir el componente)', () => {
      fixture.detectChanges();
      const ro = (fixture.componentInstance as any)._filterResizeObserver as ResizeObserver;
      expect(ro).toBeTruthy();
      spyOn(ro, 'disconnect');

      fixture.destroy();

      expect(ro.disconnect).toHaveBeenCalled();
    });

    it('sin ResizeObserver en el entorno (typeof undefined): no rompe la pantalla', () => {
      const original = (window as any).ResizeObserver;
      (window as any).ResizeObserver = undefined;
      try {
        expect(() => fixture.detectChanges()).not.toThrow();
        expect((fixture.componentInstance as any)._filterResizeObserver).toBeUndefined();
      } finally {
        (window as any).ResizeObserver = original;
      }
    });
  });

  describe('Panel de Reportes (2026-10-29)', () => {
    it('arranca cerrado, sin backdrop', () => {
      fixture.detectChanges();
      expect(fixture.componentInstance.showReportesPanel).toBe(false);
      expect(fixture.nativeElement.querySelector('.report-sidebar-backdrop')).toBeNull();
    });

    it('el botón "Reportes" del header abre el panel (compilador real)', () => {
      fixture.detectChanges();
      const btn: HTMLElement = Array.from(fixture.nativeElement.querySelectorAll('.tl-head-actions .btn-ghost'))
        .find((el) => (el as HTMLElement).textContent?.includes('Reportes')) as HTMLElement;
      expect(btn).toBeTruthy();

      btn.click();
      fixture.detectChanges();

      expect(fixture.componentInstance.showReportesPanel).toBe(true);
      expect(fixture.nativeElement.querySelector('.report-sidebar-backdrop')).not.toBeNull();
    });

    it('el backdrop cierra el panel al hacer click', () => {
      fixture.componentInstance.showReportesPanel = true;
      fixture.detectChanges();

      const backdrop: HTMLElement = fixture.nativeElement.querySelector('.report-sidebar-backdrop');
      backdrop.click();
      fixture.detectChanges();

      expect(fixture.componentInstance.showReportesPanel).toBe(false);
    });
  });
});

describe('TarjetasListComponent (lógica directa)', () => {
  let loyalty: jasmine.SpyObj<LoyaltyService>;
  let auth: jasmine.SpyObj<AuthService>;
  let router: jasmine.SpyObj<Router>;
  let socket: ReturnType<typeof crearSocketSpy>;
  let comp: TarjetasListComponent;

  beforeEach(() => {
    localStorage.clear();
    loyalty = jasmine.createSpyObj<LoyaltyService>('LoyaltyService', ['listar', 'listarNivelesKore', 'descargarComprobantePago']);
    loyalty.listar.and.returnValue(of(FIXTURE));
    loyalty.listarNivelesKore.and.returnValue(of([]));
    loyalty.descargarComprobantePago.and.returnValue(of(new Blob(['pdf'], { type: 'application/pdf' })));
    auth = jasmine.createSpyObj<AuthService>('AuthService', ['hasPermission']);
    auth.hasPermission.and.returnValue(true);
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    socket = crearSocketSpy();
    comp = new TarjetasListComponent(
      loyalty, auth, router, socket as unknown as SocketService,
      new ElementRef(document.createElement('div')),
    );
  });

  it('ngOnInit(): loads cards from the service and exposes them', () => {
    comp.ngOnInit();
    expect(comp.cards).toEqual(FIXTURE.cards);
    expect(comp.loading).toBe(false);
  });

  // Bug real 2026-11-17: el webhook de catálogo de clientes de Kore (activar/desactivar/
  // actualizar) nunca refrescaba esta lista — había que recargar la página a mano.
  it('se refresca sola cuando llega lealtad-cliente-kore:actualizado, preservando página/filtros', () => {
    comp.ngOnInit();
    loyalty.listar.calls.reset();
    comp.page = 2;
    comp.nivelFiltro = 'Oro';

    socket.lealtadClienteKoreActualizado$.next({ cardId: 'c1' });

    expect(loyalty.listar).toHaveBeenCalledTimes(1);
    expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ page: 2, nivel: 'Oro' }));
  });

  it('buscar(): resets to page 1 and re-queries with the current filters', () => {
    comp.ngOnInit();
    comp.page = 3;
    comp.search = '5598';
    comp.nivelFiltro = 'Plata';
    comp.buscar();
    expect(comp.page).toBe(1);
    expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({
      search: '5598', nivel: 'Plata', page: 1,
    }));
  });

  describe('colorDeNivel() — color real de Kore en el chip de nivel (2026-11-17)', () => {
    it('usa el color del catálogo como fondo y calcula el texto por contraste (claro → texto oscuro)', () => {
      loyalty.listarNivelesKore.and.returnValue(of([
        { id: 1, koreId: 'k1', nombre: 'Oro', porcentaje: 2.5, color: '#E6DF0A', esInicial: false, activo: true },
      ]));
      comp.ngOnInit();

      expect(comp.colorDeNivel('Oro')).toEqual({ background: '#E6DF0A', color: '#1f2937' });
    });

    it('color oscuro → texto claro', () => {
      loyalty.listarNivelesKore.and.returnValue(of([
        { id: 1, koreId: 'k1', nombre: 'Azul', porcentaje: 1, color: '#1E88E5', esInicial: false, activo: true },
      ]));
      comp.ngOnInit();

      expect(comp.colorDeNivel('Azul')).toEqual({ background: '#1E88E5', color: '#ffffff' });
    });

    it('nivel en catálogo pero sin color (null) → fallback neutro', () => {
      loyalty.listarNivelesKore.and.returnValue(of([
        { id: 1, koreId: 'k1', nombre: 'Bronce', porcentaje: 1, color: null, esInicial: false, activo: true },
      ]));
      comp.ngOnInit();

      expect(comp.colorDeNivel('Bronce')).toEqual({ background: '#e5e7eb', color: '#374151' });
    });

    it('nivel que no existe en el catálogo → fallback neutro, nunca sin estilo', () => {
      comp.ngOnInit();
      expect(comp.colorDeNivel('NivelInexistente')).toEqual({ background: '#e5e7eb', color: '#374151' });
    });
  });

  it('esOrigenKore(): true solo cuando createdById es el actor sintético del webhook', () => {
    expect(comp.esOrigenKore({ createdById: 'kore-webhook' } as any)).toBe(true);
    expect(comp.esOrigenKore({ createdById: 'user-1' } as any)).toBe(false);
    expect(comp.esOrigenKore({ createdById: null } as any)).toBe(false);
    expect(comp.esOrigenKore({} as any)).toBe(false);
  });

  it('canCrear(): reflects loyalty:tarjetas:crear', () => {
    auth.hasPermission.and.callFake((p: string) => p === 'loyalty:tarjetas:crear');
    expect(comp.canCrear()).toBe(true);
    auth.hasPermission.and.returnValue(false);
    expect(comp.canCrear()).toBe(false);
  });

  it('abrirDetalle(): navega a /lealtad/tarjetas/:id', () => {
    comp.abrirDetalle({ id: 7 } as any);
    expect(router.navigate).toHaveBeenCalledWith(['/lealtad/tarjetas', 7]);
  });

  // Limpieza de UI (2026-11-04, el Sistema de Lealtad deja de usar NIP como mecanismo de
  // autenticación de clientes): crear una tarjeta ya NO revela el NIP generado al staff.
  it('onTarjetaCreada(): cierra el modal de creación y recarga la lista, sin revelar el NIP', () => {
    comp.showCreateModal = true;
    comp.onTarjetaCreada({ card: FIXTURE.cards[0], nip: '1234' });
    expect(comp.showCreateModal).toBe(false);
    expect(loyalty.listar).toHaveBeenCalled();
  });

  describe('Búsqueda dinámica (debounce, 2026-10-20)', () => {
    it('onSearchChange(): espera 400ms sin tecla antes de volver a consultar', fakeAsync(() => {
      comp.ngOnInit(); // 1 llamada inicial a listar()
      loyalty.listar.calls.reset();

      comp.search = 'abc';
      comp.onSearchChange();
      tick(399);
      expect(loyalty.listar).not.toHaveBeenCalled();

      tick(1);
      expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ search: 'abc', page: 1 }));
      expect(comp.page).toBe(1);

      comp.ngOnDestroy();
    }));

    it('onSearchChange(): distinctUntilChanged — no repite la consulta si el término no cambió', fakeAsync(() => {
      comp.ngOnInit();
      loyalty.listar.calls.reset();

      comp.search = 'abc';
      comp.onSearchChange();
      tick(400);
      expect(loyalty.listar).toHaveBeenCalledTimes(1);

      comp.onSearchChange(); // mismo valor 'abc'
      tick(400);
      expect(loyalty.listar).toHaveBeenCalledTimes(1);

      comp.ngOnDestroy();
    }));

    it('clearSearch(): limpia y recarga de inmediato, sin esperar el debounce', fakeAsync(() => {
      comp.ngOnInit();
      comp.search = 'abc';
      loyalty.listar.calls.reset();

      comp.clearSearch();

      expect(comp.search).toBe('');
      expect(comp.page).toBe(1);
      expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ search: undefined, page: 1 }));

      // Mismo trade-off ya presente en collection-request.component.ts#clearSearch():
      // el next('') interno es la PRIMERA emisión que ve distinctUntilChanged en este
      // test (nunca se buscó nada antes vía el Subject), así que pasa igual y dispara
      // una 2da recarga 400ms después — redundante pero inofensiva (mismos filtros).
      tick(400);
      expect(loyalty.listar).toHaveBeenCalledTimes(2);

      comp.ngOnDestroy();
    }));

    it('ngOnDestroy(): corta la suscripción del buscador (no recarga después de destruido)', fakeAsync(() => {
      comp.ngOnInit();
      loyalty.listar.calls.reset();
      comp.ngOnDestroy();

      comp.search = 'xyz';
      comp.onSearchChange();
      tick(400);

      expect(loyalty.listar).not.toHaveBeenCalled();
    }));
  });

  describe('ordenarPor() — columnas ordenables (2026-10-20)', () => {
    it('primer click en una columna: ordena ASC y vuelve a página 1', () => {
      comp.ngOnInit();
      comp.page = 3;
      loyalty.listar.calls.reset();

      comp.ordenarPor('saldo');

      expect(comp.sortBy).toBe('saldo');
      expect(comp.sortDir).toBe('ASC');
      expect(comp.page).toBe(1);
      expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ sort: 'saldo', sortDir: 'ASC', page: 1 }));
    });

    it('segundo click en la MISMA columna: alterna a DESC', () => {
      comp.ngOnInit();
      comp.ordenarPor('nombre');
      loyalty.listar.calls.reset();

      comp.ordenarPor('nombre');

      expect(comp.sortDir).toBe('DESC');
      expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ sort: 'nombre', sortDir: 'DESC' }));
    });

    it('click en una columna DISTINTA: reinicia a ASC en la nueva columna', () => {
      comp.ngOnInit();
      comp.ordenarPor('nombre');
      comp.ordenarPor('nombre'); // ahora DESC
      loyalty.listar.calls.reset();

      comp.ordenarPor('nivel');

      expect(comp.sortBy).toBe('nivel');
      expect(comp.sortDir).toBe('ASC');
      expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ sort: 'nivel', sortDir: 'ASC' }));
    });

    it('al cargar sin interacción: ordena por saldo DESC (default pedido por el usuario — más puntos primero)', () => {
      comp.ngOnInit();
      expect(comp.sortBy).toBe('saldo');
      expect(comp.sortDir).toBe('DESC');
      expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ sort: 'saldo', sortDir: 'DESC' }));
    });
  });

  // Persistencia de filtros (2026-12-24, pedido explícito del usuario: filtrar, entrar al
  // detalle de una tarjeta y volver NO debe perder los filtros aplicados).
  describe('Persistencia de filtros en localStorage (2026-12-24)', () => {
    const STORAGE_KEY = 'lealtad-tarjetas-filtros';

    it('restaura los filtros guardados al iniciar, antes de la primera carga', () => {
      // Catálogo con 'Oro' -- desde el fix de revalidación (auditoría 2026-12-24), un
      // nivelFiltro restaurado que no existe en el catálogo real de Kore se limpia solo (ver
      // describe de más abajo); acá se prueba la restauración en sí, no esa revalidación.
      loyalty.listarNivelesKore.and.returnValue(of([
        { id: 1, koreId: 'k1', nombre: 'Oro', porcentaje: 2.5, color: null, esInicial: false, activo: true },
      ]));
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        search: 'ana', nivelFiltro: 'Oro', activaFiltro: 'true', origenFiltro: 'kore',
        sortBy: 'nombre', sortDir: 'ASC', page: 2,
      }));

      comp.ngOnInit();

      expect(comp.search).toBe('ana');
      expect(comp.nivelFiltro).toBe('Oro');
      expect(comp.activaFiltro).toBe('true');
      expect(comp.origenFiltro).toBe('kore');
      expect(comp.sortBy).toBe('nombre');
      expect(comp.sortDir).toBe('ASC');
      expect(comp.page).toBe(2);
      expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({
        search: 'ana', nivel: 'Oro', activa: true, origen: 'kore',
        sort: 'nombre', sortDir: 'ASC', page: 2,
      }));
    });

    it('sin nada guardado: arranca con los valores default de siempre', () => {
      comp.ngOnInit();
      expect(comp.search).toBe('');
      expect(comp.sortBy).toBe('saldo');
      expect(comp.sortDir).toBe('DESC');
      expect(comp.page).toBe(1);
    });

    it('dato corrupto en localStorage: no rompe el flujo, cae a los valores default', () => {
      localStorage.setItem(STORAGE_KEY, '{esto no es JSON válido');

      expect(() => comp.ngOnInit()).not.toThrow();
      expect(comp.search).toBe('');
      expect(comp.page).toBe(1);
      expect(comp.cards).toEqual(FIXTURE.cards);
    });

    it('guarda los filtros en localStorage al buscar/ordenar/paginar', () => {
      comp.ngOnInit();
      comp.search = 'luis';
      comp.nivelFiltro = 'Plata';
      comp.buscar();

      const guardado = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
      expect(guardado).toEqual(jasmine.objectContaining({ search: 'luis', nivelFiltro: 'Plata', page: 1 }));

      comp.ordenarPor('nombre');
      const guardadoTrasOrdenar = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
      expect(guardadoTrasOrdenar).toEqual(jasmine.objectContaining({ sortBy: 'nombre', sortDir: 'ASC' }));
    });

    it('si localStorage lanza (modo privado/cuota), no rompe el flujo', () => {
      spyOn(localStorage, 'setItem').and.throwError('quota exceeded');
      spyOn(localStorage, 'getItem').and.throwError('blocked');

      expect(() => comp.ngOnInit()).not.toThrow();
      expect(comp.cards).toEqual(FIXTURE.cards);
    });

    // CRITICAL (auditoría review-reliability 2026-12-24): una página restaurada de localStorage
    // podía quedar fuera de rango (datos cambiaron desde la última visita) — antes de este fix,
    // cargar() devolvía cards:[] con el footer de paginación oculto (*ngIf="cards.length") y SIN
    // ningún control visible para volver a la página 1; encima cargar() volvía a persistir la
    // página rota en cada llamada, perpetuando el estado entre sesiones.
    it('página restaurada fuera de rango: se corrige sola a la página 1, sin loop infinito', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ page: 99 }));
      loyalty.listar.and.returnValues(
        of({ cards: [], total: 2, page: 99, limit: 20, pages: 1 }), // 1er intento: página vacía
        of(FIXTURE), // reintento con page=1: sí hay resultados
      );

      comp.ngOnInit();

      expect(comp.page).toBe(1);
      expect(comp.cards).toEqual(FIXTURE.cards);
      expect(loyalty.listar).toHaveBeenCalledTimes(2);
      expect(loyalty.listar.calls.argsFor(1)[0]).toEqual(jasmine.objectContaining({ page: 1 }));
      // Se persiste la página ya corregida, no la rota -- sin esto, la próxima visita repite el bug.
      const guardado = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
      expect(guardado.page).toBe(1);
    });

    it('filtro genuinamente sin resultados en página 1: no reintenta en loop (reintentoPorPaginaFueraDeRango corta la recursión)', () => {
      loyalty.listar.and.returnValue(of({ cards: [], total: 0, page: 1, limit: 20, pages: 1 }));

      comp.ngOnInit();

      expect(comp.page).toBe(1);
      expect(comp.cards).toEqual([]);
      expect(loyalty.listar).toHaveBeenCalledTimes(1); // page ya era 1 -- la guarda "page > 1" nunca dispara
    });

    it('page no entero restaurado (ej. 2.5) no se aplica -- Number.isInteger evita colarse un valor inválido', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ page: 2.5 }));
      comp.ngOnInit();
      expect(comp.page).toBe(1);
    });

    it('sortBy restaurado con un valor que ya no es una columna válida: cae al default, nunca se manda a listar()', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ sortBy: 'columna-vieja-eliminada' }));
      comp.ngOnInit();
      expect(comp.sortBy).toBe('saldo'); // default de la clase, nunca sobreescrito por un valor inválido
      expect(loyalty.listar).toHaveBeenCalledWith(jasmine.objectContaining({ sort: 'saldo' }));
    });

    // nivelFiltro llega de localStorage ANTES de que el catálogo real de Kore (async) resuelva --
    // si el valor guardado ya no existe ahí (nivel renombrado/desactivado), el <select> queda sin
    // ninguna opción marcada mientras la consulta real sigue filtrando por el valor obsoleto.
    it('nivelFiltro restaurado que ya NO existe en el catálogo real de Kore: se limpia solo cuando el catálogo llega', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ nivelFiltro: 'NivelViejoEliminado' }));
      loyalty.listarNivelesKore.and.returnValue(of([
        { id: 1, koreId: 'k1', nombre: 'Bronce', porcentaje: 1, color: null, esInicial: true, activo: true },
      ]));

      comp.ngOnInit();

      expect(comp.nivelFiltro).toBe('');
      expect(loyalty.listar).toHaveBeenCalledTimes(2); // carga inicial (con el valor viejo) + recarga tras limpiar
      expect(loyalty.listar.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ nivel: undefined }));
      const guardado = JSON.parse(localStorage.getItem(STORAGE_KEY) as string);
      expect(guardado.nivelFiltro).toBe('');
    });

    it('nivelFiltro restaurado que SÍ existe en el catálogo real: se conserva, sin recarga de más', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ nivelFiltro: 'Bronce' }));
      loyalty.listarNivelesKore.and.returnValue(of([
        { id: 1, koreId: 'k1', nombre: 'Bronce', porcentaje: 1, color: null, esInicial: true, activo: true },
      ]));

      comp.ngOnInit();

      expect(comp.nivelFiltro).toBe('Bronce');
      expect(loyalty.listar).toHaveBeenCalledTimes(1); // solo la carga inicial, sin recarga extra
    });
  });

  // 2026-12-24 — revisión review-reliability: esta lógica no tenía ningún test, pese a construir
  // el mensaje visible al cajero y cubrir un bug real ya corregido (descarga silenciosa del
  // comprobante, ver comentario del método).
  describe('onPagoComisionesRegistrado()', () => {
    function resultadoFixture(overrides: Partial<LoyaltyPagoComisionesResult> = {}): LoyaltyPagoComisionesResult {
      return {
        movimientoPuntos: null,
        movimientoEfectivo: { id: 42, cardId: '1' } as any,
        movimientoRetiroPuntos: null,
        puntosRetirados: 0,
        remanentePuntosNoRecuperado: 0,
        saldoPuntos: 100,
        ...overrides,
      };
    }

    beforeEach(() => {
      spyOn(URL, 'createObjectURL').and.returnValue('blob:fake-comprobante');
      spyOn(URL, 'revokeObjectURL');
    });

    it('remanente > 0: arma el aviso informativo con el monto exacto', () => {
      comp.ngOnInit();
      comp.onPagoComisionesRegistrado(resultadoFixture({ remanentePuntosNoRecuperado: 15 }));

      expect(comp.avisoPuntosNoRecuperados).toContain('15');
      expect(comp.avisoPuntosNoRecuperados).toContain('La comisión se pagó de todas formas');
    });

    it('remanente en 0: no deja ningún aviso', () => {
      comp.ngOnInit();
      comp.onPagoComisionesRegistrado(resultadoFixture({ remanentePuntosNoRecuperado: 0 }));

      expect(comp.avisoPuntosNoRecuperados).toBe('');
    });

    it('cierra el modal, recarga la lista, y descarga el comprobante del movimiento de efectivo', () => {
      comp.ngOnInit();
      comp.showPagoComisionesModal = true;
      loyalty.listar.calls.reset();

      comp.onPagoComisionesRegistrado(resultadoFixture());

      expect(comp.showPagoComisionesModal).toBe(false);
      expect(loyalty.listar).toHaveBeenCalled();
      expect(loyalty.descargarComprobantePago).toHaveBeenCalledWith('1', 42);
      expect(comp.errorComprobanteComision).toBe('');
    });

    // Bug real 2026-12-04 ya corregido (ver comentario del método): antes esta falla quedaba
    // completamente en silencio porque el modal (y su `takeUntil`) ya se habían destruido.
    it('si la descarga del comprobante falla, avisa al usuario en vez de quedar en silencio', () => {
      loyalty.descargarComprobantePago.and.returnValue(
        throwError(() => ({ error: { error: 'Kore no respondió' } })),
      );
      comp.ngOnInit();

      comp.onPagoComisionesRegistrado(resultadoFixture());

      expect(comp.errorComprobanteComision).toContain('Kore no respondió');
      expect(comp.errorComprobanteComision).toContain('reimprimirlo desde el historial');
    });
  });
});
