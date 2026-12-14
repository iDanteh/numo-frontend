import { Component, EventEmitter, Input, OnDestroy, Output } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { BankService } from '../../../../core/services/bank.service';
import { NumoCollectionRequest, NumoCxcInput } from '../../../../core/services/numo-collection-request.service';

// numo-collection-request-add-cxc-dialog.component.ts — solicitud-cobro-numo-shopify.
// Diálogo SEPARADO del create-dialog (Phase 7.3): agrega CxC a una solicitud YA EXISTENTE
// vía PATCH /:id/cxcs — nunca crea una solicitud nueva, nunca pide comprobante ni
// fechaVenta (esos campos no aplican acá). Reusa el MISMO buscador Serie-Folio (un solo
// input, split en el primer "-", resolverCuentaPorSerieFolio — nunca buscarCfdis) que
// numo-collection-request-create-dialog.component.ts#buscarCxc, pero este componente NO
// llama al servicio de solicitudes: solo junta las CxC nuevas y las emite via @Output()
// — el container (numo-collection-request.component.ts) es quien llama
// svc.agregarCxcs(id, cxcs) y decide qué hacer con la respuesta (actualizar la fila +
// stats()), igual que el resto de las acciones de fila (buscarAhora/cancelar/confirmar).
interface CxcRow extends NumoCxcInput {
  /** Clave local de *ngFor — ver mismo comentario en create-dialog.component.ts. */
  _key: string;
}

@Component({
  standalone: false,
  selector: 'app-numo-collection-request-add-cxc-dialog',
  templateUrl: './numo-collection-request-add-cxc-dialog.component.html',
  styleUrls: ['./numo-collection-request-add-cxc-dialog.component.css'],
})
export class NumoCollectionRequestAddCxcDialogComponent implements OnDestroy {
  /** La solicitud existente — se muestra de solo-lectura como contexto ("ya tiene estas
   *  CxC") y sus erpId cuentan para el rechazo de duplicados client-side. */
  @Input() solicitud!: NumoCollectionRequest;

  /** Emite el array de CxC NUEVAS (mismo shape que NumoCxcInput, sin _key) al confirmar.
   *  Este componente NUNCA llama al servicio — ver comentario arriba. */
  @Output() agregadas = new EventEmitter<NumoCxcInput[]>();
  @Output() closed = new EventEmitter<void>();

  cxcSearchInput = '';
  searching = false;
  searchError: string | null = null;

  cxcs: CxcRow[] = [];

  private destroy$ = new Subject<void>();

  constructor(private bankService: BankService) {}

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Mismo split que create-dialog.component.ts#parseSerieFolio / erp-modal.component.ts
   *  #parseErpSearch: "M0-260802013" -> serie "M0", folio "260802013". */
  private parseSerieFolio(input: string): { serie: string; folio: string } {
    const s = input.trim();
    const idx = s.indexOf('-');
    if (idx === -1) return { serie: '', folio: s };
    return { serie: s.slice(0, idx), folio: s.slice(idx + 1) };
  }

  /** Rechazo client-side de duplicados: ya en la solicitud (existente, servidor) O ya
   *  agregada en esta misma sesión del diálogo (antes de llegar al 409 del backend). */
  private erpIdYaExiste(erpId: string): boolean {
    const yaEnSolicitud = (this.solicitud?.cxcs || []).some(c => c.erpId === erpId);
    const yaEnSesion = this.cxcs.some(c => c.erpId === erpId);
    return yaEnSolicitud || yaEnSesion;
  }

  buscarCxc(): void {
    const { serie, folio } = this.parseSerieFolio(this.cxcSearchInput);
    if (!serie || !folio) {
      this.searchError = 'Usa el formato SERIE-FOLIO (ej. M0-260802013).';
      return;
    }
    this.searching = true;
    this.searchError = null;
    this.bankService.resolverCuentaPorSerieFolio(serie, folio)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (cxc) => {
          this.searching = false;
          if (this.erpIdYaExiste(cxc.id)) {
            this.searchError = 'Esta CxC ya pertenece a esta solicitud o ya fue agregada.';
            return;
          }
          this.cxcs = [...this.cxcs, {
            _key: cxc.id,
            erpId: cxc.id,
            serie: cxc.serieExterna,
            folioExterno: cxc.folioExterno,
            cliente: cxc.nombrePersona ?? null,
            total: cxc.total,
            saldo: cxc.saldoActual,
            montoVenta: cxc.saldoActual,
            pedidoShopify: null,
          }];
          this.cxcSearchInput = '';
        },
        error: (err) => {
          this.searching = false;
          this.searchError = err?.error?.error || 'No se pudo encontrar esta CxC en el ERP.';
        },
      });
  }

  removeCxc(erpId: string): void {
    this.cxcs = this.cxcs.filter(c => c.erpId !== erpId);
  }

  confirmar(): void {
    if (this.cxcs.length === 0) return;
    const payload: NumoCxcInput[] = this.cxcs.map(({ _key, ...rest }) => rest);
    this.agregadas.emit(payload);
  }

  cerrar(): void {
    this.closed.emit();
  }
}
