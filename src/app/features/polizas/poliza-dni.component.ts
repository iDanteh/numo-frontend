import { Component, OnInit } from '@angular/core';
import { PolizaService, DniCandidatos, PolizaDni } from '../../core/services/poliza.service';
import { ToastService } from '../../core/services/toast.service';

/**
 * Pólizas DNI — depósitos no identificados (2026-12-21, pedido del usuario). Por periodo (mes o
 * rango): los depósitos que en Bancos siguen en "No identificado" → una póliza por banco (una
 * pestaña por banco en el mismo Excel CONTPAQ), cargo a la cuenta del banco y abono a
 * 2103030001 por depósito. Solo se registra: Bancos no cambia. La lista avisa los depósitos que
 * se identificaron después de generar la póliza.
 */
@Component({
  standalone: false,
  selector: 'app-poliza-dni',
  templateUrl: './poliza-dni.component.html',
})
export class PolizaDniComponent implements OnInit {
  fechaInicio = '';
  fechaFin = '';
  folioInicial: number | null = null;

  buscando = false;
  generando = false;
  cargandoLista = false;
  error: string | null = null;

  candidatos: DniCandidatos | null = null;
  abiertos = new Set<string>();

  polizas: PolizaDni[] = [];
  exportando = new Set<string>();
  cambiosAbiertos = new Set<string>();

  cancelarModal = { show: false, poliza: null as PolizaDni | null, motivo: '', enviando: false };

  constructor(private polizaSvc: PolizaService, private toast: ToastService) {}

  ngOnInit(): void {
    this.usarMes(0);
    this.cargarLista();
  }

  /** Mes completo: 0 = este mes, -1 = el anterior. */
  usarMes(delta: number): void {
    const hoy = new Date();
    const ini = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth() + delta, 1));
    const fin = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth() + delta + 1, 0));
    this.fechaInicio = ini.toISOString().slice(0, 10);
    this.fechaFin = fin.toISOString().slice(0, 10);
    this.candidatos = null;
  }

  onRango(e: { fechaInicio: string; fechaFin: string }): void {
    this.fechaInicio = e.fechaInicio;
    this.fechaFin = e.fechaFin;
    this.candidatos = null;
  }

  buscar(): void {
    if (!this.fechaInicio || !this.fechaFin) return;
    this.buscando = true;
    this.error = null;
    this.polizaSvc.dniCandidatos(this.fechaInicio, this.fechaFin).subscribe({
      next: r => { this.candidatos = r; this.abiertos.clear(); this.buscando = false; },
      error: e => { this.error = e?.error?.message ?? 'No se pudieron traer los depósitos no identificados.'; this.buscando = false; },
    });
  }

  generar(): void {
    if (!this.candidatos?.bancos.length || this.generando) return;
    this.generando = true;
    this.error = null;
    this.polizaSvc.dniGenerar({ fechaInicio: this.fechaInicio, fechaFin: this.fechaFin, folioInicial: this.folioInicial || null }).subscribe({
      next: r => {
        this.generando = false;
        const folios = r.poliza.bancos.map(b => `${b.banco} ${b.folio}`).join(', ');
        this.toast.success(`Póliza DNI registrada (${folios}).`);
        this.candidatos = null;
        this.folioInicial = null;
        this.cargarLista();
        this.descargar(r.poliza);
      },
      error: e => { this.error = e?.error?.message ?? 'No se pudo generar la póliza DNI.'; this.generando = false; },
    });
  }

  cargarLista(): void {
    this.cargandoLista = true;
    this.polizaSvc.dniListar().subscribe({
      next: r => { this.polizas = r; this.cargandoLista = false; },
      error: e => { this.error = e?.error?.message ?? 'No se pudo cargar la lista de pólizas DNI.'; this.cargandoLista = false; },
    });
  }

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

  abrirCancelar(p: PolizaDni): void {
    this.cancelarModal = { show: true, poliza: p, motivo: '', enviando: false };
  }

  confirmarCancelar(): void {
    const p = this.cancelarModal.poliza;
    if (!p) return;
    this.cancelarModal.enviando = true;
    this.polizaSvc.dniCancelar(p._id, this.cancelarModal.motivo).subscribe({
      next: () => { this.cancelarModal.show = false; this.toast.success('Póliza DNI cancelada: sus depósitos pueden entrar en otra.'); this.cargarLista(); },
      error: e => { this.cancelarModal.enviando = false; this.toast.error(e?.error?.message ?? 'No se pudo cancelar.'); },
    });
  }

  alternar(set: Set<string>, k: string): void {
    if (set.has(k)) set.delete(k); else set.add(k);
  }

  folios(p: PolizaDni): string {
    return p.bancos.map(b => `${b.banco} ${b.folio}`).join(' · ');
  }

  estadoActualLabel(s: string): string {
    return ({ identificado: 'Identificado', otros: 'Otros', reclasificado: 'Reclasificado', oculto: 'Oculto', eliminado: 'Eliminado' } as Record<string, string>)[s] ?? s;
  }
}
