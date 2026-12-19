// Mensajes del odómetro: ¿calza con el último registro?
import { km } from './formato.js';

const MUCHO = 3000;

export function evaluarKm(modo, valor, auto, nombreDe = () => 'Alguien') {
  if (!valor) return { tipo: '', texto: '', puede: false };
  const n = Number(valor);
  const ultimo = auto.ultimo_odometro;
  const menor = ultimo !== null && n < ultimo;
  const revisar = (texto, dif) => (dif > MUCHO ? `${texto} Revisa el número: es mucha diferencia.` : texto);

  switch (modo) {
    case 'iniciar': {
      if (ultimo === null) return { tipo: 'neutro', texto: 'Primer registro de este auto.', puede: true };
      if (menor) return { tipo: 'mal', texto: `Es menor que el último registro (${km(ultimo)} km). Revisa el número.`, puede: false };
      if (n === ultimo) return { tipo: 'ok', texto: 'Calza con el último registro.', puede: true };
      const dif = n - ultimo;
      return {
        tipo: 'mal',
        texto: revisar(`No calza: hay ${km(dif)} km sin registrar desde ${km(ultimo)} km. Puedes partir igual y quedarán por confirmar.`, dif),
        puede: true,
      };
    }
    case 'terminar': {
      if (menor) return { tipo: 'mal', texto: `Es menor que el último registro (${km(ultimo)} km).`, puede: false };
      const dif = n - auto.manejada_desde_km;
      return { tipo: 'ok', texto: revisar(`Recorriste ${km(dif)} km.`, dif), puede: true };
    }
    case 'relevo': {
      if (menor) return { tipo: 'mal', texto: `Es menor que el último registro (${km(ultimo)} km).`, puede: false };
      const dif = n - auto.manejada_desde_km;
      return {
        tipo: 'neutro',
        texto: revisar(`${nombreDe(auto.tenedor)}: ${km(dif)} km quedan por confirmar. Tu manejada parte en ${km(n)} km.`, dif),
        puede: true,
      };
    }
    case 'carga': {
      if (ultimo === null) return { tipo: 'neutro', texto: 'Primer registro de este auto.', puede: true };
      if (menor) return { tipo: 'neutro', texto: `Es menor que el último registro (${km(ultimo)} km): se guardará como una carga anterior.`, puede: true };
      if (n === ultimo) return { tipo: 'ok', texto: 'Calza con el último registro.', puede: true };
      const dif = n - ultimo;
      if (auto.tenedor) {
        return { tipo: 'ok', texto: revisar(`Llevas ${km(n - auto.manejada_desde_km)} km en esta manejada.`, dif), puede: true };
      }
      return { tipo: 'mal', texto: revisar(`No calza: hay ${km(dif)} km sin registrar desde ${km(ultimo)} km. Quedarán por confirmar.`, dif), puede: true };
    }
    default:
      return { tipo: '', texto: '', puede: false };
  }
}
