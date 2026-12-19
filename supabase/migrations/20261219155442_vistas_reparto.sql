-- =====================================================================
-- Auto Compartido · 02 · Vistas de cálculo
--
-- Reglas:
-- 1. Cada auto tiene una secuencia de eventos ordenada por odómetro:
--    'toma' y 'deja' (registros) y 'carga' (cargas).
-- 2. Los km entre dos eventos son de quien tenía el auto, si el tramo
--    termina con su propia 'deja' o con una 'carga'. Si no, es un VACÍO.
-- 3. Un vacío se reclama ("fui yo") o se reparte en partes iguales.
--    Si nadie lo reclama en N días (configuracion), se reparte solo.
-- 4. Cada carga con estanque lleno cierra un ciclo. El costo del ciclo
--    (todas sus cargas) se reparte según los km de cada uno en el ciclo.
--    El primer ciclo de 0 km (carga inicial) no se reparte.
-- 5. Saldo = bencina pagada − consumo + transferido − recibido.
--    Positivo: le deben. Negativo: debe.
-- =====================================================================

-- Todos los eventos de odómetro en una sola secuencia
create view public.v_eventos
with (security_invoker = true) as
select r.id,
       r.auto_id,
       r.miembro_id,
       r.tipo,
       r.odometro,
       r.registrado_en as ocurrido_en,
       r.creado_en
from public.registros r
union all
select c.id,
       c.auto_id,
       c.pagado_por as miembro_id,
       'carga'::text as tipo,
       c.odometro,
       c.cargado_en as ocurrido_en,
       c.creado_en
from public.cargas c;

-- Secuencia ordenada, con quién tiene el auto después de cada evento
create view public.v_eventos_estado
with (security_invoker = true) as
with ordenados as (
  select e.*,
         row_number() over (
           partition by e.auto_id
           order by e.odometro,
                    case e.tipo when 'deja' then 0 when 'carga' then 1 else 2 end,
                    e.ocurrido_en,
                    e.creado_en,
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
select t.id,
       t.auto_id,
       t.miembro_id,
       t.tipo,
       t.odometro,
       t.ocurrido_en,
       t.creado_en,
       t.n,
       case
         when t.miembro_toma is null then null
         when bool_or(t.tipo = 'deja' and t.miembro_id = t.miembro_toma)
                over (partition by t.auto_id, t.grupo_toma order by t.n)
           then null
         else t.miembro_toma
       end as tenedor
from con_toma t;

-- Tramos entre eventos consecutivos: atribuidos a alguien o vacíos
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
         e.creado_en   as creado_hasta
  from public.v_eventos_estado e
  window w as (partition by e.auto_id order by e.n)
),
clasificados as (
  select p.*,
         (p.tenedor is not null
          and (p.tipo_hasta = 'carga'
               or (p.tipo_hasta = 'deja' and p.miembro_hasta = p.tenedor))) as cerrado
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

-- Vacíos: km que nadie registró, con su estado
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

-- Cada carga con el ciclo al que pertenece
create view public.v_cargas_ciclo
with (security_invoker = true) as
with numeradas as (
  select c.*,
         (count(*) filter (where c.estanque_lleno)
            over (partition by c.auto_id order by c.odometro, c.cargado_en, c.id))
         - (case when c.estanque_lleno then 1 else 0 end) + 1 as ciclo_n
  from public.cargas c
),
llenas as (
  select c.auto_id, count(*) as total
  from public.cargas c
  where c.estanque_lleno
  group by c.auto_id
)
select n.*,
       n.ciclo_n <= coalesce(l.total, 0) as ciclo_cerrado
from numeradas n
left join llenas l on l.auto_id = n.auto_id;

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

-- Estado actual de cada auto: último odómetro y quién lo tiene
create view public.v_autos_estado
with (security_invoker = true) as
select a.id as auto_id,
       a.nombre,
       a.activo,
       u.odometro as ultimo_odometro,
       u.tipo as ultimo_tipo,
       u.miembro_id as ultimo_miembro,
       u.ocurrido_en as ultimo_en,
       u.tenedor
from public.autos a
left join lateral (
  select e.odometro, e.tipo, e.miembro_id, e.ocurrido_en, e.tenedor
  from public.v_eventos_estado e
  where e.auto_id = a.id
  order by e.n desc
  limit 1
) u on true;

comment on view public.v_segmentos is 'Tramos entre lecturas consecutivas de odómetro: atribuidos a quien tenía el auto o vacíos.';
comment on view public.v_vacios is 'Km sin registrar, con sugerencia de quién pudo ser y estado: pendiente, resuelto o repartido_auto.';
comment on view public.v_ciclos is 'Ciclos de reparto entre cargas con estanque lleno.';
comment on view public.v_saldos is 'Saldo por miembro: positivo le deben, negativo debe.';
comment on view public.v_pendientes is 'Montos aún no repartidos: vacíos sin resolver y cargas parciales sin ciclo cerrado.';
comment on view public.v_autos_estado is 'Último odómetro conocido y quién tiene cada auto.';
