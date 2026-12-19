// Achica las fotos antes de subirlas (máximo 1600 px, JPEG).
export async function prepararFoto(archivo) {
  try {
    const img = await cargarImagen(archivo);
    const lado = 1600;
    const escala = Math.min(1, lado / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * escala));
    const h = Math.max(1, Math.round(img.height * escala));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    if (typeof img.close === 'function') img.close();
    const blob = await new Promise((listo) => canvas.toBlob(listo, 'image/jpeg', 0.72));
    if (blob && blob.size > 0) return blob;
  } catch {
    // Si el navegador no puede leer la imagen, se sube tal cual.
  }
  return archivo;
}

async function cargarImagen(archivo) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(archivo, { imageOrientation: 'from-image' });
    } catch {
      // sigue con <img>
    }
  }
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      ok(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      mal(e);
    };
    img.src = url;
  });
}

export function rutaFoto(autoId, tipo, mime = 'image/jpeg') {
  const d = new Date();
  const id =
    (globalThis.crypto && typeof crypto.randomUUID === 'function' && crypto.randomUUID()) ||
    `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const ext = mime === 'image/jpeg' ? 'jpg' : (mime.split('/')[1] || 'jpg').replace(/[^a-z0-9]/g, '');
  const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `${autoId}/${mes}/${tipo}-${id}.${ext}`;
}
