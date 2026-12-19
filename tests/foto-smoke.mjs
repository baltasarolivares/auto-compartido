const URL_BASE = 'https://fpougkrqnadnxkrpimli.supabase.co';
const KEY = 'sb_publishable_lkHO6Oi2-u94TO79GfglUA_4UORrgBN';
const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const nombre = `pruebas/prueba-${Date.now()}.jpg`;
const r = await fetch(`${URL_BASE}/storage/v1/object/fotos/${nombre}`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'image/jpeg' }, body: jpg });
console.log('subir sin upsert:', r.status, (await r.text()).slice(0, 200));
const p = await fetch(`${URL_BASE}/storage/v1/object/public/fotos/${nombre}`);
console.log('link público:', p.status, p.headers.get('content-type'));
console.log('NOMBRE', nombre);
