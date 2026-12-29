// Uso de los autos: totales, promedios, "cómo vas" y meses resumidos del historial.
// Solo cálculos (sin dibujar). Los datos vienen de app_estado: 'uso' (vista
// v_uso_mensual: km, plata y manejadas por mes, auto y persona) y 'desde_pago'.
import { mesDe, sumarMeses, diaDe } from './formato.js';

const ceros = () => ({ km: 0, km_valorizados: 0, monto: 0, boletas: 0, n_cargas: 0, manejadas: 0 });

function sumar(a, u) {
  a.km += u.km;
  a.km_valorizados += u.km_valorizados;
  a.monto += u.monto;
  a.boletas += u.boletas;
  a.n_cargas += u.n_cargas;
  a.manejadas += u.manejadas;
  return a;
}

const nuevoGrupo = () => ({ total: ceros(), personas: new Map(), entreTodos: ceros(), porConfirmar: ceros() });

function agregar(g, u) {
  sumar(g.total, u);
  if (u.categoria === 'entre_todos') sumar(g.entreTodos, u);
  else if (u.categoria === 'por_confirmar') sumar(g.porConfirmar, u);
  else if (u.miembro_id) {
    if (!g.personas.has(u.miembro_id)) g.personas.set(u.miembro_id, ceros());
    sumar(g.personas.get(u.miembro_id), u);
  }
}

// Período: 'mes' (un mes), 'anio' (un año) o 'todo'. Devuelve los meses límite ('AAAA-MM' o null).
export function limitesPeriodo(periodo, mes, anio) {
  if (periodo === 'mes') return { desde: mes, hasta: mes };
  if (periodo === 'anio') return { desde: `${anio}-01`, hasta: `${anio}-12` };
  return { desde: null, hasta: null };
}

// Suma el uso de un período, de un auto (autoId = null: los dos) y de una persona
// (miembroId = null: todos). Devuelve el total, por persona, entre todos,
// por confirmar, por auto y por mes.
export function resumirUso(uso, { desde = null, hasta = null, autoId = null, miembroId = null } = {}) {
  const r = nuevoGrupo();
  r.autos = new Map();
  r.meses = new Map();
  for (const u of uso) {
    if (desde && u.mes < desde) continue;
    if (hasta && u.mes > hasta) continue;
    if (autoId && u.auto_id !== autoId) continue;
    if (miembroId && (u.categoria !== 'persona' || u.miembro_id !== miembroId)) continue;
    agregar(r, u);
    if (!r.autos.has(u.auto_id)) r.autos.set(u.auto_id, ceros());
    sumar(r.autos.get(u.auto_id), u);
    if (!r.meses.has(u.mes)) r.meses.set(u.mes, nuevoGrupo());
    agregar(r.meses.get(u.mes), u);
  }
  return r;
}

const diaInicioMes = (mes) => Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, 1) / 864e5;

// Días que cuentan para el promedio: desde que empezaron a registrar (o desde
// el inicio del período, si es después) hasta hoy (o el fin del período).
export function diasDelPeriodo({ desde, hasta }, inicio, ahora) {
  if (!inicio) return 0;
  let a = diaDe(inicio);
  let b = diaDe(ahora);
  if (desde) a = Math.max(a, diaInicioMes(desde));
  if (hasta) b = Math.min(b, diaInicioMes(sumarMeses(hasta, 1)) - 1);
  return b >= a ? b - a + 1 : 0;
}

// Meses del período que ya pasaron o están en curso, desde el primer registro.
export function mesesDelPeriodo({ desde, hasta }, inicio, ahora) {
  if (!inicio) return [];
  let a = mesDe(inicio);
  let b = mesDe(ahora);
  if (desde && desde > a) a = desde;
  if (hasta && hasta < b) b = hasta;
  const lista = [];
  for (let m = a; m <= b; m = sumarMeses(m, 1)) lista.push(m);
  return lista;
}

// Precio por km del último estanque lleno de un auto (null si no hay).
export function precioKm(ciclos, autoId) {
  const ultimo = ciclos
    .filter((c) => c.auto_id === autoId && c.km_total > 0)
    .sort((a, b) => b.ciclo_n - a.ciclo_n)[0];
  return ultimo ? ultimo.costo / ultimo.km_total : null;
}

// Tarjeta "Cómo vas" de una persona.
export function comoVas(d, miembroId, mes) {
  const delMes = d.uso.filter((u) => u.mes === mes);
  const mios = delMes.filter((u) => u.categoria === 'persona' && u.miembro_id === miembroId);
  const manejadasPorAuto = d.autos
    .map((a) => ({ auto_id: a.id, n: mios.filter((u) => u.auto_id === a.id).reduce((s, u) => s + u.manejadas, 0) }))
    .filter((x) => x.n > 0);
  const desdePago = (d.desde_pago || []).filter((x) => x.miembro_id === miembroId);
  const sinPrecio = d.autos.map((a) => {
    const kmAuto = d.uso
      .filter((u) => u.categoria === 'persona' && u.miembro_id === miembroId && u.auto_id === a.id)
      .reduce((s, u) => s + u.km - u.km_valorizados, 0);
    return { auto_id: a.id, km: kmAuto, precio: precioKm(d.ciclos, a.id) };
  });
  const conPrecio = sinPrecio.filter((x) => x.km > 0 && x.precio !== null);
  const saldo = d.saldos.find((s) => s.miembro_id === miembroId);
  return {
    kmMes: mios.reduce((s, u) => s + u.km, 0),
    kmTotalMes: delMes.reduce((s, u) => s + u.km, 0),
    manejadasMes: manejadasPorAuto.reduce((s, x) => s + x.n, 0),
    manejadasPorAuto,
    fechaPago: desdePago[0] ? desdePago[0].desde : null,
    kmDesdePago: desdePago.reduce((s, x) => s + x.km, 0),
    kmSinPrecio: sinPrecio.reduce((s, x) => s + x.km, 0),
    kmEstimables: conPrecio.reduce((s, x) => s + x.km, 0),
    estimado: conPrecio.reduce((s, x) => s + x.km * x.precio, 0),
    saldo: saldo ? saldo.saldo : 0,
  };
}

// ---------- historial por mes ----------
// Mes ('AAAA-MM') en que empieza un elemento del historial.
export function mesDeItem(it) {
  const fecha = it.clase === 'manejada' ? it.desdeEn : it.clase === 'vacio' ? it.vacio.desdeEn : it.evento && it.evento.ocurrido_en;
  return fecha ? mesDe(fecha) : null;
}

const tienePendientes = (it) =>
  (it.clase === 'manejada' && it.porConfirmar.some((v) => v.km_pendientes > 0)) ||
  (it.clase === 'vacio' && it.vacio.km_pendientes > 0);

// Separa el historial cargado: lo de este mes (y lo que sigue en curso) en
// detalle, y lo de meses anteriores que todavía tiene km por confirmar.
export function separarHistorial(items, mesActual) {
  const esteMes = [];
  const pendientes = [];
  for (const it of items) {
    if (mesDeItem(it) === mesActual || it.estado === 'en_curso') esteMes.push(it);
    else if (tienePendientes(it)) pendientes.push(it);
  }
  return { esteMes, pendientes };
}

// Lo que el historial muestra arriba, en detalle: lo de este mes, lo que sigue en
// curso y lo que tiene km por confirmar. El detalle de un mes anterior no lo repite.
export const vaArriba = (it, mesActual) => mesDeItem(it) === mesActual || it.estado === 'en_curso' || tienePendientes(it);

// Meses anteriores de un auto, resumidos, del más nuevo al más antiguo.
export function mesesAnteriores(uso, autoId, mesActual) {
  const r = resumirUso(uso, { autoId, hasta: sumarMeses(mesActual, -1) });
  return [...r.meses.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([mes, g]) => ({ mes, ...g }));
}
