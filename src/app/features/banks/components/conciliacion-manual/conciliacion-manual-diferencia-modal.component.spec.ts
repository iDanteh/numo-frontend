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
  justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null,
  identificadoPorFuenteEspecial: false, status: 'identificado', cxcs: [],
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

    it('resultado === "diferencia" con diferencia: 0 REAL (calculada, da exactamente cero): sigue siendo "cuadrado"', () => {
      const linea: LineaConCruce = { ...LINEA, diferencia: 0 };
      const fixture = crear(linea, MOVIMIENTO);

      expect(fixture.componentInstance.comparacion).toBe('cuadrado');
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('Cuadrado');
    });

    it('bug real corregido: resultado === "diferencia" con diferencia: null (sin ningún vínculo, no se pudo calcular) -> "sin_comparacion", NUNCA "Cuadrado"', () => {
      const linea: LineaConCruce = { ...LINEA, diferencia: null };
      const fixture = crear(linea, MOVIMIENTO);

      expect(fixture.componentInstance.comparacion).toBe('sin_comparacion');
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).not.toContain('Cuadrado');
      expect(texto).toContain('Sin comparación aplicable');
      expect(texto).toContain('—');
    });
  });

  // Estatus crudo de Numo (BankMovement.status) -- pedido explícito del coordinador:
  // NO confundir con "Resultado" (Fase A) ni con Fase B/pólizas.
  describe('etiquetaStatus (BankMovement.status, dato crudo distinto de resultado/Fase B)', () => {
    const CASOS_STATUS = [
      ['no_identificado', 'No identificado'],
      ['identificado', 'Identificado'],
      ['otros', 'Otros'],
      ['reclasificado', 'Reclasificado'],
    ] as const;

    for (const [status, etiqueta] of CASOS_STATUS) {
      it(`status "${status}" -> etiqueta "${etiqueta}"`, () => {
        const fixture = crear(LINEA, { ...MOVIMIENTO, status });
        expect(fixture.componentInstance.etiquetaStatus(status)).toBe(etiqueta);
        const texto = (fixture.nativeElement as HTMLElement).textContent || '';
        expect(texto).toContain(etiqueta);
      });
    }

    it('status null -> "N/D", no "null" crudo', () => {
      const fixture = crear(LINEA, { ...MOVIMIENTO, status: null });
      expect(fixture.componentInstance.etiquetaStatus(null)).toBe('N/D');
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('N/D');
      expect(texto).not.toContain('null');
    });
  });

  // Color del badge de estatus (bug real: hoy es texto plano, sin distinguirse visualmente).
  describe('claseStatus (color del badge de Estatus en Numo)', () => {
    const CASOS_CLASE = [
      ['identificado', 'cmdm-status--identificado'],
      ['no_identificado', 'cmdm-status--no-identificado'],
      ['reclasificado', 'cmdm-status--reclasificado'],
      ['otros', 'cmdm-status--otros'],
    ] as const;

    for (const [status, clase] of CASOS_CLASE) {
      it(`status "${status}" -> clase "${clase}" presente en el DOM`, () => {
        const fixture = crear(LINEA, { ...MOVIMIENTO, status });
        expect(fixture.componentInstance.claseStatus(status)).toBe(clase);
        expect(fixture.nativeElement.querySelector(`.${clase}`)).toBeTruthy();
      });
    }

    it('status null -> clase neutra "cmdm-status--nd" (sin alarmar)', () => {
      const fixture = crear(LINEA, { ...MOVIMIENTO, status: null });
      expect(fixture.componentInstance.claseStatus(null)).toBe('cmdm-status--nd');
      expect(fixture.nativeElement.querySelector('.cmdm-status--nd')).toBeTruthy();
    });
  });

  // Ficha de efectivo (bug real: el modal solo revisaba `ficha` legacy, nunca
  // `fichaEfectivoLinks`, el mecanismo nuevo -- un movimiento identificado por Ficha
  // de efectivo mostraba "Sin CxC vinculadas", como si no se hubiera resuelto.
  describe('Sin CxC: ficha legacy vs. Ficha de efectivo vs. genérico', () => {
    it('ficha legacy presente: muestra el texto de ficha legacy (prioridad sobre fichaEfectivoLinks)', () => {
      const movimiento: MovimientoConCxcs = {
        ...MOVIMIENTO, ficha: 'F-123', fichaEfectivoLinks: [{ fichaEfectivoId: 'FE-1', folio: 10, anio: 2026, sucursal: 'CEDIS', importe: 500 }],
      };
      const fixture = crear(LINEA, movimiento);
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('Identificado con ficha F-123');
      expect(texto).not.toContain('Ficha de efectivo');
    });

    it('fichaEfectivoLinks no vacío y ficha null: muestra el texto de Ficha de efectivo, NO "Sin CxC vinculadas"', () => {
      const movimiento: MovimientoConCxcs = {
        ...MOVIMIENTO, ficha: null, fichaEfectivoLinks: [{ fichaEfectivoId: 'FE-1', folio: 10, anio: 2026, sucursal: 'CEDIS', importe: 500 }],
      };
      const fixture = crear(LINEA, movimiento);
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('Identificado con Ficha de efectivo 10/2026');
      expect(texto).toContain('CEDIS');
      expect(texto).toContain('500.00');
      expect(texto).not.toContain('Sin CxC vinculadas a este movimiento.');
    });

    it('fichaEfectivoLinks con campos null: usa "N/D" por campo, no "null" crudo', () => {
      const movimiento: MovimientoConCxcs = {
        ...MOVIMIENTO, ficha: null, fichaEfectivoLinks: [{ fichaEfectivoId: null, folio: null, anio: null, sucursal: null, importe: null }],
      };
      const fixture = crear(LINEA, movimiento);
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('Identificado con Ficha de efectivo N/D/N/D');
      expect(texto).not.toContain('null');
    });

    it('sin ficha ni fichaEfectivoLinks ni cxcs: mensaje genérico "Sin CxC vinculadas"', () => {
      const fixture = crear(LINEA, { ...MOVIMIENTO, ficha: null, fichaEfectivoLinks: [] });
      const texto = (fixture.nativeElement as HTMLElement).textContent || '';
      expect(texto).toContain('Sin CxC vinculadas a este movimiento.');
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
