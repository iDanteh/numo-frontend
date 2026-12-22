import { Component, EventEmitter, HostListener, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { Subscription } from 'rxjs';
import { AuthService } from '../../../../core/services/auth.service';
import { BankService } from '../../../../core/services/bank.service';
import { EntidadActivaService } from '../../../../core/services/entidad-activa.service';
import { MovimientoConCxcs } from '../../../../core/models/conciliacion-manual.model';
import { CfdiBusquedaResult, ErpCxC, FichaEfectivoCandidata } from '../../../../core/models/bank.model';

/**
 * Conciliación Manual — Fase C. Modal de vinculación simplificado (pedido explícito del
 * usuario, 2026-12-22: "vincular/desvincular CxC/ficha/Ficha de efectivo desde
 * Conciliación Manual"), construido a propósito como componente SEPARADO de
 * erp-modal.component.ts (2800+ líneas, acoplado a la búsqueda en vivo de Kore con
 * paginación/preview de abonos y al panel de Cobro de la pantalla principal de Bancos) —
 * reusarlo ahí hubiera sido mucho esfuerzo y riesgo de romper esa otra pantalla.
 *
 * A diferencia de erp-modal, NO hay buffer de cambios en memoria + botón "Guardar": cada
 * acción persiste de inmediato contra el backend y emite `guardado` — simplificación
 * deliberada (este modal maneja un solo movimiento a la vez, sin flujo de cobro que
 * justifique diferir el guardado). El container (ConciliacionManualComponent, vía el
 * output `vincularGuardado` de la tabla) recarga el cruce completo tras cada guardado.
 *
 * Reusa EXCLUSIVAMENTE operaciones ya existentes y simples de bank.service.ts:
 * - CxC: buscarCfdis → resolverCuentaPorSerieFolio → vincularCxcPorSerieFolio (alta
 *   quirúrgica nueva, bank.service.js -- ver su comentario: NO reusa setErpIds porque ese
 *   PUT reemplaza erpLinks completo confiando en el arreglo del cliente, inseguro desde
 *   esta vista que solo tiene la proyección trimmed de MovimientoConCxcs) / removeErpId
 *   (ya existente, quirúrgico).
 * - Ficha simple: setFicha/deleteFicha (ya existentes, sin cambios).
 * - Ficha de efectivo: buscarFichasEfectivoCandidatas / setFichaEfectivoIds (ya existente
 *   -- YA es seguro llamarlo con solo IDs: preserva los links existentes leyendo la DB,
 *   nunca confía en snapshot del cliente, ver bank.service.js#setFichaEfectivoIds) /
 *   removeFichaEfectivoId (ya existente, quirúrgico).
 */
@Component({
  standalone: false,
  selector: 'app-conciliacion-manual-vincular-modal',
  templateUrl: './conciliacion-manual-vincular-modal.component.html',
  styleUrls: ['./conciliacion-manual-vincular-modal.component.css'],
})
export class ConciliacionManualVincularModalComponent implements OnInit, OnDestroy {
  @Input() movimiento!: MovimientoConCxcs;
  @Output() cerrado = new EventEmitter<void>();
  /** Se emite tras CUALQUIER mutación exitosa (vincular/desvincular CxC, ficha, Ficha de
   *  efectivo) -- el container recarga el cruce completo, mismo criterio que ya usa la
   *  justificación manual (ver ConciliacionManualComponent#guardarJustificacionManual). */
  @Output() guardado = new EventEmitter<void>();

  private readonly destroy$ = new Subscription();

  // ── CxC (buscar por Serie-Folio) ──────────────────────────────────────────────
  cxcSearchInput = '';
  cxcSearching = false;
  cxcSearchError: string | null = null;
  cxcResultados: CfdiBusquedaResult[] = [];
  /** uuid del CFDI que se está resolviendo/vinculando -- deshabilita su botón mientras
   *  está en vuelo, mismo criterio que erp-modal.component.ts#cfdiLinkingId. */
  cxcLinkingId: string | null = null;
  cxcUnlinkingId: string | null = null;

  // ── Ficha simple ───────────────────────────────────────────────────────────────
  fichaInput = '';
  fichaSaving = false;
  fichaError: string | null = null;

  // ── Ficha de efectivo ────────────────────────────────────────────────────────
  fichaEfectivoCandidatas: FichaEfectivoCandidata[] = [];
  fichaEfectivoLoading = false;
  fichaEfectivoError: string | null = null;
  fichaEfectivoLinkingId: string | null = null;
  fichaEfectivoUnlinkingId: string | null = null;

  constructor(
    public readonly auth: AuthService,
    private readonly bankService: BankService,
    private readonly entidadActiva: EntidadActivaService,
  ) {}

  ngOnInit(): void {
    this.fichaInput = this.movimiento.ficha ?? '';
  }

  ngOnDestroy(): void {
    this.destroy$.unsubscribe();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    this.cerrado.emit();
  }

  cerrar(): void {
    this.cerrado.emit();
  }

  private _parseSearch(search: string): { serie: string; folio: string } {
    const s = search.trim();
    if (!s) return { serie: '', folio: '' };
    const idx = s.indexOf('-');
    if (idx === -1) return { serie: '', folio: s };
    return { serie: s.slice(0, idx), folio: s.slice(idx + 1) };
  }

  // ── CxC ──────────────────────────────────────────────────────────────────────

  buscarCxc(): void {
    const { serie, folio } = this._parseSearch(this.cxcSearchInput);
    if (!serie && !folio) {
      this.cxcResultados = [];
      this.cxcSearchError = null;
      return;
    }
    this.cxcSearching = true;
    this.cxcSearchError = null;
    const sub = this.bankService.buscarCfdis(serie, folio).subscribe({
      next: (resultados) => {
        this.cxcResultados = resultados;
        this.cxcSearching = false;
      },
      error: () => {
        this.cxcResultados = [];
        this.cxcSearching = false;
        this.cxcSearchError = 'No se pudo buscar el CFDI.';
      },
    });
    this.destroy$.add(sub);
  }

  yaVinculada(erpId: string): boolean {
    return this.movimiento.cxcs.some((c) => c.erpId === erpId);
  }

  vincularCxc(cfdi: CfdiBusquedaResult): void {
    if (this.cxcLinkingId || !cfdi.serie || !cfdi.folio) return;
    this.cxcLinkingId = cfdi.uuid;
    this.cxcSearchError = null;

    const sub = this.bankService.resolverCuentaPorSerieFolio(cfdi.serie, cfdi.folio).subscribe({
      next: (cxc: ErpCxC) => {
        if (this.movimiento.cxcs.some((c) => c.erpId === cxc.id)) {
          this.cxcLinkingId = null;
          this.cxcSearchError = 'Esta CxC ya está vinculada a este movimiento.';
          return;
        }
        this._confirmarVinculoCxc(cxc);
      },
      error: (err: { error?: { error?: string } }) => {
        this.cxcLinkingId = null;
        this.cxcSearchError = err?.error?.error || 'No se pudo resolver esta CxC en Kore.';
      },
    });
    this.destroy$.add(sub);
  }

  private _confirmarVinculoCxc(cxc: ErpCxC): void {
    // Mismo mapeo ErpCxC -> ErpLink que erp-modal.component.ts#confirmErp (rama "cached"),
    // sin los overrides de cobro (no aplican acá, ver docstring de la clase).
    const erpCxc = {
      erpId: cxc.id, serie: cxc.serie ?? null, folioExterno: cxc.folioExterno ?? null,
      folioFiscal: cxc.folioFiscal ?? null, total: cxc.total ?? null, saldoActual: cxc.saldoActual ?? null,
      tipoPago: cxc.tipoPago ?? null, origen: cxc.origen ?? null,
    };
    const sub = this.bankService.vincularCxcPorSerieFolio(this.movimiento.movementId, erpCxc).subscribe({
      next: () => {
        this.cxcLinkingId = null;
        this.cxcSearchInput = '';
        this.cxcResultados = [];
        this.guardado.emit();
      },
      error: (err: { error?: { error?: string } }) => {
        this.cxcLinkingId = null;
        this.cxcSearchError = err?.error?.error || 'No se pudo vincular esta CxC.';
      },
    });
    this.destroy$.add(sub);
  }

  desvincularCxc(erpId: string): void {
    if (this.cxcUnlinkingId) return;
    this.cxcUnlinkingId = erpId;
    this.cxcSearchError = null;
    const sub = this.bankService.removeErpId(this.movimiento.movementId, erpId).subscribe({
      next: () => {
        this.cxcUnlinkingId = null;
        this.guardado.emit();
      },
      error: (err: { error?: { error?: string } }) => {
        this.cxcUnlinkingId = null;
        this.cxcSearchError = err?.error?.error || 'No se pudo desvincular esta CxC.';
      },
    });
    this.destroy$.add(sub);
  }

  // ── Ficha simple ─────────────────────────────────────────────────────────────

  guardarFicha(): void {
    const ficha = this.fichaInput.trim();
    if (!ficha || this.fichaSaving) return;
    this.fichaSaving = true;
    this.fichaError = null;
    const sub = this.bankService.setFicha(this.movimiento.movementId, ficha).subscribe({
      next: () => {
        this.fichaSaving = false;
        this.guardado.emit();
      },
      error: (err: { error?: { error?: string } }) => {
        this.fichaSaving = false;
        this.fichaError = err?.error?.error || 'No se pudo guardar la ficha.';
      },
    });
    this.destroy$.add(sub);
  }

  eliminarFicha(): void {
    if (this.fichaSaving) return;
    this.fichaSaving = true;
    this.fichaError = null;
    const sub = this.bankService.deleteFicha(this.movimiento.movementId).subscribe({
      next: () => {
        this.fichaSaving = false;
        this.fichaInput = '';
        this.guardado.emit();
      },
      error: (err: { error?: { error?: string } }) => {
        this.fichaSaving = false;
        this.fichaError = err?.error?.error || 'No se pudo eliminar la ficha.';
      },
    });
    this.destroy$.add(sub);
  }

  // ── Ficha de efectivo ────────────────────────────────────────────────────────

  buscarFichasEfectivo(): void {
    const rfc = this.entidadActiva.snapshot?.rfc;
    if (!rfc) {
      this.fichaEfectivoError = 'Selecciona una empresa para buscar fichas de efectivo.';
      return;
    }
    this.fichaEfectivoLoading = true;
    this.fichaEfectivoError = null;
    const sub = this.bankService.buscarFichasEfectivoCandidatas({ rfc }).subscribe({
      next: (res) => {
        this.fichaEfectivoCandidatas = res;
        this.fichaEfectivoLoading = false;
      },
      error: (err: { error?: { error?: string } }) => {
        this.fichaEfectivoLoading = false;
        this.fichaEfectivoError = err?.error?.error || 'Error al buscar fichas de efectivo.';
      },
    });
    this.destroy$.add(sub);
  }

  fichaEfectivoYaVinculada(id: string): boolean {
    return this.movimiento.fichaEfectivoLinks.some((l) => l.fichaEfectivoId === id);
  }

  vincularFichaEfectivo(candidata: FichaEfectivoCandidata): void {
    if (this.fichaEfectivoLinkingId || this.fichaEfectivoYaVinculada(candidata.id)) return;
    this.fichaEfectivoLinkingId = candidata.id;
    this.fichaEfectivoError = null;
    const idsActuales = this.movimiento.fichaEfectivoLinks.map((l) => l.fichaEfectivoId).filter((x): x is string => !!x);
    const sub = this.bankService.setFichaEfectivoIds(this.movimiento.movementId, [...idsActuales, candidata.id]).subscribe({
      next: () => {
        this.fichaEfectivoLinkingId = null;
        this.guardado.emit();
      },
      error: (err: { error?: { error?: string } }) => {
        this.fichaEfectivoLinkingId = null;
        this.fichaEfectivoError = err?.error?.error || 'No se pudo vincular esta Ficha de efectivo.';
      },
    });
    this.destroy$.add(sub);
  }

  desvincularFichaEfectivo(id: string): void {
    if (this.fichaEfectivoUnlinkingId) return;
    this.fichaEfectivoUnlinkingId = id;
    this.fichaEfectivoError = null;
    const sub = this.bankService.removeFichaEfectivoId(this.movimiento.movementId, id).subscribe({
      next: () => {
        this.fichaEfectivoUnlinkingId = null;
        this.guardado.emit();
      },
      error: (err: { error?: { error?: string } }) => {
        this.fichaEfectivoUnlinkingId = null;
        this.fichaEfectivoError = err?.error?.error || 'No se pudo desvincular esta Ficha de efectivo.';
      },
    });
    this.destroy$.add(sub);
  }
}
