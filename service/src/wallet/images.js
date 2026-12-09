import sharp from 'sharp';

/** Imágenes generadas con formas vectoriales (sin fuentes ni emojis, así funcionan en cualquier servidor). */

const cache = new Map();
const remember = (key, val) => {
  if (cache.size > 500) cache.clear();
  cache.set(key, val);
  return val;
};

export const STRIP_WIDTHS = [375, 750, 1125, 1032]; // 1032 = hero de Google (1032x336)
export const ICON_SIZES = [29, 58, 87, 180, 660];

const check = (cx, cy, r, color, sw) =>
  `<polyline points="${cx - 0.38 * r},${cy + 0.02 * r} ${cx - 0.08 * r},${cy + 0.32 * r} ${cx + 0.4 * r},${cy - 0.26 * r}"
     fill="none" stroke="#${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;

export function stripHeight(w) {
  return w === 1032 ? 336 : Math.round((w * 123) / 375);
}

/** Tira con los círculos de sellos: llenos = sellos obtenidos. */
export async function renderStrip({ goal, stamps, color, width }) {
  const key = `strip:${goal}:${stamps}:${color}:${width}`;
  if (cache.has(key)) return cache.get(key);

  const W = width, H = stripHeight(width);
  const cols = goal <= 5 ? goal : Math.ceil(goal / 2);
  const rows = goal <= 5 ? 1 : 2;
  const pad = H * 0.08;
  const cw = (W - pad * 2) / cols, ch = (H - pad * 2) / rows;
  const r = Math.min(cw, ch) * 0.42;

  let shapes = '';
  for (let i = 0; i < goal; i++) {
    const row = Math.floor(i / cols), col = i % cols;
    // Centra la última fila si queda incompleta
    const inRow = row === rows - 1 ? goal - cols * (rows - 1) : cols;
    const offset = ((cols - inRow) * cw) / 2;
    const cx = pad + offset + cw * col + cw / 2;
    const cy = pad + ch * row + ch / 2;
    if (i < stamps) {
      shapes += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#fff"/>` + check(cx, cy, r, color, r * 0.2);
    } else {
      shapes += `<circle cx="${cx}" cy="${cy}" r="${r - r * 0.04}" fill="#fff" fill-opacity="0.1" stroke="#fff" stroke-opacity="0.6" stroke-width="${r * 0.08}" stroke-dasharray="${r * 0.25} ${r * 0.2}"/>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="100%" height="100%" fill="#${color}"/>${shapes}</svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return remember(key, png);
}

/** Ícono cuadrado (icon.png de Apple, logo de programa de Google). */
export async function renderIcon({ color, size }) {
  const key = `icon:${color}:${size}`;
  if (cache.has(key)) return cache.get(key);
  const c = size / 2, r = size * 0.28;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <rect width="100%" height="100%" rx="${size * 0.22}" fill="#${color}"/>
    <circle cx="${c}" cy="${c}" r="${r}" fill="#fff"/>${check(c, c, r, color, r * 0.22)}</svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return remember(key, png);
}
