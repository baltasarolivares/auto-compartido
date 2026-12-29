// Pruebas de la lógica de la app con datos reales de muestra (node tests/logica.test.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { construirHistorial, repartoDeCarga, resumirReparto } from '../public/js/historial.js';
import { transferencias } from '../public/js/cuentas.js';
import { evaluarKm } from '../public/js/reglas.js';
import { filasMensuales, excelMensual } from '../public/js/exportar.js';
import { km, pesos, rangoFechas, serieExcel, nombreMes, sumarMeses, mesTitulo } from '../public/js/formato.js';
import {
  limitesPeriodo,
  resumirUso,
  diasDelPeriodo,
  mesesDelPeriodo,
  precioKm,
  comoVas,
  mesDeItem,
  separarHistorial,
  mesesAnteriores,
  vaArriba,
} from '../public/js/uso.js';

const d = JSON.parse(readFileSync(new URL('./muestra.json', import.meta.url)));
const mensual = JSON.parse(readFileSync(new URL('./muestra-mensual.json', import.meta.url)));
const M = Object.fromEntries(d.miembros.map((m) => [m.nombre, m.id]));
const nombre = (id) => d.miembros.find((m) => m.id === id)?.nombre;
const maxus = d.autos.find((a) => a.nombre === 'Maxus T60');
let n = 0;
const prueba = (titulo, fn) => {
  fn();
  n += 1;
  console.log('OK ', titulo);
};

prueba('formatos chilenos', () => {
  assert.equal(km(52340), '52.340');
  assert.equal(pesos(25000), '$25.000');
  assert.equal(rangoFechas('2026-12-19T13:05:00Z', '2026-12-19T15:40:00Z', new Date('2026-12-19T20:00:00Z')), 'hoy 10:05 a 12:40');
  assert.equal(serieExcel('2026-12-19T15:00:00Z'), 46375.5);
});

prueba('historial de la Maxus en orden y con cortes', () => {
  const items = construirHistorial(
    d.eventos.filter((e) => e.auto_id === maxus.id),
    d.vacios.filter((v) => v.auto_id === maxus.id),
    d.asignaciones.filter((a) => a.auto_id === maxus.id),
  );
  const resumen = items.map((it) =>
    it.clase === 'manejada'
      ? `${nombre(it.miembro)}:${it.estado}:${it.desdeKm}-${it.hastaKm ?? ''}`
      : it.clase === 'carga'
        ? `carga:${it.evento.odometro}`
        : `${it.clase}:${it.vacio ? `${it.vacio.km_desde}-${it.vacio.km_hasta}` : ''}`,
  );
  assert.deepEqual(resumen, [
    'Balta:en_curso:52450-',
    'carga:52450',
    'Balta:cortada:52410-52450',
    'Magi:cerrada_por_otro:52300-52410',
    'vacio:52260-52300',
    'Cande:terminada:52200-52260',
    'carga:52200',
    'Cande:cortada:52120-52200',
    'Balta:terminada:52000-52120',
    'carga:52000',
  ]);
  const magi = items.find((it) => it.clase === 'manejada' && nombre(it.miembro) === 'Magi');
  assert.equal(magi.calza, false);
  assert.equal(nombre(magi.cerradaPor), 'Balta');
  assert.equal(magi.porConfirmar.length, 1);
  assert.equal(magi.porConfirmar[0].km_pendientes, 110);
  assert.equal(nombre(magi.porConfirmar[0].sugerido), 'Magi');
  const vacio = items.find((it) => it.clase === 'vacio');
  assert.equal(vacio.vacio.asignaciones.length, 1);
  assert.equal(nombre(vacio.vacio.asignaciones[0].miembro_id), 'Cande');
  const cande = items.filter((it) => it.clase === 'manejada' && nombre(it.miembro) === 'Cande');
  assert.equal(cande[0].trasCarga, true);
  assert.equal(cande[1].calza, true);
  assert.deepEqual(cande[0].ids, cande[1].ids, 'las dos partes comparten la manejada completa');
  assert.equal(cande[0].ids.length, 2);
});

prueba('reparto de la boleta de Cande', () => {
  const carga = d.eventos.find((e) => e.tipo === 'carga' && e.odometro === 52200);
  const rep = repartoDeCarga(carga, d.ciclos, d.reparto);
  assert.equal(rep.ciclo.km_total, 200);
  const g = resumirReparto(rep.filas).map((x) => `${nombre(x.miembro_id)}:${x.km}:${Math.round(x.monto)}`);
  assert.deepEqual(g, ['Balta:120:15000', 'Cande:80:10000']);
  const inicial = repartoDeCarga(d.eventos.find((e) => e.tipo === 'carga' && e.odometro === 52000), d.ciclos, d.reparto);
  assert.equal(inicial.inicial, true);
});

prueba('transferencias para quedar a mano', () => {
  const t = transferencias(d.saldos).map((x) => `${nombre(x.de)}>${nombre(x.a)}:${x.monto}`);
  assert.deepEqual(t, ['Cleme>Magi:30000', 'Cleme>Cande:5000', 'Balta>Cande:10000']);
});

prueba('mensajes del odómetro', () => {
  const libre = { ultimo_odometro: 52260, tenedor: null, manejada_desde_km: null };
  assert.equal(evaluarKm('iniciar', '52260', libre).tipo, 'ok');
  const noCalza = evaluarKm('iniciar', '52300', libre);
  assert.equal(noCalza.tipo, 'mal');
  assert.equal(noCalza.puede, true);
  assert.match(noCalza.texto, /40 km sin registrar/);
  assert.equal(evaluarKm('iniciar', '52000', libre).puede, false);
  assert.match(evaluarKm('iniciar', '60000', libre).texto, /mucha diferencia/);
  const ocupado = { ultimo_odometro: 52300, tenedor: M.Magi, manejada_desde_km: 52300 };
  assert.match(evaluarKm('relevo', '52410', ocupado, nombre).texto, /^Magi: 110 km quedan por confirmar/);
  const mia = { ultimo_odometro: 52410, tenedor: M.Balta, manejada_desde_km: 52410 };
  assert.match(evaluarKm('terminar', '52500', mia).texto, /Recorriste 90 km/);
  assert.match(evaluarKm('carga', '52450', mia).texto, /Llevas 40 km/);
  assert.equal(evaluarKm('carga', '52400', mia).puede, true);
  assert.equal(evaluarKm('iniciar', '', libre).puede, false);
});

prueba('historial mensual con cargas entre medio y corte por mes', () => {
  assert.equal(nombreMes('2026-12'), 'diciembre 2026');
  const filas = filasMensuales(mensual.historial, mensual.cortes);
  const titulos = filas.filter((f) => f.estilo === 'titulo').map((f) => f.valores[0]);
  assert.deepEqual(titulos, ['Noviembre 2026', 'Corte de noviembre 2026', 'Diciembre 2026', 'Corte de diciembre 2026']);
  const nov = filas.slice(1, filas.findIndex((f) => f.valores && f.valores[0] === 'Corte de noviembre 2026'));
  assert.deepEqual(nov.map((f) => `${f[0]}|${f[5]}`), [
    'Cleme|Manejada', 'Magi|Carga de bencina', 'Cleme|Carga de bencina', 'Balta|Manejada', 'Cande|Manejada',
  ]);
  const balta = nov[3];
  assert.equal(balta[1], 120);
  assert.equal(balta[3], 15000);
  assert.equal(balta[4], 125);
  assert.match(nov[2][8], /punto de partida/);
  const corteNov = filas.filter((f) => f.estilo === 'total' && f.valores[6] !== undefined).slice(0, 4).map((f) => `${f.valores[0]}:${f.valores[1]}:${f.valores[3]}:${f.valores[6] ?? ''}`);
  assert.deepEqual(corteNov, ['Balta:120:15000:', 'Cande:80:10000:', 'Cleme:80:30000:', 'Magi:0:0:30000']);
  const porConfirmar = filas.find((f) => Array.isArray(f) && f[5] === 'Km por confirmar');
  assert.match(porConfirmar[8], /Probable: Magi/);
  writeFileSync(new URL('./muestra.xlsx', import.meta.url), excelMensual(mensual.historial, mensual.cortes));
});

// ---------- uso y meses resumidos ----------
// Mismo escenario que se probó en Supabase (en una transacción que se deshizo):
// un auto, dos personas, boletas en octubre y noviembre, un pago el 15 de diciembre.
const X = 'persona-x';
const Y = 'persona-y';
const AUTO = 'auto-1';
const OTRO = 'auto-2';
const fila = (mes, auto_id, miembro_id, categoria, km, km_valorizados, monto, boletas, n_cargas, manejadas) => ({
  mes, auto_id, miembro_id, categoria, km, km_valorizados, monto, boletas, n_cargas, manejadas,
});
const uso = [
  fila('2026-10', AUTO, X, 'persona', 80, 80, 58000, 50000, 1, 1),
  fila('2026-11', AUTO, X, 'persona', 50, 40, 10667, 40000, 1, 1),
  fila('2026-11', AUTO, Y, 'persona', 80, 80, 21333, 0, 0, 1),
  fila('2026-12', AUTO, X, 'persona', 20, 0, 0, 0, 0, 1),
  fila('2026-12', AUTO, Y, 'persona', 40, 0, 0, 0, 0, 2),
  fila('2026-12', OTRO, Y, 'persona', 30, 0, 0, 0, 0, 1),
  fila('2026-12', OTRO, null, 'por_confirmar', 10, 0, 0, 0, 0, 0),
  fila('2027-01', AUTO, null, 'entre_todos', 6, 0, 0, 0, 0, 0),
];

prueba('uso por mes, año y auto', () => {
  const dic = resumirUso(uso, limitesPeriodo('mes', '2026-12', '2026'));
  assert.equal(dic.total.km, 100);
  assert.equal(dic.total.manejadas, 4);
  assert.equal(dic.personas.get(Y).km, 70);
  assert.equal(dic.porConfirmar.km, 10);
  assert.equal(dic.autos.get(OTRO).km, 40);
  const anio = resumirUso(uso, { ...limitesPeriodo('anio', '2026-12', '2026'), autoId: AUTO });
  assert.equal(anio.total.km, 270);
  assert.equal(anio.total.boletas, 90000);
  assert.equal(anio.total.monto, 90000, 'lo cobrado calza con las boletas que cerraron ciclo');
  assert.equal(anio.total.km_valorizados, 200);
  assert.deepEqual([...anio.meses.keys()], ['2026-10', '2026-11', '2026-12']);
  const todo = resumirUso(uso, limitesPeriodo('todo'));
  assert.equal(todo.total.km, 316);
  assert.equal(todo.entreTodos.km, 6);
  const soloY = resumirUso(uso, { miembroId: Y });
  assert.equal(soloY.total.km, 150, 'solo lo de Y: sin entre todos ni por confirmar');
  assert.equal(soloY.total.manejadas, 4);
  assert.equal(soloY.autos.get(OTRO).km, 30);
});

prueba('días y meses del período', () => {
  const inicio = '2026-12-20T15:03:32Z'; // 20 dic, 12:03 en Santiago
  const ahora = '2026-12-29T18:00:00Z';
  assert.equal(diasDelPeriodo(limitesPeriodo('mes', '2026-12'), inicio, ahora), 10);
  assert.equal(diasDelPeriodo(limitesPeriodo('mes', '2026-11'), inicio, ahora), 0);
  assert.equal(diasDelPeriodo(limitesPeriodo('mes', '2026-11'), '2026-10-30T13:00:00Z', ahora), 30);
  assert.equal(diasDelPeriodo(limitesPeriodo('todo'), '2026-10-30T13:00:00Z', ahora), 61);
  assert.deepEqual(mesesDelPeriodo(limitesPeriodo('anio', null, '2026'), '2026-10-30T13:00:00Z', ahora), ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(mesesDelPeriodo(limitesPeriodo('todo'), '2026-11-15T13:00:00Z', '2027-02-01T13:00:00Z'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.equal(sumarMeses('2026-12', 1), '2027-01');
  assert.equal(mesTitulo('2027-01'), 'Enero 2027');
});

prueba('cómo vas: km del mes, desde el último pago y sin precio', () => {
  const d0 = {
    uso,
    autos: [{ id: AUTO, nombre: 'Maxus T60' }, { id: OTRO, nombre: 'Subaru XV' }],
    ciclos: [
      { auto_id: AUTO, ciclo_n: 1, km_total: 50, costo: 50000 },
      { auto_id: AUTO, ciclo_n: 2, km_total: 150, costo: 40000 },
    ],
    saldos: [{ miembro_id: Y, saldo: -16333 }],
    desde_pago: [
      { miembro_id: Y, desde: '2026-12-15T15:00:00Z', auto_id: AUTO, km: 0 },
      { miembro_id: Y, desde: '2026-12-15T15:00:00Z', auto_id: OTRO, km: 30 },
    ],
  };
  const r = comoVas(d0, Y, '2026-12');
  assert.equal(r.kmMes, 70);
  assert.equal(r.kmTotalMes, 100);
  assert.equal(r.manejadasMes, 3);
  assert.deepEqual(r.manejadasPorAuto.map((x) => `${x.auto_id}:${x.n}`), ['auto-1:2', 'auto-2:1']);
  assert.equal(r.fechaPago, '2026-12-15T15:00:00Z');
  assert.equal(r.kmDesdePago, 30);
  assert.equal(r.kmSinPrecio, 70, '40 km en el auto 1 y 30 en el auto 2');
  assert.equal(r.kmEstimables, 40, 'solo el auto 1 tiene precio del último estanque');
  assert.equal(Math.round(r.estimado), 10667);
  assert.equal(r.saldo, -16333);
  assert.equal(precioKm(d0.ciclos, OTRO), null);
});

prueba('historial: este mes en detalle y meses anteriores resumidos', () => {
  const items = construirHistorial(
    d.eventos.filter((e) => e.auto_id === maxus.id),
    d.vacios.filter((v) => v.auto_id === maxus.id),
    d.asignaciones.filter((a) => a.auto_id === maxus.id),
  );
  const { esteMes, pendientes } = separarHistorial(items, '2026-12');
  const etiqueta = (it) => (it.clase === 'manejada' ? `${nombre(it.miembro)}:${it.estado}` : `${it.clase}:${mesDeItem(it)}`);
  assert.deepEqual(esteMes.map(etiqueta), [
    'Balta:en_curso', 'carga:2026-12', 'Balta:cortada', 'Magi:cerrada_por_otro', 'vacio:2026-12', 'Cande:terminada', 'carga:2026-12',
  ]);
  assert.equal(pendientes.length, 0, 'lo de noviembre no tiene km por confirmar: queda solo en su resumen');
  const enero = separarHistorial(items, '2027-01');
  assert.deepEqual(enero.esteMes.map(etiqueta), ['Balta:en_curso'], 'la manejada abierta sigue arriba aunque empezó antes');
  assert.deepEqual(enero.pendientes.map(etiqueta), ['Magi:cerrada_por_otro'], 'los km por confirmar de diciembre siguen a la vista');
  const detalleDic = items.filter((it) => mesDeItem(it) === '2026-12' && !vaArriba(it, '2027-01'));
  assert.deepEqual(
    detalleDic.map(etiqueta),
    ['carga:2026-12', 'Balta:cortada', 'vacio:2026-12', 'Cande:terminada', 'carga:2026-12'],
    'el detalle de diciembre no repite lo que ya está arriba (en curso y por confirmar)',
  );
  const meses = mesesAnteriores(uso, AUTO, '2027-01');
  assert.deepEqual(meses.map((m) => `${m.mes}:${m.total.km}`), ['2026-12:60', '2026-11:130', '2026-10:80']);
  assert.equal(meses[1].personas.get(Y).monto, 21333);
});

console.log(`\n${n} pruebas OK`);
