-- =====================================================================
-- Auto Compartido · 07 · Acceso abierto, sin login ni clave
-- Decisión de Baltasar: app interna entre hermanos. Cualquiera con el
-- link de la app puede ver y registrar; cada uno elige su nombre en la
-- app. Personas y autos no se borran (se desactivan) para evitar
-- borrones accidentales; los movimientos sí se pueden borrar para
-- corregir errores.
-- =====================================================================

-- 1) Quitar la vinculación con usuarios de Supabase Auth
drop trigger if exists al_crear_usuario on auth.users;
drop trigger if exists antes_de_guardar_miembro on public.miembros;
drop function if exists public.vincular_usuario_nuevo();
drop function if exists public.vincular_miembro_existente();

-- 2) Quitar las políticas de "solo miembros"
drop policy miembros_select on public.miembros;
drop policy miembros_insert on public.miembros;
drop policy miembros_update on public.miembros;
drop policy autos_miembros on public.autos;
drop policy registros_miembros on public.registros;
drop policy cargas_miembros on public.cargas;
drop policy asignaciones_vacio_miembros on public.asignaciones_vacio;
drop policy pagos_miembros on public.pagos;
drop policy configuracion_select on public.configuracion;
drop policy configuracion_update on public.configuracion;
drop policy fotos_select_miembros on storage.objects;
drop policy fotos_insert_miembros on storage.objects;

-- 3) Quién registró algo ya no sale del login: lo manda la app
alter table public.registros          alter column creado_por drop default;
alter table public.cargas             alter column creado_por drop default;
alter table public.asignaciones_vacio alter column creado_por drop default;
alter table public.pagos              alter column creado_por drop default;

drop function privado.es_miembro();
drop function privado.mi_miembro_id();
drop schema privado;

-- 4) Miembros: solo el nombre, sin correo ni usuario
drop index if exists public.miembros_email_key;
alter table public.miembros drop column email;
alter table public.miembros drop column user_id;
create unique index miembros_nombre_key on public.miembros (lower(trim(nombre)));
comment on table public.miembros is 'Hermanos que comparten los autos. Sin login: cada uno elige su nombre en la app.';

grant select, insert, update on public.miembros to anon, authenticated;

-- 5) Acceso abierto con la llave pública de la app
create policy miembros_ver on public.miembros
  for select to anon, authenticated using (true);
create policy miembros_agregar on public.miembros
  for insert to anon, authenticated with check (true);
create policy miembros_editar on public.miembros
  for update to anon, authenticated using (true) with check (true);

create policy autos_ver on public.autos
  for select to anon, authenticated using (true);
create policy autos_agregar on public.autos
  for insert to anon, authenticated with check (true);
create policy autos_editar on public.autos
  for update to anon, authenticated using (true) with check (true);

create policy registros_abierto on public.registros
  for all to anon, authenticated using (true) with check (true);
create policy cargas_abierto on public.cargas
  for all to anon, authenticated using (true) with check (true);
create policy asignaciones_vacio_abierto on public.asignaciones_vacio
  for all to anon, authenticated using (true) with check (true);
create policy pagos_abierto on public.pagos
  for all to anon, authenticated using (true) with check (true);

create policy configuracion_ver on public.configuracion
  for select to anon, authenticated using (true);
create policy configuracion_editar on public.configuracion
  for update to anon, authenticated using (true) with check (true);

-- 6) Fotos: bucket público para mostrarlas con un link simple; subir abierto
update storage.buckets set public = true where id = 'fotos';

create policy fotos_subir on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'fotos');
