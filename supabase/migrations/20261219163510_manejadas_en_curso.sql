-- =====================================================================
-- Auto Compartido · 08 · Manejadas en curso y cierre por otra persona
--
-- Reglas nuevas (pedidas por Baltasar):
-- * Si hay una manejada en curso, nadie puede iniciar otra en ese auto.
-- * Quien llega puede cerrar la manejada abierta de otro y comenzar la
--   suya con el mismo kilometraje. Los km de la manejada cerrada por otro
--   quedan POR CONFIRMAR (vacío), con la persona que la inició como
--   probable, para revisarlos a fin de mes ("sí fui yo" / "no fui yo").
-- * Una carga de bencina corta la cuenta en ese km (ya era así).
-- * Los km por confirmar se reparten entre todos si nadie los confirma
--   en 30 días.
-- * A igual kilometraje, los eventos se ordenan por hora de registro.
-- =====================================================================

drop view if exists public.v_autos_estado, public.v_pendientes, public.v_saldos,
  public.v_km_ciclo, public.v_ciclos, public.v_vacios, public.v_segmentos,
  public.v_eventos_estado, public.v_eventos cascade;

-- Todos los eventos de odómetro, con quién los registró
create view public.v_eventos
with (security_invoker = true) as
select r.id, r.auto_id, r.miembro_id, r.tipo, r.odometro,
       r.registrado_en as ocurrido_en, r.creado_en, r.creado_por
from public.registros r
union all
select c.id, c.auto_id, c.pagado_por as miembro_id, 'carga'::text as tipo, c.odometro,
       c.cargado_en as ocurrido_en, c.creado_en, c.creado_por
from public.cargas c;

-- Secuencia ordenada y quién tiene el auto después de cada evento
create view public.v_eventos_estado
with (security_invoker = true) as
with ordenados as (
  select e.*,
         row_number() over (
           partition by e.auto_id
           order by e.odometro, e.ocurrido_en, e.creado_en,
                    case e.tipo when 'deja' then 0 when 'carga' then 1 else 2 end,
                    e.id
         ) as n
  from public.v_eventos e
),
grupos as (
  select o.*,
         count(*) filter (where o.tipo = 'toma')
           over (partition by o.auto_id order by o.n) as grupo_toma
  from ordenados o
),
con_toma as (
  select g.*,
         case
           when g.grupo_toma > 0
           then first_value(g.miembro_id) over (partition by g.auto_id, g.grupo_toma order by g.n)
         end as miembro_toma
  from grupos g
)
select t.id, t.auto_id, t.miembro_id, t.tipo, t.odometro, t.ocurrido_en, t.creado_en, t.n,
       case
         when t.miembro_toma is null then null
         when bool_or(t.tipo = 'deja' and t.miembro_id = t.miembro_toma)
                over (partition by t.auto_id, t.grupo_toma order by t.n)
           then null
         else t.miembro_toma
       end as tenedor,
       t.creado_por,
       (t.creado_por is null or t.creado_por = t.miembro_id) as confirmado
from con_toma t;

-- Tramos entre eventos: atribuidos a quien manejaba, o vacíos por confirmar
create view public.v_segmentos
with (security_invoker = true) as
with pares as (
  select e.auto_id,
         lag(e.id)          over w as evento_desde_id,
         lag(e.tipo)        over w as tipo_desde,
         lag(e.miembro_id)  over w as miembro_desde,
         lag(e.odometro)    over w as km_desde,
         lag(e.ocurrido_en) over w as desde_en,
         lag(e.creado_en)   over w as creado_desde,
         lag(e.tenedor)     over w as tenedor,
         e.id          as evento_hasta_id,
         e.tipo        as tipo_hasta,
         e.miembro_id  as miembro_hasta,
         e.odometro    as km_hasta,
         e.ocurrido_en as hasta_en,
         e.creado_en   as creado_hasta,
         e.confirmado  as confirmado_hasta
  from public.v_eventos_estado e
  window w as (partition by e.auto_id order by e.n)
),
clasificados as (
  select p.*,
         (p.tenedor is not null
          and (p.tipo_hasta = 'carga'
               or (p.tipo_hasta = 'deja'
                   and p.miembro_hasta = p.tenedor
                   and p.confirmado_hasta))) as cerrado
  from pares p
  where p.km_desde is not null
    and p.km_hasta > p.km_desde
)
select c.auto_id,
       c.km_desde,
       c.km_hasta,
       c.km_hasta - c.km_desde as km,
       case when c.cerrado then c.tenedor end as atribuido_a,
       case
         when c.cerrado then null
         else coalesce(c.tenedor,
                       case when c.tipo_hasta in ('deja', 'carga') then c.miembro_hasta end)
       end as sugerido,
       c.evento_desde_id,
       c.tipo_desde,
       c.miembro_desde,
       c.desde_en,
       c.evento_hasta_id,
       c.tipo_hasta,
       c.miembro_hasta,
       c.hasta_en,
       greatest(c.creado_desde, c.creado_hasta) as revelado_en
from clasificados c;

-- Vacíos: km por confirmar, con su estado
create view public.v_vacios
with (security_invoker = true) as
select s.auto_id,
       s.km_desde,
       s.km_hasta,
       s.km,
       coalesce(a.km_asignados, 0)::integer as km_asignados,
       (s.km - coalesce(a.km_asignados, 0))::integer as km_pendientes,
       case
         when s.km - coalesce(a.km_asignados, 0) <= 0 then 'resuelto'
         when s.revelado_en < now() - make_interval(days => cfg.dias_para_repartir) then 'repartido_auto'
         else 'pendiente'
       end as estado,
       s.sugerido,
       s.tipo_desde,
       s.miembro_desde,
       s.desde_en,
       s.tipo_hasta,
       s.miembro_hasta,
       s.hasta_en,
       s.revelado_en,
       s.revelado_en + make_interval(days => cfg.dias_para_repartir) as se_reparte_el
from public.v_segmentos s
cross join public.configuracion cfg
left join lateral (
  select sum(greatest(0, least(s.km_hasta, av.km_hasta) - greatest(s.km_desde, av.km_desde))) as km_asignados
  from public.asignaciones_vacio av
  where av.auto_id = s.auto_id
    and av.km_desde < s.km_hasta
    and av.km_hasta > s.km_desde
) a on true
where s.atribuido_a is null;

-- Ciclos cerrados: de una carga con estanque lleno a la siguiente
create view public.v_ciclos
with (security_invoker = true) as
with cierres as (
  select cc.auto_id,
         cc.ciclo_n,
         cc.id as carga_cierre_id,
         cc.odometro as km_hasta,
         cc.cargado_en as cerrado_en
  from public.v_cargas_ciclo cc
  where cc.estanque_lleno
),
inicio as (
  select e.auto_id, min(e.odometro) as km_min
  from public.v_eventos e
  group by e.auto_id
),
costos as (
  select cc.auto_id,
         cc.ciclo_n,
         sum(cc.monto)::integer as costo,
         count(*)::integer as n_cargas
  from public.v_cargas_ciclo cc
  group by cc.auto_id, cc.ciclo_n
),
rangos as (
  select ci.*,
         coalesce(lag(ci.km_hasta) over (partition by ci.auto_id order by ci.ciclo_n), i.km_min) as km_desde
  from cierres ci
  join inicio i on i.auto_id = ci.auto_id
)
select r.auto_id,
       r.ciclo_n,
       r.carga_cierre_id,
       r.km_desde,
       r.km_hasta,
       r.km_hasta - r.km_desde as km_total,
       r.cerrado_en,
       co.costo,
       co.n_cargas
from rangos r
join costos co on co.auto_id = r.auto_id and co.ciclo_n = r.ciclo_n;

-- Km de cada miembro en cada ciclo, según su origen
create view public.v_km_ciclo
with (security_invoker = true) as
with ciclos as (
  select c.auto_id, c.ciclo_n, c.km_desde, c.km_hasta
  from public.v_ciclos c
  where c.km_total > 0
),
segs as (
  select s.auto_id, s.km_desde, s.km_hasta, s.atribuido_a, s.revelado_en
  from public.v_segmentos s
),
limite as (
  select now() - make_interval(days => cfg.dias_para_repartir) as fecha
  from public.configuracion cfg
),
registrados as (
  select c.auto_id,
         c.ciclo_n,
         s.atribuido_a as miembro_id,
         'registrado'::text as origen,
         greatest(0, least(s.km_hasta, c.km_hasta) - greatest(s.km_desde, c.km_desde))::integer as km
  from ciclos c
  join segs s on s.auto_id = c.auto_id
             and s.atribuido_a is not null
             and s.km_desde < c.km_hasta
             and s.km_hasta > c.km_desde
),
asignados as (
  select c.auto_id,
         c.ciclo_n,
         av.miembro_id,
         (case when av.miembro_id is null then 'repartido' else 'reclamado' end)::text as origen,
         greatest(0, least(s.km_hasta, av.km_hasta, c.km_hasta)
                     - greatest(s.km_desde, av.km_desde, c.km_desde))::integer as km
  from ciclos c
  join segs s on s.auto_id = c.auto_id
             and s.atribuido_a is null
             and s.km_desde < c.km_hasta
             and s.km_hasta > c.km_desde
  join public.asignaciones_vacio av on av.auto_id = s.auto_id
             and av.km_desde < s.km_hasta
             and av.km_hasta > s.km_desde
),
libres as (
  select c.auto_id,
         c.ciclo_n,
         null::uuid as miembro_id,
         (case when s.revelado_en < (select l.fecha from limite l) then 'repartido' else 'pendiente' end)::text as origen,
         (greatest(0, least(s.km_hasta, c.km_hasta) - greatest(s.km_desde, c.km_desde))
          - coalesce((
              select sum(greatest(0, least(s.km_hasta, av.km_hasta, c.km_hasta)
                                     - greatest(s.km_desde, av.km_desde, c.km_desde)))
              from public.asignaciones_vacio av
              where av.auto_id = s.auto_id
                and av.km_desde < s.km_hasta
                and av.km_hasta > s.km_desde
            ), 0))::integer as km
  from ciclos c
  join segs s on s.auto_id = c.auto_id
             and s.atribuido_a is null
             and s.km_desde < c.km_hasta
             and s.km_hasta > c.km_desde
)
select x.auto_id, x.ciclo_n, x.miembro_id, x.origen, sum(x.km)::integer as km
from (
  select * from registrados
  union all
  select * from asignados
  union all
  select * from libres
) x
where x.km > 0
group by x.auto_id, x.ciclo_n, x.miembro_id, x.origen;

-- Saldo de cada miembro (positivo: le deben; negativo: debe)
create view public.v_saldos
with (security_invoker = true) as
with ciclos as (
  select c.auto_id, c.ciclo_n, c.costo::numeric as costo, c.km_total::numeric as km_total
  from public.v_ciclos c
  where c.km_total > 0
),
consumo_directo as (
  select k.miembro_id, sum(c.costo * k.km / c.km_total) as monto
  from public.v_km_ciclo k
  join ciclos c on c.auto_id = k.auto_id and c.ciclo_n = k.ciclo_n
  where k.miembro_id is not null
  group by k.miembro_id
),
cuota_repartida as (
  select coalesce(
           sum(c.costo * k.km / c.km_total)
             / nullif((select count(*) from public.miembros m where m.activo), 0),
           0) as monto
  from public.v_km_ciclo k
  join ciclos c on c.auto_id = k.auto_id and c.ciclo_n = k.ciclo_n
  where k.origen = 'repartido'
),
pagado as (
  select cc.pagado_por as miembro_id, sum(cc.monto) as monto
  from public.v_cargas_ciclo cc
  join ciclos c on c.auto_id = cc.auto_id and c.ciclo_n = cc.ciclo_n
  group by cc.pagado_por
),
transferido as (
  select p.de_miembro as miembro_id, sum(p.monto) as monto
  from public.pagos p
  group by p.de_miembro
),
recibido as (
  select p.a_miembro as miembro_id, sum(p.monto) as monto
  from public.pagos p
  group by p.a_miembro
),
base as (
  select m.id as miembro_id,
         m.nombre,
         m.activo,
         coalesce(pa.monto, 0) as pagado,
         coalesce(cd.monto, 0)
           + case when m.activo then (select cr.monto from cuota_repartida cr) else 0 end as consumo,
         coalesce(tr.monto, 0) as transferido,
         coalesce(re.monto, 0) as recibido
  from public.miembros m
  left join pagado pa on pa.miembro_id = m.id
  left join consumo_directo cd on cd.miembro_id = m.id
  left join transferido tr on tr.miembro_id = m.id
  left join recibido re on re.miembro_id = m.id
)
select b.miembro_id,
       b.nombre,
       b.activo,
       b.pagado::integer as pagado_bencina,
       round(b.consumo)::integer as consumo_bencina,
       b.transferido::integer as transferido,
       b.recibido::integer as recibido,
       round(b.pagado - b.consumo + b.transferido - b.recibido)::integer as saldo
from base b;

-- Montos aún sin repartir, por auto
create view public.v_pendientes
with (security_invoker = true) as
with ciclos as (
  select c.auto_id, c.ciclo_n, c.costo::numeric as costo, c.km_total::numeric as km_total
  from public.v_ciclos c
  where c.km_total > 0
),
por_vacios as (
  select k.auto_id, sum(c.costo * k.km / c.km_total) as monto
  from public.v_km_ciclo k
  join ciclos c on c.auto_id = k.auto_id and c.ciclo_n = k.ciclo_n
  where k.origen = 'pendiente'
  group by k.auto_id
),
sin_cerrar as (
  select cc.auto_id, sum(cc.monto) as monto
  from public.v_cargas_ciclo cc
  where not cc.ciclo_cerrado
  group by cc.auto_id
)
select a.id as auto_id,
       a.nombre,
       round(coalesce(v.monto, 0))::integer as monto_por_vacios,
       coalesce(s.monto, 0)::integer as monto_cargas_sin_cerrar
from public.autos a
left join por_vacios v on v.auto_id = a.id
left join sin_cerrar s on s.auto_id = a.id;

-- Estado de cada auto: último odómetro, quién lo tiene y desde cuándo
create view public.v_autos_estado
with (security_invoker = true) as
select a.id as auto_id,
       a.nombre,
       a.activo,
       u.odometro as ultimo_odometro,
       u.tipo as ultimo_tipo,
       u.miembro_id as ultimo_miembro,
       u.ocurrido_en as ultimo_en,
       u.tenedor,
       t.odometro as manejada_desde_km,
       t.ocurrido_en as manejada_desde_en,
       t.id as manejada_toma_id
from public.autos a
left join lateral (
  select e.odometro, e.tipo, e.miembro_id, e.ocurrido_en, e.tenedor, e.n
  from public.v_eventos_estado e
  where e.auto_id = a.id
  order by e.n desc
  limit 1
) u on true
left join lateral (
  select e.odometro, e.ocurrido_en, e.id
  from public.v_eventos_estado e
  where e.auto_id = a.id
    and u.tenedor is not null
    and e.tipo = 'toma'
    and e.miembro_id = u.tenedor
    and e.n <= u.n
  order by e.n desc
  limit 1
) t on true;

comment on view public.v_segmentos is 'Tramos entre lecturas de odómetro: atribuidos a quien manejaba, o por confirmar (vacíos). Una manejada cerrada por otra persona queda por confirmar.';
comment on view public.v_vacios is 'Km por confirmar, con la persona probable y su estado: pendiente, resuelto o repartido_auto.';
comment on view public.v_ciclos is 'Ciclos de reparto entre cargas con estanque lleno.';
comment on view public.v_saldos is 'Saldo por miembro: positivo le deben, negativo debe.';
comment on view public.v_pendientes is 'Montos aún no repartidos: km por confirmar y cargas parciales sin ciclo cerrado.';
comment on view public.v_autos_estado is 'Último odómetro, quién tiene cada auto y desde qué km.';

-- ---------------------------------------------------------------------
-- Validación al registrar: no se inicia si hay una manejada en curso
-- ---------------------------------------------------------------------
create or replace function public.validar_registro()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenedor uuid;
  v_ultimo integer;
  v_nombre text;
begin
  select e.tenedor, e.odometro
    into v_tenedor, v_ultimo
  from public.v_eventos_estado e
  where e.auto_id = new.auto_id
  order by e.n desc
  limit 1;

  if v_ultimo is not null and new.odometro < v_ultimo then
    raise exception 'KM_MENOR: el kilometraje % es menor que el último registro (%)', new.odometro, v_ultimo
      using errcode = 'P0001';
  end if;

  if new.tipo = 'toma' and v_tenedor is not null then
    select m.nombre into v_nombre from public.miembros m where m.id = v_tenedor;
    raise exception 'MANEJADA_EN_CURSO: % sigue en una manejada', coalesce(v_nombre, 'Alguien')
      using errcode = 'P0001';
  end if;

  if new.tipo = 'deja' and (v_tenedor is null or v_tenedor <> new.miembro_id) then
    raise exception 'SIN_MANEJADA: esa persona no tiene una manejada en curso en este auto'
      using errcode = 'P0001';
  end if;

  return new;
end;
$$;

create trigger validar_registro
  before insert on public.registros
  for each row execute function public.validar_registro();

-- ---------------------------------------------------------------------
-- Cerrar la manejada abierta de otra persona y comenzar la propia
-- ---------------------------------------------------------------------
create or replace function public.cerrar_y_comenzar(
  p_auto_id uuid,
  p_miembro_id uuid,
  p_odometro integer,
  p_foto_path text default null
)
returns json
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_tenedor uuid;
  v_deja uuid;
  v_toma uuid;
begin
  select e.tenedor into v_tenedor
  from public.v_eventos_estado e
  where e.auto_id = p_auto_id
  order by e.n desc
  limit 1;

  if v_tenedor is null then
    raise exception 'SIN_MANEJADA: este auto no tiene una manejada en curso' using errcode = 'P0001';
  end if;
  if v_tenedor = p_miembro_id then
    raise exception 'MISMA_PERSONA: la manejada en curso es tuya' using errcode = 'P0001';
  end if;

  insert into public.registros (auto_id, miembro_id, tipo, odometro, foto_path, creado_por)
  values (p_auto_id, v_tenedor, 'deja', p_odometro, p_foto_path, p_miembro_id)
  returning id into v_deja;

  insert into public.registros (auto_id, miembro_id, tipo, odometro, foto_path, creado_por)
  values (p_auto_id, p_miembro_id, 'toma', p_odometro, p_foto_path, p_miembro_id)
  returning id into v_toma;

  return json_build_object('deja_id', v_deja, 'toma_id', v_toma, 'cerrado_de', v_tenedor);
end;
$$;

-- ---------------------------------------------------------------------
-- Todo lo que la app necesita, en una sola llamada
-- p_limite: últimos eventos por auto (null = todo, para descargar)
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
        'n_cargas', (select count(*) from public.cargas c where c.auto_id = a.auto_id)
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
      ) x), '[]'::json)
  )
$$;

-- Los km por confirmar se revisan a fin de mes
update public.configuracion set dias_para_repartir = 30;
