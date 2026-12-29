// Complement du catalogue Alkodiques, en travail de fond : lit les pistes qui manquent pour les titres
// que les profils ont sous les yeux (a suivre, reprendre, rangees de l'accueil, debut des
// bibliotheques de films). Les pistes lues restent dans la base du serveur (fileBase).
// Volontairement lent : un fichier a la fois, rien pendant une lecture, et un nombre limite par heure.
const alko = require('./alko');
const background = require('./background');
const catalog = require('./catalog');
const config = require('./config');
const fileBase = require('./fileBase');

const START = 5 * 60e3;
const EVERY = 3600e3;
const GAP = 15e3;
const PER_PASS = 30;
const PER_ROW = 15;

const log = (...a) => console.log(new Date().toISOString(), '[alko]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const busy = () => require('./stats').nowPlaying().some((x) => x.state === 'playing');

/** Films et episodes a completer pour un profil, les plus utiles d'abord. */
async function* titlesOf(profile) {
  const lib = require('./jellyfin/library');
  const rows = [() => lib.nextUp(profile, { limit: 20 }), () => lib.resume(profile, 20)];
  for (const hub of await require('./home').hubsFor(profile).catch(() => [])) {
    if (hub.load && hub.type !== 'show') rows.push(() => hub.load(0, PER_ROW).then((r) => r.items));
  }
  for (const view of catalog.views(profile)) if (view.type === 'movie') rows.push(() => lib.viewItems(profile, view, { limit: PER_ROW }).then((r) => r.items));
  for (const load of rows) {
    await background.breathe();
    const items = await Promise.resolve().then(load).catch(() => []);
    for (const d of items || []) if (d?.Type === 'Movie' || d?.Type === 'Episode') yield d.Id;
  }
}

let running = false;

/** Une passe. opts : perPass et gap (essais). Renvoie { read, failed }. */
async function pass({ perPass = PER_PASS, gap = GAP } = {}) {
  const n = { read: 0, failed: 0 };
  if (running || !alko.active()) return n;
  running = true;
  let stop = false;
  let asked = 0;
  const next = async () => {
    if (stop || asked >= perPass || !alko.active() || !alko.calm() || busy()) return !(stop = true);
    if (asked++) await sleep(gap);
    await background.breathe();
    return true;
  };
  next.done = (ok) => n[ok ? 'read' : 'failed']++;
  try {
    const seen = new Set();
    for (const profile of config.get().profiles.filter((p) => !p.disabled)) {
      for await (const uuid of titlesOf(profile)) {
        if (stop) break;
        const k = `${profile.id}|${uuid}`;
        if (seen.has(k)) continue;
        seen.add(k);
        await require('./jellyfin/playback').completeAlko(profile, uuid, next).catch((e) => log(`pistes non complétées : ${e.message}`));
      }
      if (stop) break;
    }
    if (n.read || n.failed) log(`pistes complétées en arrière-plan : ${n.read} fichier(s) lu(s)${n.failed ? `, ${n.failed} illisible(s)` : ''}`);
  } finally {
    running = false;
  }
  return n;
}

function start() {
  fileBase.prune();
  const run = () =>
    background
      .run(pass)
      .catch((e) => log(`pistes non complétées : ${e.message}`))
      .finally(() => setTimeout(run, EVERY).unref());
  setTimeout(run, START).unref();
}

module.exports = { start, pass };
