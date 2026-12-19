// Sugerencia de transferencias para quedar a mano (mínimas, de mayor a menor).
export function transferencias(saldos, umbral = 10) {
  const deudores = saldos
    .filter((s) => s.saldo < -umbral)
    .map((s) => ({ id: s.miembro_id, monto: -s.saldo }))
    .sort((a, b) => b.monto - a.monto);
  const acreedores = saldos
    .filter((s) => s.saldo > umbral)
    .map((s) => ({ id: s.miembro_id, monto: s.saldo }))
    .sort((a, b) => b.monto - a.monto);
  const salida = [];
  let i = 0;
  let j = 0;
  while (i < deudores.length && j < acreedores.length) {
    const monto = Math.min(deudores[i].monto, acreedores[j].monto);
    if (monto > umbral) salida.push({ de: deudores[i].id, a: acreedores[j].id, monto: Math.round(monto) });
    deudores[i].monto -= monto;
    acreedores[j].monto -= monto;
    if (deudores[i].monto <= umbral) i += 1;
    if (acreedores[j].monto <= umbral) j += 1;
  }
  return salida;
}
