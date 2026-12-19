-- =====================================================================
-- Auto Compartido · 01 · Esquema base
-- App familiar para repartir la bencina de autos compartidos según los
-- kilómetros que maneja cada uno (odómetro), con cargas y pagos.
-- =====================================================================

create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------
-- Miembros: los hermanos. Se vinculan a auth.users por email.
-- ---------------------------------------------------------------------
create table public.miembros (
  id         uuid primary key default gen_random_uuid(),
  nombre     text not null check (length(trim(nombre)) > 0),
  email      text not null check (position('@' in email) > 1),
  user_id    uuid unique references auth.users (id) on delete set null,
  activo     boolean not null default true,
  creado_en  timestamptz not null default now()
);
create unique index miembros_email_key on public.miembros (lower(email));
comment on table public.miembros is 'Hermanos que comparten los autos. user_id se vincula solo cuando se registran con el mismo email.';

-- Funciones de apoyo para la seguridad por fila
create function public.mi_miembro_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
  from public.miembros m
  where m.user_id = (select auth.uid())
    and m.activo
$$;

create function public.es_miembro()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.miembros m
    where m.user_id = (select auth.uid())
      and m.activo
  )
$$;

revoke execute on function public.mi_miembro_id() from public, anon;
revoke execute on function public.es_miembro() from public, anon;
grant execute on function public.mi_miembro_id() to authenticated, service_role;
grant execute on function public.es_miembro() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Autos
-- ---------------------------------------------------------------------
create table public.autos (
  id         uuid primary key default gen_random_uuid(),
  nombre     text not null unique check (length(trim(nombre)) > 0),
  activo     boolean not null default true,
  creado_en  timestamptz not null default now()
);
comment on table public.autos is 'Autos compartidos. Cada auto se calcula por separado.';

-- ---------------------------------------------------------------------
-- Registros de odómetro: tomar o dejar un auto
-- ---------------------------------------------------------------------
create table public.registros (
  id             uuid primary key default gen_random_uuid(),
  auto_id        uuid not null references public.autos (id),
  miembro_id     uuid not null references public.miembros (id),
  tipo           text not null check (tipo in ('toma', 'deja')),
  odometro       integer not null check (odometro between 0 and 2000000),
  foto_path      text,
  registrado_en  timestamptz not null default now(),
  creado_por     uuid references public.miembros (id) default public.mi_miembro_id(),
  creado_en      timestamptz not null default now()
);
create index registros_auto_odometro_idx on public.registros (auto_id, odometro);
create index registros_miembro_idx on public.registros (miembro_id);
create index registros_creado_por_idx on public.registros (creado_por);
comment on table public.registros is 'Lecturas del odómetro (km totales del auto, no la autonomía) al tomar o dejar un auto.';
comment on column public.registros.registrado_en is 'Momento real del registro; se puede corregir si se anota tarde.';

-- ---------------------------------------------------------------------
-- Cargas de bencina
-- ---------------------------------------------------------------------
create table public.cargas (
  id                uuid primary key default gen_random_uuid(),
  auto_id           uuid not null references public.autos (id),
  pagado_por        uuid not null references public.miembros (id),
  monto             integer not null check (monto > 0),
  litros            numeric(6, 2) check (litros is null or litros > 0),
  odometro          integer not null check (odometro between 0 and 2000000),
  estanque_lleno    boolean not null default true,
  foto_boleta_path  text,
  cargado_en        timestamptz not null default now(),
  creado_por        uuid references public.miembros (id) default public.mi_miembro_id(),
  creado_en         timestamptz not null default now()
);
create index cargas_auto_odometro_idx on public.cargas (auto_id, odometro);
create index cargas_pagado_por_idx on public.cargas (pagado_por);
create index cargas_creado_por_idx on public.cargas (creado_por);
comment on table public.cargas is 'Cargas de bencina en CLP. Cada carga con estanque lleno cierra un ciclo; el costo del ciclo se reparte según los km de cada uno en ese ciclo.';

-- ---------------------------------------------------------------------
-- Asignación de vacíos (km que nadie registró)
-- ---------------------------------------------------------------------
create table public.asignaciones_vacio (
  id          uuid primary key default gen_random_uuid(),
  auto_id     uuid not null references public.autos (id),
  km_desde    integer not null,
  km_hasta    integer not null,
  miembro_id  uuid references public.miembros (id),
  creado_por  uuid references public.miembros (id) default public.mi_miembro_id(),
  creado_en   timestamptz not null default now(),
  constraint asignaciones_vacio_rango_check check (km_hasta > km_desde),
  constraint asignaciones_vacio_sin_traslape
    exclude using gist (auto_id with =, int4range(km_desde, km_hasta) with &&)
);
create index asignaciones_vacio_miembro_idx on public.asignaciones_vacio (miembro_id);
create index asignaciones_vacio_creado_por_idx on public.asignaciones_vacio (creado_por);
comment on table public.asignaciones_vacio is 'Vacíos reclamados ("fui yo") o repartidos entre todos (miembro_id nulo).';

-- ---------------------------------------------------------------------
-- Pagos entre hermanos para saldar cuentas
-- ---------------------------------------------------------------------
create table public.pagos (
  id          uuid primary key default gen_random_uuid(),
  de_miembro  uuid not null references public.miembros (id),
  a_miembro   uuid not null references public.miembros (id),
  monto       integer not null check (monto > 0),
  nota        text,
  pagado_en   timestamptz not null default now(),
  creado_por  uuid references public.miembros (id) default public.mi_miembro_id(),
  creado_en   timestamptz not null default now(),
  constraint pagos_distintos_check check (de_miembro <> a_miembro)
);
create index pagos_de_idx on public.pagos (de_miembro);
create index pagos_a_idx on public.pagos (a_miembro);
create index pagos_creado_por_idx on public.pagos (creado_por);
comment on table public.pagos is 'Transferencias entre hermanos para dejar las cuentas en cero.';

-- ---------------------------------------------------------------------
-- Configuración (una sola fila)
-- ---------------------------------------------------------------------
create table public.configuracion (
  id                  boolean primary key default true check (id),
  dias_para_repartir  integer not null default 7 check (dias_para_repartir between 1 and 90)
);
insert into public.configuracion default values;
comment on column public.configuracion.dias_para_repartir is 'Días que un vacío puede quedar sin reclamar antes de repartirse en partes iguales.';

-- ---------------------------------------------------------------------
-- Vinculación automática de usuarios con miembros
-- ---------------------------------------------------------------------
create function public.vincular_usuario_nuevo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.miembros) then
    -- El primer usuario que se registra queda como miembro fundador
    insert into public.miembros (nombre, email, user_id)
    values (
      coalesce(nullif(trim(new.raw_user_meta_data ->> 'nombre'), ''), split_part(new.email, '@', 1)),
      new.email,
      new.id
    );
  else
    update public.miembros
       set user_id = new.id
     where lower(email) = lower(new.email)
       and user_id is null;
  end if;
  return new;
end;
$$;

create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.vincular_usuario_nuevo();

create function public.vincular_miembro_existente()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.email := lower(trim(new.email));
  if new.user_id is null then
    select u.id into new.user_id
    from auth.users u
    where lower(u.email) = new.email
    limit 1;
  end if;
  return new;
end;
$$;

create trigger antes_de_guardar_miembro
  before insert or update of email on public.miembros
  for each row execute function public.vincular_miembro_existente();

revoke execute on function public.vincular_usuario_nuevo() from public, anon, authenticated;
revoke execute on function public.vincular_miembro_existente() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Seguridad por fila: solo los miembros activos ven y editan
-- ---------------------------------------------------------------------
alter table public.miembros            enable row level security;
alter table public.autos               enable row level security;
alter table public.registros           enable row level security;
alter table public.cargas              enable row level security;
alter table public.asignaciones_vacio  enable row level security;
alter table public.pagos               enable row level security;
alter table public.configuracion       enable row level security;

create policy miembros_select on public.miembros
  for select to authenticated using ((select public.es_miembro()));
create policy miembros_insert on public.miembros
  for insert to authenticated with check ((select public.es_miembro()));
create policy miembros_update on public.miembros
  for update to authenticated
  using ((select public.es_miembro())) with check ((select public.es_miembro()));

create policy autos_miembros on public.autos
  for all to authenticated
  using ((select public.es_miembro())) with check ((select public.es_miembro()));
create policy registros_miembros on public.registros
  for all to authenticated
  using ((select public.es_miembro())) with check ((select public.es_miembro()));
create policy cargas_miembros on public.cargas
  for all to authenticated
  using ((select public.es_miembro())) with check ((select public.es_miembro()));
create policy asignaciones_vacio_miembros on public.asignaciones_vacio
  for all to authenticated
  using ((select public.es_miembro())) with check ((select public.es_miembro()));
create policy pagos_miembros on public.pagos
  for all to authenticated
  using ((select public.es_miembro())) with check ((select public.es_miembro()));
create policy configuracion_select on public.configuracion
  for select to authenticated using ((select public.es_miembro()));
create policy configuracion_update on public.configuracion
  for update to authenticated
  using ((select public.es_miembro())) with check ((select public.es_miembro()));

-- Los miembros solo editan nombre, email y estado; el vínculo lo maneja la base
revoke insert, update on public.miembros from anon, authenticated;
grant insert (nombre, email) on public.miembros to authenticated;
grant update (nombre, email, activo) on public.miembros to authenticated;
revoke insert, delete on public.configuracion from anon, authenticated;
