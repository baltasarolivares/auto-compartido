// Historial mensual como tabla: quién manejó, km, fecha, monto y $ por km,
// con las cargas de bencina entre medio y el corte de cada mes por persona.
// Los datos vienen de las vistas v_historial_mensual y v_corte_mensual de Supabase.
import { crearXlsx } from './xlsx.js';
import { serieExcel, km, nombreMes } from './formato.js';

const TIPOS = {
  manejada: 'Manejada',
  carga: 'Carga de bencina',
  km_confirmados: 'Km confirmados',
  km_entre_todos: 'Km repartidos entre todos',
  km_por_confirmar: 'Km por confirmar',
};

export const COLUMNAS = [
  { titulo: 'Nombre', ancho: 16 },
  { titulo: 'Km manejados', ancho: 13, tipo: 'numero' },
  { titulo: 'Fecha', ancho: 17, tipo: 'fecha' },
  { titulo: 'Monto', ancho: 12, tipo: 'pesos' },
  { titulo: '$ por km', ancho: 10, tipo: 'pesos' },
  { titulo: 'Tipo', ancho: 24 },
  { titulo: 'Boleta', ancho: 12, tipo: 'pesos' },
  { titulo: 'Auto', ancho: 12 },
  { titulo: 'Detalle', ancho: 58 },
];

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const rango = (c) => (c.miembro_id ? 0 : c.nombre === 'Entre todos' ? 1 : 2);

export function filasMensuales(historial, cortes) {
  const meses = [...new Set(historial.map((h) => h.mes))].sort();
  const filas = [];
  for (const mes of meses) {
    filas.push({ estilo: 'titulo', valores: [capital(nombreMes(mes))] });
    for (const h of historial.filter((x) => x.mes === mes)) {
      filas.push([
        h.nombre ?? '',
        h.tipo === 'carga' ? null : h.km,
        serieExcel(h.fecha),
        h.monto,
        h.precio_km === null || h.precio_km === undefined ? null : Number(h.precio_km),
        TIPOS[h.tipo] || h.tipo,
        h.boleta,
        h.auto,
        h.detalle ?? '',
      ]);
    }
    filas.push({ estilo: 'titulo', valores: [`Corte de ${nombreMes(mes)}`] });
    const delMes = cortes
      .filter((c) => c.mes === mes)
      .sort((a, b) => rango(a) - rango(b) || String(a.nombre).localeCompare(String(b.nombre)));
    for (const c of delMes) {
      const sinValorizar = c.km - c.km_valorizados;
      const notas = [];
      if (c.n_cargas) notas.push(`${c.n_cargas} ${c.n_cargas === 1 ? 'carga' : 'cargas'} de bencina`);
      if (sinValorizar > 0) notas.push(`${km(sinValorizar)} km se valorizan con la próxima boleta`);
      filas.push({
        estilo: 'total',
        valores: [
          c.nombre,
          c.km,
          null,
          c.monto,
          c.km_valorizados ? Math.round(c.monto / c.km_valorizados) : null,
          'Total del mes',
          c.boletas || null,
          '',
          notas.join('. '),
        ],
      });
    }
    filas.push([]);
  }
  return filas;
}

export function excelMensual(historial, cortes) {
  return crearXlsx([{ nombre: 'Historial mensual', columnas: COLUMNAS, filas: filasMensuales(historial, cortes) }]);
}
