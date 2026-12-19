-- Auto Compartido · 04 · Los dos autos de la familia
insert into public.autos (nombre)
values ('Subaru XV'), ('Maxus T60')
on conflict (nombre) do nothing;
