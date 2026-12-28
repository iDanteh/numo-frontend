import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';

import { ConciliacionManualDiferenciaModalComponent } from './conciliacion-manual-diferencia-modal.component';
import { LineaConCruce, MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';

const LINEA: LineaConCruce = {
  idx: 0, resultado: 'diferencia', fecha: '2026-10-01', concepto: 'DEPOSITO EN EFECTIVO | Ref. 297530',
  deposito: 35149.50, retiro: null, diferencia: 25.5,
  movimientos: [],
};

const MOVIMIENTO: MovimientoConCxcs = {
  movementId: 'mov-1', folioNumo: 'NM-000123', ficha: null, fichaEfectivoLinks: [], saldoErp: 35124.00,
  justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null, cxcs: [],
};

describe('ConciliacionManualDiferenciaModalComponent (TestBed, Chrome real vía Karma)', () => {
  function crear(linea: LineaConCruce, movimiento: MovimientoConCxcs) {
    const fixture = TestBed.createComponent(ConciliacionManualDiferenciaModalComponent);
    fixture.componentInstance.linea = linea;
    fixture.componentInstance.movimiento = movimiento;
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CommonModule],
      declarations: [ConciliacionManualDiferenciaModalComponent],
    }).compileComponents();
  });

  it('muestra fecha, concepto, monto del banco, saldo ERP y diferencia', () => {
    const fixture = crear(LINEA, MOVIMIENTO);
    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).toContain('DEPOSITO EN EFECTIVO');
    expect(texto).toContain('35,149.50');
    expect(texto).toContain('35,124.00');
    expect(texto).toContain('25.50');
    expect(texto).toContain('NM-000123');
  });

  it('montoBanco: usa depósito cuando está presente', () => {
    const fixture = crear(LINEA, MOVIMIENTO);
    expect(fixture.componentInstance.montoBanco).toBe(35149.50);
  });

  it('montoBanco: usa retiro cuando no hay depósito', () => {
    const fixture = crear({ ...LINEA, deposito: null, retiro: 777.5 }, MOVIMIENTO);
    expect(fixture.componentInstance.montoBanco).toBe(777.5);
  });

  it('folio NUMO ausente: muestra un placeholder, no "null"', () => {
    const fixture = crear(LINEA, { ...MOVIMIENTO, folioNumo: null });
    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).not.toContain('null');
  });

  it('clic en el backdrop emite cerrar', () => {
    const fixture = crear(LINEA, MOVIMIENTO);
    let cerrado = false;
    fixture.componentInstance.cerrar.subscribe(() => (cerrado = true));

    (fixture.nativeElement.querySelector('.cmdm-backdrop') as HTMLElement).click();

    expect(cerrado).toBe(true);
  });

  it('clic dentro del modal NO emite cerrar (stopPropagation)', () => {
    const fixture = crear(LINEA, MOVIMIENTO);
    let cerrado = false;
    fixture.componentInstance.cerrar.subscribe(() => (cerrado = true));

    (fixture.nativeElement.querySelector('.cmdm-modal') as HTMLElement).click();

    expect(cerrado).toBe(false);
  });

  describe('badge de comparación (WU3): no afirma "Cuadrado" sin evidencia real', () => {
    it('resultado !== "diferencia" y sin saldoErp real: NO afirma "Cuadrado", muestra estado neutral', () => {
      const linea: LineaConCruce = { ...LINEA, resultado: 'registrado', diferencia: null };
      const movimiento: MovimientoConCxcs = { ...MOVIMIENTO, saldoErp: null };
      const fixture = crear(linea, movimiento);

      expect(fixture.componentInstance.comparacion).toBe('sin_comparacion');
      expect(fixture.componentInstance.cuadrado).toBe(false);
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).not.toContain('Cuadrado');
      expect(texto).toContain('Sin comparación aplicable');
    });

    it('resultado !== "diferencia" pero con saldoErp real e igual al monto del banco: SÍ puede decir "Cuadrado" (evidencia real)', () => {
      const linea: LineaConCruce = { ...LINEA, resultado: 'conciliado', diferencia: null, deposito: 500, retiro: null };
      const movimiento: MovimientoConCxcs = { ...MOVIMIENTO, saldoErp: 500 };
      const fixture = crear(linea, movimiento);

      expect(fixture.componentInstance.comparacion).toBe('cuadrado');
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('Cuadrado');
    });

    it('resultado !== "diferencia" con saldoErp real distinto al monto del banco: "Con diferencia", no "Cuadrado"', () => {
      const linea: LineaConCruce = { ...LINEA, resultado: 'registrado', diferencia: null, deposito: 500, retiro: null };
      const movimiento: MovimientoConCxcs = { ...MOVIMIENTO, saldoErp: 480 };
      const fixture = crear(linea, movimiento);

      expect(fixture.componentInstance.comparacion).toBe('diferencia');
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('Con diferencia');
      expect(texto).not.toContain('Cuadrado');
    });

    it('resultado === "diferencia": sigue usando linea.diferencia como antes', () => {
      const fixture = crear(LINEA, MOVIMIENTO);
      expect(fixture.componentInstance.comparacion).toBe('diferencia');
    });
  });

  it('botón cerrar emite cerrar', () => {
    const fixture = crear(LINEA, MOVIMIENTO);
    let cerrado = false;
    fixture.componentInstance.cerrar.subscribe(() => (cerrado = true));

    (fixture.nativeElement.querySelector('.cmdm-cerrar') as HTMLElement).click();

    expect(cerrado).toBe(true);
  });
});
