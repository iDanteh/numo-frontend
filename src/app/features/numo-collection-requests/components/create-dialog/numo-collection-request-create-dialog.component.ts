import { Component, EventEmitter, OnDestroy, Output } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { BankService } from '../../../../core/services/bank.service';
import {
  NumoCollectionRequestService, NumoCollectionRequest, NumoCxcInput, NumoFormaPago,
} from '../../../../core/services/numo-collection-request.service';

// numo-collection-request-create-dialog.component.ts — solicitud-cobro-numo-shopify (PR3,
// Phase 7.3). El buscador de CxC es UN SOLO input de Serie-Folio DE LA VENTA (design.md
// "Open Questions", resolución corregida 2026-12-11): llama DIRECTO a
// GET /erp/cuenta-por-serie-folio (bankService.resolverCuentaPorSerieFolio) — NUNCA pasa por
// GET /banks/cfdis/buscar (esa es la serie del CFDI, una numeración DISTINTA a la de la
// venta — ver erp-sync.service.js:683-684 en el backend). Mismo formato de entrada
// "SERIE-FOLIO" y mismo split que erp-modal.component.ts#parseErpSearch, reusado acá sin
// importar ese componente (evita arrastrar el resto del modal ERP, que SÍ usa el flujo de
// 2 pasos para otro propósito).
interface CxcRow extends NumoCxcInput {
  /** Clave local de *ngFor — `erpId` ya es único entre filas (se rechaza duplicado al
   *  agregar), pero una clave explícita evita releer el array entero en cada edición. */
  _key: string;
  /** % de comisión TAL COMO LO CAPTURA EL USUARIO (ej. 8.5, no 0.085) — solo relevante
   *  cuando formaPago === 'msi'. Se convierte a fracción (/100) al armar el payload en
   *  submit(); nunca se guarda la fracción en la fila misma (confundiría al usuario con
   *  "0.085" en el input). */
  feeManualPctUi?: number | null;
}

@Component({
  standalone: false,
  selector: 'app-numo-collection-request-create-dialog',
  templateUrl: './numo-collection-request-create-dialog.component.html',
  styleUrls: ['./numo-collection-request-create-dialog.component.css'],
})
export class NumoCollectionRequestCreateDialogComponent implements OnDestroy {
  @Output() created = new EventEmitter<NumoCollectionRequest>();
  @Output() closed = new EventEmitter<void>();

  cxcSearchInput = '';
  searching = false;
  searchError: string | null = null;

  cxcs: CxcRow[] = [];

  /** Opciones del <select> "Forma de pago" — mismo enum/orden que el backend
   *  (numo-collection-request.service.js:46-116). Duplicado en add-cxc-dialog.component.ts
   *  (mismo criterio de duplicación ya usado ahí para parseSerieFolio, en vez de extraer
   *  una base compartida para 2 diálogos). */
  readonly formasPago: { value: NumoFormaPago; label: string }[] = [
    { value: 'tarjeta_nacional', label: 'Tarjeta nacional' },
    { value: 'tarjeta_internacional', label: 'Tarjeta internacional' },
    { value: 'amex', label: 'American Express' },
    { value: 'usdc', label: 'USDC' },
    { value: 'oxxo', label: 'OXXO' },
    { value: 'msi', label: 'Meses sin intereses' },
  ];

  // yyyy-mm-dd — default hoy, editable (<input type="date">).
  // R3-003: toISOString() da la fecha de calendario en UTC, no la local — en CDMX
  // (UTC-6) después de las 18:00 hora local eso adelanta el default al día siguiente. No
  // existe un helper compartido de "fecha local" exportado en este proyecto (el único
  // candidato, date-range-popover.component.ts#isoDate, es privado a ese componente), así
  // que se arma el string a mano con los getters locales de Date.
  fechaVenta: string = NumoCollectionRequestCreateDialogComponent.hoyLocalYyyyMmDd();

  static hoyLocalYyyyMmDd(d: Date = new Date()): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  comprobante: File | null = null;

  creating = false;
  createError: string | null = null;

  /** Se abre tras pasar todas las validaciones de submit() — el usuario revisa el resumen
   *  antes de que se dispare la llamada real al backend (financiero: mejor un paso extra
   *  que una solicitud creada por error). */
  showConfirmCrear = false;
  /** Se abre al cerrar el diálogo (✕ / backdrop / Cancelar) si ya hay datos capturados
   *  (ver hayDatosSinGuardar) — evita perder una CxC agregada por un click accidental. */
  showConfirmDescartar = false;

  private destroy$ = new Subject<void>();

  constructor(
    private bankService: BankService,
    private svc: NumoCollectionRequestService,
  ) {}

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  /** Mismo split que erp-modal.component.ts#parseErpSearch: "M0-260802013" -> serie "M0",
   *  folio "260802013". Sin guion, se interpreta como folio solo (falla igual que el modal
   *  ERP: el ERP exige ambos juntos). */
  private parseSerieFolio(input: string): { serie: string; folio: string } {
    const s = input.trim();
    const idx = s.indexOf('-');
    if (idx === -1) return { serie: '', folio: s };
    return { serie: s.slice(0, idx), folio: s.slice(idx + 1) };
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
          if (this.cxcs.some(c => c.erpId === cxc.id)) {
            this.searchError = 'Esta CxC ya fue agregada a la solicitud.';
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
            formaPago: 'tarjeta_nacional',
            feeManualPctUi: null,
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

  /** Valida el % de comisión (msi) ANTES de dividir entre 100 — el backend exige la
   *  fracción 5%-12.5% (rango real de la tarifa MSI de Shopify), acá se valida en
   *  términos de % porque así la captura el usuario. Devuelve el mensaje de error o
   *  null si todas las filas msi están completas y dentro de rango. */
  private validarFeeManualMsi(): string | null {
    for (const c of this.cxcs) {
      if (c.formaPago === 'msi') {
        const pct = c.feeManualPctUi;
        if (pct === null || pct === undefined || isNaN(pct) || pct < 5 || pct > 12.5) {
          return `Indica el % de comisión (entre 5% y 12.5%) para la CxC ${c.serie}-${c.folioExterno} (Meses sin intereses).`;
        }
      }
    }
    return null;
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.comprobante = input.files?.[0] ?? null;
  }

  /** Suma de montoVenta de todas las CxC — solo para el resumen de showConfirmCrear,
   *  nunca se manda al backend (el backend recalcula montoEsperado/fee por su cuenta). */
  get totalMontoVenta(): number {
    return this.cxcs.reduce((acc, c) => acc + (Number(c.montoVenta) || 0), 0);
  }

  /** Hay algo que se perdería si se cierra el diálogo ahora mismo. */
  get hayDatosSinGuardar(): boolean {
    return this.cxcs.length > 0 || !!this.comprobante;
  }

  /** Valida y, si todo está en orden, abre el resumen de confirmación — la llamada real al
   *  backend vive en confirmarCrear(), nunca acá. */
  submit(): void {
    if (this.creating) return;
    if (this.cxcs.length === 0) {
      this.createError = 'Agrega al menos una CxC antes de crear la solicitud.';
      return;
    }
    if (!this.comprobante) {
      this.createError = 'Se requiere el comprobante de la venta.';
      return;
    }
    if (!this.fechaVenta) {
      this.createError = 'Indica la fecha de la venta.';
      return;
    }
    const msiError = this.validarFeeManualMsi();
    if (msiError) {
      this.createError = msiError;
      return;
    }

    this.createError = null;
    this.showConfirmCrear = true;
  }

  cancelarConfirmarCrear(): void {
    this.showConfirmCrear = false;
  }

  confirmarCrear(): void {
    if (this.creating || !this.comprobante) return;
    this.showConfirmCrear = false;
    this.creating = true;
    this.createError = null;
    const payload: NumoCxcInput[] = this.cxcs.map(({ _key, feeManualPctUi, ...rest }) => ({
      ...rest,
      feeManualPct: rest.formaPago === 'msi' ? (feeManualPctUi as number) / 100 : null,
    }));

    this.svc.create(payload, this.fechaVenta, this.comprobante)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (req) => {
          this.creating = false;
          this.created.emit(req);
        },
        error: (err) => {
          this.creating = false;
          this.createError = err?.error?.error || 'No se pudo crear la solicitud.';
        },
      });
  }

  /** Si hay CxC/comprobante capturados, confirma antes de descartarlos — si el diálogo
   *  está vacío (nunca se tocó nada), cierra directo sin molestar. */
  cerrar(): void {
    if (this.creating) return;
    if (this.hayDatosSinGuardar) {
      this.showConfirmDescartar = true;
      return;
    }
    this.closed.emit();
  }

  cancelarDescartar(): void {
    this.showConfirmDescartar = false;
  }

  confirmarDescartar(): void {
    this.showConfirmDescartar = false;
    this.closed.emit();
  }
}
