-- Auto Compartido · 05 · Saca las funciones de apoyo de la API pública.
-- Las políticas y valores por defecto las referencian por identificador,
-- así que siguen funcionando después de moverlas de esquema.
create schema if not exists privado;
revoke all on schema privado from public, anon;
grant usage on schema privado to authenticated, service_role;

alter function public.es_miembro() set schema privado;
alter function public.mi_miembro_id() set schema privado;
