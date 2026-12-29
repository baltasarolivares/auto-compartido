// Llamadas a Supabase (REST y Storage) con fetch, sin librerías.
import { SUPABASE_URL, SUPABASE_KEY, LIMITE_EVENTOS } from './config.js';

export class ErrorApi extends Error {
  constructor(mensaje, codigo, status) {
    super(mensaje);
    this.codigo = codigo;
    this.status = status;
  }
}

async function pedir(ruta, { metodo = 'GET', cuerpo, cabeceras = {}, crudo = false } = {}) {
  let res;
  try {
    res = await fetch(SUPABASE_URL + ruta, {
      method: metodo,
      headers: {
        apikey: SUPABASE_KEY,
        ...(cuerpo !== undefined && !crudo ? { 'Content-Type': 'application/json' } : {}),
        ...cabeceras,
      },
      body: cuerpo === undefined ? undefined : crudo ? cuerpo : JSON.stringify(cuerpo),
    });
  } catch {
    throw new ErrorApi('No hay conexión. Revisa la señal e intenta de nuevo.', 'RED', 0);
  }
  const texto = await res.text();
  let datos = null;
  if (texto) {
    try {
      datos = JSON.parse(texto);
    } catch {
      datos = texto;
    }
  }
  if (!res.ok) {
    const bruto = String((datos && (datos.message || datos.error)) || `Error ${res.status}`);
    const m = bruto.match(/^([A-Z_]+):\s*(.*)$/);
    const mensaje = m ? m[2].charAt(0).toUpperCase() + m[2].slice(1) + '.' : 'No se pudo guardar. Intenta de nuevo.';
    throw new ErrorApi(mensaje, m ? m[1] : 'ERROR', res.status);
  }
  return datos;
}

// Todo lo que la app necesita. limite = null trae el historial completo.
export function estado(limite = LIMITE_EVENTOS) {
  return pedir('/rest/v1/rpc/app_estado', { metodo: 'POST', cuerpo: { p_limite: limite } });
}

// Detalle de un mes de un auto, para abrirlo desde su resumen (mes = 'AAAA-MM').
export function detalleMes(autoId, mes) {
  return pedir('/rest/v1/rpc/app_mes', { metodo: 'POST', cuerpo: { p_auto_id: autoId, p_mes: mes } });
}

// Historial mensual guardado en Supabase (vista v_historial_mensual). mes = 'AAAA-MM' o null para todo.
export function historialMensual(mes = null) {
  const filtro = mes ? `&mes=eq.${encodeURIComponent(mes)}` : '';
  return pedir(`/rest/v1/v_historial_mensual?select=*${filtro}&order=fecha.asc,km_hasta.asc`);
}

// Corte mensual por persona (vista v_corte_mensual), del mes más nuevo al más antiguo.
export function cortesMensuales() {
  return pedir('/rest/v1/v_corte_mensual?select=*&order=mes.desc,nombre.asc');
}

export async function insertar(tabla, fila) {
  const filas = await pedir(`/rest/v1/${tabla}`, {
    metodo: 'POST',
    cuerpo: fila,
    cabeceras: { Prefer: 'return=representation' },
  });
  return filas[0];
}

export async function borrar(tabla, ids) {
  const limpios = ids.filter(Boolean);
  if (!limpios.length) return [];
  return pedir(`/rest/v1/${tabla}?id=in.(${limpios.join(',')})`, {
    metodo: 'DELETE',
    cabeceras: { Prefer: 'return=representation' },
  });
}

// Cierra la manejada abierta de otra persona y comienza la propia, en una sola operación.
export function cerrarYComenzar({ autoId, miembroId, odometro, fotoPath = null }) {
  return pedir('/rest/v1/rpc/cerrar_y_comenzar', {
    metodo: 'POST',
    cuerpo: { p_auto_id: autoId, p_miembro_id: miembroId, p_odometro: odometro, p_foto_path: fotoPath },
  });
}

export async function subirFoto(ruta, blob) {
  await pedir(`/storage/v1/object/fotos/${ruta}`, {
    metodo: 'POST',
    cuerpo: blob,
    crudo: true,
    cabeceras: { 'Content-Type': blob.type || 'image/jpeg' },
  });
  return ruta;
}

export const urlFoto = (ruta) => `${SUPABASE_URL}/storage/v1/object/public/fotos/${ruta}`;
