import { Component, Input } from '@angular/core';

/**
 * Encabezado "01. Título" para un paso dentro de un flujo genuinamente secuencial
 * (p.ej. elegir banco/periodo y luego subir el PDF en conciliacion-real-panel) — no
 * usar para agrupar contenido que no sea realmente una secuencia ordenada.
 */
@Component({
  standalone: false,
  selector: 'app-bank-seccion-numerada',
  templateUrl: './bank-seccion-numerada.component.html',
  styleUrls: ['./bank-seccion-numerada.component.css'],
})
export class BankSeccionNumeradaComponent {
  @Input() numero!: number;
  @Input() titulo!: string;
}
