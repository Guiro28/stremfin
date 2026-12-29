// Partie vivante du tableau de bord : serveur, mise a jour, TV en direct, addons, et ce qui merite
// l'attention de l'admin. Tout vient de la memoire ou de la base : la page n'attend jamais un addon,
// un fournisseur ou GitHub.
const config = require('./config');

const DAY = 864e5;
const SOON = 14 * DAY; // abonnement bientot expire
const LOW_DISK = 5e9;

/** Points a surveiller : [{ code, level (bad / warn), link, ... }], les plus graves d'abord. */
function attention({ tv, addons, recordings, system, alko, backup, errors }, now = Date.now()) {
  const out = [];
  const add = (level, code, link, data = {}) => out.push({ level, code, link, ...data });
  for (const s of tv) {
    const link = `#/iptv/${s.id}`;
    if (s.expires && s.expires <= now) add('bad', 'tvExpired', link, { name: s.name });
    else if (s.error) add('bad', 'tvError', link, { name: s.name });
    else if (s.expires && s.expires - now < SOON) add('warn', 'tvSoon', link, { name: s.name, n: Math.max(1, Math.ceil((s.expires - now) / DAY)) });
    const bad = s.backups.filter((b) => b.error || (b.expires && b.expires <= now)).length;
    if (bad) add('warn', 'tvBackup', link, { name: s.name, n: bad });
  }
  for (const a of addons) if (a.error) add('bad', 'addon', '#/library', { name: a.name, error: a.error });
  if (recordings.failed) add('warn', 'recordings', '#/recordings', { n: recordings.failed });
  for (const d of system.disks) if (d.free < Math.max(LOW_DISK, d.total * 0.05)) add('bad', 'disk', d.kind === 'recordings' ? '#/recordings' : '#/backups', { kind: d.kind, free: d.free });
  if (alko.error) add('warn', 'alko', '#/alkodiques');
  if (backup.late) add('warn', 'backup', '#/backups', { at: backup.at });
  if (errors) add('warn', 'errors', '#/logs', { n: errors });
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'bad' ? -1 : 1));
}

/** Enregistrements : en cours, 3 prochains, et rates depuis une semaine. */
function recordingsOf(timers, now = Date.now()) {
  const store = require('./iptv/store');
  const next = timers.filter((t) => t.status === 'scheduled' && t.stop > now).sort((a, b) => a.start - b.start);
  return {
    running: timers.filter((t) => t.status === 'recording').length,
    planned: next.length,
    next: next.slice(0, 3).map((t) => ({ name: t.name, channel: store.channel(t.chan)?.name || null, start: t.start })),
    failed: timers.filter((t) => t.status === 'failed' && t.stop > now - 7 * DAY && t.stop <= now).length
  };
}

/** Sauvegarde automatique : { at (la derniere, ou null), late (plus de deux jours, serveur allume depuis assez longtemps) }. */
function backupOf(list, now = Date.now(), up = process.uptime() * 1000) {
  const at = list[0]?.createdAt || null;
  return { at, late: config.get().settings.backupEnabled !== false && up > DAY && now - (at || 0) > 2 * DAY };
}

async function live(installed) {
  const system = await require('./system').status();
  const tv = require('./iptvSources').summary();
  const addons = require('./addonHealth').list();
  const recordings = recordingsOf(require('./iptv/dvr').overview().timers);
  const alko = require('./alko').summary();
  const errors = require('./logger').recentErrors(DAY);
  const backup = backupOf(require('./backup').list());
  return { system, update: require('./updates').current(installed), tv, addons, recordings, alko, attention: attention({ tv, addons, recordings, system, alko, backup, errors }) };
}

module.exports = { live, _test: { attention, recordingsOf, backupOf } };
