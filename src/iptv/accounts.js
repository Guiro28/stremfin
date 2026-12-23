// Abonnements d'une source : le compte principal, puis ses abonnements de secours chez le meme
// fournisseur (portail Stalker : d'autres adresses MAC ; Xtream : d'autres identifiants). Une source
// sans secours n'a qu'un compte, elle-meme.
//
// Un compte de secours a la forme d'une source ({ ...source, mac, sn... }) avec son propre id
// ("<id source>~<id secours>") : le client du portail et le relais s'en servent comme d'une source.
//
// Un compte est mis de cote quelques minutes quand il est en cause (refuse, deja utilise ailleurs,
// deux coupures en 5 min) : il ne sert plus que si aucun autre n'est libre. Quand une chaine ne marche
// sur aucun compte, c'est la chaine qui est en cause : aucun compte n'est mis de cote.
const { db } = require('../db');

const ASIDE = 10 * 60e3;
const ASIDE_BUSY = 2 * 60e3; // utilise ailleurs (box, autre app) : verifie plus vite
const CUT_WINDOW = 5 * 60e3;
const IDENTITY = {
  stalker: ['mac', 'sn', 'deviceId', 'deviceId2', 'username', 'password', 'maxConnections'],
  xtream: ['server', 'username', 'password', 'maxConnections']
};

const q = {
  missing: db.prepare('SELECT key FROM iptv_backup_missing WHERE source = ? AND backup = ?'),
  add: db.prepare('INSERT OR IGNORE INTO iptv_backup_missing (source, backup, key) VALUES (?, ?, ?)'),
  del: db.prepare('DELETE FROM iptv_backup_missing WHERE source = ? AND backup = ?'),
  drop: db.prepare('DELETE FROM iptv_backup_missing WHERE source = ?')
};

const aside = new Map(); // id du compte -> { until, why }
const cuts = new Map(); // id du compte -> dates des coupures
const skipped = new Map(); // "compte|chaine" -> fin (chaine en echec sur ce compte seulement)
const missing = new Map(); // id du compte -> Set des chaines absentes

/** Compte de secours, sous la forme d'une source. */
function toAccount(source, b, index = 0) {
  const { backups, ...rest } = source;
  const out = { ...rest, id: `${source.id}~${b.id}`, parent: source.id, backup: b.id, label: `secours ${index + 1}`, account: b.account || null };
  // Identifiants de la liste des chaines (Xtream), a remplacer dans leurs adresses.
  out.main = { server: source.server, username: source.username, password: source.password };
  for (const k of IDENTITY[source.kind]) out[k] = b[k] || (k === 'server' ? source.server : '');
  return out;
}

/** Adresse d'une chaine ou d'un replay (celle du compte principal) pour ce compte. */
function urlFor(acc, url) {
  if (!acc.parent || acc.kind !== 'xtream') return url;
  const e = encodeURIComponent;
  const from = `/${e(acc.main.username)}/${e(acc.main.password)}/`;
  const at = url.startsWith(acc.main.server + '/') ? url.indexOf(from, acc.main.server.length) : -1;
  if (at < 0) throw new Error("adresse de la chaîne impossible à lire avec l'abonnement de secours");
  return `${acc.server}${url.slice(acc.main.server.length, at)}/${e(acc.username)}/${e(acc.password)}/${url.slice(at + from.length)}`;
}

/** Comptes utilisables d'une source, dans l'ordre : elle-meme, puis ses secours actifs. */
function accountsOf(source) {
  const list = IDENTITY[source?.kind] ? source.backups || [] : [];
  return [source, ...list.map((b, i) => (b.enabled === false ? null : toAccount(source, b, i))).filter(Boolean)];
}

const hasBackups = (source) => !!IDENTITY[source?.kind] && (source.backups || []).some((b) => b.enabled !== false);
const labelOf = (acc) => acc.label || 'principal';

// ---- Chaines absentes d'un secours ----------------------------------------------------------------

function missingOf(acc) {
  if (!acc.parent) return null;
  if (!missing.has(acc.id)) missing.set(acc.id, new Set(q.missing.all(acc.parent, acc.backup).map((r) => r.key)));
  return missing.get(acc.id);
}
function setMissing(sourceId, backupId, keys) {
  db.exec('BEGIN');
  try {
    q.del.run(sourceId, backupId);
    for (const k of keys) q.add.run(sourceId, backupId, k);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  missing.delete(`${sourceId}~${backupId}`);
}
function has(acc, key) {
  return !missingOf(acc)?.has(key);
}

// ---- Sante des comptes ----------------------------------------------------------------------------

function asideOf(id) {
  const a = aside.get(id);
  if (a && a.until < Date.now()) aside.delete(id);
  return aside.get(id) || null;
}
function setAside(acc, why, ms = ASIDE) {
  aside.set(acc.id, { until: Date.now() + ms, why });
}
/** Compte remis en service (coupures oubliees). */
function clear(id) {
  aside.delete(id);
  cuts.delete(id);
}
/** Coupure en pleine lecture : nombre de coupures de ce compte depuis 5 min. */
function noteCut(acc) {
  const now = Date.now();
  const list = (cuts.get(acc.id) || []).filter((t) => now - t < CUT_WINDOW);
  list.push(now);
  cuts.set(acc.id, list);
  return list.length;
}

/** Le fournisseur annonce trop de lectures sur ce compte. */
const isBusy = (e) => /trop de lectures/.test(e.message) || [429, 456, 458].includes(e.status);

/** Echec d'un compte alors qu'un autre a marche : compte mis de cote, ou seulement cette chaine. */
function blame(acc, key, e) {
  if (isBusy(e)) setAside(acc, 'déjà utilisé ailleurs', ASIDE_BUSY);
  else if (/indisponible sur le portail|absente de|donner un lien|absent du guide/.test(e.message)) skipped.set(`${acc.id}|${key}`, Date.now() + ASIDE);
  else setAside(acc, e.message);
}
function isSkipped(acc, keys) {
  return keys.every((k) => (skipped.get(`${acc.id}|${k}`) || 0) > Date.now());
}
setInterval(() => {
  for (const [k, until] of skipped) if (until < Date.now()) skipped.delete(k);
}, 60e3).unref();

/** Comptes qui ont une de ces chaines, les plus surs d'abord : { list, healthy } (healthy : combien). */
function usable(source, keys, exclude) {
  const all = accountsOf(source).filter((a) => !exclude?.has(a.id) && keys.some((k) => has(a, k)));
  const good = all.filter((a) => !asideOf(a.id) && !isSkipped(a, keys));
  return { list: [...good, ...all.filter((a) => !good.includes(a))], healthy: good.length };
}

/** Oublie tout ce qui concerne une source (retiree) ou un seul de ses secours. */
function forget(sourceId, backupId) {
  const ids = backupId ? [`${sourceId}~${backupId}`] : [...new Set([sourceId, ...aside.keys(), ...cuts.keys(), ...missing.keys()])].filter((id) => id === sourceId || id.startsWith(`${sourceId}~`));
  for (const id of ids) {
    clear(id);
    missing.delete(id);
  }
  if (backupId) q.del.run(sourceId, backupId);
  else q.drop.run(sourceId);
}

module.exports = { IDENTITY, accountsOf, toAccount, urlFor, hasBackups, labelOf, setMissing, missingOf, has, asideOf, setAside, clear, noteCut, isBusy, blame, usable, forget };
