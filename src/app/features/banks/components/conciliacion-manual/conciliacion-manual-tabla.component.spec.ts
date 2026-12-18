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
    saldoErp: null,
    cxcs: [{
      serie: 'E0', folioExterno: '260700017', folioFiscal: '19D73BD8-...',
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
    saldoErp: null,
    cxcs: [{ serie: 'B0', folioExterno: '260801108', folioFiscal: null, polizas: [] }],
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
  movimientos: [{ movementId: 'mov-3', folioNumo: 'NM-000789', ficha: 'F-0042', saldoErp: null, cxcs: [] }],
};

const LINEA_DIFERENCIA: LineaConCruce = {
  idx: 5, resultado: 'diferencia', fecha: '2026-10-07', concepto: 'DEPOSITO EN EFECTIVO | Ref. 297530', deposito: 35149.50, retiro: null, diferencia: 25.5,
  movimientos: [{ movementId: 'mov-4', folioNumo: 'NM-000999', ficha: null, saldoErp: 35124.00, cxcs: [] }],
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
      const fixture = crear([LINEA_DIFERENCIA]);
      fixture.componentInstance.abrirDiferencia(LINEA_DIFERENCIA, LINEA_DIFERENCIA.movimientos[0]);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-conciliacion-manual-diferencia-modal')).not.toBeNull();

      fixture.componentInstance.cerrarDiferencia();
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

    it('por defecto (sin filtros) muestra todas las líneas', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      expect(filas(fixture).length).toBe(2);
    });

    it('filtroFacturado = "facturado": solo líneas con al menos un CxC con folioFiscal', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      fixture.componentInstance.filtroFacturado = 'facturado';
      fixture.detectChanges();

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).toContain('PAGO E0');
      expect(fixture.nativeElement.textContent).not.toContain('PAGO AMBIGUO');
    });

    it('filtroFacturado = "no_facturado": solo líneas con al menos un CxC sin folioFiscal', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      fixture.componentInstance.filtroFacturado = 'no_facturado';
      fixture.detectChanges();

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).toContain('PAGO AMBIGUO');
      expect(fixture.nativeElement.textContent).not.toContain('PAGO E0');
    });

    it('líneas sin movimientos (falta/fuera_mes) se excluyen al filtrar por Facturado/No facturado', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_FALTA_SIN_MOVIMIENTOS]);
      fixture.componentInstance.filtroFacturado = 'facturado';
      fixture.detectChanges();

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).not.toContain('SOLO BANCO');
    });

    it('busqueda por importe: substring sobre el valor absoluto de depósito/retiro', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_CON_RETIRO]);
      fixture.componentInstance.busqueda = '777.5';
      fixture.detectChanges();

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).toContain('RETIRO SUCURSAL');
      expect(fixture.nativeElement.textContent).not.toContain('PAGO E0');
    });

    it('busqueda por importe: ignora el signo (depósito/retiro negativo también matchea)', () => {
      const fixture = crear([{ ...LINEA_CON_RETIRO, retiro: -777.5 }]);
      fixture.componentInstance.busqueda = '777.5';
      fixture.detectChanges();

      expect(filas(fixture).length).toBe(1);
    });

    it('busqueda por folio NUMO: parcial y case-insensitive sobre cualquier movimiento de la línea', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      fixture.componentInstance.busqueda = 'nm-000456';
      fixture.detectChanges();

      expect(filas(fixture).length).toBe(1);
      expect(fixture.nativeElement.textContent).toContain('PAGO AMBIGUO');
      expect(fixture.nativeElement.textContent).not.toContain('PAGO E0');
    });

    it('busqueda y filtroFacturado se combinan con AND: una línea debe pasar ambos filtros', () => {
      const fixture = crear([LINEA_CON_POLIZA, LINEA_SIN_POLIZA]);
      fixture.componentInstance.filtroFacturado = 'no_facturado';
      fixture.componentInstance.busqueda = 'NM-000123'; // folio de LINEA_CON_POLIZA (facturada)
      fixture.detectChanges();

      expect(filas(fixture).length).toBe(0);
    });
  });
});
