-- =====================================================================
-- Auto Compartido · 11 · Uso de los autos y meses resumidos
-- Para la pestaña "Uso", la tarjeta "Cómo vas" y el historial por mes:
-- * v_uso_mensual: km, plata, boletas y manejadas por mes, auto y persona.
-- * app_estado suma el uso por mes, los km de cada uno desde su último
--   pago y la fecha del primer registro (de todo y de cada auto).
-- * app_mes: el detalle de un mes de un auto, para abrirlo desde su
--   tarjeta resumida. Trae también los eventos vecinos, para que las
--   manejadas que cruzan de un mes a otro se vean completas.
-- No cambia ninguna regla de reparto.
-- =====================================================================

-- Uso por mes (hora de Santiago), auto y persona.
-- categoria: 'persona' (manejó, confirmó km o pagó una boleta),
--            'entre_todos' (km repartidos entre todos) o 'por_confirmar'.
-- Un tramo cuenta en el mes en que empezó, igual que en v_historial_mensual.
create view public.v_uso_mensual
with (security_invoker = true) as
with base as (
  select h.mes,
         h.auto_id,
         h.miembro_id,
         case h.tipo
           when 'km_entre_todos' then 'entre_todos'
           when 'km_por_confirmar' then 'por_confirmar'
           else 'persona'
         end as categoria,
         h.km,
         case when h.monto is not null then h.km else 0 end as km_valorizados,
         coalesce(h.monto, 0) as monto,
         0 as boletas,
         0 as n_cargas,
         0 as manejadas
  from public.v_historial_mensual h
  where h.tipo <> 'carga'
  union all
  select h.mes, h.auto_id, h.miembro_id, 'persona',
         0, 0, 0,
         case when h.cuenta then coalesce(h.boleta, 0) else 0 end,
         1, 0
  from public.v_historial_mensual h
  where h.tipo = 'carga'
  union all
  select to_char(r.registrado_en at time zone 'America/Santiago', 'YYYY-MM'),
         r.auto_id, r.miembro_id, 'persona',
         0, 0, 0, 0, 0, 1
  from public.registros r
  where r.tipo = 'toma'
)
select b.mes,
       b.auto_id,
       b.miembro_id,
       b.categoria,
       sum(b.km)::integer as km,
       sum(b.km_valorizados)::integer as km_valorizados,
       sum(b.monto)::integer as monto,
       sum(b.boletas)::integer as boletas,
       sum(b.n_cargas)::integer as n_cargas,
       sum(b.manejadas)::integer as manejadas
from base b
group by b.mes, b.auto_id, b.miembro_id, b.categoria;

-- ---------------------------------------------------------------------
-- Todo lo que la app necesita, en una sola llamada
-- p_limite: últimos eventos por auto (null = todo, para descargar)
-- Nuevo: 'inicio' (primer registro, y por auto), 'uso' (v_uso_mensual)
-- y 'desde_pago' (km de cada uno desde su último pago, por auto).
-- ---------------------------------------------------------------------
create or replace function public.app_estado(p_limite integer default 300)
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  with ev as (
    select e.*,
           row_number() over (partition by e.auto_id order by e.n desc) as rn
    from public.v_eventos_estado e
  ),
  ev_lim as (
    select ev.* from ev where p_limite is null or ev.rn <= p_limite
  ),
  ventana as (
    select l.auto_id, min(l.odometro) as km_min
    from ev_lim l
    group by l.auto_id
  )
  select json_build_object(
    'ahora', now(),
    'dias_para_repartir', (select c.dias_para_repartir from public.configuracion c limit 1),
    'inicio', (select min(e.ocurrido_en) from public.v_eventos e),
    'miembros', coalesce((
      select json_agg(json_build_object('id', m.id, 'nombre', m.nombre) order by m.nombre)
      from public.miembros m
      where m.activo), '[]'::json),
    'autos', coalesce((
      select json_agg(json_build_object(
        'id', a.auto_id,
        'nombre', a.nombre,
        'ultimo_odometro', a.ultimo_odometro,
        'ultimo_tipo', a.ultimo_tipo,
        'ultimo_miembro', a.ultimo_miembro,
        'ultimo_en', a.ultimo_en,
        'tenedor', a.tenedor,
        'manejada_desde_km', a.manejada_desde_km,
        'manejada_desde_en', a.manejada_desde_en,
        'n_cargas', (select count(*) from public.cargas c where c.auto_id = a.auto_id),
        'inicio', (select min(e.ocurrido_en) from public.v_eventos e where e.auto_id = a.auto_id)
      ) order by a.nombre)
      from public.v_autos_estado a
      where a.activo), '[]'::json),
    'eventos', coalesce((
      select json_agg(json_build_object(
        'id', l.id,
        'auto_id', l.auto_id,
        'miembro_id', l.miembro_id,
        'tipo', l.tipo,
        'odometro', l.odometro,
        'ocurrido_en', l.ocurrido_en,
        'n', l.n,
        'tenedor', l.tenedor,
        'creado_por', l.creado_por,
        'confirmado', l.confirmado,
        'monto', c.monto,
        'litros', c.litros,
        'estanque_lleno', c.estanque_lleno,
        'foto', coalesce(r.foto_path, c.foto_odometro_path),
        'foto_boleta', c.foto_boleta_path
      ) order by l.auto_id, l.n)
      from ev_lim l
      left join public.registros r on r.id = l.id
      left join public.cargas c on c.id = l.id), '[]'::json),
    'vacios', coalesce((
      select json_agg(json_build_object(
        'auto_id', v.auto_id,
        'km_desde', v.km_desde,
        'km_hasta', v.km_hasta,
        'km', v.km,
        'km_asignados', v.km_asignados,
        'km_pendientes', v.km_pendientes,
        'estado', v.estado,
        'sugerido', v.sugerido,
        'revelado_en', v.revelado_en,
        'se_reparte_el', v.se_reparte_el
      ) order by v.auto_id, v.km_desde)
      from public.v_vacios v
      join ventana w on w.auto_id = v.auto_id
      where v.km_hasta > w.km_min), '[]'::json),
    'asignaciones', coalesce((
      select json_agg(json_build_object(
        'id', a.id,
        'auto_id', a.auto_id,
        'km_desde', a.km_desde,
        'km_hasta', a.km_hasta,
        'miembro_id', a.miembro_id,
        'creado_en', a.creado_en
      ) order by a.auto_id, a.km_desde)
      from public.asignaciones_vacio a
      join ventana w on w.auto_id = a.auto_id
      where a.km_hasta > w.km_min), '[]'::json),
    'ciclos', coalesce((
      select json_agg(json_build_object(
        'auto_id', c.auto_id,
        'ciclo_n', c.ciclo_n,
        'carga_cierre_id', c.carga_cierre_id,
        'km_desde', c.km_desde,
        'km_hasta', c.km_hasta,
        'km_total', c.km_total,
        'costo', c.costo,
        'n_cargas', c.n_cargas,
        'cerrado_en', c.cerrado_en
      ) order by c.auto_id, c.ciclo_n)
      from public.v_ciclos c), '[]'::json),
    'reparto', coalesce((
      select json_agg(json_build_object(
        'auto_id', k.auto_id,
        'ciclo_n', k.ciclo_n,
        'miembro_id', k.miembro_id,
        'origen', k.origen,
        'km', k.km
      ) order by k.auto_id, k.ciclo_n)
      from public.v_km_ciclo k), '[]'::json),
    'saldos', coalesce((
      select json_agg(json_build_object(
        'miembro_id', s.miembro_id,
        'nombre', s.nombre,
        'activo', s.activo,
        'pagado', s.pagado_bencina,
        'consumo', s.consumo_bencina,
        'transferido', s.transferido,
        'recibido', s.recibido,
        'saldo', s.saldo
      ) order by s.nombre)
      from public.v_saldos s), '[]'::json),
    'pendientes', coalesce((
      select json_agg(json_build_object(
        'auto_id', p.auto_id,
        'nombre', p.nombre,
        'por_vacios', p.monto_por_vacios,
        'sin_cerrar', p.monto_cargas_sin_cerrar
      ) order by p.nombre)
      from public.v_pendientes p), '[]'::json),
    'pagos', coalesce((
      select json_agg(json_build_object(
        'id', x.id,
        'de', x.de_miembro,
        'a', x.a_miembro,
        'monto', x.monto,
        'nota', x.nota,
        'pagado_en', x.pagado_en
      ) order by x.pagado_en desc)
      from (
        select p.*
        from public.pagos p
        order by p.pagado_en desc
        limit case when p_limite is null then null else 50 end
      ) x), '[]'::json),
    'uso', coalesce((
      select json_agg(json_build_object(
        'mes', u.mes,
        'auto_id', u.auto_id,
        'miembro_id', u.miembro_id,
        'categoria', u.categoria,
        'km', u.km,
        'km_valorizados', u.km_valorizados,
        'monto', u.monto,
        'boletas', u.boletas,
        'n_cargas', u.n_cargas,
        'manejadas', u.manejadas
      ) order by u.mes, u.auto_id, u.categoria, u.miembro_id)
      from public.v_uso_mensual u), '[]'::json),
    'desde_pago', coalesce((
      select json_agg(json_build_object(
        'miembro_id', x.miembro_id,
        'desde', x.desde,
        'auto_id', x.auto_id,
        'km', x.km
      ) order by x.nombre, x.auto_id)
      from (
        select m.id as miembro_id,
               m.nombre,
               up.desde,
               h.auto_id,
               coalesce(sum(h.km), 0)::integer as km
        from public.miembros m
        cross join lateral (
          select max(p.pagado_en) as desde
          from public.pagos p
          where p.de_miembro = m.id or p.a_miembro = m.id
        ) up
        left join public.v_historial_mensual h
          on h.miembro_id = m.id
         and h.tipo <> 'carga'
         and (up.desde is null or h.fecha >= up.desde)
        where m.activo
        group by m.id, m.nombre, up.desde, h.auto_id
      ) x), '[]'::json)
  )
$$;

-- ---------------------------------------------------------------------
-- Detalle de un mes de un auto (p_mes = 'AAAA-MM', hora de Santiago),
-- con la misma forma que 'eventos', 'vacios' y 'asignaciones' de
-- app_estado. Suma los eventos vecinos: el siguiente, y hacia atrás
-- hasta el inicio de la manejada que venía abierta, para que cada
-- tramo se arme completo. La app muestra los que empezaron en el mes.
-- ---------------------------------------------------------------------
create function public.app_mes(p_auto_id uuid, p_mes text)
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  with ev as (
    select e.*
    from public.v_eventos_estado e
    where e.auto_id = p_auto_id
  ),
  limites as (
    select min(ev.n) as n_min, max(ev.n) as n_max
    from ev
    where to_char(ev.ocurrido_en at time zone 'America/Santiago', 'YYYY-MM') = p_mes
  ),
  desde as (
    select coalesce(
             (select max(t.n)
              from ev t
              where t.tipo = 'toma'
                and t.n <= l.n_min - 1
                and exists (select 1 from ev p where p.n = l.n_min - 1 and p.tenedor is not null)),
             l.n_min - 1) as n_desde,
           l.n_max + 1 as n_hasta
    from limites l
    where l.n_min is not null
  ),
  sel as (
    select ev.*
    from ev
    join desde d on ev.n between d.n_desde and d.n_hasta
  ),
  rango as (
    select min(s.odometro) as km_min, max(s.odometro) as km_max
    from sel s
  )
  select json_build_object(
    'auto_id', p_auto_id,
    'mes', p_mes,
    'eventos', coalesce((
      select json_agg(json_build_object(
        'id', s.id,
        'auto_id', s.auto_id,
        'miembro_id', s.miembro_id,
        'tipo', s.tipo,
        'odometro', s.odometro,
        'ocurrido_en', s.ocurrido_en,
        'n', s.n,
        'tenedor', s.tenedor,
        'creado_por', s.creado_por,
        'confirmado', s.confirmado,
        'monto', c.monto,
        'litros', c.litros,
        'estanque_lleno', c.estanque_lleno,
        'foto', coalesce(r.foto_path, c.foto_odometro_path),
        'foto_boleta', c.foto_boleta_path
      ) order by s.n)
      from sel s
      left join public.registros r on r.id = s.id
      left join public.cargas c on c.id = s.id), '[]'::json),
    'vacios', coalesce((
      select json_agg(json_build_object(
        'auto_id', v.auto_id,
        'km_desde', v.km_desde,
        'km_hasta', v.km_hasta,
        'km', v.km,
        'km_asignados', v.km_asignados,
        'km_pendientes', v.km_pendientes,
        'estado', v.estado,
        'sugerido', v.sugerido,
        'revelado_en', v.revelado_en,
        'se_reparte_el', v.se_reparte_el
      ) order by v.km_desde)
      from public.v_vacios v
      cross join rango w
      where v.auto_id = p_auto_id
        and v.km_hasta > w.km_min
        and v.km_desde < w.km_max), '[]'::json),
    'asignaciones', coalesce((
      select json_agg(json_build_object(
        'id', a.id,
        'auto_id', a.auto_id,
        'km_desde', a.km_desde,
        'km_hasta', a.km_hasta,
        'miembro_id', a.miembro_id,
        'creado_en', a.creado_en
      ) order by a.km_desde)
      from public.asignaciones_vacio a
      cross join rango w
      where a.auto_id = p_auto_id
        and a.km_hasta > w.km_min
        and a.km_desde < w.km_max), '[]'::json)
  )
$$;
