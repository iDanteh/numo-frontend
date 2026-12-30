import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

/** Reportes › Cuentas y clientes (2026-12-10): rastro cuenta → cliente y sugerencias de no identificados. */
/** referencia (2026-12-14): SPEI de BBVA, banco de origen + referencia + concepto (rastro débil). */
export type EstatusSugerencias = 'no_identificados' | 'por_conciliar';

export type TipoHuella = 'cuenta' | 'clabe' | 'emisor' | 'referencia' | 'netcash' | 'ordenante';

export interface ClienteDeCuenta {
  rfc:        string | null;
  /** Encontrado por el folio de factura escrito en el concepto (p. ej. "A0-260912926") */
  deFolio?:   string;
  /** Encontrado por el nombre del emisor en el catálogo de clientes (nunca ha pagado desde esa cuenta) */
  deCatalogo?: boolean;
  /** Nombre escrito por quien paga en el concepto del SPEI (2026-12-29). */
  deConcepto?: boolean;
  /** 2026-12-14: cliente de la factura ya ligada a este depósito (al que aún le sobra). */
  deLigado?: string;
  /** 2026-12-14: otro cliente tiene ≥ 80 % de los pagos de esa cuenta; este se oculta tras "+N más". */
  menor?: boolean;
  /** 2026-12-14: por la referencia del SPEI (rastro débil). */
  deReferencia?: boolean;
  nombre:     string | null;
  depositos:  number;
  total:      number;
  primerPago?: string | null;
  ultimoPago: string | null;
  facturas:   string[];
  /** % de los depósitos de la cuenta que fueron para este cliente */
  participacion?: number;
  /** El cliente habitual de la cuenta (único o ≥ 80 % de los pagos) */
  principal?: boolean;
}

export interface CuentaConClientes {
  clave:      string;
  tipo:       TipoHuella;
  valor:      string;
  banco:      string | null;
  ultimoPago: string | null;
  clientes:   ClienteDeCuenta[];
}

/** Nota de crédito (CFDI de egreso) de los CFDI RECIBIDOS: la emitió el proveedor a nuestro nombre. */
export interface NotaProveedor {
  uuid: string; serie: string; folio: string; fecha: string; total: number; concepto: string;
  relacionadas: { tipoRelacion: string; uuids: string[] }[];
}

/** Resumen de un CFDI relacionado (ventana de detalle). */
export interface CfdiResumen {
  uuid: string; serie?: string; folio?: string; fecha?: string; tipo?: string; total?: number;
  emisor?: string; receptor?: string; satStatus?: string | null; tipoRelacion?: string | null; noEncontrado?: boolean;
}

/** Detalle de una nota de crédito o factura (ventana flotante de Posibles proveedores). */
export interface CfdiDetalle {
  uuid: string; serie: string; folio: string; fecha: string; fechaTimbrado: string | null; tipo: string; recibido: boolean;
  emisor: { rfc: string; nombre: string | null; regimenFiscal: string | null };
  receptor: { rfc: string; nombre: string | null; usoCFDI: string | null };
  subTotal: number; descuento: number; total: number; moneda: string; tipoCambio: number; iva: number; retenciones: number;
  metodoPago: string | null; formaPago: string | null; condicionesDePago: string | null; lugarExpedicion: string | null;
  satStatus: string | null; erpStatus: string | null;
  conceptos: { cantidad: number; claveProdServ: string; noIdentificacion: string | null; unidad: string | null; descripcion: string; valorUnitario: number; importe: number; descuento: number }[];
  totalConceptos: number;
  relacionados: { tipoRelacion: string; cfdis: CfdiResumen[] }[];
  loRelacionan: CfdiResumen[];
}

/** Depósito sin identificar que cuadra con notas de crédito de un proveedor (reembolso / bonificación). */
/** Depósito de un estado de cuenta subido a Bancos › Conciliación real que no está en Bancos (2026-12-18). */
export interface FaltanteEstadoCuenta {
  _id: string; runId: string; banco: string; year: number; month: number; idx: number;
  fecha: string | null; concepto: string | null; deposito: number;
  numeroAutorizacion: string | null; referenciaNumerica: string | null;
  ordenante: { nombre: string | null; cuenta: string | null } | null;
  clave: string | null; yaEnBancos: boolean;
  clientes: { rfc: string | null; nombre: string | null; por: 'cuenta' | 'nombre'; depositos?: number }[];
}
export interface CorridaEstadoCuenta { banco: string; year: number; month: number; ordenantes: number; faltantes: number; sincronizadoEn: string; }

export interface PosibleProveedor {
  id: string; banco: string; fecha: string; folio: string | null; numeroAutorizacion: string | null;
  deposito: number; status: string; concepto: string; ordenante: string | null;
  proveedor: { rfc: string; nombre: string };
  notas: NotaProveedor[]; sumaNotas: number; dif: number; motivos: string[];
  confianza: 'alta' | 'media'; varios: boolean;
}

export interface DepositoSugerido {
  id:         string;
  banco:      string;
  fecha:      string;
  deposito:   number;
  concepto:   string;
  folio:      string | null;
  numeroAutorizacion: string | null;
  /** no_identificado | nuevo (recién cargado, aún sin identificar) */
  status?:    string | null;
  /** Lo que ya tiene ligado en Bancos aunque siga sin identificar (la sugerencia es sobre lo que resta) */
  yaLigado?:  {
    facturas: string[]; aplicado: number; resta: number;
    /** resta ≤ $50: sobrante chico (redondeo/comisión), no algo por aplicar */
    variacion: boolean;
    /** Sobrante > $50: de qué tipo es la venta ligada (ppd | contado), si todas son del mismo */
    sobranteDe?: 'ppd' | 'contado' | null;
    /** Con cuánto se liquidó cada factura contra su total */
    detalle: { remision: string; total: number | null; liquidaCon: number }[];
  } | null;
  /** Banco desde el que se transfirió (BanCoppel, Mercado Pago…), aunque no traiga cuenta */
  bancoOrigen?: string | null;
  /** El concepto trae un folio con serie (factura o nota): al abrirlo se busca la nota en Kore (2026-12-15). */
  folioEnConcepto?: boolean;
  /** null cuando el concepto no trae quién pagó */
  huella:     { tipo: TipoHuella; valor: string } | null;
  candidatos: ClienteDeCuenta[];
  /** Solo con "ver todos": por qué no hay cliente probable */
  motivo?:    'sin_dato' | 'sin_historial';
  clase?:     ClaseDeposito;
  /** Plataforma (Shopify…), tipo de efectivo, motivo de "otros" o el sobrante de la variación */
  claseDetalle?: string | null;
  /** Depósito en efectivo: fichas de efectivo de los días previos y la suma del día en ese banco */
  efectivo?:  { sumaDia: number; fichas: FichaCercana[] } | null;
  /** Precalculada (cada noche): cuenta(s) por cobrar del cliente probable que cuadran con el depósito. */
  ventaSugerida: VentaSugerida | null;
  /** Ninguna venta cuadra (2026-12-16): venta PPD / cliente PPD → otros ingresos; contado → posible anticipo */
  sugerencia?: { tipo: 'otros_ingresos' | 'anticipo'; motivo: string } | null;
}

export interface VentaSugerida {
  /** saldo = saldo exacto · total = total exacto · suma = varias facturas · descuento = saldo con pronto pago ·
   *  importe_unico = sin cliente probable: la única venta pendiente de Kore con ese saldo (solo pista) ·
   *  plataforma = Shopify / Stripe: venta(s) en línea menos la comisión · null = ninguna cuadra */
  tipo:         'saldo' | 'total' | 'suma' | 'descuento' | 'descuento_vencido' | 'plataforma' | 'importe_unico' | null;
  rfc:          string | null;
  nombre:       string | null;
  cuentas:      { id: string; remision: string | null; factura: string | null; fecha: string | null; total: number; saldo: number; almacen: string | null; conDescuento?: ConDescuento | null }[];
  alternativas: number;
  /** Sin coincidencia exacta: las que se acercan (≤ 10 %, máx. $2,000); dif = depósito − saldo */
  /** porDescuento (2026-12-14): la diferencia es contra el saldo con pronto pago. */
  aproximadas:  { cuenta: VentaSugerida['cuentas'][number]; dif: number; porDescuento?: boolean }[];
  /** Solo tipo 'plataforma' */
  plataforma?:  { procesador: string; total: number | null; comision: number | null; pct: number | null;
                  tramo: { desde: string; hasta: string; ventas: number } | null } | null;
  advertencia:  string | null;
  /** Posible anticipo: ningún cliente probable tiene cuentas pendientes por pagar en Kore */
  sinPendientes?: boolean;
  calculadoEn:  string;
}

/** Pronto pago vigente en Kore: lo que paga el cliente con el descuento (SaldoActualCalculado). */
export interface ConDescuento { saldo: number; monto: number; porcentaje: number | null; politica: string | null;
  /** Venta sugerida 'descuento_vencido': la factura ya no tenía pronto pago y el cliente lo tomó igual (2026-12-18). */
  vencido?: boolean; }

/** Cómo se liquidó en Kore una cuenta ya ligada: pagos (ABO), bonificación de pronto pago (BON) y otros abonos. */
export interface LiquidacionKore { total: number; pagos: number; bonificaciones: number; otros: number; saldo: number; }

export interface CuentaPendienteKore {
  id:          string;
  remision:    string | null;
  factura:     string | null;
  folioFiscal: string | null;
  fecha:       string | null;
  total:       number;
  saldo:       number;
  tipoPago:    string | null;
  almacen:     string | null;
  cliente:     string;
  conDescuento?: ConDescuento | null;
  /** Depósitos de Bancos ya ligados a esta cuenta por cobrar */
  depositosLigados: { banco: string; fecha: string; folio: string | null; deposito: number; aplicado: number | null }[];
}

export interface HistorialCuenta {
  clave:     string;
  depositos: {
    id: string; banco: string; fecha: string; deposito: number; folio: string | null;
    numeroAutorizacion: string | null; status: string | null;
    ligas: { factura: string | null; rfc: string | null; cliente: string | null; monto: number | null; total: number | null }[];
  }[];
  ligados:   number;
  sinLigar:  number;
  total:     number;
  truncado:  boolean;
}

export interface PendientesCliente {
  nombre:      string;
  /** Con qué se buscó en Kore (nombre del catálogo, de las facturas o la palabra) */
  palabra:     string;
  /** Nombre del cliente en Kore según el catálogo (null si su RFC no está) */
  nombreKore?: string | null;
  meses:       number;
  cuentas:     CuentaPendienteKore[];
  saldoTotal:  number;
  advertencia: string | null;
  /** Si viene de la última consulta guardada (no en vivo): cuándo se consultó */
  guardadoEn?: string | null;
}

export interface ClienteCatalogo { kid: string | null; nombre: string; rfc: string | null; nombreInvalido?: boolean; }
export interface FichaCliente {
  cliente: { kid: string | null; nombre: string | null; rfc: string | null; nombreInvalido: boolean; nombreEnFacturas: string | null };
  duplicados: { mismoRfc: ClienteCatalogo[]; mismoNombre: ClienteCatalogo[] };
  cuentas: { clave: string; tipo: TipoHuella; valor: string; banco: string | null; depositos: number; total: number;
    primerPago: string | null; ultimoPago: string | null; facturas: string[] }[];
  facturas: {
    total: number; vigentes: number; limitado: boolean;
    porAnio: { anio: number; facturas: number; total: number }[];
    ultimas: { factura: string; fecha: string; total: number; tipo: string; metodoPago: string | null; formaPago: string | null; estado: string | null; vigente: boolean }[];
  };
  depositosSugeridos: { id: string; banco: string; fecha: string; deposito: number; tipo: string | null; remisiones: string[] }[];
}

export type TipoDuplicado = 'rfc' | 'nombre' | 'rfc_distinto' | 'invalidos';
export interface GrupoDuplicado { clave: string; n: number; clientes: ClienteCatalogo[]; }

export interface EstadoCatalogo { total: number; cargadoEn: string | null; cargadoPor: string | null; archivo: string | null; }

export interface ResumenSugerencias {
  noIdentificados: number; conHuella: number; conSugerencia: number; montoConSugerencia: number;
  conVenta: number; ventasCalculadasEn: string | null;
  porClase?: Partial<Record<ClaseDeposito, { n: number; monto: number }>>;
}

/** Qué es el no identificado: ya ligado con variación, efectivo, plataforma, otros o de un cliente. */
export type ClaseDeposito = 'variacion' | 'efectivo' | 'plataforma' | 'otros' | 'cliente';

export interface VentaEnLinea { remision: string | null; dia: string; total: number; saldo: number; almacen: string | null; }
export interface VentasPlataforma {
  plataforma: string; procesador: string; clienteKore: string; desde: string; hasta: string;
  dias: { dia: string; ventas: number; total: number }[];
  tramos: { desde: string; hasta: string; ventas: number; total: number; comision: number; pct: number }[];
  porVenta: { ventas: VentaEnLinea[]; total: number; comision: number; pct: number }[];
  opcionesPorVenta: number;
  /** Lo que quedó guardado como venta sugerida del depósito */
  ventaSugerida?: VentaSugerida | null;
}

export interface FichaCercana { folio: number; sucursal: string | null; dia: string; total: number; objetivo: number; cuadra: 'deposito' | 'suma_dia' | null; }

@Injectable({ providedIn: 'root' })
export class CuentasClientesService {
  private readonly path = '/cuentas-clientes';
  constructor(private api: ApiService) {}

  cuentas(q: string, tipo: TipoHuella | '', pagina = 1, limite = 50): Observable<{ total: number; pagina?: number; limite?: number; cuentas: CuentaConClientes[]; actualizadoEn: string | null }> {
    return this.api.get(`${this.path}/cuentas`, { ...(q ? { q } : {}), ...(tipo ? { tipo } : {}), pagina: String(pagina), limite: String(limite) });
  }

  /** estatus (2026-12-15): 'por_conciliar' = los "Por conciliar" de Bancos, en su propia pestaña. */
  detalleCfdi(uuid: string): Observable<CfdiDetalle> {
    return this.api.get(`${this.path}/cfdi/${encodeURIComponent(uuid)}`);
  }

  faltantesEstadoCuenta(todos = false): Observable<{ faltantes: FaltanteEstadoCuenta[]; total: number; corridas: CorridaEstadoCuenta[] }> {
    return this.api.get(`${this.path}/estado-cuenta/faltantes`, todos ? { todos: '1' } : {});
  }

  posiblesProveedores(refrescar = false): Observable<{ depositos: PosibleProveedor[]; total: number; revisados: number; calculadoEn: string }> {
    return this.api.get(`${this.path}/posibles-proveedores`, refrescar ? { refrescar: '1' } : {});
  }

  sugerencias(banco: string, todos = false, estatus: EstatusSugerencias = 'no_identificados'): Observable<{ resumen: ResumenSugerencias; depositos: DepositoSugerido[] }> {
    return this.api.get(`${this.path}/sugerencias`, { ...(banco ? { banco } : {}), ...(todos ? { todos: 1 } : {}), estatus });
  }

  /** Recalcula en vivo la venta sugerida de un depósito (al abrirlo) y la guarda. */
  recalcularVenta(id: string): Observable<{ ventaSugerida: VentaSugerida | null; liquidacion: Record<string, LiquidacionKore> | null; candidatos?: ClienteDeCuenta[] }> {
    return this.api.post(`${this.path}/sugerencias/${id}/recalcular`, {});
  }

  /** guardado=true: la última consulta guardada al instante (si hay); si no, consulta Kore en vivo. */
  /** Depósito de Shopify / Stripe: ventas en línea de Kore de los días previos que lo explican. */
  ventasPlataforma(id: string): Observable<VentasPlataforma | null> {
    return this.api.get(`${this.path}/sugerencias/${id}/plataforma`);
  }

  buscarCatalogo(q: string, pagina = 1): Observable<{ total: number; pagina: number; limite: number; clientes: ClienteCatalogo[] }> {
    return this.api.get(`${this.path}/catalogo/clientes`, { ...(q ? { q } : {}), pagina: String(pagina) });
  }

  fichaCliente(c: { kid?: string | null; rfc?: string | null; nombre?: string | null }): Observable<FichaCliente> {
    const p: Record<string, string> = {};
    if (c.kid) p['kid'] = c.kid;
    if (c.rfc) p['rfc'] = c.rfc;
    if (c.nombre) p['nombre'] = c.nombre;
    return this.api.get(`${this.path}/catalogo/ficha`, p);
  }

  resumenDuplicados(): Observable<Record<TipoDuplicado, { grupos: number; clientes: number }>> {
    return this.api.get(`${this.path}/catalogo/duplicados/resumen`);
  }

  duplicados(tipo: TipoDuplicado, q: string, pagina = 1): Observable<{ tipo: TipoDuplicado; total: number; clientes?: number; grupos: GrupoDuplicado[] }> {
    return this.api.get(`${this.path}/catalogo/duplicados`, { tipo, ...(q ? { q } : {}), pagina: String(pagina) });
  }

  excelDuplicados(): Observable<Blob> {
    return this.api.downloadBlob(`${this.path}/catalogo/duplicados/excel`, {});
  }

  catalogo(): Observable<EstadoCatalogo> {
    return this.api.get(`${this.path}/catalogo`);
  }

  /** Reemplaza el catálogo de clientes con el Excel "Clientes-ids" de Kore. */
  cargarCatalogo(archivo: File): Observable<{ total: number; conRfc: number; en: string }> {
    return this.api.uploadFiles(`${this.path}/catalogo`, [archivo], 'archivo');
  }

  /** Con RFC, el backend busca en Kore con el nombre exacto del catálogo (una sola búsqueda). */
  pendientes(nombre: string, guardado = false, rfc: string | null = null): Observable<PendientesCliente> {
    return this.api.get(`${this.path}/pendientes`, { nombre, ...(rfc ? { rfc } : {}), ...(guardado ? { guardado: '1' } : {}) });
  }

  historial(clave: string): Observable<HistorialCuenta> {
    return this.api.get(`${this.path}/historial`, { clave });
  }

  excel(q: string, tipo: TipoHuella | '', banco: string): Observable<Blob> {
    return this.api.downloadBlob(`${this.path}/excel`, { ...(q ? { q } : {}), ...(tipo ? { tipo } : {}), ...(banco ? { banco } : {}) });
  }

  reconstruir(): Observable<{ movimientos: number; huellas: number; relaciones: number; segundos: number; actualizadoEn: string }> {
    return this.api.post(`${this.path}/reconstruir`, {});
  }
}
