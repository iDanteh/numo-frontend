import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges } from '@angular/core';
import { BankConciliacionRealService } from '../../../../core/services/bank-conciliacion-real.service';
import { AuthService } from '../../../../core/services/auth.service';
import {
  ConciliacionRealRun, ConciliacionRealRunListItem, ConciliacionRealLinea, ConciliacionRealTab,
} from '../../../../core/models/conciliacion-real.model';

/**
 * Conciliación Bancaria contra Estado de Cuenta Real — Fase 6 (frontend), topic Engram
 * sdd/conciliacion-bancaria-estado-cuenta-real. Mismo patrón de panel lateral que
 * transferencias-caja-panel/report-panel/netpay-panel (banks.component.ts/.html):
 * [visible] + (closed), se recarga cada vez que se vuelve a abrir.
 *
 * Solo BBVA/Banamex: son los únicos bancos cuyo parser de PDF existe (Fase 3) — cualquier
 * otro valor de `banco` que el backend reciba en /correr responde 400 BANCO_NO_SOPORTADO.
 */
@Component({
  standalone: false,
  selector: 'app-conciliacion-real-panel',
  templateUrl: './conciliacion-real-panel.component.html',
  styleUrls: ['./conciliacion-real-panel.component.css'],
})
export class ConciliacionRealPanelComponent implements OnChanges {
  @Input() visible = false;
  @Output() closed = new EventEmitter<void>();

  readonly bancos: string[] = ['BBVA', 'Banamex'];

  readonly MESES = [
    { value: 1, label: 'Enero' }, { value: 2, label: 'Febrero' }, { value: 3, label: 'Marzo' },
    { value: 4, label: 'Abril' }, { value: 5, label: 'Mayo' }, { value: 6, label: 'Junio' },
    { value: 7, label: 'Julio' }, { value: 8, label: 'Agosto' }, { value: 9, label: 'Septiembre' },
    { value: 10, label: 'Octubre' }, { value: 11, label: 'Noviembre' }, { value: 12, label: 'Diciembre' },
  ];

  /** Las 6 pestañas del resultado — 5 categorías de línea + 'sobra' (extra en Numo,
   *  vive en sobraIds). Mismo orden que ConciliacionRealResumen (ConciliacionRealRun.model.js). */
  readonly TABS: { value: ConciliacionRealTab; label: string }[] = [
    { value: 'conciliado', label: 'Conciliado' },
    { value: 'diferencia', label: 'Diferencia' },
    { value: 'ambiguo',    label: 'Ambiguo' },
    { value: 'falta',      label: 'Falta en Numo' },
    { value: 'fuera_mes',  label: 'Fuera de mes' },
    { value: 'sobra',      label: 'Extra en Numo' },
  ];

  banco = 'BBVA';
  year  = new Date().getFullYear();
  month = new Date().getMonth() + 1;

  pdfFile: File | null = null;
  subiendo = false;
  correrError: string | null = null;

  historial: ConciliacionRealRunListItem[] = [];
  historialLoading = false;
  historialError: string | null = null;

  corridaResultado: ConciliacionRealRun | null = null;
  activeTab: ConciliacionRealTab = 'conciliado';
  detalleLoading = false;
  detalleError: string | null = null;

  revirtiendo = false;
  revertError: string | null = null;

  constructor(
    private service: BankConciliacionRealService,
    public  auth:    AuthService,
  ) {}

  // Mismo criterio que transferencias-caja-panel/report-panel: recargar SIEMPRE que el
  // panel se vuelve a mostrar, para no quedar con datos cacheados de la apertura anterior.
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible'] && this.visible) {
      this._resetEstado();
      this._cargarHistorial();
    }
  }

  private _resetEstado(): void {
    this.pdfFile         = null;
    this.correrError     = null;
    this.corridaResultado = null;
    this.detalleError    = null;
    this.revertError     = null;
    this.activeTab       = 'conciliado';
  }

  get puedeSubir(): boolean {
    return this.auth.hasPermission('banks:import');
  }

  onPdfSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.pdfFile = input.files && input.files.length > 0 ? input.files[0] : null;
  }

  /** Cambiar banco/año/mes invalida el detalle mostrado (pertenece a OTRA combinación)
   *  y recarga el historial para la combinación nueva. */
  onFiltroChange(): void {
    this.corridaResultado = null;
    this.activeTab         = 'conciliado';
    this._cargarHistorial();
  }

  private _cargarHistorial(): void {
    if (!this.banco || !this.year || !this.month) { this.historial = []; return; }
    this.historialLoading = true;
    this.historialError   = null;
    this.service.listarCorridas(this.banco, this.year, this.month).subscribe({
      next: (lista) => { this.historial = lista; this.historialLoading = false; },
      error: (err) => {
        this.historialLoading = false;
        this.historialError   = err?.error?.error || 'Error al cargar el historial de corridas';
      },
    });
  }

  correr(): void {
    if (this.subiendo) return;
    if (!this.puedeSubir) return;
    if (!this.pdfFile || !this.banco || !this.year || !this.month) return;

    this.subiendo    = true;
    this.correrError = null;
    this.service.correr(this.pdfFile, this.banco, this.year, this.month).subscribe({
      next: (run) => {
        this.subiendo         = false;
        this.pdfFile          = null;
        this.corridaResultado = run;
        this.activeTab        = 'conciliado';
        this._cargarHistorial();
      },
      error: (err) => {
        this.subiendo    = false;
        this.correrError = err?.error?.error || 'Error al correr la conciliación';
      },
    });
  }

  verCorrida(item: ConciliacionRealRunListItem): void {
    this.detalleLoading = true;
    this.detalleError   = null;
    this.service.obtenerCorrida(item.runId).subscribe({
      next: (run) => {
        this.corridaResultado = run;
        this.activeTab         = 'conciliado';
        this.detalleLoading    = false;
      },
      error: (err) => {
        this.detalleLoading = false;
        this.detalleError   = err?.error?.error || 'Error al cargar el detalle de la corrida';
      },
    });
  }

  get lineasActivas(): ConciliacionRealLinea[] {
    if (!this.corridaResultado || this.activeTab === 'sobra') return [];
    return this.corridaResultado.lineas.filter(l => l.resultado === this.activeTab);
  }

  get sobraIdsActivos(): string[] {
    return this.corridaResultado?.sobraIds ?? [];
  }

  /** Lee el conteo de la pestaña desde `resumen` (sin recorrer `lineas[]` de nuevo) —
   *  única irregularidad de nombres: 'fuera_mes' (pestaña/línea) vs. 'fueraDeMes' (resumen). */
  countFor(tab: ConciliacionRealTab): number {
    const resumen = this.corridaResultado?.resumen;
    if (!resumen) return 0;
    return tab === 'fuera_mes' ? resumen.fueraDeMes : resumen[tab];
  }

  puedeRevertir(run: ConciliacionRealRun | null): boolean {
    return !!run && run.estado === 'aplicada' && this.auth.hasPermission('banks:admin');
  }

  revertir(run: ConciliacionRealRun): void {
    if (this.revirtiendo) return;
    if (!this.puedeRevertir(run)) return;

    this.revirtiendo = true;
    this.revertError = null;
    this.service.revertirCorrida(run.runId).subscribe({
      next: (actualizada) => {
        this.revirtiendo       = false;
        this.corridaResultado  = actualizada;
        this._cargarHistorial();
      },
      error: (err) => {
        this.revirtiendo  = false;
        this.revertError  = err?.error?.error || 'Error al revertir la corrida';
      },
    });
  }

  cerrar(): void {
    this.closed.emit();
  }
}
