import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { of, throwError } from 'rxjs';

import { UmbralesDiferenciaConfigComponent } from './umbrales-diferencia-config.component';
import { DiferenciaUmbralService, DiferenciaUmbral } from '../../core/services/diferencia-umbral.service';
import { ToastService } from '../../core/services/toast.service';

// umbrales-diferencia-config.component.spec.ts (2026-12-29, Tarea 4): CRUD de los
// umbrales de la pestaña Diferencia (Conciliación Manual), visible solo dentro de la
// sección "Bancos" de la Central de configuración. Mismo patrón que el resto de esta
// sesión: TestBed con render real, servicio mockeado con spies.
const UMBRAL_1: DiferenciaUmbral = { _id: 'umb-1', nombre: 'Centavos', limiteSuperior: 1, creadoPor: { userId: 'u-1', nombre: 'Ana' } };
const UMBRAL_2: DiferenciaUmbral = { _id: 'umb-2', nombre: 'Menores', limiteSuperior: 50, creadoPor: { userId: 'u-1', nombre: 'Ana' } };

describe('UmbralesDiferenciaConfigComponent', () => {
  let fixture: ReturnType<typeof TestBed.createComponent<UmbralesDiferenciaConfigComponent>>;
  let component: UmbralesDiferenciaConfigComponent;
  let svcSpy: jasmine.SpyObj<DiferenciaUmbralService>;
  let toastSpy: jasmine.SpyObj<ToastService>;

  function crear(umbralesIniciales: DiferenciaUmbral[] = [UMBRAL_1, UMBRAL_2]): void {
    svcSpy.listar.and.returnValue(of(umbralesIniciales));
    fixture = TestBed.createComponent(UmbralesDiferenciaConfigComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(async () => {
    svcSpy = jasmine.createSpyObj<DiferenciaUmbralService>('DiferenciaUmbralService', ['listar', 'crear', 'eliminar', 'actualizar']);
    toastSpy = jasmine.createSpyObj<ToastService>('ToastService', ['success', 'error']);

    await TestBed.configureTestingModule({
      imports: [CommonModule, FormsModule],
      declarations: [UmbralesDiferenciaConfigComponent],
      providers: [
        { provide: DiferenciaUmbralService, useValue: svcSpy },
        { provide: ToastService, useValue: toastSpy },
      ],
    }).compileComponents();
  });

  it('al iniciar, lista los umbrales ordenados ascendente por limiteSuperior', () => {
    crear([UMBRAL_2, UMBRAL_1]); // llegan desordenados del backend
    const nombres = fixture.nativeElement.querySelectorAll('.ud-fila__nombre');
    expect(nombres[0].textContent).toContain('Centavos');
    expect(nombres[1].textContent).toContain('Menores');
  });

  it('sin umbrales: muestra el mensaje de "Los demás" implícito', () => {
    crear([]);
    expect(fixture.nativeElement.textContent).toContain('Los demás');
  });

  it('crear(): válido -> llama al servicio, agrega a la lista y limpia el formulario', () => {
    crear([]);
    svcSpy.crear.and.returnValue(of({ _id: 'umb-3', nombre: 'Nuevo', limiteSuperior: 10, creadoPor: { userId: null, nombre: null } }));

    component.nombre = 'Nuevo';
    component.limiteSuperior = 10;
    component.crear();

    expect(svcSpy.crear).toHaveBeenCalledWith({ nombre: 'Nuevo', limiteSuperior: 10 });
    expect(component.umbrales.length).toBe(1);
    expect(component.nombre).toBe('');
    expect(component.limiteSuperior).toBeNull();
    expect(toastSpy.success).toHaveBeenCalled();
  });

  it('crear(): nombre vacío -> no llama al servicio, muestra error', () => {
    crear([]);
    component.nombre = '   ';
    component.limiteSuperior = 10;
    component.crear();

    expect(svcSpy.crear).not.toHaveBeenCalled();
    expect(toastSpy.error).toHaveBeenCalledWith('El nombre del umbral es requerido');
  });

  it('crear(): límite inválido (<=0) -> no llama al servicio, muestra error', () => {
    crear([]);
    component.nombre = 'Malo';
    component.limiteSuperior = 0;
    component.crear();

    expect(svcSpy.crear).not.toHaveBeenCalled();
    expect(toastSpy.error).toHaveBeenCalledWith('El límite superior debe ser un número mayor a 0');
  });

  it('crear(): error del backend -> usa err.error.error, no un mensaje genérico', () => {
    crear([]);
    svcSpy.crear.and.returnValue(throwError(() => ({ error: { error: 'Ya existe un umbral con ese límite superior' } })));

    component.nombre = 'Duplicado';
    component.limiteSuperior = 1;
    component.crear();

    expect(toastSpy.error).toHaveBeenCalledWith('Ya existe un umbral con ese límite superior');
  });

  it('eliminar(): confirmado -> llama al servicio y quita el umbral de la lista', () => {
    spyOn(window, 'confirm').and.returnValue(true);
    crear([UMBRAL_1]);
    svcSpy.eliminar.and.returnValue(of(UMBRAL_1));

    component.eliminar(UMBRAL_1);

    expect(svcSpy.eliminar).toHaveBeenCalledWith('umb-1');
    expect(component.umbrales.length).toBe(0);
    expect(toastSpy.success).toHaveBeenCalled();
  });

  it('eliminar(): cancelado en el confirm -> no llama al servicio', () => {
    spyOn(window, 'confirm').and.returnValue(false);
    crear([UMBRAL_1]);

    component.eliminar(UMBRAL_1);

    expect(svcSpy.eliminar).not.toHaveBeenCalled();
    expect(component.umbrales.length).toBe(1);
  });
});
