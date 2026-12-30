import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

/**
 * Umbrales configurables de la pestaña Diferencia de Conciliación Manual (Central de
 * configuración › Bancos, sesión 2026-12-29, Tarea 4). El backend solo persiste
 * {nombre, limiteSuperior}; la clasificación de cada línea en un umbral es 100%
 * frontend, ver conciliacion-manual-ui.util.ts#clasificarPorUmbral.
 */
export interface DiferenciaUmbral {
  _id: string;
  nombre: string;
  limiteSuperior: number;
  creadoPor: { userId: string | null; nombre: string | null };
}

@Injectable({ providedIn: 'root' })
export class DiferenciaUmbralService {
  private readonly path = '/banks/diferencia-umbrales';

  constructor(private api: ApiService) {}

  listar(): Observable<DiferenciaUmbral[]> {
    return this.api.get<DiferenciaUmbral[]>(this.path);
  }

  crear(data: { nombre: string; limiteSuperior: number }): Observable<DiferenciaUmbral> {
    return this.api.post<DiferenciaUmbral>(this.path, data);
  }

  actualizar(id: string, data: { nombre: string; limiteSuperior: number }): Observable<DiferenciaUmbral> {
    return this.api.put<DiferenciaUmbral>(`${this.path}/${id}`, data);
  }

  eliminar(id: string): Observable<DiferenciaUmbral> {
    return this.api.delete<DiferenciaUmbral>(`${this.path}/${id}`);
  }
}
