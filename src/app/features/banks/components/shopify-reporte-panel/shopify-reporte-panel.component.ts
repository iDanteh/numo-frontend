import { Component, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, takeUntil } from 'rxjs/operators';
import { BankService } from '../../../../core/services/bank.service';
import {
  ShopifyReporte, ShopifyReporteEstatus, ShopifyReporteUploadResultado, ShopifyCandidatoMovimiento,
} from '../../../../core/models/shopify-reporte.model';

// shopify-reporte-panel — design.md "Frontend: new shopify-reporte-panel + source selector
// inside the Reportes tab (parametrize netpay-reporte-panel rejected: that component ~900
// lines is coupled to Kore, folios, batch export and the job socket)". A diferencia de Netpay,
// el matching es SIEMPRE 1:1 (sin folios, buckets ni jobs en background): el upload es
// SÍNCRONO — se sube y el resultado completo llega en la misma respuesta HTTP, sin socket ni
// polling. "Revertir" NO tiene botón propio acá (a diferencia de Netpay): el mismo mecanismo
// ya existente del chip "✕ Desvincular" en erp-modal (banks:erp:unlink) dispara el hook
// shopify-reporte-revert.service.js server-side — agregar un 2do camino para la misma acción
// no aporta nada nuevo, solo duplica superficie de UI/tests.
@Component({
  standalone: false,
  selector: 'app-shopify-reporte-panel',
  templateUrl: './shopify-reporte-panel.component.html',
  styleUrls: ['./shopify-reporte-panel.component.css'],
})
export class ShopifyReportePanelComponent implements OnChanges, OnDestroy {
  @Input() visible = false;

  view: 'lista' | 'detalle' = 'lista';

  // ── Lista ──────────────────────────────────────────────────────────────────
  reportes: ShopifyReporte[] | null = null;
  loadingLista = false;
  listaError: string | null = null;
  filtroEstatus: ShopifyReporteEstatus | '' = '';
  mostrarOcultos = false;
  fechaDesde = '';
  fechaHasta = '';
  search = '';
  private _search$ = new Subject<string>();
  private _destroy$ = new Subject<void>();

  // ── Carga (dropzone) — síncrona, sin jobs ni progreso por socket ────────────
  selectedFile: File | null = null;
  isDragging = false;
  uploading = false;
  uploadError: string | null = null;
  uploadResultado: ShopifyReporteUploadResultado | null = null;

  // ── Detalle ──────────────────────────────────────────────────────────────────
  reporteActivo: ShopifyReporte | null = null;

  reevaluando = false;
  reevaluarError: string | null = null;

  // ── Resolver — a lo sumo 1 movimiento (el modelo solo tiene movementIdConfirmado, no un
  // array, a diferencia de NetpayMatch) ───────────────────────────────────────────────────
  resolviendo = false;
  resolverJustificacion = '';
  resolverCandidatos: ShopifyCandidatoMovimiento[] = [];
  resolverCandidatosLoading = false;
  resolverCandidatosError: string | null = null;
  resolverSeleccion = new Set<string>();
  resolverEnviando = false;
  resolverError: string | null = null;

  // ── Rechazar — motivo OBLIGATORIO (deviation vs. Netpay, ver shopify-reporte.service.js) ──
  rechazando = false;
  rechazarMotivo = '';
  rechazarEnviando = false;
  rechazarError: string | null = null;

  // ── Ocultar (soft-delete) / Restaurar ───────────────────────────────────────────────────
  pideOcultar = false;
  motivoOcultar = '';
  ocultando = false;
  ocultarError: string | null = null;
  restaurando = false;
  restaurarError: string | null = null;

  constructor(private bankService: BankService) {
    this._search$.pipe(
      debounceTime(400),
      distinctUntilChanged(),
      takeUntil(this._destroy$),
    ).subscribe(() => this.cargarLista());
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible'] && this.visible) this._reset();
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  private _reset(): void {
    this.view = 'lista';
    this.reportes = null;
    this.listaError = null;
    this.filtroEstatus = '';
    this.mostrarOcultos = false;
    this.fechaDesde = '';
    this.fechaHasta = '';
    this.search = '';
    this.selectedFile = null;
    this.uploadError = null;
    this.uploadResultado = null;
    this.reporteActivo = null;
    this._cerrarResolverEstado();
    this._cerrarRechazarEstado();
    this.pideOcultar = false;
    this.motivoOcultar = '';
    this.ocultarError = null;
    this.restaurarError = null;
    this.cargarLista();
  }

  // ── Lista ──────────────────────────────────────────────────────────────────
  cargarLista(): void {
    this.loadingLista = true;
    this.listaError = null;
    this.bankService.listarShopifyReportes(
      this.filtroEstatus || undefined, this.mostrarOcultos || undefined,
      this.fechaDesde || undefined, this.fechaHasta || undefined,
      this.search.trim() || undefined,
    ).subscribe({
      next: (res) => {
        this.reportes = res.reportes;
        this.loadingLista = false;
      },
      error: (err) => {
        this.listaError = err?.error?.error || 'Error al cargar los reportes de Shopify';
        this.loadingLista = false;
      },
    });
  }

  cambiarFiltro(estatus: ShopifyReporteEstatus | ''): void {
    this.filtroEstatus = estatus;
    this.cargarLista();
  }

  toggleMostrarOcultos(): void {
    this.mostrarOcultos = !this.mostrarOcultos;
    this.cargarLista();
  }

  cambiarRangoFechas(rango: { fechaInicio: string; fechaFin: string }): void {
    this.fechaDesde = rango.fechaInicio;
    this.fechaHasta = rango.fechaFin;
    this.cargarLista();
  }

  onBuscarChange(valor: string): void {
    this.search = valor;
    this._search$.next(valor);
  }

  // ── Carga ──────────────────────────────────────────────────────────────────
  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    this._setFile(file);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging = false;
    const file = event.dataTransfer?.files[0];
    if (file && /\.csv$/i.test(file.name)) this._setFile(file);
  }

  onDragOver(event: DragEvent): void { event.preventDefault(); this.isDragging = true; }
  onDragLeave(): void { this.isDragging = false; }

  private _setFile(file: File | null): void {
    this.selectedFile = file;
    this.uploadError = null;
    this.uploadResultado = null;
    if (file) this.subir();
  }

  // Síncrono (design.md "Upload: sync 200") — sin llamadas a Kore, CSVs pequeños, el
  // resultado completo de cargarReporte() llega en la misma respuesta HTTP.
  subir(): void {
    if (!this.selectedFile || this.uploading) return;
    this.uploading = true;
    this.uploadError = null;
    this.bankService.uploadShopifyReporte(this.selectedFile).subscribe({
      next: (resultado) => {
        this.uploadResultado = resultado;
        this.uploading = false;
        this.selectedFile = null;
        this.cargarLista();
      },
      error: (err) => {
        this.uploading = false;
        this.uploadError = err?.error?.error || 'Error al subir el archivo CSV';
      },
    });
  }

  // ── Navegación lista <-> detalle ─────────────────────────────────────────────
  abrirDetalle(reporte: ShopifyReporte): void {
    this.reporteActivo = reporte;
    this.view = 'detalle';
    this._cerrarResolverEstado();
    this._cerrarRechazarEstado();
  }

  volver(): void {
    this.view = 'lista';
    this.reporteActivo = null;
    this.cargarLista();
  }

  // ── Reevaluar ────────────────────────────────────────────────────────────────
  reevaluar(): void {
    if (!this.reporteActivo || this.reevaluando) return;
    this.reevaluando = true;
    this.reevaluarError = null;
    this.bankService.reevaluarShopifyReporte(this.reporteActivo._id).subscribe({
      next: (res) => {
        this.reporteActivo = res.reporte;
        this.reevaluando = false;
      },
      error: (err) => {
        this.reevaluando = false;
        this.reevaluarError = err?.error?.error || 'Error al reevaluar este reporte';
      },
    });
  }

  // ── Resolver ─────────────────────────────────────────────────────────────────
  abrirResolver(): void {
    if (!this.reporteActivo) return;
    this.resolviendo = true;
    this.resolverJustificacion = '';
    this.resolverSeleccion = new Set<string>();
    this.resolverError = null;
    this._cargarResolverCandidatos(this.reporteActivo._id);
  }

  private _cargarResolverCandidatos(id: string): void {
    this.resolverCandidatosLoading = true;
    this.resolverCandidatosError = null;
    this.bankService.buscarCandidatosShopifyReporte(id, 'ventana').subscribe({
      next: (res) => {
        this.resolverCandidatos = res.candidatos;
        this.resolverCandidatosLoading = false;
      },
      error: (err) => {
        this.resolverCandidatosError = err?.error?.error || 'Error al buscar candidatos para este reporte';
        this.resolverCandidatosLoading = false;
      },
    });
  }

  cerrarResolver(): void {
    this._cerrarResolverEstado();
  }

  private _cerrarResolverEstado(): void {
    this.resolviendo = false;
    this.resolverJustificacion = '';
    this.resolverCandidatos = [];
    this.resolverCandidatosLoading = false;
    this.resolverCandidatosError = null;
    this.resolverSeleccion = new Set<string>();
    this.resolverEnviando = false;
    this.resolverError = null;
  }

  puedeResolver(): boolean {
    return this.resolverJustificacion.trim().length > 0 && !this.resolverEnviando;
  }

  // Cardinalidad de reporte: a lo sumo 1 movimiento — elegir uno nuevo reemplaza al anterior.
  toggleSeleccionCandidato(movementId: string): void {
    if (this.resolverSeleccion.has(movementId)) {
      this.resolverSeleccion.delete(movementId);
      return;
    }
    this.resolverSeleccion = new Set([movementId]);
  }

  confirmarResolver(): void {
    if (!this.reporteActivo || !this.puedeResolver()) return;
    this.resolverEnviando = true;
    this.resolverError = null;
    this.bankService.resolverShopifyReporte(this.reporteActivo._id, {
      justificacion: this.resolverJustificacion.trim(),
      movementIds: [...this.resolverSeleccion],
    }).subscribe({
      next: (res) => {
        this.reporteActivo = res.reporte;
        this._cerrarResolverEstado();
      },
      error: (err) => {
        this.resolverEnviando = false;
        this.resolverError = err?.error?.error || 'Error al resolver este reporte';
      },
    });
  }

  // ── Rechazar (motivo OBLIGATORIO) ────────────────────────────────────────────
  abrirRechazar(): void {
    this.rechazando = true;
    this.rechazarMotivo = '';
    this.rechazarError = null;
  }

  cerrarRechazar(): void {
    this._cerrarRechazarEstado();
  }

  private _cerrarRechazarEstado(): void {
    this.rechazando = false;
    this.rechazarMotivo = '';
    this.rechazarEnviando = false;
    this.rechazarError = null;
  }

  puedeRechazar(): boolean {
    return this.rechazarMotivo.trim().length > 0 && !this.rechazarEnviando;
  }

  confirmarRechazar(): void {
    if (!this.reporteActivo || !this.puedeRechazar()) return;
    this.rechazarEnviando = true;
    this.rechazarError = null;
    this.bankService.rechazarShopifyReporte(this.reporteActivo._id, this.rechazarMotivo.trim()).subscribe({
      next: (res) => {
        this.reporteActivo = res.reporte;
        this._cerrarRechazarEstado();
      },
      error: (err) => {
        this.rechazarEnviando = false;
        this.rechazarError = err?.error?.error || 'Error al rechazar este reporte';
      },
    });
  }

  // ── Ocultar (soft-delete, 2 pasos) / Restaurar ──────────────────────────────
  togglePedirOcultar(): void {
    this.pideOcultar = !this.pideOcultar;
    if (!this.pideOcultar) this.motivoOcultar = '';
  }

  confirmarOcultar(): void {
    if (!this.reporteActivo || this.ocultando) return;
    this.ocultando = true;
    this.ocultarError = null;
    this.bankService.eliminarShopifyReporte(this.reporteActivo._id, this.motivoOcultar.trim() || undefined).subscribe({
      next: (res) => {
        this.reporteActivo = res.reporte;
        this.pideOcultar = false;
        this.motivoOcultar = '';
        this.ocultando = false;
      },
      error: (err) => {
        this.ocultando = false;
        this.ocultarError = err?.error?.error || 'Error al ocultar este reporte';
      },
    });
  }

  restaurar(): void {
    if (!this.reporteActivo || this.restaurando) return;
    this.restaurando = true;
    this.restaurarError = null;
    this.bankService.restaurarShopifyReporte(this.reporteActivo._id).subscribe({
      next: (res) => {
        this.reporteActivo = res.reporte;
        this.restaurando = false;
      },
      error: (err) => {
        this.restaurando = false;
        this.restaurarError = err?.error?.error || 'Error al restaurar este reporte';
      },
    });
  }
}
