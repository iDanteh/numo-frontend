export type BankStatus = 'no_identificado' | 'identificado' | 'otros' | 'reclasificado';

// ── Refacturaciones CYC ───────────────────────────────────────────────────────
export type RazonNoMatchCyc =
  | 'folio_no_encontrado'
  | 'sin_movimiento_bancario'
  | 'requiere_revision'
  | 'ya_identificado';

export interface CandidatoCyc {
  movId:    string;
  concepto: string | null;
  deposito: number | null;
  banco:    string | null;
  status:   string | null;
}

export interface NoMatcheadoCyc {
  fila:      number;
  concepto:  string | null;
  importe:   number;
  banco:     string | null;
  folios:    string[];
  razon:     RazonNoMatchCyc;
  detalle:   string;
  candidato: CandidatoCyc | null;
}

export interface AdvertenciaCyc {
  fila:            number;
  foliosFaltantes: string[];
}

export interface RefacturacionesCycResult {
  total:    number;
  auto:     number;
  review:   number;
  escritos: number;
  errors: {
    folioNoEncontrado: number;
    sinMovBancario:    number;
    yaIdentificado:    number;
  };
  detalleNoMatcheados: NoMatcheadoCyc[];
  advertencias:        AdvertenciaCyc[];
}

// ── Mostrador CYC ─────────────────────────────────────────────────────────────
export type RazonNoMatchMostrador =
  | 'folio_no_encontrado'
  | 'sin_movimiento_bancario'
  | 'ya_identificado';

// ── Pagos CYC — misma estructura que Mostrador pero sin campo `cliente` ────────
export type RazonNoMatchPagos = RazonNoMatchMostrador;

export interface CandidatoMostrador {
  movId:    string;
  movFolio: string | null;
  concepto: string | null;
  deposito: number | null;
  banco:    string | null;
  status:   string | null;
}

export interface NoMatcheadoMostrador {
  fila:        number;
  fecha:       string | null;
  descripcion: string | null;
  importe:     number;
  banco:       string | null;
  cliente:     string | null;
  folios:      string[];
  razon:       RazonNoMatchMostrador;
  detalle:     string;
  candidato:   CandidatoMostrador | null;
}

export interface RelacionadoMostrador {
  fila:              number;
  fecha:             string | null;
  descripcion:       string | null;
  importe:           number;
  banco:             string | null;
  cliente:           string | null;
  folios:            string[];
  foliosEncontrados: string[];
  foliosFaltantes:   string[];
  movId:             string;
  movFolio:          string | null;
  cxcCount:          number;
}

export interface IgnoradoMostrador {
  fila:        number;
  fecha:       string | null;
  descripcion: string | null;
  importe:     number | null;
  banco:       string | null;
  cliente:     string | null;
}

export interface AdvertenciaMostrador {
  fila:            number;
  foliosFaltantes: string[];
}

export interface MostradorCycResult {
  total:        number;
  relacionados: number;
  escritos:     number;
  ignorados:    number;
  errors: {
    folioNoEncontrado:    number;
    sinMovimientoBancario: number;
    yaIdentificado:       number;
  };
  detalleRelacionados:  RelacionadoMostrador[];
  detalleNoMatcheados:  NoMatcheadoMostrador[];
  detalleIgnorados:     IgnoradoMostrador[];
  advertencias:         AdvertenciaMostrador[];
}

// ── Pagos CYC ──────────────────────────────────────────────────────────────────
// Mismo shape que Mostrador CYC. La única diferencia de formato es que PAGOS CYC
// no tiene columna CLIENTE en el Excel, por lo que esos campos nunca se populan.
export interface RelacionadoPagos {
  fila:              number;
  fecha:             string | null;
  descripcion:       string | null;
  importe:           number;
  banco:             string | null;
  folios:            string[];
  foliosEncontrados: string[];
  foliosFaltantes:   string[];
  movId:             string;
  movFolio:          string | null;
  cxcCount:          number;
}

export interface NoMatcheadoPagos {
  fila:        number;
  fecha:       string | null;
  descripcion: string | null;
  importe:     number;
  banco:       string | null;
  folios:      string[];
  razon:       RazonNoMatchPagos;
  detalle:     string;
  candidato:   CandidatoMostrador | null;
}

export interface IgnoradoPagos {
  fila:        number;
  fecha:       string | null;
  descripcion: string | null;
  importe:     number | null;
  banco:       string | null;
}

export interface PagosCycResult {
  total:        number;
  relacionados: number;
  escritos:     number;
  ignorados:    number;
  errors: {
    folioNoEncontrado:     number;
    sinMovimientoBancario: number;
    yaIdentificado:        number;
  };
  detalleRelacionados:  RelacionadoPagos[];
  detalleNoMatcheados:  NoMatcheadoPagos[];
  detalleIgnorados:     IgnoradoPagos[];
  advertencias:         AdvertenciaMostrador[];
}

// ── Formas de Pago CxC ─────────────────────────────────────────────────────────
// Excel "Pagos Asociados" (21 columnas): cada fila es un pago CFDI aplicado a una factura
// que aún no tiene movimiento bancario identificado. El backend resuelve factura → pedido
// (documentosRelacionados[0]) → CxC en Kore → forma(s) de pago real(es) de los abonos, y
// clasifica cada fila como bancaria / no bancaria / sin resolver. Las claves son literalmente
// los headers del Excel (mismas 21 columnas), para poder mostrarlas/exportarlas tal cual.
export interface FilaPagoAsociado {
  'UUID CFDI Pago':    string | null;
  'Estado SAT':        string | null;
  'Fecha Pago':        string | null;
  'UUID Factura':      string | null;
  'Serie':             string | null;
  'Folio':             string | null;
  'Parcialidad':       string | number | null;
  'Depósito':          number | null;
  'Saldo Anterior':    number | null;
  'Imp. Pagado':       number | null;
  'Saldo Insoluto':    number | null;
  'Diferencia':        number | null;
  'Tipo NC':           string | null;
  'Monto NC':          number | null;
  'Tiene Pago':        string | null;
  'Banco':             string | null;
  'Fecha Movimiento':  string | null;
  'ID NUMO':           string | null;
  'Núm. Autorización': string | null;
  'Saldo Banco':       number | null;
  'Identificado por':  string | null;
}

export interface DetalleFormaPagoCxc extends FilaPagoAsociado {
  fila:        number;
  pedidoSerie: string;
  pedidoFolio: string;
  formasPago:  string[];
}

export type RazonSinResolverFormaPagoCxc = 'sin_factura' | 'sin_pedido' | 'sin_cxc_en_kore';

export interface SinResolverFormaPagoCxc extends FilaPagoAsociado {
  fila:    number;
  razon:   RazonSinResolverFormaPagoCxc;
  detalle: string;
}

export interface FormasPagoCxcResult {
  total:       number;
  bancarias:   number;
  noBancarias: number;
  errors: {
    sinFactura:   number;
    sinPedido:    number;
    sinCxcEnKore: number;
  };
  detalleBancarias:   DetalleFormaPagoCxc[];
  detalleNoBancarias: DetalleFormaPagoCxc[];
  detalleSinResolver: SinResolverFormaPagoCxc[];
}

// Una entrada por cada forma de pago usada en un cobro — bitácora de auditoría, se
// ACUMULA a través de múltiples cobros parciales (PPD) sobre la misma CxC, nunca se
// sobreescribe. `saldoPagado`/`saldoPagadoTotal` siguen siendo los acumulados rápidos;
// esto es el detalle que los respalda (de dónde salió cada peso).
export interface DesgloseFormaPago {
  formaPagoId:          string | null;
  formaPagoDescripcion: string | null;
  monto:                number;
  fecha:                string;
}

export interface ErpLink {
  erpId:             string;
  saldoActual:       number;
  saldoPagado?:      number | null;
  saldoPagadoTotal?: number | null;
  total:             number;
  folioFiscal:       string | null;
  serie?:            string | null;
  folioExterno?:     string | null;
  tieneRetencion?:   boolean;
  tipoPago?:         string | null;
  desglosePorFormaPago?: DesgloseFormaPago[];
  // Marca de procedencia: 'cfdi_liquidado' cuando la CxC se resolvió vía el buscador de
  // CFDI sin verificación en vivo contra Kore (ver ErpCxC.origen y erp.routes.js). Nunca
  // es cobrable desde "Aplicar Cobro" — ver erp-modal.component.ts, getter cobroIds.
  origen?:           string | null;
  // conciliacion-manual-cxc-tags-identidad (PR4): selección de abonos de Kore confirmada
  // por el usuario desde el preview GET /erp/cxc-abonos (ver erp-modal.component.ts) —
  // 'kore-tag' cuando viene de la sugerencia por tag sin editar, 'seleccion-manual' cuando
  // el usuario usó el selector manual o editó la sugerencia. El backend (bank.service.js
  // #cleanLinks) solo acepta saldoErpAportado/abonosSeleccionadosKore cuando aporteFuente
  // es exactamente uno de estos 2 valores — cualquier otro valor se ignora en silencio.
  aporteFuente?:            'kore-tag' | 'seleccion-manual' | null;
  saldoErpAportado?:        number | null;
  abonosSeleccionadosKore?: string[];
}

// conciliacion-manual-cxc-tags-identidad (PR4): respuesta de GET /erp/cxc-abonos — preview
// de solo lectura consultado mientras el modal "Vincular CxC" está abierto (ver
// erp.routes.js#_previewCxcAbonos/_previewEstadoYSugerencia, backend PR2). Nunca escribe
// nada; el PUT /movements/:id/erp-ids sigue siendo la única vía de persistencia.
export type ErpCxcAbonoEstado =
  | 'confiable' | 'ambigua' | 'sin_coincidencia' | 'cxc_no_encontrada' | 'kore_no_disponible';

export interface ErpCxcAbonoFormaPagoAdicional {
  nombre: string | null;
  valor:  string | null;
}

export interface ErpCxcAbonoFormaPago {
  formaPagoId:          string | null;
  formaPagoDescripcion: string | null;
  monto:                number | null;
  adicionales:          ErpCxcAbonoFormaPagoAdicional[];
}

export interface ErpCxcAbonoMovimiento {
  key:         string;
  fecha:       string | null;
  total:       number;
  serie:       string | null;
  folio:       string | null;
  formasPago:  ErpCxcAbonoFormaPago[];
  // ¿La auto-inferencia por tag de identidad (Numo/Aut/Num Recibo, o config) ya reconoce
  // esta línea como propia de ESTE movimiento bancario? Señal visual únicamente — nunca
  // preselecciona sola, ver design.md "Inference never autosaves on its own".
  esPropio:    boolean;
}

export interface ErpCxcAbonoSugerencia {
  saldoErpAportado: number;
  saldoPagadoTotal: number;
  saldoPagado:      number | null;
}

export interface ErpCxcAbonoPreview {
  estado:      ErpCxcAbonoEstado;
  sugerencia:  ErpCxcAbonoSugerencia | null;
  movimientos: ErpCxcAbonoMovimiento[];
  // Selección YA GUARDADA de una vinculación previa para esta misma serie/folioExterno
  // (reopen) — independiente de `estado`, incluso presente en kore_no_disponible/
  // cxc_no_encontrada.
  abonosSeleccionadosKore: string[];
}

// 2026-09-01 (pedido explícito del usuario): rastro de auditoría de vincular/desvincular
// una CxC contra ESTE movimiento — antes de esto, desvincular borraba erpLinks[] sin dejar
// ningún registro. Ver BankMovement.model.js#historialVinculacion (backend) para el detalle
// completo de qué escribe cada camino (manual vs. reversión avisada por Kore).
export interface HistorialVinculacionEntry {
  at:         string;
  accion:     'vinculado' | 'desvinculado' | 'ajustado';
  // erpId O fichaEfectivoId, nunca ambos (arquitectura-erp-modal-fichas-efectivo, 2026-12-17)
  // — ver BankMovement.model.js#historialVinculacion.
  erpId?:            string | null;
  fichaEfectivoId?:  string | null;
  origen:     'manual' | 'ficha-efectivo-manual' | 'kore-reversion';
  userId:     string | null;
  userNombre: string | null;
  motivo:     string | null;
  snapshot:   Partial<ErpLink> | Partial<FichaEfectivoLink> | null;
}

// arquitectura-erp-modal-fichas-efectivo (2026-12-17): snapshot por Ficha de efectivo
// (reportes-por-facturar, feature de Daniel) vinculada a un movimiento bancario — mismo rol
// que ErpLink, pero para fichas en vez de CxC. Ver BankMovement.model.js#fichaEfectivoLinks.
export interface FichaEfectivoLink {
  fichaEfectivoId: string;
  folio:           number | null;
  anio:            number | null;
  sucursal:        string | null;
  centroCostoId:   number | null;
  importe:         number | null;
}

// arquitectura-erp-modal-fichas-efectivo (2026-12-17): eje SEPARADO de `status` (mismo
// criterio que ConciliacionRealEstado) — indica que las Fichas de efectivo vinculadas, POR SÍ
// SOLAS, ya cuadran con el depósito.
export interface FichaEfectivoEstado {
  estado:      'vinculado' | null;
  vinculadoEn: string | null;
}

// Candidata devuelta por GET /erp/fichas-efectivo-candidatas (solo vigentes, sin `detalle` —
// la lista de ventas que conforman la ficha queda para una fase posterior con mejoras de UI).
export interface FichaEfectivoCandidata {
  id:            string;
  folio:         number | null;
  anio:          number | null;
  sucursal:      string | null;
  centroCostoId: number | null;
  importe:       number | null;
  fechaInicio:   string | null;
  fechaFin:      string | null;
  createdAt:     string;
}

// Puntero 1-1 al OTRO BankMovement del par cuando este movimiento es un traspaso entre
// cuentas propias (BBVA↔contraparte) ya relacionado — ver traspasos-internos.service.js.
export interface TraspasoInternoRef {
  movimientoId: string | null;
  banco:        string | null;
  folio:        string | null;
  fecha:        string | null;
  monto:        number | null;
  runId:        string | null;
}

export interface BankMovement {
  _id:                string;
  banco:              'Banamex' | 'BBVA' | 'Santander' | 'Azteca';
  fecha:              string;
  concepto:           string | undefined;  // undefined en movimientos generados por confirmarTransferenciaCajaMatch (sin concepto real)
  deposito:           number | null;
  retiro:             number | null;
  saldo:              number | null;
  saldoCalculado:     number | null;
  numeroAutorizacion: string | null;
  referenciaNumerica: string | null;
  status:             BankStatus;
  categoria:          string | null;
  folio:              string | null;
  uuidXML:            string | null;
  erpIds:             string[];
  erpLinks:           ErpLink[];
  // arquitectura-erp-modal-fichas-efectivo (2026-12-17): coexisten con erpIds/erpLinks (CxC)
  // y suman al mismo saldoErp — ver bank.service.js#aplicarLogicaErp.
  fichaEfectivoIds?:   string[];
  fichaEfectivoLinks?: FichaEfectivoLink[];
  // Eje SEPARADO de `status` (mismo criterio que conciliacionReal) — NO reemplaza el badge de
  // status existente, es informativo adicional. Ver bank.service.js#_aplicarFichaEfectivoEstado.
  fichaEfectivoEstado?: FichaEfectivoEstado | null;
  historialVinculacion?: HistorialVinculacionEntry[];
  saldoErp:           number | null;
  identificadoPor:    IdentificadoPorEntry[];
  ficha:              string | null;
  fichaBy:            string | null;
  fichaNombre:        string | null;
  fichaAt:            string | null;
  fichaDriveFileId:       string | null;
  fichaDriveWebViewLink:  string | null;
  fichaDriveMimeType:     string | null;
  traspasoInterno?:   TraspasoInternoRef | null;
  createdAt:          string;
}

// Resultado de GET /banks/cfdis/buscar — colección `cfdis` (dominio visor), solo source='ERP'.
export interface CfdiBusquedaResult {
  uuid:  string;
  serie: string | null;
  folio: string | null;
  fecha: string;
  total: number;
}

export interface BankPorStatus {
  no_identificado: number;
  identificado:    number;
  otros:           number;
  reclasificado:   number;
}

export interface BankCard {
  banco:           string;
  movimientos:     number;
  movimientoNoIdentificado: number;
  totalDepositos:  number;
  totalRetiros:    number;
  saldoFinal:      number | null;
  saldoPendiente:    number;
  saldoActualizado:  number | null;
  saldoIdentificado: number;
  saldoOtros:        number;
  saldoOtrosSolo:     number;
  saldoReclasificado: number;
  ultimaFecha:     string | null;
  ultimaImport:    string | null;
  cuentaContable:  string | null;
  numeroCuenta:    string | null;
  saldoInicial:           number | null;
  saldoInicialFechaCorte: string | null;
  lastImportBy:  string | null;
  lastImportAt:  string | null;
  porStatus:    BankPorStatus;
}

export interface BankStatusStats {
  no_identificado:     number;
  identificado:        number;
  otros:               number;
  reclasificado:       number;
  dep_no_identificado: number;
  dep_identificado:    number;
  dep_otros:           number;
  dep_reclasificado:   number;
  years:               number[];
}

export interface BankBacklogAging {
  menos24h: number;
  de1a3d:   number;
  de3a7d:   number;
  mas7d:    number;
}

export interface BankIndicadoresIdentificacion {
  // Ambos en HORAS HÁBILES (8:00-20:00, lunes a sábado — domingo no cuenta), decisión
  // explícita del usuario (2026-08-17) — ver horasHabilesEntre() en
  // bank-indicadores.service.js. La mediana acompaña al promedio porque el tiempo de
  // identificación tiene cola larga: un puñado de casos muy lentos puede inflar el
  // promedio sin representar el caso típico del equipo.
  promedioHoras: number | null;
  medianaHoras: number | null;
  totalIdentificadosConDato: number;
  // Backlog de pendientes (no_identificado + reclasificado) por antigüedad, medido SOLO desde
  // la fecha de corte del dashboard (INDICADORES_DESDE en bank-indicadores.service.js,
  // 2026-08-17) — decisión explícita del usuario de no arrastrar historial viejo al promedio.
  backlog: BankBacklogAging;
  porUsuario: {
    userId: string | null;
    nombre: string | null;
    promedioHoras: number;
    count: number;
  }[];
}

// auth0Subs de usuarios con actividad REAL de identificación (cualquier vía) — igual
// criterio que CollectionRequestContadoresIdentificados (collection-request.service.ts),
// pero sobre BankMovement.primeraIdentificacionPor en vez de
// CollectionRequest.resueltoPorUserId. Alimenta el filtro del dashboard de Cobranza
// (bank-cobranza-panel.component.ts) — sin filtrar por rol actual (ver
// bank-indicadores.service.js#listUsuariosConIdentificaciones).
export interface BankUsuariosConIdentificaciones {
  userIds: string[];
}

// Ledger de backlog `no_identificado`/`identificado` para UN periodo (día, mes u hora, 2026-10-30
// — ver JSDoc de bank-indicadores.service.js#_calcularLedgerBacklog): `iniciales` (ya era
// backlog ANTES del periodo) + `nuevos` (cargado — `createdAt` — DENTRO del periodo) −
// `identificados` (pasó de no-identificado a identificado DURANTE ese mismo periodo) = `total`,
// que es el `iniciales` del periodo siguiente. Misma forma para la vista semanal y la diaria —
// nunca se duplica por granularidad. `identificadosDeIniciales`/`identificadosDeNuevos`
// (2026-10-30, segunda vuelta): el mismo total de `identificados`, partido según el pool
// (iniciales/nuevos) al que pertenecía el movimiento resuelto — el usuario quiere ver cuánto de
// lo resuelto era backlog VIEJO vs. cuánto era del mismo día, no un número combinado.
export interface BankLedgerBacklog {
  iniciales:                { count: number; saldo: number };
  nuevos:                   { count: number; saldo: number };
  identificados:            { count: number; saldo: number };
  identificadosDeIniciales: { count: number; saldo: number };
  identificadosDeNuevos:    { count: number; saldo: number };
  total:                    { count: number; saldo: number };
}

// Ledger DIARIO del backlog (2026-10-30, pedido explícito del usuario: "nuevos" son
// específicamente los depósitos DEL DÍA) — ver bank-indicadores.service.js#getLedgerDiario, caso
// diario del mismo ledger genérico. A diferencia de la vista semanal (ya retirada del frontend —
// el usuario pidió un dashboard diario sin corte semanal forzado, ver
// bank-corte-panel.component.ts), el día de HOY SÍ viene incluido (periodo en curso).
export interface BankLedgerDiaItem extends BankLedgerBacklog {
  fecha: string;
}

export interface BankLedgerDiario {
  dias: BankLedgerDiaItem[];
}

// Ledger MENSUAL del backlog (2026-10-30, tercera vuelta — reemplaza por completo el chart de
// "antigüedad por rango de días" que se descartó; dashboard nuevo basado en un mockup de
// referencia que el usuario aprobó) — ver bank-indicadores.service.js#getLedgerMensual, caso
// mensual del mismo ledger genérico. El mes EN CURSO viene incluido en vivo (último elemento).
export interface BankLedgerMesItem extends BankLedgerBacklog {
  mes:         string; // 'YYYY-MM'
  fechaInicio: string;
  fechaFin:    string;
}

export interface BankLedgerMensual {
  meses: BankLedgerMesItem[];
}

// Antigüedad del backlog "completamente vacío" (2026-11-06, pedido explícito del usuario tras
// revisar un mockup de referencia: retoma la idea de buckets por rango de días que se había
// descartado el 30-oct para el dashboard mensual/diario, con 2 correcciones de diseño — ver
// bank-indicadores.service.js#getAntiguedadDepositos) — agrupa depósitos `no_identificado` SIN
// ninguna CxC vinculada (ni un pago parcial) por días transcurridos desde `fecha` (la fecha del
// depósito en el banco) hasta HOY (corte siempre "hoy", sin fecha de corte seleccionable).
// `rangos` viene siempre con los 4 buckets fijos, en ese orden, aunque algún bucket esté en 0.
export interface BankAntiguedadRango {
  rango: string; // '1 a 30 días' | '31 a 60 días' | '61 a 90 días' | 'Más de 90 días'
  count: number;
  saldo: number;
}

export interface BankAntiguedadDepositos {
  rangos: BankAntiguedadRango[];
  total:  { count: number; saldo: number };
}

// Corte por Año (2026-11-06, CUARTA ronda — vuelve a agrupar por MES DE ORIGEN del depósito en vez
// de un corte histórico de fin de mes: el diseño anterior, con un campo `resuelto` separando
// "backlog a ese cierre" de "resuelto desde entonces", generaba números confusos — ver
// bank-indicadores.service.js#getAntiguedadDepositosPorAnio para el detalle completo). Backlog
// ACTUAL (de hoy), agrupado por el mes en que cayó la `fecha` del depósito. `corte` es siempre HOY
// para todos los meses (ya no varía por mes) — un mes con `total.count === 0` no tiene ningún
// depósito pendiente hoy; el frontend lo pinta como "resuelto" a partir de eso, sin campo aparte.
export interface BankAntiguedadMes {
  periodo: string; // 'YYYY-MM' — mes de ORIGEN del depósito, no un corte histórico
  corte:   string; // ISO, siempre HOY
  rangos:  BankAntiguedadRango[];
  total:   { count: number; saldo: number };
}

export interface BankAntiguedadPorAnio {
  meses: BankAntiguedadMes[];
}

// Serie diaria de Antigüedad del mes EN CURSO + cierre del mes anterior (2026-11-12, pedido
// explícito del usuario: ver cómo avanza la distribución día a día, apilando barras) — ver
// bank-indicadores.service.js#getAntiguedadPorDiaMesActual. `cierreMesAnterior` siempre es UNA
// barra fija (el cierre del mes pasado); `dias` crece cada día del mes en curso (día 1 hasta hoy).
export interface BankAntiguedadDia {
  fecha:  string; // 'YYYY-MM-DD'
  rangos: BankAntiguedadRango[];
  total:  { count: number; saldo: number };
}

export interface BankAntiguedadPorDiaMesActual {
  cierreMesAnterior: { periodo: string; rangos: BankAntiguedadRango[]; total: { count: number; saldo: number } };
  dias: BankAntiguedadDia[];
}

// Mediana/percentil 90 del tiempo de identificación (2026-11-24, en HORAS HÁBILES desde
// 2026-11-25 — ver bank-indicadores.service.js#getTiempoIdentificacionGlobal). Escenario "código
// de cliente": sobre TODOS los depósitos con código de cliente detectado HISTÓRICAMENTE del
// banco (no por mes/día de ningún corte). `null` en medianaHoras/p90Horas cuando `count` es 0
// (sin depósitos identificados todavía). Mismo shape que `BankTiempoIdentificacionCobranza`
// (escenario "Cobranza", todos los depósitos sin filtrar por código) — ver ese tipo más abajo.
export interface BankTiempoIdentificacion {
  medianaHoras: number | null;
  p90Horas: number | null;
  count: number;
}

// Serie mensual/semanal de tiempo de identificación (2026-11-25, tercera métrica del modal de
// Mediana/Percentil 90 — ver bank-indicadores.service.js#getTiempoIdentificacionPorPeriodo).
// `periodo` es 'YYYY-MM' (mensual) o 'YYYY-Www' (semanal, semana ISO).
export interface BankTiempoIdentificacionPeriodo {
  periodo: string;
  medianaHoras: number | null;
  p90Horas: number | null;
  count: number;
}

// Escenario "Cobranza" del mismo modal (2026-11-25, pedido explícito del usuario tras validar con
// sus usuarios): mediana/p90 en horas hábiles desde `createdAt` (cuándo el depósito entró a Numo)
// hasta `primeraIdentificacionAt`, sobre TODOS los depósitos identificados — sin filtrar por
// código de cliente detectado. Reusa el mismo cálculo de horas hábiles que el dashboard de
// Cobranza (ver bank-indicadores.service.js#getIndicadoresIdentificacion), no una fórmula nueva.
// Mismo shape que BankTiempoIdentificacion — tipos separados a propósito, para no confundir
// escenarios en el código del componente (uno es por create/primeraIdentificacionAt+"hoy por
// defecto", el otro por fecha de depósito+código detectado+histórico completo).
export interface BankTiempoIdentificacionCobranza {
  medianaHoras: number | null;
  p90Horas: number | null;
  count: number;
}

export interface BankTiempoIdentificacionCobranzaPeriodo {
  periodo: string;
  medianaHoras: number | null;
  p90Horas: number | null;
  count: number;
}

// Historial de descargas de Cortes (2026-11-06, pedido explícito del usuario: un botón único
// para exportar las 3 vistas, con un historial compartido que muestre si "depósitos no
// identificados" sube o baja de una descarga a la siguiente) — ver
// bank-indicadores.service.js#listarDescargasCorte. `delta` es `null` en la primera descarga de
// cada `banco` (no hay contra qué comparar) — nunca compara un snapshot de un banco contra el
// de otro.
export interface CorteDescargaDelta {
  countPct: number | null;
  saldoPct: number | null;
  direccion: 'subio' | 'bajo' | 'igual';
}

export interface CorteDescarga {
  _id:    string;
  fecha:  string;
  banco:  string | null;
  usuario: { userId: string | null; nombre: string | null };
  depositosNoIdentificados: { count: number; saldo: number };
  delta: CorteDescargaDelta | null;
  // `null` si la subida a Drive falló al momento de generar esta descarga (ver
  // buildReporteCortes) — esa fila en particular no es redescargable.
  driveFileId: string | null;
}

export interface BankConfig {
  banco:          string;
  cuentaContable: string | null;
  numeroCuenta:   string | null;
}

export interface BankFilter {
  page?:        number;
  limit?:       number;
  banco?:       string;
  fechaInicio?: string;
  fechaFin?:    string;
  fechaAplicacionInicio?: string;
  fechaAplicacionFin?:    string;
  fechaImportacionInicio?: string;
  fechaImportacionFin?:    string;
  tipo?:        string;
  search?:      string;
  concepto?:        string;
  identificadoPor?: string;
  sortBy?:          string;
  sortDir?:     string;
  status?:      string;
  categorias?:  string;   // comma-separated; __null__ = sin categoría
  movId?:       string;   // saltar a movimiento específico (OCR)
  // ── Filtros de exportación adicionales ──────────────────────────────────
  importeMin?:  number;
  importeMax?:  number;
  folioFiscal?: 'con' | 'sin';
  ficha?:       'con' | 'sin';
  columnas?:    string;             // comma-separated column keys para el Excel
}

export interface BankIdentificador {
  userId: string;
  nombre: string;
}

export type IdentificadoPorEntry = {
  userId:  string | null;
  nombre:  string | null;
  fechaId: string | null;
  erpId:   string | null;
  // arquitectura-erp-modal-fichas-efectivo (2026-12-17): ver BankMovement.model.js#identificadoPor.
  fichaEfectivoId?: string | null;
};

export interface ErpFormaPago {
  id:             string;
  nombre:         string;
  claveSAT:       string;
  esBancarizada:  boolean;
  reqNombreBanco: boolean;
}

export interface ErpCxC {
  id:                   string;
  serie:                string | null;
  folio:                string | null;
  serieExterna:         string | null;
  folioExterno:         string | null;
  tipoPago:             string | null;
  subtotal:             number;
  impuesto:             number;
  total:                number;
  saldoActual:          number;
  fechaVencimiento:     string | null;
  folioFiscal?:         string | null;
  nombrePersona?:       string | null;
  nombreTipoMovimiento?: string | null;
  personaId?:           string | null;
  esAnticipo?:          boolean;
  origen?:              string | null;
}

// Reversión de una CxC aplicada por Kore vía webhook server-to-server (ver
// erp-reversion.routes.js) cuando cancela/revierte una CxC que ya teníamos vinculada a un
// depósito bancario. Bandeja de auditoría (bitácora, solo lectura) — GET gateado por el
// permiso banks:erp:reversiones.
export interface ErpMovimientoAfectadoReversion {
  movementId: string;
  // 2026-08-20: una reversión ya no siempre desvincula el erpId por completo — si la CxC
  // tenía otros abonos vigentes, el link se AJUSTA en vez de desaparecer (ver
  // erp-reversion.service.js). 'desvinculado' llena erpLinkRemovido/identificadoPorRemovido
  // (comportamiento original); 'ajustado' llena erpLinkAjustado. Ausente en documentos
  // viejos (de antes de este campo) — se trata como 'desvinculado'.
  // 2026-08-21: 'sin_tocar' — el cálculo de aporte no reconcilió entre los movimientos de
  // esta CxC (ver ErpReversion.atribucionConfiable) y a propósito no se tocó nada; ninguno
  // de los campos de abajo aplica, el link sigue exactamente como estaba.
  tipo?: 'desvinculado' | 'ajustado' | 'sin_tocar';
  // Snapshot de lo que había en el movimiento antes de que Kore lo desvinculara — queda
  // guardado como rastro de auditoría. Solo aplica si tipo==='desvinculado'.
  erpLinkRemovido:         ErpLink | null;
  identificadoPorRemovido: IdentificadoPorEntry | null;
  // Snapshot antes/después del erpLink cuando tipo==='ajustado' — el link sigue existiendo,
  // solo cambiaron sus números tras reconsultar a Kore en vivo. Forma libre (Mixed en el
  // backend, es el .toObject() completo del subdocumento erpLink) — se muestra tal cual en
  // la vista de detalle, sin tipar cada campo.
  erpLinkAjustado?: { antes: Record<string, any>; despues: Record<string, any> } | null;
}

export interface ErpReversion {
  _id:                 string;
  erpId:               string;
  motivo:              string | null;
  fechaKore:           string | null;
  serieExterna:        string | null;
  folioExterno:        string | null;
  referencia:          string | null;
  serieFolioMismatch:  boolean;
  // 2026-08-21 (caso real: Kore avisó una reversión de $100 que JAMÁS aplicó de su lado —
  // el movimiento quedó intacto, sin ninguna entrada REV en su historial ni tiempo después).
  // true solo cuando SÍ se confirmó la reversión puntual contra Kore en vivo (match de fecha
  // exacta); false cuando se agotaron los reintentos sin lograrlo — no hay forma de saber
  // desde acá si "todavía no la aplicó" o si "falló y nunca la va a aplicar". Ausente en
  // documentos de antes de este campo (el backend aplica default:true para esos).
  confirmadaEnKore?:   boolean;
  // 2026-08-21 (caso real, folioExterno 260800164, CxC pagada por 2 movimientos bancarios
  // distintos): false cuando la suma de aportes calculados para TODOS los movimientos de
  // esta CxC no reconcilió contra lo que Kore dice pagado — bug de atribución ambigua entre
  // movimientos (las reversas de Kore no traen Aut/Numo propio). En ese caso NINGÚN link se
  // tocó (todos quedan tipo:'sin_tocar'), a propósito, para no desvincular algo que puede
  // seguir vigente de verdad. Ausente en documentos de antes de este campo (default true).
  atribucionConfiable?: boolean;
  // Payload crudo tal cual lo mandó Kore — mismo dato que ya queda en el log del servidor
  // ([erp-reversion] payload recibido de Kore →), persistido para no depender de logs.
  payloadOriginal?:    Record<string, any> | null;
  movimientosAfectados: ErpMovimientoAfectadoReversion[];
  estado:              'aplicada' | 'revertida';
  revertidoPor:        string | null;
  revertidoEn:         string | null;
  createdAt:           string;
}

export interface SesionCajaResult {
  sesionId:  string;
  koreToken: string;
}

export interface CobroBanco {
  id:          string;
  nombre:      string;
  claveBanco:  string;
  descripcion: string;
}

export interface CobroConcepto {
  id:          string;
  nombre:      string;
  abreviatura: string;
}

export interface DetalleFormaPago {
  FormaPagoID:      string;
  FormaPagoNombre:  string;
  Monto:            number;
  Recibido:         number;
  Comision:         number;
  transactionID:    string;
  BancoID?:         string;
  BancoDescripcion?: string;
  DatosAdicionales?: { Nombre: string; Valor: string }[];
}

export interface AplicarCobroPayload {
  anotacion:                string;
  anticipoTimbrar:          boolean;
  anticipos:                Record<string, number>;
  // Refleja el toggle de "pronto pago" (descuento PPD) de ESTA cuenta — ver
  // cobro-panel.component.ts#ppdAplicadas. true si el usuario lo marcó, false si no.
  aplicaProntoPago:         boolean;
  cantAnticipoAutomatico:   number;
  codigo:                   string;
  cuenta:                   string;
  datoFiscalID:             number;
  detalle: {
    DetalleFormaPago:  DetalleFormaPago[];
    Total:             number;
    autorizo:          string;
    concepto:          string;
    encargado:         string;
    fecha_afectacion:  string;
    fecha_aplicacion:  string;
    fecha_real_pago:   string;
  };
  formaPagoAnticipoAutoID:  string;
  notificarReversion:       boolean;
  saldosAFavorAUsar:        Record<string, number>;
  sesionId:                 string;
  usoCFDI:                  string;
}

export interface AplicarCobroPayloadMulti {
  MotivoAutorizacion:     string;
  anotacion:              string;
  anticipos:              Record<string, number>;
  cantAnticipoAutomatico: number;
  // aplicaProntoPago por cuenta — ver cobro-panel.component.ts#ppdAplicadas, el
  // descuento se decide CxC por CxC, no todo-o-nada para todo el cobro múltiple.
  cuentas:                { CuentaID: string; Monto: number; aplicaProntoPago: boolean }[];
  datoFiscalID:           number;
  detalle: {
    DetalleFormaPago:  DetalleFormaPago[];
    Total:             number;
    autorizo:          string;
    concepto:          string;
    encargado:         string;
    fecha_afectacion:  string;
    fecha_aplicacion:  string;
    fecha_real_pago:   string;
  };
  formaPagoAnticipoAutoID: string;
  idUsuarioAutoriza:      string;
  notificarReversion:     boolean;
  saldosAFavorAUsar:      Record<string, number>;
}

export interface AplicarCobroResult {
  Mensaje: string;
  Codigo:  number;
  Data?:   unknown;
}

export interface ErpSaldoFavor {
  id:                  string;
  descripcion:         string;
  monto:               number;
  fecha?:              string | null;
  tipo:                'anticipo' | 'saldo_favor';
  cuentaDescripcion?:  string | null; // saldo_favor: cuenta padre de la que proviene el movimiento
}

export interface UpdateMovementDto {
  concepto?:           string | null;
  fecha?:              string | null;
  deposito?:           number | null;
  retiro?:             number | null;
  saldo?:              number | null;
  numeroAutorizacion?: string | null;
  referenciaNumerica?: string | null;
  status?:             BankStatus | null;
}

export type RuleCampo    = 'concepto' | 'deposito' | 'retiro' | 'referenciaNumerica' | 'numeroAutorizacion';
export type RuleOperador = 'contiene' | 'no_contiene' | 'igual' | 'empieza_con' | 'termina_con' | 'mayor_que' | 'menor_que' | 'mayor_igual' | 'menor_igual';

export interface BankRuleCondicion {
  campo:    RuleCampo;
  operador: RuleOperador;
  valor:    string;
}

export type RuleAccion      = 'categorizar' | 'bloquear_identificacion' | 'cambiar_estado';
export type RuleEstadoDestino = 'no_identificado' | 'otros' | 'reclasificado';
export type RuleOcultarRol  = 'contabilidad' | 'cobranza';

export interface BankRule {
  _id:             string;
  banco:           string;
  nombre:          string;
  condiciones:     BankRuleCondicion[];
  logica:          'Y' | 'O';
  accion:          RuleAccion;
  mensajeBloqueo?: string;
  estadoDestino?:  RuleEstadoDestino;
  ocultarRoles?:   RuleOcultarRol[];   // campo extra de 'categorizar'; vacío = no oculta a nadie
  orden:           number;
  createdAt:       string;
}

export interface UploadResult {
  message:      string;
  importados:   number;
  duplicados:   number;
  categorizados?: number;
  sinReglas?:   boolean;
  resumen:      Record<string, number>;
  erroresHojas: { hoja: string; error: string }[];
}

// ── Duplicados potenciales ────────────────────────────────────────────────────
export type DuplicateCriterio =
  | 'importe_saldo_fecha'
  | 'importe_saldo_auth'
  | 'importe_fecha_auth'
  | 'auth_monto_sin_saldo';

export interface DuplicateMovimiento {
  _id:                string;
  banco:              string;
  fecha:              string;
  concepto:           string | null;
  deposito:           number | null;
  retiro:             number | null;
  saldo:              number | null;
  numeroAutorizacion: string | null;
  referenciaNumerica: string | null;
  status:             BankStatus;
  folio:              string | null;
  categoria:          string | null;
  uploadedBy:         string | null;
  createdAt:          string;
}

export interface DuplicateMovementMeta {
  banco:     string;
  dia?:      string;        // ausente en importe_saldo_auth (cruza fechas)
  deposito?: number | null;
  retiro?:   number | null;
  saldo?:    number | null; // ausente en importe_fecha_auth y auth_monto_sin_saldo
  authKey?:  string;        // presente en importe_saldo_auth, importe_fecha_auth
}

export interface DuplicateMovementGroup {
  criterio:    DuplicateCriterio;
  meta:        DuplicateMovementMeta;
  count:       number;
  movimientos: DuplicateMovimiento[];
}

export interface DuplicatesResult {
  total:  number;
  grupos: DuplicateMovementGroup[];
}

// ── Pronto pago PPD ───────────────────────────────────────────────────────────
export interface KoreDescuento {
  idPolitica:     number;
  dias:           number;       // días restantes para conservar el descuento
  porcentaje:     number;
  monto:          number;       // monto de descuento aplicable
  iniciado:       boolean;
  diasTolerancia: number;
}

export interface KoreCuentaPPD {
  id:                   string;
  serie:                string | null;
  folio:                string | null;
  serieExterna?:        string | null;  // enriquecido en frontend desde ErpCxC
  folioExterno?:        string | null;  // enriquecido en frontend desde ErpCxC
  tipoPago:             string | null;
  total:                number;
  saldoActual:          number;
  saldoActualCalculado: number;  // importe con descuento aplicado
  descuentos:           KoreDescuento[];
}

// ── Sync ERP-Kore ────────────────────────────────────────────────────────────
// Job único de conciliación ERP-Kore (reemplaza los antiguos Sync Saldo ERP + Sync
// Histórico Kore, fusionados el 2026-07-09 para dejar de consultar Kore dos veces
// por la misma CxC).
export interface ErpSyncJobResult {
  procesados?:  number;  // solo presente si el job fue detenido a medias
  total:        number;
  actualizados: number;
  pendientes:   number;
  errores:      number;
  dryRun?:      boolean; // solo aplica al job 'recompute' — simulación, nada se escribió
}

export interface ErpSyncJobSummary {
  jobId:     string;
  kind:      'sync' | 'recompute';
  dryRun:    boolean;
  status:    'running' | 'paused' | 'done' | 'stopped' | 'error';
  result:    ErpSyncJobResult | null;
  error:     string | null;
  hasReport: boolean;
}

// Resumen de la ÚLTIMA corrida de "Recuperar folio fiscal" (2026-12-07) — a diferencia de
// ErpSyncJobSummary/ErpSyncJobResult (jobs vivos en SYNC_JOBS, TTL de 2h), esto viene del
// documento único de ErpFolioFiscalUltimaCorrida en Mongo: sigue disponible aunque hayan
// pasado días. `pendientesEnVivo` es un conteo fresco al momento del GET (no lo que decía
// la corrida esa mañana) — pedido explícito del usuario, ver erp.routes.js.
export interface ErpFolioFiscalUltimaCorridaResumen {
  horaInicio:       string | null; // ISO
  horaFin:          string | null; // ISO
  status:           'done' | 'stopped' | 'error' | null; // null = nunca corrió en este ambiente
  error:            string | null;
  total:            number;
  actualizados:     number;
  errores:          number;
  pendientesEnVivo: number;
  hasReporte:       boolean;
}

// ── Traspasos internos entre cuentas propias (BBVA) ──────────────────────────────
// Motor que encuentra pares de movimientos "traspaso interno" entre cuentas propias del
// usuario: depósito en BBVA con una categoría configurable ↔ retiro real en el banco
// contraparte, mismo día UTC + mismo monto, exactamente 1 candidato de cada lado. El banco
// contraparte NO es fijo — se determina por movimiento a partir del concepto del depósito
// BBVA (ver traspasos-internos.service.js#_extraerBancoContraparte); si no se puede
// determinar, el movimiento aparece en sinBancoDetectado.
export interface MovimientoCandidatoTraspaso {
  _id: string;
  banco: string;           // 'BBVA' | banco contraparte real (Banamex, Santander, Azteca, …)
  fecha: string;           // ISO date string tal como llega del backend
  deposito: number | null;
  retiro: number | null;
  folio: string | null;
  concepto: string | null;
  categoria: string | null;
  status: string;
}

export interface ParTraspasoRelacionado {
  bbva: MovimientoCandidatoTraspaso;
  contraparte: MovimientoCandidatoTraspaso;
}

export interface ResultadoTraspasosInternos {
  relacionados: ParTraspasoRelacionado[];
  ambiguos: MovimientoCandidatoTraspaso[];           // mezcla BBVA y contraparte, discriminar por .banco
  sinContraparteBbva: MovimientoCandidatoTraspaso[];
  sinContraparteOtros: MovimientoCandidatoTraspaso[];
  sinBancoDetectado: MovimientoCandidatoTraspaso[];  // BBVA cuyo concepto no permitió determinar el banco contraparte
  runId: string | null;   // null si dryRun:true, string si dryRun:false
}
