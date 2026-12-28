import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';

import { ConciliacionManualCruceDetalleComponent } from './conciliacion-manual-cruce-detalle.component';
import { CxcConPolizas } from '../../../../core/models/conciliacion-manual.model';

describe('ConciliacionManualCruceDetalleComponent (TestBed, Chrome real vía Karma)', () => {
  function crear(cxc: Omit<CxcConPolizas, 'erpId'> & { erpId?: string | null }) {
    const fixture = TestBed.createComponent(ConciliacionManualCruceDetalleComponent);
    fixture.componentInstance.cxc = { erpId: null, ...cxc };
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CommonModule],
      declarations: [ConciliacionManualCruceDetalleComponent],
    }).compileComponents();
  });

  it('serieFolio: arma serie-folio a partir de serie/folioExterno', () => {
    const fixture = crear({ serie: 'E0', folioExterno: '260700017', folioFiscal: null, polizas: [] });
    expect(fixture.componentInstance.serieFolio).toBe('E0-260700017');
  });

  it('serieFolio: "Sin Serie-Folio" cuando ambos vienen null', () => {
    const fixture = crear({ serie: null, folioExterno: null, folioFiscal: null, polizas: [] });
    expect(fixture.componentInstance.serieFolio).toBe('Sin Serie-Folio');
  });

  it('facturado: true solo si folioFiscal viene presente', () => {
    const conFolio = crear({ serie: 'E0', folioExterno: '1', folioFiscal: 'uuid-1', polizas: [] });
    expect(conFolio.componentInstance.facturado).toBe(true);

    const sinFolio = crear({ serie: 'E0', folioExterno: '1', folioFiscal: null, polizas: [] });
    expect(sinFolio.componentInstance.facturado).toBe(false);
  });

  it('línea con póliza encontrada (folio de contado): muestra "Contabilizada en póliza N° X (folio de contado Y)"', () => {
    const fixture = crear({
      serie: 'E0', folioExterno: '260700017', folioFiscal: '19D73BD8-...',
      polizas: [{ polizaId: 348, polizaNumero: 802, folioContpaq: { folio: 802, tipo: 'contado' } }],
    });
    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(fixture.componentInstance.sinPoliza).toBe(false);
    expect(texto).toContain('Contabilizada en póliza N° 802');
    expect(texto).toContain('folio de contado 802');
  });

  it('línea con póliza encontrada (folio de crédito): la etiqueta aclara que es de crédito, no de contado', () => {
    const fixture = crear({
      serie: 'B0', folioExterno: '260801108', folioFiscal: '19D73BD8-...',
      polizas: [{ polizaId: 450, polizaNumero: 10, folioContpaq: { folio: 15, tipo: 'credito' } }],
    });
    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).toContain('folio de crédito 15');
    expect(texto).not.toContain('folio de contado');
  });

  it('línea con polizas: [] -> "Sin póliza encontrada"', () => {
    const fixture = crear({ serie: 'G0', folioExterno: '999999', folioFiscal: null, polizas: [] });
    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(fixture.componentInstance.sinPoliza).toBe(true);
    expect(texto).toContain('Sin póliza encontrada');
  });

  it('muestra el folio fiscal (UUID) justo después del Serie-Folio, cuando está facturado', () => {
    const fixture = crear({ serie: 'E0', folioExterno: '260700017', folioFiscal: '19D73BD8-UUID', polizas: [] });
    const texto = (fixture.nativeElement as HTMLElement).textContent || '';
    expect(texto).toContain('19D73BD8-UUID');
  });

  it('no facturado: no muestra ningún folio fiscal (es null)', () => {
    const fixture = crear({ serie: 'E0', folioExterno: '1', folioFiscal: null, polizas: [] });
    expect(fixture.nativeElement.querySelector('.cmcd-folio-fiscal')).toBeNull();
  });
});
