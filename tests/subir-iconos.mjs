import { readFileSync } from 'node:fs';
const URL_BASE = 'https://fpougkrqnadnxkrpimli.supabase.co';
const KEY = 'sb_publishable_lkHO6Oi2-u94TO79GfglUA_4UORrgBN';
for (const tam of [180, 192, 512]) {
  const r = await fetch(`${URL_BASE}/storage/v1/object/fotos/app/icono-${tam}.png`, {
    method: 'POST', headers: { apikey: KEY, 'Content-Type': 'image/png', 'Cache-Control': 'max-age=31536000' },
    body: readFileSync(`iconos/icono-${tam}.png`),
  });
  const pub = await fetch(`${URL_BASE}/storage/v1/object/public/fotos/app/icono-${tam}.png`);
  console.log(tam, 'subida', r.status, '| pública', pub.status, pub.headers.get('content-type'));
}
