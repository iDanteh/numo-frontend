import { ChangeDetectorRef, Component, EventEmitter, HostListener, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { Subscription } from 'rxjs';
import { BankConciliacionRealService } from '../../../../core/services/bank-conciliacion-real.service';
import { PolizaConMovimientosDetalle, PolizaMovimientoDetalle } from '../../../../core/models/conciliacion-manual.model';

/**
 * Conciliación Manual — "ver movimientos de la póliza" (2026-12-30, pedido explícito
 * del usuario: "consultar los movimientos que tiene registrados dicha póliza", solo
 * visual, sombrear el registro exacto).
 *
 * Deliberadamente de SOLO LECTURA -- a diferencia de
 * conciliacion-manual-vincular-modal.component.ts (que sí persiste altas/bajas), acá no
 * hay ninguna acción: ni editar, ni cancelar, ni reemplazar cuenta. SÍ hace su propia
 * llamada HTTP (inyecta BankConciliacionRealService directamente, mismo criterio que
 * vincular-modal) en vez de que el container (conciliacion-manual-tabla.component.ts,
 * presentational puro) tenga que inyectar un servicio HTTP solo para este caso -- el
 * container únicamente guarda qué póliza/CxC se clickeó y pasa esos 3 `@Input()`.
 *
 * `OnInit`, no `OnChanges`: el container lo crea vía `*ngIf` cada vez que se abre una
 * póliza distinta (ver conciliacion-manual-tabla.component.html) -- una instancia nueva
 * por apertura, nunca se reutiliza cambiando sus `@Input()` en caliente, así que un solo
 * fetch al crearse alcanza (mismo criterio que vincular-modal con `ngOnInit`).
 *
 * `ChangeDetectorRef.markForCheck()` en el callback del HTTP (bug real reportado,
 * 2026-12-30): este modal vive DENTRO del template de
 * conciliacion-manual-tabla.component.ts, que es `ChangeDetectionStrategy.OnPush`. La
 * respuesta HTTP llega en un tick de zone.js posterior al que abrió el modal -- ese tick
 * SÍ dispara detección de cambios global, pero Angular la salta en TODO el subárbol del
 * ancestro OnPush porque nada volvió a marcarlo "dirty" (un click en cualquier parte de
 * esa pantalla sí lo hace, por eso la vista solo se actualizaba al interactuar).
 * `markForCheck()` marca dirty la cadena completa hasta la raíz, sin tener que tocar la
 * estrategia del ancestro ni la de este componente. */
@Component({
  standalone: false,
  selector: 'app-conciliacion-manual-poliza-movimientos-modal',
  templateUrl: './conciliacion-manual-poliza-movimientos-modal.component.html',
  styleUrls: ['./conciliacion-manual-poliza-movimientos-modal.component.css'],
})
export class ConciliacionManualPolizaMovimientosModalComponent implements OnInit, OnDestroy {
  @Input() polizaId!: number;
  @Input() serie: string | null = null;
  @Input() folioExterno: string | null = null;
  @Output() cerrado = new EventEmitter<void>();

  cargando = false;
  error: string | null = null;
  detalle: PolizaConMovimientosDetalle | null = null;

  private readonly destroy$ = new Subscription();

  constructor(
    private readonly bankConciliacionRealService: BankConciliacionRealService,
    private readonly _cdr: ChangeDetectorRef,
  ) {}

  ngOnInit(): void {
    this._cargar();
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

  private _cargar(): void {
    this.cargando = true;
    this.error = null;
    this.detalle = null;
    const sub = this.bankConciliacionRealService
      .obtenerMovimientosPoliza(this.polizaId, this.serie, this.folioExterno)
      .subscribe({
        next: (detalle) => {
          this.detalle = detalle;
          this.cargando = false;
          this._cdr.markForCheck();
        },
        error: (err: { error?: { error?: string } }) => {
          this.cargando = false;
          this.error = err?.error?.error || 'No se pudieron cargar los movimientos de esta póliza.';
          this._cdr.markForCheck();
        },
      });
    this.destroy$.add(sub);
  }

  /** Suma de `debe`/`haber` de todas las líneas -- una póliza real siempre balancea
   *  (ver poliza.service.js#validateBalance), mostrar el total ayuda a confirmarlo a
   *  simple vista sin tener que sumar a mano. */
  get totalDebe(): number {
    return (this.detalle?.movimientos ?? []).reduce((acc, m) => acc + m.debe, 0);
  }

  get totalHaber(): number {
    return (this.detalle?.movimientos ?? []).reduce((acc, m) => acc + m.haber, 0);
  }

  /** `centroCosto` llega como objeto ({clave,sucursal}, cuando el centro de costo
   *  resolvió contra el catálogo) o como string suelto (snapshot histórico sin
   *  catálogo) o `null` -- un solo lugar para no repetir el ternario en el template. */
  centroCostoLabel(m: PolizaMovimientoDetalle): string {
    if (!m.centroCosto) return '—';
    if (typeof m.centroCosto === 'string') return m.centroCosto;
    return `${m.centroCosto.clave} · ${m.centroCosto.sucursal}`;
  }

  serieFolioTicket(m: PolizaMovimientoDetalle): string {
    if (!m.serieVentaTicket && !m.folioVentaTicket) return '—';
    return `${m.serieVentaTicket ?? '—'}-${m.folioVentaTicket ?? '—'}`;
  }
}
