export type EstadoSistema = 'normal' | 'degradado' | 'caido';

export interface SaludConexiones {
  mongo:    'conectado' | 'desconectado';
  postgres: 'conectado' | 'desconectado';
}

export interface MemoriaProceso {
  rssMb:       number;
  heapUsedMb:  number;
  heapTotalMb: number;
}

// Memoria del HOST completo (otros procesos, SO, caché de disco) — distinta de
// MemoriaProceso (esa es solo el proceso Node de Numo). Ver el mismo comentario
// en numo-backend/system-monitor.service.js#construirSnapshot.
export interface MemoriaHost {
  totalMb:  number;
  freeMb:   number;
  usadoPct: number;
}

// Carga promedio del sistema operativo (1/5/15 min, os.loadavg()) — en Windows
// siempre viene en 0 (no soportado por el SO), inofensivo.
export interface CpuHost {
  load1:  number;
  load5:  number;
  load15: number;
  cores:  number;
}

// ts en epoch ms — punto del gráfico "requests de la última hora" (1 por minuto).
export interface PuntoSerieTrafico {
  ts:      number;
  total:   number;
  errores: number;
}

export interface ErrorReciente {
  ts:     number;
  metodo: string;
  path:   string;
  status: number;
}

// Diagnóstico de CÓMO arrancó este proceso (ver construirDiagnosticoReinicio() en
// numo-backend/system-monitor.service.js):
//  - 'despliegue': SIGTERM/SIGINT reciente — un reinicio deliberado (deploy).
//  - 'crash_detectado': uncaughtException reciente — se cayó solo, pero logueó la causa.
//  - 'caida_silenciosa': sin shutdown ordenado reciente pero con tráfico reciente
//    persistido — el proceso murió de golpe (SIGKILL/OOM), antes invisible.
//  - 'arranque_normal': primer arranque real, o el host estuvo apagado un buen rato.
//  - 'desconocido': no se pudo diagnosticar (ej. Mongo no respondió a tiempo).
export type TipoDiagnosticoReinicio = 'despliegue' | 'crash_detectado' | 'caida_silenciosa' | 'arranque_normal' | 'desconocido';

export interface DiagnosticoReinicio {
  tipo:        TipoDiagnosticoReinicio;
  razonCruda:  string | null;
  detectadoEn: string;
}

export interface RutaTop {
  path:  string;
  count: number;
}

// Top de IPs por volumen de requests — SOLO visibilidad (de cara a evaluar más
// adelante un rate-limiting por IP, tarea separada y futura). NUNCA alimenta ni
// modifica el rate-limiter real.
export interface IpReciente {
  ip:             string;
  totalRequests:  number;
  rutasTop:       RutaTop[];
  ultimaVez:      number;
}

export interface SystemMonitorSnapshot {
  generadoEn:                string;
  estadoGeneral:              EstadoSistema;
  requestsPorMinuto:          number;
  requestsEnCurso:            number;
  tasaErrorPct:               number;
  tiempoRespuestaPromedioMs:  number | null;
  uptimeSegundos:             number;
  // Uptime del HOST/servidor (os.uptime() del backend) — a diferencia de
  // uptimeSegundos (del proceso Node), NO se resetea con un despliegue, solo
  // con un reinicio real de la máquina.
  uptimeServidorSegundos:     number;
  memoria:                    MemoriaProceso;
  memoriaHost:                MemoriaHost;
  cpu:                        CpuHost;
  eventLoopLagMs:             number;
  salud:                      SaludConexiones;
  serieUltimaHora:            PuntoSerieTrafico[];
  erroresRecientes:           ErrorReciente[];
  ultimoReinicio:             DiagnosticoReinicio;
  ipsRecientes:               IpReciente[];
}

// Un punto del histórico persistente (GET /system-monitor/historial) — resumen
// por tick de cron (cada 5 min), no el detalle completo de un snapshot en vivo.
export interface HistorialPunto {
  fecha:                      string;
  requestsPorMinuto:          number;
  requestsEnCurso:            number;
  erroresUltimoMinuto:        number;
  tasaErrorPct:               number;
  tiempoRespuestaPromedioMs:  number | null;
  estadoGeneral:              EstadoSistema;
  eventLoopLagMs:             number;
  uptimeSegundos:             number;
  memoria:                    MemoriaProceso;
  memoriaHost:                MemoriaHost;
  cpu:                        CpuHost;
}

// Un error 5xx persistido (GET /system-monitor/errores-historial) — mismo documento
// que ya vive en memoria en erroresRecientes (ErrorReciente), solo que sobrevive un
// reinicio del proceso. `ts` acá viaja serializado como ISO string (JSON), no epoch ms.
export interface ErrorHistorialPunto {
  ts:     string;
  metodo: string;
  path:   string;
  status: number;
}
