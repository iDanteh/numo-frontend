import { Component, EventEmitter, OnDestroy, Output } from '@angular/core';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged, switchMap, takeUntil } from 'rxjs/operators';
import { of } from 'rxjs';
import {
  LoyaltyService, LoyaltyCard, LoyaltyComisionesPreview, LoyaltyPagoComisionesResult,
  LoyaltyComisionBonificacionConfig,
} from '../../../core/services/loyalty.service';
import { SERIE_FOLIO_RE } from '../lealtad.constants';

/**
 * "Pago de comisiones" (2026-12-03, pedido explícito del usuario, loyalty:comisiones) — modal
 * nuevo, botón propio en la lista de tarjetas (no por-fila: el cajero ya trae ambos datos,
 * tarjeta/nombre Y Serie-Folio, no necesita partir de una fila ya filtrada).
 *
 * DOS búsquedas INDEPENDIENTES (decisión de diseño explícita: no hay cruce automático CxC↔tarjeta
 * — ver revisión, el único precedente real, acumulación, tampoco deriva el cliente desde la CxC):
 *   1. Tarjeta/nombre: mismo `loyalty.listar({search})` que ya usa tarjetas-list, con su propio
 *      debounce — el cajero elige de una lista corta de candidatos.
 *   2. Serie-Folio: se consulta con /preview (solo lectura) ANTES de confirmar, a propósito
 *      distinto del patrón de movimiento-modal (acumulación/canje nunca muestran el monto antes
 *      de confirmar) — acá el usuario pidió ver subtotal/total/montos antes de aplicar nada.
 *
 * El backend NUNCA confía en lo que el preview mostró: al confirmar, recalcula todo desde cero.
 */
@Component({
  standalone: false,
  selector: 'app-pago-comisiones-modal',
  templateUrl: './pago-comisiones-modal.component.html',
  styleUrls: ['./pago-comisiones-modal.component.css'],
})
export class PagoComisionesModalComponent implements OnDestroy {
  @Output() registered = new EventEmitter<LoyaltyPagoComisionesResult>();
  @Output() closed     = new EventEmitter<void>();

  // ── Paso 1: tarjeta ────────────────────────────────────────────────────────
  cardSearch = '';
  cardResults: LoyaltyCard[] = [];
  cardSearching = false;
  selectedCard: LoyaltyCard | null = null;
  private cardSearch$ = new Subject<string>();

  // `position: fixed` (no `absolute`) — hoisted fuera de .modal-box/.modal-body, ambos con
  // overflow que recortaría un position:absolute anidado que se saliera del body del modal. Mismo
  // criterio exacto que .erp-cfdi-results/onCfdiInputFocus en erp-modal.component.ts: coordenadas
  // calculadas acá con getBoundingClientRect() del input, nunca con CSS puro.
  cardResultsPos: { top: number; left: number; width: number } | null = null;

  // ── Paso 2: Serie-Folio / preview ──────────────────────────────────────────
  serieFolio = '';
  preview: LoyaltyComisionesPreview | null = null;
  previewing = false;

  // Opción de bonificación (2026-12-24, pedido explícito del usuario: "habilitar la opción de que
  // el usuario seleccione") — solo 2 combinaciones posibles, % reales leídos de Configuración de
  // Tuberos (nunca hardcodeados acá: si cambian la config, el modal refleja el valor vigente).
  opcionBonificacion: 'A' | 'B' = 'A';
  comisionBonificacionConfig: LoyaltyComisionBonificacionConfig | null = null;

  // ── Paso 3: confirmar ───────────────────────────────────────────────────────
  // Agente (2026-12-28, pedido explícito del usuario): precargado desde
  // `LoyaltyCard.vendedorNombre` al elegir la tarjeta (ver elegirCard()) — ese campo YA resuelve la
  // prioridad Kore-webhook-gana-sobre-import a nivel de modelo (ver LoyaltyCard.js), así que acá no
  // hace falta elegir entre dos fuentes, solo leerlo. Sigue EDITABLE (a diferencia de "recibe"): si
  // el cliente no tiene vendedor asociado queda vacío y el cajero lo captura a mano, igual que
  // antes.
  agente = '';
  // "Recibe" (2026-12-04, BLOQUEADO a pedido del usuario) — siempre el nombre de la tarjeta
  // elegida (ver elegirCard()), nunca editable; se sigue guardando tal cual al confirmar (snapshot,
  // ver registrarPagoComisiones en el backend). "Elaboró"/"Autoriza" tampoco viven acá — el backend
  // los resuelve 100% desde Configuración de Tuberos al confirmar/previsualizar.
  recibe = '';
  justificacionEfectivo = '';
  saving = false;

  // Comprobante PDF — vista previa (solo lectura, nunca escribe nada) vs. descarga oficial (ver
  // confirmar() más abajo, dispara la descarga automática al confirmar el pago, nunca antes: así
  // nunca se generan N comprobantes de operaciones que no se llegaron a confirmar).
  previewingComprobante = false;

  error = '';

  private destroy$ = new Subject<void>();

  constructor(private loyalty: LoyaltyService) {
    this.cardSearch$.pipe(
      debounceTime(350),
      distinctUntilChanged(),
      switchMap((term) => {
        const q = term.trim();
        if (q.length < 2) return of<LoyaltyCard[]>([]);
        this.cardSearching = true;
        return this.loyalty.listar({ search: q, limit: 8 }).pipe(
          switchMap((res) => of(res.cards)),
        );
      }),
      takeUntil(this.destroy$),
    ).subscribe({
      next: (cards) => { this.cardResults = cards; this.cardSearching = false; },
      error: () => { this.cardResults = []; this.cardSearching = false; },
    });

    this.loyalty.obtenerComisionBonificacionConfig().pipe(takeUntil(this.destroy$)).subscribe({
      next: (cfg) => { this.comisionBonificacionConfig = cfg; },
      // Silencioso a propósito: si falla, los radios igual funcionan (solo no muestran el % real
      // hasta que el usuario reintente) — nunca bloquea el flujo de pago por esto.
      error: () => {},
    });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  onCardSearchChange(): void {
    this.selectedCard = null;
    this.cardSearch$.next(this.cardSearch);
  }

  /** Posición del dropdown fijada al hacer foco en el input (mismo criterio que
   *  onCfdiInputFocus en erp-modal.component.ts) — se recalcula cada vez que el campo gana foco,
   *  nunca con CSS puro, porque .modal-box recortaría un position:absolute anidado. */
  onCardSearchFocus(event: Event): void {
    const rect = (event.target as HTMLElement).getBoundingClientRect();
    this.cardResultsPos = { top: rect.bottom + 4, left: rect.left, width: rect.width };
  }

  elegirCard(card: LoyaltyCard): void {
    this.selectedCard = card;
    this.cardResults = [];
    this.cardSearch = `${card.nombre} — ${card.telefono}`;
    // `recibe` (2026-12-04, BLOQUEADO a pedido del usuario): siempre el nombre real de la tarjeta
    // elegida — "quien recibe" es el cliente de esta operación puntual, nunca un default genérico
    // de configuración (eso sí tiene sentido para "Elaboró"/"Autoriza", que son roles fijos de la
    // empresa, pero no para este campo). El input queda `disabled` en el template.
    this.recibe = card.nombre;
    // `agente` (2026-12-28): precarga desde el vendedor ya asignado al cliente, vacío si no tiene
    // (el cajero lo captura a mano en ese caso, igual que antes). A diferencia de `recibe`, queda
    // editable — el cajero puede corregirlo si hace falta.
    this.agente = card.vendedorNombre ?? '';
  }

  cambiarCard(): void {
    this.selectedCard = null;
    this.cardSearch = '';
    this.cardResultsPos = null;
    this.preview = null;
    this.serieFolio = '';
    this.recibe = '';
    this.agente = '';
  }

  /** Cambiar de opción invalida el preview ya mostrado (los montos dependen del %) — obliga a
   *  volver a consultar antes de confirmar, nunca deja un preview calculado con la opción vieja. */
  onOpcionBonificacionChange(): void {
    this.preview = null;
  }

  /** Reusa el único consumidor real de SERIE_FOLIO_RE en el frontend (mismo regex que
   *  movimiento-modal, solo feedback inmediato — el backend siempre vuelve a validar). */
  consultar(): void {
    if (this.previewing || !this.selectedCard) return;
    const serieFolio = this.serieFolio.trim();
    if (!SERIE_FOLIO_RE.test(serieFolio)) {
      this.error = 'Captura el Serie-Folio de la venta en formato SERIE-FOLIO (ej. A0-260605320).';
      return;
    }
    this.error = '';
    this.preview = null;
    this.previewing = true;
    this.loyalty.previewComisiones(this.selectedCard.id, serieFolio, this.opcionBonificacion)
      .pipe(takeUntil(this.destroy$)).subscribe({
      next: (preview) => {
        this.previewing = false;
        this.preview = preview;
      },
      error: (err) => {
        this.previewing = false;
        this.error = err?.error?.error || 'No se pudo consultar la venta en Kore.';
      },
    });
  }

  /** Vista previa del comprobante (solo lectura — nunca escribe nada, ver
   *  generarComprobantePreview en el backend): se abre en pestaña nueva, nunca se fuerza
   *  descarga, a propósito distinto de confirmar() — evita acumular archivos de operaciones que
   *  el cajero todavía no confirmó. */
  verComprobante(): void {
    if (this.previewingComprobante || !this.selectedCard || !this.preview) return;
    this.error = '';
    this.previewingComprobante = true;
    this.loyalty.previewComprobantePago(
      this.selectedCard.id, this.preview.serieFolio, this.opcionBonificacion,
      this.agente.trim() || null, this.recibe.trim() || null,
    ).pipe(takeUntil(this.destroy$)).subscribe({
        next: (blob) => {
          this.previewingComprobante = false;
          const url = URL.createObjectURL(blob);
          window.open(url, '_blank');
          // No se revoca de inmediato (a diferencia de una descarga): la pestaña nueva necesita la
          // URL viva mientras el usuario la tenga abierta/imprima desde ahí.
        },
        error: (err) => {
          this.previewingComprobante = false;
          this.error = err?.error?.error || 'No se pudo generar la vista previa del comprobante.';
        },
      });
  }

  confirmar(): void {
    if (this.saving || !this.selectedCard || !this.preview) return;
    const justificacion = this.justificacionEfectivo.trim();
    if (justificacion.length < 5) {
      this.error = 'La justificación del pago en efectivo es obligatoria (mínimo 5 caracteres).';
      return;
    }
    const agenteTrim = this.agente.trim();
    if (!agenteTrim) {
      this.error = 'El nombre del agente es obligatorio.';
      return;
    }
    this.error = '';
    this.saving = true;
    const cardId = this.selectedCard.id;
    this.loyalty.registrarPagoComisiones(cardId, {
      serieFolio: this.preview.serieFolio,
      opcionBonificacion: this.opcionBonificacion,
      justificacionEfectivo: justificacion,
      agente: agenteTrim,
      recibe: this.recibe.trim() || null,
    }).pipe(takeUntil(this.destroy$)).subscribe({
      next: (result) => {
        this.saving = false;
        // La descarga del comprobante oficial se dispara desde el PADRE (tarjetas-list), no acá
        // (2026-12-04, bug real encontrado: este modal se destruye sincrónicamente apenas el padre
        // recibe `registered` — *ngIf="showPagoComisionesModal" pasa a false en la misma pila de
        // llamadas — y `takeUntil(this.destroy$)` cancelaba la descarga ANTES de que la respuesta
        // llegara, el 100% de las veces, no de forma intermitente. El pago ya quedó registrado de
        // cualquier forma; si la descarga llegara a fallar ahora, queda el botón "Reimprimir
        // comprobante" en el historial de movimientos de la tarjeta, ver tarjeta-detail.component).
        this.registered.emit(result);
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'No se pudo registrar el pago de comisiones.';
      },
    });
  }
}
