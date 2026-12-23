import { Component, OnInit } from '@angular/core';
import { PolizaService, DniCandidatos, PolizaDni, PolizaDniDetalle, DniCambio } from '../../core/services/poliza.service';
import { ToastService } from '../../core/services/toast.service';

type Modo = 'dni' | 'reversion';

/**
 * Un renglón de la tabla = una póliza generada (un Excel). Cada banco es una pestaña con su folio;
 * en la ventana de detalle se ven por banco.
 */
interface FilaDni {
  poliza: PolizaDni;
  tipo: Modo;
  bancos: { banco: string; cuenta: string; folio: number; total: number; movimientos: number }[];
  folio: number;
  folioFin: number;
  total: number;
  movimientos: number;
  concepto: string;
  identificados: DniCambio[];
  sinRevertir: number;
  totalSinRevertir: number;
}

const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];

/**
 * Pólizas DNI — depósitos no identificados (2026-12-21, pedido del usuario). Por periodo: los
 * depósitos que en Bancos siguen en "No identificado" o "Por conciliar" → una póliza por banco (una pestaña por
 * banco en el mismo Excel CONTPAQ), cargo al banco y abono a 2103030001. Reversión: los depósitos
 * de pólizas DNI que se identificaron en el periodo → cargo 2103030001 / abono banco.
 * Solo se registra: Bancos no cambia. Vista con el mismo patrón que Pólizas de Ingreso.
 */
@Component({
  standalone: false,
  selector: 'app-poliza-dni',
  templateUrl: './poliza-dni.component.html',
})
export class PolizaDniComponent implements OnInit {
  readonly meses = MESES.map((m, i) => ({ value: i + 1, label: m.charAt(0) + m.slice(1).toLowerCase() }));
  ejercicios: number[] = [];
  ejercicio = new Date().getFullYear();
  periodo = new Date().getMonth() + 1;
  /** Rango parcial opcional dentro del mes (vacío = mes completo). */
  rangoInicio = '';
  rangoFin = '';

  polizas: PolizaDni[] = [];
  filas: FilaDni[] = [];
  cargando = false;
  error: string | null = null;

  // Filtros (pills + estado + búsqueda), paginación local
  filtroTipo: '' | Modo = '';
  filtroEstado: '' | 'vigente' | 'cancelada' = 'vigente'; // por defecto solo vigentes (pedido del usuario)
  q = '';
  page = 1;
  readonly pageSize = 25;

  exportando = new Set<string>();
  actualizando = new Set<string>();
  actualizarModal = { show: false, poliza: null as PolizaDni | null };

  // Ventana de revisión antes de generar
  prev = {
    show: false, modo: 'dni' as Modo, cargando: false, generando: false,
    datos: null as DniCandidatos | null, folioInicial: null as number | null, abiertos: new Set<string>(),
  };

  // Ventana de detalle (depósitos de un banco de la póliza)
  det = { show: false, cargando: false, fila: null as FilaDni | null, datos: null as PolizaDniDetalle | null, banco: '' };

  cancelarModal = { show: false, poliza: null as PolizaDni | null, motivo: '', enviando: false };

  constructor(private polizaSvc: PolizaService, private toast: ToastService) {}

  ngOnInit(): void {
    const y = new Date().getFullYear();
    this.ejercicios = [y + 1, y, y - 1, y - 2];
    this.cargarLista();
  }

  // ── Periodo ────────────────────────────────────────────────────────────────
  get fechaInicio(): string {
    return this.rangoInicio || `${this.ejercicio}-${String(this.periodo).padStart(2, '0')}-01`;
  }

  get fechaFin(): string {
    if (this.rangoFin) return this.rangoFin;
    return new Date(Date.UTC(this.ejercicio, this.periodo, 0)).toISOString().slice(0, 10);
  }

  onPeriodoChange(): void {
    this.rangoInicio = '';
    this.rangoFin = '';
    this.page = 1;
  }

  onRango(e: { fechaInicio: string; fechaFin: string }): void {
    this.rangoInicio = e.fechaInicio || '';
    this.rangoFin = e.fechaFin || e.fechaInicio || '';
    this.page = 1;
  }

  // ── Lista ──────────────────────────────────────────────────────────────────
  cargarLista(): void {
    this.cargando = true;
    this.polizaSvc.dniListar().subscribe({
      next: r => { this.polizas = r; this.filas = this.armarFilas(r); this.cargando = false; this.goPage(this.page); },
      error: e => { this.error = e?.error?.message ?? 'No se pudo cargar la lista de pólizas DNI.'; this.cargando = false; },
    });
  }

  /** Se arma una vez al cargar (no en un getter: la detección de cambios corre en cada mousemove). */
  private armarFilas(polizas: PolizaDni[]): FilaDni[] {
    const res: FilaDni[] = [];
    for (const p of polizas) {
      const tipo: Modo = p.tipo === 'reversion' ? 'reversion' : 'dni';
      const folios = p.bancos.map(b => b.folio);
      const ids = p.identificadosDespues?.detalle ?? [];
      const sinRev = ids.filter(x => x.revertidoEn == null);
      res.push({
        poliza: p, tipo, bancos: p.bancos,
        folio: folios.length ? Math.min(...folios) : 0, folioFin: folios.length ? Math.max(...folios) : 0,
        total: p.total, movimientos: p.movimientos,
        concepto: this.conceptoDe(tipo, p.bancos.length === 1 ? p.bancos[0].banco : '', p.fechaInicio, p.fechaFin),
        identificados: ids, sinRevertir: sinRev.length, totalSinRevertir: sinRev.reduce((s, x) => s + x.monto, 0),
      });
    }
    return res;
  }

  /** La póliza cae en el mes (o rango) seleccionado: su periodo se cruza con él. */
  private enPeriodo(f: FilaDni): boolean {
    return f.poliza.fechaInicio <= this.fechaFin && f.poliza.fechaFin >= this.fechaInicio;
  }

  filasFiltradas(): FilaDni[] {
    const q = this.q.trim().toLowerCase();
    return this.filas.filter(f =>
      this.enPeriodo(f)
      && (!this.filtroTipo || f.tipo === this.filtroTipo)
      && (!this.filtroEstado || f.poliza.estado === this.filtroEstado)
      && (!q || `${this.numero(f)} ${f.concepto} ${f.bancos.map(b => `${b.banco} ${b.cuenta} ${b.folio}`).join(' ')}`.toLowerCase().includes(q)));
  }

  filasPagina(): FilaDni[] {
    const start = (this.page - 1) * this.pageSize;
    return this.filasFiltradas().slice(start, start + this.pageSize);
  }

  pages(): number {
    return Math.max(1, Math.ceil(this.filasFiltradas().length / this.pageSize));
  }

  cuenta(tipo: '' | Modo): number {
    return this.filas.filter(f => this.enPeriodo(f) && (!tipo || f.tipo === tipo) && (!this.filtroEstado || f.poliza.estado === this.filtroEstado)).length;
  }

  setTipo(t: '' | Modo): void {
    this.filtroTipo = this.filtroTipo === t ? '' : t;
    this.page = 1;
  }

  goPage(p: number): void {
    this.page = Math.min(Math.max(1, p), this.pages());
  }

  numero(f: FilaDni): string {
    const pre = f.tipo === 'reversion' ? 'RD' : 'DNI';
    return f.folioFin > f.folio ? `${pre}-${f.folio} a ${f.folioFin}` : `${pre}-${f.folio}`;
  }

  trackFila(_: number, f: FilaDni): string {
    return f.poliza._id;
  }

  conceptoDe(tipo: Modo, banco: string, ini: string, fin: string): string {
    const [a, m, d] = ini.split('-').map(Number);
    const [a2, m2, d2] = fin.split('-').map(Number);
    const ultimo = new Date(Date.UTC(a2, m2, 0)).getUTCDate();
    const mesCompleto = a === a2 && m === m2 && d === 1 && d2 === ultimo;
    const dd = (s: string) => s.split('-').reverse().join('/');
    const per = mesCompleto ? `${MESES[m - 1]} ${a}` : `DEL ${dd(ini)} AL ${dd(fin)}`;
    return `${tipo === 'reversion' ? 'REVERSION ' : ''}DEPOSITOS NO IDENTIFICADOS ${banco ? banco.toUpperCase() + ' ' : ''}${per}`;
  }

  // ── Revisión y generación ────────────────────────────────────────────────────
  abrirRevision(modo: Modo): void {
    this.prev = { show: true, modo, cargando: true, generando: false, datos: null, folioInicial: null, abiertos: new Set() };
    const obs = modo === 'reversion'
      ? this.polizaSvc.dniReversionCandidatos(this.fechaInicio, this.fechaFin)
      : this.polizaSvc.dniCandidatos(this.fechaInicio, this.fechaFin);
    obs.subscribe({
      next: r => { this.prev.datos = r; this.prev.cargando = false; },
      error: e => { this.prev.cargando = false; this.prev.show = false; this.error = e?.error?.message ?? 'No se pudieron traer los depósitos.'; },
    });
  }

  generar(): void {
    const p = this.prev;
    if (!p.datos?.bancos.length || p.generando) return;
    p.generando = true;
    const params = { fechaInicio: this.fechaInicio, fechaFin: this.fechaFin, folioInicial: p.folioInicial || null };
    const obs = p.modo === 'reversion' ? this.polizaSvc.dniReversionGenerar(params) : this.polizaSvc.dniGenerar(params);
    obs.subscribe({
      next: (r: { poliza: PolizaDni }) => {
        p.generando = false;
        p.show = false;
        const folios = r.poliza.bancos.map(b => `${b.banco} ${b.folio}`).join(', ');
        this.toast.success(`${p.modo === 'reversion' ? 'Reversión' : 'Póliza DNI'} registrada (${folios}).`);
        this.cargarLista();
        this.descargar(r.poliza);
      },
      error: e => { p.generando = false; this.toast.error(e?.error?.message ?? 'No se pudo generar la póliza.'); },
    });
  }

  // ── Detalle ──────────────────────────────────────────────────────────────────
  abrirDetalle(f: FilaDni): void {
    this.det = { show: true, cargando: true, fila: f, datos: null, banco: f.bancos[0]?.banco ?? '' };
    this.polizaSvc.dniDetalle(f.poliza._id).subscribe({
      next: r => { this.det.datos = r; this.det.cargando = false; },
      error: () => { this.det.cargando = false; this.toast.error('No se pudo abrir la póliza.'); },
    });
  }

  detalleBanco() {
    return this.det.datos?.bancos.find(b => b.banco === this.det.banco) ?? null;
  }

  identificadoDe(movFolio: string | null): DniCambio | undefined {
    return this.det.fila?.identificados.find(x => x.folio === movFolio && x.banco === this.det.banco);
  }

  // ── Excel / cancelar ─────────────────────────────────────────────────────────
  descargar(p: PolizaDni): void {
    if (this.exportando.has(p._id)) return;
    this.exportando.add(p._id);
    this.polizaSvc.dniExcel(p._id).subscribe({
      next: resp => {
        this.exportando.delete(p._id);
        const blob = resp.body;
        if (!blob) return;
        const nombre = /filename="([^"]+)"/.exec(resp.headers.get('Content-Disposition') ?? '')?.[1] ?? `Poliza_DNI_${p.fechaInicio}.xlsx`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nombre;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => { this.exportando.delete(p._id); this.toast.error('No se pudo descargar el Excel.'); },
    });
  }

  /** ↻ Actualizar: pide confirmación (si ya se importó en CONTPAQ hay que volver a importarla). */
  abrirActualizar(p: PolizaDni): void {
    this.actualizarModal = { show: true, poliza: p };
  }

  confirmarActualizar(): void {
    const p = this.actualizarModal.poliza;
    if (!p || this.actualizando.size) return;
    this.actualizarModal.show = false;
    this.actualizando.add(p._id);
    this.polizaSvc.dniActualizar(p._id).subscribe({
      next: r => {
        this.actualizando.delete(p._id);
        const fmt = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
        const cambio = r.antes.total === r.poliza.total && r.antes.movimientos === r.poliza.movimientos
          ? 'sin cambios'
          : `${r.antes.movimientos} → ${r.poliza.movimientos} depósitos, ${fmt(r.antes.total)} → ${fmt(r.poliza.total)}`;
        this.toast.success(`Póliza actualizada: ${cambio}.`);
        this.cargarLista();
      },
      error: e => { this.actualizando.delete(p._id); this.toast.error(e?.error?.message ?? 'No se pudo actualizar la póliza.'); },
    });
  }

  abrirCancelar(p: PolizaDni): void {
    this.cancelarModal = { show: true, poliza: p, motivo: '', enviando: false };
  }

  confirmarCancelar(): void {
    const p = this.cancelarModal.poliza;
    if (!p) return;
    this.cancelarModal.enviando = true;
    this.polizaSvc.dniCancelar(p._id, this.cancelarModal.motivo).subscribe({
      next: () => { this.cancelarModal.show = false; this.toast.success('Póliza cancelada: sus depósitos quedan libres para otra.'); this.cargarLista(); },
      error: e => { this.cancelarModal.enviando = false; this.toast.error(e?.error?.message ?? 'No se pudo cancelar.'); },
    });
  }

  alternar(set: Set<string>, k: string): void {
    if (set.has(k)) set.delete(k); else set.add(k);
  }

  folios(p: PolizaDni): string {
    return p.bancos.map(b => `${b.banco} ${b.folio}`).join(' · ');
  }

  estadoActualLabel(s: string | undefined): string {
    return ({ no_identificado: 'No identificado', identificado: 'Identificado', otros: 'Otros', reclasificado: 'Por conciliar', oculto: 'Oculto', eliminado: 'Eliminado' } as Record<string, string>)[s ?? ''] ?? (s ?? '');
  }
}
