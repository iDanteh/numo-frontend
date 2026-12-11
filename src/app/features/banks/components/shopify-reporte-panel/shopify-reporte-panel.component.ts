import { Component, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';
import { Subject, TimeoutError } from 'rxjs';
import { debounceTime, distinctUntilChanged, takeUntil, timeout } from 'rxjs/operators';
import { BankService } from '../../../../core/services/bank.service';
import {
  ShopifyReporte, ShopifyReporteEstatus, ShopifyReporteUploadResultado, ShopifyCandidatoMovimiento,
} from '../../../../core/models/shopify-reporte.model';

// Fix 1 (BLOCKER, review 4R sdd/shopify-conciliacion-payouts): BankService.uploadShopifyReporte()
// usa ApiService.uploadFiles(), que no tiene timeout propio — un backend colgado dejaba
// "Subiendo…" indefinidamente. Mismo criterio de timeout por request que
// conciliacion-real-panel.component.ts (TIMEOUT_CORRER_MS = 300000ms): generoso pero finito —
// el CSV acá es chico y el matching síncrono 1:1, pero igual puede colgarse por un backend
// caído o saturado.
const TIMEOUT_SUBIR_MS = 300000;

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

  // Fix 1 (BLOCKER) + Fix 3 (CRITICAL, review 4R sdd/shopify-conciliacion-payouts): cancela
  // cualquier request HTTP en vuelo (subir/cargarLista/reevaluar/confirmarResolver/
  // confirmarRechazar/confirmarOcultar/restaurar/_cargarResolverCandidatos). Se dispara tanto
  // en ngOnChanges() cuando `visible` pasa a false como en ngOnDestroy() — el padre
  // <app-netpay-panel> (netpay-panel.component.html) NUNCA destruye este componente vía *ngIf
  // al cerrar el sidebar: banks.component.ts#closeNetpayPanel() solo pone
  // showNetpayPanel=false, sin tocar tab/fuenteReportes, así que <app-shopify-reporte-panel>
  // sigue vivo en el DOM con el mismo [visible] computado, solo que ahora en false. Sin esto,
  // una respuesta tardía de un request ya "cerrado" para el usuario podía seguir pisando
  // reportes/reporteActivo de un panel que el usuario ya no está viendo.
  //
  // Deliberadamente DISTINTO de _destroy$ (de arriba): ese Subject arma el debounce de
  // búsqueda UNA sola vez en el constructor — si lo completáramos (o next()áramos) al ocultar
  // el panel, el debounce quedaría cortado para siempre y la búsqueda dejaría de funcionar al
  // reabrir. _cancelarEnVuelo$ en cambio solo cancela suscripciones por-request (se vuelve a
  // usar con takeUntil en cada llamada nueva), así que un next() repetido no rompe nada.
  private _cancelarEnVuelo$ = new Subject<void>();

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
    if (!changes['visible']) return;
    if (this.visible) {
      this._reset();
    } else {
      // Fix 3 (CRITICAL): ver comentario de _cancelarEnVuelo$ — este es el único momento en
      // que el cierre real del sidebar padre llega a este componente.
      this._cancelarEnVuelo$.next();
    }
  }

  ngOnDestroy(): void {
    this._cancelarEnVuelo$.next();
    this._cancelarEnVuelo$.complete();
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
    // Fix 2 (CRITICAL, review 4R sdd/shopify-conciliacion-payouts): capturamos a qué filtro
    // pertenece ESTE request — si estatus/ocultos/fechas/búsqueda cambian mientras sigue en
    // vuelo (incluida la búsqueda debounced, que llama acá), la respuesta ya no corresponde
    // al filtro actual y pisaría la lista con datos obsoletos.
    const filtroSolicitado = this._filtroActual();

    this.loadingLista = true;
    this.listaError = null;
    this.bankService.listarShopifyReportes(
      this.filtroEstatus || undefined, this.mostrarOcultos || undefined,
      this.fechaDesde || undefined, this.fechaHasta || undefined,
      this.search.trim() || undefined,
    ).pipe(takeUntil(this._cancelarEnVuelo$)).subscribe({
      next: (res) => {
        this.loadingLista = false;
        if (!this._sigueVigente(filtroSolicitado)) return;
        this.reportes = res.reportes;
      },
      error: (err) => {
        this.loadingLista = false;
        if (!this._sigueVigente(filtroSolicitado)) return;
        this.listaError = err?.error?.error || 'Error al cargar los reportes de Shopify';
      },
    });
  }

  /** Fix 2 — snapshot del filtro al momento de disparar cargarLista(). */
  private _filtroActual(): {
    filtroEstatus: ShopifyReporteEstatus | ''; mostrarOcultos: boolean;
    fechaDesde: string; fechaHasta: string; search: string;
  } {
    return {
      filtroEstatus: this.filtroEstatus, mostrarOcultos: this.mostrarOcultos,
      fechaDesde: this.fechaDesde, fechaHasta: this.fechaHasta, search: this.search,
    };
  }

  /** Fix 2 — true si el filtro actual del componente sigue siendo el mismo que cuando se
   *  disparó el request (si el usuario ya cambió estatus/ocultos/fechas/búsqueda, la
   *  respuesta se descarta en vez de pisar una lista que ya pertenece a otro filtro). */
  private _sigueVigente(f: {
    filtroEstatus: ShopifyReporteEstatus | ''; mostrarOcultos: boolean;
    fechaDesde: string; fechaHasta: string; search: string;
  }): boolean {
    return this.filtroEstatus === f.filtroEstatus && this.mostrarOcultos === f.mostrarOcultos
      && this.fechaDesde === f.fechaDesde && this.fechaHasta === f.fechaHasta && this.search === f.search;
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
    // Nota no bloqueante (review 4R sdd/shopify-conciliacion-payouts): antes, elegir un 2do
    // CSV mientras subir() seguía en vuelo sobreescribía selectedFile en silencio y subir()
    // hacía no-op por el guard `uploading` — el usuario veía el archivo nuevo "aceptado" en
    // la UI pero en realidad nunca se subía. Ahora se avisa explícitamente y NO se reemplaza
    // el archivo que ya está en curso.
    if (file && this.uploading) {
      this.uploadError = 'Ya hay una carga en curso — esperá a que termine antes de elegir otro archivo.';
      return;
    }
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
    this.bankService.uploadShopifyReporte(this.selectedFile)
      .pipe(timeout(TIMEOUT_SUBIR_MS), takeUntil(this._cancelarEnVuelo$))
      .subscribe({
        next: (resultado) => {
          this.uploadResultado = resultado;
          this.uploading = false;
          this.selectedFile = null;
          this.cargarLista();
        },
        error: (err) => {
          this.uploading = false;
          // Fix 1 (BLOCKER): el timeout de arriba evita quedar colgado en "Subiendo…" para
          // siempre; acá mostramos un mensaje claro y dejamos reintentar (selectedFile no se
          // limpia en el error, así que el usuario puede volver a intentar).
          if (err instanceof TimeoutError) {
            this.uploadError = 'El servidor tardó demasiado en responder (más de 5 minutos). Puedes reintentar.';
            return;
          }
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
    this.bankService.reevaluarShopifyReporte(this.reporteActivo._id)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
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
    this.bankService.buscarCandidatosShopifyReporte(id, 'ventana')
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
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
    }).pipe(takeUntil(this._cancelarEnVuelo$)).subscribe({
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
    this.bankService.rechazarShopifyReporte(this.reporteActivo._id, this.rechazarMotivo.trim())
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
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
    this.bankService.eliminarShopifyReporte(this.reporteActivo._id, this.motivoOcultar.trim() || undefined)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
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
    this.bankService.restaurarShopifyReporte(this.reporteActivo._id)
      .pipe(takeUntil(this._cancelarEnVuelo$))
      .subscribe({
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
