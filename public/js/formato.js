// Números, montos y fechas en español de Chile (hora de Santiago).
const ZONA = 'America/Santiago';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const numero = new Intl.NumberFormat('es-CL');
const partesFmt = new Intl.DateTimeFormat('es-CL', {
  timeZone: ZONA,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export const km = (n) => (n === null || n === undefined ? '' : numero.format(n));
export const pesos = (n) => '$' + numero.format(Math.round(n || 0));
export const soloDigitos = (s) => String(s ?? '').replace(/\D+/g, '');

export function partes(fecha) {
  const p = {};
  for (const x of partesFmt.formatToParts(new Date(fecha))) p[x.type] = x.value;
  return { anio: p.year, mes: p.month, dia: p.day, hora: p.hour, minuto: p.minute };
}

const claveDia = (p) => `${p.anio}-${p.mes}-${p.dia}`;

// { dia: 'hoy' | 'ayer' | '18 dic' | '18 dic 2025', hora: '10:15' }
export function diaYHora(iso, ahora = new Date()) {
  const p = partes(iso);
  const hoy = partes(ahora);
  const ayer = partes(new Date(ahora.getTime() - 864e5));
  const hora = `${p.hora}:${p.minuto}`;
  let dia;
  if (claveDia(p) === claveDia(hoy)) dia = 'hoy';
  else if (claveDia(p) === claveDia(ayer)) dia = 'ayer';
  else if (p.anio === hoy.anio) dia = `${Number(p.dia)} ${MESES[Number(p.mes) - 1]}`;
  else dia = `${Number(p.dia)} ${MESES[Number(p.mes) - 1]} ${p.anio}`;
  return { dia, hora };
}

export function fechaCorta(iso, ahora) {
  if (!iso) return '';
  const { dia, hora } = diaYHora(iso, ahora);
  return `${dia} ${hora}`;
}

export function rangoFechas(desde, hasta, ahora) {
  if (!desde) return '';
  if (!hasta) return fechaCorta(desde, ahora);
  const a = diaYHora(desde, ahora);
  const b = diaYHora(hasta, ahora);
  if (a.dia === b.dia) return `${a.dia} ${a.hora} a ${b.hora}`;
  return `${a.dia} ${a.hora} a ${b.dia} ${b.hora}`;
}

export function fechaDia(iso, ahora) {
  if (!iso) return '';
  return diaYHora(iso, ahora).dia;
}

// Fecha y hora de Santiago como número de serie de Excel
export function serieExcel(iso) {
  if (!iso) return null;
  const p = partes(iso);
  const ms = Date.UTC(Number(p.anio), Number(p.mes) - 1, Number(p.dia), Number(p.hora), Number(p.minuto));
  return ms / 864e5 + 25569;
}

export function hoyArchivo(ahora = new Date()) {
  const p = partes(ahora);
  return `${p.anio}-${p.mes}-${p.dia}`;
}

const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// '2026-12' → 'diciembre 2026'
export function nombreMes(mes) {
  const [anio, m] = String(mes).split('-');
  return `${MESES_LARGOS[Number(m) - 1]} ${anio}`;
}

// Fecha larga: '20 de diciembre de 2026'
export function fechaLarga(iso) {
  if (!iso) return '';
  const p = partes(iso);
  return `${Number(p.dia)} de ${MESES_LARGOS[Number(p.mes) - 1]} de ${p.anio}`;
}

// ---------- meses (siempre en hora de Santiago) ----------
// '2026-12' de una fecha
export function mesDe(fecha) {
  const p = partes(fecha);
  return `${p.anio}-${p.mes}`;
}

// '2026-12' + 1 → '2027-01'
export function sumarMeses(mes, n) {
  const total = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

// '2026-12' → 'Diciembre 2026'; con anio = false → 'Diciembre'
export function mesTitulo(mes, anio = true) {
  const s = MESES_LARGOS[Number(String(mes).slice(5, 7)) - 1];
  return s.charAt(0).toUpperCase() + s.slice(1) + (anio ? ` ${String(mes).slice(0, 4)}` : '');
}

// '2026-12' → 'dic'
export const mesCorto = (mes) => MESES[Number(String(mes).slice(5, 7)) - 1];

// Número del día (para contar días entre fechas)
export function diaDe(fecha) {
  const p = partes(fecha);
  return Date.UTC(Number(p.anio), Number(p.mes) - 1, Number(p.dia)) / 864e5;
}

// Promedios: un decimal bajo 10 ('3,5'), sin decimales desde 10 ('20')
export function promedio(n) {
  return new Intl.NumberFormat('es-CL', { maximumFractionDigits: n < 10 ? 1 : 0 }).format(n);
}

export const porcentaje = (parte, total) => `${total > 0 ? Math.round((parte / total) * 100) : 0}%`;
