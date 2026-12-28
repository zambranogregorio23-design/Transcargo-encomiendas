// Code 128 propio (sin dependencias). Usa el juego C para dígitos: etiquetas más cortas y legibles.
const P = '212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232'.match(/.{6}/g);
const STOP = '2331112';
export function code128(txt) {
  const cod = [], par = (s, i) => { for (; i < s.length; i += 2) cod.push(+s.substr(i, 2)); };
  const m = txt.match(/^(.*?)((?:\d\d)*)$/), [, pre, num] = m;
  if (!pre && num) { cod.push(105); par(num, 0); }
  else if (/^\d$/.test(pre) && num) { cod.push(104, pre.charCodeAt(0) - 32, 99); par(num, 0); }
  else { cod.push(104); for (const c of pre) { const v = c.charCodeAt(0) - 32; if (v < 0 || v > 94) throw new Error('Carácter no válido en el código de barras'); cod.push(v); } if (num) { cod.push(99); par(num, 0); } }
  cod.push(cod.reduce((a, v, i) => a + v * (i || 1), 0) % 103);
  return cod.map(v => P[v]).join('') + STOP;
}
/** Barras como [x, ancho] en módulos, y ancho total. */
export function barras(txt) { let x = 0; const b = []; [...code128(txt)].forEach((w, i) => { if (!(i % 2)) b.push([x, +w]); x += +w; }); return { b, ancho: x }; }
export function svgBarras(txt, alto = 60) {
  const { b, ancho } = barras(txt);
  return `<svg class="barras" viewBox="-10 0 ${ancho + 20} ${alto}" preserveAspectRatio="none" role="img" aria-label="Código de barras ${txt.replace(/[^\w-]/g, '')}" shape-rendering="crispEdges"><rect x="-10" width="${ancho + 20}" height="${alto}" fill="#fff"/><path fill="#000" d="${b.map(([x, w]) => `M${x} 0h${w}v${alto}h-${w}z`).join('')}"/></svg>`;
}
