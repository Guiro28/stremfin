// Apps Plex : demarrage du serveur Plex, lien avec plex.tv (code PIN, rattachement),
// publication des adresses et bibliotheques, presence en ligne et jetons des spectateurs.
const http = require('http');
const os = require('os');
const config = require('../config');
const plextv = require('./plextv');
const auth = require('./auth');

const PUBLISH_EVERY = 6 * 3600e3;

let server = null;
let listening = null; // port ecoute
let listenError = '';
let pres = null;
let timers = [];
let pending = null; // code PIN en attente de validation
let lastPublish = { at: null, error: null, uris: [] };
let online = false;

function log(...a) {
  console.log(new Date().toISOString(), '[plex]', ...a);
}

function plexCfg() {
  return config.get().plex;
}

function serverName() {
  return config.get().settings.serverName || 'Stremfin';
}

function savePlex(patch) {
  Object.assign(config.get().plex, patch);
  config.save();
}

/** Adresses IPv4 locales de la machine (hors boucle locale et adresses automatiques). */
function localAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      if (!out.includes(a.address)) out.push(a.address);
    }
  }
  return out;
}

/** Adresses publiees : adresses en plus (reverse proxy, domaine) puis adresses locales. */
function publishedUris() {
  const p = plexCfg();
  const extra = (p.extraUrls || []).map((u) => String(u).trim().replace(/\/+$/, '')).filter((u) => /^https?:\/\/[^\s/]+/i.test(u));
  return [...extra, ...localAddresses().map((ip) => `http://${ip}:${listening || p.port}`)];
}

/** Bibliotheques annoncees a plex.tv (ecran de partage) : celles du premier profil. */
function librariesForPlexTv() {
  try {
    const prof = config.get().profiles.find((x) => !x.disabled);
    if (!prof) return [];
    return require('./library').sectionsFor(prof).map((s) => ({ key: s.key, type: s.type, title: s.title, uuid: s.uuid }));
  } catch {
    return [];
  }
}

async function publish() {
  const p = plexCfg();
  if (!p.serverToken || !p.enabled) return;
  const uris = publishedUris();
  try {
    await plextv.publishConnections(p, serverName(), uris);
    await plextv
      .registerServer(p, serverName(), { localAddresses: localAddresses(), port: listening || p.port, libraries: librariesForPlexTv() })
      .catch((e) => log('infos du serveur refusées par plex.tv :', e.message));
    lastPublish = { at: Date.now(), error: null, uris };
    log(`adresses publiées sur plex.tv (${uris.length})`);
  } catch (e) {
    lastPublish = { at: Date.now(), error: e.message, uris };
    log('publication sur plex.tv impossible :', e.message);
    if (e.status === 401) log('le jeton du serveur est refusé : refaites le lien avec le compte Plex');
  }
}

function stopLinked() {
  for (const t of timers) clearInterval(t);
  timers = [];
  if (pres) pres.stop();
  pres = null;
  online = false;
}

/** Services lies au compte : presence, publication, jetons des spectateurs. */
function startLinked() {
  stopLinked();
  const p = plexCfg();
  if (!p.enabled || !p.serverToken || !listening) return;
  // Comptes des spectateurs lus apres la premiere publication : demandes avant, plex.tv peut
  // repondre 403 (serveur pas encore annonce).
  const first = publish();
  timers.push(setInterval(publish, PUBLISH_EVERY).unref());
  timers.push(auth.startSync(first));
  pres = plextv.presence(plexCfg, serverName(), (cmd) => {
    if (cmd === '_online' || cmd === '_offline') {
      online = cmd === '_online';
      // En ligne apres un echec de lecture des comptes : nouvel essai tout de suite.
      if (online && auth.status().error) auth.sync();
      return;
    }
    if (cmd === 'notifySharingChange' || cmd === 'notifyHomeChange' || cmd === 'notifyAccountChange') auth.sync();
    if (cmd === 'notifyResetToken') log('plex.tv demande un nouveau jeton : refaites le lien avec le compte Plex');
  });
}

function closeServer() {
  return new Promise((resolve) => {
    if (!server) return resolve();
    const s = server;
    server = null;
    listening = null;
    s.close(() => resolve());
    s.closeAllConnections?.();
  });
}

/** Demarre, arrete ou redemarre le serveur Plex selon les reglages. */
async function apply() {
  const p = plexCfg();
  if (!p.enabled) {
    stopLinked();
    await closeServer();
    listenError = '';
    return;
  }
  if (server && listening === p.port) {
    if (!pres && p.serverToken) startLinked();
    return;
  }
  stopLinked();
  await closeServer();
  const app = require('./server').build();
  const s = http.createServer(app);
  // Canal de notifications des apps (WebSocket).
  require('./notify').attach(s);
  await new Promise((resolve) => {
    s.once('error', (e) => {
      listenError = e.code === 'EADDRINUSE' ? `Le port ${p.port} est déjà utilisé` : e.message;
      log(`serveur Plex non démarré : ${listenError}`);
      resolve();
    });
    s.listen(p.port, () => {
      server = s;
      listening = p.port;
      listenError = '';
      log(`serveur Plex sur le port ${p.port}`);
      resolve();
    });
  });
  if (server) startLinked();
}

function start() {
  apply().catch((e) => log('démarrage impossible :', e.message));
}

// --- Lien avec le compte Plex (code PIN) ------------------------------------------------------

async function startLink() {
  const p = plexCfg();
  pending = await plextv.createPin(p, serverName());
  return { url: pending.url, code: pending.code, expiresAt: pending.expiresAt };
}

/** Etat du lien en cours : en attente, termine (serveur rattache) ou expire. */
async function pollLink() {
  if (!pending) return { state: 'none' };
  if (Date.now() > pending.expiresAt) {
    pending = null;
    return { state: 'expired' };
  }
  const p = plexCfg();
  const token = await plextv.checkPin(p, serverName(), pending);
  if (!token) return { state: 'waiting' };
  pending = null;
  const { serverToken, owner } = await plextv.claim(p, serverName(), token);
  savePlex({ serverToken, ownerId: owner.id, ownerName: owner.username || owner.title, ownerThumb: owner.thumb, claimedAt: Date.now() });
  auth.reset();
  log(`serveur rattaché au compte Plex ${owner.username || owner.title}`);
  await apply();
  return { state: 'linked' };
}

async function unlink() {
  const p = plexCfg();
  let removed = false;
  if (p.serverToken) {
    try {
      await plextv.removeDevice(p, serverName());
      removed = true;
    } catch (e) {
      log('retrait du serveur sur plex.tv impossible :', e.message);
    }
  }
  stopLinked();
  savePlex({ serverToken: '', ownerId: 0, ownerName: '', ownerThumb: '', claimedAt: null });
  auth.reset();
  lastPublish = { at: null, error: null, uris: [] };
  return { removed };
}

function status() {
  const p = plexCfg();
  return {
    enabled: !!p.enabled,
    port: p.port,
    listening: listening || null,
    listenError: listenError || null,
    linked: !!p.serverToken,
    owner: p.serverToken ? { name: p.ownerName, thumb: p.ownerThumb } : null,
    claimedAt: p.claimedAt,
    online,
    machineId: p.machineId,
    extraUrls: p.extraUrls || [],
    localAddresses: localAddresses(),
    published: lastPublish,
    tokens: auth.status(),
    linking: pending ? { url: pending.url, code: pending.code, expiresAt: pending.expiresAt } : null
  };
}

module.exports = { start, apply, publish, startLink, pollLink, unlink, status, savePlex, publishedUris };
