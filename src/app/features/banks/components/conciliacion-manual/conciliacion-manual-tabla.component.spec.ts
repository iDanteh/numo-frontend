import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { ConciliacionManualTablaComponent } from './conciliacion-manual-tabla.component';
import { ConciliacionManualCruceDetalleComponent } from './conciliacion-manual-cruce-detalle.component';
import { ConciliacionManualDiferenciaModalComponent } from './conciliacion-manual-diferencia-modal.component';
import { LineaConCruce } from '../../../../core/models/conciliacion-manual.model';

const LINEA_CON_POLIZA: LineaConCruce = {
  idx: 0, resultado: 'registrado', fecha: '2026-10-02', concepto: 'PAGO E0', deposito: 1234.56, retiro: null, diferencia: null,
  movimientos: [{
    movementId: 'mov-1',
    folioNumo: 'NM-000123',
    ficha: null,
    fichaEfectivoLinks: [],
    saldoErp: null,
    justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null,
    cxcs: [{
      erpId: 'CXC-1', serie: 'E0', folioExterno: '260700017', folioFiscal: '19D73BD8-...',
      polizas: [{ polizaId: 348, polizaNumero: 802, folioContpaq: { folio: 802, tipo: 'contado' } }],
    }],
  }],
};

const LINEA_SIN_POLIZA: LineaConCruce = {
  idx: 1, resultado: 'ambiguo', fecha: '2026-10-03', concepto: 'PAGO AMBIGUO', deposito: 999, retiro: null, diferencia: null,
  movimientos: [{
    movementId: 'mov-2',
    folioNumo: 'NM-000456',
    ficha: null,
    fichaEfectivoLinks: [],
    saldoErp: null,
    justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null,
    cxcs: [{ erpId: 'CXC-2', serie: 'B0', folioExterno: '260801108', folioFiscal: null, polizas: [] }],
  }],
};

const LINEA_FALTA_SIN_MOVIMIENTOS: LineaConCruce = {
  idx: 2, resultado: 'falta', fecha: '2026-10-04', concepto: 'SOLO BANCO', deposito: 50, retiro: null, diferencia: null,
  movimientos: [],
};

const LINEA_CON_RETIRO: LineaConCruce = {
  idx: 3, resultado: 'conciliado', fecha: '2026-10-05', concepto: 'RETIRO SUCURSAL', deposito: null, retiro: 777.5, diferencia: null,
  movimientos: [],
};

const LINEA_CON_FICHA: LineaConCruce = {
  idx: 4, resultado: 'registrado', fecha: '2026-10-06', concepto: 'DEPOSITO EFECTIVO', deposito: 500, retiro: null, diferencia: null,
  movimientos: [{
    movementId: 'mov-3', folioNumo: 'NM-000789', ficha: 'F-0042', fichaEfectivoLinks: [], saldoErp: null,
    justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null, cxcs: [],
  }],
};

const LINEA_DIFERENCIA: LineaConCruce = {
  idx: 5, resultado: 'diferencia', fecha: '2026-10-07', concepto: 'DEPOSITO EN EFECTIVO | Ref. 297530', deposito: 35149.50, retiro: null, diferencia: 25.5,
  movimientos: [{
    movementId: 'mov-4', folioNumo: 'NM-000999', ficha: null, fichaEfectivoLinks: [], saldoErp: 35124.00,
    justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null, cxcs: [],
  }],
};

const LINEA_CON_FICHA_EFECTIVO: LineaConCruce = {
  idx: 6, resultado: 'registrado', fecha: '2026-11-01', concepto: 'DEPOSITO EN EFECTIVO | Ref. 301314', deposito: 5667.96, retiro: null, diferencia: 0.5,
  movimientos: [{
    movementId: 'mov-5',
    folioNumo: '056252',
    ficha: null,
    fichaEfectivoLinks: [{ fichaEfectivoId: 'FE-1', folio: 1234, anio: 2026, sucursal: 'CEDIS', importe: 5667.46 }],
    saldoErp: 5667.46,
    justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null,
    cxcs: [],
  }],
};

const LINEA_RETIRO_SIN_VINCULO: LineaConCruce = {
  idx: 7, resultado: 'conciliado', fecha: '2026-12-01', concepto: 'RETIRO SIN FICHA', deposito: null, retiro: 500, diferencia: null,
  movimientos: [{
    movementId: 'mov-6', folioNumo: 'NM-001100', ficha: null, fichaEfectivoLinks: [], saldoErp: null,
    justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null, cxcs: [],
  }],
};

const LINEA_RETIRO_JUSTIFICADO: LineaConCruce = {
  idx: 8, resultado: 'conciliado', fecha: '2026-12-02', concepto: 'RETIRO JUSTIFICADO', deposito: null, retiro: 300, diferencia: null,
  movimientos: [{
    movementId: 'mov-7', folioNumo: 'NM-001200', ficha: null, fichaEfectivoLinks: [], saldoErp: null,
    justificacionManual: 'Corresponde al cheque #1234', justificacionManualNombre: 'Ana', justificacionManualAt: '2026-12-22T10:00:00.000Z',
    cxcs: [],
  }],
};

describe('ConciliacionManualTablaComponent (TestBed, Chrome real vía Karma)', () => {
  function crear(lineas: LineaConCruce[]) {
    const fixture = TestBed.createComponent(ConciliacionManualTablaComponent);
    fixture.componentInstance.lineas = lineas;
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule],
      declarations: [
        ConciliacionManualTablaComponent,
        ConciliacionManualCruceDetalleComponent,
        ConciliacionManualDiferenciaModalComponent,
      ],
    }).compileComponents();
  });

  it('sin líneas: muestra el estado vacío, sin tabla', () => {
    const fixture = crear([]);
    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).toContain('Sin líneas para esta corrida');
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
  });

  it('resultadoLabel: traduce el código de `resultado` a etiqueta legible', () => {
    const fixture = crear([]);
    expect(fixture.componentInstance.resultadoLabel('registrado')).toBe('Registrado');
    expect(fixture.componentInstance.resultadoLabel('fuera_mes')).toBe('Fuera de mes');
  });

  // Badge de "Diferencia" bifurcado por signo (erp-cuadre.util.js#erpDiferencia:
  // montoBanco - saldoErp) -- positivo (banco > ERP) rojo de siempre, negativo
  // (banco < ERP) ámbar como clase PROPIA, no alias de 'ambiguo'.
  describe('claseBadgeResultado', () => {
    it('diferencia > 0 (banco > ERP): clase roja de siempre', () => {
      const fixture = crear([]);
      expect(fixture.componentInstance.claseBadgeResultado({ ...LINEA_DIFERENCIA, diferencia: 25.5 }))
        .toBe('cmt-badge--diferencia');
    });

    it('diferencia < 0 (banco < ERP): clase ámbar propia, distinta de "ambiguo"', () => {
      const fixture = crear([]);
      expect(fixture.componentInstance.claseBadgeResultado({ ...LINEA_DIFERENCIA, diferencia: -25.5 }))
        .toBe('cmt-badge--diferencia-ambar');
    });

    it('diferencia null/undefined/0 con resultado "diferencia": fallback defensivo a la clase roja', () => {
      const fixture = crear([]);
      expect(fixture.componentInstance.claseBadgeResultado({ ...LINEA_DIFERENCIA, diferencia: null }))
        .toBe('cmt-badge--diferencia');
      expect(fixture.componentInstance.claseBadgeResultado({ ...LINEA_DIFERENCIA, diferencia: undefined as any }))
        .toBe('cmt-badge--diferencia');
      expect(fixture.componentInstance.claseBadgeResultado({ ...LINEA_DIFERENCIA, diferencia: 0 }))
        .toBe('cmt-badge--diferencia');
    });

    it('resultado distinto de "diferencia": comportamiento sin cambios (clase por resultado)', () => {
      const fixture = crear([]);
      expect(fixture.componentInstance.claseBadgeResultado(LINEA_SIN_POLIZA)).toBe('cmt-badge--ambiguo');
      expect(fixture.componentInstance.claseBadgeResultado(LINEA_CON_POLIZA)).toBe('cmt-badge--registrado');
    });
  });

  it('totalCxcs: suma los cxcs de todos los movimientos de la línea', () => {
    const fixture = crear([]);
    expect(fixture.componentInstance.totalCxcs(LINEA_CON_POLIZA)).toBe(1);
    expect(fixture.componentInstance.totalCxcs(LINEA_FALTA_SIN_MOVIMIENTOS)).toBe(0);
  });

  it('línea con póliza encontrada: una fila por línea, oculta el detalle hasta expandir', () => {
    const fixture = crear([LINEA_CON_POLIZA]);
    const filas = fixture.nativeElement.querySelectorAll('tr.cmt-fila');
    expect(filas.length).toBe(1);
    expect(fixture.nativeElement.querySelector('app-conciliacion-manual-cruce-detalle')).toBeNull();

    (filas[0] as HTMLElement).click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-conciliacion-manual-cruce-detalle')).not.toBeNull();
    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).toContain('Contabilizada en póliza N° 802');
  });

  it('línea con polizas: [] -> al expandir muestra "Sin póliza encontrada" dentro del detalle', () => {
    const fixture = crear([LINEA_SIN_POLIZA]);
    const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
    fila.click();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).toContain('Sin póliza encontrada');
  });

  it('línea falta/fuera_mes sin movimientos: al expandir muestra el aviso de "sin CxC que cruzar"', () => {
    const fixture = crear([LINEA_FALTA_SIN_MOVIMIENTOS]);
    const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
    fila.click();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).toContain('no matcheó ningún movimiento en Numo');
  });

  it('columna Retiro: muestra el monto de retiro de la línea, junto al de Depósito', () => {
    const fixture = crear([LINEA_CON_RETIRO]);
    const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
    expect(fila.querySelector('.cmt-retiro')?.textContent?.trim()).toBe('777.50');
    expect(fila.querySelector('.cmt-deposito')?.textContent?.trim()).toBe('');
  });

  it('movimiento identificado con ficha (sin CxC): al expandir muestra la ficha, no "Sin CxC vinculadas"', () => {
    const fixture = crear([LINEA_CON_FICHA]);
    const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
    fila.click();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).toContain('Identificado con ficha F-0042');
    expect(texto).not.toContain('Sin CxC vinculadas');
  });

  it('movimiento identificado con Ficha de efectivo (sin CxC): al expandir muestra la ficha, no "Sin CxC vinculadas" (Caso real 2026-12-22, Ref. 301314)', () => {
    const fixture = crear([LINEA_CON_FICHA_EFECTIVO]);
    const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
    fila.click();
    fixture.detectChanges();

    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).toContain('Identificado con Ficha de efectivo');
    expect(texto).toContain('1234/2026');
    expect(texto).toContain('CEDIS');
    expect(texto).not.toContain('Sin CxC vinculadas');
  });

  // Justificación manual (pedido explícito del usuario, 2026-12-22): único punto de
  // escritura de esta vista, acotado a retiros sin CxC/ficha/fichaEfectivoLinks.
  describe('justificación manual (retiros sin CxC/ficha)', () => {
    it('depósito (no retiro) sin vínculo: sigue mostrando "Sin CxC vinculadas.", sin textarea', () => {
      const fixture = crear([LINEA_DIFERENCIA]);
      const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
      fila.click();
      fixture.detectChanges();

      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('Sin CxC vinculadas.');
      expect(fixture.nativeElement.querySelector('.cmt-justificacion-textarea')).toBeNull();
    });

    it('retiro sin CxC/ficha y sin justificación todavía: muestra el textarea, Guardar deshabilitado hasta escribir', () => {
      const fixture = crear([LINEA_RETIRO_SIN_VINCULO]);
      const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
      fila.click();
      fixture.detectChanges();

      const textarea = fixture.nativeElement.querySelector('.cmt-justificacion-textarea') as HTMLTextAreaElement;
      expect(textarea).not.toBeNull();
      const guardarBtn = fixture.nativeElement.querySelector('.cmt-justificacion-btn--primario') as HTMLButtonElement;
      expect(guardarBtn.disabled).toBe(true);

      textarea.value = 'Corresponde al cheque #1234';
      textarea.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(guardarBtn.disabled).toBe(false);
    });

    it('al Guardar, emite guardarJustificacion con el movimiento y la nota escrita', () => {
      const fixture = crear([LINEA_RETIRO_SIN_VINCULO]);
      let emitido: { movimiento: { movementId: string }; nota: string } | null = null;
      fixture.componentInstance.guardarJustificacion.subscribe((ev) => { emitido = ev; });

      const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
      fila.click();
      fixture.detectChanges();

      const textarea = fixture.nativeElement.querySelector('.cmt-justificacion-textarea') as HTMLTextAreaElement;
      textarea.value = '  Corresponde al cheque #1234  ';
      textarea.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      (fixture.nativeElement.querySelector('.cmt-justificacion-btn--primario') as HTMLButtonElement).click();

      expect(emitido).not.toBeNull();
      expect(emitido!.movimiento.movementId).toBe('mov-6');
      expect(emitido!.nota).toBe('Corresponde al cheque #1234');
    });

    it('retiro con justificación ya guardada: muestra la nota y Editar/Eliminar, no el textarea', () => {
      const fixture = crear([LINEA_RETIRO_JUSTIFICADO]);
      const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
      fila.click();
      fixture.detectChanges();

      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('Corresponde al cheque #1234');
      expect(texto).toContain('Ana');
      expect(fixture.nativeElement.querySelector('.cmt-justificacion-textarea')).toBeNull();
      expect(fixture.nativeElement.querySelector('.cmt-justificacion-btn--peligro')).not.toBeNull();
    });

    it('al Eliminar, emite eliminarJustificacion con el movimiento', () => {
      const fixture = crear([LINEA_RETIRO_JUSTIFICADO]);
      let emitido: { movementId: string } | null = null;
      fixture.componentInstance.eliminarJustificacion.subscribe((mov) => { emitido = mov; });

      const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
      fila.click();
      fixture.detectChanges();

      (fixture.nativeElement.querySelector('.cmt-justificacion-btn--peligro') as HTMLButtonElement).click();

      expect(emitido).not.toBeNull();
      expect(emitido!.movementId).toBe('mov-7');
    });

    it('al Editar, reabre el textarea con la nota actual; Cancelar vuelve a la vista de solo lectura', () => {
      const fixture = crear([LINEA_RETIRO_JUSTIFICADO]);
      const fila = fixture.nativeElement.querySelector('tr.cmt-fila') as HTMLElement;
      fila.click();
      fixture.detectChanges();

      const editarBtn = Array.from(fixture.nativeElement.querySelectorAll('.cmt-justificacion-btn'))
        .find((b) => (b as HTMLElement).textContent?.trim() === 'Editar') as HTMLButtonElement;
      editarBtn.click();
      fixture.detectChanges();

      const textarea = fixture.nativeElement.querySelector('.cmt-justificacion-textarea') as HTMLTextAreaElement;
      expect(textarea).not.toBeNull();
      expect(textarea.value).toBe('Corresponde al cheque #1234');

      const cancelarBtn = Array.from(fixture.nativeElement.querySelectorAll('.cmt-justificacion-btn'))
        .find((b) => (b as HTMLElement).textContent?.trim() === 'Cancelar') as HTMLButtonElement;
      cancelarBtn.click();
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.cmt-justificacion-textarea')).toBeNull();
      expect((fixture.nativeElement.textContent || '')).toContain('Corresponde al cheque #1234');
    });
  });

  describe('columna Folio NUMO', () => {
    it('muestra el folioNumo de cada movimiento de la línea', () => {
      const fixture = crear([LINEA_CON_POLIZA]);
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('NM-000123');
    });

    it('movimiento sin folioNumo: muestra un placeholder, no "null"', () => {
      const fixture = crear([LINEA_SIN_POLIZA].map((l) => ({
        ...l, movimientos: l.movimientos.map((m) => ({ ...m, folioNumo: null })),
      })));
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).not.toContain('null');
      expect(texto).toContain('—');
    });

    it('no existe ya el filtro de búsqueda por Folio NUMO', () => {
      const fixture = crear([LINEA_CON_POLIZA]);
      expect(fixture.nativeElement.querySelector('input[type="text"]')).toBeNull();
      expect((fixture.componentInstance as any).filtroFolioNumo).toBeUndefined();
    });
  });

  describe('modal de detalle de diferencia', () => {
    it('línea en "diferencia": el folio NUMO es clickeable y abre el modal con el detalle', () => {
      const fixture = crear([LINEA_DIFERENCIA]);
      const folio = fixture.nativeElement.querySelector('.cmt-folio-numo-item--clickable') as HTMLElement;
      expect(folio).not.toBeNull();

      folio.click();
      fixture.detectChanges();

      expect(fixture.componentInstance.diferenciaAbierta).toEqual({
        linea: LINEA_DIFERENCIA, movimiento: LINEA_DIFERENCIA.movimientos[0],
      });
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('35,149.50');
      expect(texto).toContain('35,124.00');
      expect(texto).toContain('25.50');
    });

    it('línea que NO está en "diferencia" pero SÍ tiene folio NUMO: también es clickeable y abre el modal', () => {
      const fixture = crear([LINEA_CON_POLIZA]);
      const folio = fixture.nativeElement.querySelector('.cmt-folio-numo-item--clickable') as HTMLElement;
      expect(folio).not.toBeNull();

      folio.click();
      fixture.detectChanges();

      expect(fixture.componentInstance.diferenciaAbierta).toEqual({
        linea: LINEA_CON_POLIZA, movimiento: LINEA_CON_POLIZA.movimientos[0],
      });
      expect(fixture.nativeElement.querySelector('app-conciliacion-manual-diferencia-modal')).not.toBeNull();
    });

    it('movimiento sin folio NUMO: no es clickeable y no abre nada', () => {
      const fixture = crear([{
        ...LINEA_SIN_POLIZA, movimientos: LINEA_SIN_POLIZA.movimientos.map((m) => ({ ...m, folioNumo: null })),
      }]);
      expect(fixture.nativeElement.querySelector('.cmt-folio-numo-item--clickable')).toBeNull();

      const folio = fixture.nativeElement.querySelector('.cmt-folio-numo-item') as HTMLElement;
      folio.click();
      fixture.detectChanges();

      expect(fixture.componentInstance.diferenciaAbierta).toBeNull();
      expect(fixture.nativeElement.querySelector('app-conciliacion-manual-diferencia-modal')).toBeNull();
    });

    it('clic en el folio NUMO no expande/colapsa la fila (stopPropagation)', () => {
      const fixture = crear([LINEA_DIFERENCIA]);
      const folio = fixture.nativeElement.querySelector('.cmt-folio-numo-item--clickable') as HTMLElement;

      folio.click();
      fixture.detectChanges();

      expect(fixture.componentInstance.isExpanded(LINEA_DIFERENCIA.idx)).toBe(false);
    });

    it('cerrar el modal limpia diferenciaAbierta', () => {
      // OnPush: abrirDiferencia()/cerrarDiferencia() se disparan vía clicks reales (y el
      // `(cerrar)` output del modal), no por llamada directa al método -- igual que en
      // producción, solo un evento despachado por Angular marca la vista como dirty.
      const fixture = crear([LINEA_DIFERENCIA]);
      (fixture.nativeElement.querySelector('.cmt-folio-numo-item--clickable') as HTMLElement).click();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-conciliacion-manual-diferencia-modal')).not.toBeNull();

      (fixture.nativeElement.querySelector('.cmdm-cerrar') as HTMLElement).click();
      fixture.detectChanges();

      expect(fixture.componentInstance.diferenciaAbierta).toBeNull();
      expect(fixture.nativeElement.querySelector('app-conciliacion-manual-diferencia-modal')).toBeNull();
    });
  });

  describe('ngOnChanges: reset de estado de inspección al cambiar de corrida', () => {
    it('reasignar `lineas` cierra el panel lateral abierto de la corrida anterior', () => {
      const fixture = crear([LINEA_CON_POLIZA]);
      fixture.componentInstance.setModoInspeccion('panel');
      fixture.componentInstance.abrirPanel(LINEA_CON_POLIZA);
      fixture.detectChanges();
      expect(fixture.componentInstance.panelAbierto).toEqual(LINEA_CON_POLIZA);

      fixture.componentInstance.lineas = [LINEA_SIN_POLIZA];
      fixture.componentInstance.ngOnChanges({ lineas: {} as any });
      fixture.detectChanges();

      expect(fixture.componentInstance.panelAbierto).toBeNull();
    });

    it('reasignar `lineas` cierra el modal de diferencia abierto de la corrida anterior', () => {
      const fixture = crear([LINEA_DIFERENCIA]);
      fixture.componentInstance.abrirDiferencia(LINEA_DIFERENCIA, LINEA_DIFERENCIA.movimientos[0]);
      fixture.detectChanges();
      expect(fixture.componentInstance.diferenciaAbierta).not.toBeNull();

      fixture.componentInstance.lineas = [LINEA_SIN_POLIZA];
      fixture.componentInstance.ngOnChanges({ lineas: {} as any });
      fixture.detectChanges();

      expect(fixture.componentInstance.diferenciaAbierta).toBeNull();
    });

    it('reasignar `lineas` colapsa la fila expandida en modo "en fila"', () => {
      const fixture = crear([LINEA_CON_POLIZA]);
      fixture.componentInstance.toggle(LINEA_CON_POLIZA.idx);
      expect(fixture.componentInstance.isExpanded(LINEA_CON_POLIZA.idx)).toBe(true);

      fixture.componentInstance.lineas = [LINEA_SIN_POLIZA];
      fixture.componentInstance.ngOnChanges({ lineas: {} as any });

      expect(fixture.componentInstance.isExpanded(LINEA_CON_POLIZA.idx)).toBe(false);
    });

    it('un ngOnChanges sin cambios en `lineas` no resetea el panel abierto', () => {
      const fixture = crear([LINEA_CON_POLIZA]);
      fixture.componentInstance.setModoInspeccion('panel');
      fixture.componentInstance.abrirPanel(LINEA_CON_POLIZA);

      fixture.componentInstance.ngOnChanges({});

      expect(fixture.componentInstance.panelAbierto).toEqual(LINEA_CON_POLIZA);
    });
  });

  describe('filtros', () => {
    function filas(fixture: any): HTMLElement[] {
      return Array.from(fixture.nativeElement.querySelectorAll('tr.cmt-fila'));
    }

    // El componente usa OnPush: mutar `busqueda`/`filtroFacturado` directamente en el
    // componentInstance (bypasseando el DOM) nunca marca la vista como dirty, igual que en
    // producción -- así que estos helpers disparan el mismo evento real (input/change) que
    // dispara [(ngModel)] cuando un usuario de verdad escribe o elige una opción.
    function setBusqueda(fixture: any, valor: string): void {
      const input = fixture.nativeElement.querySelector('.cmt-busqueda-inp') as HTMLInputElement;
      input.value = valor;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    }

    function setFiltroFacturado(fixture: any, valor: string): void {
      const select = fixture.nativeElement.querySelector('.cmt-toolbar-fila--secundaria select') as HTMLSelectElement;
      select.value = valor;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }

    it('por defecto (sin filtros) muestra todas las líneas', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      expect(filas(fixture).length).toBe(2);
    });

    it('filtroFacturado = "facturado": solo líneas con al menos un CxC con folioFiscal', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      setFiltroFacturado(fixture, 'facturado');

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).toContain('PAGO E0');
      expect(fixture.nativeElement.textContent).not.toContain('PAGO AMBIGUO');
    });

    it('filtroFacturado = "no_facturado": solo líneas con al menos un CxC sin folioFiscal', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      setFiltroFacturado(fixture, 'no_facturado');

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).toContain('PAGO AMBIGUO');
      expect(fixture.nativeElement.textContent).not.toContain('PAGO E0');
    });

    it('líneas sin movimientos (falta/fuera_mes) se excluyen al filtrar por Facturado/No facturado', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_FALTA_SIN_MOVIMIENTOS]);
      setFiltroFacturado(fixture, 'facturado');

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).not.toContain('SOLO BANCO');
    });

    it('busqueda por importe: substring sobre el valor absoluto de depósito/retiro', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_CON_RETIRO]);
      setBusqueda(fixture, '777.5');

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).toContain('RETIRO SUCURSAL');
      expect(fixture.nativeElement.textContent).not.toContain('PAGO E0');
    });

    it('busqueda por importe: ignora el signo (depósito/retiro negativo también matchea)', () => {
      const fixture = crear([LINEA_CON_POLIZA, { ...LINEA_CON_RETIRO, retiro: -777.5 }]);
      setBusqueda(fixture, '777.5');

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).toContain('RETIRO SUCURSAL');
      expect(fixture.nativeElement.textContent).not.toContain('PAGO E0');
    });

    it('busqueda por folio NUMO: parcial y case-insensitive sobre cualquier movimiento de la línea', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      setBusqueda(fixture, 'nm-000456');

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).toContain('PAGO AMBIGUO');
      expect(fixture.nativeElement.textContent).not.toContain('PAGO E0');
    });

    it('busqueda y filtroFacturado se combinan con AND: una línea debe pasar ambos filtros', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      setFiltroFacturado(fixture, 'no_facturado');
      setBusqueda(fixture, 'NM-000123'); // folio de LINEA_CON_POLIZA (facturada)

      expect(filas(fixture).length).toBe(0);
    });
  });
});
