// Auto Compartido: pantallas, navegación y acciones.
import * as api from './api.js';
import {
  km,
  pesos,
  soloDigitos,
  fechaCorta,
  rangoFechas,
  fechaDia,
  fechaLarga,
  hoyArchivo,
  nombreMes,
  mesDe,
  mesTitulo,
  mesCorto,
  sumarMeses,
  promedio,
  porcentaje,
} from './formato.js';
import { construirHistorial, repartoDeCarga, resumirReparto, vacioResuelto, contarPorConfirmar } from './historial.js';
import {
  limitesPeriodo,
  resumirUso,
  diasDelPeriodo,
  mesesDelPeriodo,
  comoVas,
  mesDeItem,
  separarHistorial,
  mesesAnteriores,
  vaArriba,
} from './uso.js';
import { transferencias } from './cuentas.js';
import { evaluarKm } from './reglas.js';
import { prepararFoto, rutaFoto } from './fotos.js';

const raiz = document.getElementById('app');
let datos = null;
let errorCarga = '';
let guardando = false;
let form = {};
let cortes = null; // corte mensual por persona (para la lista de meses en Ajustes)
const detalles = new Map(); // detalle de meses anteriores ya pedido: 'autoId|AAAA-MM' → respuesta de app_mes
const abiertos = new Set(); // meses anteriores abiertos en el historial
let generacion = 0; // cambia con cada recarga, para descartar detalles viejos
const pila = [{ pantalla: 'inicio' }];

const COLORES = { Balta: '#2E62B0', Cande: '#C0386A', Cleme: '#0D7E7A', Magi: '#7B4FA6' };
const PALETA = ['#2E62B0', '#C0386A', '#0D7E7A', '#7B4FA6', '#8A5A00', '#4E5D6C'];

const svg = (tam, trazo, cuerpo) =>
  `<svg width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${trazo}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${cuerpo}</svg>`;
const ICONO = {
  atras: svg(22, 2.5, '<polyline points="15 18 9 12 15 6"/>'),
  rueda: svg(26, 2, '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
  check: svg(18, 3, '<polyline points="20 6 9 17 4 12"/>'),
  cruz: svg(18, 3, '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),
  checkGrande: svg(44, 3, '<polyline points="20 6 9 17 4 12"/>'),
  cruzGrande: svg(44, 3, '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),
  bencina: svg(20, 2, '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16"/><path d="M3 21h12"/><path d="M7 7h4v4H7z"/><path d="M14 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/>'),
  camara: svg(18, 2, '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>'),
  descarga: svg(22, 2.5, '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'),
};

// ---------- utilidades ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const miembro = (id) => datos.miembros.find((m) => m.id === id);
const nombre = (id) => miembro(id)?.nombre ?? 'Alguien';
const auto = (id) => datos.autos.find((a) => a.id === id);
const corto = (a) => a.nombre.split(' ')[0];

function color(id) {
  const m = miembro(id);
  if (!m) return '#59616A';
  return COLORES[m.nombre] || PALETA[datos.miembros.indexOf(m) % PALETA.length];
}

function cuandoSeReparte(iso) {
  const dia = fechaDia(iso);
  return dia === 'hoy' || dia === 'ayer' ? dia : `el ${dia}`;
}

let temporizadorToast;
function toast(texto, mal = false) {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.setAttribute('role', 'status');
    document.body.appendChild(t);
  }
  t.className = `toast${mal ? ' mal' : ''}`;
  t.textContent = texto;
  t.hidden = false;
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => {
    t.hidden = true;
  }, mal ? 6000 : 2500);
}

// ---------- navegación ----------
const vista = () => pila[pila.length - 1];

function ir(v) {
  pila.push(v);
  history.pushState({ d: pila.length }, '');
  form = {};
  render({ arriba: true });
}

function reemplazar(v, { limpiar = true, arriba = true } = {}) {
  pila[pila.length - 1] = v;
  if (limpiar) form = {};
  render({ arriba });
}

function volver() {
  if (pila.length > 1) history.back();
}

function alInicio() {
  const n = pila.length - 1;
  if (n > 0) history.go(-n);
  else render({ arriba: true });
}

window.addEventListener('popstate', (e) => {
  const d = Math.max(1, (e.state && e.state.d) || 1);
  if (d < pila.length) {
    pila.length = d;
    form = {};
    render({ arriba: true });
  }
});
history.replaceState({ d: 1 }, '');

// ---------- datos ----------
async function cargar() {
  try {
    datos = await api.estado();
    errorCarga = '';
    generacion += 1;
    detalles.clear();
  } catch (e) {
    errorCarga = e.message;
  }
}

// Pide el detalle de un mes anterior (una vez) y vuelve a dibujar al llegar.
function pedirDetalle(autoId, mes) {
  const clave = `${autoId}|${mes}`;
  if (detalles.has(clave)) return;
  const gen = generacion;
  detalles.set(clave, { estado: 'cargando' });
  const listo = (valor) => {
    if (gen !== generacion) return;
    detalles.set(clave, valor);
    if (vista().pantalla === 'inicio') render();
  };
  api.detalleMes(autoId, mes).then(
    (r) => listo({ estado: 'listo', ...r }),
    (e) => listo({ estado: 'error', mensaje: e.message }),
  );
}

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || guardando) return;
  await cargar();
  if (['inicio', 'autos', 'auto'].includes(vista().pantalla)) render();
});

// ---------- dibujo ----------
function render({ arriba = false } = {}) {
  const v = vista();
  let html;
  if (!datos) {
    html = errorCarga ? pantallaError() : '<p class="cargando">Cargando…</p>';
  } else {
    const pantallas = {
      inicio: pantallaInicio,
      autos: pantallaAutos,
      auto: pantallaAuto,
      form: pantallaForm,
      listo: pantallaListo,
      ajustes: pantallaAjustes,
      pago: pantallaPago,
    };
    html = (pantallas[v.pantalla] || pantallaInicio)(v);
  }
  raiz.innerHTML = html;
  if (arriba) window.scrollTo(0, 0);
  if (datos && v.enfocar) {
    delete v.enfocar;
    const enfocar = () => raiz.querySelector('.pestanas')?.scrollIntoView({ block: 'start' });
    enfocar();
    setTimeout(enfocar, 50); // otra vez, por si el navegador repone la posición al volver atrás
  }
  if (datos && v.pantalla === 'form') prepararForm();
  if (datos && v.pantalla === 'pago') actualizarPago();
}

function cabecera(atras) {
  if (atras) {
    return `<header class="barra"><button class="atras" data-accion="volver">${ICONO.atras}<span>${esc(atras)}</span></button></header><div class="linea-vial" aria-hidden="true"></div>`;
  }
  return `<header class="barra"><span class="marca">Auto Compartido</span><button class="rueda" data-accion="ajustes" aria-label="Ajustes y descarga del historial">${ICONO.rueda}</button></header><div class="linea-vial" aria-hidden="true"></div>`;
}

const quien = (id) => `<p class="quien" style="--c:${color(id)}">${esc(nombre(id))}</p>`;

function celdas(valor, minimo = 6) {
  const s = String(valor ?? '');
  const total = Math.max(minimo, s.length);
  const relleno = total - s.length;
  let html = '';
  for (let i = 0; i < total; i++) {
    const apagado = i < relleno;
    html += `<span class="d${apagado ? ' apagado' : ''}">${apagado ? '0' : s[i - relleno]}</span>`;
  }
  return html;
}

const odometro = (valor) =>
  `<span class="odometro" role="img" aria-label="${km(valor)} kilómetros"><span class="celdas">${celdas(valor)}</span><span class="unidad">km</span></span>`;

function pantallaError() {
  return `${cabecera()}<main>
    <h1 class="titulo">No se pudo cargar</h1>
    <p class="contexto">${esc(errorCarga)}</p>
    <div class="acciones"><button class="btn" data-accion="reintentar">Intentar de nuevo</button></div>
  </main>`;
}

// ---------- inicio ----------
function pantallaInicio(v) {
  const tab = v.tab && (v.tab === 'cuentas' || v.tab === 'uso' || auto(v.tab)) ? v.tab : datos.autos[0]?.id || 'cuentas';
  const personas = datos.miembros
    .map((m) => {
      const a = datos.autos.find((x) => x.tenedor === m.id);
      return `<button class="persona" style="--c:${color(m.id)}" data-accion="persona" data-id="${m.id}">
        <span class="persona-nombre">${esc(m.nombre)}</span>
        ${a ? `<span class="persona-estado">Manejando ${esc(corto(a))}</span>` : ''}
      </button>`;
    })
    .join('');
  const pestana = (id, texto, n = 0) =>
    `<button role="tab" aria-selected="${id === tab}" data-accion="pestana" data-id="${id}">${esc(texto)}${n ? `<span class="badge" aria-label="${n} por confirmar">${n}</span>` : ''}</button>`;
  const pestanas =
    datos.autos.map((a) => pestana(a.id, corto(a), contarPorConfirmar(datos.vacios.filter((x) => x.auto_id === a.id)))).join('') +
    pestana('cuentas', 'Cuentas') +
    pestana('uso', 'Uso');
  const panel = tab === 'cuentas' ? panelCuentas() : tab === 'uso' ? panelUso(v) : panelHistorial(tab);
  return `${cabecera()}<main>
    <h1 class="titulo">¿Quién eres?</h1>
    <div class="personas">${personas}</div>
    <div class="pestanas" role="tablist">${pestanas}</div>
    <section class="panel" role="tabpanel">${panel}</section>
  </main>`;
}

// Historial de un auto: este mes en detalle, lo pendiente de antes y los meses anteriores resumidos.
function panelHistorial(autoId) {
  const mesActual = mesDe(datos.ahora);
  const items = construirHistorial(
    datos.eventos.filter((e) => e.auto_id === autoId),
    datos.vacios.filter((x) => x.auto_id === autoId),
    datos.asignaciones.filter((x) => x.auto_id === autoId),
  );
  const anteriores = mesesAnteriores(datos.uso || [], autoId, mesActual);
  if (!items.length && !anteriores.length) {
    return '<p class="nada">Todavía no hay registros de este auto. Elige tu nombre para iniciar la primera manejada.</p>';
  }
  const { esteMes, pendientes } = separarHistorial(items, mesActual);
  const lista = (xs) => `<ol class="historial">${xs.map(itemHistorial).join('')}</ol>`;
  return `<h2 class="separador">${mesTitulo(mesActual)} · este mes</h2>
    ${esteMes.length ? lista(esteMes) : '<p class="nada">Todavía no hay movimientos este mes.</p>'}
    ${pendientes.length ? `<h2 class="separador">Por confirmar de meses anteriores</h2>${lista(pendientes)}` : ''}
    ${anteriores.length ? `<h2 class="separador">Meses anteriores · resumidos</h2>${anteriores.map((m) => tarjetaMes(autoId, m)).join('')}` : ''}`;
}

// Barras de uso por persona (más "entre todos" y "por confirmar" si hay).
function barrasUso(g, { conPlata = true, compacto = false, tocable = false } = {}) {
  const total = g.total.km;
  const filas = datos.miembros
    .map((m) => ({ id: m.id, nombre: m.nombre, color: color(m.id), ...(g.personas.get(m.id) || { km: 0, monto: 0 }) }))
    .filter((f) => !compacto || f.km > 0)
    .sort((a, b) => b.km - a.km || a.nombre.localeCompare(b.nombre));
  // Personas que ya no están activas pero tienen uso en el período
  for (const [id, t] of g.personas) {
    if (!datos.miembros.some((m) => m.id === id) && t.km > 0) filas.push({ id, nombre: 'Otra persona', color: '#59616A', ...t });
  }
  if (g.entreTodos.km > 0) filas.push({ nombre: 'Entre todos', color: 'var(--suave)', ...g.entreTodos });
  if (g.porConfirmar.km > 0) filas.push({ nombre: 'Por confirmar', color: 'var(--rojo)', ...g.porConfirmar });
  const fila = (f) => {
    const datosFila = [`${km(f.km)} km`];
    if (!compacto) datosFila.push(porcentaje(f.km, total));
    if (conPlata && f.monto > 0) datosFila.push(pesos(f.monto));
    const ancho = total > 0 ? Math.max(f.km > 0 ? 1.5 : 0, (f.km / total) * 100) : 0;
    const contenido = `<div class="fila"><b>${esc(f.nombre)}</b><span>${datosFila.join(' · ')}</span></div><div class="medidor"><i style="width:${ancho.toFixed(1)}%"></i></div>`;
    if (tocable && miembro(f.id)) {
      return `<li style="--c:${f.color}"><button class="tocar" data-accion="uso-persona" data-valor="${f.id}" aria-label="Ver solo los números de ${esc(f.nombre)}">${contenido}</button></li>`;
    }
    return `<li style="--c:${f.color}">${contenido}</li>`;
  };
  return `<ul class="barras${compacto ? ' compacto' : ''}">${filas.map(fila).join('')}</ul>`;
}

function tarjetaMes(autoId, m) {
  const clave = `${autoId}|${m.mes}`;
  const abierto = abiertos.has(clave);
  const t = m.total;
  const resumen = [`${km(t.manejadas)} ${t.manejadas === 1 ? 'manejada' : 'manejadas'}`];
  resumen.push(t.n_cargas ? `${t.n_cargas} ${t.n_cargas === 1 ? 'boleta' : 'boletas'} por ${pesos(t.boletas)}` : 'sin boletas');
  if (t.km_valorizados > 0) resumen.push(`${pesos(t.monto / t.km_valorizados)} por km`);
  let detalle = '';
  if (abierto) {
    const det = detalles.get(clave);
    if (!det) pedirDetalle(autoId, m.mes);
    if (!det || det.estado === 'cargando') detalle = '<p class="nada">Cargando el detalle…</p>';
    else if (det.estado === 'error') {
      detalle = `<p class="nada">${esc(det.mensaje)} <button class="enlace" data-accion="mes-reintentar" data-auto="${autoId}" data-mes="${m.mes}">Intentar de nuevo</button></p>`;
    } else {
      const mesActual = mesDe(datos.ahora);
      const items = construirHistorial(det.eventos, det.vacios, det.asignaciones).filter(
        (it) => mesDeItem(it) === m.mes && !vaArriba(it, mesActual),
      );
      detalle = items.length ? `<ol class="historial">${items.map(itemHistorial).join('')}</ol>` : '<p class="nada">No hay movimientos en este mes.</p>';
    }
  }
  return `<section class="mes-bloque">
    <div class="mes">
      <div class="mes-cabeza"><h3>${mesTitulo(m.mes)}</h3><span>${km(t.km)} km</span></div>
      <p class="fino">${resumen.join(' · ')}</p>
      ${t.km > 0 ? barrasUso(m, { compacto: true }) : ''}
      <div class="item-pie">
        <button class="enlace" data-accion="mes-detalle" data-auto="${autoId}" data-mes="${m.mes}" aria-expanded="${abierto}">${abierto ? 'Ocultar detalle' : 'Ver detalle'}</button>
        <button class="enlace" data-accion="descargar" data-mes="${m.mes}">Descargar</button>
      </div>
    </div>
    ${detalle}
  </section>`;
}

// ---------- uso ----------
function panelUso(v) {
  const mesActual = mesDe(datos.ahora);
  const anioActual = mesActual.slice(0, 4);
  const primerMes = datos.inicio ? mesDe(datos.inicio) : mesActual;
  const periodo = ['mes', 'anio', 'todo'].includes(v.usoPeriodo) ? v.usoPeriodo : 'mes';
  const mes = v.usoMes && v.usoMes >= primerMes && v.usoMes <= mesActual ? v.usoMes : mesActual;
  const anio = v.usoAnio && v.usoAnio >= primerMes.slice(0, 4) && v.usoAnio <= anioActual ? v.usoAnio : anioActual;
  const elegido = auto(v.usoAuto) ? v.usoAuto : null;
  const persona = miembro(v.usoPersona) ? v.usoPersona : null;
  const limites = limitesPeriodo(periodo, mes, anio);
  const todos = resumirUso(datos.uso || [], { ...limites, autoId: elegido });
  const r = persona ? resumirUso(datos.uso || [], { ...limites, autoId: elegido, miembroId: persona }) : todos;
  const inicio = elegido ? auto(elegido).inicio : datos.inicio;

  const chip = (accion, valor, texto, activo) =>
    `<button class="chip" data-accion="${accion}" data-valor="${valor}" aria-pressed="${activo}">${esc(texto)}</button>`;
  const filtros = `<div class="filtros" role="group" aria-label="Período">
      ${chip('uso-periodo', 'mes', 'Mes', periodo === 'mes')}${chip('uso-periodo', 'anio', 'Año', periodo === 'anio')}${chip('uso-periodo', 'todo', 'Todo', periodo === 'todo')}
    </div>
    <div class="filtros" role="group" aria-label="Auto">
      ${chip('uso-auto', '', 'Los dos', !elegido)}${datos.autos.map((a) => chip('uso-auto', a.id, corto(a), elegido === a.id)).join('')}
    </div>${
      persona
        ? `<div class="filtros"><button class="chip" style="--c:${color(persona)}" data-accion="uso-persona" data-valor="" aria-pressed="true" aria-label="Volver a ver a todos">Solo ${esc(nombre(persona))} ✕</button></div>`
        : ''
    }`;
  let navegador;
  if (periodo === 'todo') {
    navegador = `<p class="navmes solo">${inicio ? `Desde el ${fechaLarga(inicio)}` : 'Todavía no hay registros'}</p>`;
  } else {
    const texto = periodo === 'mes' ? mesTitulo(mes) : anio;
    const hayAntes = periodo === 'mes' ? mes > primerMes : anio > primerMes.slice(0, 4);
    const hayDespues = periodo === 'mes' ? mes < mesActual : anio < anioActual;
    const unidad = periodo === 'mes' ? 'Mes' : 'Año';
    navegador = `<div class="navmes">
      <button data-accion="uso-mover" data-paso="-1" aria-label="${unidad} anterior"${hayAntes ? '' : ' disabled'}>‹</button>
      <span>${texto}</span>
      <button data-accion="uso-mover" data-paso="1" aria-label="${unidad} siguiente"${hayDespues ? '' : ' disabled'}>›</button>
    </div>`;
  }
  const cabeza = `${filtros}${navegador}`;
  if (r.total.km === 0 && r.total.manejadas === 0 && r.total.n_cargas === 0) {
    let vacio = 'No hay uso registrado en este período.';
    if (!datos.inicio) vacio = 'Todavía no hay registros. Cuando alguien maneje, aquí aparece cuánto se usa cada auto.';
    else if (persona) vacio = `${esc(nombre(persona))} no tiene uso registrado en este período.`;
    return `${cabeza}<p class="nada">${vacio}</p>`;
  }

  const t = r.total;
  const dias = diasDelPeriodo(limites, inicio, datos.ahora);
  const meses = mesesDelPeriodo(limites, inicio, datos.ahora);
  const promedios = [];
  if (dias > 0) promedios.push(`<b>${promedio(t.km / dias)} km por día</b>`);
  if (t.manejadas > 0) promedios.push(`<b>${promedio(t.km / t.manejadas)} km por manejada</b>`);
  if (periodo !== 'mes' && meses.length > 1) promedios.push(`<b>${promedio(t.km / meses.length)} km por mes</b>`);
  const unir = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}` : xs.join(''));
  const desdeInicio = inicio && (!limites.desde || mesDe(inicio) >= limites.desde) ? `<small>Cuenta desde el ${fechaLarga(inicio)}, cuando empezaron a registrar.</small>` : '';
  const precio = t.km_valorizados > 0 ? `<p class="promedio">La bencina salió a <b>${pesos(t.monto / t.km_valorizados)} por km</b>.</p>` : '';

  const hayPrecios = datos.ciclos.some((c) => c.km_total > 0);
  const de = persona ? ` de ${esc(nombre(persona))}` : '';
  let notaPlata = '';
  if (!hayPrecios) {
    notaPlata = persona
      ? '<p class="fino">Con la primera boleta de estanque lleno aparece cuánto le costó su uso.</p>'
      : '<p class="fino">Con la primera boleta de estanque lleno aparece, al lado de cada uno, cuánto le costó su uso, y el precio por km.</p>';
  } else if (t.km_valorizados < t.km) {
    notaPlata = `<p class="fino">${km(t.km - t.km_valorizados)} km${de} todavía no tienen precio: se valorizan con la próxima boleta de estanque lleno.</p>`;
  }

  let porAuto = '';
  if (!elegido && datos.autos.length > 1 && r.autos.size > 0) {
    const filas = datos.autos
      .map((a) => {
        const ta = r.autos.get(a.id) || { km: 0 };
        const diasAuto = diasDelPeriodo(limites, a.inicio, datos.ahora);
        const extra = diasAuto > 0 && ta.km > 0 ? ` · ${promedio(ta.km / diasAuto)} km/día` : '';
        const ancho = t.km > 0 ? (ta.km / t.km) * 100 : 0;
        return { km: ta.km, html: `<li style="--c:var(--asfalto)"><div class="fila"><b>${esc(a.nombre)}</b><span>${km(ta.km)} km${extra}</span></div><div class="medidor"><i style="width:${ancho.toFixed(1)}%"></i></div></li>` };
      })
      .sort((a, b) => b.km - a.km);
    porAuto = `<h2 class="subtitulo">Por auto</h2><ul class="barras">${filas.map((f) => f.html).join('')}</ul>`;
  }

  const grafico = periodo !== 'mes' ? graficoUso(periodo, meses, r, { autoId: elegido, miembroId: persona }) : '';
  if (persona) {
    const plata =
      t.monto > 0 || t.boletas > 0
        ? `<p class="promedio">Le costó <b>${pesos(t.monto)}</b> por sus km${t.km_valorizados > 0 ? ` (a ${pesos(t.monto / t.km_valorizados)} por km)` : ''} y pagó <b>${pesos(t.boletas)}</b> en boletas.</p>`
        : '';
    return `${cabeza}
    <div class="cifras">
      <div class="cifra"><b>${km(t.km)}</b><small>km recorridos</small></div>
      <div class="cifra"><b>${km(t.manejadas)}</b><small>${t.manejadas === 1 ? 'manejada' : 'manejadas'}</small></div>
      <div class="cifra"><b>${porcentaje(t.km, todos.total.km)}</b><small>del uso</small></div>
    </div>
    ${promedios.length ? `<p class="promedio">Promedio: ${unir(promedios)}.${desdeInicio}</p>` : ''}
    ${plata}
    ${notaPlata}
    ${grafico}
    ${porAuto}`;
  }
  return `${cabeza}
    <div class="cifras">
      <div class="cifra"><b>${km(t.km)}</b><small>km recorridos</small></div>
      <div class="cifra"><b>${km(t.manejadas)}</b><small>${t.manejadas === 1 ? 'manejada' : 'manejadas'}</small></div>
      <div class="cifra"><b>${pesos(t.boletas)}</b><small>en bencina</small></div>
    </div>
    ${promedios.length ? `<p class="promedio">Promedio: ${unir(promedios)}.${desdeInicio}</p>` : ''}
    ${precio}
    <h2 class="subtitulo">Quién lo usó</h2>
    ${barrasUso(r, { tocable: true })}
    <p class="fino">Toca un nombre para ver solo sus números.</p>
    ${notaPlata}
    ${grafico}
    ${porAuto}`;
}

// Km de cada mes (o de cada año, en «Todo» con más de 12 meses), por persona (barras apiladas).
function graficoUso(periodo, meses, r, filtro) {
  let titulo = 'Km por mes';
  let serie;
  if (periodo === 'todo' && meses.length > 12) {
    titulo = 'Km por año';
    serie = [...new Set(meses.map((m) => m.slice(0, 4)))].map((a) => ({
      etiqueta: a,
      nombre: a,
      g: resumirUso(datos.uso || [], { ...filtro, desde: `${a}-01`, hasta: `${a}-12` }),
    }));
  } else {
    serie = meses.map((m, i) => ({
      etiqueta: mesCorto(m) + (i === 0 || m.endsWith('-01') ? ` ${m.slice(2, 4)}` : ''),
      nombre: nombreMes(m),
      g: r.meses.get(m),
    }));
  }
  if (!serie.length) return '';
  const kmDe = (g) => (g ? g.total.km : 0);
  const maximo = Math.max(1, ...serie.map((c) => kmDe(c.g)));
  const columnas = serie
    .map(({ etiqueta, g }) => {
      const total = kmDe(g);
      const partes = [];
      if (g) {
        for (const m of datos.miembros) {
          const p = g.personas.get(m.id);
          if (p && p.km > 0) partes.push(`<i style="--c:${color(m.id)};height:${((p.km / total) * 100).toFixed(1)}%"></i>`);
        }
        const otros = total - datos.miembros.reduce((s, m) => s + ((g.personas.get(m.id) || {}).km || 0), 0);
        if (otros > 0) partes.push(`<i style="--c:var(--suave);height:${((otros / total) * 100).toFixed(1)}%"></i>`);
      }
      return `<div class="grafico-col">
        <span class="grafico-valor">${km(total)}</span>
        <div class="grafico-area"><div class="grafico-barra" style="height:${((total / maximo) * 100).toFixed(1)}%">${partes.join('')}</div></div>
        <span class="grafico-mes">${etiqueta}</span>
      </div>`;
    })
    .join('');
  const resumen = serie.map((c) => `${c.nombre}: ${km(kmDe(c.g))} km`).join(', ');
  return `<h2 class="subtitulo">${titulo}</h2>
    <div class="grafico" role="img" aria-label="${esc(resumen)}">${columnas}</div>`;
}

// Tarjeta personal al elegir tu nombre.
function bloqueComoVas(persona) {
  if (!datos.inicio) return '';
  const mes = mesDe(datos.ahora);
  const r = comoVas(datos, persona, mes);
  const fila = (titulo, valor, nota = '') =>
    `<li><span>${titulo}${nota ? `<small>${nota}</small>` : ''}</span><b>${valor}</b></li>`;
  const filas = [fila(mesTitulo(mes, false), `${km(r.kmMes)} km${r.kmTotalMes > 0 ? ` · ${porcentaje(r.kmMes, r.kmTotalMes)} del uso` : ''}`)];
  if (r.manejadasMes > 0) {
    const porAuto = r.manejadasPorAuto.length > 1 ? ` · ${r.manejadasPorAuto.map((x) => `${esc(corto(auto(x.auto_id) || { nombre: '' }))} ${x.n}`).join(', ')}` : '';
    filas.push(fila('Manejadas este mes', `${r.manejadasMes}${porAuto}`));
  }
  filas.push(
    fila(
      'Desde tu último pago',
      `${km(r.kmDesdePago)} km`,
      r.fechaPago ? `Tu último pago fue ${fechaDia(r.fechaPago)}` : `Aún no tienes pagos: cuenta desde el ${fechaDia(datos.inicio)}`,
    ),
  );
  const saldo = r.saldo > 10 ? `Te deben ${pesos(r.saldo)}` : r.saldo < -10 ? `Debes ${pesos(-r.saldo)}` : 'Al día';
  filas.push(fila('Saldo hoy', saldo));
  if (r.kmSinPrecio > 0) {
    let nota = 'Se cobran con la próxima boleta de estanque lleno';
    if (r.kmEstimables > 0 && r.kmEstimables === r.kmSinPrecio) nota = `Aprox. ${pesos(r.estimado)}, al precio por km del último estanque`;
    else if (r.kmEstimables > 0) nota = `Aprox. ${pesos(r.estimado)} por ${km(r.kmEstimables)} km; el resto aún no tiene precio`;
    filas.push(fila('Km sin precio todavía', `${km(r.kmSinPrecio)} km`, nota));
  }
  return `<div class="como-vas" style="--c:${color(persona)}">
    <h2>Cómo vas</h2>
    <ul>${filas.join('')}</ul>
    <div class="item-pie"><button class="enlace" data-accion="ver-uso" data-persona="${persona}">Ver todo mi uso</button></div>
  </div>`;
}

function itemHistorial(it) {
  if (it.clase === 'manejada') return itemManejada(it);
  if (it.clase === 'carga') return itemCarga(it.evento);
  if (it.clase === 'vacio') return itemVacio(it.vacio);
  return itemSuelto(it.evento);
}

const enlaceFoto = (ruta, texto) =>
  `<a class="enlace" href="${esc(api.urlFoto(ruta))}" target="_blank" rel="noopener">${ICONO.camara}${texto}</a>`;

function pie(fotos, tabla, ids, texto) {
  return `<div class="item-pie">${fotos.join('')}<button class="enlace" data-accion="borrar" data-tabla="${tabla}" data-ids="${ids.join(',')}" data-confirmar="Toca otra vez para borrar">${texto}</button></div>`;
}

function itemManejada(it) {
  const recorrido = it.hastaKm !== null ? it.hastaKm - it.desdeKm : null;
  const notas = [];
  if (it.estado === 'en_curso') notas.push('<span class="etiqueta">Manejando ahora</span>');
  if (it.calza === true) notas.push(`<span class="nota ok">${ICONO.check}Partió donde quedó el auto</span>`);
  if (it.calza === false) notas.push(`<span class="nota mal">${ICONO.cruz}No calzó al partir</span>`);
  if (it.trasCarga) notas.push('<span class="nota">Siguió después de cargar bencina</span>');
  if (it.estado === 'cortada') notas.push('<span class="nota">Se cortó al cargar bencina</span>');
  if (it.estado === 'cerrada_por_otro') notas.push(`<span class="nota">La terminó ${esc(nombre(it.cerradaPor))}</span>`);
  if (it.estado === 'sin_termino') notas.push(`<span class="nota mal">${ICONO.cruz}No registró el término</span>`);
  const fotos = [it.foto && enlaceFoto(it.foto, 'Al partir'), it.fotoFin && enlaceFoto(it.fotoFin, 'Al terminar')].filter(Boolean);
  const kmTexto =
    recorrido !== null
      ? `<b>${km(recorrido)} km</b> <span>${km(it.desdeKm)}–${km(it.hastaKm)}</span>`
      : `<span>Desde ${km(it.desdeKm)} km</span>`;
  return `<li class="item" style="--c:${color(it.miembro)}">
    <div class="item-cabeza"><strong>${esc(nombre(it.miembro))}</strong><span class="cuando">${rangoFechas(it.desdeEn, it.hastaEn)}</span></div>
    <p class="item-km">${kmTexto}</p>
    ${notas.length ? `<div class="notas">${notas.join('')}</div>` : ''}
    ${it.porConfirmar.map((x) => bloqueConfirmar(x, it.miembro)).join('')}
    ${pie(fotos, 'registros', it.ids, 'Borrar manejada')}
  </li>`;
}

function itemCarga(e) {
  const rep = repartoDeCarga(e, datos.ciclos, datos.reparto);
  let detalle = '';
  if (!e.estanque_lleno) detalle = 'Carga parcial: se suma a la próxima carga con estanque lleno.';
  else if (rep && rep.inicial) detalle = 'Primera boleta: marca el punto de partida.';
  else if (rep) {
    const trozos = resumirReparto(rep.filas).map((g) => {
      const quienEs = g.miembro_id ? nombre(g.miembro_id) : g.origen === 'repartido' ? 'entre todos' : 'por confirmar';
      return `${esc(quienEs)} ${pesos(g.monto)} (${km(g.km)} km)`;
    });
    const boletas = rep.ciclo.n_cargas > 1 ? ` de ${rep.ciclo.n_cargas} boletas` : '';
    detalle = `Reparte ${pesos(rep.ciclo.costo)}${boletas} entre ${km(rep.ciclo.km_total)} km: ${trozos.join(', ')}.`;
  }
  const fotos = [e.foto_boleta && enlaceFoto(e.foto_boleta, 'Boleta'), e.foto && enlaceFoto(e.foto, 'Tablero')].filter(Boolean);
  return `<li class="item carga">
    <div class="item-cabeza"><strong>${ICONO.bencina}${esc(nombre(e.miembro_id))} cargó ${pesos(e.monto)}</strong><span class="cuando">${fechaCorta(e.ocurrido_en)}</span></div>
    <p class="item-km"><span>En ${km(e.odometro)} km${e.estanque_lleno ? ', estanque lleno' : ''}</span></p>
    ${detalle ? `<p class="detalle">${detalle}</p>` : ''}
    ${pie(fotos, 'cargas', [e.id], 'Borrar carga')}
  </li>`;
}

function itemVacio(v) {
  return `<li class="item vacio">
    <div class="item-cabeza"><strong>${ICONO.cruz}${km(v.km)} km sin registrar</strong><span class="cuando">${rangoFechas(v.desdeEn, v.hastaEn)}</span></div>
    <p class="item-km"><span>${km(v.km_desde)}–${km(v.km_hasta)} km</span></p>
    ${bloqueConfirmar(v)}
  </li>`;
}

function itemSuelto(e) {
  return `<li class="item">
    <div class="item-cabeza"><strong>${esc(nombre(e.miembro_id))} terminó sin inicio registrado</strong><span class="cuando">${fechaCorta(e.ocurrido_en)}</span></div>
    <p class="item-km"><span>En ${km(e.odometro)} km</span></p>
    ${pie([], 'registros', [e.id], 'Borrar')}
  </li>`;
}

function bloqueConfirmar(v, respaldo = null) {
  const probable = v.sugerido || respaldo;
  if (vacioResuelto(v)) {
    const quienFue = v.asignaciones.map((a) => (a.miembro_id ? `fue ${nombre(a.miembro_id)}` : 'repartidos entre todos')).join(', ');
    return `<div class="confirmar resuelto">
      <p>${ICONO.check}<span>${km(v.km)} km confirmados: ${esc(quienFue)}.</span></p>
      <button class="enlace" data-accion="desasignar" data-ids="${v.asignaciones.map((a) => a.id).join(',')}">Cambiar</button>
    </div>`;
  }
  const orden = [...datos.miembros].sort((a, b) => (a.id === probable ? -1 : b.id === probable ? 1 : 0));
  const datosRango = `data-auto="${v.auto_id}" data-desde="${v.km_desde}" data-hasta="${v.km_hasta}"`;
  const chips = orden
    .map(
      (m) =>
        `<button class="chip${m.id === probable ? ' probable' : ''}" style="--c:${color(m.id)}" data-accion="asignar" ${datosRango} data-miembro="${m.id}">${esc(m.nombre)}</button>`,
    )
    .join('');
  const plazo =
    v.estado === 'repartido_auto'
      ? `Pasaron ${datos.dias_para_repartir} días sin confirmar, así que por ahora se reparten entre todos.`
      : `Si nadie los confirma, se reparten entre todos ${cuandoSeReparte(v.se_reparte_el)}.`;
  return `<div class="confirmar">
    <p><b>${km(v.km_pendientes)} km por confirmar.</b> ${probable ? `Probablemente ${esc(nombre(probable))}.` : 'Nadie los registró.'} ¿Quién manejó?</p>
    <div class="chips">${chips}<button class="chip todos" data-accion="asignar" ${datosRango} data-miembro="">Repartir entre todos</button></div>
    <p class="fino">${plazo}</p>
  </div>`;
}

function panelCuentas() {
  const saldos = datos.saldos.filter((s) => s.activo);
  const filas = saldos
    .map((s) => {
      const texto = s.saldo > 10 ? `Le deben ${pesos(s.saldo)}` : s.saldo < -10 ? `Debe ${pesos(-s.saldo)}` : 'Al día';
      const clase = s.saldo > 10 ? 'pos' : s.saldo < -10 ? 'neg' : '';
      return `<li style="--c:${color(s.miembro_id)}"><span class="nombre-punto">${esc(s.nombre)}</span><span class="saldo ${clase}">${texto}</span></li>`;
    })
    .join('');
  const pendientes = datos.pendientes
    .flatMap((p) => [
      p.por_vacios > 0 ? `<li>${pesos(p.por_vacios)} de ${esc(p.nombre)} esperan que se confirmen km.</li>` : '',
      p.sin_cerrar > 0 ? `<li>${pesos(p.sin_cerrar)} de ${esc(p.nombre)} en cargas parciales: se suman a la próxima boleta.</li>` : '',
    ])
    .filter(Boolean);
  const trans = transferencias(saldos);
  const sugerencias = trans.length
    ? `<h2 class="subtitulo">Para quedar a mano</h2><ul class="transferencias">${trans
        .map(
          (t) =>
            `<li><span>${esc(nombre(t.de))} le paga <b>${pesos(t.monto)}</b> a ${esc(nombre(t.a))}</span><button class="btn secundario chico" data-accion="pagar" data-de="${t.de}" data-a="${t.a}" data-monto="${t.monto}" data-confirmar="Confirmar pago">Marcar pagado</button></li>`,
        )
        .join('')}</ul>`
    : '<p class="nada">Están todos a mano.</p>';
  const pagos = datos.pagos.slice(0, 10);
  const listaPagos = pagos.length
    ? `<ul class="pagos">${pagos
        .map(
          (p) =>
            `<li><span>${esc(nombre(p.de))} le pagó ${pesos(p.monto)} a ${esc(nombre(p.a))}<small>${fechaCorta(p.pagado_en)}</small></span><button class="enlace" data-accion="borrar" data-tabla="pagos" data-ids="${p.id}" data-confirmar="Toca otra vez para borrar">Borrar</button></li>`,
        )
        .join('')}</ul>`
    : '<p class="nada">Todavía no hay pagos registrados.</p>';
  return `<ul class="saldos">${filas}</ul>
    ${pendientes.length ? `<ul class="pendientes">${pendientes.join('')}</ul>` : ''}
    ${sugerencias}
    <h2 class="subtitulo">Pagos registrados</h2>
    ${listaPagos}
    <div class="acciones"><button class="btn secundario" data-accion="nuevo-pago">Registrar otro pago</button></div>`;
}

// ---------- persona y auto ----------
function pantallaAutos(v) {
  if (!miembro(v.persona)) return pantallaInicio({ pantalla: 'inicio' });
  const tarjetas = datos.autos
    .map((a) => {
      let estado;
      if (a.tenedor === v.persona) estado = `<span class="estado" style="--c:${color(v.persona)}">Lo estás manejando desde ${km(a.manejada_desde_km)} km</span>`;
      else if (a.tenedor) estado = `<span class="estado" style="--c:${color(a.tenedor)}">${esc(nombre(a.tenedor))} sigue en una manejada</span>`;
      else if (a.ultimo_odometro === null) estado = '<span class="estado">Sin registros todavía</span>';
      else estado = '<span class="estado libre">Libre</span>';
      return `<button class="auto" data-accion="auto" data-id="${a.id}">
        <span class="auto-nombre">${esc(a.nombre)}</span>
        ${a.ultimo_odometro !== null ? odometro(a.ultimo_odometro) : ''}
        ${estado}
      </button>`;
    })
    .join('');
  return `${cabecera('Inicio')}<main>
    ${quien(v.persona)}
    <h1 class="titulo">¿Qué auto?</h1>
    <div class="autos">${tarjetas}</div>
    ${bloqueComoVas(v.persona)}
  </main>`;
}

function ultimoTexto(a) {
  if (a.ultimo_odometro === null) return 'Sin registros todavía en este auto.';
  const cuando = fechaCorta(a.ultimo_en);
  const que = a.ultimo_tipo === 'carga' ? `${esc(nombre(a.ultimo_miembro))} cargó bencina ${cuando}` : `${esc(nombre(a.ultimo_miembro))} lo dejó ${cuando}`;
  return `Último registro: <b>${km(a.ultimo_odometro)} km</b>. ${que}.`;
}

function pantallaAuto(v) {
  const a = auto(v.auto);
  if (!a || !miembro(v.persona)) return pantallaInicio({ pantalla: 'inicio' });
  if (a.tenedor && a.tenedor !== v.persona) return pantallaOcupado(v, a);
  if (a.tenedor === v.persona) return pantallaMiManejada(v, a);
  return pantallaLibre(v, a);
}

function pantallaLibre(v, a) {
  return `${cabecera('Autos')}<main>
    ${quien(v.persona)}
    <h1 class="titulo">${esc(a.nombre)}</h1>
    <p class="contexto">${ultimoTexto(a)}</p>
    ${Number(a.n_cargas) === 0 ? '<p class="consejo">Para que el primer reparto sea justo, partan con el estanque lleno.</p>' : ''}
    <div class="acciones">
      <button class="btn" data-accion="form" data-modo="iniciar">Iniciar manejada</button>
      <button class="btn secundario" data-accion="form" data-modo="carga">${ICONO.bencina}Cargar bencina</button>
    </div>
  </main>`;
}

function pantallaMiManejada(v, a) {
  return `${cabecera('Autos')}<main>
    ${quien(v.persona)}
    <h1 class="titulo">Estás en una manejada</h1>
    <p class="contexto">${esc(a.nombre)}, desde <b>${km(a.manejada_desde_km)} km</b> (${fechaCorta(a.manejada_desde_en)}).</p>
    <p class="pregunta">¿Quieres terminarla o seguir manejando?</p>
    <div class="acciones">
      <button class="btn" data-accion="form" data-modo="terminar">Terminar manejada</button>
      <button class="btn secundario" data-accion="inicio">Seguir manejando</button>
      <button class="btn secundario" data-accion="form" data-modo="carga">${ICONO.bencina}Cargar bencina</button>
    </div>
  </main>`;
}

function pantallaOcupado(v, a) {
  const otro = nombre(a.tenedor);
  return `${cabecera('Autos')}<main>
    ${quien(v.persona)}
    <h1 class="titulo">${esc(otro)} sigue en una manejada</h1>
    <p class="contexto">${esc(a.nombre)}, desde <b>${km(a.manejada_desde_km)} km</b> (${fechaCorta(a.manejada_desde_en)}).</p>
    <p class="pregunta">¿Eres ${esc(otro)}?</p>
    <div class="acciones">
      <button class="btn" data-accion="soy-otro">No, soy ${esc(nombre(v.persona))}</button>
      <button class="btn secundario" data-accion="soy-tenedor">Sí, soy ${esc(otro)}</button>
    </div>
  </main>`;
}

// ---------- formularios ----------
const TITULOS = { iniciar: 'Iniciar manejada', terminar: 'Terminar manejada', carga: 'Cargar bencina' };

function pantallaForm(v) {
  const a = auto(v.auto);
  if (!a || !miembro(v.persona)) return pantallaInicio({ pantalla: 'inicio' });
  let modo = v.modo;
  if (modo === 'relevo' && (!a.tenedor || a.tenedor === v.persona)) modo = a.tenedor ? 'terminar' : 'iniciar';
  if (modo === 'terminar' && a.tenedor !== v.persona) modo = 'iniciar';
  if (modo === 'iniciar' && a.tenedor) modo = a.tenedor === v.persona ? 'terminar' : 'relevo';
  form.modo = modo;
  form.fotos = form.fotos || {};

  const otro = a.tenedor ? nombre(a.tenedor) : '';
  const titulo = modo === 'relevo' ? `¿Terminar la manejada de ${esc(otro)}?` : TITULOS[modo];
  let contexto;
  if (modo === 'relevo') {
    contexto = `Partió en <b>${km(a.manejada_desde_km)} km</b> (${fechaCorta(a.manejada_desde_en)}). Anota el kilometraje de ahora: ahí se cierra su manejada, con sus km por confirmar, y parte la tuya.`;
  } else if (modo === 'terminar') {
    contexto = `Partiste en <b>${km(a.manejada_desde_km)} km</b> (${fechaCorta(a.manejada_desde_en)}).`;
  } else {
    contexto = ultimoTexto(a);
  }
  const textoBoton = modo === 'relevo' ? `Cerrar la de ${esc(otro)} y comenzar la mía` : modo === 'carga' ? 'Guardar carga' : TITULOS[modo];
  return `${cabecera(a.nombre)}<main>
    ${quien(v.persona)}
    <h1 class="titulo">${titulo}</h1>
    <p class="contexto">${contexto}</p>
    <label class="campo-etiqueta" for="km">${modo === 'carga' ? 'Kilometraje al cargar' : 'Kilometraje del tablero'}</label>
    <div class="odometro grande">
      <span class="celdas" id="odo-celdas">${celdas(form.km || '')}</span>
      <span class="unidad">km</span>
      <input id="km" class="odo-input" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="done" maxlength="7" value="${esc(form.km || '')}">
    </div>
    <div class="aviso" id="aviso-km" role="status"></div>
    ${modo === 'carga' ? camposCarga() : ''}
    ${camposFotos(modo)}
    <div class="acciones">
      <button class="btn" id="guardar" data-accion="guardar" disabled>${textoBoton}</button>
      ${modo === 'relevo' ? '<button class="btn fantasma" data-accion="volver">No, volver</button>' : ''}
    </div>
  </main>`;
}

function camposCarga() {
  const lleno = form.lleno !== false;
  return `<label class="campo-etiqueta" for="monto">Monto de la boleta</label>
    <div class="monto"><span>$</span><input id="monto" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0" value="${form.monto ? km(Number(form.monto)) : ''}"></div>
    <p class="campo-etiqueta">¿Llenaste el estanque?</p>
    <div class="opciones" role="group" aria-label="¿Llenaste el estanque?">
      <button class="opcion" data-accion="lleno" data-valor="si" aria-pressed="${lleno}">Sí</button>
      <button class="opcion" data-accion="lleno" data-valor="no" aria-pressed="${!lleno}">No</button>
    </div>
    ${lleno ? '' : '<p class="fino">El monto se suma a la próxima carga con estanque lleno.</p>'}`;
}

function camposFotos(modo) {
  const tipos = modo === 'carga' ? [['boleta', 'Foto de la boleta'], ['tablero', 'Foto del tablero']] : [['tablero', 'Foto del tablero']];
  const bloques = tipos.map(([tipo, texto]) => {
    const f = form.fotos[tipo];
    if (f) {
      return `<div class="foto-lista"><img src="${f.url}" alt=""><span>${texto}</span><button class="enlace" data-accion="quitar-foto" data-tipo="${tipo}">Quitar</button></div>`;
    }
    return `<label class="foto-btn">${ICONO.camara}<span>${texto} <small>(opcional)</small></span><input type="file" accept="image/*" data-foto="${tipo}"></label>`;
  });
  return `<div class="fotos">${bloques.join('')}</div>`;
}

function prepararForm() {
  const input = document.getElementById('km');
  if (!input) return;
  actualizarKm();
  if (!form.enfocado) {
    form.enfocado = true;
    input.focus({ preventScroll: true });
  }
}

function actualizarKm() {
  const v = vista();
  const a = auto(v.auto);
  const valor = form.km || '';
  const caja = document.getElementById('odo-celdas');
  if (caja) caja.innerHTML = celdas(valor);
  const r = evaluarKm(form.modo, valor, a, nombre);
  const aviso = document.getElementById('aviso-km');
  if (aviso) {
    aviso.className = `aviso ${r.tipo}`;
    const icono = r.tipo === 'ok' ? ICONO.check : r.tipo === 'mal' ? ICONO.cruz : '';
    aviso.innerHTML = r.texto ? `${icono}<span>${r.texto}</span>` : '';
  }
  form.kmValido = r.puede;
  actualizarBoton();
}

function actualizarBoton() {
  const b = document.getElementById('guardar');
  if (!b) return;
  const montoOk = form.modo !== 'carga' || Number(form.monto) > 0;
  b.disabled = guardando || !form.kmValido || !montoOk;
}

function limpiarFotos() {
  for (const f of Object.values(form.fotos || {})) if (f && f.url) URL.revokeObjectURL(f.url);
}

async function guardar() {
  const v = vista();
  const a = auto(v.auto);
  const b = document.getElementById('guardar');
  if (guardando || !b || !a) return;
  const n = Number(form.km);
  const modo = form.modo;
  const textoOriginal = b.innerHTML;
  guardando = true;
  b.disabled = true;
  b.textContent = 'Guardando…';
  try {
    const fotos = {};
    for (const [tipo, f] of Object.entries(form.fotos || {})) {
      if (!f) continue;
      b.textContent = 'Subiendo foto…';
      const blob = await prepararFoto(f.archivo);
      fotos[tipo] = await api.subirFoto(rutaFoto(a.id, tipo, blob.type), blob);
    }
    b.textContent = 'Guardando…';
    let r;
    if (modo === 'iniciar' || modo === 'terminar') {
      const fila = await api.insertar('registros', {
        auto_id: a.id,
        miembro_id: v.persona,
        tipo: modo === 'iniciar' ? 'toma' : 'deja',
        odometro: n,
        foto_path: fotos.tablero || null,
        creado_por: v.persona,
      });
      r = { modo, tabla: 'registros', ids: [fila.id], km: n, ultimo: a.ultimo_odometro, desde: a.manejada_desde_km };
    } else if (modo === 'relevo') {
      const res = await api.cerrarYComenzar({ autoId: a.id, miembroId: v.persona, odometro: n, fotoPath: fotos.tablero || null });
      r = { modo, tabla: 'registros', ids: [res.toma_id, res.deja_id], km: n, desde: a.manejada_desde_km, de: res.cerrado_de };
    } else {
      const monto = Number(form.monto);
      const lleno = form.lleno !== false;
      const fila = await api.insertar('cargas', {
        auto_id: a.id,
        pagado_por: v.persona,
        monto,
        odometro: n,
        estanque_lleno: lleno,
        foto_boleta_path: fotos.boleta || null,
        foto_odometro_path: fotos.tablero || null,
        creado_por: v.persona,
      });
      r = { modo, tabla: 'cargas', ids: [fila.id], km: n, monto, lleno, ultimo: a.ultimo_odometro };
    }
    limpiarFotos();
    await cargar();
    guardando = false;
    reemplazar({ pantalla: 'listo', persona: v.persona, auto: v.auto, resultado: r });
  } catch (e) {
    guardando = false;
    b.innerHTML = textoOriginal;
    actualizarBoton();
    toast(e.message, true);
    if (['MANEJADA_EN_CURSO', 'SIN_MANEJADA', 'MISMA_PERSONA'].includes(e.codigo)) {
      await cargar();
      volver();
    }
  }
}

// ---------- resultado ----------
function pantallaListo(v) {
  const r = v.resultado;
  let bien = true;
  let titulo;
  let texto;
  if (r.modo === 'iniciar') {
    titulo = 'Manejada iniciada';
    if (r.ultimo === null) texto = `Partiste en ${km(r.km)} km. Es el primer registro de este auto.`;
    else if (r.km === r.ultimo) texto = `Partiste en ${km(r.km)} km y calzó con el último registro.`;
    else {
      bien = false;
      texto = `Partiste en ${km(r.km)} km. No calzó: ${km(r.km - r.ultimo)} km quedaron por confirmar en el historial.`;
    }
  } else if (r.modo === 'terminar') {
    titulo = 'Manejada terminada';
    texto = `Recorriste ${km(r.km - r.desde)} km. El auto quedó en ${km(r.km)} km.`;
  } else if (r.modo === 'relevo') {
    titulo = `Cerraste la manejada de ${esc(nombre(r.de))}`;
    texto = `Sus ${km(r.km - r.desde)} km quedaron por confirmar. Tu manejada partió en ${km(r.km)} km.`;
  } else {
    titulo = 'Carga guardada';
    texto = `${pesos(r.monto)} en ${km(r.km)} km, ${r.lleno ? 'estanque lleno' : 'carga parcial'}.`;
    const ciclo = datos.ciclos.find((c) => c.carga_cierre_id === r.ids[0]);
    if (ciclo && ciclo.km_total > 0) texto += ` Se reparte entre los ${km(ciclo.km_total)} km desde la boleta anterior.`;
    else if (ciclo) texto += ' Es la primera boleta: marca el punto de partida.';
    else if (!r.lleno) texto += ' Se sumará a la próxima carga con estanque lleno.';
  }
  return `${cabecera()}<main class="listo">
    <div class="sello${bien ? '' : ' mal'}">${bien ? ICONO.checkGrande : ICONO.cruzGrande}</div>
    <h1 class="titulo">${titulo}</h1>
    <p class="contexto">${texto}</p>
    <div class="acciones">
      <button class="btn" data-accion="inicio">Listo</button>
      <button class="btn fantasma" data-accion="deshacer" data-confirmar="Toca otra vez para deshacer">Deshacer</button>
    </div>
  </main>`;
}

async function deshacer(b) {
  const r = vista().resultado;
  if (guardando || !r) return;
  guardando = true;
  b.disabled = true;
  try {
    await api.borrar(r.tabla, r.ids);
    await cargar();
    guardando = false;
    toast('Listo, se deshizo.');
    volver();
  } catch (e) {
    guardando = false;
    b.disabled = false;
    toast(e.message, true);
  }
}

// ---------- ajustes y pagos ----------
async function cargarCortes() {
  try {
    cortes = await api.cortesMensuales();
  } catch (e) {
    cortes = [];
    toast(e.message, true);
  }
  if (vista().pantalla === 'ajustes') render();
}

function listaMeses() {
  if (!cortes) return '<p class="nada">Cargando meses…</p>';
  if (!cortes.length) return '<p class="nada">Todavía no hay movimientos para descargar.</p>';
  const meses = [...new Set(cortes.map((c) => c.mes))];
  const filas = meses
    .map((mes) => {
      const delMes = cortes.filter((c) => c.mes === mes);
      const kmMes = delMes.reduce((s, c) => s + c.km, 0);
      const boletas = delMes.reduce((s, c) => s + c.boletas, 0);
      const titulo = nombreMes(mes).charAt(0).toUpperCase() + nombreMes(mes).slice(1);
      return `<li><span><b>${esc(titulo)}</b><small>${km(kmMes)} km manejados, ${pesos(boletas)} en boletas</small></span><button class="btn secundario chico" data-accion="descargar" data-mes="${esc(mes)}">${ICONO.descarga}Descargar</button></li>`;
    })
    .join('');
  return `<ul class="meses">${filas}</ul>
    <div class="acciones"><button class="btn" data-accion="descargar" data-mes="">${ICONO.descarga}Descargar todos los meses</button></div>`;
}

function pantallaAjustes() {
  return `${cabecera('Inicio')}<main>
    <h1 class="titulo">Ajustes</h1>
    <h2 class="subtitulo">Historial mensual</h2>
    <p class="contexto">Cada mes queda guardado. Se descarga como tabla: quién manejó, km, fecha, monto y monto por km, con las cargas de bencina entre medio y el corte del mes.</p>
    ${listaMeses()}
    <h2 class="subtitulo">Cómo se reparte</h2>
    <ul class="reglas">
      <li>Cada boleta se reparte según los km que manejó cada uno desde la boleta anterior. Cargar en plena manejada la corta en dos.</li>
      <li>Si hay una manejada en curso, nadie más parte en ese auto. Quien llega puede cerrarla y comenzar la suya.</li>
      <li>Los km de una manejada cerrada por otra persona, y los que nadie registró, quedan por confirmar.</li>
      <li>Si nadie los confirma en ${datos.dias_para_repartir} días, se reparten entre todos.</li>
    </ul>
    <div class="acciones"><button class="btn fantasma" data-accion="recargar">Actualizar datos</button></div>
  </main>`;
}

async function descargar(b) {
  if (guardando) return;
  guardando = true;
  b.disabled = true;
  const original = b.innerHTML;
  b.textContent = 'Preparando…';
  const mes = b.dataset.mes || null;
  try {
    const [historial, todos, modulo] = await Promise.all([api.historialMensual(mes), api.cortesMensuales(), import('./exportar.js')]);
    const bytes = modulo.excelMensual(historial, mes ? todos.filter((c) => c.mes === mes) : todos);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = mes ? `historial-autos-${mes}.xlsx` : `historial-autos-completo-${hoyArchivo()}.xlsx`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('Historial descargado.');
  } catch (e) {
    toast(e.message || 'No se pudo preparar el historial.', true);
  } finally {
    guardando = false;
    b.disabled = false;
    b.innerHTML = original;
  }
}

function pantallaPago() {
  const chips = (campo) =>
    datos.miembros
      .map(
        (m) =>
          `<button class="chip" style="--c:${color(m.id)}" data-accion="pago-elegir" data-campo="${campo}" data-id="${m.id}" aria-pressed="${form[campo] === m.id}">${esc(m.nombre)}</button>`,
      )
      .join('');
  return `${cabecera('Cuentas')}<main>
    <h1 class="titulo">Registrar pago</h1>
    <p class="campo-etiqueta">¿Quién pagó?</p>
    <div class="chips">${chips('de')}</div>
    <p class="campo-etiqueta">¿A quién?</p>
    <div class="chips">${chips('a')}</div>
    <label class="campo-etiqueta" for="monto-pago">Monto</label>
    <div class="monto"><span>$</span><input id="monto-pago" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0" value="${form.montoPago ? km(Number(form.montoPago)) : ''}"></div>
    <div class="acciones"><button class="btn" id="guardar-pago" data-accion="guardar-pago" disabled>Guardar pago</button></div>
  </main>`;
}

function actualizarPago() {
  const b = document.getElementById('guardar-pago');
  if (b) b.disabled = guardando || !form.de || !form.a || form.de === form.a || !(Number(form.montoPago) > 0);
}

async function guardarPago(b) {
  if (guardando) return;
  guardando = true;
  b.disabled = true;
  b.textContent = 'Guardando…';
  try {
    await api.insertar('pagos', { de_miembro: form.de, a_miembro: form.a, monto: Number(form.montoPago), creado_por: form.de });
    await cargar();
    guardando = false;
    toast('Pago registrado.');
    volver();
  } catch (e) {
    guardando = false;
    b.textContent = 'Guardar pago';
    actualizarPago();
    toast(e.message, true);
  }
}

// ---------- acciones con espera ----------
async function conEspera(b, tarea, mensaje) {
  if (guardando) return;
  guardando = true;
  b.disabled = true;
  try {
    await tarea();
    await cargar();
    guardando = false;
    render();
    if (mensaje) toast(mensaje);
  } catch (e) {
    guardando = false;
    if (b.isConnected) {
      b.disabled = false;
      b.classList.remove('confirmando');
      if (b.dataset.original) b.innerHTML = b.dataset.original;
    }
    toast(e.message, true);
  }
}

async function asignar(d) {
  const desde = Number(d.desde);
  const hasta = Number(d.hasta);
  // Las confirmaciones conocidas: las del estado y las de meses anteriores abiertos
  const conocidas = new Map(
    [...datos.asignaciones, ...[...detalles.values()].flatMap((x) => x.asignaciones || [])].map((x) => [x.id, x]),
  );
  const previas = [...conocidas.values()].filter((x) => x.auto_id === d.auto && x.km_desde < hasta && x.km_hasta > desde);
  if (previas.length) await api.borrar('asignaciones_vacio', previas.map((x) => x.id));
  await api.insertar('asignaciones_vacio', {
    auto_id: d.auto,
    km_desde: desde,
    km_hasta: hasta,
    miembro_id: d.miembro || null,
    creado_por: d.miembro || null,
  });
}

function pedirConfirmacion(b) {
  b.dataset.original = b.innerHTML;
  b.textContent = b.dataset.confirmar;
  b.classList.add('confirmando');
  setTimeout(() => {
    if (b.isConnected && b.classList.contains('confirmando') && !b.disabled) {
      b.classList.remove('confirmando');
      b.innerHTML = b.dataset.original;
    }
  }, 4000);
}

// ---------- eventos ----------
raiz.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-accion]');
  if (!b || b.disabled) return;
  if (b.dataset.confirmar && !b.classList.contains('confirmando')) {
    ev.preventDefault();
    pedirConfirmacion(b);
    return;
  }
  const v = vista();
  const d = b.dataset;
  switch (d.accion) {
    case 'volver':
      return volver();
    case 'inicio':
      return alInicio();
    case 'ajustes':
      cortes = null;
      ir({ pantalla: 'ajustes' });
      return cargarCortes();
    case 'reintentar':
      errorCarga = '';
      render();
      return cargar().then(() => render());
    case 'pestana':
      return reemplazar({ ...v, tab: d.id }, { limpiar: false, arriba: false });
    case 'uso-periodo':
      return reemplazar({ ...v, usoPeriodo: d.valor }, { limpiar: false, arriba: false });
    case 'uso-auto':
      return reemplazar({ ...v, usoAuto: d.valor || null }, { limpiar: false, arriba: false });
    case 'uso-mover': {
      const paso = Number(d.paso);
      const mesActual = mesDe(datos.ahora);
      if (v.usoPeriodo === 'anio') {
        const anio = String(Number(v.usoAnio || mesActual.slice(0, 4)) + paso);
        return reemplazar({ ...v, usoAnio: anio }, { limpiar: false, arriba: false });
      }
      return reemplazar({ ...v, usoMes: sumarMeses(v.usoMes || mesActual, paso) }, { limpiar: false, arriba: false });
    }
    case 'mes-detalle': {
      const clave = `${d.auto}|${d.mes}`;
      if (abiertos.has(clave)) abiertos.delete(clave);
      else abiertos.add(clave);
      return render();
    }
    case 'mes-reintentar':
      detalles.delete(`${d.auto}|${d.mes}`);
      return render();
    case 'ver-uso':
      pila[0] = { ...pila[0], tab: 'uso', usoPersona: d.persona, usoPeriodo: 'todo', usoAuto: null, enfocar: true };
      return alInicio();
    case 'uso-persona':
      return reemplazar({ ...v, usoPersona: d.valor || null }, { limpiar: false, arriba: false });
    case 'persona':
      return ir({ pantalla: 'autos', persona: d.id });
    case 'auto':
      return ir({ pantalla: 'auto', persona: v.persona, auto: d.id });
    case 'soy-tenedor': {
      const a = auto(v.auto);
      return reemplazar({ ...v, persona: a.tenedor });
    }
    case 'soy-otro':
      return ir({ pantalla: 'form', modo: 'relevo', persona: v.persona, auto: v.auto });
    case 'form':
      return ir({ pantalla: 'form', modo: d.modo, persona: v.persona, auto: v.auto });
    case 'lleno':
      form.lleno = d.valor === 'si';
      return render();
    case 'quitar-foto': {
      const f = form.fotos && form.fotos[d.tipo];
      if (f) URL.revokeObjectURL(f.url);
      if (form.fotos) delete form.fotos[d.tipo];
      return render();
    }
    case 'guardar':
      return guardar();
    case 'deshacer':
      return deshacer(b);
    case 'borrar':
      return conEspera(b, () => api.borrar(d.tabla, d.ids.split(',')), 'Borrado.');
    case 'asignar':
      return conEspera(b, () => asignar(d), 'Confirmado.');
    case 'desasignar':
      return conEspera(b, () => api.borrar('asignaciones_vacio', d.ids.split(',')));
    case 'pagar':
      return conEspera(
        b,
        () => api.insertar('pagos', { de_miembro: d.de, a_miembro: d.a, monto: Number(d.monto), creado_por: d.de }),
        'Pago registrado.',
      );
    case 'nuevo-pago':
      return ir({ pantalla: 'pago' });
    case 'pago-elegir':
      form[d.campo] = d.id;
      return render();
    case 'guardar-pago':
      return guardarPago(b);
    case 'descargar':
      return descargar(b);
    case 'recargar':
      return conEspera(
        b,
        async () => {
          cortes = await api.cortesMensuales();
        },
        'Datos actualizados.',
      );
    default:
      return undefined;
  }
});

raiz.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.id === 'km') {
    const limpio = soloDigitos(t.value).slice(0, 7);
    if (t.value !== limpio) t.value = limpio;
    form.km = limpio;
    actualizarKm();
  } else if (t.id === 'monto' || t.id === 'monto-pago') {
    const limpio = soloDigitos(t.value).replace(/^0+/, '').slice(0, 8);
    const campo = t.id === 'monto' ? 'monto' : 'montoPago';
    form[campo] = limpio;
    t.value = limpio ? km(Number(limpio)) : '';
    if (campo === 'monto') actualizarBoton();
    else actualizarPago();
  }
});

raiz.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') ev.target.blur();
});

raiz.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.dataset && t.dataset.foto && t.files && t.files[0]) {
    const archivo = t.files[0];
    form.fotos = form.fotos || {};
    form.fotos[t.dataset.foto] = { archivo, url: URL.createObjectURL(archivo) };
    render();
  }
});

// ---------- arranque ----------
render();
cargar().then(() => render());
