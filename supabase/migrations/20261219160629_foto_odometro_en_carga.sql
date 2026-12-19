-- Auto Compartido · 06 · Foto del odómetro al cargar la boleta
-- El kilometraje sigue siendo obligatorio en cada carga; la foto es opcional
-- porque el número también se puede escribir a mano.
alter table public.cargas add column foto_odometro_path text;

comment on column public.cargas.odometro is 'Kilometraje al cargar (obligatorio). Marca el cierre del ciclo y el punto desde el que se parte de cero.';
comment on column public.cargas.foto_odometro_path is 'Foto opcional del odómetro al cargar; el número se puede escribir a mano.';
comment on column public.cargas.foto_boleta_path is 'Foto opcional de la boleta.';
comment on column public.registros.foto_path is 'Foto opcional del odómetro; el número se puede escribir a mano.';
