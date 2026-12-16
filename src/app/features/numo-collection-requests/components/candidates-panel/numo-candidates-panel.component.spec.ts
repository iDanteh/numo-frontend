import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { NumoCandidatesPanelComponent } from './numo-candidates-panel.component';
import { NumoCollectionRequestCandidato } from '../../../../core/services/numo-collection-request.service';

function buildCandidato(overrides: Partial<NumoCollectionRequestCandidato> = {}): NumoCollectionRequestCandidato {
  return {
    movementId: 'mov-1', fecha: '2026-12-01T00:00:00.000Z', banco: 'BBVA', concepto: 'DEPOSITO',
    deposito: 965.7, diferencia: 0, conceptoShopify: true, compartido: false,
    ...overrides,
  };
}

// numo-candidates-panel.component.spec.ts — solicitud-cobro-numo-shopify (PR3, corrección
// post-review R3-001). Spec mínimo: solo cubre el gate de canConfirm sobre onConfirmar(),
// instanciando el componente directo (sin TestBed) — mismo criterio que
// numo-collection-request.component.spec.ts para lógica pura de estado/permisos.

describe('NumoCandidatesPanelComponent', () => {
  let comp: NumoCandidatesPanelComponent;

  beforeEach(() => {
    comp = new NumoCandidatesPanelComponent();
  });

  describe('onConfirmar()', () => {
    it('con canConfirm=false: NO emite confirmar (evita el 403 del backend)', () => {
      comp.canConfirm = false;
      comp.busy = false;
      const spy = jasmine.createSpy('confirmar');
      comp.confirmar.subscribe(spy);

      comp.onConfirmar('mov-1');

      expect(spy).not.toHaveBeenCalled();
    });

    it('con canConfirm=true y busy=false: emite confirmar con el movementId', () => {
      comp.canConfirm = true;
      comp.busy = false;
      const spy = jasmine.createSpy('confirmar');
      comp.confirmar.subscribe(spy);

      comp.onConfirmar('mov-1');

      expect(spy).toHaveBeenCalledWith('mov-1');
    });

    it('con canConfirm=true y busy=true: sigue sin emitir (gate de busy intacto)', () => {
      comp.canConfirm = true;
      comp.busy = true;
      const spy = jasmine.createSpy('confirmar');
      comp.confirmar.subscribe(spy);

      comp.onConfirmar('mov-1');

      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('botón "Confirmar" en el template', () => {
    beforeEach(async () => {
      await TestBed.configureTestingModule({
        declarations: [NumoCandidatesPanelComponent],
        imports: [CommonModule],
      }).compileComponents();
    });

    it('con canConfirm=false: el botón está deshabilitado', () => {
      const fixture = TestBed.createComponent(NumoCandidatesPanelComponent);
      fixture.componentInstance.candidatos = [buildCandidato()];
      fixture.componentInstance.canConfirm = false;
      fixture.detectChanges();

      const boton: HTMLButtonElement = fixture.nativeElement.querySelector('.ncp-confirm-btn');
      expect(boton.disabled).toBe(true);
    });

    it('con canConfirm=true: el botón está habilitado', () => {
      const fixture = TestBed.createComponent(NumoCandidatesPanelComponent);
      fixture.componentInstance.candidatos = [buildCandidato()];
      fixture.componentInstance.canConfirm = true;
      fixture.detectChanges();

      const boton: HTMLButtonElement = fixture.nativeElement.querySelector('.ncp-confirm-btn');
      expect(boton.disabled).toBe(false);
    });
  });
});
