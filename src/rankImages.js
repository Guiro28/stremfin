// Jaquettes numerotees des rangees Top 10 (voir src/rankCard.js) : fabriquees a la demande de l'app,
// puis gardees sur disque (<data>/cache/top10, hors sauvegardes : elles se refont). Une meme image
// demandee plusieurs fois en meme temps n'est fabriquee qu'une fois.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');

const VERSION = 'v1';
const MAX_FILES = 400;
const pending = new Map();

const dir = () => path.join(config.DATA_DIR, 'cache', 'top10');

/** Garde au plus MAX_FILES images (les plus anciennes partent). */
function prune() {
  try {
    const files = fs.readdirSync(dir()).map((f) => ({ f, t: fs.statSync(path.join(dir(), f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const x of files.slice(MAX_FILES)) fs.rmSync(path.join(dir(), x.f), { force: true });
  } catch {}
}

/** Fichier JPEG de la jaquette posterUrl avec le rang (1 a 10), fabrique au besoin. */
async function file(posterUrl, rank) {
  const key = crypto.createHash('sha1').update(`${VERSION}|${posterUrl}|${rank}`).digest('hex').slice(0, 20);
  const out = path.join(dir(), `${key}.jpg`);
  if (fs.existsSync(out)) return out;
  if (pending.has(key)) return pending.get(key);
  const job = (async () => {
    const { request, readAll } = require('./http');
    const { res } = await request(posterUrl, { timeout: 15000, upstream: config.get().settings.upstream, headers: { 'user-agent': 'Stremfin' } });
    const buf = await readAll(res);
    if ((res.statusCode || 0) >= 400) throw new Error(`HTTP ${res.statusCode}`);
    const jpg = require('./rankCard').render(buf, rank);
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(out + '.tmp', jpg);
    fs.renameSync(out + '.tmp', out);
    if (Math.random() < 0.05) prune();
    return out;
  })().finally(() => pending.delete(key));
  pending.set(key, job);
  return job;
}

module.exports = { file };
