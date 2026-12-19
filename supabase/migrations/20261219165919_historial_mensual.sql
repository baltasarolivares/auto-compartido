-- =====================================================================
-- Auto Compartido · 09 · Historial mensual y corte por mes
-- Pedido de Baltasar: guardar el historial de todos los meses en
-- Supabase y descargarlo como tabla: quién manejó, km, fecha, monto y
-- monto por km, con las cargas de bencina entre medio y un corte
-- mensual por persona.
-- =====================================================================

create or replace function public.formato_km(n integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(to_char(n, 'FM999,999,999'), ',', '.')
$$;

-- Una fila por tramo manejado, por km sin registrar y por carga de bencina
create view public.v_historial_mensual
with (security_invoker = true) as
with ciclos as (
  select c.auto_id, c.km_desde, c.km_hasta, c.costo::numeric / c.km_total as precio_km
  from public.v_ciclos c
  where c.km_total > 0
),
segmentos as (
  select s.*,
         (select ci.precio_km
          from ciclos ci
          where ci.auto_id = s.auto_id
            and s.km_desde >= ci.km_desde
            and s.km_hasta <= ci.km_hasta
          limit 1) as precio_km
  from public.v_segmentos s
),
asignados as (
  select s.auto_id, s.km_desde, s.km_hasta,
         count(av.id) as n,
         sum(least(s.km_hasta, av.km_hasta) - greatest(s.km_desde, av.km_desde)) as km_asignados,
         (array_agg(av.miembro_id order by av.creado_en desc))[1] as miembro_id
  from public.v_segmentos s
  join public.asignaciones_vacio av
    on av.auto_id = s.auto_id and av.km_desde < s.km_hasta and av.km_hasta > s.km_desde
  where s.atribuido_a is null
  group by s.auto_id, s.km_desde, s.km_hasta
),
filas as (
  -- Manejadas registradas (una carga en plena manejada la corta en dos tramos)
  select s.auto_id,
         s.desde_en as fecha,
         'manejada'::text as tipo,
         s.atribuido_a as miembro_id,
         s.km_desde, s.km_hasta, s.km,
         s.precio_km,
         null::integer as boleta,
         concat_ws('. ',
           public.formato_km(s.km_desde) || '–' || public.formato_km(s.km_hasta) || ' km',
           case when s.tipo_desde = 'carga' then 'Desde la bencinera' end,
           case when s.tipo_hasta = 'carga' then 'Hasta cargar bencina' end,
           case when s.precio_km is null then 'Se valoriza con la próxima boleta' end) as detalle
  from segmentos s
  where s.atribuido_a is not null

  union all

  -- Km sin registrar o de manejadas cerradas por otra persona
  select s.auto_id,
         s.desde_en,
         case
           when a.n = 1 and a.km_asignados >= s.km and a.miembro_id is not null then 'km_confirmados'
           when a.n = 1 and a.km_asignados >= s.km then 'km_entre_todos'
           when s.revelado_en < now() - make_interval(days => cfg.dias_para_repartir) then 'km_entre_todos'
           else 'km_por_confirmar'
         end,
         case when a.n = 1 and a.km_asignados >= s.km then a.miembro_id end,
         s.km_desde, s.km_hasta, s.km,
         s.precio_km,
         null::integer,
         concat_ws('. ',
           public.formato_km(s.km_desde) || '–' || public.formato_km(s.km_hasta) || ' km',
           case when s.sugerido is not null
                then 'Probable: ' || (select m.nombre from public.miembros m where m.id = s.sugerido) end,
           case when not (a.n = 1 and a.km_asignados >= s.km)
                 and s.revelado_en < now() - make_interval(days => cfg.dias_para_repartir)
                then 'Nadie los confirmó a tiempo' end,
           case when s.precio_km is null then 'Se valoriza con la próxima boleta' end)
  from segmentos s
  cross join public.configuracion cfg
  left join asignados a
    on a.auto_id = s.auto_id and a.km_desde = s.km_desde and a.km_hasta = s.km_hasta
  where s.atribuido_a is null

  union all

  -- Cargas de bencina: cuándo, quién y cuánto
  select c.auto_id,
         c.cargado_en,
         'carga',
         c.pagado_por,
         null, c.odometro, null,
         null,
         c.monto,
         'En ' || public.formato_km(c.odometro) || ' km, '
           || case when c.estanque_lleno then 'estanque lleno' else 'carga parcial' end
  from public.cargas c
)
select to_char(f.fecha at time zone 'America/Santiago', 'YYYY-MM') as mes,
       f.fecha,
       f.auto_id,
       au.nombre as auto,
       f.tipo,
       f.miembro_id,
       coalesce(m.nombre,
                case f.tipo
                  when 'km_entre_todos' then 'Entre todos'
                  when 'km_por_confirmar' then 'Por confirmar'
                end) as nombre,
       f.km_desde,
       f.km_hasta,
       f.km,
       round(f.precio_km, 1) as precio_km,
       round(f.km * f.precio_km)::integer as monto,
       f.boleta,
       nullif(f.detalle, '') as detalle
from filas f
join public.autos au on au.id = f.auto_id
left join public.miembros m on m.id = f.miembro_id;

-- Corte mensual: totales de cada persona en el mes
create view public.v_corte_mensual
with (security_invoker = true) as
select h.mes,
       h.nombre,
       h.miembro_id,
       coalesce(sum(h.km) filter (where h.tipo <> 'carga'), 0)::integer as km,
       coalesce(sum(h.km) filter (where h.tipo <> 'carga' and h.monto is not null), 0)::integer as km_valorizados,
       coalesce(sum(h.monto) filter (where h.tipo <> 'carga'), 0)::integer as monto,
       coalesce(sum(h.boleta) filter (where h.tipo = 'carga'), 0)::integer as boletas,
       count(*) filter (where h.tipo = 'carga')::integer as n_cargas
from public.v_historial_mensual h
group by h.mes, h.nombre, h.miembro_id;

comment on view public.v_historial_mensual is 'Historial por mes: quién manejó, km, fecha, monto y monto por km, con las cargas de bencina entre medio.';
comment on view public.v_corte_mensual is 'Corte mensual: km, monto y boletas de cada persona en el mes.';
