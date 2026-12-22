// Miniatures de l'admin (page Collections) : les images generees par Stremfin sont en grand format
// (500 Ko), trop lourdes pour en afficher une centaine. Reduites une fois, gardees sur disque
// (<data>/cache/thumbs, hors sauvegardes : elles se refont).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const jpeg = require('jpeg-js');
const config = require('./config');
const { decode, shrink } = require('./libraryCard');

const WIDTH = 240;
const MAX_FILES = 1000;
const dir = () => path.join(config.DATA_DIR, 'cache', 'thumbs');

function prune() {
  const files = fs.readdirSync(dir()).map((f) => ({ f, t: fs.statSync(path.join(dir(), f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const x of files.slice(MAX_FILES)) fs.rmSync(path.join(dir(), x.f), { force: true });
}

/** Miniature JPEG d'un fichier image du disque ; le fichier lui-meme s'il est deja petit ou non lisible (WebP, GIF). */
function file(source) {
  const st = fs.statSync(source);
  if (st.size < 60 * 1024) return source;
  const key = crypto.createHash('sha1').update(`${source}|${st.mtimeMs}|${st.size}`).digest('hex').slice(0, 20);
  const out = path.join(dir(), `${key}.jpg`);
  if (fs.existsSync(out)) return out;
  const img = decode(fs.readFileSync(source));
  if (!img) return source;
  const small = shrink(img, Math.floor(img.width / WIDTH));
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(out, jpeg.encode(small, 80).data);
  if (Math.random() < 0.02) prune();
  return out;
}

module.exports = { file };
