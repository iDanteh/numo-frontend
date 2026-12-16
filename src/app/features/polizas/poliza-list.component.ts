import { Component, OnInit, OnDestroy, HostListener } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Subject, EMPTY, forkJoin } from 'rxjs';
import { takeUntil, debounceTime, switchMap, map, timeout, catchError } from 'rxjs/operators';
import { PolizaService, Poliza, PolizaTipo, PolizaEstado, CfdiAlertInfo, CfdiMetaInfo, CuentaPuentePendiente, FacturasTardiasMap, SinTimbrarPorPolizaMap, FiltroSinTimbrar } from '../../core/services/poliza.service';
import { CfdiMappingService, CfdiMappingRule, PolizaPropuesta, GenerarYGuardarResult, GenerarPorSucursalResult, GenerarPorDiaResult, BalanzaPreliminar, BalanzaCuenta, BalanceGeneral, BalanzaCuentaDetalle, BalanzaCuentaCfdi, PolizaUso } from '../../core/services/cfdi-mapping.service';
import { AccountPlanService, AccountPlan } from '../../core/services/account-plan.service';
import { CentrosCostoService, CentroCosto } from '../../core/services/centros-costo.service';
import { CfdiService } from '../../core/services/cfdi.service';
import { CFDI } from '../../core/models/cfdi.model';
import { ToastService } from '../../core/services/toast.service';
import { EntidadActivaService } from '../../core/services/entidad-activa.service';
import { PeriodoActivoService } from '../../core/services/periodo-activo.service';
import { AuthService } from '../../core/services/auth.service';
import { SatFacade } from '../../core/facades';

@Component({
  standalone: false,
  selector: 'app-poliza-list',
  templateUrl: './poliza-list.component.html',
})
export class PolizaListComponent implements OnInit, OnDestroy {
  private destroy$ = new Subject<void>();

  // ── Lista ──────────────────────────────────────────────────────────────────
  polizas:    Poliza[] = [];
  pagination = { total: 0, page: 1, limit: 15, pages: 0 };
  loading    = false;
  filterForm: FormGroup;

  // ── Contexto activo ────────────────────────────────────────────────────────
  ejercicioActual?: number;
  periodoActual?:   number;
  rfcActual?:       string;

  // ── Selector de ejercicio/periodo (además del chip de solo lectura) ────────
  ejerciciosDisponibles: number[] = [];
  periodosPorEjercicio = new Map<number, { value: number; label: string }[]>();
  // true hasta que llegan las opciones del select — evita mostrarlo vacío y
  // que "salte" al valor ya seleccionado (ejercicioActual/periodoActual, que
  // llegan de inmediato de PeriodoActivoService) recién cuando responda el HTTP.
  loadingPeriodosDisponibles = true;

  get periodosDelEjercicioActual(): { value: number; label: string }[] {
    return this.ejercicioActual != null ? (this.periodosPorEjercicio.get(this.ejercicioActual) ?? []) : [];
  }

  // ── Modal editor ───────────────────────────────────────────────────────────
  showModal    = false;
  editingId:   number | null = null;
  viewMode     = false;
  saving       = false;
  modalError:  string | null = null;

  // ── Modal confirmación ─────────────────────────────────────────────────────
  showConfirm      = false;
  confirmTitle     = '';
  confirmMsg       = '';
  confirmBtn       = '';
  confirmClass     = '';
  confirmIcon      = '';
  confirmShowMotivo = false;
  confirmMotivo     = '';
  // Checkbox opcional del modal de "Revertir a borrador" — si el usuario
  // desmarca, se conserva el cruce banco-real ya resuelto en vez de deshacerlo.
  confirmShowRevertirCuentas = false;
  confirmRevertirCuentas     = true;
  private confirmCb: (() => void) | null = null;

  polizaForm:  FormGroup;
  movimientos: {
    cuentaId:    number | null;
    cuenta:      AccountPlan | null;
    concepto:    string;
    serie:       string;
    ventaFecha:  string;
    centroCosto: string;
    debe:        number | null;
    haber:       number | null;
    cfdiUuid:          string;
    rfcTercero:        string;
    _sinRegla?:        boolean;
    cuentaFaltante?:   boolean;
    comparisonStatus?: string | null;
    reglaNombre?:      string | null;
    reglaId?:          number | null;
    tipoOrigen?:       string | null;
    regla?: {
      id:              number;
      nombre:          string;
      prioridad:       number;
      tipoComprobante: string | null;
      metodoPago:      string | null;
      formaPago:       string | null;
      isActive:        boolean;
    } | null;
  }[] = [];

  // ── Búsqueda de cuentas ────────────────────────────────────────────────────
  cuentaSearch:    string[] = [];
  cuentaResults:   AccountPlan[][] = [];
  private cuentaSearch$ = new Subject<{ i: number; term: string }>();

  // ── Catálogos ──────────────────────────────────────────────────────────────
  readonly tiposPoliza = [
    { value: 'I', label: 'Ingreso' },
    { value: 'E', label: 'Egreso' },
    { value: 'P', label: 'Pago' },
  ];

  readonly Math  = Math;
  readonly meses = [
    { value: 1, label: 'Enero' }, { value: 2, label: 'Febrero' }, { value: 3, label: 'Marzo' },
    { value: 4, label: 'Abril' }, { value: 5, label: 'Mayo' },    { value: 6, label: 'Junio' },
    { value: 7, label: 'Julio' }, { value: 8, label: 'Agosto' },  { value: 9, label: 'Septiembre' },
    { value: 10, label: 'Octubre' }, { value: 11, label: 'Noviembre' }, { value: 12, label: 'Diciembre' },
  ];

  // ── Selector de ejercicio/periodo ────────────────────────────────────────────
  // Mismo catálogo liviano (PeriodoFiscalSimple) que ya usa descarga-manual.component
  // -- refleja los ejercicios/periodos realmente configurados, no un 1-12 fijo.
  private cargarPeriodosDisponibles(): void {
    // Variante liviana (sin las agregaciones de stats/CFDIs de Mongo que trae
    // listPeriodosFiscales(), usadas solo por el dashboard de Ejercicios) --
    // este selector solo necesita ejercicio/periodo, y la versión completa
    // podía tardar segundos, dejando el select vacío hasta que respondiera.
    this.satFacade.listPeriodosFiscalesSimple().pipe(takeUntil(this.destroy$)).subscribe({
      next: (res) => {
        const map = new Map<number, { value: number; label: string }[]>();
        for (const p of (res.data ?? [])) {
          if (p.periodo === null) continue;
          if (!map.has(p.ejercicio)) map.set(p.ejercicio, []);
          // Ignorar p.label (texto libre en PeriodoFiscal, guardado de forma
          // inconsistente -- algunos periodos lo traen con año incluido, ej.
          // "Junio 2026", y otros ni lo tienen) -- el año ya se ve en el select
          // de Ejercicio, así que aquí siempre se genera el nombre del mes solo.
          map.get(p.ejercicio)!.push({ value: p.periodo, label: this.meses.find(m => m.value === p.periodo)?.label ?? String(p.periodo) });
        }
        for (const meses of map.values()) meses.sort((a, b) => a.value - b.value);
        this.periodosPorEjercicio = map;
        this.ejerciciosDisponibles = [...map.keys()].sort((a, b) => b - a);
        if (this.ejercicioActual != null && !this.ejerciciosDisponibles.includes(this.ejercicioActual)) {
          this.ejerciciosDisponibles = [this.ejercicioActual, ...this.ejerciciosDisponibles].sort((a, b) => b - a);
        }
        this.loadingPeriodosDisponibles = false;
      },
      error: () => { this.loadingPeriodosDisponibles = false; },
    });
  }

  // periodoSvc.set() dispara la suscripción a periodoActivo$ (arriba en ngOnInit),
  // que actualiza ejercicioActual/periodoActual y recarga la lista -- no hace
  // falta duplicar esa lógica aquí.
  onEjercicioChangeSelector(): void {
    if (this.ejercicioActual == null) return;
    const meses = this.periodosPorEjercicio.get(this.ejercicioActual) ?? [];
    const periodo = meses.some(m => m.value === this.periodoActual) ? this.periodoActual : meses[meses.length - 1]?.value;
    this.periodoSvc.set(this.ejercicioActual, periodo ?? null);
  }

  onPeriodoChangeSelector(): void {
    if (this.ejercicioActual == null) return;
    this.periodoSvc.set(this.ejercicioActual, this.periodoActual ?? null);
  }

  generando          = false;
  descargandoReporte = false;
  exportandoContpaq  = false;
  exportandoZip      = false;
  tipoCfdi: 'I' | 'E' | 'P' = 'I';
  propuestaMeta: PolizaPropuesta['_meta'] | null = null;
  generarAviso: GenerarYGuardarResult | null = null;

  // ── Generación por sucursal / por día ──────────────────────────────────────
  // 'todas' = una sola póliza mezclando todas las sucursales (comportamiento previo)
  // 'porSucursal' = una póliza separada por cada sucursal con CFDIs pendientes
  // 'porDia' = una póliza separada por cada día del rango (o del mes completo)
  // 'porDiaYSucursal' = una póliza por cada combinación día+sucursal
  // <id numérico como string> = una sola póliza, solo de esa sucursal
  centrosCosto: CentroCosto[] = [];
  // Arranca vacío (2026-09-25): las opciones 'todas'/'porSucursal'/'porDia'/
  // 'porDiaYSucursal' se ocultaron del selector — hay que elegir una sucursal.
  modoGeneracion = '';
  resultadoPorSucursal: GenerarPorSucursalResult | null = null;
  resultadoPorDia: GenerarPorDiaResult | null = null;
  // Rango de fechas opcional — acota cualquiera de los modos anteriores a un
  // subconjunto de días del periodo en vez de procesar el mes completo.
  fechaInicio = '';
  fechaFin    = '';

  // Filtro opcional por forma de pago — solo aplica en Cobranza (tipoCfdi='P').
  // Mismas categorías que `FORMA_PAGO_A_CATEGORIA` en el backend.
  formaPagoFiltro = '';

  // Modos que generan varias pólizas (no una sola) — ahí aplica el botón de
  // exportar todo junto en un ZIP en vez de abrir cada póliza para exportarla.
  get modoEsMultiPoliza(): boolean {
    return this.modoGeneracion === 'porSucursal' || this.modoGeneracion === 'porDia' || this.modoGeneracion === 'porDiaYSucursal';
  }

  // ── Tabs ───────────────────────────────────────────────────────────────────
  activeTab: 'polizas' | 'sintimbrar' | 'reglas' | 'balanza' | 'balance' | 'saldos' = 'polizas';

  // ── Balanza preliminar ─────────────────────────────────────────────────────
  balanza:                      BalanzaPreliminar | null = null;
  balanzaLoading                = false;
  balanzaTipoCfdi               = '';          // '' = todos, 'I', 'E', 'P'
  balanzaFiltro                 = '';          // búsqueda en tabla
  balanzaExcluirPagosSustitutos        = false; // excluye tipo P tipoRelacion='04' (igual que CONTPAQi)
  balanzaExcluirAplicacionesAnticipos  = false; // excluye tipo I/E tipoRelacion='07' (anticipo ya contado en periodo anterior)
  balanzaExcluirReclasificaciones      = false; // excluye CFDIs cuyo mes de fecha no coincide con el periodo asignado
  balanzaIncluirFechaCruzada           = false; // agrega CFDIs de otros periodos cuya fecha sí corresponde al mes
  balanzaExcluirMesesPosteriores       = false; // quita CFDIs del periodo con fecha en meses siguientes (reclasificaciones de mar/abr/may)
  exportandoBalanza             = false;
  exportandoSustitutos          = false;
  exportandoAnticipos           = false;
  generandoCierreIVA            = false;

  // ── Modal detalle de cuenta ────────────────────────────────────────────────
  cuentaDetalle:        BalanzaCuentaDetalle | null = null;
  cuentaDetalleLoading  = false;
  cuentaDetalleFiltro   = '';

  get cuentaDetalleCfdisFiltrados(): BalanzaCuentaCfdi[] {
    if (!this.cuentaDetalle) return [];
    const q = this.cuentaDetalleFiltro.toLowerCase().trim();
    if (!q) return this.cuentaDetalle.cfdis;
    // Soporta búsqueda por serie-folio tipo "A0-2260100011"
    const serieFolioMatch = q.match(/^([^-]+)-(.+)$/);
    return this.cuentaDetalle.cfdis.filter(c => {
      if ((c.uuid || '').toLowerCase().includes(q)) return true;
      if ((c.rfcEmisor  || '').toLowerCase().includes(q)) return true;
      if ((c.rfcReceptor || '').toLowerCase().includes(q)) return true;
      if ((c.folio || '').toLowerCase().includes(q)) return true;
      if ((c.reglaNombre || '').toLowerCase().includes(q)) return true;
      if (serieFolioMatch) {
        const serieCfdi = (c.serie || '').toLowerCase();
        const folioCfdi = (c.folio || '').toLowerCase();
        if (serieCfdi === serieFolioMatch[1] && folioCfdi.startsWith(serieFolioMatch[2])) return true;
      }
      return false;
    });
  }

  abrirDetalleCuenta(cuenta: BalanzaCuenta): void {
    if (!this.balanza || !this.rfcActual || !this.ejercicioActual || !this.periodoActual) return;
    this.cuentaDetalle        = null;
    this.cuentaDetalleFiltro  = '';
    this.cuentaDetalleLoading = true;
    this.cfdiMappingSvc.balanzaCuentaCfdis({
      rfc:      this.rfcActual,
      ejercicio: this.ejercicioActual,
      periodo:   this.periodoActual,
      cuentaCodigo: cuenta.codigo,
      tipoCfdi:                     this.balanzaTipoCfdi || undefined,
      excluirPagosSustitutos:       this.balanzaExcluirPagosSustitutos,
      excluirAplicacionesAnticipos: this.balanzaExcluirAplicacionesAnticipos,
      excluirReclasificaciones:     this.balanzaExcluirReclasificaciones,
      incluirFechaCruzada:          this.balanzaIncluirFechaCruzada,
      excluirMesesPosteriores:      this.balanzaExcluirMesesPosteriores,
    }).subscribe({
      next:  d => { this.cuentaDetalle = d; this.cuentaDetalleLoading = false; },
      error: () => { this.cuentaDetalleLoading = false; },
    });
  }

  cerrarDetalleCuenta(): void {
    this.cuentaDetalle        = null;
    this.cuentaDetalleCfdiSel = null;
  }

  // ── Sub-modal: CFDI + Regla seleccionados desde drill-down ─────────────────
  cuentaDetalleCfdiSel: BalanzaCuentaCfdi | null = null;

  abrirCfdiDesdeDetalle(cfdi: BalanzaCuentaCfdi): void {
    this.cuentaDetalleCfdiSel = cfdi;
  }

  cerrarCfdiDesdeDetalle(): void {
    this.cuentaDetalleCfdiSel = null;
  }

  get balanzaCuentasFiltradas(): BalanzaCuenta[] {
    if (!this.balanza) return [];
    const q = this.balanzaFiltro.toLowerCase().trim();
    if (!q) return this.balanza.cuentas;
    return this.balanza.cuentas.filter(c =>
      c.codigo.toLowerCase().includes(q) || c.nombre.toLowerCase().includes(q),
    );
  }

  // Agrupación por tipo de cuenta con subtotales
  // IMPORTANTE: los subtotales usan solo cuentas hoja (!esAgrupadora) para evitar
  // doble conteo — las cuentas padre ya incluyen el saldo acumulado de sus hijos.
  get balanzaGrupos(): { tipo: string; cuentas: BalanzaCuenta[]; sub: { saldoInicial: number; debe: number; haber: number; saldo: number; movCount: number } }[] {
    const tipoOrder = ['Activo', 'Pasivo', 'Capital', 'Ingreso', 'Gasto', 'Costo'];
    const cuentas   = this.balanzaCuentasFiltradas;
    const map       = new Map<string, BalanzaCuenta[]>();
    for (const c of cuentas) {
      const t = c.tipo || 'Otros';
      if (!map.has(t)) map.set(t, []);
      map.get(t)!.push(c);
    }
    const ordered = [
      ...tipoOrder.filter(t => map.has(t)),
      ...[...map.keys()].filter(t => !tipoOrder.includes(t)),
    ];
    return ordered.map(tipo => {
      const cs   = map.get(tipo)!;
      const hoja = cs.filter(c => !c.esAgrupadora);
      const sub  = hoja.reduce(
        (a, c) => ({
          saldoInicial: a.saldoInicial + (c.saldoInicial ?? 0),
          debe:         a.debe + c.debe,
          haber:        a.haber + c.haber,
          saldo:        a.saldo + c.saldo,
          movCount:     a.movCount + (c.movCount ?? 0),
        }),
        { saldoInicial: 0, debe: 0, haber: 0, saldo: 0, movCount: 0 },
      );
      return { tipo, cuentas: cs, sub };
    });
  }

  // Naturaleza anormal: saldo contrario al esperado por tipo de cuenta
  private readonly TIPOS_DEUDOR   = ['Activo', 'Gasto', 'Costo'];
  private readonly TIPOS_ACREEDOR = ['Pasivo', 'Capital', 'Ingreso'];

  isNaturalezaAnormal(c: BalanzaCuenta): boolean {
    if (Math.abs(c.saldo) < 0.005) return false;           // saldo cero: no anormal
    if (this.TIPOS_DEUDOR.includes(c.tipo)   && c.saldo < 0) return true;  // activo/gasto con saldo acreedor
    if (this.TIPOS_ACREEDOR.includes(c.tipo) && c.saldo > 0) return true;  // pasivo/capital/ingreso con saldo deudor
    return false;
  }

  get balanzaAnormalesCount(): number {
    return this.balanzaCuentasFiltradas.filter(c => this.isNaturalezaAnormal(c)).length;
  }

  // Totales de las cuentas mostradas (respeta filtro)
  get balanzaTotalesFiltrados() {
    const t = this.balanzaGrupos.reduce(
      (a, g) => ({
        saldoInicial: Math.round((a.saldoInicial + g.sub.saldoInicial) * 100) / 100,
        debe:         Math.round((a.debe         + g.sub.debe)         * 100) / 100,
        haber:        Math.round((a.haber        + g.sub.haber)        * 100) / 100,
        saldo:        Math.round((a.saldo        + g.sub.saldo)        * 100) / 100,
        movCount:     a.movCount + g.sub.movCount,
      }),
      { saldoInicial: 0, debe: 0, haber: 0, saldo: 0, movCount: 0 },
    );
    if (Math.abs(t.debe - t.haber) <= 0.01) {
      const max = Math.max(t.debe, t.haber);
      t.debe  = max;
      t.haber = max;
    }
    return t;
  }

  // ── Balance General ────────────────────────────────────────────────────────
  balanceG:          BalanceGeneral | null = null;
  balanceGLoading    = false;
  exportandoBalanceG = false;

  cargarBalanceGeneral(): void {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    this.balanceGLoading = true;
    this.balanceG        = null;
    this.cfdiMappingSvc.balanceGeneral({
      rfc:       this.rfcActual,
      ejercicio: this.ejercicioActual,
      periodo:   this.periodoActual,
    }).pipe(timeout(120000)).subscribe({
      next:  (b) => { this.balanceG = b; this.balanceGLoading = false; },
      error: (err) => {
        this.balanceGLoading = false;
        this.toast.error(err?.error?.error || 'Error al generar balance general');
      },
    });
  }

  async exportarBalanceGeneral(): Promise<void> {
    if (!this.balanceG || this.exportandoBalanceG) return;
    this.exportandoBalanceG = true;
    try {
      const ExcelJS = await import('exceljs').then(m => m.default ?? m);
      const bg = this.balanceG;
      const { ejercicio, periodo } = bg.meta;
      const mesLabel = this.meses.find(m => m.value === periodo)?.label ?? '';

      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Balance General', { views: [{ state: 'frozen', ySplit: 3 }] });

      const HDR_ACTIVO  = '059669';
      const HDR_PASIVO  = '7C3AED';
      const SUBHDR_BG   = 'F0FDF4';
      const SUBHDR_BG2  = 'F5F3FF';
      const borderThin  = { style: 'thin' as const, color: { argb: 'FFD1D5DB' } };
      const borders     = { top: borderThin, left: borderThin, bottom: borderThin, right: borderThin };

      ws.columns = [
        { width: 14 }, { width: 38 }, { width: 16 },
        { width: 2  },
        { width: 14 }, { width: 38 }, { width: 16 },
      ];

      // Fila 1: Título
      ws.mergeCells('A1:G1');
      const t = ws.getCell('A1');
      t.value = `BALANCE GENERAL — ${ejercicio} · ${mesLabel}`;
      t.font  = { bold: true, size: 14, color: { argb: 'FF1E40AF' } };
      t.alignment = { horizontal: 'center', vertical: 'middle' };
      ws.getRow(1).height = 28;

      // Fila 2: Meta
      ws.mergeCells('A2:G2');
      const m2 = ws.getCell('A2');
      m2.value = `${bg.meta.totalCfdis} CFDIs procesados · ${bg.meta.sinRegla} sin regla · ${bg.totales.cuadra ? '✓ Cuadra' : '✗ No cuadra'}`;
      m2.font  = { size: 9, color: { argb: bg.totales.cuadra ? 'FF059669' : 'FFDC2626' } };
      m2.alignment = { horizontal: 'center' };
      ws.getRow(2).height = 16;

      // Fila 3: Encabezados columnas
      const row3 = ws.getRow(3);
      row3.height = 20;
      ['Código','Cuenta','Saldo'].forEach((h, i) => {
        const cell = row3.getCell(i + 1);
        cell.value = h;
        cell.font  = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + HDR_ACTIVO } };
        cell.alignment = { vertical: 'middle', horizontal: i === 2 ? 'right' : 'left' };
        cell.border = borders;
      });
      ['Código','Cuenta','Saldo'].forEach((h, i) => {
        const cell = row3.getCell(i + 5);
        cell.value = h;
        cell.font  = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + HDR_PASIVO } };
        cell.alignment = { vertical: 'middle', horizontal: i === 2 ? 'right' : 'left' };
        cell.border = borders;
      });

      let rowA = 4; // cursor activo (lado izquierdo)
      let rowP = 4; // cursor pasivo (lado derecho)

      const addSubHeader = (rowIdx: number, label: string, isLeft: boolean, bg: string) => {
        const colStart = isLeft ? 1 : 5;
        const r = ws.getRow(rowIdx);
        r.height = 17;
        for (let c = 0; c < 3; c++) {
          const cell = r.getCell(colStart + c);
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + bg } };
          cell.border = borders;
        }
        r.getCell(colStart).value = label;
        r.getCell(colStart).font = { bold: true, size: 10 };
      };

      const addCuentaRow = (rowIdx: number, c: BalanzaCuenta, monto: number, isLeft: boolean) => {
        const colStart = isLeft ? 1 : 5;
        const r = ws.getRow(rowIdx);
        r.height = 14;
        r.getCell(colStart).value     = c.codigo;
        r.getCell(colStart + 1).value = c.nombre;
        r.getCell(colStart + 2).value = monto;
        r.getCell(colStart + 2).numFmt = '#,##0.00';
        r.getCell(colStart + 2).alignment = { horizontal: 'right' };
        [0, 1, 2].forEach(i => { r.getCell(colStart + i).border = borders; });
      };

      const addTotalRow = (rowIdx: number, label: string, total: number, isLeft: boolean, color: string) => {
        const colStart = isLeft ? 1 : 5;
        const r = ws.getRow(rowIdx);
        r.height = 16;
        [0, 1, 2].forEach(i => {
          const cell = r.getCell(colStart + i);
          cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color } };
          cell.font   = { bold: true, size: 10 };
          cell.border = borders;
        });
        r.getCell(colStart).value     = label;
        r.getCell(colStart + 2).value = total;
        r.getCell(colStart + 2).numFmt = '#,##0.00';
        r.getCell(colStart + 2).alignment = { horizontal: 'right' };
      };

      // ── ACTIVO (izquierda) ──
      addSubHeader(rowA++, 'ACTIVO', true, SUBHDR_BG);
      bg.activo.cuentas.forEach(c => addCuentaRow(rowA++, c, c.saldo, true));
      addTotalRow(rowA++, 'TOTAL ACTIVO', bg.totales.activo, true, 'D1FAE5');

      // ── PASIVO (derecha) ──
      addSubHeader(rowP++, 'PASIVO', false, SUBHDR_BG2);
      bg.pasivo.cuentas.forEach(c => addCuentaRow(rowP++, c, Math.abs(c.saldo), false));
      addTotalRow(rowP++, 'TOTAL PASIVO', bg.pasivo.total, false, 'EDE9FE');

      // ── CAPITAL (derecha) ──
      addSubHeader(rowP++, 'CAPITAL', false, SUBHDR_BG2);
      bg.capital.cuentas.forEach(c => addCuentaRow(rowP++, c, Math.abs(c.saldo), false));
      addTotalRow(rowP++, 'TOTAL CAPITAL', bg.capital.total, false, 'EDE9FE');

      // ── RESULTADO DEL EJERCICIO (derecha) ──
      addSubHeader(rowP++, 'RESULTADO DEL EJERCICIO', false, SUBHDR_BG2);
      bg.resultados.ingresos.cuentas.forEach(c => addCuentaRow(rowP++, c, Math.abs(c.saldo), false));
      addSubHeader(rowP++, '  Menos: Gastos', false, 'FFF7ED');
      bg.resultados.gastos.cuentas.forEach(c => addCuentaRow(rowP++, c, c.saldo, false));
      addTotalRow(rowP++, bg.resultados.utilidad >= 0 ? 'UTILIDAD DEL EJERCICIO' : 'PÉRDIDA DEL EJERCICIO',
        Math.abs(bg.resultados.utilidad), false, bg.resultados.utilidad >= 0 ? 'D1FAE5' : 'FEE2E2');

      // ── TOTAL PASIVO + CAPITAL (derecha) ──
      rowP++;
      addTotalRow(rowP++, 'TOTAL PASIVO + CAPITAL', bg.totales.pasivoCapital, false,
        bg.totales.cuadra ? 'A7F3D0' : 'FECACA');

      const buf  = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href = url;
      a.download = `Balance_General_${ejercicio}_${String(periodo).padStart(2, '0')}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      this.exportandoBalanceG = false;
    }
  }

  cargarBalanza(): void {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    this.balanzaLoading = true;
    this.balanza        = null;
    this.cfdiMappingSvc.balanzaPreliminar({
      rfc:                    this.rfcActual,
      ejercicio:              this.ejercicioActual,
      periodo:                this.periodoActual,
      tipoCfdi:               this.balanzaTipoCfdi || undefined,
      excluirPagosSustitutos:       this.balanzaExcluirPagosSustitutos       || undefined,
      excluirAplicacionesAnticipos: this.balanzaExcluirAplicacionesAnticipos || undefined,
      excluirReclasificaciones:     this.balanzaExcluirReclasificaciones     || undefined,
      incluirFechaCruzada:          this.balanzaIncluirFechaCruzada          || undefined,
      excluirMesesPosteriores:      this.balanzaExcluirMesesPosteriores      || undefined,
    }).pipe(timeout(120000)).subscribe({
      next:  (b) => { this.balanza = b; this.balanzaLoading = false; },
      error: (err) => {
        this.balanzaLoading = false;
        this.toast.error(err?.error?.error || 'Error al generar balanza');
      },
    });
  }

  generarCierreIVA(): void {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    this.generandoCierreIVA = true;
    this.svc.generarCierreIVA({ rfc: this.rfcActual, ejercicio: this.ejercicioActual, periodo: this.periodoActual })
      .subscribe({
        next: (res) => {
          this.generandoCierreIVA = false;
          this.toast.success(`Cierre IVA generado y contabilizado — Póliza #${res.poliza.numero} | IVA: $${res.netIVA.toLocaleString('es-MX', { minimumFractionDigits: 2 })}`);
        },
        error: (err) => {
          this.generandoCierreIVA = false;
          this.toast.error(err?.error?.error || 'Error al generar cierre de IVA');
        },
      });
  }

  async exportarReporteAnticipos(): Promise<void> {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    this.exportandoAnticipos = true;
    try {
      const res = await this.cfdiMappingSvc.reporteAnticipos({
        rfc: this.rfcActual, ejercicio: this.ejercicioActual, periodo: this.periodoActual,
      }).toPromise();

      if (!res || res.total === 0) {
        this.toast.error('No hay aplicaciones de anticipos en este periodo');
        return;
      }

      const ExcelJS = await import('exceljs').then(m => m.default ?? m);
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Anticipos');

      const hdrBg = 'FF7C3AED'; const hdrFg = 'FFFFFFFF';
      const borderThin = { style: 'thin' as const, color: { argb: 'FFD1D5DB' } };
      const borders    = { top: borderThin, left: borderThin, bottom: borderThin, right: borderThin };

      ws.columns = [
        { width: 38 }, { width: 12 }, { width: 6 }, { width: 8 }, { width: 8 },
        { width: 14 }, { width: 16 }, { width: 16 }, { width: 14 }, { width: 30 }, { width: 38 },
      ];

      const hdrs = ['UUID', 'Serie-Folio', 'Tipo', 'Método', 'F.Pago', 'Fecha',
                    'SubTotal', 'Total', 'RFC Receptor', 'Nombre Receptor', 'UUID Relacionado'];
      const hRow = ws.getRow(1);
      hRow.height = 18;
      hdrs.forEach((h, i) => {
        const cell = hRow.getCell(i + 1);
        cell.value = h;
        cell.font  = { bold: true, color: { argb: hdrFg } };
        cell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: hdrBg } };
        cell.border = borders;
        cell.alignment = { vertical: 'middle' };
      });

      res.anticipos.forEach((a, idx) => {
        const row = ws.getRow(idx + 2);
        row.height = 14;
        const vals = [
          a.uuid, `${a.serie}-${a.folio}`, a.tipoComprobante, a.metodoPago, a.formaPago,
          new Date(a.fecha).toLocaleDateString('es-MX', { timeZone: 'UTC' }),
          a.subTotal, a.total, a.rfcReceptor, a.nombreReceptor, a.uuidRelacionado,
        ];
        vals.forEach((v, i) => {
          const cell = row.getCell(i + 1);
          cell.value = v;
          cell.border = borders;
          if (i === 6 || i === 7) { cell.numFmt = '#,##0.00'; cell.alignment = { horizontal: 'right' }; }
          if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F3FF' } };
        });
      });

      const mes = String(this.periodoActual).padStart(2, '0');
      const buf  = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href = url;
      a.download = `Anticipos_${this.ejercicioActual}_${mes}_${this.rfcActual}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      this.toast.success(`${res.total} aplicaciones de anticipos exportadas`);
    } catch (err) {
      this.toast.error('Error al generar el reporte de anticipos');
    } finally {
      this.exportandoAnticipos = false;
    }
  }

  async exportarReporteSustitutos(): Promise<void> {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    this.exportandoSustitutos = true;
    try {
      const res = await this.cfdiMappingSvc.reporteSustitutos({
        rfc: this.rfcActual, ejercicio: this.ejercicioActual, periodo: this.periodoActual,
      }).toPromise();

      if (!res || res.total === 0) {
        this.toast.error('No hay CFDIs sustitutos en este periodo');
        return;
      }

      const ExcelJS   = await import('exceljs').then(m => m.default ?? m);
      const wb        = new ExcelJS.Workbook();
      const borderThin = { style: 'thin' as const, color: { argb: 'FFD1D5DB' } };
      const borders    = { top: borderThin, left: borderThin, bottom: borderThin, right: borderThin };

      const hdrs = ['UUID', 'Serie-Folio', 'Tipo', 'Método', 'F.Pago',
                    'Fecha', 'SubTotal', 'Total', 'RFC Receptor', 'Nombre Receptor', 'UUID Original', 'Fuente rel.04'];
      const cols = [38, 14, 6, 8, 8, 14, 16, 16, 14, 30, 38, 14];

      const sheetDefs = [
        { nombre: 'Ingresos (I)',  datos: res.ingresos, color: 'FF1D4ED8', bg: 'FFDBEAFE' },
        { nombre: 'Egresos (E)',   datos: res.egresos,  color: 'FF15803D', bg: 'FFDCFCE7' },
        { nombre: 'Pagos (P)',     datos: res.pagos,    color: 'FF7C3AED', bg: 'FFEDE9FE' },
      ];

      for (const def of sheetDefs) {
        const ws = wb.addWorksheet(def.nombre);
        ws.columns = cols.map(w => ({ width: w }));

        // Encabezado de sección
        ws.mergeCells('A1:K1');
        const title = ws.getCell('A1');
        title.value = `${def.nombre} — ${res.total} sustitutos totales · ${def.datos.length} en esta categoría`;
        title.font  = { bold: true, size: 11, color: { argb: def.color } };
        title.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
        title.alignment = { horizontal: 'center', vertical: 'middle' };
        ws.getRow(1).height = 20;

        // Encabezados de columnas
        const hRow = ws.getRow(2);
        hRow.height = 16;
        hdrs.forEach((h, i) => {
          const cell = hRow.getCell(i + 1);
          cell.value = h;
          cell.font  = { bold: true, color: { argb: 'FFFFFFFF' } };
          cell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + def.color.slice(2) } };
          cell.border = borders;
          cell.alignment = { vertical: 'middle', horizontal: i >= 6 ? 'right' : 'left' };
        });

        // Datos
        def.datos.forEach((s: any, idx: number) => {
          const row = ws.getRow(idx + 3);
          row.height = 13;
          const vals = [
            s.uuid, `${s.serie}-${s.folio}`, s.tipoComprobante, s.metodoPago, s.formaPago,
            new Date(s.fecha).toLocaleDateString('es-MX', { timeZone: 'UTC' }),
            s.subTotal, s.total, s.rfcReceptor, s.nombreReceptor, s.uuidOriginal,
            s.enriquecido ? 'ERP (rel. faltante en SAT)' : 'SAT',
          ];
          vals.forEach((v, i) => {
            const cell = row.getCell(i + 1);
            cell.value = v;
            cell.border = borders;
            if (i === 6 || i === 7) { cell.numFmt = '#,##0.00'; cell.alignment = { horizontal: 'right' }; }
            if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
          });
        });

        // Total al final
        if (def.datos.length > 0) {
          const totRow = ws.getRow(def.datos.length + 3);
          totRow.height = 15;
          ws.mergeCells(`A${totRow.number}:F${totRow.number}`);
          const lbl = totRow.getCell(1);
          lbl.value = 'TOTAL';
          lbl.font  = { bold: true };
          lbl.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
          [7, 8].forEach(col => {
            const cell = totRow.getCell(col);
            const field = col === 7 ? 'subTotal' : 'total';
            cell.value = def.datos.reduce((s: number, r: any) => s + (r[field] || 0), 0);
            cell.numFmt = '#,##0.00';
            cell.font   = { bold: true };
            cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: def.bg } };
            cell.alignment = { horizontal: 'right' };
          });
        }
      }

      const mes  = String(this.periodoActual).padStart(2, '0');
      const buf  = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement('a');
      a.href     = url;
      a.download = `Sustitutos_${this.ejercicioActual}_${mes}_${this.rfcActual}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      this.toast.success(`${res.total} sustitutos exportados (I:${res.ingresos.length} E:${res.egresos.length} P:${res.pagos.length})`);
    } catch (err) {
      this.toast.error('Error al generar el reporte de sustitutos');
    } finally {
      this.exportandoSustitutos = false;
    }
  }

  async exportarBalanza(): Promise<void> {
    if (!this.balanza || this.exportandoBalanza) return;
    this.exportandoBalanza = true;
    try {
    const [ExcelJS, detalleResp] = await Promise.all([
      import('exceljs').then(m => m.default ?? m),
      this.cfdiMappingSvc.balanzaDetalleExport({
        rfc:      this.rfcActual!,
        ejercicio: this.ejercicioActual!,
        periodo:   this.periodoActual!,
        tipoCfdi:                     this.balanzaTipoCfdi || undefined,
        excluirPagosSustitutos:       this.balanzaExcluirPagosSustitutos,
        excluirAplicacionesAnticipos: this.balanzaExcluirAplicacionesAnticipos,
        excluirReclasificaciones:     this.balanzaExcluirReclasificaciones,
        incluirFechaCruzada:          this.balanzaIncluirFechaCruzada,
        excluirMesesPosteriores:      this.balanzaExcluirMesesPosteriores,
      }).toPromise(),
    ]);
    const entradas = detalleResp?.entradas ?? [];

    const { ejercicio, periodo } = this.balanza.meta;
    const mesLabel = this.meses.find(m => m.value === periodo)?.label ?? '';
    const nom      = `Balanza_Comprobacion_${ejercicio}_${String(periodo).padStart(2, '0')}`;
    const grupos   = this.balanzaGrupos;
    const totales  = this.balanzaTotalesFiltrados;

    // Helpers para split Deudor / Acreedor
    const deudor   = (v: number) => v > 0.005 ? v : (undefined as unknown as number);
    const acreedor = (v: number) => v < -0.005 ? Math.abs(v) : (undefined as unknown as number);

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Balanza', { views: [{ state: 'frozen', ySplit: 4 }] });

    const borderThin  = { style: 'thin'   as const, color: { argb: 'FFD1D5DB' } };
    const borderMed   = { style: 'medium' as const, color: { argb: 'FF4F46E5' } };
    const borders     = { top: borderThin, left: borderThin, bottom: borderThin, right: borderThin };
    const bordersHdr  = { top: borderMed,  left: borderMed,  bottom: borderMed,  right: borderMed  };
    const tipoColor: Record<string, string> = {
      Activo: 'FFDBEAFE', Pasivo: 'FFFCE7F3', Capital: 'FFD1FAE5',
      Ingreso: 'FFDCFCE7', Gasto: 'FFFEE2E2', Costo: 'FFFFF7ED',
    };
    const NUM_FMT = '#,##0.00';
    const HDR_BG  = 'FF4F46E5';
    const HDR_FG  = 'FFFFFFFF';

    // ── Fila 1: Empresa / RFC ────────────────────────────────────────────────
    ws.mergeCells('A1:H1');
    const r1 = ws.getCell('A1');
    r1.value     = `RFC: ${this.rfcActual ?? ''}`;
    r1.font      = { bold: true, size: 12 };
    r1.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 22;

    // ── Fila 2: Título / periodo ──────────────────────────────────────────────
    ws.mergeCells('A2:H2');
    const r2 = ws.getCell('A2');
    r2.value     = `Balanza de comprobación — ${mesLabel} ${ejercicio}`;
    r2.font      = { bold: true, size: 11, color: { argb: 'FF4F46E5' } };
    r2.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 18;

    // ── Fila 3: Grupos de encabezado ──────────────────────────────────────────
    ws.getRow(3).height = 16;
    // A3:B3 — span Cuenta / Nombre
    ws.mergeCells('A3:B3');
    // C3:D3 — Saldos Iniciales
    ws.mergeCells('C3:D3');
    // E3:F3 — Movimientos
    ws.mergeCells('E3:F3');
    // G3:H3 — Saldos Actuales
    ws.mergeCells('G3:H3');

    const grpHdrs: { cell: string; label: string }[] = [
      { cell: 'A3', label: 'Cuenta / Nombre' },
      { cell: 'C3', label: 'Saldos Iniciales' },
      { cell: 'E3', label: 'Movimientos' },
      { cell: 'G3', label: 'Saldos Actuales' },
    ];
    grpHdrs.forEach(({ cell, label }) => {
      const c  = ws.getCell(cell);
      c.value     = label;
      c.font      = { bold: true, size: 9, color: { argb: HDR_FG } };
      c.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: HDR_BG } };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      c.border    = bordersHdr;
    });

    // ── Fila 4: Subencabezados ────────────────────────────────────────────────
    ws.getRow(4).height = 18;
    const subHdrs = ['Cuenta', 'Nombre', 'Deudor', 'Acreedor', 'Cargos', 'Abonos', 'Deudor', 'Acreedor'];
    subHdrs.forEach((h, i) => {
      const cell = ws.getRow(4).getCell(i + 1);
      cell.value     = h;
      cell.font      = { bold: true, size: 9, color: { argb: HDR_FG } };
      cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: HDR_BG } };
      cell.alignment = { vertical: 'middle', horizontal: i >= 2 ? 'right' : 'left' };
      cell.border    = bordersHdr;
    });

    // ── Datos por grupo ───────────────────────────────────────────────────────
    let rowIdx = 5;

    for (const grupo of grupos) {
      // Encabezado de grupo
      const gr = ws.getRow(rowIdx++);
      gr.height = 14;
      ws.mergeCells(`A${gr.number}:H${gr.number}`);
      const gc = gr.getCell(1);
      gc.value     = grupo.tipo.toUpperCase();
      gc.font      = { bold: true, size: 9, color: { argb: 'FF374151' } };
      gc.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: tipoColor[grupo.tipo] ?? 'FFF3F4F6' } };
      gc.alignment = { horizontal: 'left', vertical: 'middle' };
      gc.border    = borders;

      // Filas de cuentas
      grupo.cuentas.forEach((c, i) => {
        const row  = ws.getRow(rowIdx++);
        row.height = 14;
        const anorm = this.isNaturalezaAnormal(c);
        const bg    = anorm ? 'FFFFF7ED' : (i % 2 === 1 ? 'FFF9FAFB' : 'FFFFFFFF');
        const si    = c.saldoInicial ?? 0;
        const sf    = c.saldo        ?? 0;

        const vals: (number | string | undefined)[] = [
          c.codigo, c.nombre,
          deudor(si),   acreedor(si),
          c.debe,        c.haber,
          deudor(sf),   acreedor(sf),
        ];
        vals.forEach((v, ci) => {
          const cell = row.getCell(ci + 1);
          cell.value     = v ?? null;
          cell.border    = borders;
          cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
          cell.alignment = { vertical: 'middle', horizontal: ci >= 2 ? 'right' : 'left' };
          if (ci >= 2) cell.numFmt = NUM_FMT;
          if (anorm && (ci === 2 || ci === 3 || ci === 6 || ci === 7)) {
            cell.font = { color: { argb: 'FFC2410C' } };
          }
        });
      });

      // Subtotal del grupo
      const sr = ws.getRow(rowIdx++);
      sr.height = 15;
      ws.mergeCells(`A${sr.number}:B${sr.number}`);
      const sl = sr.getCell(1);
      sl.value     = `Subtotal ${grupo.tipo}`;
      sl.font      = { bold: true, size: 9, color: { argb: 'FF4F46E5' } };
      sl.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2FF' } };
      sl.alignment = { horizontal: 'right', vertical: 'middle' };
      sl.border    = borders;

      const gsi = grupo.sub.saldoInicial;
      const gsf = grupo.sub.saldo;
      [
        { col: 3, val: deudor(gsi)   },
        { col: 4, val: acreedor(gsi) },
        { col: 5, val: grupo.sub.debe  },
        { col: 6, val: grupo.sub.haber },
        { col: 7, val: deudor(gsf)   },
        { col: 8, val: acreedor(gsf) },
      ].forEach(({ col, val }) => {
        const cell = sr.getCell(col);
        cell.value     = val ?? null;
        cell.numFmt    = NUM_FMT;
        cell.font      = { bold: true, color: { argb: 'FF4F46E5' } };
        cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF2FF' } };
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.border    = borders;
      });
    }

    // ── Sumas iguales ─────────────────────────────────────────────────────────
    const tr = ws.getRow(rowIdx);
    tr.height = 22;
    ws.mergeCells(`A${tr.number}:B${tr.number}`);
    const tl = tr.getCell(1);
    tl.value     = 'Sumas Iguales';
    tl.font      = { bold: true, size: 10, color: { argb: HDR_FG } };
    tl.alignment = { horizontal: 'right', vertical: 'middle' };
    tl.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: HDR_BG } };
    tl.border    = bordersHdr;

    const tsi = totales.saldoInicial;
    const tsf = totales.saldo;
    const cuadra = Math.abs(totales.debe - totales.haber) < 0.01;
    [
      { col: 3, val: deudor(tsi)   },
      { col: 4, val: acreedor(tsi) },
      { col: 5, val: totales.debe  },
      { col: 6, val: totales.haber },
      { col: 7, val: deudor(tsf)   },
      { col: 8, val: acreedor(tsf) },
    ].forEach(({ col, val }) => {
      const cell = tr.getCell(col);
      cell.value     = val ?? null;
      cell.numFmt    = NUM_FMT;
      cell.font      = { bold: true, size: 10, color: { argb: HDR_FG } };
      cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: cuadra ? 'FF15803D' : 'FFDC2626' } };
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
      cell.border    = bordersHdr;
    });

    ws.columns = [
      { width: 16 }, { width: 42 },
      { width: 16 }, { width: 16 },
      { width: 16 }, { width: 16 },
      { width: 16 }, { width: 16 },
    ];
    ws.autoFilter = { from: 'A4', to: 'H4' };

    // ── Hoja 2: Cuentas T ────────────────────────────────────────────────────
    const wsT = wb.addWorksheet('Cuentas T', { views: [{ state: 'frozen', ySplit: 3 }] });
    const HDR_T = 'FF1E40AF';

    wsT.mergeCells('A1:F1');
    const tHdr = wsT.getCell('A1');
    tHdr.value     = `Cuentas T — ${mesLabel} ${ejercicio}  |  RFC: ${this.rfcActual ?? ''}`;
    tHdr.font      = { bold: true, size: 11 };
    tHdr.alignment = { horizontal: 'center', vertical: 'middle' };
    wsT.getRow(1).height = 20;

    wsT.mergeCells('A2:B2'); wsT.getCell('A2').value = 'Cuenta / Nombre';
    wsT.mergeCells('C2:D2'); wsT.getCell('C2').value = 'DEBE (Cargo)';
    wsT.mergeCells('E2:F2'); wsT.getCell('E2').value = 'HABER (Abono)';
    ['A2','C2','E2'].forEach(addr => {
      const c = wsT.getCell(addr);
      c.font      = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
      c.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: HDR_T } };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      c.border    = bordersHdr;
    });
    wsT.getRow(2).height = 16;

    const tSubHdrs = ['Código', 'Nombre', 'Saldo Inicial', 'Cargos', 'Abonos', 'Saldo Final'];
    tSubHdrs.forEach((h, i) => {
      const cell = wsT.getRow(3).getCell(i + 1);
      cell.value     = h;
      cell.font      = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
      cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: HDR_T } };
      cell.alignment = { vertical: 'middle', horizontal: i >= 2 ? 'right' : 'left' };
      cell.border    = bordersHdr;
    });
    wsT.getRow(3).height = 16;

    let tRow = 4;
    for (const grupo of grupos) {
      const gr = wsT.getRow(tRow++);
      wsT.mergeCells(`A${gr.number}:F${gr.number}`);
      const gc = gr.getCell(1);
      gc.value     = grupo.tipo.toUpperCase();
      gc.font      = { bold: true, size: 9 };
      gc.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: tipoColor[grupo.tipo] ?? 'FFF3F4F6' } };
      gc.alignment = { horizontal: 'left', vertical: 'middle' };
      gc.border    = borders;
      gr.height    = 14;

      grupo.cuentas.forEach((c, i) => {
        const row = wsT.getRow(tRow++);
        row.height = 14;
        const si = c.saldoInicial ?? 0;
        const sf = c.saldo ?? 0;
        const bg = i % 2 === 1 ? 'FFF9FAFB' : 'FFFFFFFF';
        const vals: (string | number | null)[] = [c.codigo, c.nombre, si > 0 ? si : null, c.debe, c.haber, sf > 0 ? sf : null];
        vals.forEach((v, ci) => {
          const cell = row.getCell(ci + 1);
          cell.value     = v ?? null;
          cell.border    = borders;
          cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
          cell.alignment = { vertical: 'middle', horizontal: ci >= 2 ? 'right' : 'left' };
          if (ci >= 2) cell.numFmt = NUM_FMT;
        });
      });
    }
    wsT.columns = [{ width: 16 }, { width: 42 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 16 }];
    wsT.autoFilter = { from: 'A3', to: 'F3' };

    // ── Hoja 3: Desglose por regla ───────────────────────────────────────────
    const wsDes = wb.addWorksheet('Desglose', { views: [{ state: 'frozen', ySplit: 2 }] });
    const HDR_DES = 'FF065F46';
    const desHdrs = [
      'Cuenta', 'Nombre Cuenta', 'Tipo Cuenta',
      'UUID', 'Tipo', 'Fecha', 'Serie', 'Folio',
      'RFC Emisor', 'Emisor', 'RFC Receptor', 'Receptor',
      'Total', 'DEBE', 'HABER',
      'Regla', 'Por qué se aplicó',
    ];
    desHdrs.forEach((h, i) => {
      const cell = wsDes.getRow(1).getCell(i + 1);
      cell.value     = h;
      cell.font      = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
      cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: HDR_DES } };
      cell.alignment = { vertical: 'middle', horizontal: i >= 12 ? 'right' : 'left' };
      cell.border    = bordersHdr;
    });
    wsDes.getRow(1).height = 18;

    entradas.forEach((e, i) => {
      const row = wsDes.getRow(i + 2);
      row.height = 13;
      const bg = i % 2 === 1 ? 'FFF9FAFB' : 'FFFFFFFF';
      const vals: (string | number | Date | null)[] = [
        e.cuentaCodigo, e.cuentaNombre, e.cuentaTipo,
        e.uuid, e.tipoDeComprobante,
        e.fecha ? new Date(e.fecha) : null,
        e.serie, e.folio,
        e.rfcEmisor, e.emisorNombre, e.rfcReceptor, e.receptorNombre,
        e.total, e.debe, e.haber,
        e.reglaNombre, e.porQue?.join('; ') ?? '',
      ];
      vals.forEach((v, ci) => {
        const cell = row.getCell(ci + 1);
        cell.value  = v ?? null;
        cell.border = borders;
        cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.alignment = { vertical: 'middle', horizontal: ci >= 12 && ci <= 14 ? 'right' : 'left', wrapText: ci === 16 };
        if (ci >= 12 && ci <= 14) cell.numFmt = NUM_FMT;
        if (ci === 5 && v) cell.numFmt = 'DD/MM/YYYY';
      });
    });
    wsDes.columns = [
      { width: 14 }, { width: 34 }, { width: 12 },
      { width: 38 }, { width: 7  }, { width: 13 }, { width: 8 }, { width: 8 },
      { width: 16 }, { width: 28 }, { width: 16 }, { width: 28 },
      { width: 14 }, { width: 14 }, { width: 14 },
      { width: 34 }, { width: 50 },
    ];
    wsDes.autoFilter = { from: 'A1', to: `Q1` };

    // ── Hoja 4: Detalle CFDI ─────────────────────────────────────────────────
    const wsCfdi = wb.addWorksheet('Detalle CFDI', { views: [{ state: 'frozen', ySplit: 1 }] });
    const HDR_CFDI = 'FF4C1D95';
    const cfdiHdrs = [
      'UUID', 'Fecha', 'Tipo', 'Serie', 'Folio',
      'RFC Emisor', 'Emisor', 'RFC Receptor', 'Receptor',
      'SubTotal', 'Descuento', 'Total',
      'Método Pago', 'Forma Pago', 'Tasa IVA', 'Regla',
    ];
    cfdiHdrs.forEach((h, i) => {
      const cell = wsCfdi.getRow(1).getCell(i + 1);
      cell.value     = h;
      cell.font      = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
      cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: HDR_CFDI } };
      cell.alignment = { vertical: 'middle', horizontal: i >= 9 && i <= 11 ? 'right' : 'left' };
      cell.border    = bordersHdr;
    });
    wsCfdi.getRow(1).height = 18;

    // De-duplicar por UUID: un CFDI puede tener varias entradas (una por cuenta)
    const seenUuids = new Set<string>();
    const cfdiRows = entradas.filter(e => {
      if (seenUuids.has(e.uuid)) return false;
      seenUuids.add(e.uuid);
      return true;
    });

    cfdiRows.forEach((e, i) => {
      const row = wsCfdi.getRow(i + 2);
      row.height = 13;
      const bg = i % 2 === 1 ? 'FFF9FAFB' : 'FFFFFFFF';
      const vals: (string | number | Date | null)[] = [
        e.uuid,
        e.fecha ? new Date(e.fecha) : null,
        e.tipoDeComprobante, e.serie, e.folio,
        e.rfcEmisor, e.emisorNombre, e.rfcReceptor, e.receptorNombre,
        e.subTotal, e.descuento, e.total,
        e.metodoPago, e.formaPago, e.tasaIvaDetectada,
        e.reglaNombre,
      ];
      vals.forEach((v, ci) => {
        const cell = row.getCell(ci + 1);
        cell.value  = v ?? null;
        cell.border = borders;
        cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.alignment = { vertical: 'middle', horizontal: ci >= 9 && ci <= 11 ? 'right' : 'left' };
        if (ci >= 9 && ci <= 11) cell.numFmt = NUM_FMT;
        if (ci === 1 && v) cell.numFmt = 'DD/MM/YYYY';
      });
    });
    wsCfdi.columns = [
      { width: 38 }, { width: 13 }, { width: 7 }, { width: 8 }, { width: 8 },
      { width: 16 }, { width: 28 }, { width: 16 }, { width: 28 },
      { width: 14 }, { width: 14 }, { width: 14 },
      { width: 13 }, { width: 13 }, { width: 11 }, { width: 34 },
    ];
    wsCfdi.autoFilter = { from: 'A1', to: 'P1' };

    const buf  = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a'); a.href = url; a.download = `${nom}.xlsx`; a.click();
    URL.revokeObjectURL(url);
    } catch (err) {
      console.error('exportarBalanza error:', err);
      this.toast.error('Error al generar el Excel. Revisa la consola para más detalles.');
    } finally {
      this.exportandoBalanza = false;
    }
  }

  // ── Reglas CFDI ────────────────────────────────────────────────────────────
  rules:          CfdiMappingRule[] = [];
  loadingRules    = false;
  showRuleModal   = false;
  editingRuleId:  number | null = null;
  savingRule      = false;
  ruleModalError: string | null = null;
  ruleForm:       FormGroup;
  showDeleteRuleConfirm = false;
  deletingRule:   CfdiMappingRule | null = null;
  deletingRuleInProgress = false;

  readonly tiposCfdiOpts = [
    { value: '',  label: 'Cualquiera (comodín)' },
    { value: 'I', label: 'I — Ingreso' },
    { value: 'E', label: 'E — Egreso' },
    { value: 'P', label: 'P — Pago' },
  ];

  readonly metodoPagoOpts = [
    { value: '',    label: 'Cualquiera' },
    { value: 'PPD', label: 'PPD — Pago en parcialidades o diferido' },
    { value: 'PUE', label: 'PUE — Pago en una sola exhibición' },
  ];

  readonly formasPagoOpts = [
    { value: '',   label: 'Cualquiera' },
    { value: '01', label: '01 — Efectivo' },
    { value: '02', label: '02 — Cheque nominativo' },
    { value: '03', label: '03 — Transferencia electrónica' },
    { value: '04', label: '04 — Tarjeta de crédito' },
    { value: '28', label: '28 — Tarjeta de débito' },
    { value: '29', label: '29 — Tarjeta de servicios' },
    { value: '99', label: '99 — Por definir' },
  ];

  // ── Búsqueda de cuentas en modal de regla ──────────────────────────────────
  readonly ruleAccountFields = ['cuentaCargo','cuentaAbono','cuentaIva','cuentaIvaPPD','cuentaIvaRetenido','cuentaIsrRetenido'] as const;
  ruleAccountSearch:  Record<string, string>       = {};
  ruleAccountResults: Record<string, AccountPlan[]> = {};
  private ruleAccountSearch$ = new Subject<{ field: string; term: string }>();

  constructor(
    private svc:           PolizaService,
    private cfdiMappingSvc: CfdiMappingService,
    private accountSvc:    AccountPlanService,
    private centrosCostoSvc: CentrosCostoService,
    private cfdiSvc:       CfdiService,
    private toast:         ToastService,
    private entidadSvc:    EntidadActivaService,
    private periodoSvc:    PeriodoActivoService,
    public  auth:          AuthService,
    private fb:            FormBuilder,
    private satFacade:     SatFacade,
    private route:         ActivatedRoute,
    private router:        Router,
  ) {
    this.filterForm = this.fb.group({
      tipo:   [''],
      estado: ['borrador'],   // default: solo borradores, confirmado con el usuario 2026-07-28
      q:      [''],
    });

    this.polizaForm = this.fb.group({
      tipo:        ['I'],
      fecha:       [new Date().toISOString().slice(0, 10)],
      concepto:    [''],
      ejercicio:   [null],
      periodo:     [null],
      folio:       [''],
      centroCosto: [''],
    });

    this.ruleForm = this.fb.group({
      nombre:            ['', Validators.required],
      tipoComprobante:   [null],
      rfcEmisor:         [''],
      metodoPago:        [null],
      formaPago:         [null],
      cuentaCargo:       ['', Validators.required],
      cuentaAbono:       ['', Validators.required],
      cuentaIva:         [''],
      cuentaIvaPPD:      [''],
      cuentaIvaRetenido: [''],
      cuentaIsrRetenido: [''],
      centroCosto:       [''],
      prioridad:         [10, [Validators.required, Validators.min(1)]],
      isActive:          [true],
    });
  }

  isAdmin = false;

  // Vista según la ruta ('/polizas' vs '/polizas/cobranza', ver polizas.module.ts)
  // — 'ingreso' muestra exactamente lo mismo que antes, 'cobranza' filtra solo
  // pólizas de pago/cobro de CxC (ver soloCobranza en poliza.repository.js).
  vista: 'ingreso' | 'cobranza' = 'ingreso';

  ngOnInit(): void {
    // Deep-link desde la campana de notificaciones (?polizaId=123) — abre el
    // modal de detalle directo, sin importar la vista (Ingreso/Cobranza):
    // openEdit() solo necesita el id, no depende de la lista cargada.
    // Reactivo (no solo snapshot): si ya estás en /polizas y haces clic en
    // OTRA notificación, Angular reutiliza esta misma instancia (misma ruta,
    // solo cambia el query param) — ngOnInit no vuelve a correr, así que hay
    // que escuchar queryParams para que el segundo clic también abra el modal.
    // Se limpia el query param justo después de consumirlo (confirmado con el
    // usuario 2026-08-13: si se queda en la URL, el modal se reabre solo al
    // volver a esta pantalla — ej. cambiar de pestaña Ingreso/Cobranza y
    // regresar — aunque el usuario ya lo haya cerrado).
    this.route.queryParams.pipe(takeUntil(this.destroy$)).subscribe(params => {
      if (params['polizaId']) {
        this.openEdit({ id: Number(params['polizaId']) } as Poliza);
        this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
      }
    });

    this.vista = this.route.snapshot.data['vista'] === 'cobranza' ? 'cobranza' : 'ingreso';
    // En Cobranza solo se generan pólizas de Pago (CxC) — fijo desde el arranque,
    // no solo al cambiar el selector, para que nunca arranque en "Ingresos".
    if (this.vista === 'cobranza') this.tipoCfdi = 'P';

    // Suscripción reactiva a route.data (no solo snapshot en el arranque): al
    // navegar entre '/polizas' y '/polizas/cobranza' Angular normalmente
    // destruye y recrea el componente (routeConfig distinto en cada hijo),
    // pero esta suscripción es la garantía adicional de que la vista y el
    // filtro se recalculan aunque la instancia se reutilizara.
    this.route.data.pipe(takeUntil(this.destroy$)).subscribe(data => {
      const nuevaVista: 'ingreso' | 'cobranza' = data['vista'] === 'cobranza' ? 'cobranza' : 'ingreso';
      if (nuevaVista !== this.vista) {
        this.vista = nuevaVista;
        // Idem: si la instancia se reutiliza al navegar de Ingreso → Cobranza,
        // forzar el tipo a Pago para que no quede arrastrado 'I'/'E'.
        if (this.vista === 'cobranza') this.tipoCfdi = 'P';
        // "Todas las sucursales" solo existe en Cobranza — al volver a Ingreso
        // el selector regresa a "Selecciona sucursal".
        if (this.vista !== 'cobranza' && this.modoGeneracion === 'todas') this.modoGeneracion = '';
        if (this.rfcActual && this.ejercicioActual && this.periodoActual) this.load(1);
      }
    });

    this.isAdmin = this.auth.currentUser.role === 'admin';
    this.auth.roleLoaded$.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.isAdmin = this.auth.currentUser.role === 'admin';
    });

    this.centrosCostoSvc.list().pipe(takeUntil(this.destroy$)).subscribe({
      next:  (cs) => { this.centrosCosto = cs.filter(c => c.serieFacturacion); },
      error: () => { /* si falla, el selector solo ofrece "Todas las sucursales" */ },
    });

    this.entidadSvc.entidadActiva$.pipe(takeUntil(this.destroy$)).subscribe(e => {
      this.rfcActual = e?.rfc;
    });
    this.periodoSvc.periodoActivo$.pipe(takeUntil(this.destroy$)).subscribe(p => {
      this.ejercicioActual = p?.ejercicio ?? undefined;
      this.periodoActual   = p?.periodo   ?? undefined;
      // Recargar lista cuando cambia el periodo activo (y ya hay datos suficientes)
      if (this.rfcActual && this.ejercicioActual && this.periodoActual) {
        this.load(1);
      }
    });
    this.cargarPeriodosDisponibles();

    this.filterForm.valueChanges.pipe(
      debounceTime(200), takeUntil(this.destroy$),
      switchMap(() => {
        this.loading = true;
        return this.svc.list({
          rfc: this.rfcActual, ejercicio: this.ejercicioActual, periodo: this.periodoActual,
          tipo: this.filterForm.value.tipo || undefined, estado: this.filterForm.value.estado || undefined,
          q: this.filterForm.value.q?.trim() || undefined,
          soloCobranza: this.vista === 'cobranza',
          page: 1, limit: this.pagination.limit,
        }).pipe(catchError(() => { this.loading = false; return EMPTY; }));
      }),
    ).subscribe({
      next: (res) => {
        this.polizas    = [...res.polizas];
        this.pagination = { total: res.total, page: 1, limit: res.limit, pages: res.pages };
        this.loading    = false;
        this.cargarFacturasTardias();
      },
    });

    // Búsqueda de cuenta con debounce y cancelación del request anterior
    this.cuentaSearch$.pipe(
      debounceTime(200),
      switchMap(({ i, term }) => {
        if (!term || term.length < 2) {
          this.cuentaResults[i] = [];
          return EMPTY;
        }
        return this.accountSvc.search(term).pipe(map(results => ({ i, results })));
      }),
      takeUntil(this.destroy$),
    ).subscribe(({ i, results }) => {
      this.cuentaResults[i] = results;
    });

    this.ruleAccountSearch$.pipe(
      debounceTime(200),
      switchMap(({ field, term }) => {
        if (!term || term.length < 2) {
          this.ruleAccountResults[field] = [];
          return EMPTY;
        }
        return this.accountSvc.search(term).pipe(map(results => ({ field, results })));
      }),
      takeUntil(this.destroy$),
    ).subscribe(({ field, results }) => {
      this.ruleAccountResults[field] = results;
    });

    // load(1) se dispara desde periodoActivo$ cuando los filtros estén listos
    this.loadRules();
  }

  ngOnDestroy(): void { this.destroy$.next(); this.destroy$.complete(); }

  // ── Carga ──────────────────────────────────────────────────────────────────
  load(page = 1): void {
    this.loading = true;
    const f = this.filterForm.value;
    this.svc.list({
      rfc:       this.rfcActual,
      ejercicio: this.ejercicioActual,
      periodo:   this.periodoActual,
      tipo:   f.tipo   || undefined,
      estado: f.estado || undefined,
      q:      f.q?.trim() || undefined,
      soloCobranza: this.vista === 'cobranza',
      page,
      limit:            this.pagination.limit,
    }).subscribe({
      next: (res) => {
        this.polizas    = [...res.polizas];
        this.pagination = { total: res.total, page: res.page, limit: res.limit, pages: res.pages };
        this.loading    = false;
        this.cargarFacturasTardias();
      },
      error: (err) => {
        this.loading = false;
        const msg = err?.error?.error || err?.error?.message || err?.message || `HTTP ${err?.status}`;
        this.toast.error(`Error cargando lista: ${msg}`);
      },
    });
  }

  // ── Estado / tipo helpers ──────────────────────────────────────────────────
  tipoLabel(t: PolizaTipo): string {
    return this.tiposPoliza.find(x => x.value === t)?.label ?? t;
  }

  estadoClass(e: PolizaEstado | undefined): string {
    const map: Record<string, string> = {
      borrador:       'badge-warning',
      contabilizada:  'badge-success',
      cancelada:      'badge-danger',
    };
    return map[e ?? ''] ?? 'badge-secondary';
  }

  // Metadatos del modal (número/estado de la póliza editada)
  editingNumero?: number;
  editingEstado?: string;
  editingContpaqFolioContado?: number | null;
  editingContpaqFolioCredito?: number | null;
  editingActualizadaPor?: string | null;
  editingActualizadaAt?: string | null;

  // ── Modal: abrir/cerrar ────────────────────────────────────────────────────
  openCreate(): void {
    this.editingId     = null;
    this.editingNumero = undefined;
    this.editingEstado = undefined;
    this.editingContpaqFolioContado = undefined;
    this.editingContpaqFolioCredito = undefined;
    this.editingActualizadaPor = null;
    this.editingActualizadaAt  = null;
    this.modalError    = null;
    this.viewMode = false;
    this.polizaForm.reset({
      tipo:        'I',
      fecha:       new Date().toISOString().slice(0, 10),
      concepto:    '',
      ejercicio:   this.ejercicioActual ?? null,
      periodo:     this.periodoActual   ?? null,
      folio:       '',
      centroCosto: '',
    });
    this.movimientos  = [this.emptyMovimiento(), this.emptyMovimiento()];
    this.cuentaSearch = this.movimientos.map(() => '');
    this.cuentaResults = this.movimientos.map(() => []);
    this.cfdiAlertMap = {};
    this.movFiltroSerie = ''; this.movFiltroCentro = ''; this.movFiltroFormaPago = ''; this.movFiltroCuenta = '';
    this.movPageIdx = 0; this.recalcTotales();
    this.showModal = true;
  }

  openEdit(p: Poliza): void {
    if (!p.id) return;
    this.loading = true;
    this.svc.getById(p.id).subscribe({
      next: (full) => {
        this.loading       = false;
        this.editingId     = full.id ?? null;
        this.editingNumero = full.numero;
        this.editingEstado = full.estado;
        this.editingContpaqFolioContado = full.contpaqFolioContado ?? null;
        this.editingContpaqFolioCredito = full.contpaqFolioCredito ?? null;
        this.editingActualizadaPor = full.actualizadaPor ?? null;
        this.editingActualizadaAt  = full.actualizadaAt ?? null;
        this.modalError    = null;
        this.polizaForm.patchValue({
          tipo:        full.tipo,
          fecha:       full.fecha,
          concepto:    full.concepto,
          ejercicio:   full.ejercicio,
          periodo:     full.periodo,
          folio:       full.folio        ?? '',
          centroCosto: full.centroCosto  ?? '',
        });
        const rawMovs = (full.movimientos ?? []).map(m => ({
          cuentaId:       m.cuentaId,
          cuenta:         m.cuenta as any ?? null,
          concepto:       m.concepto,
          serie:          m.serie        ?? '',
          ventaFecha:     m.ventaFecha   ?? '',
          centroCosto:    m.centroCosto  ?? '',
          debe:           Number(m.debe),
          haber:          Number(m.haber),
          cfdiUuid:       m.cfdiUuid     ?? '',
          rfcTercero:     m.rfcTercero   ?? '',
          cuentaFaltante: m.cuentaFaltante ?? false,
          reglaNombre:    m.reglaNombre   ?? null,
          reglaId:        m.reglaId       ?? null,
          regla:          m.regla         ?? null,
        }));
        // Reagrupar para que todos los movimientos del mismo CFDI queden juntos,
        // respetando el orden de primera aparición de cada UUID (los movimientos
        // pueden llegar dispersos desde la BD cuando cargo y abono no son consecutivos)
        const uuidGroups = new Map<string, typeof rawMovs>();
        for (const m of rawMovs) {
          const k = m.cfdiUuid || '\x00';
          if (!uuidGroups.has(k)) uuidGroups.set(k, []);
          uuidGroups.get(k)!.push(m);
        }
        this.movimientos = [...uuidGroups.values()].flat();
        if (this.movimientos.length === 0) this.movimientos = [this.emptyMovimiento(), this.emptyMovimiento()];
        this.cuentaSearch  = this.movimientos.map(m =>
          m.cuentaFaltante ? '⚠ Cuenta no encontrada' :
          m.cuenta ? `${(m.cuenta as any).codigo} - ${(m.cuenta as any).nombre}` : '');
        this.cuentaResults = this.movimientos.map(() => []);
        this.cfdiAlertMap  = full.cfdiAlertMap ?? {};
        this.cfdiMetaMap   = full.cfdiMetaMap  ?? {};
        this._buildReglasCache();
        this._buildCfdisCanceladosCache();
        this.viewMode = true;
        this.showReglasResumen = false;
        this.movFiltroSerie = ''; this.movFiltroCentro = ''; this.movFiltroFormaPago = ''; this.movFiltroCuenta = '';
        this.soloDescuadradosModal = false;
        this.movPageIdx = 0; this.recalcTotales();
        this.showModal = true;
        this._cargarSinTimbrarDetalle(full.id ?? null, full.tipo, full.estado);
      },
      error: () => { this.loading = false; },
    });
  }

  // ── Aviso "Facturas sin timbrar" en el detalle (2026-11-09) ────────────────
  // Facturas/NC de la misma sucursal y día que existen en Kore pero aún no se
  // timbran (no están en la póliza). Solo informativo.
  detalleSinTimbrar: SinTimbrarPorPolizaMap[number] | null = null;
  verDesgloseSinTimbrar = false;
  private _cargarSinTimbrarDetalle(id: number | null, tipo?: string, estado?: string): void {
    this.detalleSinTimbrar = null;
    this.verDesgloseSinTimbrar = false;
    if (id == null || tipo !== 'I' || estado === 'cancelada') return;
    this.svc.sinTimbrarPorPoliza([id]).subscribe({
      next: (m) => { if (this.editingId === id) this.detalleSinTimbrar = m?.[id] ?? null; },
      error: () => { /* solo informativo */ },
    });
  }
  fmtDiaSt(ymd?: string): string {
    if (!ymd) return '';
    const [y, m, d] = ymd.split('-');
    return `${d}/${m}/${y}`;
  }

  closeModal(): void {
    this.showModal = false; this.propuestaMeta = null; this.showReglasResumen = false; this.showReglasModal = false;
    this.showCfdisCanceladosModal = false;
  }

  showReglasResumen = false;
  showReglasModal   = false;
  reglasExpandidas  = new Set<string>();

  // CFDIs cancelados en el SAT que ya están en esta póliza — ver `sustituto`
  // en CfdiAlertInfo (poliza.repository.js findById). Calculado una vez al
  // abrir, mismo patrón que polizaReglasResumen.
  showCfdisCanceladosModal = false;
  cfdisCancelados: { uuid: string; serie: string; cliente: string; sustituto: { uuid: string; serie: string | null; folio: string | null } | null }[] = [];

  private _buildCfdisCanceladosCache(): void {
    const vistos = new Set<string>();
    const lista: typeof this.cfdisCancelados = [];
    for (const m of this.movimientos) {
      const uuid = m.cfdiUuid;
      if (!uuid || vistos.has(uuid)) continue;
      const alerta = this.cfdiAlertMap[uuid];
      if (!alerta?.alerts?.includes('cancelado_sat')) continue;
      vistos.add(uuid);
      lista.push({
        uuid,
        serie:     m.serie || uuid.slice(0, 8) + '…',
        cliente:   (m as any).rfcTercero || '',
        sustituto: alerta.sustituto ?? null,
      });
    }
    this.cfdisCancelados = lista;
  }

  openCfdisCanceladosModal(): void { this.showCfdisCanceladosModal = true; }
  closeCfdisCanceladosModal(): void { this.showCfdisCanceladosModal = false; }

  // Caché calculado una vez al abrir la póliza — evita recalcular en cada ciclo de change detection
  polizaReglasResumen:        { reglaId: number | null; reglaNombre: string; count: number }[]                                                    = [];
  polizaReglasConMovimientos: { reglaId: number | null; reglaNombre: string; key: string; movimientos: any[]; sumaDebe: number; sumaHaber: number }[] = [];

  private _buildReglasCache(): void {
    const resumen = new Map<string, { reglaId: number | null; reglaNombre: string; count: number }>();
    const detalle = new Map<string, { reglaId: number | null; reglaNombre: string; key: string; movimientos: any[]; sumaDebe: number; sumaHaber: number }>();

    for (const m of this.movimientos) {
      const key    = String((m as any).reglaId ?? '__sin__');
      const nombre = (m as any).reglaNombre ?? 'Sin regla';
      const rid    = (m as any).reglaId ?? null;

      if (!resumen.has(key)) resumen.set(key, { reglaId: rid, reglaNombre: nombre, count: 0 });
      resumen.get(key)!.count++;

      if (!detalle.has(key)) detalle.set(key, { reglaId: rid, reglaNombre: nombre, key, movimientos: [], sumaDebe: 0, sumaHaber: 0 });
      const g = detalle.get(key)!;
      g.movimientos.push(m);
      g.sumaDebe  = Math.round((g.sumaDebe  + Number(m.debe  || 0)) * 100) / 100;
      g.sumaHaber = Math.round((g.sumaHaber + Number(m.haber || 0)) * 100) / 100;
    }

    this.polizaReglasResumen        = [...resumen.values()].sort((a, b) => b.count - a.count);
    this.polizaReglasConMovimientos = [...detalle.values()].sort((a, b) => b.movimientos.length - a.movimientos.length);
  }

  openReglasModal(): void {
    this.reglasExpandidas.clear();
    // Expandir automáticamente si hay pocas reglas (≤3) para no mostrar el modal vacío
    if (this.polizaReglasConMovimientos.length <= 3) {
      this.polizaReglasConMovimientos.forEach(g => this.reglasExpandidas.add(g.key));
    }
    this.showReglasModal = true;
  }

  closeReglasModal(): void { this.showReglasModal = false; }

  toggleReglaExpand(key: string): void {
    if (this.reglasExpandidas.has(key)) this.reglasExpandidas.delete(key);
    else this.reglasExpandidas.add(key);
  }

  expandirTodasReglas(): void  { this.polizaReglasConMovimientos.forEach(g => this.reglasExpandidas.add(g.key)); }
  colapsarTodasReglas(): void  { this.reglasExpandidas.clear(); }
  trackByReglaKey(_: number, g: { key: string }): string { return g.key; }

  // ── Movimientos ────────────────────────────────────────────────────────────
  private emptyMovimiento() {
    return {
      cuentaId:   null as number | null,
      cuenta:     null as AccountPlan | null,
      concepto:   '',
      serie:      '',
      ventaFecha: '',
      centroCosto:'',
      debe:       null as number | null,
      haber:      null as number | null,
      cfdiUuid:   '',
      rfcTercero: '',
      _sinRegla:  false,
    };
  }

  addMovimiento(): void {
    this.movimientos.push(this.emptyMovimiento());
    this.cuentaSearch.push('');
    this.cuentaResults.push([]);
    // Ir a la última página para que el usuario vea la fila nueva
    const lastPage = this.movPageCount - 1;
    this.movPageIdx = lastPage;
    this.movOffset  = lastPage * this.MOV_PAGE_SIZE;
    this.recalcTotales();
  }

  removeMovimiento(i: number): void {
    if (this.movimientos.length <= 2) return;
    this.movimientos.splice(i, 1);
    this.cuentaSearch.splice(i, 1);
    this.cuentaResults.splice(i, 1);
    if (this.movPageIdx >= this.movPageCount) this.movGoPage(this.movPageCount - 1);
    this.recalcTotales();
  }

  // ── Búsqueda de cuenta ─────────────────────────────────────────────────────
  searchCuenta(i: number, term: string): void {
    this.cuentaSearch[i] = term;
    this.movimientos[i].cuentaId = null;
    this.movimientos[i].cuenta   = null;
    this.cuentaSearch$.next({ i, term });
  }

  selectCuenta(i: number, c: AccountPlan): void {
    this.movimientos[i].cuentaId = c.id;
    this.movimientos[i].cuenta   = c;
    this.cuentaSearch[i]         = `${c.codigo} - ${c.nombre}`;
    this.cuentaResults[i]        = [];
  }

  // ── Totales (cacheados — no getters para evitar O(n) en cada CD) ──────────
  totalDebe  = 0;
  totalHaber = 0;
  isBalanced = true;

  /** CFDIs cuyo asiento interno no balancea (debe ≠ haber del grupo) */
  imbalancedUuids = new Set<string>();
  /** true = fondo gris, false = fondo blanco — alterna por grupo CFDI */
  cfdiAsientoGris = new Map<string, boolean>();
  /** Alertas SAT/ERP por UUID — poblado al abrir una póliza existente */
  cfdiAlertMap: Record<string, CfdiAlertInfo> = {};
  cfdiMetaMap:  Record<string, CfdiMetaInfo>  = {};
  /** Índice absoluto de la primera fila de cada grupo CFDI (para mostrar badge solo una vez) */
  cfdiFirstRowIdx = new Map<string, number>();

  tieneCuentasFaltantes = false;
  movsFaltantes: { concepto: string; cfdiUuid: string; serie: string; debe: number | null; haber: number | null }[] = [];

  // ── Filtros de movimientos ──────────────────────────────────────────────
  movFiltroSerie       = '';
  movFiltroCentro      = '';
  movFiltroFormaPago   = '';
  movFiltroCuenta      = '';
  soloDescuadradosModal = false;
  movimientosFiltrados: typeof this.movimientos = [];
  movFilterOpen        = { serie: false, centro: false, formaPago: false, cuenta: false };

  @HostListener('document:click')
  onDocumentClick(): void {
    this.movFilterOpen.serie     = false;
    this.movFilterOpen.centro    = false;
    this.movFilterOpen.formaPago = false;
    this.movFilterOpen.cuenta    = false;
  }

  toggleMovFilter(col: 'serie' | 'centro' | 'formaPago' | 'cuenta', event: MouseEvent): void {
    event.stopPropagation();
    const wasOpen = this.movFilterOpen[col];
    this.movFilterOpen.serie     = false;
    this.movFilterOpen.centro    = false;
    this.movFilterOpen.formaPago = false;
    this.movFilterOpen.cuenta    = false;
    this.movFilterOpen[col]      = !wasOpen;
  }

  toggleSoloDescuadrados(): void {
    this.soloDescuadradosModal = !this.soloDescuadradosModal;
    this.aplicarFiltros();
  }

  aplicarFiltros(): void {
    const s  = this.movFiltroSerie.toLowerCase().trim();
    const c  = this.movFiltroCentro.toLowerCase().trim();
    const fp = this.movFiltroFormaPago.toLowerCase().trim();
    const ct = this.movFiltroCuenta.toLowerCase().trim();

    // Filtros de fila: serie, centro, formaPago
    let filtered = (s || c || fp)
      ? this.movimientos.filter(m => {
          const metaFp = (m.cfdiUuid ? (this.cfdiMetaMap[m.cfdiUuid]?.formaPago ?? '') : '').toLowerCase();
          return (!s  || (m.serie       ?? '').toLowerCase().includes(s))
              && (!c  || (m.centroCosto ?? '').toLowerCase().includes(c))
              && (!fp || metaFp.includes(fp));
        })
      : this.movimientos;

    if (this.soloDescuadradosModal) {
      filtered = filtered.filter(m => m.cfdiUuid && this.imbalancedUuids.has(m.cfdiUuid));
    }

    // Filtro por cuenta contable: muestra el asiento completo de cada CFDI que
    // tenga al menos una línea con la cuenta buscada (por código o nombre).
    if (ct) {
      const matchingUuids = new Set<string>();
      for (const m of filtered) {
        if (!m.cfdiUuid) continue;
        const code = (m.cuenta?.codigo ?? '').toLowerCase();
        const name = (m.cuenta?.nombre ?? '').toLowerCase();
        if (code.includes(ct) || name.includes(ct)) matchingUuids.add(m.cfdiUuid);
      }
      // Expandir: traer TODAS las líneas de cada UUID que hizo match
      filtered = this.movimientos.filter(m => m.cfdiUuid && matchingUuids.has(m.cfdiUuid));
    }

    this.movimientosFiltrados = filtered;
    this.movPageIdx = 0;
    this._computePageStarts();
    this.movOffset   = 0;
    this.movSliceEnd = this.pageStarts[1] ?? this.movimientosFiltrados.length;
  }

  /** Devuelve el índice REAL en this.movimientos para la posición filtIdx en movimientosFiltrados. */
  getMovIdx(filtIdx: number): number {
    const m = this.movimientosFiltrados[filtIdx];
    return m ? this.movimientos.indexOf(m) : -1;
  }

  /** Texto de cuenta para la fila filtIdx (resuelve el índice real aunque haya filtro activo). */
  getCuentaSearch(filtIdx: number): string {
    const idx = this.getMovIdx(filtIdx);
    return idx >= 0 ? (this.cuentaSearch[idx] ?? '') : '';
  }

  recalcTotales(): void {
    this.totalDebe  = this.movimientos.reduce((s, m) => Math.round((s + (Number(m.debe)  || 0)) * 100) / 100, 0);
    this.totalHaber = this.movimientos.reduce((s, m) => Math.round((s + (Number(m.haber) || 0)) * 100) / 100, 0);

    // Auto-balance: si la diferencia es > 0 pero ≤ 0.01, absorberla en el último
    // movimiento del lado menor para no mostrar falsa advertencia de descuadre.
    const diff = Math.round((this.totalDebe - this.totalHaber) * 100) / 100;
    if (diff !== 0 && Math.abs(diff) <= 0.01) {
      if (diff > 0) {
        // Debe > Haber: sumar diff al último haber
        const m = [...this.movimientos].reverse().find(x => (Number(x.haber) || 0) > 0);
        if (m) { m.haber = Math.round((Number(m.haber) + diff) * 100) / 100; this.totalHaber = Math.round((this.totalHaber + diff) * 100) / 100; }
      } else {
        // Haber > Debe: sumar |diff| al último debe
        const m = [...this.movimientos].reverse().find(x => (Number(x.debe) || 0) > 0);
        if (m) { m.debe  = Math.round((Number(m.debe) + Math.abs(diff)) * 100) / 100; this.totalDebe  = Math.round((this.totalDebe  + Math.abs(diff)) * 100) / 100; }
      }
    }

    this.isBalanced = Math.abs(this.totalDebe - this.totalHaber) <= 0.01;
    this.tieneCuentasFaltantes = this.movimientos.some(m => m.cuentaFaltante);

    // Un solo recorrido: detectar descuadre Y asignar color alternado por asiento
    const byUuid: Record<string, { d: number; h: number }> = {};
    const gris     = new Map<string, boolean>();
    const firstRow = new Map<string, number>();
    let idx = 0;
    let absIdx = 0;
    for (const m of this.movimientos) {
      if (m.cfdiUuid) {
        if (!byUuid[m.cfdiUuid]) {
          byUuid[m.cfdiUuid] = { d: 0, h: 0 };
          gris.set(m.cfdiUuid, idx++ % 2 === 1);   // 0→blanco, 1→gris, 2→blanco…
          firstRow.set(m.cfdiUuid, absIdx);
        }
        byUuid[m.cfdiUuid].d = Math.round((byUuid[m.cfdiUuid].d + (Number(m.debe)  || 0)) * 100) / 100;
        byUuid[m.cfdiUuid].h = Math.round((byUuid[m.cfdiUuid].h + (Number(m.haber) || 0)) * 100) / 100;
      }
      absIdx++;
    }
    this.cfdiAsientoGris  = gris;
    this.cfdiFirstRowIdx  = firstRow;
    this.imbalancedUuids  = new Set(
      Object.entries(byUuid)
        .filter(([, v]) => Math.abs(v.d - v.h) > 0.01)
        .map(([uuid]) => uuid),
    );
    // aplicarFiltros usa imbalancedUuids (soloDescuadradosModal) — se llama DESPUÉS de calcularlo
    this.aplicarFiltros();
    // Mantener la página actual si sigue siendo válida, si no volver a la 0
    const p = this.movPageIdx < this.pageStarts.length ? this.movPageIdx : 0;
    this.movPageIdx  = p;
    this.movOffset   = this.pageStarts[p];
    this.movSliceEnd = this.pageStarts[p + 1] ?? this.movimientosFiltrados.length;
  }

  // ── Paginación de movimientos — corta siempre en límites de asiento CFDI ──
  readonly MOV_PAGE_SIZE = 150;
  movPageIdx  = 0;
  movOffset   = 0;
  movSliceEnd = 150;
  /** Índices de inicio de cada página, calculados para no cortar un asiento CFDI */
  pageStarts: number[] = [0];

  get movPageCount(): number { return this.pageStarts.length; }

  get movPaginationPages(): (number | null)[] {
    const total = this.movPageCount;
    const cur   = this.movPageIdx + 1;
    if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
    if (cur <= 3)        return [1, 2, 3, null, total];
    if (cur >= total - 2) return [1, null, total - 2, total - 1, total];
    return [1, null, cur, null, total];
  }

  private _computePageStarts(): void {
    const movs = this.movimientosFiltrados;
    const starts: number[] = [0];
    let pageStart   = 0;
    let lastSafeCut = 0;
    for (let i = 1; i < movs.length; i++) {
      const uuid     = movs[i].cfdiUuid;
      const prevUuid = movs[i - 1].cfdiUuid;
      if (uuid !== prevUuid) lastSafeCut = i;
      if (i - pageStart >= this.MOV_PAGE_SIZE) {
        const cut = lastSafeCut > pageStart ? lastSafeCut : i;
        starts.push(cut);
        pageStart   = cut;
        lastSafeCut = cut;
      }
    }
    this.pageStarts = starts;
  }

  movGoPage(p: number): void {
    if (p < 0 || p >= this.pageStarts.length) return;
    this.movPageIdx  = p;
    this.movOffset   = this.pageStarts[p];
    this.movSliceEnd = this.pageStarts[p + 1] ?? this.movimientosFiltrados.length;
  }

  // ── Guardar ────────────────────────────────────────────────────────────────
  save(): void {
    if (this.saving) return;
    this.recalcTotales(); // garantizar que los totales están al día antes de validar
    const fv = this.polizaForm.value;

    if (!this.rfcActual)       { this.modalError = 'No hay una entidad activa seleccionada'; return; }
    if (!fv.concepto?.trim()) { this.modalError = 'El concepto es requerido'; return; }
    if (!fv.fecha)             { this.modalError = 'La fecha es requerida';    return; }
    if (!fv.ejercicio)         { this.modalError = 'El ejercicio es requerido'; return; }
    if (!fv.periodo)           { this.modalError = 'El periodo es requerido';   return; }
    const validMov = this.movimientos.filter(m => m.cuentaId);
    if (validMov.length < 2)   { this.modalError = 'Se necesitan al menos 2 movimientos con cuenta'; return; }
    const faltantes = this.movimientos.filter(m => m.cuentaFaltante);
    if (faltantes.length) {
      this.movsFaltantes = faltantes.map(m => ({ concepto: m.concepto, cfdiUuid: m.cfdiUuid, serie: m.serie, debe: m.debe, haber: m.haber }));
      this.modalError = 'Hay movimientos con cuenta no encontrada en catálogo — asígnalas manualmente antes de guardar.';
      return;
    }
    if (!this.isBalanced)      { this.modalError = `La póliza no está balanceada. Debe: ${this.totalDebe.toFixed(2)}, Haber: ${this.totalHaber.toFixed(2)}`; return; }

    const payload: Poliza = {
      ...fv,
      rfc:         this.rfcActual!,
      creadoPor:   this.auth.currentUser.name || this.auth.currentUser.email,
      movimientos: validMov.map((m, i) => ({
        orden:       i + 1,
        cuentaId:    m.cuentaId!,
        concepto:    m.concepto || fv.concepto,
        serie:       m.serie       || undefined,
        ventaFecha:  m.ventaFecha  || undefined,
        centroCosto: m.centroCosto || undefined,
        debe:        Number(m.debe)  || 0,
        haber:       Number(m.haber) || 0,
        cfdiUuid:    m.cfdiUuid   || undefined,
        rfcTercero:  m.rfcTercero || undefined,
      })),
    };

    this.saving     = true;
    this.modalError = null;

    const obs = this.editingId
      ? this.svc.update(this.editingId, payload)
      : this.svc.create(payload);

    obs.subscribe({
      next: () => {
        this.saving    = false;
        this.showModal = false;
        this.toast.success(this.editingId ? 'Póliza actualizada' : 'Póliza creada');
        this.load(this.pagination.page);
      },
      error: (err) => {
        this.saving     = false;
        this.modalError = err?.error?.error || 'Error al guardar la póliza';
      },
    });
  }

  // ── Confirmación modal ─────────────────────────────────────────────────────
  private openConfirm(opts: { title: string; msg: string; btn: string; cls: string; icon: string; showMotivo?: boolean; showRevertirCuentas?: boolean; cb: () => void }): void {
    this.confirmTitle      = opts.title;
    this.confirmMsg        = opts.msg;
    this.confirmBtn        = opts.btn;
    this.confirmClass      = opts.cls;
    this.confirmIcon       = opts.icon;
    this.confirmShowMotivo = opts.showMotivo ?? false;
    this.confirmMotivo     = '';
    this.confirmShowRevertirCuentas = opts.showRevertirCuentas ?? false;
    this.confirmRevertirCuentas     = true;
    this.confirmCb         = opts.cb;
    this.showConfirm       = true;
  }

  closeConfirm(): void { this.showConfirm = false; this.confirmCb = null; this.confirmMotivo = ''; }

  runConfirm(): void {
    if (this.confirmCb) this.confirmCb();
    this.showConfirm = false;
    this.confirmCb   = null;
  }

  // ── Contabilizar ───────────────────────────────────────────────────────────
  // Antes de abrir la confirmación final, resuelve el cruce automático de
  // cuenta puente → banco real; si algo queda sin cruzar, abre el modal de
  // resolución manual (ver `abrirResolverCuentas`) y solo hasta que el
  // usuario decide (o descarta) se llega a la confirmación de contabilizar.
  contabilizar(p: Poliza): void {
    if (!p.id) return;
    this.svc.resolverCuentasBanco(p.id).subscribe({
      next: (res) => {
        if (res.pendientes.length === 0) {
          this.confirmarContabilizar(p);
        } else {
          this.abrirResolverCuentas(p, res.pendientes);
        }
      },
      error: (err) => this.toast.error(err?.error?.error || 'Error al resolver cuentas bancarias'),
    });
  }

  // ── ↻ Actualizar (regenerar póliza de Ingreso) ────────────────────────────
  // CEDIS timbra 1–3 días después de la venta, así que sus facturas llegan del
  // SAT cuando la póliza del día ya se generó (reporte "NO REGISTRADOS
  // COMPAQ", 2026-11-09). Cancela esta póliza y la genera de nuevo para la
  // misma sucursal y día; el backend la restaura si la nueva falla.
  // Solo desde la fila de la tabla (ícono junto a Cancelar). Una a la vez:
  // mientras corre, los demás íconos quedan bloqueados (el backend también).
  regenerandoIds: Set<number> = new Set();

  // Aviso "faltan CFDIs" (2026-11-09): se pide aparte, después de pintar la
  // lista, para no hacerla más lenta. Solo pólizas de Ingreso no canceladas.
  facturasTardias: FacturasTardiasMap = {};
  // "⏳ N sin timbrar" (2026-11-09): facturas de Kore de la misma sucursal y
  // día de la póliza que todavía no se timbran (le van a faltar al timbrarse).
  sinTimbrarPorPoliza: SinTimbrarPorPolizaMap = {};
  filtroSinTimbrar: FiltroSinTimbrar | null = null;
  private cargarFacturasTardias(): void {
    const ids = this.polizas.filter(p => p.id && p.tipo === 'I' && p.estado !== 'cancelada').map(p => p.id!);
    if (!ids.length) { this.facturasTardias = {}; this.sinTimbrarPorPoliza = {}; return; }
    this.svc.facturasTardias(ids).subscribe({
      next: (m) => { this.facturasTardias = m || {}; },
      error: () => { this.facturasTardias = {}; },  // el aviso es informativo: si falla, no estorba
    });
    this.svc.sinTimbrarPorPoliza(ids).subscribe({
      next: (m) => { this.sinTimbrarPorPoliza = m || {}; },
      error: () => { this.sinTimbrarPorPoliza = {}; },
    });
  }

  // Clic en "⏳ N sin timbrar": abre la pestaña filtrada a la sucursal y día de la póliza.
  verSinTimbrar(p: Poliza): void {
    const s = p.id != null ? this.sinTimbrarPorPoliza[p.id] : undefined;
    if (!s) return;
    this.filtroSinTimbrar = { desde: s.desde, hasta: s.hasta, centroCostoId: s.centroCostoId, n: Date.now() };
    this.activeTab = 'sintimbrar';
  }

  confirmarRegenerar(p: Poliza): void {
    // Sin confirmación (pedido del usuario 2026-11-09): actualiza directo.
    const id = p?.id;
    if (!id || this.regenerandoIds.size > 0) return;
    this.regenerar(id, p.tipo);
  }

  private regenerar(id: number, tipo: Poliza['tipo'] = 'I'): void {
    // Cobranza (2026-11-12): lo que llega después son complementos de pago.
    const doc = tipo === 'I' ? 'factura' : 'complemento';
    this.regenerandoIds = new Set(this.regenerandoIds).add(id);
    this.toast.info('Actualizando póliza… puede tardar varios minutos', 6000);
    const terminar = () => {
      const ids = new Set(this.regenerandoIds); ids.delete(id); this.regenerandoIds = ids;
    };
    this.svc.regenerar(id).pipe(timeout(600000)).subscribe({
      next: (res) => {
        terminar();
        const agregadas = res.facturasAgregadas ?? [];
        const quitadas  = res.facturasQuitadas ?? [];
        const lista = (fs: { serieFolio: string | null; uuid: string }[]) =>
          fs.slice(0, 8).map(f => f.serieFolio || f.uuid.slice(0, 8)).join(', ') + (fs.length > 8 ? `… (+${fs.length - 8})` : '');
        const detalle = [
          `Póliza ${this.tipoLabel(tipo)}-${res.numero ?? res.polizaId}`,
          agregadas.length ? `Se agregaron ${agregadas.length} ${doc}(s): ${lista(agregadas)}` : (tipo === 'I' ? 'No llegaron facturas nuevas' : 'No llegaron complementos nuevos'),
          quitadas.length ? `Ya no están ${quitadas.length}: ${lista(quitadas)}` : '',
        ].filter(Boolean).join(' · ');
        this.mostrarCenterMsgSuccess('Póliza actualizada', detalle);
        this.toast.success(detalle, 15000);
        if (res.anterior.contpaqFolioContado != null) {
          this.toast.warning(`La póliza anterior se exportó a CONTPAQi con folio ${res.anterior.contpaqFolioContado}: bórrala allá antes de importar la nueva.`, 15000);
        }
        this.load(this.pagination.page);
        // Si el detalle de esa póliza sigue abierto, se cambia a la nueva.
        if (this.showModal && this.editingId === id) this.openEdit({ id: res.polizaId } as Poliza);
      },
      error: (err) => {
        terminar();
        const msg = err?.name === 'TimeoutError'
          ? 'La operación tardó demasiado. Revisa la lista de pólizas antes de intentar de nuevo.'
          : (err?.error?.error || 'Error al actualizar la póliza');
        this.toast.error(msg, 8000);
      },
    });
  }

  private confirmarContabilizar(p: Poliza): void {
    this.openConfirm({
      title: 'Contabilizar póliza',
      msg:   `¿Deseas contabilizar la póliza ${this.tipoLabel(p.tipo)}-${p.numero}? Esta acción cambiará su estado a <strong>Contabilizada</strong> y no podrá editarse.`,
      btn:   'Contabilizar',
      cls:   'btn-confirm-success',
      icon:  '✓',
      cb:    () => this.svc.contabilizar(p.id!).subscribe({
        next:  () => { this.toast.success('Póliza contabilizada'); this.load(this.pagination.page); },
        error: (err) => this.toast.error(err?.error?.error || 'Error al contabilizar'),
      }),
    });
  }

  // ── Modal: resolver cuentas puente pendientes ───────────────────────────────
  showResolverCuentas       = false;
  polizaEnContabilizacion: Poliza | null = null;
  cuentasPendientes: CuentaPuentePendiente[] = [];
  cuentasPendientesDestino: Record<number, number | null> = {};
  cuentasDisponiblesBanco: AccountPlan[] = [];

  abrirResolverCuentas(p: Poliza, pendientes: CuentaPuentePendiente[]): void {
    this.polizaEnContabilizacion = p;
    this.cuentasPendientes       = pendientes;
    this.cuentasPendientesDestino = {};
    pendientes.forEach(x => this.cuentasPendientesDestino[x.cuentaId] = null);
    this.showResolverCuentas = true;
    if (this.cuentasDisponiblesBanco.length === 0) {
      // Solo Caja (1101) y Bancos (1102) — el resto del catálogo (Clientes,
      // Inventarios, Activos fijos, etc.) nunca es un destino válido para una
      // cuenta puente de Caja/Bancos por identificar.
      this.accountSvc.list({ tipo: 'ACTIVO' }).subscribe(cuentas => {
        this.cuentasDisponiblesBanco = cuentas.filter(c => c.codigo.startsWith('1101') || c.codigo.startsWith('1102'));
      });
    }
  }

  closeResolverCuentas(): void {
    this.showResolverCuentas     = false;
    this.polizaEnContabilizacion = null;
  }

  // Aplica los reemplazos elegidos (si el usuario dejó alguna sin asignar, esa
  // se omite y la póliza se contabiliza igual con la cuenta puente) y luego
  // pasa a la confirmación final de contabilizar.
  confirmarResolverCuentas(): void {
    const p = this.polizaEnContabilizacion;
    if (!p?.id) return;

    const reemplazos = this.cuentasPendientes
      .filter(x => !!this.cuentasPendientesDestino[x.cuentaId])
      .map(x => ({ cuentaPuenteId: x.cuentaId, cuentaDestinoId: this.cuentasPendientesDestino[x.cuentaId]! }));

    if (reemplazos.length === 0) {
      this.showResolverCuentas = false;
      this.confirmarContabilizar(p);
      return;
    }

    forkJoin(reemplazos.map(r => this.svc.reemplazarCuenta(p.id!, r.cuentaPuenteId, r.cuentaDestinoId))).subscribe({
      next: () => {
        this.showResolverCuentas = false;
        this.confirmarContabilizar(p);
      },
      error: (err: { error?: { error?: string } }) => this.toast.error(err?.error?.error || 'Error al reemplazar cuentas'),
    });
  }

  // ── Cancelar ───────────────────────────────────────────────────────────────
  cancelar(p: Poliza): void {
    if (!p.id) return;
    this.openConfirm({
      title:      'Cancelar asientos',
      msg:        `¿Deseas cancelar los asientos de la póliza ${this.tipoLabel(p.tipo)}-${p.numero}? Esta acción es <strong>irreversible</strong>.`,
      btn:        'Cancelar asientos',
      cls:        'btn-confirm-danger',
      icon:       '✕',
      showMotivo: true,
      cb:         () => this.svc.cancelar(p.id!, this.confirmMotivo || undefined).subscribe({
        next:  () => { this.toast.success('Asientos cancelados'); this.load(this.pagination.page); },
        error: (err) => this.toast.error(err?.error?.error || 'Error al cancelar'),
      }),
    });
  }

  // ── Cancelar todas (con selección manual) ───────────────────────────────────
  // Antes cancelaba TODAS las pólizas en borrador del periodo de un solo golpe;
  // ahora abre un modal con la lista de candidatas (todas en borrador del
  // periodo activo) para que el usuario decida cuáles cancelar realmente.
  showCancelarTodasModal    = false;
  cancelarTodasLoading      = false;
  cancelarTodasEnviando     = false;
  cancelarTodasPeriodoLabel = '';
  cancelarTodasCandidatas: Poliza[] = [];
  cancelarTodasSeleccion  = new Set<number>();
  cancelarTodasMotivo     = '';

  abrirCancelarTodasModal(): void {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    this.cancelarTodasPeriodoLabel = `${this.ejercicioActual}-${String(this.periodoActual).padStart(2, '0')}`;
    this.cancelarTodasCandidatas    = [];
    this.cancelarTodasSeleccion     = new Set();
    this.cancelarTodasMotivo        = '';
    this.cancelarTodasLoading       = true;
    this.showCancelarTodasModal     = true;

    // Todas las de borrador del periodo, sin el tope de 100 de la lista
    // paginada (endpoint dedicado sin límite) — pero separadas estrictamente
    // por vista: en Ingreso solo se ofrecen para cancelar las que NO son de
    // Cobranza, y en Cobranza solo las que SÍ lo son (soloCobranza=false/true,
    // nunca undefined aquí, a diferencia del filtro del listado principal).
    this.svc.listBorradorCandidatas({
      rfc: this.rfcActual, ejercicio: this.ejercicioActual, periodo: this.periodoActual,
      soloCobranza: this.vista === 'cobranza',
    }).subscribe({
      next: (polizas) => {
        this.cancelarTodasCandidatas = polizas;
        this.cancelarTodasSeleccion  = new Set(polizas.map(p => p.id!));
        this.cancelarTodasLoading    = false;
      },
      error: (err) => {
        this.cancelarTodasLoading   = false;
        this.showCancelarTodasModal = false;
        this.toast.error(err?.error?.error || 'Error al cargar las pólizas en borrador');
      },
    });
  }

  cerrarCancelarTodasModal(): void {
    this.showCancelarTodasModal = false;
  }

  isCancelarTodasSeleccionada(id: number): boolean {
    return this.cancelarTodasSeleccion.has(id);
  }

  toggleCancelarTodasPoliza(id: number): void {
    if (this.cancelarTodasSeleccion.has(id)) this.cancelarTodasSeleccion.delete(id);
    else this.cancelarTodasSeleccion.add(id);
  }

  get cancelarTodasTodasMarcadas(): boolean {
    return this.cancelarTodasCandidatas.length > 0
      && this.cancelarTodasSeleccion.size === this.cancelarTodasCandidatas.length;
  }

  toggleCancelarTodasMarcarTodas(): void {
    this.cancelarTodasSeleccion = this.cancelarTodasTodasMarcadas
      ? new Set()
      : new Set(this.cancelarTodasCandidatas.map(p => p.id!));
  }

  confirmarCancelarTodas(): void {
    const ids = Array.from(this.cancelarTodasSeleccion);
    if (!ids.length || this.cancelarTodasEnviando) return;

    this.cancelarTodasEnviando = true;
    this.showCancelarTodasModal = false;
    this.mostrarCenterMsgLoading(`Cancelando ${ids.length} póliza(s)…`, 'danger');

    this.svc.cancelarTodas({
      rfc: this.rfcActual!, ejercicio: this.ejercicioActual!, periodo: this.periodoActual!,
      motivo: this.cancelarTodasMotivo || undefined,
      polizaIds: ids,
    }).subscribe({
      next: (res) => {
        this.cancelarTodasEnviando = false;
        const detalle = `${res.canceladas} de ${res.total} póliza(s)`
          + (res.errores.length ? ` — ${res.errores.length} con error` : '');
        // El "cancelando…" se muestra en rojo (acción destructiva en curso),
        // pero al terminar con éxito el mensaje final es verde — el color
        // representa el resultado (éxito), no la naturaleza de la acción.
        this.mostrarCenterMsgSuccess('Pólizas canceladas correctamente', detalle, 'success');
        this.load(1);
      },
      error: (err) => {
        this.cancelarTodasEnviando = false;
        this.cerrarCenterMsg();
        this.toast.error(err?.error?.error || 'Error al cancelar las pólizas');
      },
    });
  }

  // ── Rol ────────────────────────────────────────────────────────────────────
  canEdit(p: Poliza): boolean {
    return p.estado === 'borrador' || this.isAdmin;
  }

  // ── Revertir a borrador (solo admin) ───────────────────────────────────────
  revertir(p: Poliza): void {
    if (!p.id) return;
    this.openConfirm({
      title:               'Revertir a borrador',
      msg:                 `¿Revertir la póliza ${this.tipoLabel(p.tipo)}-${p.numero} a estado <strong>Borrador</strong>? Quedará editable nuevamente.`,
      btn:                 'Revertir',
      cls:                 'btn-confirm-warning',
      icon:                '↺',
      showMotivo:          true,
      showRevertirCuentas: true,
      cb:         () => this.svc.revertir(p.id!, this.confirmMotivo || undefined, this.confirmRevertirCuentas).subscribe({
        next:  () => { this.toast.success('Póliza revertida a borrador'); this.load(this.pagination.page); },
        error: (err) => this.toast.error(err?.error?.error || 'Error al revertir'),
      }),
    });
  }

  private readonly _alertLabels: Record<string, string> = {
    solo_sat:                  'Solo en SAT (sin ERP)',
    cancelado_sat:             'Cancelado en SAT',
    cancelacion_pendiente:     'Cancelación Pendiente en ERP',
    cancelado_erp_vigente_sat: 'Cancelado en ERP / Vigente en SAT',
    deshabilitado_erp:         'Deshabilitado en ERP / Vigente en SAT',
    no_encontrado:             'No encontrado en ningún sistema',
  };

  cfdiAlertLabel(uuid: string): string {
    const info = this.cfdiAlertMap[uuid];
    if (!info?.alerts?.length) return '';
    const lines = info.alerts.map(a => this._alertLabels[a] ?? a);
    if (info.satStatus) lines.push(`SAT: ${info.satStatus}`);
    if (info.erpStatus) lines.push(`ERP: ${info.erpStatus}`);
    return lines.join('\n');
  }

  cfdiTooltip(s: NonNullable<Poliza['cfdiSummary']>): string {
    const parts: string[] = [`${s.total} CFDI(s) vinculados`];
    if (s.cancelados > 0)  parts.push(`⚠ ${s.cancelados} cancelado(s) en SAT`);
    if (s.soloSat > 0)     parts.push(`${s.soloSat} solo en SAT (sin ERP)`);
    if (s.ambosLados > 0)  parts.push(`✓ ${s.ambosLados} verificado(s) en ambos lados`);
    return parts.join(' · ');
  }

  trackById(_: number, p: Poliza): number | undefined { return p.id; }

  // ── Reporte de asientos descuadrados ──────────────────────────────────────
  downloadReporteDescuadradas(): void {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    this.descargandoReporte = true;
    this.svc.downloadReporteDescuadradas({
      rfc:       this.rfcActual,
      ejercicio: this.ejercicioActual,
      periodo:   this.periodoActual,
    }).subscribe({
      next: (blob) => {
        this.descargandoReporte = false;
        const mes  = String(this.periodoActual!).padStart(2, '0');
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        a.download = `DescuadradosCFDI_${this.ejercicioActual}_${mes}_${this.rfcActual}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (err) => {
        this.descargandoReporte = false;
        this.toast.error(err?.error?.message ?? 'Error al generar el reporte');
      },
    });
  }

  // ── Exportar póliza al formato de importación CONTPAQi ────────────────────

  showContpaqExportModal = false;
  contpaqEsIngreso       = false;
  // true solo cuando la póliza mezcla Contado Y Crédito (2 folios de CONTPAQ).
  // Si solo hubo un tipo, es una sola póliza con un solo folio — no debe
  // registrar un segundo folio de Crédito que nunca existió.
  contpaqEsMixto         = false;
  contpaqTipoVentaUnico: 'Contado' | 'Credito' = 'Contado';
  contpaqExportForm = {
    fecha:           '',
    folioContado:    null as number | null,
    conceptoContado: '',
    folioCredito:    null as number | null,
    conceptoCredito: '',
  };

  // Exportar todas las sucursales (por defecto) o una/varias del catálogo.
  contpaqTodasSucursales = true;
  contpaqSucursalIds: number[] = [];

  onToggleTodasSucursales(): void {
    if (this.contpaqTodasSucursales) this.contpaqSucursalIds = [];
  }

  isSucursalSeleccionada(id: number): boolean {
    return this.contpaqSucursalIds.includes(id);
  }

  toggleSucursal(id: number): void {
    const i = this.contpaqSucursalIds.indexOf(id);
    if (i === -1) this.contpaqSucursalIds.push(id);
    else this.contpaqSucursalIds.splice(i, 1);
  }

  // Inserta el calificativo de tipo de venta en el concepto base ("Ingresos
  // por Ventas Suc. X Día: Y" -> "Ingresos por Ventas de Contado Suc. X Día: Y").
  // Mismo patrón que _conceptoConTipoVenta en poliza.service.js — debe
  // coincidir para que el override que manda este formulario no pise la
  // estructura correcta con el formato legacy "concepto - Ventas de Tipo".
  private _insertarTipoVenta(base: string, tipoVenta: 'Contado' | 'Credito'): string {
    return base.startsWith('Ingresos por Ventas ')
      ? base.replace('Ingresos por Ventas ', `Ingresos por Ventas de ${tipoVenta} `)
      : `${base} - Ventas de ${tipoVenta === 'Credito' ? 'Crédito' : tipoVenta}`;
  }

  // Abre el formulario previo al export con los valores calculados por default
  // (el usuario puede ajustarlos antes de generar el archivo).
  abrirExportContpaqForm(): void {
    if (!this.editingId) return;
    const fv = this.polizaForm.value;
    const concepto = fv.concepto ?? '';
    this.contpaqEsIngreso = fv.tipo === 'I';

    // metodoPago real solo se sabe por la regla aplicada a cada movimiento
    // (igual criterio que el backend: cualquier cosa distinta de 'PPD' cuenta
    // como Contado, incluyendo sin regla/null). Solo si aparecen AMBOS tipos
    // se trata como póliza mezclada — si no, es un solo folio, un solo tipo.
    const tieneContado = this.movimientos.some(m => m.regla?.metodoPago !== 'PPD');
    const tieneCredito = this.contpaqEsIngreso && this.movimientos.some(m => m.regla?.metodoPago === 'PPD');
    this.contpaqEsMixto = tieneContado && tieneCredito;
    this.contpaqTipoVentaUnico = (!tieneContado && tieneCredito) ? 'Credito' : 'Contado';

    this.contpaqExportForm = {
      fecha:           fv.fecha ?? '',
      folioContado:    this.editingNumero ?? null,
      conceptoContado: this.contpaqEsIngreso
        ? this._insertarTipoVenta(concepto, this.contpaqEsMixto ? 'Contado' : this.contpaqTipoVentaUnico)
        : concepto,
      folioCredito:    this.contpaqEsMixto && this.editingNumero != null ? this.editingNumero + 1 : null,
      conceptoCredito: this.contpaqEsMixto ? this._insertarTipoVenta(concepto, 'Credito') : '',
    };
    this.contpaqTodasSucursales = true;
    this.contpaqSucursalIds     = [];

    // Folio sugerido por rango de sucursal (ver siguienteFolioContpaq en
    // poliza.service.js) — pisa el default de arriba SOLO si la sucursal
    // tiene rango asignado; sigue siendo editable antes de exportar (aquí
    // no hay ningún cambio de flujo, solo mejora el valor calculado).
    // Ya no se muestra el formulario de confirmación — se exporta directo
    // con los valores por default (fecha/folio/concepto calculados arriba).
    this.svc.siguienteFolioContpaq(this.editingId).subscribe({
      next: (r) => {
        if (r.folioContado != null) {
          this.contpaqExportForm.folioContado = r.folioContado;
          this.contpaqExportForm.folioCredito = this.contpaqEsMixto ? r.folioCredito : null;
        }
        this.confirmarExportContpaq();
      },
      error: () => this.confirmarExportContpaq(),
    });
  }

  cerrarExportContpaqForm(): void {
    this.showContpaqExportModal = false;
  }

  // ── Mensaje flotante central (progreso / éxito) ─────────────────────────────
  // Usado tanto para "Póliza exportada" (tono success, verde) como para
  // "Cancelando pólizas…" / "Pólizas canceladas" (tono danger, rojo — para que
  // el color coincida con el resto de la UI de cancelación: btn-danger,
  // confirm-icon-danger, etc.). En modo 'loading' se queda fijo (sin
  // autodesaparecer, sin barra de progreso) hasta que se llame a
  // mostrarCenterMsgSuccess() o cerrarCenterMsg(); en modo 'success' se
  // autodesaparece solo.
  showCenterMsg    = false;
  centerMsgLeaving = false;
  centerMsgMode: 'loading' | 'success' = 'success';
  centerMsgTone: 'success' | 'danger'  = 'success';
  centerMsgTitle   = '';
  centerMsgDetail  = '';
  readonly centerMsgDuration = 2800; // ms visibles en modo success — marca la barra de progreso
  private centerMsgTimer?: ReturnType<typeof setTimeout>;
  private centerMsgLeaveTimer?: ReturnType<typeof setTimeout>;

  private mostrarCenterMsgLoading(title: string, tone: 'success' | 'danger' = 'success'): void {
    if (this.centerMsgTimer) clearTimeout(this.centerMsgTimer);
    if (this.centerMsgLeaveTimer) clearTimeout(this.centerMsgLeaveTimer);
    this.centerMsgMode    = 'loading';
    this.centerMsgTone    = tone;
    this.centerMsgTitle   = title;
    this.centerMsgDetail  = '';
    this.centerMsgLeaving = false;
    this.showCenterMsg = false;
    setTimeout(() => { this.showCenterMsg = true; });
  }

  private mostrarCenterMsgSuccess(title: string, detail: string, tone: 'success' | 'danger' = 'success'): void {
    if (this.centerMsgTimer) clearTimeout(this.centerMsgTimer);
    if (this.centerMsgLeaveTimer) clearTimeout(this.centerMsgLeaveTimer);
    this.centerMsgMode    = 'success';
    this.centerMsgTone    = tone;
    this.centerMsgTitle   = title;
    this.centerMsgDetail  = detail;
    this.centerMsgLeaving = false;
    // Se apaga y se prende en el siguiente tick para reiniciar la animación
    // de entrada y la barra de progreso si el mensaje ya estaba visible
    // (por ejemplo, viniendo de "Cancelando pólizas…").
    this.showCenterMsg = false;
    setTimeout(() => { this.showCenterMsg = true; });
    this.centerMsgTimer = setTimeout(() => this.cerrarCenterMsg(), this.centerMsgDuration);
  }

  cerrarCenterMsg(): void {
    if (!this.showCenterMsg || this.centerMsgLeaving) return;
    if (this.centerMsgTimer) clearTimeout(this.centerMsgTimer);
    this.centerMsgLeaving = true;
    this.centerMsgLeaveTimer = setTimeout(() => {
      this.showCenterMsg    = false;
      this.centerMsgLeaving = false;
    }, 220);
  }

  // ── Acceso directo al ZIP multi-póliza desde el modal de una sola póliza ────
  showZipExportModal = false;

  // Modo del selector principal antes de abrir el modal ZIP — se restaura al
  // cerrarlo para que el selector no quede en un modo oculto (2026-09-25).
  private modoGeneracionAntesDeZip: string | null = null;

  abrirZipDesdeModal(): void {
    this.showContpaqExportModal = false;
    this.modoGeneracionAntesDeZip = this.modoGeneracion;
    if (!this.modoEsMultiPoliza) this.modoGeneracion = 'porSucursal';
    this.showZipExportModal = true;
  }

  cerrarZipExportModal(): void {
    this.showZipExportModal = false;
    if (this.modoGeneracionAntesDeZip !== null) {
      this.modoGeneracion = this.modoGeneracionAntesDeZip;
      this.modoGeneracionAntesDeZip = null;
    }
  }

  confirmarZipDesdeModal(): void {
    this.exportarZipContpaq();
  }

  confirmarExportContpaq(): void {
    if (!this.editingId || this.exportandoContpaq) return;
    if (!this.contpaqTodasSucursales && this.contpaqSucursalIds.length === 0) {
      this.toast.error('Selecciona al menos una sucursal o marca «Todas las sucursales»');
      return;
    }
    this.exportandoContpaq = true;
    const f = this.contpaqExportForm;

    this.svc.exportarContpaq(this.editingId, {
      fecha:           f.fecha || undefined,
      folioContado:    f.folioContado ?? undefined,
      conceptoContado: f.conceptoContado || undefined,
      folioCredito:    this.contpaqEsMixto ? (f.folioCredito ?? undefined) : undefined,
      conceptoCredito: this.contpaqEsMixto ? (f.conceptoCredito || undefined) : undefined,
      centroCostoIds:  this.contpaqTodasSucursales ? undefined : this.contpaqSucursalIds,
    }).subscribe({
      next: (response) => {
        this.exportandoContpaq = false;
        const blob = response.body!;
        // CEDIS puede devolver un .zip (varias pólizas separadas: Contado,
        // Crédito, Bonificaciones, Descuentos/Devoluciones) en vez de un solo
        // .xlsx — la extensión tiene que coincidir con el Content-Type real,
        // si no Excel/Windows no puede abrir el archivo descargado.
        const esZip = (response.headers.get('Content-Type') || '').includes('zip');
        const fv  = this.polizaForm.value;
        const mes = String(fv.periodo ?? '').padStart(2, '0');
        const suc = this.contpaqTodasSucursales
          ? ''
          : '_' + this.centrosCosto
              .filter(c => this.contpaqSucursalIds.includes(c.id))
              .map(c => c.sucursal.replace(/[^\w-]+/g, ''))
              .join('-');
        const url = URL.createObjectURL(blob);
        const a   = document.createElement('a');
        a.href     = url;
        a.download = `Poliza_${this.tipoLabel(fv.tipo)}_${this.editingNumero ?? this.editingId}_${fv.ejercicio ?? ''}${mes}${suc}_CONTPAQ.${esZip ? 'zip' : 'xlsx'}`;
        a.click();
        URL.revokeObjectURL(url);

        // Se guarda directo con el folio que se acaba de usar para exportar —
        // ya no hace falta un modal de confirmación para esto.
        this.showContpaqExportModal = false;
        this._persistirFolioContpaq(f.folioContado, this.contpaqEsMixto ? f.folioCredito : null);

        const folioMsg = (this.contpaqEsMixto && f.folioCredito != null)
          ? `Folio ${f.folioContado} (Contado) · Folio ${f.folioCredito} (Crédito)`
          : `Folio ${f.folioContado}`;
        this.mostrarCenterMsgSuccess('Póliza exportada a CONTPAQ', folioMsg);
      },
      error: (err) => {
        this.exportandoContpaq = false;
        // responseType 'blob': el cuerpo del error también llega como Blob (2026-12-15: p. ej. "Kore no
        // respondió las ventas con tarjeta (NetPay)…"); se lee como texto para mostrar el mensaje real.
        if (err?.error instanceof Blob) {
          err.error.text().then((text: string) => {
            let msg = 'Error al exportar la póliza para CONTPAQ';
            try { msg = JSON.parse(text)?.error || msg; } catch { /* respuesta no era JSON */ }
            this.toast.error(msg);
          });
          return;
        }
        this.toast.error(err?.error?.error ?? 'Error al exportar la póliza para CONTPAQ');
      },
    });
  }

  // Guarda folioContado/folioCredito de CONTPAQ para la póliza en edición —
  // se llama automáticamente justo después de exportar, con el mismo folio
  // que se acaba de usar (ya no requiere confirmación manual del usuario).
  private _persistirFolioContpaq(folioContado: number | null, folioCredito: number | null): void {
    if (!this.editingId) return;
    this.svc.asociarFolioContpaq(this.editingId, { folioContado, folioCredito }).subscribe({
      next: (poliza) => {
        this.editingContpaqFolioContado = poliza.contpaqFolioContado ?? null;
        this.editingContpaqFolioCredito = poliza.contpaqFolioCredito ?? null;
        const item = this.polizas.find(p => p.id === this.editingId);
        if (item) {
          item.contpaqFolioContado = poliza.contpaqFolioContado;
          item.contpaqFolioCredito = poliza.contpaqFolioCredito;
        }
      },
      error: (err) => {
        this.toast.error(err?.error?.error ?? 'Error al guardar el folio de CONTPAQi');
      },
    });
  }

  // ── Generar y guardar póliza desde CFDIs ──────────────────────────────────
  // modoGeneracion: 'todas' (una póliza mezclando todo), 'porSucursal' (una
  // póliza por cada sucursal con CFDIs pendientes), 'porDia' (una póliza por
  // cada día del rango), o el id de una sucursal específica (una sola póliza,
  // solo con los CFDIs de esa sucursal). fechaInicio/fechaFin son opcionales
  // y acotan cualquiera de los modos anteriores a un rango de días.
  generarDesdeCfdis(): void {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    // En Cobranza solo se generan pólizas de Pago (CxC) — el selector ya lo
    // oculta/bloquea, esto es solo un candado defensivo por si el estado del
    // componente quedara desincronizado (ver ngOnInit).
    if (this.vista === 'cobranza') this.tipoCfdi = 'P';

    // Sin sucursal elegida no se genera nada (2026-09-25) — evita que se
    // mezclen todas las sucursales en una sola póliza. Excepción: en Cobranza
    // sí se permite "Todas las sucursales" (2026-09-29).
    const todasEnCobranza = this.vista === 'cobranza' && this.modoGeneracion === 'todas';
    if (!todasEnCobranza && (!this.modoGeneracion || isNaN(Number(this.modoGeneracion)))) {
      this.toast.error('Selecciona una sucursal para generar la póliza');
      return;
    }

    if (this.modoGeneracion === 'porSucursal') {
      this.generarPorSucursal();
      return;
    }
    if (this.modoGeneracion === 'porDia') {
      this.generarPorDia();
      return;
    }

    const centroCostoId = this.modoGeneracion === 'todas' ? undefined : Number(this.modoGeneracion);

    this.generando = true;
    this.cfdiMappingSvc.generarYGuardar({
      rfc:           this.rfcActual,
      ejercicio:     this.ejercicioActual,
      periodo:       this.periodoActual,
      tipoCfdi:      this.tipoCfdi,
      tipoPropuesta: this.tipoCfdi === 'P' ? 'D' : this.tipoCfdi,  // I→I, E→E, P→D
      centroCostoId,
      fechaInicio:     this.fechaInicio || undefined,
      fechaFin:        this.fechaFin    || undefined,
      formaPagoFiltro: this.tipoCfdi === 'P' ? (this.formaPagoFiltro || undefined) : undefined,
    }).pipe(
      timeout(300000),
    ).subscribe({
      next: (res: GenerarYGuardarResult) => {
        this.generando = false;
        this.generarAviso = res.sinRegla > 0 ? res : null;
        this.toast.success(`Póliza borrador creada con ${res.totalCfdis} CFDIs — ábrela desde la lista para revisarla`, 15000);
        this.load(1);
      },
      error: (err) => {
        this.generando = false;
        const msg = err?.name === 'TimeoutError'
          ? 'La operación tardó demasiado. Intenta de nuevo o contacta a soporte.'
          : (err?.error?.error || err?.message || 'Error al generar póliza');
        this.toast.error(msg);
      },
    });
  }

  private generarPorSucursal(): void {
    this.generando = true;
    this.resultadoPorSucursal = null;
    this.cfdiMappingSvc.generarYGuardarPorSucursal({
      rfc:           this.rfcActual!,
      ejercicio:     this.ejercicioActual!,
      periodo:       this.periodoActual!,
      tipoCfdi:      this.tipoCfdi,
      tipoPropuesta: this.tipoCfdi === 'P' ? 'D' : this.tipoCfdi,
      fechaInicio:     this.fechaInicio || undefined,
      fechaFin:        this.fechaFin    || undefined,
      formaPagoFiltro: this.tipoCfdi === 'P' ? (this.formaPagoFiltro || undefined) : undefined,
    }).pipe(
      timeout(600000),
    ).subscribe({
      next: (res: GenerarPorSucursalResult) => {
        this.generando = false;
        this.resultadoPorSucursal = res;
        const exitosas = res.resultados.filter(r => r.polizaId);
        const fallidas  = res.resultados.filter(r => !r.polizaId);
        this.toast.success(
          `${exitosas.length} póliza(s) generada(s)` +
          (fallidas.length ? ` — ${fallidas.length} sucursal(es) sin CFDIs pendientes` : ''),
        );
        this.load(1);
      },
      error: (err) => {
        this.generando = false;
        const msg = err?.name === 'TimeoutError'
          ? 'La operación tardó demasiado. Intenta de nuevo o contacta a soporte.'
          : (err?.error?.error || err?.message || 'Error al generar pólizas por sucursal');
        this.toast.error(msg);
      },
    });
  }

  private generarPorDia(): void {
    this.generando = true;
    this.resultadoPorDia = null;
    this.cfdiMappingSvc.generarYGuardarPorDia({
      rfc:           this.rfcActual!,
      ejercicio:     this.ejercicioActual!,
      periodo:       this.periodoActual!,
      tipoCfdi:      this.tipoCfdi,
      tipoPropuesta: this.tipoCfdi === 'P' ? 'D' : this.tipoCfdi,
      fechaInicio:     this.fechaInicio || undefined,
      fechaFin:        this.fechaFin    || undefined,
      formaPagoFiltro: this.tipoCfdi === 'P' ? (this.formaPagoFiltro || undefined) : undefined,
    }).pipe(
      timeout(600000),
    ).subscribe({
      next: (res: GenerarPorDiaResult) => {
        this.generando = false;
        this.resultadoPorDia = res;
        const exitosas = res.resultados.filter(r => r.polizaId);
        const fallidas  = res.resultados.filter(r => !r.polizaId);
        this.toast.success(
          `${exitosas.length} póliza(s) generada(s)` +
          (fallidas.length ? ` — ${fallidas.length} día(s) sin CFDIs pendientes` : ''),
        );
        this.load(1);
      },
      error: (err) => {
        this.generando = false;
        const msg = err?.name === 'TimeoutError'
          ? 'La operación tardó demasiado. Intenta de nuevo o contacta a soporte.'
          : (err?.error?.error || err?.message || 'Error al generar pólizas por día');
        this.toast.error(msg);
      },
    });
  }

  // ── Exportar a CONTPAQ en ZIP (modos por sucursal / por día / ambos) ─────────
  // Genera (si hace falta) todas las pólizas del modo actual y descarga un
  // único ZIP con un .xlsx por póliza, en carpetas por sucursal cuando aplica.
  exportarZipContpaq(): void {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    if (!this.modoEsMultiPoliza) return;
    // Mismo candado defensivo que generarDesdeCfdis() — en Cobranza solo Pago.
    if (this.vista === 'cobranza') this.tipoCfdi = 'P';

    this.exportandoZip = true;
    this.cfdiMappingSvc.exportarContpaqZip({
      rfc:           this.rfcActual,
      ejercicio:     this.ejercicioActual,
      periodo:       this.periodoActual,
      tipoCfdi:      this.tipoCfdi,
      tipoPropuesta: this.tipoCfdi === 'P' ? 'D' : this.tipoCfdi,
      modo:          this.modoGeneracion as 'porSucursal' | 'porDia' | 'porDiaYSucursal',
      fechaInicio:     this.fechaInicio || undefined,
      fechaFin:        this.fechaFin    || undefined,
      formaPagoFiltro: this.tipoCfdi === 'P' ? (this.formaPagoFiltro || undefined) : undefined,
    }).pipe(
      timeout(600000),
    ).subscribe({
      next: (blob) => {
        this.exportandoZip = false;
        this.showZipExportModal = false;
        const mes = String(this.periodoActual).padStart(2, '0');
        const url = URL.createObjectURL(blob);
        const a   = document.createElement('a');
        a.href     = url;
        a.download = `CONTPAQ_${this.rfcActual}_${this.ejercicioActual}${mes}_${this.modoGeneracion}.zip`;
        a.click();
        URL.revokeObjectURL(url);
        this.cerrarZipExportModal();
        this.toast.success('ZIP descargado — revisa el archivo _resumen.txt adentro para ver el detalle de cada póliza');
        this.load(1);
      },
      error: (err) => this.mostrarErrorZip(err),
    });
  }

  // Como exportarContpaqZip pide responseType:'blob' (para poder recibir el
  // .zip en éxito), Angular también entrega el cuerpo de ERROR como Blob en
  // vez de JSON ya parseado — hay que leerlo como texto y parsear a mano para
  // mostrar el mensaje real del backend (ej. el detalle de por qué no se pudo
  // generar ninguna póliza) en vez de un mensaje genérico.
  private mostrarErrorZip(err: any): void {
    this.exportandoZip = false;
    if (err?.name === 'TimeoutError') {
      this.toast.error('La operación tardó demasiado. Intenta de nuevo o contacta a soporte.');
      return;
    }
    if (err?.error instanceof Blob) {
      err.error.text().then((text: string) => {
        let msg = 'Error al exportar el ZIP de CONTPAQ';
        try { msg = JSON.parse(text)?.error || msg; } catch { /* respuesta no era JSON */ }
        this.toast.error(msg);
      });
      return;
    }
    this.toast.error(err?.error?.error || err?.message || 'Error al exportar el ZIP de CONTPAQ');
  }

  private _abrirPropuesta(p: PolizaPropuesta): void {
    this.editingId  = null;
    this.modalError = null;
    this.polizaForm.reset({
      tipo:        p.tipo,
      fecha:       p.fecha,
      concepto:    p.concepto,
      ejercicio:   p.ejercicio,
      periodo:     p.periodo,
      folio:       '',
      centroCosto: '',
    });
    this.movimientos = (p.movimientos ?? []).map((m: any) => ({
      cuentaId:    m.cuentaId ?? null,
      cuenta:      null,
      concepto:    m.concepto,
      serie:       '',
      ventaFecha:  '',
      centroCosto: '',
      debe:        Number(m.debe)  || 0,
      haber:       Number(m.haber) || 0,
      cfdiUuid:          m.cfdiUuid  ?? '',
      rfcTercero:        m.rfcTercero ?? '',
      _sinRegla:         m._sinRegla ?? false,
      comparisonStatus:  m._cfdiInfo?.comparisonStatus ?? null,
    }));
    if (this.movimientos.length === 0) this.movimientos = [this.emptyMovimiento(), this.emptyMovimiento()];
    this.cuentaSearch  = this.movimientos.map(() => '');
    this.cuentaResults = this.movimientos.map(() => []);
    this.movPageIdx = 0; this.recalcTotales();
    this.showModal = true;
  }

  // ── XML SAT ────────────────────────────────────────────────────────────────
  exportandoXml = false;

  descargarXmlSat(): void {
    if (!this.rfcActual || !this.ejercicioActual || !this.periodoActual) {
      this.toast.error('Selecciona una entidad y periodo activo primero');
      return;
    }
    this.exportandoXml = true;
    this.svc.xmlSat({
      rfc:       this.rfcActual,
      ejercicio: this.ejercicioActual,
      periodo:   this.periodoActual,
    }).subscribe({
      next: (blob) => {
        const mes = String(this.periodoActual).padStart(2, '0');
        const url = URL.createObjectURL(blob);
        const a   = document.createElement('a');
        a.href     = url;
        a.download = `Polizas_${this.ejercicioActual}_${mes}_${this.rfcActual}.xml`;
        a.click();
        URL.revokeObjectURL(url);
        this.exportandoXml = false;
      },
      error: (err) => {
        this.exportandoXml = false;
        this.toast.error(err?.error?.error || 'Error al generar XML SAT');
      },
    });
  }

  // ── Paginación ─────────────────────────────────────────────────────────────
  goPage(p: number): void { if (p >= 1 && p <= this.pagination.pages) this.load(p); }

  get paginationPages(): (number | null)[] {
    const total = this.pagination.pages;
    const cur   = this.pagination.page;
    if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
    if (cur <= 3)        return [1, 2, 3, null, total];
    if (cur >= total - 2) return [1, null, total - 2, total - 1, total];
    return [1, null, cur, null, total];
  }

  // ── Reglas CFDI ────────────────────────────────────────────────────────────
  switchToReglas(): void {
    this.activeTab = 'reglas';
    if (!this.rules.length && !this.loadingRules) this.loadRules();
  }

  loadRules(): void {
    this.loadingRules = true;
    this.cfdiMappingSvc.listRules().subscribe({
      next:  (r) => { this.rules = r; this.rulesPageIdx = 0; this.loadingRules = false; },
      error: () => { this.loadingRules = false; },
    });
  }

  // ── Paginación de Reglas ──────────────────────────────────────────────────
  readonly RULES_PAGE_SIZE = 20;
  rulesPageIdx  = 0;
  rulesBusqueda = '';
  rulesOnlyUsed = false;

  get rulesFiltered(): CfdiMappingRule[] {
    let list = this.rules;
    if (this.rulesOnlyUsed) list = list.filter(r => (r.vecesUsadaActiva ?? 0) > 0);
    const q = this.rulesBusqueda.trim().toLowerCase();
    if (!q) return list;
    return list.filter(r =>
      r.nombre?.toLowerCase().includes(q) ||
      (r.tipoComprobante ?? '').toLowerCase().includes(q) ||
      (r.rfcEmisor ?? '').toLowerCase().includes(q) ||
      (r.cuentaCargo ?? '').toLowerCase().includes(q) ||
      (r.cuentaAbono ?? '').toLowerCase().includes(q)
    );
  }

  get rulesPage(): CfdiMappingRule[] {
    const start = this.rulesPageIdx * this.RULES_PAGE_SIZE;
    return this.rulesFiltered.slice(start, start + this.RULES_PAGE_SIZE);
  }
  get rulesPageCount(): number {
    return Math.max(1, Math.ceil(this.rulesFiltered.length / this.RULES_PAGE_SIZE));
  }
  get rulesPaginationPages(): (number | null)[] {
    return this._buildSimplePages(this.rulesPageCount, this.rulesPageIdx + 1);
  }
  rulesGoPage(p: number): void {
    if (p < 0 || p >= this.rulesPageCount) return;
    this.rulesPageIdx = p;
  }

  // ── Paginación de Saldos Iniciales ────────────────────────────────────────
  readonly SALDOS_PAGE_SIZE = 20;
  saldosPageIdx = 0;

  get saldosPage(): AccountPlan[] {
    const start = this.saldosPageIdx * this.SALDOS_PAGE_SIZE;
    return this.saldosCuentasFiltradas.slice(start, start + this.SALDOS_PAGE_SIZE);
  }
  get saldosPageCount(): number {
    return Math.max(1, Math.ceil(this.saldosCuentasFiltradas.length / this.SALDOS_PAGE_SIZE));
  }
  get saldosPaginationPages(): (number | null)[] {
    return this._buildSimplePages(this.saldosPageCount, this.saldosPageIdx + 1);
  }
  saldosGoPage(p: number): void {
    if (p < 0 || p >= this.saldosPageCount) return;
    this.saldosPageIdx = p;
  }

  private _buildSimplePages(total: number, cur: number): (number | null)[] {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    if (cur <= 4)           return [1, 2, 3, 4, 5, null, total];
    if (cur >= total - 3)   return [1, null, total - 4, total - 3, total - 2, total - 1, total];
    return [1, null, cur - 1, cur, cur + 1, null, total];
  }

  openCreateRule(): void {
    this.editingRuleId  = null;
    this.ruleModalError = null;
    this.ruleForm.reset({
      nombre: '', tipoComprobante: null, rfcEmisor: '',
      metodoPago: null, formaPago: null,
      cuentaCargo: '', cuentaAbono: '', cuentaIva: '',
      cuentaIvaPPD: '', cuentaIvaRetenido: '', cuentaIsrRetenido: '',
      centroCosto: '', prioridad: 10, isActive: true,
    });
    this._resetRuleAccountSearch();
    this.showRuleModal = true;
  }

  openEditRule(rule: CfdiMappingRule): void {
    this.editingRuleId  = rule.id ?? null;
    this.ruleModalError = null;
    this.ruleForm.patchValue({
      nombre:            rule.nombre,
      tipoComprobante:   rule.tipoComprobante  ?? null,
      rfcEmisor:         rule.rfcEmisor         ?? '',
      metodoPago:        rule.metodoPago        ?? null,
      formaPago:         rule.formaPago         ?? null,
      cuentaCargo:       rule.cuentaCargo,
      cuentaAbono:       rule.cuentaAbono,
      cuentaIva:         rule.cuentaIva          ?? '',
      cuentaIvaPPD:      rule.cuentaIvaPPD       ?? '',
      cuentaIvaRetenido: rule.cuentaIvaRetenido  ?? '',
      cuentaIsrRetenido: rule.cuentaIsrRetenido  ?? '',
      centroCosto:       rule.centroCosto         ?? '',
      prioridad:         rule.prioridad,
      isActive:          rule.isActive,
    });
    // Precargar los inputs de búsqueda con el código actual
    this.ruleAccountSearch = {
      cuentaCargo:       rule.cuentaCargo       ?? '',
      cuentaAbono:       rule.cuentaAbono       ?? '',
      cuentaIva:         rule.cuentaIva          ?? '',
      cuentaIvaPPD:      rule.cuentaIvaPPD       ?? '',
      cuentaIvaRetenido: rule.cuentaIvaRetenido  ?? '',
      cuentaIsrRetenido: rule.cuentaIsrRetenido  ?? '',
    };
    this.ruleAccountResults = {};
    this.showRuleModal = true;
  }

  closeRuleModal(): void { this.showRuleModal = false; }

  saveRule(): void {
    if (this.savingRule || this.ruleForm.invalid) return;
    this.savingRule     = true;
    this.ruleModalError = null;

    const raw = this.ruleForm.value;
    const data: CfdiMappingRule = {
      ...raw,
      tipoComprobante:   raw.tipoComprobante   || null,
      rfcEmisor:         raw.rfcEmisor?.trim() || undefined,
      metodoPago:        raw.metodoPago        || null,
      formaPago:         raw.formaPago         || null,
      cuentaIva:         raw.cuentaIva?.trim()          || undefined,
      cuentaIvaPPD:      raw.cuentaIvaPPD?.trim()      || undefined,
      cuentaIvaRetenido: raw.cuentaIvaRetenido?.trim()  || undefined,
      cuentaIsrRetenido: raw.cuentaIsrRetenido?.trim()  || undefined,
      centroCosto:       raw.centroCosto?.trim()         || undefined,
    };

    const obs = this.editingRuleId
      ? this.cfdiMappingSvc.updateRule(this.editingRuleId, data)
      : this.cfdiMappingSvc.createRule(data);

    obs.subscribe({
      next: () => {
        this.savingRule    = false;
        this.showRuleModal = false;
        this.toast.success(this.editingRuleId ? 'Regla actualizada' : 'Regla creada');
        this.loadRules();
      },
      error: (err) => {
        this.savingRule     = false;
        this.ruleModalError = err?.error?.error || 'Error al guardar';
      },
    });
  }

  askDeleteRule(rule: CfdiMappingRule): void {
    this.deletingRule = rule;
    this.showDeleteRuleConfirm = true;
  }

  confirmDeleteRule(): void {
    if (!this.deletingRule?.id) return;
    this.deletingRuleInProgress = true;
    this.cfdiMappingSvc.deleteRule(this.deletingRule.id).subscribe({
      next: () => {
        this.deletingRuleInProgress  = false;
        this.showDeleteRuleConfirm   = false;
        this.deletingRule            = null;
        this.toast.success('Regla eliminada');
        this.loadRules();
      },
      error: (err) => {
        this.deletingRuleInProgress = false;
        this.toast.error(err?.error?.error || 'Error al eliminar');
      },
    });
  }

  cancelDeleteRule(): void { this.showDeleteRuleConfirm = false; this.deletingRule = null; }

  cfdiTipoLabel(t: string | null | undefined): string {
    return this.tiposCfdiOpts.find(x => x.value === (t ?? ''))?.label ?? '—';
  }

  trackByRuleId(_: number, r: CfdiMappingRule): number | undefined { return r.id; }

  get rulesActiveCount(): number { return this.rules.filter(r => r.isActive).length; }

  // ── Modal: pólizas donde se usó la regla ────────────────────────────────────
  showRuleUsageModal  = false;
  ruleUsageTarget:    CfdiMappingRule | null = null;
  ruleUsagePolizas:   PolizaUso[] = [];
  loadingRuleUsage    = false;

  openRuleUsage(rule: CfdiMappingRule): void {
    this.ruleUsageTarget    = rule;
    this.ruleUsagePolizas   = [];
    this.showRuleUsageModal = true;
    if (!(rule.vecesUsadaActiva ?? 0)) { this.loadingRuleUsage = false; return; }
    this.loadingRuleUsage = true;
    this.cfdiMappingSvc.getRulePolizas(rule.id!).subscribe({
      next:  (p) => { this.ruleUsagePolizas = p; this.loadingRuleUsage = false; },
      error: () => { this.loadingRuleUsage  = false; },
    });
  }

  closeRuleUsage(): void { this.showRuleUsageModal = false; this.ruleUsageTarget = null; this.loadingPolizaId = null; }

  loadingPolizaId: number | null = null;

  openPolizaFromUsage(p: PolizaUso): void {
    if (this.loadingPolizaId) return;
    this.loadingPolizaId = p.id;
    this.svc.getById(p.id).subscribe({
      next: (full) => {
        this.closeRuleUsage();
        this.openEdit(full);
      },
      error: () => { this.loadingPolizaId = null; },
    });
  }

  // ── Exportar póliza como Excel (.xlsx con ExcelJS) ────────────────────────
  async exportarPoliza(): Promise<void> {
    if (this.exportando) return;
    this.exportando = true;
    const ExcelJS = await import('exceljs').then(m => m.default ?? m);
    const fv  = this.polizaForm.value;
    const nom = `Poliza_${fv.tipo || 'X'}_${fv.ejercicio || ''}_${String(fv.periodo || '').padStart(2, '0')}_${fv.folio || this.editingId || 'nueva'}`;
    const mesLabel = this.meses.find(m => m.value === fv.periodo)?.label ?? '';

    const wb = new ExcelJS.Workbook();
    wb.creator = this.auth.currentUser.name || this.auth.currentUser.email;
    wb.created = new Date();

    const ws = wb.addWorksheet('Póliza', { views: [{ state: 'frozen', ySplit: 5 }] });

    // ── Paleta ──────────────────────────────────────────────────────────────
    const COLOR_HEADER  = '4F46E5'; // indigo-600
    const COLOR_DEBE    = 'EFF6FF'; // blue-50
    const COLOR_HABER   = 'F0FDF4'; // green-50
    const COLOR_TOTAL   = 'EEF2FF'; // indigo-50
    const COLOR_WARN    = 'FEF3C7'; // amber-100
    const COLOR_ERR     = 'FEE2E2'; // red-100

    const borderThin = { style: 'thin' as const, color: { argb: 'FFD1D5DB' } };
    const allBorders = { top: borderThin, left: borderThin, bottom: borderThin, right: borderThin };

    // ── Fila 1: Título ──────────────────────────────────────────────────────
    ws.mergeCells('A1:K1');
    const titleCell = ws.getCell('A1');
    titleCell.value = `PÓLIZA ${this.tipoLabel(fv.tipo)} — ${fv.ejercicio} · ${mesLabel}`;
    titleCell.font  = { bold: true, size: 14, color: { argb: 'FF' + COLOR_HEADER } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(1).height = 28;

    // ── Fila 2: Metadatos ───────────────────────────────────────────────────
    ws.mergeCells('A2:K2');
    const metaCell = ws.getCell('A2');
    metaCell.value = [
      `Concepto: ${fv.concepto || '—'}`,
      `Folio: ${fv.folio || '—'}`,
      `Fecha: ${fv.fecha || '—'}`,
      `Centro costo: ${fv.centroCosto || '—'}`,
      `Creado por: ${this.auth.currentUser.name || this.auth.currentUser.email}`,
    ].join('    |    ');
    metaCell.font = { size: 9, color: { argb: 'FF6B7280' } };
    metaCell.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(2).height = 18;

    // ── Fila 3: Balance ─────────────────────────────────────────────────────
    ws.mergeCells('A3:K3');
    const balCell  = ws.getCell('A3');
    const balDiff  = Math.abs(this.totalDebe - this.totalHaber);
    balCell.value  = this.isBalanced
      ? `✓  Póliza balanceada — Total: $${this.totalDebe.toFixed(2)}`
      : `⚠  Desbalanceada — Debe: $${this.totalDebe.toFixed(2)}  Haber: $${this.totalHaber.toFixed(2)}  Diferencia: $${balDiff.toFixed(2)}`;
    balCell.font   = { bold: true, size: 10, color: { argb: this.isBalanced ? 'FF10B981' : 'FFEF4444' } };
    balCell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: this.isBalanced ? 'FFD1FAE5' : 'FFFEE2E2' } };
    balCell.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(3).height = 20;

    // ── Fila 4: Encabezados de columna ──────────────────────────────────────
    const COLS = ['#','Cta. Código','Nombre Cuenta','Concepto del movimiento','Serie','Fecha Venta','Centro Costo','Debe','Haber','CFDI UUID','RFC Tercero'];
    const headerRow = ws.getRow(4);
    headerRow.height = 22;
    COLS.forEach((h, ci) => {
      const cell = headerRow.getCell(ci + 1);
      cell.value = h;
      cell.font  = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + COLOR_HEADER } };
      cell.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'center' : ci >= 7 && ci <= 8 ? 'right' : 'left' };
      cell.border = allBorders;
    });

    // ── Filas de datos ──────────────────────────────────────────────────────
    // Agrupar por CFDI para color alternado
    let cfdiColorIdx = -1;
    let lastUuid = '';

    this.movimientos.forEach((m, i) => {
      const row = ws.getRow(i + 5);
      row.height = 16;

      // Color de fondo por asiento CFDI
      if (m.cfdiUuid && m.cfdiUuid !== lastUuid) { cfdiColorIdx++; lastUuid = m.cfdiUuid; }
      const isCuentaFaltante = m.cuentaFaltante;
      const isImbalanced     = m.cfdiUuid ? this.imbalancedUuids.has(m.cfdiUuid) : false;
      const bgColor = isCuentaFaltante ? COLOR_WARN
                    : isImbalanced     ? COLOR_ERR
                    : (cfdiColorIdx % 2 === 1) ? 'F3F4F6' : 'FFFFFF';

      const rowData = [
        i + 1,
        (m.cuenta as any)?.codigo ?? m.cuentaId ?? '',
        (m.cuenta as any)?.nombre ?? '',
        m.concepto ?? '',
        m.serie ?? '',
        m.ventaFecha ?? '',
        m.centroCosto ?? '',
        Number(m.debe)  || 0,
        Number(m.haber) || 0,
        m.cfdiUuid   ?? '',
        m.rfcTercero ?? '',
      ];

      rowData.forEach((val, ci) => {
        const cell = row.getCell(ci + 1);
        cell.value = val;
        cell.border = allBorders;
        cell.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'center' : ci >= 7 && ci <= 8 ? 'right' : 'left' };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + (ci === 7 ? COLOR_DEBE : ci === 8 ? COLOR_HABER : bgColor) } };
        if (ci >= 7) cell.numFmt = '#,##0.00';
        if (ci === 0) cell.font = { size: 9, color: { argb: 'FF9CA3AF' } };
      });
    });

    // ── Fila de totales ─────────────────────────────────────────────────────
    const totalRowIdx = this.movimientos.length + 5;
    const totalRow    = ws.getRow(totalRowIdx);
    totalRow.height   = 20;
    ws.mergeCells(`A${totalRowIdx}:G${totalRowIdx}`);
    const totLabel = totalRow.getCell(1);
    totLabel.value = 'TOTALES';
    totLabel.font  = { bold: true, size: 10 };
    totLabel.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + COLOR_TOTAL } };
    totLabel.alignment = { horizontal: 'right', vertical: 'middle' };
    totLabel.border = allBorders;

    [8, 9].forEach(ci => {
      const cell = totalRow.getCell(ci);
      cell.value  = ci === 8 ? this.totalDebe : this.totalHaber;
      cell.numFmt = '#,##0.00';
      cell.font   = { bold: true, size: 10, color: { argb: this.isBalanced ? 'FF10B981' : 'FFEF4444' } };
      cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + COLOR_TOTAL } };
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
      cell.border = allBorders;
    });
    [10, 11].forEach(ci => {
      const cell = totalRow.getCell(ci);
      cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + COLOR_TOTAL } };
      cell.border = allBorders;
    });

    // ── Anchos de columna ───────────────────────────────────────────────────
    ws.columns = [
      { width: 5  }, // #
      { width: 14 }, // Código
      { width: 28 }, // Nombre
      { width: 38 }, // Concepto
      { width: 8  }, // Serie
      { width: 13 }, // Fecha
      { width: 14 }, // CC
      { width: 14 }, // Debe
      { width: 14 }, // Haber
      { width: 38 }, // UUID
      { width: 14 }, // RFC
    ];

    // ── Autofilter sobre encabezados ────────────────────────────────────────
    ws.autoFilter = { from: 'A4', to: 'K4' };

    // ── Descargar ───────────────────────────────────────────────────────────
    const buf  = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `${nom}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
    this.exportando = false;
  }

  // ── Reporte descuadrados Excel (client-side ExcelJS) ─────────────────────
  exportandoDescuadrados = false;

  exportarDescuadrados(): void {
    if (this.exportandoDescuadrados) return;
    if (this.imbalancedUuids.size === 0) {
      this.toast.error('No hay asientos descuadrados en esta póliza');
      return;
    }
    if (!this.rfcActual || !this.editingId) {
      this.toast.error('Guarda la póliza antes de exportar');
      return;
    }
    this.exportandoDescuadrados = true;

    this.svc.reporteDescuadradas({
      rfc:      this.rfcActual,
      polizaId: this.editingId,
    }).subscribe({
      next: async (res) => {
        try {
          const ExcelJS  = await import('exceljs').then(m => m.default ?? m);
          const fv       = this.polizaForm.value;
          const mesLabel = this.meses.find(m => m.value === fv.periodo)?.label ?? String(fv.periodo);
          const mes      = String(fv.periodo ?? '').padStart(2, '0');

          const wb = new ExcelJS.Workbook();
          wb.creator = this.auth.currentUser.name || this.auth.currentUser.email;
          wb.created = new Date();

          const ws = wb.addWorksheet('Descuadrados', { views: [{ state: 'frozen', ySplit: 4 }] });

          const COLOR_HEADER = '4F46E5';
          const COLOR_MOV    = 'EEF2FF';
          const borderThin   = { style: 'thin' as const, color: { argb: 'FFD1D5DB' } };
          const allBorders   = { top: borderThin, left: borderThin, bottom: borderThin, right: borderThin };
          const NUM_FMT      = '#,##0.00';

          const NCOLS = 18;

          // Fila 1: Título
          ws.mergeCells(`A1:R1`);
          const titleCell = ws.getCell('A1');
          titleCell.value = `ASIENTOS DESCUADRADOS — Póliza ${this.tipoLabel(fv.tipo)} #${fv.folio || this.editingId}  ·  ${fv.ejercicio} ${mesLabel}`;
          titleCell.font  = { bold: true, size: 13, color: { argb: 'FF' + COLOR_HEADER } };
          titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
          ws.getRow(1).height = 26;

          // Fila 2: Meta
          ws.mergeCells('A2:R2');
          const metaCell = ws.getCell('A2');
          metaCell.value = `${fv.concepto || ''}   |   CFDIs descuadrados: ${res.total}   |   Generado: ${new Date().toLocaleString('es-MX')}`;
          metaCell.font  = { size: 9, color: { argb: 'FF6B7280' } };
          metaCell.alignment = { vertical: 'middle', horizontal: 'center' };
          ws.getRow(2).height = 16;

          // Fila 3: Encabezados CFDI (bloque datos del comprobante)
          const CFDI_COLS = [
            '#','UUID','Tipo','Serie','Folio','Fecha CFDI','Moneda',
            'Emisor RFC','Emisor Nombre','Receptor RFC','Receptor Nombre',
            'Uso CFDI','Método Pago','Forma Pago',
            'Subtotal','IVA','Total','SAT Status',
          ];
          // Fila 3: Encabezados bloque CFDI
          const hdr3 = ws.getRow(3);
          hdr3.height = 18;
          CFDI_COLS.forEach((h, ci) => {
            const cell = hdr3.getCell(ci + 1);
            cell.value = h;
            cell.font  = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
            cell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + COLOR_HEADER } };
            cell.alignment = { vertical: 'middle', horizontal: ci >= 14 ? 'right' : 'center' };
            cell.border = allBorders;
          });

          // Fila 4: Encabezados bloque movimientos (mismas columnas, segunda línea de header)
          const MOV_COLS = [
            '','','','','','','',
            '','','','',
            '','','',
            'Total Debe','Total Haber','Diferencia','Alertas',
          ];
          const hdr4 = ws.getRow(4);
          hdr4.height = 16;
          MOV_COLS.forEach((h, ci) => {
            const cell = hdr4.getCell(ci + 1);
            cell.value = h || undefined;
            cell.font  = { bold: true, size: 8, italic: true, color: { argb: 'FF4F46E5' } };
            cell.fill  = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } };
            cell.border = allBorders;
          });

          // Datos
          let rowIdx = 5;
          let n      = 0;

          for (const r of res.rows) {
            const c    = r.cfdi;
            const diff = Number(r.diferencia);
            const bgHex = diff > 100 ? 'FEE2E2' : diff > 10 ? 'FEF3C7' : 'FEF9C3';
            n++;

            // Fila CFDI — datos completos del comprobante + totales del asiento
            const cfdiRow = ws.getRow(rowIdx++);
            cfdiRow.height = 16;
            const cfdiVals: (string | number | null | undefined)[] = [
              n,
              r.cfdiUuid,
              c?.tipoDeComprobante                          ?? '',
              c?.serie                                      ?? '',
              c?.folio                                      ?? '',
              c?.fecha ? new Date(c.fecha).toISOString().slice(0,10) : '',
              c?.moneda                                     ?? '',
              c?.emisor?.rfc                                ?? '',
              c?.emisor?.nombre                             ?? '',
              c?.receptor?.rfc                              ?? '',
              c?.receptor?.nombre                           ?? '',
              c?.receptor?.usoCfdi                          ?? '',
              c?.metodoPago                                 ?? '',
              c?.formaPago                                  ?? '',
              c?.subTotal                                   ?? null,
              c?.impuestos?.totalImpuestosTrasladados        ?? null,
              c?.total                                      ?? null,
              c?.satStatus                                  ?? '',
            ];
            cfdiVals.forEach((v, ci) => {
              const cell = cfdiRow.getCell(ci + 1);
              cell.value  = v ?? '';
              cell.font   = { bold: true, size: 9 };
              cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + bgHex } };
              cell.border = allBorders;
              if (ci >= 14 && ci <= 16) cell.numFmt = NUM_FMT;
            });

            // Fila de totales del asiento (Total Debe / Haber / Diferencia / Alertas)
            const totRow = ws.getRow(rowIdx++);
            totRow.height = 14;
            Array.from({ length: NCOLS }).forEach((_, ci) => {
              const cell = totRow.getCell(ci + 1);
              cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E7FF' } };
              cell.border = allBorders;
              cell.font   = { size: 9 };
            });
            const totDebe  = totRow.getCell(15);
            const totHaber = totRow.getCell(16);
            const totDiff  = totRow.getCell(17);
            const totAlert = totRow.getCell(18);
            totDebe.value  = Number(r.totalDebe);  totDebe.numFmt  = NUM_FMT; totDebe.font  = { bold: true, size: 9 };
            totHaber.value = Number(r.totalHaber); totHaber.numFmt = NUM_FMT; totHaber.font = { bold: true, size: 9 };
            totDiff.value  = diff;                 totDiff.numFmt  = NUM_FMT;
            totDiff.font   = { bold: true, size: 9, color: { argb: 'FFEF4444' } };
            totAlert.value = (this.cfdiAlertMap[r.cfdiUuid]?.alerts ?? []).join(', ') || '';
            totAlert.font  = { size: 8, italic: true, color: { argb: 'FFB45309' } };

            // Filas de movimientos del CFDI
            const movs = this.movimientos.filter(m => m.cfdiUuid === r.cfdiUuid);
            movs.forEach(m => {
              const mRow = ws.getRow(rowIdx++);
              mRow.height = 13;
              Array.from({ length: NCOLS }).forEach((_, ci) => {
                const cell = mRow.getCell(ci + 1);
                cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + COLOR_MOV } };
                cell.border = allBorders;
                cell.font   = { size: 8 };
              });
              mRow.getCell(8).value  = m.cuenta?.codigo ?? '';
              mRow.getCell(9).value  = m.cuenta?.nombre ?? '';
              mRow.getCell(10).value = m.concepto       ?? '';
              mRow.getCell(15).value = Number(m.debe  || 0); mRow.getCell(15).numFmt = NUM_FMT;
              mRow.getCell(16).value = Number(m.haber || 0); mRow.getCell(16).numFmt = NUM_FMT;
            });
          }

          // Anchos de columna
          const widths = [4,38,6,8,10,12,8,16,32,16,32,10,12,10,13,13,13,30];
          widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

          const buf  = await wb.xlsx.writeBuffer();
          const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
          const url  = URL.createObjectURL(blob);
          const a    = document.createElement('a');
          a.href     = url;
          a.download = `Descuadrados_${fv.tipo}_${fv.ejercicio}_${mes}_${fv.folio || this.editingId}.xlsx`;
          a.click();
          URL.revokeObjectURL(url);
        } finally {
          this.exportandoDescuadrados = false;
        }
      },
      error: (err) => {
        this.exportandoDescuadrados = false;
        this.toast.error(err?.error?.message ?? 'Error al generar el reporte');
      },
    });
  }

  // ── Cuentas T ──────────────────────────────────────────────────────────────
  readonly CUENTAS_T_MAX = 15;
  exportando      = false;
  showCuentasT    = false;
  expandedCuentasT = new Set<string>();
  cuentasTData: {
    codigo:     string;
    nombre:     string;
    debeMov:    { concepto: string; monto: number }[];
    haberMov:   { concepto: string; monto: number }[];
    totalDebe:  number;
    totalHaber: number;
    saldo:      number;
  }[] = [];

  abrirCuentasT(): void {
    const byAccount = new Map<string, typeof this.cuentasTData[0]>();
    for (const m of this.movimientos) {
      const codigo = (m.cuenta as any)?.codigo ?? String(m.cuentaId ?? '?');
      const nombre = (m.cuenta as any)?.nombre ?? '';
      if (!byAccount.has(codigo)) {
        byAccount.set(codigo, { codigo, nombre, debeMov: [], haberMov: [], totalDebe: 0, totalHaber: 0, saldo: 0 });
      }
      const t = byAccount.get(codigo)!;
      const d = Number(m.debe)  || 0;
      const h = Number(m.haber) || 0;
      if (d > 0) { t.debeMov.push({ concepto: m.concepto, monto: d }); t.totalDebe  += d; }
      if (h > 0) { t.haberMov.push({ concepto: m.concepto, monto: h }); t.totalHaber += h; }
    }
    for (const t of byAccount.values()) t.saldo = t.totalDebe - t.totalHaber;
    this.cuentasTData = [...byAccount.values()].sort((a, b) => a.codigo.localeCompare(b.codigo));
    this.expandedCuentasT.clear();
    this.showCuentasT = true;
  }

  toggleCuentaT(codigo: string): void {
    if (this.expandedCuentasT.has(codigo)) this.expandedCuentasT.delete(codigo);
    else this.expandedCuentasT.add(codigo);
  }

  cerrarCuentasT(): void { this.showCuentasT = false; }

  // ── Popup CFDI vinculado al movimiento ────────────────────────────────────
  selectedMovCfdi: typeof this.movimientos[0] | null = null;

  openMovCfdiInfo(m: typeof this.movimientos[0]): void {
    this.selectedMovCfdi = m;
  }

  closeMovCfdiInfo(): void {
    this.selectedMovCfdi = null;
  }

  // ── Modal detalle completo del CFDI ───────────────────────────────────────
  showCfdiDetalleModal = false;
  cfdiDetalle: CFDI | null = null;
  cfdiDetallePares: { label: string; source: string; cfdi: CFDI }[] = [];
  loadingCfdiDetalle = false;

  verCfdi(uuid: string): void {
    if (!uuid) return;
    this.loadingCfdiDetalle = true;
    this.cfdiDetalle        = null;
    this.cfdiDetallePares   = [];
    this.showCfdiDetalleModal = true;
    this.cfdiSvc.list({ uuid }).subscribe({
      next: (res) => {
        this.loadingCfdiDetalle = false;
        const cfdis = res.data ?? (res as any).cfdis ?? [];
        this.cfdiDetallePares = cfdis.map((c: CFDI) => ({
          label:  c.source,
          source: c.source,
          cfdi:   c,
        }));
        // Mostrar SAT por defecto; si no hay SAT, mostrar el primero
        this.cfdiDetalle = cfdis.find((c: CFDI) => c.source === 'SAT') ?? cfdis[0] ?? null;
      },
      error: () => {
        this.loadingCfdiDetalle = false;
        this.toast.error('No se pudo cargar el CFDI');
      },
    });
  }

  closeCfdiDetalle(): void {
    this.showCfdiDetalleModal = false;
    this.cfdiDetalle          = null;
    this.cfdiDetallePares     = [];
  }

  // ── Modal detalle de regla (solo lectura) ────────────────────────────────
  showReglaDetalleModal = false;
  reglaDetalle: CfdiMappingRule | null = null;

  abrirReglaDesdeMovimiento(reglaId: number | null | undefined): void {
    if (!reglaId) return;
    const encontrada = this.rules.find(r => r.id === reglaId);
    if (encontrada) {
      this.selectedMovCfdi    = null;
      this.reglaDetalle       = encontrada;
      this.showReglaDetalleModal = true;
      return;
    }
    this.cfdiMappingSvc.listRules().subscribe({
      next: (r) => {
        this.rules = r;
        const regla = r.find(x => x.id === reglaId);
        if (regla) {
          this.selectedMovCfdi    = null;
          this.reglaDetalle       = regla;
          this.showReglaDetalleModal = true;
        } else {
          this.toast.error('Regla no encontrada');
        }
      },
      error: () => {},
    });
  }

  closeReglaDetalle(): void {
    this.showReglaDetalleModal = false;
    this.reglaDetalle          = null;
  }

  // ── Búsqueda de cuentas en el modal de regla ───────────────────────────────
  searchRuleAccount(field: string, term: string): void {
    this.ruleAccountSearch[field] = term;
    // Si el usuario borra el campo, limpiar el valor en el form
    if (!term) this.ruleForm.get(field)?.setValue('');
    this.ruleAccountSearch$.next({ field, term });
  }

  selectRuleAccount(field: string, account: AccountPlan): void {
    this.ruleForm.get(field)?.setValue(account.codigo);
    this.ruleAccountSearch[field]  = `${account.codigo} — ${account.nombre}`;
    this.ruleAccountResults[field] = [];
  }

  closeRuleAccountDropdown(field: string): void {
    // Si el input no coincide con ninguna cuenta seleccionada, restaurar el código guardado
    const currentCode = this.ruleForm.get(field)?.value ?? '';
    if (currentCode) this.ruleAccountSearch[field] = currentCode;
    this.ruleAccountResults[field] = [];
  }

  private _resetRuleAccountSearch(): void {
    this.ruleAccountSearch  = {};
    this.ruleAccountResults = {};
  }

  // ── Saldos Iniciales ────────────────────────────────────────────────────────
  saldosCuentas:    AccountPlan[] = [];
  saldosMap:        Partial<Record<number, { debe: number; haber: number }>> = {};
  saldosLoading     = false;
  saldosGuardando   = false;
  saldosFiltroTipo  = '';
  saldosBusqueda    = '';
  saldosExistenteId: number | null = null;
  saldosEstado:      string | null = null;

  get saldosTotalDebe():  number { return Object.values(this.saldosMap).reduce((s, v) => Math.round((s + (Number(v?.debe)  || 0)) * 100) / 100, 0); }
  get saldosTotalHaber(): number { return Object.values(this.saldosMap).reduce((s, v) => Math.round((s + (Number(v?.haber) || 0)) * 100) / 100, 0); }
  get saldosBalanced():   boolean { return Math.abs(this.saldosTotalDebe - this.saldosTotalHaber) <= 0.01; }

  get saldosCuentasFiltradas(): AccountPlan[] {
    let list = this.saldosCuentas;
    if (this.saldosFiltroTipo) list = list.filter(c => c.tipo === this.saldosFiltroTipo);
    const q = this.saldosBusqueda.toLowerCase().trim();
    if (q) list = list.filter(c => c.codigo.toLowerCase().includes(q) || c.nombre.toLowerCase().includes(q));
    return list;
  }

  switchToSaldos(): void {
    this.activeTab = 'saldos';
    if (!this.saldosCuentas.length && !this.saldosLoading) this.cargarSaldosIniciales();
  }

  cargarSaldosIniciales(): void {
    if (!this.rfcActual || !this.ejercicioActual) {
      this.toast.error('Selecciona una entidad y ejercicio activo primero');
      return;
    }
    this.saldosLoading = true;
    this.accountSvc.list().subscribe({
      next: (cuentas) => {
        this.saldosCuentas = cuentas;
        this.svc.list({ rfc: this.rfcActual, ejercicio: this.ejercicioActual, tipo: 'A', periodo: 1, limit: 5 }).subscribe({
          next: (res) => {
            if (res.polizas.length > 0) {
              this.svc.getById(res.polizas[0].id!).subscribe({
                next: (p) => {
                  this.saldosExistenteId = p.id ?? null;
                  this.saldosEstado      = p.estado ?? null;
                  this.saldosMap = {};
                  for (const m of p.movimientos ?? []) {
                    if (m.cuentaId) this.saldosMap[m.cuentaId] = { debe: Number(m.debe) || 0, haber: Number(m.haber) || 0 };
                  }
                  this.saldosLoading = false;
                },
                error: () => { this.saldosLoading = false; },
              });
            } else {
              this.saldosExistenteId = null;
              this.saldosEstado      = null;
              this.saldosMap = {};
              this.saldosLoading = false;
            }
          },
          error: () => { this.saldosLoading = false; },
        });
      },
      error: () => { this.saldosLoading = false; },
    });
  }

  setSaldoDebe(id: number, event: Event): void {
    const v = parseFloat((event.target as HTMLInputElement).value) || 0;
    if (!this.saldosMap[id]) this.saldosMap[id] = { debe: 0, haber: 0 };
    this.saldosMap[id] = { ...this.saldosMap[id], debe: v };
  }

  setSaldoHaber(id: number, event: Event): void {
    const v = parseFloat((event.target as HTMLInputElement).value) || 0;
    if (!this.saldosMap[id]) this.saldosMap[id] = { debe: 0, haber: 0 };
    this.saldosMap[id] = { ...this.saldosMap[id], haber: v };
  }

  guardarSaldosIniciales(): void {
    if (!this.rfcActual || !this.ejercicioActual) return;
    if (this.saldosEstado === 'contabilizada') {
      this.toast.error('La apertura ya está contabilizada. Para modificarla, reviértela desde la lista de Pólizas.');
      return;
    }
    if (!this.saldosBalanced) {
      this.toast.error(`Saldos desbalanceados — Debe: ${this.saldosTotalDebe.toFixed(2)}, Haber: ${this.saldosTotalHaber.toFixed(2)}`);
      return;
    }
    const movimientos = this.saldosCuentas
      .filter(c => (this.saldosMap[c.id]?.debe || 0) > 0 || (this.saldosMap[c.id]?.haber || 0) > 0)
      .map((c, i) => ({
        orden:    i + 1,
        cuentaId: c.id,
        concepto: `Saldo inicial ${c.codigo}`,
        debe:     Number(this.saldosMap[c.id]?.debe)  || 0,
        haber:    Number(this.saldosMap[c.id]?.haber) || 0,
      }));

    if (movimientos.length < 2) { this.toast.error('Ingresa al menos 2 cuentas con saldo'); return; }

    const poliza: Poliza = {
      tipo:      'A',
      fecha:     `${this.ejercicioActual}-01-01`,
      concepto:  `Saldos iniciales ${this.ejercicioActual}`,
      ejercicio: this.ejercicioActual,
      periodo:   1,
      rfc:       this.rfcActual!,
      creadoPor: this.auth.currentUser.name || this.auth.currentUser.email,
      movimientos,
    };

    this.saldosGuardando = true;
    const obs = this.saldosExistenteId
      ? this.svc.update(this.saldosExistenteId, poliza)
      : this.svc.create(poliza);

    obs.pipe(
      switchMap((p) => {
        this.saldosExistenteId = p.id ?? null;
        return this.svc.contabilizar(p.id!);
      }),
    ).subscribe({
      next: (p) => {
        this.saldosEstado    = 'contabilizada';
        this.saldosGuardando = false;
        this.toast.success('Asiento de apertura guardado y contabilizado');
      },
      error: (err) => {
        this.saldosGuardando = false;
        this.toast.error(err?.error?.error || 'Error al guardar saldos iniciales');
      },
    });
  }
}
