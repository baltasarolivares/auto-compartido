// Crea un escenario realista con la llave pública, guarda la respuesta de app_estado
// como muestra (tests/muestra.json y tests/muestra-completa.json) y lo borra todo.
import { writeFileSync } from 'node:fs';

const URL_BASE = 'https://fpougkrqnadnxkrpimli.supabase.co';
const KEY = 'sb_publishable_lkHO6Oi2-u94TO79GfglUA_4UORrgBN';

async function api(ruta, metodo = 'GET', cuerpo, cabeceras = {}) {
  const res = await fetch(URL_BASE + ruta, {
    method: metodo,
    headers: { apikey: KEY, 'Content-Type': 'application/json', ...cabeceras },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await res.text();
  const datos = texto ? JSON.parse(texto) : null;
  if (!res.ok) throw new Error(`${ruta} ${res.status} ${texto}`);
  return datos;
}
const rpc = (fn, args = {}) => api(`/rest/v1/rpc/${fn}`, 'POST', args);
const insertar = async (tabla, fila) => (await api(`/rest/v1/${tabla}`, 'POST', fila, { Prefer: 'return=representation' }))[0];
const borrar = (tabla, ids) => api(`/rest/v1/${tabla}?id=in.(${ids.join(',')})`, 'DELETE', undefined, { Prefer: 'return=representation' });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

const creados = { asignaciones_vacio: [], pagos: [], cargas: [], registros: [] };
let ok = true;
try {
  const e0 = await rpc('app_estado');
  const M = Object.fromEntries(e0.miembros.map((m) => [m.nombre, m.id]));
  const A = Object.fromEntries(e0.autos.map((a) => [a.nombre, a.id]));
  const maxus = A['Maxus T60'];
  const subaru = A['Subaru XV'];
  const reg = async (auto, quien, tipo, km, fecha) => {
    const f = await insertar('registros', { auto_id: auto, miembro_id: quien, tipo, odometro: km, creado_por: quien, ...(fecha ? { registrado_en: fecha } : {}) });
    creados.registros.push(f.id);
    await pausa(120);
    return f;
  };
  const carga = async (auto, quien, km, monto, lleno = true, fecha) => {
    const f = await insertar('cargas', { auto_id: auto, pagado_por: quien, monto, odometro: km, estanque_lleno: lleno, creado_por: quien, ...(fecha ? { cargado_en: fecha } : {}) });
    creados.cargas.push(f.id);
    await pausa(120);
    return f;
  };

  // Maxus
  await carga(maxus, M.Cleme, 52000, 60000, true, '2026-11-28T10:00:00-03:00');
  await reg(maxus, M.Balta, 'toma', 52000, '2026-11-28T10:30:00-03:00');
  await reg(maxus, M.Balta, 'deja', 52120, '2026-11-28T18:00:00-03:00');
  await reg(maxus, M.Cande, 'toma', 52120, '2026-11-30T09:00:00-03:00');
  await carga(maxus, M.Cande, 52200, 25000, true, '2026-12-01T12:00:00-03:00');
  await reg(maxus, M.Cande, 'deja', 52260, '2026-12-01T19:00:00-03:00');
  await reg(maxus, M.Magi, 'toma', 52300, '2026-12-05T08:00:00-03:00'); // no calza: 40 km sin registrar
  const relevo = await rpc('cerrar_y_comenzar', { p_auto_id: maxus, p_miembro_id: M.Balta, p_odometro: 52410 });
  creados.registros.push(relevo.deja_id, relevo.toma_id);
  await pausa(120);
  await carga(maxus, M.Balta, 52450, 10000, false); // carga parcial

  // Subaru
  await reg(subaru, M.Cleme, 'toma', 31000, '2026-11-20T10:00:00-03:00');
  await reg(subaru, M.Cleme, 'deja', 31080, '2026-11-20T20:00:00-03:00');
  await carga(subaru, M.Magi, 31080, 30000, true, '2026-11-21T09:00:00-03:00');

  // Cande confirma el tramo de 40 km; Balta le paga algo a Cleme
  const asig = await insertar('asignaciones_vacio', { auto_id: maxus, km_desde: 52260, km_hasta: 52300, miembro_id: M.Cande, creado_por: M.Cande });
  creados.asignaciones_vacio.push(asig.id);
  const pago = await insertar('pagos', { de_miembro: M.Balta, a_miembro: M.Cleme, monto: 5000, creado_por: M.Balta });
  creados.pagos.push(pago.id);

  const muestra = await rpc('app_estado');
  const completa = await rpc('app_estado', { p_limite: null });
  writeFileSync(new URL('./muestra.json', import.meta.url), JSON.stringify(muestra, null, 2));
  const historial = await api('/rest/v1/v_historial_mensual?select=*&order=fecha.asc,km_hasta.asc');
  const cortes = await api('/rest/v1/v_corte_mensual?select=*&order=mes.desc,nombre.asc');
  writeFileSync(new URL('./muestra-mensual.json', import.meta.url), JSON.stringify({ historial, cortes }, null, 2));
  for (const h of historial) console.log(`  ${h.mes} ${h.auto.padEnd(9)} ${h.tipo.padEnd(16)} ${String(h.nombre).padEnd(13)} km=${h.km ?? ''} $=${h.monto ?? ''} $/km=${h.precio_km ?? ''} boleta=${h.boleta ?? ''} | ${h.detalle ?? ''}`);
  for (const c of cortes) console.log(`  CORTE ${c.mes} ${String(c.nombre).padEnd(13)} km=${c.km} valorizados=${c.km_valorizados} $=${c.monto} boletas=${c.boletas}`);
  writeFileSync(new URL('./muestra-completa.json', import.meta.url), JSON.stringify(completa, null, 2));

  const maxusEstado = muestra.autos.find((a) => a.id === maxus);
  console.log('Maxus: tenedor', maxusEstado.tenedor === M.Balta ? 'Balta' : maxusEstado.tenedor, 'desde', maxusEstado.manejada_desde_km, 'último', maxusEstado.ultimo_odometro);
  console.log('Vacíos:', muestra.vacios.map((v) => `${v.km_desde}-${v.km_hasta} ${v.estado} sug=${Object.keys(M).find((k) => M[k] === v.sugerido) ?? '-'}`).join(' | '));
  console.log('Ciclos:', muestra.ciclos.map((c) => `#${c.ciclo_n} ${c.km_desde}-${c.km_hasta} $${c.costo} (${c.n_cargas})`).join(' | '));
  console.log('Saldos:', muestra.saldos.map((s) => `${s.nombre} ${s.saldo}`).join(', '));
  console.log('Pendientes:', JSON.stringify(muestra.pendientes));
} catch (e) {
  ok = false;
  console.error('ERROR', e.message);
} finally {
  for (const tabla of ['asignaciones_vacio', 'pagos', 'cargas', 'registros']) {
    if (creados[tabla].length) {
      const r = await borrar(tabla, creados[tabla]);
      console.log(`limpieza ${tabla}: ${r.length}/${creados[tabla].length}`);
    }
  }
  process.exit(ok ? 0 : 1);
}
