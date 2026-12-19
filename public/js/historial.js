// Arma el historial de un auto a partir de sus eventos ordenados por kilometraje.
// Devuelve elementos del más nuevo al más antiguo:
//  - manejada: un tramo de manejada (una carga de bencina la corta en dos)
//  - carga: una boleta de bencina
//  - vacio: km que nadie registró mientras no había manejada en curso
//  - suelto: un término sin inicio (datos antiguos o borrados a medias)
export function construirHistorial(eventos, vacios = [], asignaciones = []) {
  const porRango = new Map(vacios.map((v) => [`${v.km_desde}-${v.km_hasta}`, v]));
  const asignacionesDe = (v) =>
    asignaciones.filter((a) => a.auto_id === v.auto_id && a.km_desde < v.km_hasta && a.km_hasta > v.km_desde);
  const items = [];
  const idsViaje = new Map();
  let abierta = null;
  let prev = null;
  let viaje = 0;

  for (const e of eventos) {
    if (prev && e.odometro > prev.odometro) {
      const v = porRango.get(`${prev.odometro}-${e.odometro}`);
      if (v) {
        const vacio = { ...v, asignaciones: asignacionesDe(v), desdeEn: prev.ocurrido_en, hastaEn: e.ocurrido_en };
        if (abierta) abierta.porConfirmar.push(vacio);
        else items.push({ clase: 'vacio', vacio, orden: e.n - 0.5 });
      }
    }

    if (e.tipo === 'toma') {
      if (abierta) {
        items.push({ ...abierta, hastaKm: e.odometro, hastaEn: e.ocurrido_en, estado: 'sin_termino', orden: e.n - 0.75 });
      }
      viaje += 1;
      idsViaje.set(viaje, [e.id]);
      abierta = {
        clase: 'manejada',
        viaje,
        miembro: e.miembro_id,
        desdeKm: e.odometro,
        desdeEn: e.ocurrido_en,
        hastaKm: null,
        hastaEn: null,
        calza: prev ? prev.odometro === e.odometro : null,
        kmAntes: prev ? prev.odometro : null,
        trasCarga: false,
        porConfirmar: [],
        estado: 'en_curso',
        cerradaPor: null,
        foto: e.foto || null,
        orden: Infinity,
      };
    } else if (e.tipo === 'carga') {
      if (abierta) {
        items.push({ ...abierta, hastaKm: e.odometro, hastaEn: e.ocurrido_en, estado: 'cortada', orden: e.n - 0.25 });
        abierta = {
          ...abierta,
          desdeKm: e.odometro,
          desdeEn: e.ocurrido_en,
          calza: null,
          trasCarga: true,
          porConfirmar: [],
          foto: null,
          orden: Infinity,
        };
      }
      items.push({ clase: 'carga', evento: e, orden: e.n });
    } else if (e.tipo === 'deja') {
      if (abierta && abierta.miembro === e.miembro_id) {
        idsViaje.get(abierta.viaje).push(e.id);
        items.push({
          ...abierta,
          hastaKm: e.odometro,
          hastaEn: e.ocurrido_en,
          estado: e.confirmado ? 'terminada' : 'cerrada_por_otro',
          cerradaPor: e.confirmado ? null : e.creado_por,
          fotoFin: e.foto || null,
          orden: e.n,
        });
        abierta = null;
      } else {
        items.push({ clase: 'suelto', evento: e, orden: e.n });
      }
    }
    prev = e;
  }
  if (abierta) items.push({ ...abierta, orden: Infinity });
  for (const it of items) if (it.clase === 'manejada') it.ids = idsViaje.get(it.viaje);
  return items.sort((a, b) => b.orden - a.orden);
}

// Cómo se repartió una boleta (si cierra un ciclo con estanque lleno).
export function repartoDeCarga(carga, ciclos, reparto) {
  const ciclo = ciclos.find((c) => c.carga_cierre_id === carga.id);
  if (!ciclo) return null;
  if (ciclo.km_total <= 0) return { ciclo, inicial: true, filas: [] };
  const filas = reparto
    .filter((r) => r.auto_id === ciclo.auto_id && r.ciclo_n === ciclo.ciclo_n)
    .map((r) => ({ ...r, monto: (ciclo.costo * r.km) / ciclo.km_total }));
  return { ciclo, inicial: false, filas };
}

// Agrupa las filas del reparto por persona (o "entre todos" / "por confirmar").
export function resumirReparto(filas) {
  const grupos = new Map();
  for (const f of filas) {
    const clave = f.miembro_id || f.origen;
    const g = grupos.get(clave) || { miembro_id: f.miembro_id, origen: f.miembro_id ? 'persona' : f.origen, km: 0, monto: 0 };
    g.km += f.km;
    g.monto += f.monto;
    grupos.set(clave, g);
  }
  return [...grupos.values()].sort((a, b) => b.km - a.km);
}

export function vacioResuelto(v) {
  return v.km_pendientes <= 0 && v.asignaciones && v.asignaciones.length > 0;
}

export function contarPorConfirmar(vacios) {
  return vacios.filter((v) => v.km_pendientes > 0).length;
}
