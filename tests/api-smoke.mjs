// Prueba real contra Supabase con la llave pública (la misma que usa la app).
// Crea registros de prueba en el Subaru XV y los borra al final.
const URL_BASE = 'https://fpougkrqnadnxkrpimli.supabase.co';
const KEY = 'sb_publishable_lkHO6Oi2-u94TO79GfglUA_4UORrgBN';

let fallos = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FALLA'} ${msg}`); if (!cond) fallos++; };

async function api(path, { method = 'GET', body, headers = {}, raw } = {}) {
  const res = await fetch(URL_BASE + path, {
    method,
    headers: { apikey: KEY, ...(body !== undefined && !raw ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

const rpc = (fn, args = {}) => api(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args });
const insertar = (tabla, fila) => api(`/rest/v1/${tabla}`, { method: 'POST', body: fila, headers: { Prefer: 'return=representation' } });
const borrar = (tabla, ids) => api(`/rest/v1/${tabla}?id=in.(${ids.join(',')})`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });

const creados = { registros: [], cargas: [], asignaciones_vacio: [], pagos: [] };

try {
  // 1) Estado inicial
  let r = await rpc('app_estado');
  ok(r.status === 200, `app_estado responde (status ${r.status})`);
  const est = r.data;
  const miembro = Object.fromEntries(est.miembros.map((m) => [m.nombre, m.id]));
  const subaru = est.autos.find((a) => a.nombre === 'Subaru XV');
  ok(est.miembros.length === 4 && subaru, `hay 4 miembros (${est.miembros.map((m) => m.nombre).join(', ')}) y el Subaru`);
  ok(est.autos[0].nombre === 'Maxus T60', 'la Maxus aparece primero');

  // 2) Balta inicia
  r = await insertar('registros', { auto_id: subaru.id, miembro_id: miembro.Balta, tipo: 'toma', odometro: 1000, creado_por: miembro.Balta });
  ok(r.status === 201, `Balta inicia en 1000 (status ${r.status})`);
  creados.registros.push(r.data?.[0]?.id);

  // 3) Cande no puede iniciar mientras Balta maneja
  r = await insertar('registros', { auto_id: subaru.id, miembro_id: miembro.Cande, tipo: 'toma', odometro: 1000, creado_por: miembro.Cande });
  ok(r.status >= 400 && String(r.data?.message).startsWith('MANEJADA_EN_CURSO'), `bloquea segunda manejada: ${r.data?.message}`);

  // 4) Cande cierra la de Balta y comienza la suya en 1100
  r = await rpc('cerrar_y_comenzar', { p_auto_id: subaru.id, p_miembro_id: miembro.Cande, p_odometro: 1100 });
  ok(r.status === 200 && r.data?.deja_id && r.data?.toma_id, `cerrar_y_comenzar (status ${r.status})`);
  creados.registros.push(r.data?.deja_id, r.data?.toma_id);

  // 5) Cande carga bencina en medio de su manejada
  r = await insertar('cargas', { auto_id: subaru.id, pagado_por: miembro.Cande, monto: 20000, odometro: 1150, estanque_lleno: true, creado_por: miembro.Cande });
  ok(r.status === 201, `carga en 1150 (status ${r.status})`);
  creados.cargas.push(r.data?.[0]?.id);

  // 6) Cande termina en 1200
  r = await insertar('registros', { auto_id: subaru.id, miembro_id: miembro.Cande, tipo: 'deja', odometro: 1200, creado_por: miembro.Cande });
  ok(r.status === 201, `Cande termina en 1200 (status ${r.status})`);
  creados.registros.push(r.data?.[0]?.id);

  // 7) No se puede terminar dos veces; 8) no se acepta km menor
  r = await insertar('registros', { auto_id: subaru.id, miembro_id: miembro.Cande, tipo: 'deja', odometro: 1250, creado_por: miembro.Cande });
  ok(r.status >= 400 && String(r.data?.message).startsWith('SIN_MANEJADA'), `bloquea terminar sin manejada: ${r.data?.message}`);
  r = await insertar('registros', { auto_id: subaru.id, miembro_id: miembro.Cleme, tipo: 'toma', odometro: 1190, creado_por: miembro.Cleme });
  ok(r.status >= 400 && String(r.data?.message).startsWith('KM_MENOR'), `bloquea km menor: ${r.data?.message}`);

  // 9) Estado: auto libre, vacío 1000–1100 por confirmar con Balta como probable
  r = await rpc('app_estado');
  let s = r.data;
  let auto = s.autos.find((a) => a.id === subaru.id);
  ok(auto.tenedor === null && auto.ultimo_odometro === 1200, 'el Subaru queda libre en 1200');
  let vac = s.vacios.find((v) => v.auto_id === subaru.id && v.km_desde === 1000 && v.km_hasta === 1100);
  ok(vac && vac.sugerido === miembro.Balta && vac.estado === 'pendiente', `vacío 1000–1100 por confirmar, probable Balta (${JSON.stringify(vac && { estado: vac.estado })})`);
  const evs = s.eventos.filter((e) => e.auto_id === subaru.id);
  ok(evs.map((e) => e.tipo).join(',') === 'toma,deja,toma,carga,deja', `orden de eventos: ${evs.map((e) => `${e.tipo}@${e.odometro}`).join(' ')}`);
  ok(evs[1].confirmado === false && evs[4].confirmado === true, 'la deja de Balta quedó sin confirmar; la de Cande, confirmada');

  // 10) Balta confirma "sí fui yo"
  r = await insertar('asignaciones_vacio', { auto_id: subaru.id, km_desde: 1000, km_hasta: 1100, miembro_id: miembro.Balta, creado_por: miembro.Balta });
  ok(r.status === 201, `Balta confirma el vacío (status ${r.status})`);
  creados.asignaciones_vacio.push(r.data?.[0]?.id);
  r = await rpc('app_estado');
  s = r.data;
  vac = s.vacios.find((v) => v.auto_id === subaru.id && v.km_desde === 1000);
  ok(vac && vac.estado === 'resuelto', 'el vacío queda resuelto');
  const ciclo = s.ciclos.find((c) => c.auto_id === subaru.id && c.km_total > 0);
  ok(ciclo && ciclo.km_desde === 1000 && ciclo.km_hasta === 1150 && ciclo.costo === 20000, `ciclo 1000–1150 por $20.000 (${JSON.stringify(ciclo && { d: ciclo.km_desde, h: ciclo.km_hasta, c: ciclo.costo })})`);
  const saldo = Object.fromEntries(s.saldos.map((x) => [x.nombre, x.saldo]));
  ok(saldo.Balta === -13333 && saldo.Cande === 13333, `saldos: Balta ${saldo.Balta}, Cande ${saldo.Cande} (esperado −13.333 / +13.333)`);

  // 11) Pago y borrado
  r = await insertar('pagos', { de_miembro: miembro.Balta, a_miembro: miembro.Cande, monto: 13333, creado_por: miembro.Balta });
  ok(r.status === 201, `pago registrado (status ${r.status})`);
  creados.pagos.push(r.data?.[0]?.id);

  // 12) Foto: subir al bucket
  const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
  r = await api('/storage/v1/object/fotos/pruebas/prueba-api.jpg', { method: 'POST', body: jpg, raw: true, headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'true' } });
  ok(r.status === 200, `sube foto al bucket (status ${r.status} ${JSON.stringify(r.data)})`);
  const pub = await fetch(`${URL_BASE}/storage/v1/object/public/fotos/pruebas/prueba-api.jpg`);
  ok(pub.status === 200, `la foto se ve con link público (status ${pub.status})`);
  r = await api('/storage/v1/object/fotos', { method: 'DELETE', body: { prefixes: ['pruebas/prueba-api.jpg'] } });
  console.log(`     borrar foto de prueba: status ${r.status} ${JSON.stringify(r.data).slice(0, 120)}`);
} catch (e) {
  fallos++;
  console.error('ERROR', e);
} finally {
  // Limpieza (orden: asignaciones, pagos, cargas, registros)
  for (const tabla of ['asignaciones_vacio', 'pagos', 'cargas', 'registros']) {
    const ids = creados[tabla].filter(Boolean);
    if (!ids.length) continue;
    const r = await borrar(tabla, ids);
    ok(r.status === 200 && Array.isArray(r.data) && r.data.length === ids.length, `limpieza ${tabla}: ${r.data?.length ?? 0}/${ids.length}`);
  }
  console.log(fallos ? `\n${fallos} falla(s)` : '\nTodo bien');
  process.exit(fallos ? 1 : 0);
}
