// Jeton d'une app Plex -> compte Plex -> profil Stremfin.
// Les apps envoient X-Plex-Token : le jeton du compte (proprietaire) ou le jeton d'acces au serveur
// que plex.tv donne a un ami ou un membre du foyer. La liste des jetons d'acces vient de plex.tv
// (relue toutes les 30 min, sur un evenement de partage, ou pour un jeton inconnu) ; un jeton
// absent de la liste est identifie par plex.tv (/api/v2/user) et accepte s'il est celui du
// proprietaire ou d'un compte qui a acces.
const crypto = require('crypto');
const config = require('../config');
const plextv = require('./plextv');

const SYNC_EVERY = 30 * 60000;
const UNKNOWN_SYNC_GAP = 60000;

let byToken = new Map(); // jeton -> compte
let accounts = new Map(); // id du compte Plex -> compte
let lastSync = 0;
let syncing = null;
let lastError = '';
// Jetons identifies par plex.tv (hache -> { id, until }) et refus recents.
const identified = new Map();
// Comptes Plex vus mais refuses (pas de profil associe) : affiches dans l'admin pour les associer.
const refused = new Map();

const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

function log(...a) {
  console.log(new Date().toISOString(), '[plex]', ...a);
}

function plexCfg() {
  return config.get().plex;
}

function serverName() {
  return config.get().settings.serverName || 'Stremfin';
}

/** Relit la liste des jetons d'acces depuis plex.tv. */
function sync() {
  const p = plexCfg();
  if (!p.serverToken) return Promise.resolve();
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      const list = await plextv.accessTokens(p, serverName());
      const t = new Map();
      const a = new Map();
      for (const x of list) {
        const owner = x.id === p.ownerId;
        const acc = owner
          ? { id: x.id, username: x.username || p.ownerName, title: x.title || p.ownerName, thumb: x.thumb || p.ownerThumb, home: true, owner }
          : { id: x.id, username: x.username, title: x.title, thumb: x.thumb, home: x.home, owner };
        t.set(x.token, acc);
        if (!a.has(x.id)) a.set(x.id, acc);
      }
      if (p.ownerId && !a.has(p.ownerId)) {
        a.set(p.ownerId, { id: p.ownerId, username: p.ownerName, title: p.ownerName, thumb: p.ownerThumb, home: true, owner: true });
      }
      byToken = t;
      accounts = a;
      lastError = '';
      // Fonctions du compte proprietaire, telles que plex.tv les donne (annoncees aux apps comme le
      // fait PMS dans ownerFeatures). Rien n'est ajoute : un compte sans Plex Pass reste sans.
      await readFeatures();
    } catch (e) {
      lastError = String(e.message || '').trim() || `HTTP ${e.status || '?'}`;
      log('liste des comptes Plex illisible :', lastError);
      // Le proprietaire reste connu (il est identifie par plex.tv) ; nouvel essai dans une minute.
      if (p.ownerId && !accounts.has(p.ownerId)) accounts.set(p.ownerId, { id: p.ownerId, username: p.ownerName, title: p.ownerName, thumb: p.ownerThumb, home: true, owner: true });
      lastSync = Date.now() - SYNC_EVERY * 2 + 60000;
      syncing = null;
      return;
    } finally {
      if (syncing) lastSync = Date.now();
      syncing = null;
    }
  })();
  return syncing;
}

/** Lecture des comptes maintenant (apres after, une promesse, s'il est donne), puis toutes les 30 min. */
function startSync(after) {
  Promise.resolve(after).catch(() => {}).then(() => sync());
  return setInterval(sync, SYNC_EVERY).unref();
}

/** Profil Stremfin d'un compte Plex : association enregistree, sinon le premier profil pour le proprietaire. */
function profileFor(acc) {
  const p = plexCfg();
  const c = config.get();
  const id = p.accounts?.[acc.id];
  if (id === 'none') return null;
  if (id) {
    const prof = config.getProfile(id);
    if (prof && !prof.disabled) return prof;
  }
  if (acc.id === p.ownerId) return c.profiles.find((x) => !x.disabled) || null;
  return null;
}

let ownerFeatureList = [];
let featuresKnown = false; // liste lue au moins une fois depuis le demarrage
let featuresRetry = null;

/** Lit les fonctions du compte. Echec : la derniere liste lue reste valable, nouvel essai dans une minute. */
async function readFeatures() {
  const p = plexCfg();
  clearTimeout(featuresRetry);
  featuresRetry = null;
  if (!p.serverToken) return;
  try {
    const list = await plextv.features(serverIdent(p), p.serverToken);
    if (!list.length) throw new Error('liste vide');
    ownerFeatureList = list;
    featuresKnown = true;
  } catch (e) {
    log('fonctions du compte Plex illisibles, nouvel essai dans une minute :', e.message || e.status);
    featuresRetry = setTimeout(readFeatures, 60000).unref();
  }
}

const serverIdent = (p) => ({ product: 'Plex Media Server', version: plextv.PMS_VERSION, clientId: p.machineId, name: serverName(), provides: 'server' });

/** Fonctions du compte Plex proprietaire (liste de plex.tv). */
function ownerFeatures() {
  return ownerFeatureList;
}

/** Compte Plex d'un jeton, ou null. */
async function accountOf(token) {
  if (!token) return null;
  const p = plexCfg();
  if (!p.serverToken) return null;
  if (!lastSync || Date.now() - lastSync > SYNC_EVERY * 2) await sync();
  let acc = byToken.get(token);
  if (acc) return acc;
  const h = hash(token);
  const known = identified.get(h);
  if (known && known.until > Date.now()) return known.id ? accounts.get(known.id) || known.acc : null;
  // Jeton inconnu : la liste a peut-etre change (nouveau partage), puis on demande a plex.tv.
  if (Date.now() - lastSync > UNKNOWN_SYNC_GAP) {
    await sync();
    acc = byToken.get(token);
    if (acc) return acc;
  }
  try {
    const u = await plextv.user(serverIdent(p), token);
    acc = accounts.get(u.id) || (u.id === p.ownerId ? { id: u.id, username: u.username, title: u.title, thumb: u.thumb, home: true, owner: true } : null);
    identified.set(h, { id: acc ? u.id : 0, acc, until: Date.now() + (acc ? 6 * 3600000 : 60000) });
    if (!acc) refused.set(u.id, { id: u.id, username: u.username, title: u.title, thumb: u.thumb, at: Date.now(), noAccess: true });
    return acc;
  } catch (e) {
    // Jeton refuse par plex.tv : on ne redemande pas avant une minute.
    if (e.status === 401 || e.status === 403) identified.set(h, { id: 0, until: Date.now() + 60000 });
    return null;
  }
}

/** En-tetes et parametres X-Plex-* (les apps les mettent dans l'un ou dans l'autre). */
function plexInfo(req) {
  const q = req.query || {};
  const get = (k) => {
    const v = req.headers[k.toLowerCase()] ?? q[k];
    return v === undefined ? '' : String(Array.isArray(v) ? v[0] : v);
  };
  return {
    token: get('X-Plex-Token'),
    clientId: get('X-Plex-Client-Identifier'),
    product: get('X-Plex-Product'),
    version: get('X-Plex-Version'),
    platform: get('X-Plex-Platform'),
    platformVersion: get('X-Plex-Platform-Version'),
    device: get('X-Plex-Device'),
    deviceName: get('X-Plex-Device-Name'),
    model: get('X-Plex-Model'),
    profileExtra: get('X-Plex-Client-Profile-Extra'),
    profileName: get('X-Plex-Client-Profile-Name'),
    language: get('X-Plex-Language'),
    sessionId: get('X-Plex-Session-Identifier')
  };
}

/** Middleware : req.plex (infos), req.account et req.profile si le jeton est accepte. */
async function attach(req, res, next) {
  req.plex = plexInfo(req);
  try {
    const acc = await accountOf(req.plex.token);
    if (acc) {
      req.account = acc;
      req.profile = profileFor(acc);
      if (!req.profile) refused.set(acc.id, { ...acc, at: Date.now() });
    }
  } catch {}
  next();
}

function required(req, res, next) {
  if (req.profile) return next();
  res.status(401).type('text/html').send('<html><head><title>Unauthorized</title></head><body><h1>401 Unauthorized</h1></body></html>');
}

/** Comptes connus, pour l'admin (sans jetons). */
function listAccounts() {
  const p = plexCfg();
  const out = new Map();
  for (const a of accounts.values()) out.set(a.id, { ...a, refused: false });
  for (const a of refused.values()) if (!out.has(a.id)) out.set(a.id, { ...a, refused: true });
  return [...out.values()].map((a) => {
    const prof = profileFor(a);
    return {
      id: a.id,
      name: a.title || a.username || String(a.id),
      username: a.username || '',
      thumb: a.thumb || '',
      owner: a.id === p.ownerId,
      home: !!a.home,
      noAccess: !!a.noAccess,
      profileId: p.accounts?.[a.id] || null,
      profileName: prof ? prof.name : null
    };
  }).sort((x, y) => (y.owner ? 1 : 0) - (x.owner ? 1 : 0) || x.name.localeCompare(y.name));
}

function status() {
  return { accounts: accounts.size, lastSync: lastSync || null, error: lastError || null };
}

function reset() {
  byToken = new Map();
  accounts = new Map();
  identified.clear();
  refused.clear();
  ownerFeatureList = [];
  featuresKnown = false;
  clearTimeout(featuresRetry);
  lastSync = 0;
}

module.exports = { ownerFeatures, featuresKnown: () => featuresKnown, attach, required, plexInfo, sync, startSync, listAccounts, status, reset, profileFor, accountOf };
