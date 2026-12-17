import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { of, throwError } from 'rxjs';

import { TransferenciasCajaPanelComponent } from './transferencias-caja-panel.component';
import { BankService } from '../../../../core/services/bank.service';
import { AuthService } from '../../../../core/services/auth.service';
import { FichaEfectivoTransferenciaBandeja } from '../../../../core/models/ficha-efectivo-transferencia.model';
import { DateRangePopoverComponent } from '../../../../shared/components/date-range-popover/date-range-popover.component';

const BANDEJA_VACIA: FichaEfectivoTransferenciaBandeja = { pendientes: [] };

function fakePendiente(id: string) {
  return {
    match: {
      _id: id, fichaEfectivoId: `ficha-${id}`, bancoIndex: 0,
      folio: 11001, anio: 2026, sucursal: 'CEDIS', centroCostoId: 1,
      banco: 'BBVA', numeroCuenta: '1234567890', importe: 1500, fechaFin: '2026-09-01',
      estatusMatch: 'pendiente' as const,
      createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-09-01T00:00:00Z',
    },
    candidatos: [[{ _id: 'mov-1', banco: 'BBVA', fecha: '2026-09-01T00:00:00Z', concepto: null, deposito: 1500, categoria: 'Depósito en efectivo', numeroAutorizacion: null }]],
  };
}

describe('TransferenciasCajaPanelComponent — bandeja de Fichas de efectivo (TestBed, Chrome real vía Karma)', () => {
  let bankServiceSpy: jasmine.SpyObj<BankService>;
  let authServiceSpy: jasmine.SpyObj<AuthService>;
  let component: TransferenciasCajaPanelComponent;
  let fixture: import('@angular/core/testing').ComponentFixture<TransferenciasCajaPanelComponent>;

  beforeEach(async () => {
    bankServiceSpy = jasmine.createSpyObj<BankService>('BankService', [
      'getFichasEfectivoTransferenciasBandeja', 'confirmarFichaEfectivoTransferenciaMatch',
      'sincronizarFichasEfectivoTransferenciasManual', 'descartarFichaEfectivoTransferenciaManual',
    ]);
    authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['hasPermission']);
    authServiceSpy.hasPermission.and.returnValue(true);

    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule],
      declarations: [TransferenciasCajaPanelComponent, DateRangePopoverComponent],
      providers: [
        { provide: BankService, useValue: bankServiceSpy },
        { provide: AuthService, useValue: authServiceSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TransferenciasCajaPanelComponent);
    component = fixture.componentInstance;
  });

  it('no carga la bandeja hasta que visible pase a true', () => {
    fixture.detectChanges();
    expect(bankServiceSpy.getFichasEfectivoTransferenciasBandeja).not.toHaveBeenCalled();
  });

  it('carga la bandeja cuando visible pasa a true', () => {
    bankServiceSpy.getFichasEfectivoTransferenciasBandeja.and.returnValue(of(BANDEJA_VACIA));

    component.visible = true;
    component.ngOnChanges({ visible: { currentValue: true, previousValue: false, firstChange: true, isFirstChange: () => true } });

    expect(bankServiceSpy.getFichasEfectivoTransferenciasBandeja).toHaveBeenCalled();
    expect(component.bandeja).toEqual(BANDEJA_VACIA);
    expect(component.loading).toBe(false);
  });

  it('reabrir el panel (visible false→true de nuevo) recarga la bandeja, no queda cacheada de la primera apertura', () => {
    bankServiceSpy.getFichasEfectivoTransferenciasBandeja.and.returnValues(of(BANDEJA_VACIA), of({ pendientes: [fakePendiente('t-1')] }));

    component.visible = true;
    component.ngOnChanges({ visible: { currentValue: true, previousValue: false, firstChange: true, isFirstChange: () => true } });
    expect(component.bandeja).toEqual(BANDEJA_VACIA);

    // Se cierra y se vuelve a abrir en la MISMA sesión (sin recargar el navegador) — ej.
    // después de confirmar un match nuevo que ahora sí debería aparecer en la bandeja.
    component.visible = false;
    component.ngOnChanges({ visible: { currentValue: false, previousValue: true, firstChange: false, isFirstChange: () => false } });
    component.visible = true;
    component.ngOnChanges({ visible: { currentValue: true, previousValue: false, firstChange: false, isFirstChange: () => false } });

    expect(bankServiceSpy.getFichasEfectivoTransferenciasBandeja).toHaveBeenCalledTimes(2);
    expect(component.bandeja!.pendientes.length).toBe(1);
  });

  it('error al cargar: setea error y apaga loading', () => {
    bankServiceSpy.getFichasEfectivoTransferenciasBandeja.and.returnValue(throwError(() => ({ error: { error: 'ERP no configurado' } })));

    component.visible = true;
    component.ngOnChanges({ visible: { currentValue: true, previousValue: false, firstChange: true, isFirstChange: () => true } });

    expect(component.error).toBe('ERP no configurado');
    expect(component.loading).toBe(false);
  });

  it('confirmar con éxito: quita ese match de pendientes, no toca los demás', () => {
    const item1 = fakePendiente('t-1');
    const item2 = fakePendiente('t-2');
    component.bandeja = { pendientes: [item1, item2] };
    bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch.and.returnValue(of({ movimiento: undefined as any }));

    component.confirmar(item1, item1.candidatos[0]);

    expect(bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch).toHaveBeenCalledWith('t-1', 'mov-1');
    expect(component.confirmandoId).toBeNull();
    expect(component.bandeja!.pendientes).toEqual([item2]);
  });

  it('confirmar con error de negocio: muestra el mensaje y deja el item en la lista', () => {
    const item1 = fakePendiente('t-1');
    component.bandeja = { pendientes: [item1] };
    bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch.and.returnValue(
      throwError(() => ({ error: { error: 'El movimiento ya tiene un ID ERP vinculado' } })),
    );

    component.confirmar(item1, item1.candidatos[0]);

    expect(component.confirmError).toBe('El movimiento ya tiene un ID ERP vinculado');
    expect(component.bandeja!.pendientes).toEqual([item1]);
  });

  it('no permite confirmar 2 veces en simultáneo (ya hay una confirmación en curso)', () => {
    const item1 = fakePendiente('t-1');
    component.confirmandoId = 't-1';
    bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch.and.returnValue(of({ movimiento: undefined as any }));

    component.confirmar(item1, item1.candidatos[0]);

    expect(bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch).not.toHaveBeenCalled();
  });

  it('sincronizarManual: con éxito guarda el resultado y recarga la bandeja', () => {
    bankServiceSpy.sincronizarFichasEfectivoTransferenciasManual.and.returnValue(of({ nuevos: 2 }));
    bankServiceSpy.getFichasEfectivoTransferenciasBandeja.and.returnValue(of(BANDEJA_VACIA));

    component.sincronizarManual();

    expect(bankServiceSpy.sincronizarFichasEfectivoTransferenciasManual).toHaveBeenCalled();
    expect(component.syncResultado).toEqual({ nuevos: 2 });
    expect(component.syncing).toBe(false);
    expect(bankServiceSpy.getFichasEfectivoTransferenciasBandeja).toHaveBeenCalled();
  });

  it('sincronizarManual: no permite 2 veces en simultáneo', () => {
    component.syncing = true;

    component.sincronizarManual();

    expect(bankServiceSpy.sincronizarFichasEfectivoTransferenciasManual).not.toHaveBeenCalled();
  });

  it('pendientesFiltrados: sin filtro devuelve todo tal cual', () => {
    const item1 = fakePendiente('t-1');
    const item2 = fakePendiente('t-2');
    component.bandeja = { pendientes: [item1, item2] };

    expect(component.pendientesFiltrados).toEqual([item1, item2]);
  });

  it('pendientesFiltrados: match PARCIAL por importe (ignora puntos/comas)', () => {
    const item1 = { ...fakePendiente('t-1'), match: { ...fakePendiente('t-1').match, importe: 10000 } };
    const item2 = { ...fakePendiente('t-2'), match: { ...fakePendiente('t-2').match, importe: 1000.50 } };
    const item3 = { ...fakePendiente('t-3'), match: { ...fakePendiente('t-3').match, importe: 250 } };
    component.bandeja = { pendientes: [item1, item2, item3] };

    component.montoFiltro = '100';

    expect(component.pendientesFiltrados.map(p => p.match._id)).toEqual(['t-1', 't-2']);
  });

  it('pendientesFiltrados: acepta el filtro con comas de miles tipeadas por el usuario', () => {
    const item1 = { ...fakePendiente('t-1'), match: { ...fakePendiente('t-1').match, importe: 10000 } };
    component.bandeja = { pendientes: [item1] };

    component.montoFiltro = '10,000';

    expect(component.pendientesFiltrados.length).toBe(1);
  });

  // CORRECCIÓN 2026-09-08 (bug real, heredado de Transferencias entre cajas): "1200.00"
  // tal cual (con decimales) debe matchear un monto de 1200 — antes NO matcheaba porque
  // quitar solo los no-dígitos agregaba ceros de más ("1200.00" -> "120000").
  it('pendientesFiltrados: filtro con decimales explícitos (ej. "1200.00") matchea el monto entero equivalente', () => {
    const item1 = { ...fakePendiente('t-1'), match: { ...fakePendiente('t-1').match, importe: 1200 } };
    component.bandeja = { pendientes: [item1] };

    component.montoFiltro = '1200.00';

    expect(component.pendientesFiltrados.length).toBe(1);
  });

  it('pendientesFiltrados: filtro con decimales NO enteros (ej. "1000.50") matchea exacto', () => {
    const item1 = { ...fakePendiente('t-1'), match: { ...fakePendiente('t-1').match, importe: 1000.50 } };
    const item2 = { ...fakePendiente('t-2'), match: { ...fakePendiente('t-2').match, importe: 1000.75 } };
    component.bandeja = { pendientes: [item1, item2] };

    component.montoFiltro = '1000.50';

    expect(component.pendientesFiltrados.map(p => p.match._id)).toEqual(['t-1']);
  });

  it('pendientesFiltrados: filtro con $ y comas de miles + decimales (formato pegado del pipe currency)', () => {
    const item1 = { ...fakePendiente('t-1'), match: { ...fakePendiente('t-1').match, importe: 10000 } };
    component.bandeja = { pendientes: [item1] };

    component.montoFiltro = '$10,000.00';

    expect(component.pendientesFiltrados.length).toBe(1);
  });

  // Pedido explícito del usuario (heredado de Transferencias entre cajas): filtrar por
  // si el match tiene o no candidato(s). "con" agrupa TANTO 1 candidato como ambiguos
  // (2+) — el criterio es "hay algo que revisar", no una cantidad exacta.
  describe('pendientesFiltrados: filtro por candidato(s)', () => {
    function itemConNCandidatos(id: string, n: number) {
      const item = fakePendiente(id);
      item.candidatos = Array.from({ length: n }, (_, i) => [
        { _id: `mov-${id}-${i}`, banco: 'BBVA', fecha: '2026-09-01T00:00:00Z', concepto: null, deposito: 1500, categoria: 'Depósito en efectivo', numeroAutorizacion: null },
      ]);
      return item;
    }

    it('"todos" (default): no filtra nada', () => {
      const sin = itemConNCandidatos('t-1', 0);
      const uno = itemConNCandidatos('t-2', 1);
      const ambiguo = itemConNCandidatos('t-3', 3);
      component.bandeja = { pendientes: [sin, uno, ambiguo] };

      expect(component.pendientesFiltrados.length).toBe(3);
    });

    it('"con": incluye 1 candidato Y ambiguos (2+), excluye 0', () => {
      const sin = itemConNCandidatos('t-1', 0);
      const uno = itemConNCandidatos('t-2', 1);
      const ambiguo = itemConNCandidatos('t-3', 3);
      component.bandeja = { pendientes: [sin, uno, ambiguo] };

      component.candidatoFiltro = 'con';

      expect(component.pendientesFiltrados.map(p => p.match._id)).toEqual(['t-2', 't-3']);
    });

    it('"sin": incluye SOLO los de 0 candidatos', () => {
      const sin = itemConNCandidatos('t-1', 0);
      const uno = itemConNCandidatos('t-2', 1);
      const ambiguo = itemConNCandidatos('t-3', 3);
      component.bandeja = { pendientes: [sin, uno, ambiguo] };

      component.candidatoFiltro = 'sin';

      expect(component.pendientesFiltrados.map(p => p.match._id)).toEqual(['t-1']);
    });

    it('se combina con el buscador por importe (ambos filtros a la vez)', () => {
      const item1 = { ...itemConNCandidatos('t-1', 1), match: { ...fakePendiente('t-1').match, importe: 10000 } };
      const item2 = { ...itemConNCandidatos('t-2', 0), match: { ...fakePendiente('t-2').match, importe: 10000 } };
      component.bandeja = { pendientes: [item1, item2] };

      component.montoFiltro = '10000';
      component.candidatoFiltro = 'con';

      expect(component.pendientesFiltrados.map(p => p.match._id)).toEqual(['t-1']);
    });
  });

  // Pedido explícito del usuario (heredado de Transferencias entre cajas): filtrar por
  // rango de fecha (ahora fechaFin de la ficha, antes fechaRecepcion de Kore) — la
  // bandeja acumula fichas viejas sin nada accionable y cuesta encontrar las recientes.
  describe('pendientesFiltrados: filtro por rango de fecha (fechaFin)', () => {
    function itemConFecha(id: string, fechaFin: string) {
      const item = fakePendiente(id);
      return { ...item, match: { ...item.match, fechaFin } };
    }

    it('sin rango elegido: no filtra nada', () => {
      const item1 = itemConFecha('t-1', '2026-09-01');
      const item2 = itemConFecha('t-2', '2026-09-05');
      component.bandeja = { pendientes: [item1, item2] };

      expect(component.pendientesFiltrados.length).toBe(2);
    });

    it('con fechaDesde y fechaHasta: incluye solo lo que cae dentro del rango (inclusive)', () => {
      const item1 = itemConFecha('t-1', '2026-08-30');
      const item2 = itemConFecha('t-2', '2026-09-01');
      const item3 = itemConFecha('t-3', '2026-09-05');
      const item4 = itemConFecha('t-4', '2026-09-10');
      component.bandeja = { pendientes: [item1, item2, item3, item4] };

      component.filtroFechaDesde = '2026-09-01';
      component.filtroFechaHasta = '2026-09-05';

      expect(component.pendientesFiltrados.map(p => p.match._id)).toEqual(['t-2', 't-3']);
    });

    it('solo fechaDesde (sin fechaHasta): incluye todo desde esa fecha en adelante', () => {
      const item1 = itemConFecha('t-1', '2026-08-30');
      const item2 = itemConFecha('t-2', '2026-09-05');
      component.bandeja = { pendientes: [item1, item2] };

      component.filtroFechaDesde = '2026-09-01';

      expect(component.pendientesFiltrados.map(p => p.match._id)).toEqual(['t-2']);
    });

    it('match sin fechaFin: se excluye si hay un rango elegido', () => {
      const item1 = { ...fakePendiente('t-1'), match: { ...fakePendiente('t-1').match, fechaFin: null as any } };
      component.bandeja = { pendientes: [item1] };

      component.filtroFechaDesde = '2026-09-01';

      expect(component.pendientesFiltrados.length).toBe(0);
    });

    it('se combina con el buscador por importe y el filtro de candidatos', () => {
      const item1 = { ...itemConFecha('t-1', '2026-09-05'), match: { ...itemConFecha('t-1', '2026-09-05').match, importe: 10000 } };
      const item2 = { ...itemConFecha('t-2', '2026-08-01'), match: { ...itemConFecha('t-2', '2026-08-01').match, importe: 10000 } };
      component.bandeja = { pendientes: [item1, item2] };

      component.montoFiltro = '10000';
      component.filtroFechaDesde = '2026-09-01';
      component.filtroFechaHasta = '2026-09-30';

      expect(component.pendientesFiltrados.map(p => p.match._id)).toEqual(['t-1']);
    });
  });

  // Descarte MANUAL (heredado de Transferencias entre cajas): para matches "Sin
  // candidatos" que el contador sabe que ya fueron identificados por otra vía. NUNCA
  // vincula BankMovement/erpLinks — solo confirmarFichaEfectivoTransferenciaMatch hace eso.
  describe('descartarManual() — descarte manual de "Sin candidatos"', () => {
    it('pideConfirmacionDescarte(): false por defecto para cualquier match', () => {
      expect(component.pideConfirmacionDescarte('t-1')).toBe(false);
    });

    it('togglePedirConfirmacionDescarte(): alterna mostrar/ocultar la confirmación inline', () => {
      component.togglePedirConfirmacionDescarte('t-1');
      expect(component.pideConfirmacionDescarte('t-1')).toBe(true);

      component.togglePedirConfirmacionDescarte('t-1');
      expect(component.pideConfirmacionDescarte('t-1')).toBe(false);
    });

    it('con éxito: quita el match de pendientes y limpia el estado de confirmación', () => {
      const item1 = fakePendiente('t-1');
      const item2 = fakePendiente('t-2');
      component.bandeja = { pendientes: [item1, item2] };
      component.togglePedirConfirmacionDescarte('t-1');
      bankServiceSpy.descartarFichaEfectivoTransferenciaManual.and.returnValue(of({ ok: true }));

      component.descartarManual(item1);

      expect(bankServiceSpy.descartarFichaEfectivoTransferenciaManual).toHaveBeenCalledWith('t-1');
      expect(component.descartandoId).toBeNull();
      expect(component.bandeja!.pendientes).toEqual([item2]);
      expect(component.pideConfirmacionDescarte('t-1')).toBe(false);
    });

    it('con error de negocio: muestra el mensaje y deja el item en la lista', () => {
      const item1 = fakePendiente('t-1');
      component.bandeja = { pendientes: [item1] };
      bankServiceSpy.descartarFichaEfectivoTransferenciaManual.and.returnValue(
        throwError(() => ({ error: { error: 'Este match ya tiene candidato(s) para revisar' } })),
      );

      component.descartarManual(item1);

      expect(component.descartarError).toBe('Este match ya tiene candidato(s) para revisar');
      expect(component.bandeja!.pendientes).toEqual([item1]);
    });

    it('no permite descartar 2 veces en simultáneo (ya hay una en curso)', () => {
      const item1 = fakePendiente('t-1');
      component.descartandoId = 't-1';
      bankServiceSpy.descartarFichaEfectivoTransferenciaManual.and.returnValue(of({ ok: true }));

      component.descartarManual(item1);

      expect(bankServiceSpy.descartarFichaEfectivoTransferenciaManual).not.toHaveBeenCalled();
    });
  });

  it('confirmar con éxito: si la respuesta trae el movimiento, muestra el prompt de ficha/comprobante', () => {
    const item1 = fakePendiente('t-1');
    component.bandeja = { pendientes: [item1] };
    const movimientoActualizado = { _id: 'mov-1', banco: 'BBVA', status: 'identificado' } as any;
    bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch.and.returnValue(
      of({ movimiento: movimientoActualizado }),
    );

    component.confirmar(item1, item1.candidatos[0]);

    expect(component.postConfirmPrompt).toEqual({ movimiento: movimientoActualizado });
  });

  it('confirmar con éxito pero sin movimiento en la respuesta: no muestra el prompt', () => {
    const item1 = fakePendiente('t-1');
    component.bandeja = { pendientes: [item1] };
    bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch.and.returnValue(of({ movimiento: undefined as any }));

    component.confirmar(item1, item1.candidatos[0]);

    expect(component.postConfirmPrompt).toBeNull();
  });

  it('cargarFichaAhora(): emite abrirFicha con el movimiento y cierra el prompt', () => {
    const movimiento = { _id: 'mov-1' } as any;
    component.postConfirmPrompt = { movimiento };
    const spy = spyOn(component.abrirFicha, 'emit');

    component.cargarFichaAhora();

    expect(spy).toHaveBeenCalledWith(movimiento);
    expect(component.postConfirmPrompt).toBeNull();
  });

  it('descartarPrompt(): cierra el prompt SIN emitir abrirFicha', () => {
    component.postConfirmPrompt = { movimiento: { _id: 'mov-1' } as any };
    const spy = spyOn(component.abrirFicha, 'emit');

    component.descartarPrompt();

    expect(spy).not.toHaveBeenCalled();
    expect(component.postConfirmPrompt).toBeNull();
  });

  // CORRECCIÓN 2026-09-08 (heredado de Transferencias entre cajas): mostrar SIEMPRE
  // expandidos los candidatos ambiguos (2+ empates en monto) hacía crecer la tarjeta sin
  // límite y desplazaba el resto de la bandeja. Ahora colapsan por defecto y exigen
  // elegir UNA opción (radio) antes de poder confirmar.
  describe('ambigüedad (2+ candidatos empatados) — colapsado por defecto, exige elegir uno', () => {
    it('estaExpandido(): false por defecto para cualquier match', () => {
      expect(component.estaExpandido('t-1')).toBe(false);
    });

    it('toggleExpandido(): alterna expandido/colapsado', () => {
      component.toggleExpandido('t-1');
      expect(component.estaExpandido('t-1')).toBe(true);

      component.toggleExpandido('t-1');
      expect(component.estaExpandido('t-1')).toBe(false);
    });

    it('seleccionActiva(): null hasta que se elija una opción', () => {
      expect(component.seleccionActiva('t-1')).toBeNull();

      component.seleccionar('t-1', 1);

      expect(component.seleccionActiva('t-1')).toBe(1);
    });

    it('confirmarSeleccionActiva(): sin selección, no hace nada', () => {
      const item = fakePendiente('t-1');
      item.candidatos = [item.candidatos[0], item.candidatos[0]];

      component.confirmarSeleccionActiva(item);

      expect(bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch).not.toHaveBeenCalled();
    });

    it('confirmarSeleccionActiva(): con selección, confirma el grupo elegido (no necesariamente el primero)', () => {
      const grupoA = [{ _id: 'mov-a', banco: 'BBVA', fecha: '2026-09-01T00:00:00Z', concepto: null, deposito: 1200, categoria: 'Depósito en efectivo', numeroAutorizacion: null }];
      const grupoB = [{ _id: 'mov-b', banco: 'Azteca', fecha: '2026-09-02T00:00:00Z', concepto: null, deposito: 1200, categoria: 'Depósito en efectivo', numeroAutorizacion: '778899' }];
      const item = { ...fakePendiente('t-1'), candidatos: [grupoA, grupoB] };
      bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch.and.returnValue(of({ movimiento: undefined as any }));

      component.seleccionar('t-1', 1);
      component.confirmarSeleccionActiva(item);

      expect(bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch).toHaveBeenCalledWith('t-1', 'mov-b');
    });

    it('confirmar() con éxito limpia el estado de expandido/selección de ese match', () => {
      const item = fakePendiente('t-1');
      component.bandeja = { pendientes: [item] };
      component.toggleExpandido('t-1');
      component.seleccionar('t-1', 0);
      bankServiceSpy.confirmarFichaEfectivoTransferenciaMatch.and.returnValue(of({ movimiento: undefined as any }));

      component.confirmar(item, item.candidatos[0]);

      expect(component.estaExpandido('t-1')).toBe(false);
      expect(component.seleccionActiva('t-1')).toBeNull();
    });
  });

  it('sincronizarManual: con error muestra el mensaje', () => {
    bankServiceSpy.sincronizarFichasEfectivoTransferenciasManual.and.returnValue(
      throwError(() => ({ error: { error: 'Ya hay una sincronización manual en curso.' } })),
    );

    component.sincronizarManual();

    expect(component.syncError).toBe('Ya hay una sincronización manual en curso.');
    expect(component.syncing).toBe(false);
  });
});
