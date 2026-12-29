import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { of, throwError } from 'rxjs';

import { ConciliacionManualVincularModalComponent } from './conciliacion-manual-vincular-modal.component';
import { AuthService } from '../../../../core/services/auth.service';
import { BankService } from '../../../../core/services/bank.service';
import { EntidadActivaService } from '../../../../core/services/entidad-activa.service';
import { MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';
import { CfdiBusquedaResult, ErpCxC, FichaEfectivoCandidata } from '../../../../core/models/bank.model';

// conciliacion-manual-vincular-modal.component.spec.ts — pedido explícito del usuario
// (2026-12-22, "vincular/desvincular CxC/ficha/Ficha de efectivo desde Conciliación
// Manual"). A diferencia del resto de esta vista (solo lectura), este modal SÍ hace HTTP
// real (inyecta BankService directo, ver docstring del componente) — cubre los 3 flujos:
// CxC por serie/folio, ficha simple, Ficha de efectivo. TestBed con render real (no solo
// instanciación directa) para ejercitar el template vía eventos DOM reales.
function movimiento(overrides: Partial<MovimientoConCxcs> = {}): MovimientoConCxcs {
  return {
    movementId: 'mov-1', folioNumo: 'NM-1', ficha: null, fichaEfectivoLinks: [], saldoErp: null,
    justificacionManual: null, justificacionManualNombre: null, justificacionManualAt: null,
    identificadoPorFuenteEspecial: false, status: null,
    cxcs: [], ...overrides,
  };
}

const CFDI: CfdiBusquedaResult = { uuid: 'uuid-1', serie: 'E0', folio: '999', fecha: '2026-12-01', total: 1000 };
const ERP_CXC: ErpCxC = {
  id: 'CXC-nueva', serie: 'E0', folio: '999', serieExterna: 'E0', folioExterno: '999', tipoPago: 'CREDITO',
  subtotal: 862, impuesto: 138, total: 1000, saldoActual: 1000, fechaVencimiento: null, folioFiscal: 'uuid-xyz', origen: 'kore',
};
const FICHA_EFECTIVO: FichaEfectivoCandidata = {
  id: 'FE-1', folio: 10, anio: 2026, sucursal: 'CEDIS', centroCostoId: 7, importe: 500, fechaInicio: '2026-12-01', fechaFin: '2026-12-31', createdAt: '2026-12-01',
};

describe('ConciliacionManualVincularModalComponent', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<ConciliacionManualVincularModalComponent>>;
  let component: ConciliacionManualVincularModalComponent;
  let bankServiceSpy: jasmine.SpyObj<BankService>;
  let authServiceSpy: jasmine.SpyObj<AuthService>;
  let entidadActivaSpy: EntidadActivaService;

  beforeEach(async () => {
    bankServiceSpy = jasmine.createSpyObj<BankService>('BankService', [
      'buscarCfdis', 'resolverCuentaPorSerieFolio', 'vincularCxcPorSerieFolio', 'removeErpId',
      'setFicha', 'deleteFicha', 'buscarFichasEfectivoCandidatas', 'setFichaEfectivoIds', 'removeFichaEfectivoId',
    ]);
    authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['hasPermission']);
    authServiceSpy.hasPermission.and.returnValue(true);
    entidadActivaSpy = { snapshot: { rfc: 'TEST-RFC000000', nombre: 'Entidad de prueba' } } as EntidadActivaService;

    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule],
      declarations: [ConciliacionManualVincularModalComponent],
      providers: [
        { provide: BankService, useValue: bankServiceSpy },
        { provide: AuthService, useValue: authServiceSpy },
        { provide: EntidadActivaService, useValue: entidadActivaSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ConciliacionManualVincularModalComponent);
    component = fixture.componentInstance;
  });

  function render(mov: MovimientoConCxcs = movimiento()): void {
    component.movimiento = mov;
    fixture.detectChanges();
  }

  it('ngOnInit: precarga fichaInput con movimiento.ficha', () => {
    render(movimiento({ ficha: 'F-0042' }));
    expect(component.fichaInput).toBe('F-0042');
  });

  it('Escape: emite cerrado', () => {
    render();
    let cerrado = false;
    component.cerrado.subscribe(() => { cerrado = true; });
    component.onEscapeKey();
    expect(cerrado).toBe(true);
  });

  describe('CxC', () => {
    it('buscarCxc: input vacío no llama al service', () => {
      render();
      component.cxcSearchInput = '   ';
      component.buscarCxc();
      expect(bankServiceSpy.buscarCfdis).not.toHaveBeenCalled();
    });

    it('buscarCxc: "E0-999" se parsea en serie/folio y puebla cxcResultados', () => {
      render();
      bankServiceSpy.buscarCfdis.and.returnValue(of([CFDI]));
      component.cxcSearchInput = 'E0-999';
      component.buscarCxc();
      expect(bankServiceSpy.buscarCfdis).toHaveBeenCalledWith('E0', '999');
      expect(component.cxcResultados).toEqual([CFDI]);
    });

    it('vincularCxc: resuelve vía Kore y vincula -- emite guardado', () => {
      render();
      let guardado = false;
      component.guardado.subscribe(() => { guardado = true; });
      bankServiceSpy.resolverCuentaPorSerieFolio.and.returnValue(of(ERP_CXC));
      bankServiceSpy.vincularCxcPorSerieFolio.and.returnValue(of({
        _id: 'mov-1', erpIds: ['CXC-nueva'], erpLinks: [], historialVinculacion: [], saldoErp: null, uuidXML: null, status: 'identificado', identificadoPor: [],
      }));

      component.vincularCxc(CFDI);

      expect(bankServiceSpy.resolverCuentaPorSerieFolio).toHaveBeenCalledWith('E0', '999');
      expect(bankServiceSpy.vincularCxcPorSerieFolio).toHaveBeenCalledWith('mov-1', jasmine.objectContaining({ erpId: 'CXC-nueva', serie: 'E0' }));
      expect(guardado).toBe(true);
    });

    it('vincularCxc: ya vinculada -- no llama a vincularCxcPorSerieFolio, muestra error', () => {
      render(movimiento({ cxcs: [{ erpId: 'CXC-nueva', serie: 'E0', folioExterno: '999', folioFiscal: null, polizas: [] }] }));
      bankServiceSpy.resolverCuentaPorSerieFolio.and.returnValue(of(ERP_CXC));

      component.vincularCxc(CFDI);

      expect(bankServiceSpy.vincularCxcPorSerieFolio).not.toHaveBeenCalled();
      expect(component.cxcSearchError).toContain('ya está vinculada');
    });

    it('vincularCxc: error del backend se muestra y no bloquea reintentos', () => {
      render();
      bankServiceSpy.resolverCuentaPorSerieFolio.and.returnValue(of(ERP_CXC));
      bankServiceSpy.vincularCxcPorSerieFolio.and.returnValue(throwError(() => ({ error: { error: 'Ya está vinculada' } })));

      component.vincularCxc(CFDI);

      expect(component.cxcSearchError).toBe('Ya está vinculada');
      expect(component.cxcLinkingId).toBeNull();
    });

    it('desvincularCxc: llama a removeErpId y emite guardado', () => {
      render(movimiento({ cxcs: [{ erpId: 'CXC-1', serie: 'E0', folioExterno: '1', folioFiscal: null, polizas: [] }] }));
      let guardado = false;
      component.guardado.subscribe(() => { guardado = true; });
      bankServiceSpy.removeErpId.and.returnValue(of({ _id: 'mov-1', erpIds: [], erpLinks: [], historialVinculacion: [], saldoErp: null, uuidXML: null, status: 'no_identificado', identificadoPor: [] }));

      component.desvincularCxc('CXC-1');

      expect(bankServiceSpy.removeErpId).toHaveBeenCalledWith('mov-1', 'CXC-1');
      expect(guardado).toBe(true);
    });
  });

  describe('Ficha simple', () => {
    it('guardarFicha: en blanco no llama al service', () => {
      render();
      component.fichaInput = '   ';
      component.guardarFicha();
      expect(bankServiceSpy.setFicha).not.toHaveBeenCalled();
    });

    it('guardarFicha: llama a setFicha con el texto recortado y emite guardado', () => {
      render();
      let guardado = false;
      component.guardado.subscribe(() => { guardado = true; });
      bankServiceSpy.setFicha.and.returnValue(of({ _id: 'mov-1', status: 'identificado', ficha: 'F-1', fichaBy: 'u1', fichaNombre: 'Ana', fichaAt: '2026-12-22' }));

      component.fichaInput = '  F-1  ';
      component.guardarFicha();

      expect(bankServiceSpy.setFicha).toHaveBeenCalledWith('mov-1', 'F-1');
      expect(guardado).toBe(true);
    });

    it('eliminarFicha: llama a deleteFicha, limpia fichaInput y emite guardado', () => {
      render(movimiento({ ficha: 'F-1' }));
      let guardado = false;
      component.guardado.subscribe(() => { guardado = true; });
      bankServiceSpy.deleteFicha.and.returnValue(of({ _id: 'mov-1', status: 'no_identificado', ficha: null, fichaBy: null, fichaNombre: null, fichaAt: null }));

      component.eliminarFicha();

      expect(bankServiceSpy.deleteFicha).toHaveBeenCalledWith('mov-1');
      expect(component.fichaInput).toBe('');
      expect(guardado).toBe(true);
    });
  });

  describe('Ficha de efectivo', () => {
    it('buscarFichasEfectivo: sin rfc activo, muestra error y no llama al service', () => {
      Object.defineProperty(entidadActivaSpy, 'snapshot', { value: null });
      render();
      component.buscarFichasEfectivo();
      expect(bankServiceSpy.buscarFichasEfectivoCandidatas).not.toHaveBeenCalled();
      expect(component.fichaEfectivoError).toContain('Selecciona una empresa');
    });

    it('buscarFichasEfectivo: puebla fichaEfectivoCandidatas', () => {
      render();
      bankServiceSpy.buscarFichasEfectivoCandidatas.and.returnValue(of([FICHA_EFECTIVO]));
      component.buscarFichasEfectivo();
      expect(bankServiceSpy.buscarFichasEfectivoCandidatas).toHaveBeenCalledWith({ rfc: 'TEST-RFC000000' });
      expect(component.fichaEfectivoCandidatas).toEqual([FICHA_EFECTIVO]);
    });

    it('vincularFichaEfectivo: manda el arreglo de ids existentes + el nuevo, emite guardado', () => {
      render(movimiento({ fichaEfectivoLinks: [{ fichaEfectivoId: 'FE-0', folio: 1, anio: 2026, sucursal: null, importe: null }] }));
      let guardado = false;
      component.guardado.subscribe(() => { guardado = true; });
      bankServiceSpy.setFichaEfectivoIds.and.returnValue(of({
        _id: 'mov-1', fichaEfectivoIds: ['FE-0', 'FE-1'], fichaEfectivoLinks: [], historialVinculacion: [], saldoErp: null, uuidXML: null, status: 'identificado', identificadoPor: [], fichaEfectivoEstado: null,
      }));

      component.vincularFichaEfectivo(FICHA_EFECTIVO);

      expect(bankServiceSpy.setFichaEfectivoIds).toHaveBeenCalledWith('mov-1', ['FE-0', 'FE-1']);
      expect(guardado).toBe(true);
    });

    it('fichaEfectivoYaVinculada: true si el id ya está en fichaEfectivoLinks', () => {
      render(movimiento({ fichaEfectivoLinks: [{ fichaEfectivoId: 'FE-1', folio: 1, anio: 2026, sucursal: null, importe: null }] }));
      expect(component.fichaEfectivoYaVinculada('FE-1')).toBe(true);
      expect(component.fichaEfectivoYaVinculada('FE-2')).toBe(false);
    });

    it('desvincularFichaEfectivo: llama a removeFichaEfectivoId y emite guardado', () => {
      render(movimiento({ fichaEfectivoLinks: [{ fichaEfectivoId: 'FE-1', folio: 1, anio: 2026, sucursal: null, importe: null }] }));
      let guardado = false;
      component.guardado.subscribe(() => { guardado = true; });
      bankServiceSpy.removeFichaEfectivoId.and.returnValue(of({
        _id: 'mov-1', fichaEfectivoIds: [], fichaEfectivoLinks: [], historialVinculacion: [], saldoErp: null, uuidXML: null, status: 'no_identificado', identificadoPor: [], fichaEfectivoEstado: null,
      }));

      component.desvincularFichaEfectivo('FE-1');

      expect(bankServiceSpy.removeFichaEfectivoId).toHaveBeenCalledWith('mov-1', 'FE-1');
      expect(guardado).toBe(true);
    });
  });
});
