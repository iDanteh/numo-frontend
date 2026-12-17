import { Component, HostListener, OnInit } from '@angular/core';
import { Subject } from 'rxjs';
import { debounceTime, switchMap } from 'rxjs/operators';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ReportesPorFacturarService, AlertasEfectivoConfig, FormatoCorreoEfectivo } from '../../core/services/reportes-por-facturar.service';
import { ToastService } from '../../core/services/toast.service';

/**
 * Alertas de efectivo (2026-12-17, pedido del usuario): bloque de la Central de configuración que solo
 * ve el administrador. Días de las ventas quitadas que salen en "Agregar" del botón Ventas de la ficha,
 * correos (Brevo) y avisos de ventas quitadas, agregadas y fichas canceladas, con el usuario que lo hizo.
 */
type TipoPrevia = 'modificada' | 'cancelada' | 'bloqueo' | 'desbloqueo';

@Component({
  selector: 'app-alertas-efectivo-config',
  standalone: false,
  template: `
    <header class="ae-head">
      <div class="ae-head__icono" aria-hidden="true">✉</div>
      <div>
        <h2 class="ae-head__titulo">Alertas de efectivo</h2>
        <p class="ae-head__texto">
          Controla el botón <b>Ventas</b> de las fichas de efectivo: hasta qué fecha se pueden recuperar las ventas
          retiradas y quién recibe un correo cada vez que alguien retira o agrega ventas, cancela una ficha o una sucursal se bloquea o desbloquea por ventas fuera de plazo.
        </p>
      </div>
    </header>

    <div *ngIf="cargando" class="ae-cargando">Cargando la configuración…</div>

    <form *ngIf="!cargando" class="ae-form" (ngSubmit)="guardar()">

      <section class="ae-card">
        <div class="ae-card__head">
          <span class="ae-paso">1</span>
          <div>
            <h3>Periodo para agregar ventas</h3>
            <p>Las ventas que se retiran de una ficha quedan pendientes para agregarse en otra. Aquí defines qué tan antiguas pueden ser.</p>
          </div>
        </div>
        <div class="ae-dias">
          <input type="number" min="0" max="3650" step="1" name="dias" [(ngModel)]="dias" aria-label="Días">
          <span class="ae-dias__unidad">días</span>
          <div class="ae-atajos">
            <button type="button" *ngFor="let n of atajos" class="ae-chip" [class.ae-chip--activo]="dias === n" (click)="dias = n">
              {{ n === 0 ? 'Sin límite' : n + ' días' }}
            </button>
          </div>
        </div>
        <p class="ae-ayuda" *ngIf="dias > 0">
          En la ventana <b>Ventas › Agregar</b> solo aparecen las ventas retiradas de los últimos <b>{{ dias }} días</b>. Si una venta retirada pasa este plazo sin agregarse, <b>su sucursal ya no puede generar fichas</b> hasta que alguien con el permiso <b>Fuera de plazo</b> la autorice.
        </p>
        <p class="ae-ayuda" *ngIf="!(dias > 0)">Aparecen todas las ventas retiradas pendientes, sin importar su antigüedad.</p>
      </section>

      <section class="ae-card">
        <div class="ae-card__head">
          <span class="ae-paso">2</span>
          <div>
            <h3>Destinatarios</h3>
            <p>Personas que reciben los avisos por correo. Se envían con Brevo, igual que el resto de las alertas de NUMO.</p>
          </div>
        </div>
        <div class="ae-correos">
          <span *ngFor="let c of correosLista; let i = index" class="ae-correo" [class.ae-correo--mal]="!valido(c)" [title]="valido(c) ? c : 'Correo no válido'">
            {{ c }}<button type="button" (click)="quitarCorreo(i)" aria-label="Quitar correo">×</button>
          </span>
          <input name="nuevo" [(ngModel)]="nuevoCorreo" (keydown)="teclaCorreo($event)" (blur)="agregarCorreo()" (paste)="pegarCorreos($event)"
                 type="email" placeholder="{{ correosLista.length ? 'Agregar otro correo' : 'nombre@tubosyconexiones.mx' }}">
        </div>
        <p class="ae-ayuda">Escribe un correo y presiona Enter. También puedes pegar varios separados por coma.</p>
        <p class="ae-alerta" *ngIf="!correosLista.length">Sin destinatarios no se envía ningún aviso.</p>
      </section>

      <section class="ae-card">
        <div class="ae-card__head">
          <span class="ae-paso">3</span>
          <div>
            <h3>Avisos</h3>
            <p>Elige cuándo enviar un correo. Cada aviso incluye la ficha, la sucursal, el usuario que lo hizo, el motivo y el detalle de cada venta.</p>
          </div>
        </div>
        <label class="ae-aviso">
          <input type="checkbox" name="q" [(ngModel)]="notificarQuitar">
          <span class="ae-aviso__marca ae-aviso__marca--quitar"></span>
          <span><b>Ventas retiradas</b><small>Alguien retira ventas de una ficha porque su efectivo no llegó a la caja.</small></span>
        </label>
        <label class="ae-aviso">
          <input type="checkbox" name="a" [(ngModel)]="notificarAgregar">
          <span class="ae-aviso__marca ae-aviso__marca--agregar"></span>
          <span><b>Ventas agregadas</b><small>Alguien agrega a una ficha ventas que se habían retirado de otra.</small></span>
        </label>
        <label class="ae-aviso">
          <input type="checkbox" name="c" [(ngModel)]="notificarCancelar">
          <span class="ae-aviso__marca ae-aviso__marca--cancelar"></span>
          <span><b>Ficha cancelada</b><small>Un administrador cancela una ficha: el correo explica por qué y qué ventas se regresan.</small></span>
        </label>
        <label class="ae-aviso">
          <input type="checkbox" name="b" [(ngModel)]="notificarBloqueo">
          <span class="ae-aviso__marca ae-aviso__marca--bloqueo"></span>
          <span><b>Fichas bloqueadas</b><small>Una sucursal tiene ventas retiradas que pasaron el periodo sin agregarse: ya no puede generar fichas.</small></span>
        </label>
        <label class="ae-aviso">
          <input type="checkbox" name="d" [(ngModel)]="notificarDesbloqueo">
          <span class="ae-aviso__marca ae-aviso__marca--desbloqueo"></span>
          <span><b>Fichas desbloqueadas</b><small>Alguien con el permiso Fuera de plazo autoriza esas ventas y explica por qué venció el plazo.</small></span>
        </label>
      </section>

      <section class="ae-card">
        <div class="ae-card__head">
          <span class="ae-paso">4</span>
          <div>
            <h3>Formato del correo</h3>
            <p>Personaliza los textos del correo. Puedes usar variables entre llaves; se reemplazan con los datos de cada ficha.</p>
          </div>
        </div>
        <div class="ae-vars">
          <span class="ae-vars__titulo">Variables:</span>
          <code *ngFor="let v of variables" class="ae-var" [title]="descripcionVariable(v)">{{ '{' + v + '}' }}</code>
        </div>
        <div class="ae-fmt">
          <div class="ae-fmt__campos">
            <label class="ae-fmt__campo ae-fmt__campo--ancho">
              <span>Encabezado (arriba del título)</span>
              <input name="f_enc" [(ngModel)]="formato.encabezado" (ngModelChange)="cambioFormato()" maxlength="200">
            </label>
            <div class="ae-fmt__grupo">Ficha modificada <small>(ventas retiradas o agregadas)</small></div>
            <label class="ae-fmt__campo"><span>Asunto</span>
              <input name="f_am" [(ngModel)]="formato.asuntoModificada" (ngModelChange)="cambioFormato('modificada')" maxlength="200"></label>
            <label class="ae-fmt__campo"><span>Título</span>
              <input name="f_tm" [(ngModel)]="formato.tituloModificada" (ngModelChange)="cambioFormato('modificada')" maxlength="200"></label>
            <div class="ae-fmt__grupo">Ficha cancelada</div>
            <label class="ae-fmt__campo"><span>Asunto</span>
              <input name="f_ac" [(ngModel)]="formato.asuntoCancelada" (ngModelChange)="cambioFormato('cancelada')" maxlength="200"></label>
            <label class="ae-fmt__campo"><span>Título</span>
              <input name="f_tc" [(ngModel)]="formato.tituloCancelada" (ngModelChange)="cambioFormato('cancelada')" maxlength="200"></label>
            <div class="ae-fmt__grupo">Fichas bloqueadas <small>(ventas fuera de plazo)</small></div>
            <label class="ae-fmt__campo"><span>Asunto</span>
              <input name="f_ab" [(ngModel)]="formato.asuntoBloqueo" (ngModelChange)="cambioFormato('bloqueo')" maxlength="200"></label>
            <label class="ae-fmt__campo"><span>Título</span>
              <input name="f_tb" [(ngModel)]="formato.tituloBloqueo" (ngModelChange)="cambioFormato('bloqueo')" maxlength="200"></label>
            <div class="ae-fmt__grupo">Fichas desbloqueadas</div>
            <label class="ae-fmt__campo"><span>Asunto</span>
              <input name="f_ad" [(ngModel)]="formato.asuntoDesbloqueo" (ngModelChange)="cambioFormato('desbloqueo')" maxlength="200"></label>
            <label class="ae-fmt__campo"><span>Título</span>
              <input name="f_td" [(ngModel)]="formato.tituloDesbloqueo" (ngModelChange)="cambioFormato('desbloqueo')" maxlength="200"></label>
            <div class="ae-fmt__grupo">General</div>
            <label class="ae-fmt__campo ae-fmt__campo--ancho"><span>Asunto del correo de prueba</span>
              <input name="f_ap" [(ngModel)]="formato.asuntoPrueba" (ngModelChange)="cambioFormato()" maxlength="200"></label>
            <label class="ae-fmt__campo ae-fmt__campo--ancho"><span>Nota al pie</span>
              <textarea name="f_pie" rows="2" [(ngModel)]="formato.pie" (ngModelChange)="cambioFormato()" maxlength="500"></textarea></label>
            <div class="ae-fmt__acciones">
              <button type="button" class="ae-btn ae-btn--secundario" (click)="abrirPrevia()">
                <span class="ae-btn__icono" aria-hidden="true">👁</span>Ver vista previa</button>
              <button type="button" class="ae-link" (click)="restablecerFormato()">↺ Restablecer el formato original</button>
            </div>
          </div>
        </div>
      </section>

      <!-- Vista previa en ventana flotante (2026-12-17, pedido del usuario). -->
      <div class="ae-flot" *ngIf="previaAbierta" (click)="cerrarPrevia()">
        <div class="ae-flot__ventana" role="dialog" aria-modal="true" aria-label="Vista previa del correo" (click)="$event.stopPropagation()">
          <header class="ae-flot__cabeza">
            <div>
              <h3>Vista previa del correo</h3>
              <small>Con datos de ejemplo y los textos que estás editando. No se envía nada.</small>
            </div>
            <button type="button" class="ae-flot__cerrar" (click)="cerrarPrevia()" aria-label="Cerrar">×</button>
          </header>
          <div class="ae-prev">
            <div class="ae-prev__tabs">
              <button type="button" [class.ae-prev__tab--activo]="tipoPrevia === 'modificada'" (click)="verPrevia('modificada')">Ficha modificada</button>
              <button type="button" [class.ae-prev__tab--activo]="tipoPrevia === 'cancelada'" (click)="verPrevia('cancelada')">Ficha cancelada</button>
              <button type="button" [class.ae-prev__tab--activo]="tipoPrevia === 'bloqueo'" (click)="verPrevia('bloqueo')">Bloqueo</button>
              <button type="button" [class.ae-prev__tab--activo]="tipoPrevia === 'desbloqueo'" (click)="verPrevia('desbloqueo')">Desbloqueo</button>
            </div>
            <div class="ae-prev__asunto"><span>Asunto</span>{{ previaAsunto || '…' }}</div>
            <iframe class="ae-prev__marco" title="Vista previa del correo" [srcdoc]="previaHtml"></iframe>
          </div>
          <footer class="ae-flot__pie">
            <button type="button" class="ae-btn ae-btn--primario" (click)="cerrarPrevia()">Cerrar</button>
          </footer>
        </div>
      </div>

      <footer class="ae-pie">
        <div class="ae-pie__info" *ngIf="config?.actualizadoEn">
          Última modificación por <b>{{ config?.actualizadoPor || '—' }}</b> el {{ config?.actualizadoEn | date:"dd/MM/yy 'a las' HH:mm" }}
        </div>
        <div class="ae-pie__botones">
          <button type="button" class="ae-btn ae-btn--secundario" [disabled]="probando || !correosLista.length" (click)="probar()">
            <span class="ae-btn__icono" aria-hidden="true">✉</span>
            {{ probando ? 'Enviando…' : 'Enviar correo de prueba' }}
          </button>
          <button type="submit" class="ae-btn ae-btn--primario" [disabled]="guardando">
            <span class="ae-btn__icono" aria-hidden="true">✓</span>{{ guardando ? 'Guardando…' : 'Guardar cambios' }}</button>
        </div>
      </footer>
    </form>
  `,
  styles: [`
    :host { display: block; max-width: 1100px; }
    .ae-card, .ae-head { max-width: 1100px; }
    .ae-head { display: flex; gap: 16px; align-items: flex-start; padding-bottom: 18px; border-bottom: 1px solid #e5e7eb; }
    .ae-head__icono { flex: 0 0 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; font-size: 20px;
      color: #fff; background: linear-gradient(135deg, #1e40af, #3b82f6); box-shadow: 0 4px 10px rgba(30, 64, 175, .25); }
    .ae-head__titulo { margin: 0; font-size: 1.25rem; font-weight: 700; color: #0f172a; }
    .ae-head__texto { margin: 4px 0 0; color: #475569; font-size: .9rem; line-height: 1.5; }
    .ae-cargando { padding: 24px 0; color: #64748b; }
    .ae-form { display: flex; flex-direction: column; gap: 16px; margin-top: 18px; }
    .ae-card { background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 18px 20px; box-shadow: 0 1px 2px rgba(15, 23, 42, .04); }
    .ae-card__head { display: flex; gap: 12px; margin-bottom: 14px; }
    .ae-card__head h3 { margin: 0; font-size: 1rem; font-weight: 650; color: #0f172a; }
    .ae-card__head p { margin: 3px 0 0; color: #64748b; font-size: .85rem; line-height: 1.45; }
    .ae-paso { flex: 0 0 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; font-size: .8rem; font-weight: 700;
      color: #1e40af; background: #eff6ff; border: 1px solid #bfdbfe; }
    .ae-dias { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding-left: 38px; }
    .ae-dias input { width: 96px; padding: 8px 10px; font-size: 1.05rem; font-weight: 600; text-align: center;
      border: 1px solid #cbd5e1; border-radius: 8px; }
    .ae-dias input:focus, .ae-correos:focus-within { outline: none; border-color: #3b82f6; box-shadow: 0 0 0 3px rgba(59, 130, 246, .15); }
    .ae-dias__unidad { color: #475569; font-weight: 500; }
    .ae-atajos { display: flex; gap: 6px; flex-wrap: wrap; margin-left: 6px; }
    .ae-chip { border: 1px solid #e2e8f0; background: #f8fafc; color: #334155; border-radius: 999px; padding: 4px 12px; font-size: .8rem; cursor: pointer; }
    .ae-chip:hover { border-color: #93c5fd; }
    .ae-chip--activo { background: #1e40af; border-color: #1e40af; color: #fff; }
    .ae-ayuda { margin: 10px 0 0 38px; color: #64748b; font-size: .82rem; line-height: 1.45; }
    .ae-alerta { margin: 8px 0 0 38px; color: #b45309; font-size: .82rem; }
    .ae-correos { margin-left: 38px; display: flex; flex-wrap: wrap; gap: 6px; padding: 8px; min-height: 44px;
      border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; }
    .ae-correos input { flex: 1 1 200px; border: 0; outline: none; padding: 4px; font-size: .9rem; min-width: 180px; }
    .ae-correo { display: inline-flex; align-items: center; gap: 6px; padding: 3px 4px 3px 10px; border-radius: 999px; font-size: .82rem;
      background: #eff6ff; color: #1e3a8a; border: 1px solid #bfdbfe; }
    .ae-correo--mal { background: #fef2f2; color: #991b1b; border-color: #fecaca; }
    .ae-correo button { border: 0; background: transparent; cursor: pointer; font-size: 1rem; line-height: 1; color: inherit; opacity: .6; padding: 0 4px; }
    .ae-correo button:hover { opacity: 1; }
    .ae-aviso { display: flex; align-items: flex-start; gap: 12px; margin: 0 0 8px 38px; padding: 12px 14px; border: 1px solid #e5e7eb;
      border-radius: 10px; cursor: pointer; transition: border-color .15s, background .15s; }
    .ae-aviso:hover { border-color: #cbd5e1; background: #f8fafc; }
    .ae-aviso input { margin-top: 3px; width: 16px; height: 16px; accent-color: #1e40af; }
    .ae-aviso__marca { flex: 0 0 4px; align-self: stretch; border-radius: 4px; }
    .ae-aviso__marca--quitar { background: #f59e0b; }
    .ae-aviso__marca--agregar { background: #10b981; }
    .ae-aviso__marca--cancelar { background: #ef4444; }
    .ae-aviso__marca--bloqueo { background: #7f1d1d; }
    .ae-aviso__marca--desbloqueo { background: #0d9488; }
    .ae-aviso b { display: block; color: #0f172a; font-size: .9rem; }
    .ae-aviso small { display: block; color: #64748b; font-size: .8rem; margin-top: 2px; line-height: 1.4; }
    .ae-vars { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0 0 14px 38px; }
    .ae-vars__titulo { color: #64748b; font-size: .8rem; margin-right: 2px; }
    .ae-var { font-size: .78rem; padding: 2px 8px; border-radius: 6px; background: #f1f5f9; color: #1e40af; border: 1px solid #e2e8f0; cursor: help; }
    .ae-fmt { margin-left: 38px; }
    .ae-fmt__acciones { grid-column: 1 / -1; display: flex; align-items: center; gap: 16px; margin-top: 6px; }
    .ae-flot { position: fixed; inset: 0; z-index: 1050; background: rgba(15, 23, 42, .55); display: flex; align-items: center; justify-content: center; padding: 24px; }
    .ae-flot__ventana { background: #fff; border-radius: 14px; width: min(780px, 100%); max-height: calc(100vh - 48px); display: flex; flex-direction: column;
      box-shadow: 0 20px 50px rgba(15, 23, 42, .35); overflow: hidden; }
    .ae-flot__cabeza { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 20px; border-bottom: 1px solid #e2e8f0; }
    .ae-flot__cabeza h3 { margin: 0; font-size: 1.05rem; color: #0f172a; }
    .ae-flot__cabeza small { color: #64748b; font-size: .8rem; }
    .ae-flot__cerrar { border: 0; background: #f1f5f9; color: #475569; width: 32px; height: 32px; border-radius: 8px; font-size: 1.2rem; line-height: 1; cursor: pointer; flex-shrink: 0; }
    .ae-flot__cerrar:hover { background: #e2e8f0; }
    .ae-flot .ae-prev { border: 0; border-radius: 0; flex: 1 1 auto; min-height: 0; }
    .ae-flot .ae-prev__marco { flex: 1 1 auto; height: 62vh; }
    .ae-flot__pie { display: flex; justify-content: flex-end; padding: 12px 20px; border-top: 1px solid #e2e8f0; }
    .ae-fmt__campos { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; align-content: start; }
    .ae-fmt__campo { display: flex; flex-direction: column; gap: 4px; font-size: .78rem; color: #475569; font-weight: 600; }
    .ae-fmt__campo--ancho { grid-column: 1 / -1; }
    .ae-fmt__campo input, .ae-fmt__campo textarea { font: inherit; font-weight: 400; font-size: .86rem; color: #0f172a; padding: 7px 10px;
      border: 1px solid #cbd5e1; border-radius: 8px; resize: vertical; }
    .ae-fmt__campo input:focus, .ae-fmt__campo textarea:focus { outline: none; border-color: #3b82f6; box-shadow: 0 0 0 3px rgba(59, 130, 246, .15); }
    .ae-fmt__grupo { grid-column: 1 / -1; margin-top: 6px; padding-top: 10px; border-top: 1px dashed #e2e8f0; font-size: .82rem; font-weight: 700; color: #0f172a; }
    .ae-fmt__grupo small { font-weight: 400; color: #64748b; }
    .ae-link { border: 0; background: none; color: #1e40af; font-size: .82rem; cursor: pointer; padding: 4px 0; }
    .ae-link:hover { text-decoration: underline; }
    .ae-prev { border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; background: #f8fafc; display: flex; flex-direction: column; }
    .ae-prev__tabs { display: flex; border-bottom: 1px solid #e2e8f0; background: #fff; }
    .ae-prev__tabs button { flex: 1; border: 0; background: none; padding: 9px; font-size: .82rem; color: #64748b; cursor: pointer; border-bottom: 2px solid transparent; }
    .ae-prev__tabs .ae-prev__tab--activo { color: #1e40af; border-bottom-color: #1e40af; font-weight: 600; }
    .ae-prev__asunto { padding: 8px 12px; font-size: .82rem; color: #0f172a; background: #fff; border-bottom: 1px solid #e2e8f0; }
    .ae-prev__asunto span { color: #64748b; margin-right: 8px; font-size: .72rem; text-transform: uppercase; letter-spacing: .05em; }
    .ae-prev__marco { width: 100%; height: 460px; border: 0; background: #f1f5f9; }
    .ae-prev__nota { padding: 6px 12px; font-size: .72rem; color: #94a3b8; }
    .ae-pie { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding-top: 4px; }
    .ae-pie__info { color: #64748b; font-size: .8rem; }
    .ae-pie__botones { display: flex; gap: 10px; margin-left: auto; }
    /* Botones propios: los estilos cfg-btn de la Central no llegan a este componente (encapsulación). */
    .ae-btn { display: inline-flex; align-items: center; gap: 8px; padding: 10px 18px; border-radius: 9px; font-size: .9rem;
      font-weight: 600; font-family: inherit; line-height: 1; cursor: pointer; border: 1px solid transparent;
      transition: background .15s, border-color .15s, box-shadow .15s, transform .05s; }
    .ae-btn:active:not(:disabled) { transform: translateY(1px); }
    .ae-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(59, 130, 246, .3); }
    .ae-btn:disabled { opacity: .55; cursor: not-allowed; box-shadow: none; }
    .ae-btn__icono { font-size: 1rem; line-height: 1; }
    .ae-btn--primario { color: #fff; background: linear-gradient(135deg, #1e40af, #2563eb); box-shadow: 0 2px 6px rgba(30, 64, 175, .3); }
    .ae-btn--primario:hover:not(:disabled) { background: linear-gradient(135deg, #1e3a8a, #1d4ed8); box-shadow: 0 4px 10px rgba(30, 64, 175, .35); }
    .ae-btn--secundario { color: #1e40af; background: #fff; border-color: #bfdbfe; }
    .ae-btn--secundario:hover:not(:disabled) { background: #eff6ff; border-color: #93c5fd; }
  `],
})
export class AlertasEfectivoConfigComponent implements OnInit {
  readonly atajos = [7, 15, 30, 60, 0];
  config: AlertasEfectivoConfig | null = null;
  cargando = true;
  guardando = false;
  probando = false;
  dias = 30;
  correosLista: string[] = [];
  nuevoCorreo = '';
  notificarQuitar = true;
  notificarAgregar = true;
  notificarCancelar = true;
  notificarBloqueo = true;
  notificarDesbloqueo = true;
  formato: FormatoCorreoEfectivo = {} as FormatoCorreoEfectivo;
  private formatoDefault: FormatoCorreoEfectivo = {} as FormatoCorreoEfectivo;
  variables: string[] = [];
  tipoPrevia: TipoPrevia = 'modificada';
  previaAbierta = false;
  previaAsunto = '';
  previaHtml: SafeHtml = '';
  private previa$ = new Subject<void>();

  constructor(private svc: ReportesPorFacturarService, private toast: ToastService, private sanitizer: DomSanitizer) {
    this.previa$.pipe(
      debounceTime(150),
      switchMap(() => this.svc.vistaPreviaAlertasEfectivo(this.tipoPrevia, this.formato)),
    ).subscribe({
      next: r => { this.previaAsunto = r.subject; this.previaHtml = this.sanitizer.bypassSecurityTrustHtml(r.html); },
      error: () => { this.previaAsunto = 'No se pudo armar la vista previa'; },
    });
  }

  private static readonly DESCRIPCION: Record<string, string> = {
    folio: 'Folio de la ficha (12006)', sucursal: 'Sucursal (CEDIS)', fecha: 'Fecha o rango de la ficha (16/12/26)',
    usuario: 'Quién guardó o canceló la ficha', acciones: 'Qué se hizo: "retiró 2 ventas ($1,626.97)…" o "se regresan 3 ventas"',
    borrador: 'Total del borrador (antes de retirar o agregar)', guardada: 'Total de la ficha guardada',
  };
  descripcionVariable(v: string): string { return AlertasEfectivoConfigComponent.DESCRIPCION[v] ?? v; }

  cambioFormato(tipo?: TipoPrevia): void {
    if (tipo) this.tipoPrevia = tipo;
  }

  abrirPrevia(): void {
    this.previaAsunto = '';
    this.previaHtml = '';
    this.previaAbierta = true;
    this.previa$.next();
  }

  cerrarPrevia(): void { this.previaAbierta = false; }

  @HostListener('document:keydown.escape')
  alEscape(): void { if (this.previaAbierta) this.cerrarPrevia(); }

  verPrevia(tipo: TipoPrevia): void {
    this.tipoPrevia = tipo;
    this.previa$.next();
  }

  restablecerFormato(): void {
    this.formato = { ...this.formatoDefault };
  }

  ngOnInit(): void {
    this.svc.alertasEfectivo().subscribe({
      next: c => { this.cargando = false; this.aplicar(c); },
      error: err => { this.cargando = false; this.toast.error(err?.error?.message || 'No se pudo leer la configuración de Alertas de efectivo'); },
    });
  }

  private aplicar(c: AlertasEfectivoConfig): void {
    this.config = c;
    this.dias = c.diasAgregar ?? 0;
    this.correosLista = [...(c.correos ?? [])];
    this.notificarQuitar = !!c.notificarQuitar;
    this.notificarAgregar = !!c.notificarAgregar;
    this.notificarCancelar = c.notificarCancelar !== false;
    this.notificarBloqueo = c.notificarBloqueo !== false;
    this.notificarDesbloqueo = c.notificarDesbloqueo !== false;
    this.formatoDefault = { ...(c.formatoDefault ?? c.formato ?? {}) } as FormatoCorreoEfectivo;
    this.formato = { ...this.formatoDefault, ...(c.formato ?? {}) } as FormatoCorreoEfectivo;
    this.variables = c.variables ?? [];
  }

  valido(c: string): boolean {
    return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(c);
  }

  private sumar(texto: string): void {
    for (const c of texto.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(Boolean)) {
      if (!this.correosLista.includes(c)) this.correosLista.push(c);
    }
  }

  agregarCorreo(): void {
    this.sumar(this.nuevoCorreo);
    this.nuevoCorreo = '';
  }

  teclaCorreo(e: KeyboardEvent): void {
    if (['Enter', ',', ';', ' ', 'Tab'].includes(e.key) && this.nuevoCorreo.trim()) {
      e.preventDefault();
      this.agregarCorreo();
    } else if (e.key === 'Backspace' && !this.nuevoCorreo && this.correosLista.length) {
      this.correosLista.pop();
    }
  }

  pegarCorreos(e: ClipboardEvent): void {
    const texto = e.clipboardData?.getData('text') ?? '';
    if (/[\s,;]/.test(texto.trim())) {
      e.preventDefault();
      this.sumar(texto);
    }
  }

  quitarCorreo(i: number): void {
    this.correosLista.splice(i, 1);
  }

  private correosFinales(): string[] | null {
    this.agregarCorreo();
    const malos = this.correosLista.filter(c => !this.valido(c));
    if (malos.length) { this.toast.error(`Revisa ${malos.length === 1 ? 'este correo' : 'estos correos'}: ${malos.join(', ')}`); return null; }
    return this.correosLista;
  }

  guardar(): void {
    const correos = this.correosFinales();
    if (!correos) return;
    this.guardando = true;
    this.svc.guardarAlertasEfectivo({
      diasAgregar: Math.max(0, Math.trunc(Number(this.dias) || 0)), correos,
      notificarQuitar: this.notificarQuitar, notificarAgregar: this.notificarAgregar, notificarCancelar: this.notificarCancelar,
      notificarBloqueo: this.notificarBloqueo, notificarDesbloqueo: this.notificarDesbloqueo,
      formato: this.formato,
    }).subscribe({
      next: c => { this.guardando = false; this.aplicar(c); this.toast.success('Cambios guardados'); },
      error: err => { this.guardando = false; this.toast.error(err?.error?.message || 'No se pudieron guardar los cambios'); },
    });
  }

  probar(): void {
    const correos = this.correosFinales();
    if (!correos?.length) return;
    this.probando = true;
    this.svc.probarAlertasEfectivo(correos, this.formato).subscribe({
      next: r => { this.probando = false; this.toast.success(`Correo de prueba enviado a ${r.correos.join(', ')}`); },
      error: err => { this.probando = false; this.toast.error(err?.error?.message || 'No se pudo enviar el correo de prueba'); },
    });
  }
}
