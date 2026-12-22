// Formato de teléfono único para todo el módulo Lealtad (10 dígitos, sin
// espacios/guiones) — usado en alta de tarjeta, corrección de clientes
// pendientes y consulta pública.
export const TELEFONO_RE = /^\d{10}$/;

// Serie-Folio de Kore (ej. "A0-260605320") — usado en ACUMULACION y, desde el
// 2026-10-27, también en CANJE (blindaje contra Kore) para resolver la
// sucursal sin un select manual (movimiento-modal). Debe calzar EXACTO con
// SERIE_FOLIO_RE en loyalty-ledger.service.js (backend): esta copia es solo
// para feedback inmediato en el form, el backend siempre vuelve a validar.
export const SERIE_FOLIO_RE = /^[A-Za-z0-9]{1,10}-\d{1,20}$/;

// Mensaje de error fallback compartido entre tarjetas-list y tarjeta-detail
// para el flujo "Cambiar NIP" (POST /loyalty/cards/:id/nip) — mismo endpoint,
// mismo texto si el backend no manda error.error.
export const NIP_ERROR_FALLBACK = 'No se pudo generar el nuevo NIP.';

// app-confirm-modal bindea [msg] con [innerHTML] — cualquier dato de texto
// libre (nombre de cliente, viene de alta manual o importación CSV) debe
// escaparse antes de concatenarlo en el mensaje, o un valor como
// "<a href=...>" se renderizaría como markup real dentro del modal.
export function escapeHtml(valor: string): string {
  return valor
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Export a CSV 100% client-side (rediseño 2026-12-22, DESIGN_SPEC_AUDITORIA_UNIVERSAL.md) — usado
// por auditoria-lealtad/ventas-fallidas/retiros-auditoria. Nunca llama al backend: solo serializa
// filas que el componente YA tiene cargadas (en las pestañas paginadas de Auditoría, eso es la
// página visible, no el universo filtrado completo — ninguna de esas 3 pestañas tiene un endpoint
// de exportación propio, así que no se inventa uno acá).
function escapeCsvField(valor: string | number): string {
  const texto = String(valor ?? '');
  return /[",\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

export function exportarCsv(filename: string, headers: string[], filas: (string | number)[][]): void {
  const lineas = [headers, ...filas].map((fila) => fila.map(escapeCsvField).join(','));
  // BOM UTF-8 (\uFEFF) — sin esto, Excel en Windows (el cliente real de este CSV) interpreta
  // acentos/ñ como mojibake al abrir el archivo directo (doble clic), mismo fix ya conocido del
  // ecosistema CSV+Excel.
  const blob = new Blob(['\uFEFF' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
