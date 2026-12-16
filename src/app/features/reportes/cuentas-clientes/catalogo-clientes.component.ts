import { Component, OnInit } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import {
  CuentasClientesService, ClienteCatalogo, EstadoCatalogo, GrupoDuplicado, TipoDuplicado,
} from '../../../core/services/cuentas-clientes.service';

/**
 * Reportes › Cuentas y clientes › Catálogo de clientes (2026-12-11, pedido del usuario):
 * ver el catálogo cargado del Excel de Kore, buscar, y los posibles duplicados (mismo RFC,
 * mismo nombre, mismo nombre con RFC distinto, nombres no válidos).
 */
@Component({
  standalone: false,
  selector: 'app-catalogo-clientes',
  templateUrl: './catalogo-clientes.component.html',
})
export class CatalogoClientesComponent implements OnInit {
  estado: EstadoCatalogo | null = null;
  subvista: 'buscar' | 'duplicados' = 'buscar';

  q = '';
  pagina = 1;
  total = 0;
  limite = 50;
  clientes: ClienteCatalogo[] = [];
  buscando = false;

  resumen: Record<TipoDuplicado, { grupos: number; clientes: number }> | null = null;
  tipo: TipoDuplicado = 'rfc';
  qDup = '';
  paginaDup = 1;
  totalDup = 0;
  grupos: GrupoDuplicado[] = [];
  cargandoDup = false;
  descargando = false;
  /** Cliente abierto en su ficha */
  ficha: { kid: string | null; rfc: string | null; nombre: string | null } | null = null;

  readonly tipos: { clave: TipoDuplicado; etiqueta: string; ayuda: string }[] = [
    { clave: 'rfc', etiqueta: 'Mismo RFC', ayuda: 'El mismo RFC en varios clientes: dado de alta más de una vez, o sucursales/dependencias de la misma razón social.' },
    { clave: 'nombre', etiqueta: 'Mismo nombre', ayuda: 'Mismo nombre (palabras en el mismo orden) y a lo más un RFC: casi seguro el mismo cliente dado de alta varias veces.' },
    { clave: 'rfc_distinto', etiqueta: 'Mismo nombre, RFC distinto', ayuda: 'Mismo nombre con RFCs diferentes: homónimos (otra persona) o un RFC mal capturado (p. ej. un 1 en vez de una I).' },
    { clave: 'invalidos', etiqueta: 'Nombres no válidos', ayuda: 'Nombres que no identifican a nadie ("0 0", "X X", "CC C"…).' },
  ];

  constructor(private svc: CuentasClientesService, private toast: ToastService) {}

  ngOnInit(): void {
    this.svc.catalogo().subscribe({ next: e => { this.estado = e; if (e.total) { this.buscar(); this.svc.resumenDuplicados().subscribe(r => this.resumen = r); } } });
  }

  get paginas(): number { return Math.max(1, Math.ceil(this.total / this.limite)); }
  get paginasDup(): number { return Math.max(1, Math.ceil(this.totalDup / 50)); }
  get ayudaTipo(): string { return this.tipos.find(t => t.clave === this.tipo)?.ayuda ?? ''; }

  buscar(pagina = 1): void {
    this.pagina = pagina;
    this.buscando = true;
    this.svc.buscarCatalogo(this.q.trim(), pagina).subscribe({
      next: r => { this.buscando = false; this.total = r.total; this.limite = r.limite; this.clientes = r.clientes; },
      error: () => { this.buscando = false; this.toast.error('No se pudo buscar en el catálogo'); },
    });
  }

  verDuplicados(tipo: TipoDuplicado = this.tipo, pagina = 1): void {
    this.subvista = 'duplicados';
    this.tipo = tipo;
    this.paginaDup = pagina;
    this.cargandoDup = true;
    this.svc.duplicados(tipo, this.qDup.trim(), pagina).subscribe({
      next: r => { this.cargandoDup = false; this.totalDup = r.total; this.grupos = r.grupos; },
      error: () => { this.cargandoDup = false; this.toast.error('No se pudieron cargar los duplicados'); },
    });
  }

  /** RFCs distintos dentro de un grupo (para resaltar el que no coincide). */
  rfcsDe(g: GrupoDuplicado): string[] {
    return [...new Set(g.clientes.map(c => c.rfc).filter((r): r is string => !!r))];
  }

  descargarExcel(): void {
    this.descargando = true;
    this.svc.excelDuplicados().subscribe({
      next: blob => {
        this.descargando = false;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `catalogo-clientes-duplicados-${new Date().toISOString().slice(0, 10)}.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: () => { this.descargando = false; this.toast.error('No se pudo generar el Excel'); },
    });
  }
}
