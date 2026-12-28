/**
 * Sistema de Lealtad (phone-as-card) — interfaces que reflejan los nombres de
 * campo REALES del backend (ver design.md "Data Model" y
 * `numo-backend/src/shared/models/postgres/{LoyaltyCard,LoyaltyPointsLedger,
 * LoyaltyTierHistory,LoyaltyAdjustmentReason}.js`). El teléfono de 10 dígitos
 * ES la identidad de la tarjeta — no existe `numeroTarjeta` (D1).
 */

export type LoyaltyNivel = 'Bronce' | 'Plata' | 'Oro' | 'Azul';

// 'COMISION_EFECTIVO' (2026-12-03) — Pago de comisiones, ver loyalty-ledger.service.js.
export type LoyaltyMovimientoTipo = 'ACUMULACION' | 'CANJE' | 'AJUSTE' | 'MIGRACION' | 'COMISION_EFECTIVO';

export interface LoyaltyCard {
  // UUID (2026-10-29, pedido explícito del usuario — sin datos reales todavía en ningún
  // ambiente, ver numo-backend/src/shared/models/postgres/LoyaltyCard.js).
  id: string;
  telefono: string;
  nombre: string;
  nivel: LoyaltyNivel;
  saldoPuntos: number;
  activa: boolean;
  createdById?: string | null;
  createdByNombre?: string | null;
  updatedById?: string | null;
  updatedByNombre?: string | null;
  createdAt?: string;
  updatedAt?: string;
  // Datos adicionales opcionales (2026-10-23) — ver LoyaltyCardDatosAdicionales. Apellidos es
  // visible siempre (GET /cards normal); el resto solo viene en la respuesta de
  // `GET /cards/:id/editar` (loyalty:tarjetas:editar) — en el resto de lecturas quedan undefined
  // porque el backend los excluye por defaultScope (PII, ver LoyaltyCard.js).
  apellidos?: string | null;
  // Foto del cliente (2026-10-29) — tomada con la cámara del dispositivo del staff, 100% capturada
  // en Numo (nunca viene de Kore). Link de Drive devuelto por POST /cards/:id/foto, visible siempre
  // (no excluido por defaultScope — mismo criterio que apellidos).
  fotoUrl?: string | null;
  // Revisión de tarjetas creadas por el webhook de catálogo de clientes de Kore (2026-10-29) —
  // distinto del flujo de `clientes-pendientes` (ese es para clientes SIN tarjeta todavía). Acá la
  // tarjeta YA existe (la creó el webhook); solo falta que un staff la revise una vez. Solo viene
  // poblado en la respuesta de GET /cards/pendientes-revision-kore (y tras marcarla revisada);
  // en el resto de lecturas queda undefined porque no aplica.
  revisionPendiente?: boolean;
  revisadoPorId?: string | null;
  revisadoPorNombre?: string | null;
  revisadoAt?: string | null;
  // Límite mensual de consultas CON CÓDIGO en la consulta pública (2026-11-09) — ver
  // numo-backend/src/loyalty/domains/public/loyalty-recovery.service.js. `consultaCodigoMesPeriodo`
  // es "YYYY-MM" (zona CDMX) o null si nunca se usó este mecanismo; el contador solo es válido para
  // ESE período (tarjeta-detail.component.ts lo compara contra el mes actual antes de mostrarlo).
  consultaCodigoMesPeriodo?: string | null;
  consultaCodigoMesContador?: number;
  // Vendedor asociado al cliente (ver LoyaltyCard.js) — no excluido por defaultScope, visible
  // siempre en GET /cards; ninguna de las dos fuentes (webhook Kore / import Excel) es obligatoria.
  vendedorId?: string | null;
  vendedorNombre?: string | null;
}

/** Campos de "Datos adicionales" — alta/edición manual, también poblados por el import de
 *  clientes.csv. Ninguno es obligatorio ni se usa para lógica de negocio (nivel/puntos/identidad
 *  siguen siendo teléfono+categoría). */
export interface LoyaltyCardDatosAdicionales {
  apellidos?: string | null;
  apodo?: string | null;
  sexo?: string | null;
  fechaNacimiento?: string | null;
  especialidades?: string | null;
  sucursal?: string | null;
  calle?: string | null;
  numExterior?: string | null;
  numInterior?: string | null;
  colonia?: string | null;
  municipio?: string | null;
  estado?: string | null;
  cp?: string | null;
  comentarios?: string | null;
}

export interface LoyaltyMovimiento {
  id: number;
  cardId: string; // UUID (2026-10-29) — ver LoyaltyCard.id.
  tipo: LoyaltyMovimientoTipo;
  puntos: number;
  saldoResultante: number;
  /** Alias explícito de saldoResultante (2026-11-03, pedido explícito del usuario) — se conserva
   *  saldoResultante también por compatibilidad. Ver loyalty-ledger.service.js#_conSaldoDetalle. */
  saldoActual?: number;
  /** CALCULADO (saldoResultante - puntos), nunca persistido — no existe columna propia en el
   *  backend (ver LoyaltyPointsLedger.js). */
  saldoAnterior?: number;
  /** Solo viene resuelto por GET /cards/:id/movimientos (listarMovimientos), no por el reporte
   *  global de GET /loyalty/ledger/export (ese trae su propia forma, ver LoyaltyLedgerExportRow). */
  reason?: { id: number; nombre: string; categoria: LoyaltyAdjustmentReasonCategoria } | null;
  montoVenta: number | null;
  // Monto EXACTO que se multiplicó por porcentajeAplicado para dar puntos (2026-10-27) — casi
  // siempre igual a montoVenta, salvo el webhook con formas de pago mixtas (monto prorrateado).
  // Filas previas a este campo lo traen null — la UI usa montoVenta como fallback.
  montoBaseCalculo?: number | null;
  // Total de la venta en Kore (CON impuesto, 2026-10-21) — solo auditoría,
  // nunca se muestra en la UI. El cálculo de puntos usa montoVenta (subtotal).
  montoVentaTotal?: number | null;
  // Monto en pesos del movimiento cuando no es puntos (2026-12-03) — solo COMISION_EFECTIVO; null
  // en el resto de los tipos. Ver LoyaltyPointsLedger.js.
  montoAsociado?: number | null;
  /** Folio propio y dedicado (2026-12-03) — solo COMISION_EFECTIVO, secuencia
   *  `pago_comisiones_folio_seq` arrancando en 1; null en el resto de los tipos. Se muestra
   *  zero-padded a 4 dígitos ("0001"...) en el comprobante y en el export de Reportes. */
  folioComprobante?: number | null;
  /** Puntos de la fila hermana ":COMISION_PUNTOS" (2026-12-04) — solo COMISION_EFECTIVO, resuelto
   *  por el backend en listarMovimientos (nunca persistido en esta fila); 0 si el 2% redondeó a
   *  $0 y se omitió al confirmar. Ver loyalty-ledger.service.js#_resolverPuntosComisionPorLote. */
  puntosComisionAbonados?: number;
  /** Firmantes del comprobante de "Pago de comisiones" (2026-12-03) — solo COMISION_EFECTIVO,
   *  snapshot al confirmar (ver LoyaltyPointsLedger.js); null en el resto de los tipos. */
  agente?: string | null;
  recibe?: string | null;
  elabora?: string | null;
  autoriza?: string | null;
  porcentajeAplicado: number | null;
  nivelAplicado: LoyaltyNivel | null;
  promocionNombre?: string | null;
  promocionPorcentaje?: number | null;
  centroCostoId: number | null;
  reasonId: number | null;
  justificacion: string | null;
  origen: string;
  referenciaExterna: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  createdAt: string;
}

export interface LoyaltyTierHistoryEntry {
  id: number;
  cardId: string; // UUID (2026-10-29) — ver LoyaltyCard.id.
  nivelAnterior: LoyaltyNivel;
  nivelNuevo: LoyaltyNivel;
  motivo: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  at: string;
}

/** Historial de cambios de catálogo de una tarjeta (teléfono, nombre, activa, tarjetaLegada,
 *  koreClienteId, koreMonedero, emailContacto) — ver loyalty-card-audit.service.js en el backend.
 *  `nivel` NUNCA aparece acá, tiene su propio historial dedicado (ver LoyaltyTierHistoryEntry
 *  arriba). `actualizacion_email_publico`/`origen: 'cliente'` (2026-11-09): el propio cliente, vía
 *  la consulta pública, deja o actualiza su correo de contacto — visible SOLO acá (staff), nunca en
 *  esa pantalla pública. */
export interface LoyaltyCardAuditLog {
  id: number;
  cardId: string; // UUID — ver LoyaltyCard.id.
  accion: 'edicion_staff' | 'webhook_kore_actualizacion' | 'webhook_kore_baja' | 'match_kore' | 'actualizacion_email_publico';
  origen: 'numo' | 'kore' | 'cliente';
  usuarioId: string | null;
  usuarioNombre: string | null;
  cambios: Record<string, { antes: unknown; despues: unknown }>;
  fecha: string;
}

/** Split de catálogo (2026-11-03, pedido explícito del usuario) — mismo catálogo físico
 *  (`loyalty_adjustment_reasons`), separado solo por esta columna: 'ajuste' alimenta la sección
 *  "Motivos de ajuste", 'bonificacion' alimenta "Catálogo de bonificaciones" en
 *  lealtad-config.component.ts. Un AJUSTE del ledger puede usar un motivo de cualquiera de las
 *  dos (el ledger no distingue — ver loyalty-ledger.service.js#registrarAjuste). */
export type LoyaltyAdjustmentReasonCategoria = 'ajuste' | 'bonificacion';

export interface LoyaltyAdjustmentReason {
  id: number;
  clave: string;
  nombre: string;
  activo: boolean;
  categoria: LoyaltyAdjustmentReasonCategoria;
  /** Rediseño 2026-10-23 (reemplaza signoPermitido/porcentaje): null/undefined = motivo manual
   *  (quien aplica el ajuste escribe los puntos a mano, cualquier signo). Con valor (puede ser
   *  negativo, ej. "Bono"=100, "Comisión por mora"=-200): el AJUSTE aplica EXACTAMENTE ese
   *  número de puntos, sin pedir nada más. */
  puntosFijos?: number | null;
}

export interface LoyaltySucursal {
  id: number;
  clave: string;
  sucursal: string;
  participaLealtad: boolean;
  permiteCanjeLealtad: boolean;
  /** Serie de facturación real de esa sucursal en Kore (2026-10-19, pedido explícito del
   *  usuario) — se muestra como "Sucursal (Serie)", ej. "CEDIS (A0)". Sin uso todavía en
   *  ninguna regla de Lealtad, pero valioso de cara a una regla futura. */
  serieFacturacion: string | null;
}

export interface LoyaltyPorcentajes {
  Bronce: number | null;
  Plata: number | null;
  Oro: number | null;
}

export type LoyaltyCardSortColumn = 'telefono' | 'nombre' | 'nivel' | 'saldo' | 'activa' | 'creado';
export type LoyaltySortDir = 'ASC' | 'DESC';

/** 'kore': tarjeta creada por el webhook de catálogo de clientes (POST /api/loyalty/kore/clientes).
 *  'numo': alta manual o import de CSV — el proceso que ya existía antes del webhook. */
export type LoyaltyCardOrigen = 'kore' | 'numo';

export interface LoyaltyCardListFilter {
  search?: string;
  // string (no LoyaltyNivel) a propósito (2026-11-17): el filtro de la lista de tarjetas
  // (tarjetas-list.component.ts) alimenta este valor desde el catálogo dinámico de Kore
  // (LoyaltyKoreNivel.nombre), que puede traer cualquier nombre nuevo — el backend tampoco
  // valida este filtro contra un enum fijo (loyalty-card.service.js#listar: `where.nivel = nivel`
  // directo), así que atarlo acá al union cerrado sería el mismo tipo de candado que se quitó
  // del modelo LoyaltyCard.
  nivel?: string | '';
  activa?: boolean | '';
  origen?: LoyaltyCardOrigen | '';
  page?: number;
  limit?: number;
  sort?: LoyaltyCardSortColumn;
  sortDir?: LoyaltySortDir;
}

// Bug real 2026-10-19: estos dos tipos describían un contrato {data,pagination} que el backend
// NUNCA implementó — loyalty-card.service.js#listar/listarMovimientos siempre devolvió
// {total,page,limit,pages,cards|movimientos} (mismo criterio que el resto de listados paginados
// de este backend). El mismatch nunca tronaba (TypeScript no valida shapes en runtime) — solo
// dejaba `cards`/`movimientos` en `undefined` en silencio, así que la lista de Tarjetas y el tab
// de movimientos del detalle se veían vacíos sin ningún error. Corregido para reflejar la
// respuesta real.
export interface LoyaltyCardListResult {
  cards: LoyaltyCard[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

// Tarjetas creadas por el webhook de catálogo de clientes de Kore, pendientes de revisión por
// staff (2026-10-29, GET /loyalty/cards/pendientes-revision-kore). Misma forma que
// LoyaltyCardListResult (mismo criterio paginado de este backend) — interfaz propia en vez de
// reusar esa porque es una respuesta de un endpoint distinto y puede evolucionar por separado.
export interface LoyaltyCardPendienteRevisionKoreListResult {
  cards: LoyaltyCard[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

export interface LoyaltyMovimientoListResult {
  movimientos: LoyaltyMovimiento[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

// ── Reportes (2026-10-29) — GET /loyalty/cards?exportar=true (mismo endpoint de listar(), sin
// paginar) y GET /loyalty/ledger/export (nuevo). Ambos gateados por loyalty:read, sin permiso
// nuevo. Consumidos por LealtadReportesPanelComponent, mismo patrón 100% frontend (exceljs
// dinámico) que exportarPendientes()/_generarExcel en clientes-pendientes.component.ts.

export interface LoyaltyCardsExportFilter {
  search?: string;
  // string (no LoyaltyNivel) a propósito — el catálogo de niveles lo gestiona Kore, no es un enum fijo.
  nivel?: string;
  activa?: boolean | '';
  origen?: LoyaltyCardOrigen | '';
  fechaAltaInicio?: string;
  fechaAltaFin?: string;
  revisionPendiente?: boolean | '';
}

export interface LoyaltyCardsExportResult {
  cards: LoyaltyCard[];
}

export interface LoyaltyLedgerExportFilter {
  fechaInicio?: string;
  fechaFin?: string;
  /** Comma-separated: ACUMULACION,CANJE,AJUSTE,MIGRACION (contrato del backend). */
  tipo?: string;
  // string (no LoyaltyNivel) a propósito — el catálogo de niveles lo gestiona Kore, no es un enum fijo.
  nivelAplicado?: string;
  /** Origen PROPIO del movimiento (ledger), no el de la tarjeta — manual/migracion/kore. */
  origen?: string;
  reasonId?: number;
  usuarioNombre?: string;
  /** Teléfono/tarjeta del CLIENTE (2026-11-20, pedido explícito del usuario) — distinto de
   *  `usuarioNombre` (ese filtra por el operador/staff que registró el movimiento). Partial match
   *  por prefijo en el backend (mismo criterio que la búsqueda de tarjetas). */
  telefono?: string;
  puntosMin?: number;
  puntosMax?: number;
  /** Centro de costo (2026-12-29, reporte "Movimientos por centro" mejorado) — filtro real del
   *  lado del backend: antes este endpoint siempre traía TODOS los centros y el frontend agrupaba
   *  en memoria; un gerente de sucursal que selecciona su propio centro no se baja el ledger
   *  completo de la empresa. Ausente/undefined = "Todos" (comportamiento de siempre). */
  centroCostoId?: number;
}

/** Una fila de GET /loyalty/ledger/export — forma propia del endpoint (no reutiliza
 *  LoyaltyMovimiento: acá vienen objetos anidados card/reason/centroCosto ya resueltos para
 *  exportar directo, en vez de los *Id sueltos que trae el ledger paginado normal). */
export interface LoyaltyLedgerExportRow {
  card: { telefono: string; nombre: string };
  /** `categoria` (2026-12-29): distingue, dentro de tipo='AJUSTE', un ajuste positivo tipo bono
   *  ('bonificacion') de uno negativo/correctivo ('ajuste') — usado por el reporte "Movimientos
   *  por centro" mejorado para separar las secciones "Bonos" y "Cargos". */
  reason: { nombre: string; categoria?: 'ajuste' | 'bonificacion' } | null;
  centroCosto: { nombre: string; serieFacturacion: string | null } | null;
  tipo: LoyaltyMovimientoTipo;
  puntos: number;
  saldoResultante: number;
  nivelAplicado: LoyaltyNivel | null;
  origen: string;
  justificacion: string | null;
  usuarioNombre: string | null;
  createdAt: string;
  /** Serie-Folio real de Kore que generó el movimiento (2026-11-20), ej. "A0-12345" (a veces
   *  sufijado ":CANJE"/":PROMOCION" — ver _resolverCentroCostoPorSerieFolio en el backend). Ya
   *  venía en la respuesta de GET /loyalty/ledger/export, sin tipar — se agrega para el detalle de
   *  "Movimientos por centro". */
  referenciaExterna?: string | null;
  /** Monto de la venta (2026-11-20) — SOLO ACUMULACION, subtotal antes de impuesto, el mismo que
   *  usa el backend para calcular puntos (ver comentario real de la columna en
   *  LoyaltyPointsLedger.js#montoVenta). NO usar montoVentaTotal acá: esa columna es "solo
   *  auditoría, nunca se muestra en la UI" según su propio comentario en el modelo. */
  montoVenta?: number | null;
  /** Monto en pesos del movimiento cuando NO es puntos (2026-12-29, agregado para el reporte
   *  "Movimientos por centro" mejorado) — SOLO COMISION_EFECTIVO (el resto de los tipos siempre
   *  null, ver comentario real de la columna en LoyaltyPointsLedger.js#montoAsociado). El backend
   *  YA devolvía esta columna sin tipar (el modelo no tiene `attributes` restringidos en la query
   *  raíz) — nunca se mostraba en ningún reporte antes de esto. */
  montoAsociado?: number | null;
  /** Folio propio y dedicado de "Pago de comisiones" (2026-12-03) — solo COMISION_EFECTIVO, ver
   *  el mismo campo en LoyaltyMovimiento. */
  folioComprobante?: number | null;
  /** Puntos de la fila hermana ":COMISION_PUNTOS" (2026-12-04) — solo COMISION_EFECTIVO, mismo
   *  campo/criterio que LoyaltyMovimiento#puntosComisionAbonados, resuelto acá por
   *  listarMovimientosGlobal (ver _resolverPuntosComisionGlobalPorLote en el backend). */
  puntosComisionAbonados?: number;
}

export interface LoyaltyLedgerExportResult {
  movimientos: LoyaltyLedgerExportRow[];
}

// ── Reporte "Anomalías" (2026-12-21, pedido explícito del usuario, Reportes de Tuberos) ────────
// A diferencia del resto de los reportes de esta pantalla (agregan/filtran en memoria sobre
// /ledger/export y /cards/export), este cruza varias tablas con ventanas de tiempo del lado del
// backend — ver loyalty-anomalias.service.js. `desde`/`hasta` son OBLIGATORIOS (contrato del
// backend, nunca se permite un query sin rango de fecha sobre el ledger).
export type LoyaltyAnomaliaTipo =
  | 'ajuste_libre_grande'
  | 'churning'
  | 'saldo_negativo_reincidente'
  | 'correlacion_ip';

export interface LoyaltyAnomaliaRow {
  tipo: LoyaltyAnomaliaTipo;
  cardId: string | null;
  telefono: string | null;
  fecha: string; // ISO 8601
  detalle: string; // texto humano ya armado por el backend, listo para mostrar/exportar
  datos: Record<string, unknown>; // campos crudos específicos del criterio (debugging/export)
}

export interface LoyaltyAnomaliasFilter {
  desde: string; // YYYY-MM-DD
  hasta: string; // YYYY-MM-DD
}

export interface LoyaltyCrearTarjetaPayload extends LoyaltyCardDatosAdicionales {
  telefono: string;
  nombre: string;
  nivel?: LoyaltyNivel;
}

export interface LoyaltyCrearTarjetaResult {
  card: LoyaltyCard;
  nip: string;
}

export interface LoyaltyEditarTarjetaPayload extends LoyaltyCardDatosAdicionales {
  nombre?: string;
  telefono?: string;
  activa?: boolean;
}

export interface LoyaltyCambiarNipResult {
  nip: string;
}

export interface LoyaltyAcumulacionPayload {
  // Serie-Folio real de la venta en Kore (ej. "A0-260605320") — reemplaza el
  // select manual de sucursal Y el monto de venta manual (2026-10-21): el
  // backend resuelve la serie ("A0") contra CentroCosto.serieFacturacion,
  // consulta la CxC real en Kore y calcula los puntos sobre su subtotal (el
  // cajero ya no captura ningún importe con libertad total). El folio
  // completo se guarda como referenciaExterna (llave de idempotencia: el
  // mismo folio no puede generar puntos dos veces).
  serieFolio: string;
}

export interface LoyaltyCanjePayload {
  puntos: number;
  // Serie-Folio de la venta en Kore (ej. "A0-260605320", 2026-10-27) — reemplaza la serie suelta:
  // el backend consulta la venta real en Kore y topa los puntos a canjear a su total, mismo
  // blindaje que ya tiene la acumulación.
  serieFolio: string;
}

export interface LoyaltyAjustePayload {
  // Opcional — solo se manda cuando el motivo elegido NO tiene `puntosFijos` configurado (modo
  // manual). Si el motivo tiene `puntosFijos`, el backend lo aplica directo e ignora este campo.
  puntos?: number;
  reasonId: number;
  justificacion: string;
}

export interface LoyaltyMovimientoResult {
  movimiento: LoyaltyMovimiento;
  // Fila separada del bono de promoción (2026-10-27, pedido explícito del usuario) — solo viene en
  // registrarAcumulacion cuando hay una promoción vigente; null/undefined en canjes, ajustes, y
  // acumulaciones sin promoción (comportamiento idéntico a hoy).
  movimientoPromocion?: LoyaltyMovimiento | null;
  saldoPuntos: number;
}

// ── Pago de comisiones (2026-12-03, pedido explícito del usuario, loyalty:comisiones) ──────────
// 2% bonificación de puntos + 8% comisión en efectivo sobre el subtotal de una venta real en
// Kore, buscada por Serie-Folio independiente de la tarjeta (el cajero ya conoce ambos datos).

export interface LoyaltyComisionesPreview {
  /** Serie-Folio normalizado (ej. "A0-260605320"), tal cual lo guarda referenciaExterna. */
  serieFolio: string;
  /** Antes de impuesto — misma base que usa ACUMULACION, nunca `total`. */
  subtotal: number;
  total: number | null;
  /** 2% del subtotal — se acreditará como puntos a la tarjeta. */
  bonificacionPuntos: number;
  /** 8% del subtotal — se entrega en efectivo al cliente, nunca toca el saldo de puntos. */
  efectivo: number;
  /** Nombre de la sucursal resuelta por la serie (ej. "TYC HIDALGO") — mismo mecanismo que
   *  ACUMULACION, nunca elegido a mano. Alimenta "GASTO CON CARGO A" del comprobante impreso. */
  centroCostoNombre: string;
  /** Si Kore ya acreditó puntos sobre esta venta, se retirarán al confirmar el pago (2026-12-24,
   *  pedido explícito del usuario) — null si Kore nunca acreditó nada sobre este folio. */
  puntosARetirar: number | null;
}

export interface LoyaltyPagoComisionesPayload {
  serieFolio: string;
  /** Opción elegida por el cajero (2026-12-24, pedido explícito del usuario): 'A' = los % hoy
   *  configurados como default (históricamente 8% efectivo / 2% puntos), 'B' = la mitad
   *  (históricamente 4%/1%) — ambos % son configurables en Configuración de Tuberos, nunca un
   *  valor intermedio. */
  opcionBonificacion: 'A' | 'B';
  /** Obligatoria (mínimo 5 caracteres) — único rastro de auditoría del pago en efectivo, que no
   *  tiene ningún otro mecanismo de conciliación en el sistema todavía. */
  justificacionEfectivo: string;
  /** Input manual (2026-12-03) — todavía no hay vendedor/agente asociado a un cliente en el
   *  sistema; se imprime tal cual en el comprobante. */
  agente?: string | null;
  /** "Recibe" (2026-12-03, pedido explícito del usuario) — el modal lo precarga (nombre de
   *  tarjeta o default configurado) pero es editable; se guarda tal cual se confirmó (snapshot,
   *  ver LoyaltyPointsLedger.js). "Elaboró"/"Autoriza" YA NO viajan acá — el backend los resuelve
   *  100% desde Configuración de Tuberos, nunca se aceptan del cliente. */
  recibe?: string | null;
}

export interface LoyaltyPagoComisionesResult {
  /** Null si el % de puntos redondeó a $0 (venta demasiado pequeña) — mismo criterio que ACUMULACION. */
  movimientoPuntos: LoyaltyMovimiento | null;
  movimientoEfectivo: LoyaltyMovimiento;
  /** Retiro de los puntos que Kore ya haya acreditado sobre esta venta (2026-12-24, pedido
   *  explícito del usuario) — null si Kore nunca acreditó nada sobre este folio. */
  movimientoRetiroPuntos: LoyaltyMovimiento | null;
  /** Cuántos puntos se pudieron retirar realmente (puede ser menor al remanente de Kore si el
   *  cliente ya había gastado parte — nunca bloquea el pago, ver remanentePuntosNoRecuperado). */
  puntosRetirados: number;
  /** > 0 solo si el saldo no alcanzó para cubrir todo lo que Kore había acreditado. */
  remanentePuntosNoRecuperado: number;
  saldoPuntos: number;
}

/** Datos configurables del comprobante PDF (2026-12-03, pedido explícito del usuario) — vía
 *  GlobalConfig sección 'lealtad' (ver loyalty-config.service.js). Siempre strings, nunca null:
 *  '' significa "nunca configurado todavía" (D11 — nunca se inventa un default). `elabora`/
 *  `autoriza` ya NO son overridables por operación (viven solo acá, resueltos server-side). */
export interface LoyaltyComprobanteComisionesConfig {
  rfc: string;
  telefono: string;
  fax: string;
  correo: string;
  elabora: string;
  autoriza: string;
}

/** Bonificación de Pago de comisiones (2026-12-24, pedido explícito del usuario: "hazlo
 *  completamente configurable") — Opción A/B de % efectivo+puntos, GlobalConfig sección
 *  'lealtad'. Siempre tiene valor (default histórico 8/2/4/1 si nunca se configuró, D11). */
export interface LoyaltyComisionBonificacionConfig {
  opcionAEfectivo: number;
  opcionAPuntos: number;
  opcionBEfectivo: number;
  opcionBPuntos: number;
}

// ── PR7: Config UI (tier %, reasons CRUD, sucursal flags) ───────────────────

export interface LoyaltyGuardarPorcentajesPayload {
  Bronce?: number;
  Plata?: number;
  Oro?: number;
}

/** Límite mensual de consultas CON CÓDIGO en la consulta pública (2026-11-09, pedido explícito del
 *  usuario) — clave `CONSULTA_CODIGO_MAX_MES` en GlobalConfig sección 'lealtad'. `max: null` = sin
 *  límite. */
export interface LoyaltyConsultaCodigoMaxMesConfig {
  max: number | null;
}

/** Límite de consultas SIN código (2026-11-20, pedido explícito del usuario) — vistas extra
 *  dentro de la sesión corta que abre `confirmarCodigoConsulta` (ver
 *  loyalty-config.service.js#obtenerSesionConsultaUsosMax), clave `SESION_CONSULTA_USOS_MAX` en
 *  GlobalConfig sección 'lealtad'. A diferencia de `LoyaltyConsultaCodigoMaxMesConfig`, acá `max`
 *  NUNCA es null: el backend siempre devuelve un entero real (default 3 si nunca se configuró, 0
 *  deshabilita las vistas extra de verdad — nunca "sin límite"). */
export interface LoyaltySesionConsultaUsosMaxConfig {
  max: number;
}

/** Backoff de regeneración del código OTP de la consulta pública (2026-12-02, pedido explícito del
 *  usuario, hecho configurable el mismo día) — claves BACKOFF_REGENERACION_* en GlobalConfig
 *  sección 'lealtad', ver loyalty-config.service.js#obtenerBackoffRegeneracionConfig. Los 5 campos
 *  SIEMPRE viajan juntos (sin secretos, sin patch parcial — a diferencia de OtpWhatsapp). */
export interface LoyaltyBackoffRegeneracionConfig {
  /** Segundos de espera antes de la 2da solicitud consecutiva. */
  paso2Seg: number;
  /** Segundos de espera antes de la 3ra. */
  paso3Seg: number;
  /** Segundos de espera antes de la 4ta. */
  paso4Seg: number;
  /** Segundos de espera antes de la 5ta en adelante (tope, no sigue creciendo). */
  paso5Seg: number;
  /** Horas sin ninguna solicitud tras las cuales la racha se cuenta de nuevo desde 0. */
  resetHoras: number;
}

/** Vigencia del código de autorización de canje con Kore (2026-11-13, pedido explícito del
 *  usuario) — clave `CANJE_CODIGO_VIGENCIA_MIN` en GlobalConfig sección 'lealtad', ver
 *  loyalty-config.service.js#obtenerCanjeCodigoVigenciaMin. A diferencia de
 *  `LoyaltyConsultaCodigoMaxMesConfig`, acá `minutos` NUNCA es null —
 *  0/vacío no tiene significado especial, el backend siempre devuelve un entero positivo real
 *  (default 5 si nunca se configuró). */
export interface LoyaltyCanjeCodigoVigenciaConfig {
  minutos: number;
}

/** Permitir saldo negativo en canje de puntos en venta (2026-11-20, PROVISIONAL, pedido explícito
 *  del usuario) — clave `PERMITIR_SALDO_NEGATIVO_CANJE` en GlobalConfig sección 'lealtad', ver
 *  loyalty-config.service.js#obtenerPermitirSaldoNegativoCanje. Default `false` (bloquea saldo
 *  negativo, comportamiento de siempre) si nunca se configuró. Consumida por
 *  loyalty-kore-venta.service.js#_procesarUnAbonoNuevo — fuera de alcance de
 *  loyalty-ledger.service.js (canje/ajuste manual de staff), que sigue bloqueando siempre. */
export interface LoyaltyPermitirSaldoNegativoCanjeConfig {
  habilitado: boolean;
}

/** Modo de envío del código OTP de la consulta pública/canje (2026-11-23, pedido explícito del
 *  usuario) — clave `OTP_ENVIO_MODO` en GlobalConfig sección 'lealtad'. `'simulado'` sigue
 *  devolviendo `codigoDev` sin mandar WhatsApp real (comportamiento de siempre); `'real'` usa el
 *  proveedor configurado abajo. Default `'simulado'` si nunca se configuró. */
export interface LoyaltyOtpEnvioModoConfig {
  modo: 'simulado' | 'real';
}

/** Proveedor de envío del código OTP (2026-11-23) — clave `OTP_ENVIO_PROVEEDOR` en GlobalConfig
 *  sección 'lealtad'. String libre (hoy solo `'whatsapp'` tiene credenciales reales configurables,
 *  ver `LoyaltyOtpWhatsappConfig` abajo) — default `'whatsapp'` si nunca se configuró. */
export interface LoyaltyOtpEnvioProveedorConfig {
  proveedor: string;
}

/** Credenciales de WhatsApp Business para el envío real del código OTP (2026-11-23) — 7 claves
 *  SEPARADAS en GlobalConfig sección 'lealtad' (`OTP_WHATSAPP_PHONE_NUMBER_ID`/`_WABA_ID`/`_TOKEN`/
 *  `_APP_SECRET`/`_TEMPLATE_NOMBRE`/`_TEMPLATE_IDIOMA`/`_WEBHOOK_VERIFY_TOKEN`), expuestas acá como
 *  un solo objeto porque el backend las lee/escribe juntas (ver loyalty-config.service.js).
 *  `token`/`appSecret`/`webhookVerifyToken` SIEMPRE vienen enmascarados (`'••••••••'`) si hay un
 *  valor real guardado, o `null` si nunca se configuraron — no existe forma de leer el valor real
 *  de vuelta, ni un endpoint de "revelar" para este grupo (a diferencia del secreto genérico de
 *  Configuraciones Globales). `webhookVerifyToken` (2026-11-30) es el valor que Numo elige para el
 *  handshake `GET` del webhook de estado de entrega de Meta — ver loyalty-whatsapp-webhook.routes.js. */
export interface LoyaltyOtpWhatsappConfig {
  phoneNumberId: string | null;
  wabaId: string | null;
  token: string | null;
  appSecret: string | null;
  templateNombre: string;
  templateIdioma: string;
  webhookVerifyToken: string | null;
}

/** PUT /loyalty/config/otp-whatsapp — true partial patch: el backend solo persiste las claves
 *  presentes en el body (nunca `undefined`); las omitidas quedan intactas. El frontend NUNCA debe
 *  mandar el placeholder enmascarado `'••••••••'` de `token`/`appSecret`/`webhookVerifyToken` como
 *  si fuera un valor nuevo — eso corrompería el secreto real guardado (ver guardarOtpWhatsapp() en
 *  lealtad-config.component.ts). */
export interface LoyaltyGuardarOtpWhatsappPayload {
  phoneNumberId?: string;
  wabaId?: string;
  token?: string;
  appSecret?: string;
  templateNombre?: string;
  templateIdioma?: string;
  webhookVerifyToken?: string;
}

export interface LoyaltyCrearReasonPayload {
  clave: string;
  nombre: string;
  /** Requerida (columna NOT NULL, split 2026-11-03) — el formulario nunca la expone: cada sección
   *  de lealtad-config.component.ts la manda fija según en cuál está parado el usuario. */
  categoria: LoyaltyAdjustmentReasonCategoria;
  /** Vacío/null = motivo manual. Con valor (puede ser negativo): aplica ese valor exacto. */
  puntosFijos?: number | null;
}

export interface LoyaltyEditarReasonPayload {
  nombre?: string;
  activo?: boolean;
  /** `null` quita el valor fijo y vuelve el motivo manual (PATCH únicamente). */
  puntosFijos?: number | null;
  /** Soportado por el backend por completitud del contrato CRUD, pero el frontend nunca la manda
   *  (editar un motivo no lo mueve de sección). */
  categoria?: LoyaltyAdjustmentReasonCategoria;
}

// ── Catálogo de Promociones (ej. "Buen Fin") — % de bono que se suma
// automáticamente al % del nivel al registrar una ACUMULACION dentro del
// periodo vigente (fechaInicio/fechaFin, 'YYYY-MM-DD'). Esto ya pasa solo en
// el backend — el frontend solo necesita el CRUD de administración acá.
export interface LoyaltyPromotion {
  id: number;
  nombre: string;
  fechaInicio: string;
  fechaFin: string;
  porcentajeBono: number;
  activa: boolean;
}

export interface LoyaltyCrearPromocionPayload {
  nombre: string;
  fechaInicio: string;
  fechaFin: string;
  porcentajeBono: number;
}

export interface LoyaltyEditarPromocionPayload {
  nombre?: string;
  fechaInicio?: string;
  fechaFin?: string;
  porcentajeBono?: number;
  activa?: boolean;
}

export interface LoyaltyActualizarSucursalPayload {
  participaLealtad?: boolean;
  permiteCanjeLealtad?: boolean;
}

// ── Catálogos Kore configurables (2026-10-26) — "Conceptos" (tipos de venta) y "Formas de
// pago" que Kore expone (GET /loyalty/config/conceptos-kore, /formas-pago-kore). `acumulaPuntos`
// (y `esPuntos` para formas de pago) es una decisión 100% de Numo, manual — los campos `kore*Hint`
// son solo una copia informativa de lo que Kore reporta (AcumulaPuntosTuberos/EsPuntos), nunca
// autoritativa (el entorno de Kore puede desincronizarse de producción, ya visto en la práctica).
export interface LoyaltyKoreConcepto {
  id: number;
  koreId: string;
  nombre: string;
  abreviatura: string;
  tipo: string;
  acumulaPuntos: boolean;
  activo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface LoyaltyKoreFormaPago {
  id: number;
  koreId: string;
  nombre: string;
  acumulaPuntos: boolean;
  esPuntos: boolean;
  koreAcumulaPuntosHint: boolean | null;
  koreEsPuntosHint: boolean | null;
  activo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface LoyaltySyncKoreResult {
  nuevos: number;
  actualizados: number;
  desactivados: number;
}

/** Catálogo de niveles gestionado por Kore (2026-11-06) — a diferencia de LoyaltyKoreConcepto/
 *  LoyaltyKoreFormaPago, `porcentaje` SÍ es autoritativo de Kore (nunca lo configura Numo).
 *  `esInicial` es el ÚNICO campo editable desde Numo (qué nivel le toca a una tarjeta nueva).
 *  `koreId: null` = fila transicional de bootstrap, todavía sin adoptar por un sync/webhook real. */
export interface LoyaltyKoreNivel {
  id: number;
  koreId: string | null;
  nombre: string;
  porcentaje: number | null;
  /** Hex real de Kore (ej. "#E6DF0A", 2026-11-17) tal cual viene, sin validar formato. `null` si
   *  Kore todavía no lo manda para ese nivel — los chips de nivel deben caer a un fallback neutro. */
  color: string | null;
  esInicial: boolean;
  activo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

// ── Ventas de Kore que fallaron al procesar (webhook de venta, loyalty:config) ────────────────
// El webhook de acumulación/canje de puntos (ver architecture_lealtad_kore_webhook_acumulacion)
// registra acá cualquier venta que no pudo procesar (ej. concepto/forma de pago de Kore sin
// configurar en el catálogo local) en vez de perderla en silencio — ver
// numo-backend/src/shared/models/postgres/LoyaltyKoreVentaFallida.js. Resolver NO reprocesa nada
// automático: es un ack manual de que la causa raíz ya se corrigió y Kore va a reenviar el mismo
// serieFolio (idempotente).
export interface LoyaltyKoreVentaFallida {
  id: number;
  serieFolio: string;
  // JSON.stringify del body crudo recibido de Kore — se muestra pre-formateado/colapsable, nunca
  // se parsea a una tabla (ver nota del endpoint).
  payloadRecibido: string;
  motivo: string;
  // Veces que llegó el mismo serieFolio sin resolverse — se incrementa en la misma fila, no crea
  // filas nuevas hasta que se marca resuelto.
  intentos: number;
  resuelto: boolean;
  resueltoPorUserId: string | null;
  resueltoPorNombre: string | null;
  resueltoEn: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Reversiones de puntos por retiro de venta de Kore CON depósito bancario relacionado ───────
// Bandeja de SOLO LECTURA (auditoría) — a diferencia de LoyaltyKoreVentaFallida de arriba, acá no
// hay nada que "resolver": el backend (numo-backend/src/loyalty/domains/ledger/
// loyalty-kore-venta.routes.js + .service.js, GET /loyalty/kore/ventas-retiradas-con-deposito)
// ya filtra solo las reversiones de puntos (por retiro de venta en Kore) que SÍ estaban
// relacionadas con un depósito bancario real — si no había relación con depósito, esas
// reversiones ni siquiera llegan acá. Es pura visibilidad para que el equipo de Bancos las mire
// del otro lado si hace falta.
export interface LoyaltyKoreVentaRetiroConDeposito {
  cardId: string | null; // UUID de LoyaltyCard (ver LoyaltyCard.js), no numérico
  telefono: string | null;
  nombre: string | null;
  serieFolio: string;
  serieFolioRetiro: string; // identificador propio del aviso de retiro de Kore (soporta parciales)
  puntosRevertidos: string; // DECIMAL de Sequelize serializado como string (ej. "-50.00")
  fecha: string;
  collectionRequestId: string; // ObjectId de Mongo (CollectionRequest._id)
  bankMovementId: string; // ObjectId de Mongo (BankMovement)
}

// ── Auditoría de eventos OTP (2026-11-13, pedido explícito del usuario) ───────────────────────
// numo-backend/src/shared/models/postgres/LoyaltySecurityEvent.js — tabla append-only, hasta ahora
// solo se escribía. `tipo` distingue el flujo de origen: los primeros 4 son de la consulta pública
// (loyalty-recovery.service.js), los últimos 2 del canje de puntos con Kore
// (loyalty-kore-canje.service.js). El código OTP en sí NUNCA viaja acá — decisión de seguridad a
// propósito (ver loyalty-security-event.service.js), solo quién/cuándo/resultado/motivo.
export type LoyaltySecurityEventTipo =
  | 'solicitud_codigo' | 'confirmacion_codigo' | 'ver_consulta' | 'guardar_email'
  | 'solicitud_codigo_canje' | 'confirmacion_codigo_canje';

export interface LoyaltySecurityEvent {
  id: number;
  telefono: string | null;
  tipo: LoyaltySecurityEventTipo;
  resultado: 'exito' | 'fallo';
  // Null cuando resultado==='exito'. Ver LoyaltySecurityEvent.js para los valores posibles en fallo.
  motivo: string | null;
  ip: string | null;
  createdAt: string;
  // Webhook de estado de entrega de Meta (2026-11-30) — null salvo en solicitud_codigo/
  // solicitud_codigo_canje con wamid y envío real (ver loyalty-security-event.service.js#_conEstadoEntrega).
  // Opcionales (no solo `| null`) para no romper fixtures/literales ya existentes del tipo.
  estadoEntrega?: string | null;
  codigoErrorEntrega?: string | null;
}

// Todos los filtros son opcionales — ApiService.get() ya descarta claves null/undefined/''.
export interface LoyaltySecurityEventFilter {
  telefono?: string;
  tipo?: LoyaltySecurityEventTipo | '';
  resultado?: 'exito' | 'fallo' | '';
  desde?: string; // ISO 8601 (yyyy-MM-dd alcanza, el backend hace new Date(valor))
  hasta?: string;
  limit?: number;
  offset?: number;
}

export interface LoyaltySecurityEventListResult {
  total: number;
  eventos: LoyaltySecurityEvent[];
}

// ── Auditoría de pagos Kore /venta y /ventas (2026-11-17, pedido explícito del usuario) ───────
// numo-backend/src/shared/models/postgres/LoyaltyKoreVentaLog.js — tabla append-only, registra
// CADA request real que Kore manda a estos 2 endpoints, con su resultado. `payload` es el body
// crudo tal cual lo mandó Kore (distinto shape según `endpoint`: objeto único para 'venta', array
// `ventas` para 'ventas').
export interface LoyaltyKoreVentaLog {
  id: number;
  endpoint: 'venta' | 'ventas';
  payload: Record<string, unknown>;
  resultado: 'exito' | 'error';
  // Null cuando resultado==='exito'. En error: err.message de procesarVentaKore/procesarLoteVentasKore.
  detalle: string | null;
  createdAt: string;
}

// Todos los filtros son opcionales — ApiService.get() ya descarta claves null/undefined/''.
export interface LoyaltyKoreVentaLogFilter {
  resultado?: 'exito' | 'error' | '';
  endpoint?: 'venta' | 'ventas' | '';
  desde?: string;
  hasta?: string;
  limit?: number;
  offset?: number;
  serieFolio?: string;
  telefono?: string;
  puntosAbonados?: string;
}

export interface LoyaltyKoreVentaLogListResult {
  total: number;
  logs: LoyaltyKoreVentaLog[];
}

// ── Auditoría del webhook de congelamiento por inactividad de Kore (2026-12-22, Opción C de la
// investigación cerrada con el usuario) — combina, SIN migración ni modelo nuevo, lo que
// `desactivacion_tarjeta` (LoyaltyCardAuditLog) y `cancelacion_puntos` (LoyaltyPointsLedger) ya
// persisten. `tipoEvento` distingue el origen de cada fila combinada — el resto de los campos
// varía según ese origen (ver loyalty-kore-congelamiento-auditoria.service.js en el backend).
export interface LoyaltyCongelamientoKoreEvento {
  tipoEvento: 'desactivacion_tarjeta' | 'cancelacion_puntos';
  cardId: string;
  // Teléfono/nombre de la tarjeta asociada (2026-12-22, pedido explícito del usuario: la columna
  // "Tarjeta" mostraba el UUID crudo) — vienen de un join de solo lectura, null si por lo que sea
  // la tarjeta ya no existe (no debería pasar, cardId no es borrable, pero no se asume).
  telefono: string | null;
  nombreCliente: string | null;
  fecha: string;
  usuarioId: string | null;
  usuarioNombre: string | null;
  // Solo 'desactivacion_tarjeta' — { activa: { antes: true, despues: false } }.
  cambios?: Record<string, { antes: unknown; despues: unknown }>;
  // Solo 'cancelacion_puntos'.
  puntos?: string;
  saldoResultante?: string;
  justificacion?: string | null;
  referenciaExterna?: string | null;
}

// Todos los filtros son opcionales — ApiService.get() ya descarta claves null/undefined/''.
export interface LoyaltyCongelamientoKoreFilter {
  desde?: string;
  hasta?: string;
  limit?: number;
  offset?: number;
  // Buscador (2026-12-22, pedido explícito del usuario) — mismo criterio que LoyaltyCardListFilter:
  // prefijo de teléfono O coincidencia parcial de nombre, resuelto por el backend contra la
  // tarjeta asociada.
  search?: string;
}

export interface LoyaltyCongelamientoKoreListResult {
  total: number;
  eventos: LoyaltyCongelamientoKoreEvento[];
}

// ── PR7: Public lookup (POST /api/loyalty/public/consulta, D8: never recent
// activity in the response — spec loyalty-public-lookup "Minimal Response
// Payload", confirmed with the user 2026-10-15) ─────────────────────────────

/** Una fila del historial de la consulta pública (2026-11-03, pedido explícito del usuario) —
 *  payload recortado a propósito (D6-D8, mismo threat model que el resto de este endpoint
 *  anónimo): NUNCA reasonId/usuarioId/justificacion/referenciaExterna ni otro campo interno. Ver
 *  loyalty-ledger.service.js#listarMovimientosPublicos. */
export interface LoyaltyConsultaMovimientoPublico {
  fecha: string;
  /** Etiqueta amigable ya resuelta por el backend: "Acumulación de puntos" | "Canje" | "Ajuste" |
   *  "Bonificación" | "Migración" — nunca el enum crudo (tipo). */
  tipoLabel: string;
  puntos: number;
  saldoAnterior: number;
  saldoActual: number;
}

export interface LoyaltyConsultaPublicaResult {
  nombre: string;
  nivel: LoyaltyNivel;
  saldoPuntos: number;
  /** Últimos movimientos de la tarjeta (2026-11-03), orden descendente por fecha. */
  movimientos: LoyaltyConsultaMovimientoPublico[];
  /** Sesión de consulta (2026-11-09) — solo presentes en la respuesta de confirmarCodigoConsulta
   *  (el paso con código), nunca en la de consultaPublica (NIP, legado). Token en texto plano,
   *  UNA sola vez: persistirlo en localStorage (clave única, un solo teléfono activo a la vez),
   *  nunca loguearlo. */
  token?: string;
  /** Vistas restantes sin pedir un código nuevo (arranca en 3, ver verConsultaSesion). */
  usosRestantes?: number;
  /** Correo de contacto ya registrado en una sesión anterior (2026-11-09), si existe — el frontend
   *  lo usa para mostrar el campo ya bloqueado/opaco desde el primer vistazo. `undefined` en la
   *  respuesta legada de consultaPublica (NIP). */
  emailContacto?: string | null;
  /** Fecha de nacimiento certificada por el propio cliente (2026-11-23), "YYYY-MM-DD" — mismo
   *  criterio que emailContacto: el frontend la usa para mostrar el campo ya bloqueado/opaco
   *  desde el primer vistazo. `undefined` en la respuesta legada de consultaPublica (NIP). */
  fechaNacimientoCliente?: string | null;
  /** true si el cliente ya tiene una foto guardada (2026-11-23) — NUNCA el link de Drive en este
   *  endpoint anónimo, solo un booleano para bloquear el campo. `undefined` en la respuesta
   *  legada de consultaPublica (NIP). */
  tieneFoto?: boolean;
  /** Posición del nivel dentro del catálogo ACTIVO de Kore (2026-12-02, pedido explícito del
   *  usuario), ordenado por `porcentaje` ascendente — 1-based, 1 = el de menor porcentaje. Ver
   *  tierRank en lealtad-consulta.component.ts: reemplaza comparar `nivel` a texto plano
   *  (`=== 'Oro'`/`'Plata'`), que se rompía en silencio apenas Kore renombraba o agregaba un nivel
   *  (Kore es dueño del catálogo). `undefined` cuando el nivel no existe entre los activos (tarjeta
   *  con un nivel desactivado/huérfano) — nunca a medias con uno de los dos campos presente. */
  nivelRango?: number;
  /** Cantidad de niveles activos en el catálogo — junto con nivelRango, define cuántas estrellas
   *  (de las 3 que muestra la UI hoy) corresponden: ver tierRank. */
  nivelTotal?: number;
}

// ── Código de verificación para la consulta pública (POST
// /api/loyalty/public/recuperacion/solicitar + /consulta/confirmar, mismo
// router público/anónimo que /consulta). El flujo "recuperar NIP" que
// originalmente consumía este paso 1 se eliminó 2026-10-26 — ver
// LoyaltyConsultaPublicaResult para la respuesta del paso 2. ─────────────────

export interface LoyaltySolicitarCodigoResult {
  mensaje: string;
  /** SIMULACIÓN TEMPORAL — solo presente fuera de producción, mientras no haya
   *  un proveedor de mensajería real conectado (ver loyalty-recovery.service.js). */
  codigoDev?: string;
  /** Backoff incremental al regenerar el código (2026-12-02) — presente SOLO cuando la solicitud
   *  quedó bloqueada (no se generó ningún código nuevo). Decisión explícita del usuario: a
   *  diferencia del resto de este endpoint, este campo SÍ revela que el teléfono existe (ver
   *  loyalty-recovery.service.js#solicitarCodigo). */
  esperaSegundos?: number;
}

// ── Sesión de consulta post-código (2026-11-09) — "ver de nuevo" el saldo sin pedir un código
// nuevo (hasta 3 veces) y dejar un correo de contacto futuro. Mismo router público/anónimo,
// ambos requieren el token emitido por confirmarCodigoConsulta. ──────────────────────────────

/** POST /api/loyalty/public/consulta/ver — misma forma que LoyaltyConsultaPublicaResult, siempre
 *  con usosRestantes y emailContacto (nunca undefined acá, a diferencia de la respuesta del
 *  código, que los deja opcionales porque esa misma interfaz la comparte consultaPublica/NIP). */
export interface LoyaltyVerConsultaSesionResult {
  nombre: string;
  nivel: LoyaltyNivel;
  saldoPuntos: number;
  movimientos: LoyaltyConsultaMovimientoPublico[];
  usosRestantes: number;
  emailContacto: string | null;
  /** Fecha de nacimiento certificada por el cliente (2026-11-23) — ver LoyaltyConsultaPublicaResult. */
  fechaNacimientoCliente: string | null;
  /** true si el cliente ya tiene una foto guardada (2026-11-23) — nunca el link de Drive acá. */
  tieneFoto: boolean;
  /** Ver LoyaltyConsultaPublicaResult — mismo criterio, opcional acá también (el nivel puede no
   *  existir entre los activos). */
  nivelRango?: number;
  nivelTotal?: number;
}

/** POST /api/loyalty/public/consulta/email — sin flujo de verificación del correo, solo
 *  confirmación de que se guardó (o el mismo error genérico de sesión, o uno propio de formato
 *  inválido — ver LOYALTY_EMAIL_INVALIDO en loyalty-recovery.service.js). Devuelve el correo ya
 *  guardado (2026-11-09) para que el frontend lo refleje sin volver a pedir nada. */
export interface LoyaltyGuardarEmailConsultaResult {
  mensaje: string;
  emailContacto: string;
}

/** POST /api/loyalty/public/consulta/fecha-nacimiento (2026-11-23) — mismo criterio que
 *  LoyaltyGuardarEmailConsultaResult: sin flujo de verificación adicional, solo validación de
 *  formato/rango (ver LOYALTY_FECHA_NACIMIENTO_INVALIDA en loyalty-recovery.service.js). */
export interface LoyaltyGuardarFechaNacimientoConsultaResult {
  mensaje: string;
  fechaNacimientoCliente: string;
}

/** POST /api/loyalty/public/consulta/foto (2026-11-23, multipart) — payload mínimo a propósito
 *  (D6-D8): nunca el link de Drive de la foto recién subida, el frontend ya tiene su propio
 *  preview local del archivo elegido. Ver LOYALTY_FOTO_INVALIDA en loyalty-recovery.service.js. */
export interface LoyaltyGuardarFotoConsultaResult {
  mensaje: string;
}

// ── Migración de clientes legados ("Club Tuberos") — POST
// /api/loyalty/import/concentrado (loyalty:importar, admin-only). SOLO lectura:
// cruza clientes.csv x puntos.pdf y devuelve un reporte de revisión, sin tocar
// la base de datos. Aplicar la migración queda fuera de alcance (ver
// numo-backend/src/loyalty/domains/import/loyalty-import.service.js).
export interface LoyaltyImportResumen {
  totalClientes: number;
  totalConSaldo: number;
  totalSinSaldo: number;
  totalHuerfanosEnPuntos: number;
  totalDuplicadosEnClientes: number;
  totalPosiblesPrueba: number;
  totalNivelPorDefault: number;
  totalSinContacto: number;
}

export interface LoyaltyImportFila {
  tarjetaNormalizada: string;
  tarjetaRawClientes: string | null;
  tarjetaRawPuntos: string | null;
  nombre: string;
  celular: string;
  telefono: string;
  /** Informativo — para contactar clientes que queden pendientes (sin teléfono). */
  correo: string;
  /** Celular si existe, si no Telefono — el dato que se usaría como identidad de tarjeta. */
  contacto: string;
  saldo: number;
  /** Controlado por reporteClientesPorVendedor.xlsx (2026-10-29, reemplaza a puntos.pdf): la
   *  sola presencia de la Tarjeta en ese reporte (cualquier saldo, incluido 0) determina
   *  `activa`, sobrescribiendo en cada corrida (a diferencia del resto de campos de
   *  enriquecimiento, que solo rellenan si están vacíos). */
  activaSugerida: boolean;
  categoriaOriginal: string | null;
  /** Bronce/Plata/Oro si Categoria matchea, Bronce por default si no (ver info 'nivel_asignado_por_default'). */
  nivelSugerido: LoyaltyNivel;
  advertencias: string[];
  info: string[];
}

export interface LoyaltyImportConcentrado {
  resumen: LoyaltyImportResumen;
  filas: LoyaltyImportFila[];
}

// ── Aplicar la migración (POST /api/loyalty/import/aplicar) ─────────────────
// Decisión de negocio 2026-10-19: clientes sin ningún teléfono ya no se
// descartan — quedan en loyalty_pending_enrollments (ver clientes-pendientes/).

export type LoyaltyImportCategoria =
  | 'ok'
  | 'pendiente_sin_telefono'
  | 'ya_migrada'
  | 'duplicado_bloqueante'
  | 'invalido_bloqueante'
  | 'conflicto_bloqueante'
  // Caso real 2026-10-19: dos Tarjetas legadas DISTINTAS comparten el MISMO teléfono — no lo
  // detecta 'duplicado_bloqueante' (agrupa por Tarjeta, no por teléfono). Sin esto, ambas
  // filas clasificaban 'ok' y la segunda reventaba el UNIQUE constraint recién al aplicar.
  | 'telefono_duplicado_bloqueante'
  // Descarte automático por duplicidad de teléfono (2026-10-29, pedido explícito del usuario):
  // dentro de un grupo de 'telefono_duplicado_bloqueante', cuando EXACTAMENTE UNA fila trae
  // saldo > 0, esa gana su clasificación normal y las demás (saldo 0) caen acá — nunca se
  // escriben, nunca generan un pendiente. Ver descartadosPorDuplicidad en LoyaltyImportAplicarResult.
  | 'descartado_duplicado_sin_puntos';

export interface LoyaltyImportFilaClasificada extends LoyaltyImportFila {
  categoria: LoyaltyImportCategoria;
  telefonoNormalizado: string | null;
}

export interface LoyaltyImportClasificacionResumen {
  ok: number;
  pendienteSinTelefono: number;
  yaMigrada: number;
  duplicadoBloqueante: number;
  invalidoBloqueante: number;
  conflictoBloqueante: number;
  telefonoDuplicadoBloqueante: number;
  descartadoDuplicadoSinPuntos: number;
}

export interface LoyaltyImportClasificacion {
  resumen: LoyaltyImportResumen;
  filas: LoyaltyImportFilaClasificada[];
  clasificacionResumen: LoyaltyImportClasificacionResumen;
}

export interface LoyaltyImportAplicarResult {
  clasificacionResumen: LoyaltyImportClasificacionResumen;
  creadas: Array<{ telefono: string; nip: string; mensaje: string }>;
  pendientesCreadas: number;
  omitidasYaMigradas: number;
  /** De las `omitidasYaMigradas`, cuántas tuvieron al menos un campo (tarjetaLegada o
   *  enriquecimiento) realmente completado en este re-import (2026-10-23, hallazgo de
   *  resiliencia: antes era un UPDATE ciego sin forma de saber si había tocado algo). */
  yaMigradaBackfillAplicado: number;
  /** Decisión de negocio 2026-10-19: las filas bloqueantes (duplicado/invalido/conflicto) ya NO
   *  abortan la corrida — simplemente quedan excluidas (ni se escriben ni cuentan como creadas).
   *  El admin las corrige en el Excel exportado (descargarBloqueantes()) y las re-sube vía
   *  POST /loyalty/import/correcciones (ver clasificarCorrecciones()/aplicarCorrecciones()). */
  excluidasBloqueantes: number;
  /** Filas descartadas automáticamente por duplicidad de teléfono (2026-10-29, pedido explícito
   *  del usuario): dentro de un grupo con un ganador claro (saldo > 0), las perdedoras (saldo 0)
   *  nunca se escriben ni generan un pendiente — se acumulan acá para que el admin las revise
   *  (ver botón "Descargar descartados por duplicidad" en importar-clientes.component.ts). */
  descartadosPorDuplicidad: Array<{
    nombre: string; telefono: string; tarjetaLegada: string | null; saldo: number; telefonoConflicto: string | null;
  }>;
  /** Decisión de negocio 2026-10-19: una fila que falla al escribir (ej. carrera de teléfono
   *  duplicado no detectada antes) NUNCA detiene el job — se registra acá y se sigue con las
   *  demás. Vacío en el camino feliz. */
  erroresFilas: Array<{ telefono: string | null; nombre: string; error: string }>;
}

// ── Correcciones (re-subida del Excel de filas bloqueantes ya corregidas a mano,
// POST /api/loyalty/import/correcciones) — flujo independiente del par clientes.csv/puntos.pdf.
// Sin `resumen` de tipo concentrado (ese concepto es específico del cruce de dos archivos
// fuente) — solo la clasificación de las filas del Excel de correcciones.
export interface LoyaltyImportCorreccionClasificacion {
  filas: LoyaltyImportFilaClasificada[];
  clasificacionResumen: LoyaltyImportClasificacionResumen;
}

/** POST /loyalty/import/aplicar?confirmar=true (2026-10-19) responde esto de inmediato —
 *  mismo criterio que NetpayUploadJobIniciado: migrar ~9,633 filas (cada una hashea un NIP
 *  con bcrypt) tarda ~22min y ya no cabe en una sola request/transacción, se parte en lotes
 *  de 200 filas (cada lote su propia transacción). El resultado final
 *  (LoyaltyImportAplicarResult) llega por socket — ver lealtadApplyDone$ en socket.service.ts. */
export interface LoyaltyImportAplicarJobIniciado {
  jobId: string;
  total: number;
  totalLotes: number;
}

// ── Registros pendientes de teléfono (GET /api/loyalty/import/pendientes,
// POST /api/loyalty/import/pendientes/:id/completar) ─────────────────────────

export interface LoyaltyPendingEnrollment {
  id: number;
  nombre: string;
  correo: string | null;
  tarjetaLegada: string | null;
  saldoLegado: number;
  nivelSugerido: LoyaltyNivel;
  // 'rechazado' (2026-10-19): el admin decidió que este cliente legado ya no se va a migrar.
  estado: 'pendiente' | 'completado' | 'rechazado';
  // 'sin_telefono': no traía Celular ni Telefono. 'telefono_duplicado' (2026-10-23): el teléfono
  // que trae choca con el de otra(s) fila(s) del mismo clientes.csv — ver grupoId.
  motivo: 'sin_telefono' | 'telefono_duplicado';
  // Solo para motivo='telefono_duplicado': el teléfono normalizado que comparten 2+ filas — agrupa
  // los registros en conflicto (ver LoyaltyPendingEnrollmentGrupo). null para 'sin_telefono'.
  grupoId: string | null;
  // Solo para motivo='telefono_duplicado': el teléfono que traía esta fila en el CSV (prellenado
  // como sugerencia al completar, pero en conflicto con otra fila del mismo grupoId).
  telefonoCandidato: string | null;
  cardIdResultante?: string | null; // UUID (2026-10-29) — ver LoyaltyCard.id.
  resueltoPorNombre?: string | null;
  resueltoAt?: string | null;
  createdAt?: string;
}

/** Un grupo de 1+ `LoyaltyPendingEnrollment` que comparten `grupoId` (mismo teléfono en
 *  conflicto) — las filas de motivo 'sin_telefono' (grupoId null) siempre vienen en su propio
 *  grupo de 1. Ver listarPendientes() en loyalty-import-apply.service.js. */
export interface LoyaltyPendingEnrollmentGrupo {
  grupoId: string | null;
  saldoMax: number;
  items: LoyaltyPendingEnrollment[];
}

export interface LoyaltyPendingEnrollmentListResult {
  total: number;
  totalRegistros: number;
  page: number;
  limit: number;
  pages: number;
  grupos: LoyaltyPendingEnrollmentGrupo[];
}

export interface LoyaltyCompletarPendienteResult {
  card: LoyaltyCard;
  nip: string;
}

// ── Match de clientes contra Kore (POST /api/loyalty/import/kore-match, loyalty:importar,
// 2026-10-22) — cruza LoyaltyCard.tarjetaLegada contra el monedero del catálogo de clientes de
// Kore para obtener su id interno (koreClienteId/koreMonedero). Idempotente: se puede re-correr
// cuantas veces haga falta (ej. tras cargar más clientes en Kore). Ver
// numo-backend/src/loyalty/domains/kore-match/loyalty-kore-match.service.js#correrMatchKore.

/** Tarjeta de Lealtad con tarjetaLegada que no matcheó ningún monedero de Kore. */
export interface LoyaltyKoreMatchSinMatchEnKore {
  cardId: string; // UUID (2026-10-29) — ver LoyaltyCard.id.
  telefono: string;
  nombre: string;
  nivel: string;
  tarjetaLegada: string;
}

/** Cliente de Kore con monedero que no matcheó ninguna tarjetaLegada de Lealtad. */
export interface LoyaltyKoreMatchSinMatchEnLealtad {
  koreClienteId: number;
  nombre: string;
  razonSocial: string;
  monedero: string;
}

/** Dos clientes de Kore DISTINTOS comparten el mismo monedero normalizado (dato externo sucio) —
 *  el primero en el orden de obtenerClientesConMonedero() gana, este queda sin aplicar. */
export interface LoyaltyKoreMatchMonederoDuplicado {
  koreClienteId: number;
  nombre: string;
  razonSocial: string;
  monedero: string;
}

/** Tarjeta que matcheó pero falló al escribir koreClienteId/koreMonedero (ej. error transitorio
 *  de DB) — nunca detiene el resto de la corrida. */
export interface LoyaltyKoreMatchErrorActualizacion {
  cardId: string; // UUID (2026-10-29) — ver LoyaltyCard.id.
  telefono: string | null;
  error: string;
}

/** Detalle de UNA tarjeta matcheada — monedero legado (tarjetaLegada) + monedero Kore, usado
 *  para generar el Excel automático al terminar el job (ver importar-clientes.component.ts). A
 *  diferencia de las otras listas de LoyaltyKoreMatchResult, esta NUNCA viene truncada. */
export interface LoyaltyKoreMatchDetalle {
  telefono: string;
  nombre: string;
  nivel: string;
  tarjetaLegada: string;
  koreClienteId: string;
  koreMonedero: string;
}

/** Resultado final de correrMatchKore() — las 4 listas de error vienen truncadas a 100 items, los
 *  contadores *Count siempre son el total real (ver MAX_EJEMPLOS_SIN_MATCH en el backend).
 *  `matcheadosDetalle` y `sinMatchEnKoreDetalle` son la excepción: siempre vienen completos (ambos
 *  alimentan las 2 pestañas del Excel automático, ver importar-clientes.component.ts). */
export interface LoyaltyKoreMatchResult {
  totalKore: number;
  totalCardsConTarjetaLegada: number;
  matcheados: number;
  matcheadosDetalle: LoyaltyKoreMatchDetalle[];
  sinMatchEnKoreCount: number;
  sinMatchEnKore: LoyaltyKoreMatchSinMatchEnKore[];
  /** Mismo contenido que `sinMatchEnKore` pero SIN truncar — pestaña "Sin match en Kore" del Excel. */
  sinMatchEnKoreDetalle: LoyaltyKoreMatchSinMatchEnKore[];
  sinMatchEnLealtadCount: number;
  sinMatchEnLealtad: LoyaltyKoreMatchSinMatchEnLealtad[];
  monederosDuplicadosEnKoreCount: number;
  monederosDuplicadosEnKore: LoyaltyKoreMatchMonederoDuplicado[];
  erroresActualizacionCount: number;
  erroresActualizacion: LoyaltyKoreMatchErrorActualizacion[];
}

/** POST /loyalty/import/kore-match responde 202 con esto de inmediato — a diferencia de
 *  aplicarImportacion() no trae total/totalLotes (el backend no particiona esta corrida en
 *  lotes/transacciones, ver docstring de loyalty-kore-match.service.js). El progreso/resultado
 *  final llegan por socket (lealtadKoreMatchProgress$/Done$/Error$ en socket.service.ts). */
export interface LoyaltyKoreMatchJobIniciado {
  jobId: string;
}

/** GET /loyalty/import/kore-match-job/:jobId — fallback de recuperación (2026-10-23, hallazgo de
 *  resiliencia: antes el backend ya lo exponía pero el frontend nunca lo consumía). Se usa para
 *  reintentar la descarga del Excel sin tener que re-correr el match completo contra Kore, incluso
 *  tras un reload de página (ver reintentarDescargaExcelKoreMatch() en el componente). */
export interface LoyaltyKoreMatchJobEstado {
  status: 'running' | 'done' | 'error';
  procesados: number;
  total: number;
  resultado?: LoyaltyKoreMatchResult;
  error?: string;
}
