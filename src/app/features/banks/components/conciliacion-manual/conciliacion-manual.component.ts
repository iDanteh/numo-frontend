import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { BankConciliacionRealService } from '../../../../core/services/bank-conciliacion-real.service';
import { ConciliacionRealRunListItem } from '../../../../core/models/conciliacion-real.model';
import { CruceConPolizasResponse } from '../../../../core/models/conciliacion-manual.model';

/**
 * Conciliación Manual — Fase C (vista de solo lectura), change
 * conciliacion-manual-fase-c (2026-12-16). Container: ruta hermana de pantalla
 * completa `/banks/conciliacion-manual` (banks.module.ts) — a diferencia del resto
 * de `banks/` ("un componente grande por panel"), este submódulo SÍ separa
 * container/presentational (decisión de arquitectura explícita, ver proposal.md/
 * design.md: pantalla nueva, alcance creciente, se beneficia desde el inicio).
 *
 * Solo lectura: lista las corridas existentes de un banco+mes (mismo
 * `listarCorridas` que ya consume conciliacion-real-panel) y, al elegir una, cruza
 * el resultado de Fase A con el de Fase B vía el endpoint nuevo
 * `obtenerCrucePolizas`. Ninguna acción de escritura (vincular/corregir queda para
 * una vuelta siguiente, fuera de alcance acá).
 */
@Component({
  standalone: false,
  selector: 'app-conciliacion-manual',
  templateUrl: './conciliacion-manual.component.html',
  styleUrls: ['./conciliacion-manual.component.css'],
})
export class ConciliacionManualComponent implements OnInit, OnDestroy {
  readonly bancos: string[] = ['BBVA', 'Banamex'];

  readonly MESES = [
    { value: 1, label: 'Enero' }, { value: 2, label: 'Febrero' }, { value: 3, label: 'Marzo' },
    { value: 4, label: 'Abril' }, { value: 5, label: 'Mayo' }, { value: 6, label: 'Junio' },
    { value: 7, label: 'Julio' }, { value: 8, label: 'Agosto' }, { value: 9, label: 'Septiembre' },
    { value: 10, label: 'Octubre' }, { value: 11, label: 'Noviembre' }, { value: 12, label: 'Diciembre' },
  ];

  banco = 'BBVA';
  year  = new Date().getFullYear();
  month = new Date().getMonth() + 1;

  historial: ConciliacionRealRunListItem[] = [];
  historialLoading = false;
  historialError: string | null = null;

  runIdSeleccionado: string | null = null;
  cruce: CruceConPolizasResponse | null = null;
  cruceLoading = false;
  cruceError: string | null = null;

  // Mismo patrón que conciliacion-real-panel.component.ts (Fix 2/4, review 4R
  // sdd/conciliacion-bancaria-estado-cuenta-real): cancela cualquier request en
  // vuelo si el usuario cambia de filtro/corrida antes de que responda.
  private _cancelarEnVuelo$ = new Subject<void>();

  constructor(private service: BankConciliacionRealService) {}

  ngOnInit(): void {
    this._cargarHistorial();
  }

  ngOnDestroy(): void {
    this._cancelarEnVuelo$.next();
    this._cancelarEnVuelo$.complete();
  }

  onFiltroChange(): void {
    this._cancelarEnVuelo$.next();
    this.runIdSeleccionado = null;
    this.cruce = null;
    this.cruceError = null;
    this._cargarHistorial();
  }

  private _cargarHistorial(): void {
    if (!this.banco || !this.year || !this.month) { this.historial = []; return; }
    const filtroSolicitado = this._filtroActual();

    this.historialLoading = true;
    this.historialError   = null;
    this.service.listarCorridas(this.banco, this.year, this.month)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: (lista) => {
          this.historialLoading = false;
          if (!this._sigueVigente(filtroSolicitado)) return;
          this.historial = lista;
        },
        error: (err) => {
          this.historialLoading = false;
          if (!this._sigueVigente(filtroSolicitado)) return;
          this.historialError = err?.error?.error || 'Error al cargar el historial de corridas';
        },
      });
  }

  verCruce(item: ConciliacionRealRunListItem): void {
    if (this.cruceLoading && this.runIdSeleccionado === item.runId) return;

    this.runIdSeleccionado = item.runId;
    this.cruce        = null;
    this.cruceLoading  = true;
    this.cruceError    = null;

    this.service.obtenerCrucePolizas(item.runId)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: (cruce) => {
          this.cruceLoading = false;
          if (this.runIdSeleccionado !== item.runId) return; // el usuario ya eligió otra corrida
          this.cruce = cruce;
        },
        error: (err) => {
          this.cruceLoading = false;
          if (this.runIdSeleccionado !== item.runId) return;
          this.cruceError = err?.error?.error || 'Error al cargar el cruce con pólizas';
        },
      });
  }

  mesLabel(month: number): string {
    return this.MESES.find(m => m.value === month)?.label ?? String(month);
  }

  private _filtroActual(): { banco: string; year: number; month: number } {
    return { banco: this.banco, year: this.year, month: this.month };
  }

  private _sigueVigente(f: { banco: string; year: number; month: number }): boolean {
    return this.banco === f.banco && this.year === f.year && this.month === f.month;
  }
}
