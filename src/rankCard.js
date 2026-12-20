// Jaquettes numerotees des rangees Top 10 (accueil Plex), sur le modele d'Ether : fond flou et
// assombri tire de la jaquette, grand chiffre du classement (police Anton, contour clair, remplissage
// sombre en degrade) a gauche, et la jaquette en bas a droite, qui mord un peu sur le chiffre.
// Tout en JavaScript (jpeg-js, pngjs, opentype.js), comme src/libraryCard.js.
const fs = require('fs');
const path = require('path');
const jpeg = require('jpeg-js');
const opentype = require('opentype.js');
const { decode, shrink, polygons } = require('./libraryCard');

// Format 2:3. Les positions d'Ether sont donnees pour 500 x 750 et mises a l'echelle.
const W = 600;
const H = 900;
const K = W / 500;
const box = (x0, y0, x1, y1) => ({ x0: x0 * K, y0: y0 * K, x1: x1 * K, y1: y1 * K });
const POSTER = box(180, 270, 500, 750);
const NUMBER = box(8, 270, 210, 750);
const SS = 4;

let font = null;
function loadFont() {
  if (!font) {
    const buf = fs.readFileSync(path.join(__dirname, '..', 'assets', 'fonts', 'Anton-Regular.ttf'));
    font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  }
  return font;
}

/** Dessine img dans le rectangle r (recadrage centre), interpolation bilineaire. */
function drawCover(dst, img, r) {
  const bw = r.x1 - r.x0;
  const bh = r.y1 - r.y0;
  let scale = Math.max(bw / img.width, bh / img.height);
  const f = Math.floor(1 / scale);
  if (f >= 2) {
    img = shrink(img, f);
    scale = Math.max(bw / img.width, bh / img.height);
  }
  const ox = (bw - img.width * scale) / 2;
  const oy = (bh - img.height * scale) / 2;
  const src = img.data;
  const iw = img.width;
  const ih = img.height;
  for (let y = Math.max(0, Math.floor(r.y0)); y < Math.min(H, Math.ceil(r.y1)); y++) {
    const sy = Math.min(ih - 1, Math.max(0, (y - r.y0 - oy) / scale - 0.5));
    const yA = Math.floor(sy);
    const yB = Math.min(ih - 1, yA + 1);
    const fy = sy - yA;
    for (let x = Math.max(0, Math.floor(r.x0)); x < Math.min(W, Math.ceil(r.x1)); x++) {
      const sx = Math.min(iw - 1, Math.max(0, (x - r.x0 - ox) / scale - 0.5));
      const xA = Math.floor(sx);
      const xB = Math.min(iw - 1, xA + 1);
      const fx = sx - xA;
      const o = (y * W + x) * 4;
      const a = (yA * iw + xA) * 4;
      const b = (yA * iw + xB) * 4;
      const c = (yB * iw + xA) * 4;
      const d = (yB * iw + xB) * 4;
      for (let k = 0; k < 3; k++) {
        const top = src[a + k] + (src[b + k] - src[a + k]) * fx;
        const bottom = src[c + k] + (src[d + k] - src[c + k]) * fx;
        dst[o + k] = top + (bottom - top) * fy;
      }
      dst[o + 3] = 255;
    }
  }
}

/** Fond : la jaquette tres reduite puis agrandie (flou), assombrie avec un vignettage. */
function background(dst, poster) {
  const tiny = shrink(poster, Math.max(2, Math.floor(poster.width / 20)));
  drawCover(dst, tiny, { x0: 0, y0: 0, x1: W, y1: H });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dist = Math.min(1, Math.hypot((x - W / 2) / (W / 2), (y - H / 2) / (H / 2)));
      const shade = 0.38 - 0.19 * dist;
      const o = (y * W + x) * 4;
      dst[o] *= shade;
      dst[o + 1] *= shade;
      dst[o + 2] *= shade;
    }
  }
}

/** Masque de couverture (0..1) des polygones, regle non nulle, sur-echantillonne. */
function rasterize(polys) {
  const mask = new Float32Array(W * H);
  const edges = [];
  let top = Infinity;
  let bottom = -Infinity;
  for (const p of polys) {
    for (let i = 0; i < p.length; i++) {
      const [x1, y1] = p[i];
      const [x2, y2] = p[(i + 1) % p.length];
      top = Math.min(top, y1);
      bottom = Math.max(bottom, y1);
      if (y1 === y2) continue;
      edges.push(y1 < y2 ? [x1, y1, x2, y2, 1] : [x2, y2, x1, y1, -1]);
    }
  }
  const add = 1 / (SS * SS);
  const xs = [];
  for (let sy = Math.max(0, Math.floor(top)); sy < Math.min(H * SS, Math.ceil(bottom)); sy++) {
    const y = sy + 0.5;
    xs.length = 0;
    for (const e of edges) if (y >= e[1] && y < e[3]) xs.push([e[0] + ((y - e[1]) * (e[2] - e[0])) / (e[3] - e[1]), e[4]]);
    if (!xs.length) continue;
    xs.sort((a, b) => a[0] - b[0]);
    const row = Math.floor(sy / SS) * W;
    let wind = 0;
    for (let i = 0; i < xs.length - 1; i++) {
      wind += xs[i][1];
      if (!wind) continue;
      const a = Math.max(0, Math.ceil(xs[i][0] - 0.5));
      const b = Math.min(W * SS, Math.floor(xs[i + 1][0] - 0.5) + 1);
      for (let sx = a; sx < b; sx++) mask[row + ((sx / SS) | 0)] += add;
    }
  }
  for (let i = 0; i < mask.length; i++) if (mask[i] > 1) mask[i] = 1;
  return mask;
}

/** Chiffre : le plus grand qui tient dans la zone, cale en bas a droite (la jaquette le recouvre un peu). */
function drawNumber(dst, rank) {
  const f = loadFont();
  const text = String(rank);
  const aw = NUMBER.x1 - NUMBER.x0;
  const ah = NUMBER.y1 - NUMBER.y0;
  let size = ah * 1.4;
  let bb;
  for (;;) {
    bb = f.getPath(text, 0, 0, size).getBoundingBox();
    if ((bb.y2 - bb.y1 <= ah - 12 * K && bb.x2 - bb.x1 <= aw - 12 * K) || size < 20) break;
    size *= 0.97;
  }
  const x = NUMBER.x1 - 8 * K - bb.x2;
  const baseline = NUMBER.y1 - 8 * K - bb.y2;
  const fill = rasterize(polygons(f.getPath(text, x, baseline, size).commands, SS));
  // Contour : le chiffre elargi d'un disque (rayon W/90), en gris clair.
  const radius = Math.max(4, Math.round(W / 90));
  const x0 = Math.max(0, Math.floor(x + bb.x1 - radius - 2));
  const x1 = Math.min(W, Math.ceil(x + bb.x2 + radius + 2));
  const y0 = Math.max(0, Math.floor(baseline + bb.y1 - radius - 2));
  const y1 = Math.min(H, Math.ceil(baseline + bb.y2 + radius + 2));
  const disk = [];
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) if (dx * dx + dy * dy <= radius * radius) disk.push(dy * W + dx);
  const outline = new Float32Array(W * H);
  for (let y = y0; y < y1; y++) {
    for (let px = x0; px < x1; px++) {
      const i = y * W + px;
      let m = 0;
      for (const d of disk) {
        const v = fill[i + d];
        if (v > m && (m = v) >= 1) break;
      }
      outline[i] = m;
    }
  }
  for (let y = y0; y < y1; y++) {
    const v = 12 + 27 * (1 - y / H);
    const inner = [v, v + 2, v + 5];
    for (let px = x0; px < x1; px++) {
      const i = y * W + px;
      const o = i * 4;
      const a = outline[i];
      const m = fill[i];
      if (!a && !m) continue;
      for (let k = 0; k < 3; k++) {
        let c = dst[o + k] * (1 - a) + [205, 209, 220][k] * a;
        c = c * (1 - m) + inner[k] * m;
        dst[o + k] = c;
      }
    }
  }
}

/** Ombre douce a gauche de la jaquette. */
function posterShadow(dst) {
  const s = Math.round(24 * K);
  for (let x = Math.max(0, Math.round(POSTER.x0) - s); x < Math.round(POSTER.x0); x++) {
    const a = (85 / 255) * ((x - (POSTER.x0 - s)) / s);
    for (let y = Math.round(POSTER.y0); y < Math.min(H, Math.round(POSTER.y1)); y++) {
      const o = (y * W + x) * 4;
      dst[o] *= 1 - a;
      dst[o + 1] *= 1 - a;
      dst[o + 2] *= 1 - a;
    }
  }
}

/** JPEG 600 x 900 : jaquette (Buffer JPEG/PNG) et rang (1 a 10). Erreur si la jaquette est illisible. */
function render(posterBuf, rank) {
  const poster = decode(posterBuf);
  if (!poster) throw new Error('Jaquette illisible');
  const dst = new Uint8Array(W * H * 4);
  background(dst, poster);
  drawNumber(dst, Math.max(1, Math.min(10, rank | 0)));
  posterShadow(dst);
  drawCover(dst, poster, POSTER);
  return jpeg.encode({ data: dst, width: W, height: H }, 88).data;
}

module.exports = { render, W, H };
