import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges } from '@angular/core';
import { BankService } from '../../../../core/services/bank.service';
import { AuthService } from '../../../../core/services/auth.service';
import { BankMovement } from '../../../../core/models/bank.model';
import {
  FichaEfectivoTransferenciaBandeja, FichaEfectivoTransferenciaPendiente,
  FichaEfectivoTransferenciaCandidatoMovimiento, FichaEfectivoTransferenciaBanco,
} from '../../../../core/models/ficha-efectivo-transferencia.model';

@Component({
  standalone: false,
  selector: 'app-transferencias-caja-panel',
  templateUrl: './transferencias-caja-panel.component.html',
  styleUrls: ['./transferencias-caja-panel.component.css'],
})
export class TransferenciasCajaPanelComponent implements OnChanges {
  @Input() visible = false;
  @Output() closed = new EventEmitter<void>();
  // El padre (banks.component) ya tiene el erp-modal existente (ficha + comprobante
  // de respaldo) — reusamos ESE modal en vez de duplicar su UI acá. Este panel solo
  // pregunta y, si el usuario acepta, reenvía el movimiento recién confirmado.
  @Output() abrirFicha = new EventEmitter<BankMovement>();

  bandeja: FichaEfectivoTransferenciaBandeja | null = null;
  loading = false;
  error: string | null = null;

  // Buscador por importe (parcial, no exacto) — pedido explícito del usuario: escribir
  // "100" debe encontrar 10000, 1000.50, etc. Se normaliza a solo dígitos (se ignoran
  // puntos/comas) para que no importe cómo el usuario tipee el número.
  montoFiltro = '';

  // Filtro por candidatos (pedido explícito del usuario): "con" incluye TANTO 1 candidato
  // como ambiguos (2+) — el criterio es "tiene algo que revisar", no una cantidad exacta.
  candidatoFiltro: 'todos' | 'con' | 'sin' = 'todos';

  // Filtro por rango de fecha (ancla en fechaFin de la ficha, antes era fechaRecepcion
  // de Kore — mismo criterio heredado de Transferencias entre cajas). ISO yyyy-mm-dd,
  // mismo formato que el resto de los usos de app-date-range-popover.
  filtroFechaDesde = '';
  filtroFechaHasta = '';

  // _id de la transferencia con una confirmación en curso — deshabilita SOLO sus propios
  // botones (evita doble-click sobre el mismo grupo mientras el resto de la bandeja sigue usable).
  confirmandoId: string | null = null;
  confirmError: string | null = null;

  // Mensaje flotante tras confirmar un match — pedido explícito del usuario: ofrecer
  // cargar la ficha + comprobante de una vez, sin que el usuario tenga que ir a buscar
  // el movimiento manualmente en la tabla principal de Bancos.
  postConfirmPrompt: { movimiento: BankMovement } | null = null;

  // CORRECCIÓN 2026-09-08 (pedido explícito del usuario): cuando hay 2+ candidatos
  // empatados en monto, mostrarlos todos SIEMPRE expandidos hacía crecer la tarjeta sin
  // límite y desplazaba el resto de la bandeja. Ahora quedan colapsados por defecto (cero
  // desplazamiento al cargar) — el usuario decide expandir, y ahí adentro elige UNA opción
  // (radio) antes de poder confirmar, en vez de un botón "Confirmar" por cada candidato.
  private _expandidas   = new Set<string>();
  private _seleccionAmbiguo = new Map<string, number>();

  estaExpandido(matchId: string): boolean {
    return this._expandidas.has(matchId);
  }

  toggleExpandido(matchId: string): void {
    if (this._expandidas.has(matchId)) this._expandidas.delete(matchId);
    else this._expandidas.add(matchId);
  }

  seleccionActiva(matchId: string): number | null {
    return this._seleccionAmbiguo.get(matchId) ?? null;
  }

  seleccionar(matchId: string, index: number): void {
    this._seleccionAmbiguo.set(matchId, index);
  }

  confirmarSeleccionActiva(item: FichaEfectivoTransferenciaPendiente): void {
    const idx = this.seleccionActiva(item.match._id);
    if (idx === null) return;
    this.confirmar(item, item.candidatos[idx]);
  }

  // Descarte MANUAL: para fichas "Sin candidatos" que el contador sabe que ya fueron
  // identificadas por otra vía (fuera de este panel). NUNCA vincula nada contra CxC —
  // solo saca el match de la bandeja. Mismo criterio que _expandidas/_seleccionAmbiguo
  // (confirmación en 2 pasos, sin usar window.confirm() nativo).
  private _pidiendoConfirmacionDescarte = new Set<string>();
  descartandoId: string | null = null;
  descartarError: string | null = null;

  pideConfirmacionDescarte(matchId: string): boolean {
    return this._pidiendoConfirmacionDescarte.has(matchId);
  }

  togglePedirConfirmacionDescarte(matchId: string): void {
    if (this._pidiendoConfirmacionDescarte.has(matchId)) this._pidiendoConfirmacionDescarte.delete(matchId);
    else this._pidiendoConfirmacionDescarte.add(matchId);
  }

  descartarManual(item: FichaEfectivoTransferenciaPendiente): void {
    if (this.descartandoId) return;
    this.descartandoId  = item.match._id;
    this.descartarError = null;

    this.bankService.descartarFichaEfectivoTransferenciaManual(item.match._id).subscribe({
      next: () => {
        this.descartandoId = null;
        if (this.bandeja) {
          this.bandeja = {
            ...this.bandeja,
            pendientes: this.bandeja.pendientes.filter(p => p.match._id !== item.match._id),
          };
        }
        this._pidiendoConfirmacionDescarte.delete(item.match._id);
      },
      error: (err) => {
        this.descartandoId  = null;
        this.descartarError = err?.error?.error || 'Error al descartar el match manualmente';
      },
    });
  }

  // Sincronización manual: botón de refresco explícito — el GET de la bandeja ya
  // sincroniza solo (todo Mongo local, sin latencia de red externa a diferencia de
  // Kore), así que esto solo fuerza una vuelta extra antes de recargar.
  syncing        = false;
  syncError:   string | null = null;
  syncResultado: { nuevos: number } | null = null;

  constructor(
    private bankService: BankService,
    public  auth:        AuthService,
  ) {}

  // Bug real (reportado por el usuario, heredado de Transferencias entre cajas): con el
  // guard "!this.bandeja" original, reabrir el panel en la MISMA sesión (sin recargar la
  // página) mostraba la bandeja vieja, cacheada desde la primera apertura. Mismo criterio
  // que report-panel/rules-panel: recargar SIEMPRE que el panel se vuelve a mostrar.
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['visible'] && this.visible) this._cargar();
  }

  private _cargar(): void {
    this.loading = true;
    this.error   = null;
    this.bankService.getFichasEfectivoTransferenciasBandeja().subscribe({
      next: (bandeja) => { this.bandeja = bandeja; this.loading = false; },
      error: (err) => {
        this.error   = err?.error?.error || 'Error al cargar las fichas de efectivo sin vincular';
        this.loading = false;
      },
    });
  }

  recargar(): void {
    this.bandeja = null;
    this._cargar();
  }

  cerrar(): void {
    this.closed.emit();
  }

  sumaGrupo(grupo: FichaEfectivoTransferenciaCandidatoMovimiento[]): number {
    return grupo.reduce((acc, m) => acc + (m.deposito ?? 0), 0);
  }

  // CORRECCIÓN 2026-12-17 (bug real: el match ya no es por banco — ver
  // ficha-efectivo-transferencia.model.ts). `bancos` es puramente informativo: el depósito
  // real puede caer en cualquiera de las cuentas listadas, no se acota a una sola.
  textoBancos(bancos: FichaEfectivoTransferenciaBanco[]): string {
    if (!bancos?.length) return '—';
    return bancos.map(b => b.banco || '—').join(' / ');
  }

  private _normalizarMonto(valor: number | string): string {
    return String(valor).replace(/[^\d]/g, '');
  }

  // CORRECCIÓN 2026-09-08 (bug real, reportado por el usuario): quitar solo los
  // caracteres no-dígito de un filtro con decimales explícitos (ej. "1200.00")
  // AGREGA ceros de más — "1200.00" se convertía en "120000", que ya no calzaba
  // con "1200" (cómo JS serializa el número 1200, sin ceros decimales). Si el
  // filtro trae un punto (separador decimal, mismo criterio que el resto de la
  // app — la coma es separador de miles, ej. "$10,000.00"), se interpreta como
  // el NÚMERO que representa y se re-normaliza con el MISMO criterio que el
  // monto real, para que "1200.00" y "1000.50" calcen exacto contra 1200 y
  // 1000.50 tal como los serializa JS.
  private _normalizarFiltro(filtro: string): string {
    const trimmed = filtro.trim();
    if (trimmed.includes('.')) {
      const limpio = trimmed.replace(/[^\d.]/g, '');
      const numero = parseFloat(limpio);
      if (!Number.isNaN(numero)) return this._normalizarMonto(numero);
    }
    return trimmed.replace(/[^\d]/g, '');
  }

  // fechaFin viaja como yyyy-mm-dd plano (igual que FichaEfectivo.fechaFin) — se compara
  // directo, sin slice, a diferencia de fechaRecepcion de Kore que era un ISO datetime.
  get pendientesFiltrados(): FichaEfectivoTransferenciaPendiente[] {
    let pendientes = this.bandeja?.pendientes ?? [];

    const filtro = this._normalizarFiltro(this.montoFiltro);
    if (filtro) pendientes = pendientes.filter(p => this._normalizarMonto(p.match.importe).includes(filtro));

    if (this.candidatoFiltro === 'con') pendientes = pendientes.filter(p => p.candidatos.length > 0);
    else if (this.candidatoFiltro === 'sin') pendientes = pendientes.filter(p => p.candidatos.length === 0);

    if (this.filtroFechaDesde || this.filtroFechaHasta) {
      pendientes = pendientes.filter(p => {
        const fechaFin = p.match.fechaFin;
        if (!fechaFin) return false;
        if (this.filtroFechaDesde && fechaFin < this.filtroFechaDesde) return false;
        if (this.filtroFechaHasta && fechaFin > this.filtroFechaHasta) return false;
        return true;
      });
    }

    return pendientes;
  }

  confirmar(item: FichaEfectivoTransferenciaPendiente, grupo: FichaEfectivoTransferenciaCandidatoMovimiento[]): void {
    if (this.confirmandoId) return;
    this.confirmandoId = item.match._id;
    this.confirmError  = null;

    // AJUSTE 2026-12-17 (pedido explícito del usuario, caso real: una ficha depositada en 2
    // exhibiciones) — manda TODOS los movimientos del grupo elegido, no solo el primero.
    const movementIds = grupo.map(mov => mov._id);
    this.bankService.confirmarFichaEfectivoTransferenciaMatch(item.match._id, movementIds).subscribe({
      next: (res) => {
        this.confirmandoId = null;
        // Quita este match de "pendientes" — ya no aplica sin recargar toda la
        // bandeja (los candidatos de los demás no cambiaron).
        if (this.bandeja) {
          this.bandeja = {
            ...this.bandeja,
            pendientes: this.bandeja.pendientes.filter(p => p.match._id !== item.match._id),
          };
        }
        this._expandidas.delete(item.match._id);
        this._seleccionAmbiguo.delete(item.match._id);
        // Con un split de 2+, se ofrece cargar la ficha solo sobre el PRIMER movimiento
        // (mismo criterio que el panel original de Transferencias entre cajas).
        const movimiento = res.movimientos?.[0];
        if (movimiento) this.postConfirmPrompt = { movimiento };
      },
      error: (err) => {
        this.confirmandoId = null;
        this.confirmError  = err?.error?.error || 'Error al confirmar el match';
      },
    });
  }

  cargarFichaAhora(): void {
    if (this.postConfirmPrompt) this.abrirFicha.emit(this.postConfirmPrompt.movimiento);
    this.postConfirmPrompt = null;
  }

  descartarPrompt(): void {
    this.postConfirmPrompt = null;
  }

  sincronizarManual(): void {
    if (this.syncing) return;
    this.syncing        = true;
    this.syncError      = null;
    this.syncResultado  = null;

    this.bankService.sincronizarFichasEfectivoTransferenciasManual().subscribe({
      next: (resultado) => {
        this.syncing       = false;
        this.syncResultado = resultado;
        this.recargar();
      },
      error: (err) => {
        this.syncing   = false;
        this.syncError = err?.error?.error || 'Error al sincronizar';
      },
    });
  }

}
