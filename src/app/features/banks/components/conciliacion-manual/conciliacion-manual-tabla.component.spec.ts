import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';

import { ConciliacionManualTablaComponent } from './conciliacion-manual-tabla.component';
import { ConciliacionManualCruceDetalleComponent } from './conciliacion-manual-cruce-detalle.component';
import { LineaConCruce } from '../../../../core/models/conciliacion-manual.model';

const LINEA_CON_POLIZA: LineaConCruce = {
  idx: 0, resultado: 'registrado', fecha: '2026-10-02', concepto: 'PAGO E0', deposito: 1234.56,
  movimientos: [{
    movementId: 'mov-1',
    cxcs: [{
      serie: 'E0', folioExterno: '260700017', folioFiscal: '19D73BD8-...',
      polizas: [{ polizaId: 348, polizaNumero: 802, folioContpaq: 802 }],
    }],
  }],
};

const LINEA_SIN_POLIZA: LineaConCruce = {
  idx: 1, resultado: 'ambiguo', fecha: '2026-10-03', concepto: 'PAGO AMBIGUO', deposito: 999,
  movimientos: [{
    movementId: 'mov-2',
    cxcs: [{ serie: 'B0', folioExterno: '260801108', folioFiscal: null, polizas: [] }],
  }],
};

const LINEA_FALTA_SIN_MOVIMIENTOS: LineaConCruce = {
  idx: 2, resultado: 'falta', fecha: '2026-10-04', concepto: 'SOLO BANCO', deposito: 50,
  movimientos: [],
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
      imports: [CommonModule],
      declarations: [ConciliacionManualTablaComponent, ConciliacionManualCruceDetalleComponent],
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
});
