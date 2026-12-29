// Processeur, memoire et disque du serveur (l'ordinateur entier, meme dans Docker), pour le tableau
// de bord. Rien n'est mesure tant que personne ne regarde la page.
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('./config');

const WINDOW = 60e3; // au-dela, la mesure precedente est trop vieille : on en refait une courte
let last = null;

function sample() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    idle += c.times.idle;
    for (const t of Object.values(c.times)) total += t;
  }
  const own = process.cpuUsage();
  return { at: Date.now(), idle, total, own: (own.user + own.system) / 1000 };
}

/** Processeur utilise depuis la derniere mesure, en % : { used, own (Stremfin), cores }. */
async function cpu() {
  const cores = os.cpus().length || 1;
  if (!last || Date.now() - last.at > WINDOW || Date.now() - last.at < 200) {
    last = sample();
    await new Promise((r) => setTimeout(r, 400));
  }
  const before = last;
  last = sample();
  const total = last.total - before.total;
  const pct = (n) => Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;
  return {
    used: total > 0 ? pct((1 - (last.idle - before.idle) / total) * 100) : null,
    own: pct(((last.own - before.own) / Math.max(1, last.at - before.at) / cores) * 100),
    cores
  };
}

/** Disque d'un dossier : { free, total, dev }, ou null. */
async function disk(dir) {
  try {
    const [s, st] = await Promise.all([fs.promises.statfs(dir), fs.promises.stat(dir)]);
    return s.blocks ? { free: s.bavail * s.bsize, total: s.blocks * s.bsize, dev: st.dev } : null;
  } catch {
    return null;
  }
}

async function status() {
  const recordings = require('./iptv/dvr').folder();
  const [c, data, rec] = await Promise.all([cpu(), disk(config.DATA_DIR), disk(recordings)]);
  const disks = [];
  if (data) disks.push({ kind: 'data', free: data.free, total: data.total });
  // Enregistrements ranges sur un autre disque.
  if (rec && rec.dev !== data?.dev && path.resolve(recordings) !== path.resolve(config.DATA_DIR)) disks.push({ kind: 'recordings', free: rec.free, total: rec.total });
  return {
    cpu: c,
    memory: { total: os.totalmem(), free: os.freemem(), own: process.memoryUsage().rss },
    disks,
    backups: require('./backup').list().reduce((n, b) => n + b.size, 0)
  };
}

module.exports = { status };
