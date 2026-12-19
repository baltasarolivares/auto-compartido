// Escribe un .xlsx simple (varias hojas, encabezado fijo) sin librerías externas.
// columnas: [{ titulo, ancho, tipo: 'texto' | 'numero' | 'pesos' | 'fecha' }]
// filas: arreglos de valores, o { estilo: 'titulo' | 'total', valores: [...] };
// las fechas van como número de serie de Excel.
const codificar = (s) => new TextEncoder().encode(s);

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ZIP sin compresión (método "store")
function zip(archivos) {
  const partes = [];
  const central = [];
  let offset = 0;
  for (const { nombre, datos } of archivos) {
    const n = codificar(nombre);
    const crc = crc32(datos);
    const local = new Uint8Array(30 + n.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x21, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, datos.length, true);
    lv.setUint32(22, datos.length, true);
    lv.setUint16(26, n.length, true);
    lv.setUint16(28, 0, true);
    local.set(n, 30);

    const cen = new Uint8Array(46 + n.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x21, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, datos.length, true);
    cv.setUint32(24, datos.length, true);
    cv.setUint16(28, n.length, true);
    cv.setUint32(42, offset, true);
    cen.set(n, 46);

    partes.push(local, datos);
    central.push(cen);
    offset += local.length + datos.length;
  }
  const tamCentral = central.reduce((s, c) => s + c.length, 0);
  const fin = new Uint8Array(22);
  const fv = new DataView(fin.buffer);
  fv.setUint32(0, 0x06054b50, true);
  fv.setUint16(8, archivos.length, true);
  fv.setUint16(10, archivos.length, true);
  fv.setUint32(12, tamCentral, true);
  fv.setUint32(16, offset, true);

  const salida = new Uint8Array(offset + tamCentral + fin.length);
  let p = 0;
  for (const x of [...partes, ...central, fin]) {
    salida.set(x, p);
    p += x.length;
  }
  return salida;
}

const escapar = (s) =>
  String(s)
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function letraColumna(i) {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const ENCABEZADO = 1;
const ESTILO = {
  normal: { texto: 0, numero: 2, pesos: 3, fecha: 4 },
  titulo: { texto: 5, numero: 5, pesos: 5, fecha: 5 },
  total: { texto: 6, numero: 7, pesos: 8, fecha: 9 },
};

function celdaTexto(ref, valor, estilo = 0) {
  return `<c r="${ref}" t="inlineStr"${estilo ? ` s="${estilo}"` : ''}><is><t xml:space="preserve">${escapar(valor)}</t></is></c>`;
}

function celda(ref, valor, tipo = 'texto', estiloFila = 'normal') {
  const estilos = ESTILO[estiloFila] || ESTILO.normal;
  if (valor === null || valor === undefined || valor === '') {
    return estiloFila === 'titulo' ? `<c r="${ref}" s="${estilos.texto}"/>` : '';
  }
  if ((tipo === 'numero' || tipo === 'pesos' || tipo === 'fecha') && typeof valor === 'number' && Number.isFinite(valor)) {
    const s = estilos[tipo];
    return `<c r="${ref}"${s ? ` s="${s}"` : ''}><v>${valor}</v></c>`;
  }
  return celdaTexto(ref, valor, estilos.texto);
}

function hojaXml(columnas, filas) {
  let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  x += '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
  x += '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
  x += '<sheetFormatPr defaultRowHeight="15"/>';
  x += '<cols>' + columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho || 14}" customWidth="1"/>`).join('') + '</cols>';
  x += '<sheetData>';
  x += '<row r="1">' + columnas.map((c, i) => celdaTexto(`${letraColumna(i)}1`, c.titulo, ENCABEZADO)).join('') + '</row>';
  filas.forEach((fila, f) => {
    const r = f + 2;
    const valores = Array.isArray(fila) ? fila : fila.valores || [];
    const estilo = Array.isArray(fila) ? 'normal' : fila.estilo || 'normal';
    const n = estilo === 'titulo' ? columnas.length : valores.length;
    let celdas = '';
    for (let i = 0; i < n; i++) celdas += celda(`${letraColumna(i)}${r}`, valores[i], columnas[i] && columnas[i].tipo, estilo);
    x += `<row r="${r}">${celdas}</row>`;
  });
  x += '</sheetData></worksheet>';
  return x;
}

const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0"/><numFmt numFmtId="165" formatCode="dd-mm-yyyy hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8EAE7"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFCEFC4"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="3" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const nombreHoja = (s) => String(s).replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31);

// hojas: [{ nombre, columnas, filas }] → bytes del archivo .xlsx
export function crearXlsx(hojas) {
  const tipos =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    hojas
      .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
      .join('') +
    '</Types>';
  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';
  const libro =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheets>' +
    hojas.map((h, i) => `<sheet name="${escapar(nombreHoja(h.nombre))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
    '</sheets></workbook>';
  const relsLibro =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    hojas
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join('') +
    `<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>';

  const archivos = [
    { nombre: '[Content_Types].xml', datos: codificar(tipos) },
    { nombre: '_rels/.rels', datos: codificar(rels) },
    { nombre: 'xl/workbook.xml', datos: codificar(libro) },
    { nombre: 'xl/_rels/workbook.xml.rels', datos: codificar(relsLibro) },
    { nombre: 'xl/styles.xml', datos: codificar(ESTILOS) },
    ...hojas.map((h, i) => ({ nombre: `xl/worksheets/sheet${i + 1}.xml`, datos: codificar(hojaXml(h.columnas, h.filas)) })),
  ];
  return zip(archivos);
}
