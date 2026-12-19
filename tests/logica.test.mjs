// Pruebas de la lógica de la app con datos reales de muestra (node tests/logica.test.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { construirHistorial, repartoDeCarga, resumirReparto } from '../public/js/historial.js';
import { transferencias } from '../public/js/cuentas.js';
import { evaluarKm } from '../public/js/reglas.js';
import { filasMensuales, excelMensual } from '../public/js/exportar.js';
import { km, pesos, rangoFechas, serieExcel, nombreMes } from '../public/js/formato.js';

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

console.log(`\n${n} pruebas OK`);
