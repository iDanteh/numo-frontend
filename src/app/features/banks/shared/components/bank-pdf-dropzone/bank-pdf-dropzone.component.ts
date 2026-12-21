import { Component, EventEmitter, Input, Output } from '@angular/core';

/**
 * Dropzone de un único PDF — click-to-browse + drag&drop real (DOM nativo, sin
 * librerías). Solo resuelve la SELECCIÓN: la validación real de qué PDF es válido
 * sigue viviendo donde ya vivía (el backend la rechaza con 400 si no aplica) — esto
 * no reemplaza ese contrato, solo mejora cómo se elige el archivo.
 *
 * Patrón del input nativo oculto + contenedor clickeable: ver onInputChange() —
 * el click programático sobre el input dispara un evento 'click' sintético que
 * burbujea hacia el contenedor; su propio `(click)="$event.stopPropagation()"` en
 * el input corta esa burbuja ANTES de que el contenedor vuelva a abrir el diálogo
 * (si no, cada apertura real dispararía una segunda apertura por el burbujeo).
 */
@Component({
  standalone: false,
  selector: 'app-bank-pdf-dropzone',
  templateUrl: './bank-pdf-dropzone.component.html',
  styleUrls: ['./bank-pdf-dropzone.component.css'],
})
export class BankPdfDropzoneComponent {
  @Input() disabled = false;
  @Input() archivo: File | null = null;
  @Input() hint: string | null = null;
  @Output() archivoSeleccionado = new EventEmitter<File>();

  dragOver = false;

  abrirSelector(fileInput: HTMLInputElement): void {
    if (this.disabled) return;
    fileInput.click();
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    if (!this.disabled) this.dragOver = true;
  }

  onDragLeave(): void {
    this.dragOver = false;
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragOver = false;
    if (this.disabled) return;
    const file = event.dataTransfer?.files?.[0];
    if (file) this.archivoSeleccionado.emit(file);
  }

  onInputChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) this.archivoSeleccionado.emit(file);
    input.value = ''; // permite re-seleccionar el mismo archivo dos veces seguidas
  }
}
