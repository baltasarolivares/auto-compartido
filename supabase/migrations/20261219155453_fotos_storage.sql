-- =====================================================================
-- Auto Compartido · 03 · Fotos del odómetro y de las boletas
-- Bucket privado; solo los miembros pueden ver y subir fotos.
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'fotos',
  'fotos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
)
on conflict (id) do nothing;

create policy fotos_select_miembros on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos' and (select public.es_miembro()));

create policy fotos_insert_miembros on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and (select public.es_miembro()));
