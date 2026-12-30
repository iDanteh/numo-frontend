import { Component, OnDestroy, OnInit } from '@angular/core';
import { EMPTY, Subject, interval } from 'rxjs';
import { catchError, startWith, switchMap, takeUntil } from 'rxjs/operators';
import { Chart } from 'chart.js';
import zoomPlugin from 'chartjs-plugin-zoom';
import { SystemMonitorService } from '../../core/services/system-monitor.service';
import { ErrorHistorialPunto, EstadoSistema, HistorialPunto, RutaTop, SystemMonitorSnapshot, TipoDiagnosticoReinicio } from '../../core/models/system-monitor.model';

// Registrado acá (no solo en bank-corte-panel.component.ts) para que este módulo
// quede autocontenido sin depender de que Banks haya cargado antes — Chart.register
// es un singleton global y tolera llamarse más de una vez, pero el plugin exige
// habilitación explícita POR chart vía `plugins.zoom` (ver historialChartOptions
// más abajo) — sin eso queda registrado pero inerte, igual que datalabels en el
// componente de referencia.
Chart.register(zoomPlugin);

// Polling en vez de push (SSE/WebSocket) — ver la nota de arquitectura en
// numo-backend/src/system-monitor/system-monitor.routes.js: el JWT de Auth0 solo se
// inyecta en llamadas de HttpClient (AuthHttpInterceptor), nunca en EventSource. 5s
// es lo bastante frecuente para "¿está cayendo ahora mismo?" sin generar carga
// perceptible (1 request liviana cada 5s, mismo orden de magnitud que cualquier
// polling ya usado en el resto de la app).
const INTERVALO_POLL_MS = 5000;

@Component({
  standalone: false,
  selector: 'app-system-monitor',
  templateUrl: './system-monitor.component.html',
  styleUrls: ['./system-monitor.component.css'],
})
export class SystemMonitorComponent implements OnInit, OnDestroy {
  private destroy$ = new Subject<void>();

  snapshot: SystemMonitorSnapshot | null = null;
  loading = true;
  error = false;

  readonly chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false as const,
    scales: {
      x: { ticks: { maxTicksLimit: 12, font: { size: 10 } }, grid: { display: false } },
      y: { beginAtZero: true, ticks: { font: { size: 10 } } },
    },
    plugins: { legend: { display: true, position: 'bottom' as const, labels: { boxWidth: 10, font: { size: 11 } } } },
  };

  // Igual que chartOptions, más el plugin de zoom (rueda/pinch + pan en X) — SOLO
  // para los 2 charts de histórico (Histórico / Histórico de errores). El chart en
  // vivo de arriba refresca cada 5s; zoom ahí sería mala UX sobre datos que se
  // corren solos todo el tiempo, por eso queda deliberadamente afuera de este objeto
  // y chartOptions no se toca.
  readonly historialChartOptions = {
    ...this.chartOptions,
    plugins: { ...this.chartOptions.plugins, zoom: this.buildZoomPluginOptions() },
  };

  chartData: any = { labels: [], datasets: [] };

  // ── Histórico persistente (mejora #3) — mismo patrón de bloque colapsable con
  // localStorage que "Distribución por franja de tiempo" en bank-indicadores-panel.
  // Colapsado por default: a diferencia del panel en vivo (la razón de ser de esta
  // pantalla), el histórico es una consulta puntual, no algo que se mira siempre.
  private static readonly HISTORIAL_COLLAPSED_KEY = 'numo_system_monitor_historial_collapsed';
  historialCollapsed = this.readHistorialCollapsed();
  historialData: HistorialPunto[] | null = null;
  historialLoading = false;
  historialError = false;
  fechaInicioHistorial = '';
  fechaFinHistorial = '';
  historialChartData: any = { labels: [], datasets: [] };

  // ── Histórico de errores persistidos (5xx + negocio) — mismo patrón colapsable/fetch
  // perezoso que el histórico de resúmenes de arriba, sección aparte porque la
  // fuente (SystemMonitorErrorLog, un doc por error) y la forma de mostrarlo
  // (tabla, no gráfico) son distintas.
  private static readonly ERRORES_HISTORIAL_COLLAPSED_KEY = 'numo_system_monitor_errores_historial_collapsed';
  erroresHistorialCollapsed = this.readErroresHistorialCollapsed();
  erroresHistorialData: ErrorHistorialPunto[] | null = null;
  erroresHistorialLoading = false;
  erroresHistorialError = false;
  fechaInicioErroresHistorial = '';
  fechaFinErroresHistorial = '';
  // Agregado por hora a partir de erroresHistorialData (detalle fila-a-fila, ver
  // tabla) — la tabla sigue siendo la fuente de detalle, este chart es solo un
  // vistazo rápido de cuándo se concentraron los errores.
  errorHistorialChartData: any = { labels: [], datasets: [] };

  constructor(private service: SystemMonitorService) {}

  ngOnInit(): void {
    interval(INTERVALO_POLL_MS)
      .pipe(
        startWith(0),
        // El catchError va DENTRO del switchMap (envolviendo la petición interna),
        // no en el subscribe de afuera: un error ahí PROPAGA y completa toda la
        // suscripción — el interval externo dejaría de emitir PARA SIEMPRE, justo
        // cuando el backend con problemas es lo que este panel existe para mostrar.
        // Atrapándolo acá, el tick que falló se resuelve a EMPTY (no emite nada) y
        // el interval de afuera sigue vivo, reintentando en el próximo tick.
        switchMap(() => this.service.snapshot().pipe(
          catchError(() => {
            this.error = true;
            this.loading = false;
            return EMPTY;
          }),
        )),
        takeUntil(this.destroy$),
      )
      .subscribe((snap) => {
        this.snapshot = snap;
        this.error = false;
        this.loading = false;
        this.buildChart(snap);
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // ── Histórico persistente ────────────────────────────────────────────────
  toggleHistorial(): void {
    this.historialCollapsed = !this.historialCollapsed;
    try {
      localStorage.setItem(SystemMonitorComponent.HISTORIAL_COLLAPSED_KEY, String(this.historialCollapsed));
    } catch {
      // localStorage puede fallar en modo privado/cuota llena — la preferencia simplemente no persiste.
    }
    // Fetch perezoso (mismo criterio que el resto del proyecto): recién se pide
    // al expandir por primera vez, no en ngOnInit — es una consulta puntual, no
    // parte del refresco en vivo de arriba.
    if (!this.historialCollapsed && this.historialData === null) this.cargarHistorial();
  }

  onRangoHistorialChange(rango: { fechaInicio: string; fechaFin: string }): void {
    this.fechaInicioHistorial = rango.fechaInicio;
    this.fechaFinHistorial = rango.fechaFin;
    this.cargarHistorial();
  }

  cargarHistorial(): void {
    this.historialLoading = true;
    this.historialError = false;
    this.service.historial(this.fechaInicioHistorial || undefined, this.fechaFinHistorial || undefined)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (puntos) => {
          this.historialLoading = false;
          this.historialData = puntos;
          this.buildHistorialChart(puntos);
        },
        error: () => {
          this.historialLoading = false;
          this.historialError = true;
        },
      });
  }

  private buildHistorialChart(puntos: HistorialPunto[]): void {
    this.historialChartData = {
      labels: puntos.map(p => this.formatFechaHistorial(p.fecha)),
      datasets: [
        {
          label: 'Requests/min',
          data: puntos.map(p => p.requestsPorMinuto),
          borderColor: '#3b82f6',
          backgroundColor: 'rgba(59,130,246,.12)',
          fill: true,
          tension: .25,
          pointRadius: 0,
        },
        {
          label: 'Errores (último minuto de cada punto)',
          data: puntos.map(p => p.erroresUltimoMinuto),
          borderColor: '#c22525',
          backgroundColor: 'rgba(194,37,37,.12)',
          fill: true,
          tension: .25,
          pointRadius: 0,
        },
      ],
    };
  }

  formatFechaHistorial(iso: string): string {
    const d = new Date(iso);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm} ${this.formatHora(d.getTime())}`;
  }

  private readHistorialCollapsed(): boolean {
    try {
      const v = localStorage.getItem(SystemMonitorComponent.HISTORIAL_COLLAPSED_KEY);
      return v === null ? true : v === 'true';
    } catch {
      return true;
    }
  }

  // ── Histórico de errores ──────────────────────────────────────────────────
  toggleErroresHistorial(): void {
    this.erroresHistorialCollapsed = !this.erroresHistorialCollapsed;
    try {
      localStorage.setItem(SystemMonitorComponent.ERRORES_HISTORIAL_COLLAPSED_KEY, String(this.erroresHistorialCollapsed));
    } catch {
      // localStorage puede fallar en modo privado/cuota llena — la preferencia simplemente no persiste.
    }
    if (!this.erroresHistorialCollapsed && this.erroresHistorialData === null) this.cargarErroresHistorial();
  }

  onRangoErroresHistorialChange(rango: { fechaInicio: string; fechaFin: string }): void {
    this.fechaInicioErroresHistorial = rango.fechaInicio;
    this.fechaFinErroresHistorial = rango.fechaFin;
    this.cargarErroresHistorial();
  }

  cargarErroresHistorial(): void {
    this.erroresHistorialLoading = true;
    this.erroresHistorialError = false;
    this.service.erroresHistorial(this.fechaInicioErroresHistorial || undefined, this.fechaFinErroresHistorial || undefined)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (errores) => {
          this.erroresHistorialLoading = false;
          this.erroresHistorialData = errores;
          this.buildErroresHistorialChart(errores);
        },
        error: () => {
          this.erroresHistorialLoading = false;
          this.erroresHistorialError = true;
        },
      });
  }

  private readErroresHistorialCollapsed(): boolean {
    try {
      const v = localStorage.getItem(SystemMonitorComponent.ERRORES_HISTORIAL_COLLAPSED_KEY);
      return v === null ? true : v === 'true';
    } catch {
      return true;
    }
  }

  // Agrupa por HORA calendario (trunca cada `ts` a la hora) — el detalle fila-a-fila
  // sigue disponible en la tabla de abajo, esto es solo el vistazo rápido de cuándo
  // se concentraron los errores.
  private buildErroresHistorialChart(errores: ErrorHistorialPunto[]): void {
    if (errores.length === 0) {
      this.errorHistorialChartData = { labels: [], datasets: [] };
      return;
    }

    const MS_POR_HORA = 3_600_000;
    const porHora = new Map<number, number>();
    for (const e of errores) {
      const horaMs = Math.floor(new Date(e.ts).getTime() / MS_POR_HORA) * MS_POR_HORA;
      porHora.set(horaMs, (porHora.get(horaMs) ?? 0) + 1);
    }
    const horasOrdenadas = Array.from(porHora.keys()).sort((a, b) => a - b);

    this.errorHistorialChartData = {
      labels: horasOrdenadas.map((h) => this.formatFechaHistorial(new Date(h).toISOString())),
      datasets: [
        {
          label: 'Errores',
          data: horasOrdenadas.map((h) => porHora.get(h)),
          borderColor: '#c22525',
          backgroundColor: 'rgba(194,37,37,.12)',
          fill: true,
          tension: .25,
          pointRadius: 0,
        },
      ],
    };
  }

  private buildChart(snap: SystemMonitorSnapshot): void {
    this.chartData = {
      labels: snap.serieUltimaHora.map(p => this.formatHora(p.ts)),
      datasets: [
        {
          label: 'Requests/min',
          data: snap.serieUltimaHora.map(p => p.total),
          borderColor: '#3b82f6',
          backgroundColor: 'rgba(59,130,246,.12)',
          fill: true,
          tension: .25,
          pointRadius: 0,
        },
        {
          label: 'Errores 5xx',
          data: snap.serieUltimaHora.map(p => p.errores),
          borderColor: '#c22525',
          backgroundColor: 'rgba(194,37,37,.12)',
          fill: true,
          tension: .25,
          pointRadius: 0,
        },
      ],
    };
  }

  formatHora(tsMs: number): string {
    const d = new Date(tsMs);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  formatHoraIso(iso: string): string {
    return this.formatHora(new Date(iso).getTime());
  }

  formatUptime(segundos: number): string {
    const dias = Math.floor(segundos / 86400);
    const horas = Math.floor((segundos % 86400) / 3600);
    const minutos = Math.floor((segundos % 3600) / 60);
    if (dias > 0) return `${dias}d ${horas}h`;
    if (horas > 0) return `${horas}h ${minutos}m`;
    return `${minutos}m`;
  }

  bannerTexto(estado: EstadoSistema): string {
    if (estado === 'caido') return 'El sistema dejó de recibir tráfico o perdió la conexión a la base de datos — revisa de inmediato.';
    if (estado === 'degradado') return 'El sistema está funcionando, pero con señales de degradación (errores, latencia o una base de datos con problemas).';
    return '';
  }

  toneEstado(estado: EstadoSistema): 'good' | 'warn' | 'critical' {
    if (estado === 'caido') return 'critical';
    if (estado === 'degradado') return 'warn';
    return 'good';
  }

  // El corte "critical" (10) DEBE coincidir con UMBRAL_TASA_ERROR_DEGRADADO (0.10)
  // en numo-backend/src/system-monitor/system-monitor.service.js — no hay forma de
  // compartir la constante entre Angular y Node, así que un cambio ahí requiere
  // actualizar este número a mano.
  toneTasaError(pct: number): 'good' | 'warn' | 'critical' {
    if (pct > 10) return 'critical';
    if (pct > 2) return 'warn';
    return 'good';
  }

  // El corte "critical" (200) DEBE coincidir con UMBRAL_LAG_DEGRADADO_MS en
  // numo-backend/src/system-monitor/system-monitor.service.js — mismo criterio
  // que toneTasaError() de arriba.
  toneLag(ms: number): 'good' | 'warn' | 'critical' {
    if (ms > 200) return 'critical';
    if (ms > 80) return 'warn';
    return 'good';
  }

  toneConexion(estado: 'conectado' | 'desconectado'): 'good' | 'critical' {
    return estado === 'conectado' ? 'good' : 'critical';
  }

  // El corte "critical" (load1 > cores) DEBE coincidir con la condición de CPU en
  // calcularEstadoGeneral() (system-monitor.service.js) — mismo criterio de
  // sincronización manual que toneTasaError()/toneLag() de arriba. cores<=0
  // (Windows en dev) nunca da "critical" por diseño.
  toneCpu(load1: number, cores: number): 'good' | 'warn' | 'critical' {
    if (cores <= 0) return 'good';
    if (load1 > cores) return 'critical';
    if (load1 > cores * 0.7) return 'warn';
    return 'good';
  }

  toneMemHost(usadoPct: number): 'good' | 'warn' | 'critical' {
    if (usadoPct > 90) return 'critical';
    if (usadoPct > 75) return 'warn';
    return 'good';
  }

  // ── Zoom (Histórico / Histórico de errores) — mismo patrón que
  // bank-corte-panel.component.ts: zoom/pan solo en X, resetZoom() vía
  // Chart.getChart(canvas) (no depende de la API interna de ng2-charts).
  private buildZoomPluginOptions(): any {
    return {
      pan: { enabled: true, mode: 'x' as const },
      zoom: { wheel: { enabled: true }, pinch: { enabled: true }, mode: 'x' as const },
    };
  }

  resetZoom(...canvases: (HTMLCanvasElement | undefined)[]): void {
    for (const canvas of canvases) {
      if (canvas) (Chart.getChart(canvas) as any)?.resetZoom?.();
    }
  }

  // ── IPs recientes ──────────────────────────────────────────────────────────
  formatRutasTop(rutas: RutaTop[]): string {
    return rutas.map((r) => `${r.path} (${r.count})`).join(', ');
  }

  // ── Diagnóstico de reinicio (SIGKILL/OOM silencioso vs. despliegue vs. crash) ──
  toneReinicio(tipo: TipoDiagnosticoReinicio): 'good' | 'warn' | 'critical' {
    if (tipo === 'caida_silenciosa') return 'critical';
    if (tipo === 'crash_detectado') return 'warn';
    return 'good'; // 'despliegue' / 'arranque_normal' / 'desconocido'
  }

  reinicioTexto(tipo: TipoDiagnosticoReinicio): string {
    switch (tipo) {
      case 'despliegue':        return 'Reinicio por despliegue';
      case 'crash_detectado':   return 'El proceso se cayó solo (excepción no manejada)';
      case 'caida_silenciosa':  return 'Caída sin aviso — posible OOM o kill forzado';
      case 'arranque_normal':   return 'Arranque normal';
      default:                  return 'No se pudo diagnosticar el último reinicio';
    }
  }
}
