// Sources IPTV (comptes Xtream Codes, listes M3U, portails Stalker), sur le modele de la bibliotheque d'addons
// (addons.js) et de Polyfin (docs/iptv.md) :
//   - config.iptv : chaque source une fois, avec owner = null (source du serveur, ajoutee par
//     l'admin et attribuable aux profils) ou l'id d'un profil (source privee, ajoutee par
//     l'utilisateur lui-meme : seul son profil l'utilise) ;
//   - profile.iptv : [{ lib, enabled, mode }] dans l'ordre, mode de lecture comme les addons
//     (none = l'app lit le flux a la source, direct = via le serveur, proxy = via le proxy externe).
// Les identifiants ne sortent jamais vers l'interface ni le journal (voir describe et fetch.redact).
const crypto = require('crypto');
const config = require('./config');
const store = require('./iptv/store');
const m3u = require('./iptv/m3u');
const xtream = require('./iptv/xtream');
const stalker = require('./iptv/stalker');
const fetch = require('./iptv/fetch');
const epg = require('./iptv/epg');
const vod = require('./iptv/vod');
const turns = require('./iptv/turns');

function log(...args) {
  console.log(new Date().toISOString(), '[iptv]', ...args);
}

const accounts = require('./iptv/accounts');

const KINDS = ['xtream', 'm3u', 'stalker'];
const KIND_NAMES = { xtream: 'Xtream', m3u: 'M3U', stalker: 'portail Stalker' };
const NETWORKS = ['direct', 'proxy'];
// Identite d'une box chez un portail Stalker (en plus de l'adresse MAC).
const BOX_FIELDS = ['sn', 'deviceId', 'deviceId2'];

/** Adresse d'une source : serveur Xtream, portail Stalker ou liste M3U. */
const addressOf = (s) => (s.kind === 'm3u' ? s.url : s.server);

/** Etat du compte pour l'interface (sans l'adresse interne du portail). */
function accountOut(s, account) {
  if (account && s.kind === 'xtream') return { ...account, maxConnections: Number(s.maxConnections) || account.maxConnections || 0, announced: account.maxConnections || 0 };
  if (!account || s.kind !== 'stalker') return account || null;
  const { endpoint, server, ...rest } = account;
  return { ...rest, maxConnections: Number(s.maxConnections) || 1 };
}

function all() {
  return config.get().iptv;
}

function byId(id) {
  return all().find((s) => s.id === String(id || ''));
}

function defaultOptions() {
  // lineup : 'provider' (liste du fournisseur) ou 'merged' (chaines regroupees, src/iptv/merge.js) ;
  // qualityOrder (chaines regroupees) : 'fhd' (FHD d'abord) ou 'best' (toujours la meilleure).
  // search : films et series cherches a cote des addons et d'Alkodiques (reglage sourceOrder).
  return { live: true, movies: false, series: false, search: true, newEnabled: true, excluded: [], lineup: 'provider', qualityOrder: 'fhd' };
}

// Etat des telechargements (en memoire) : en cours, derniere erreur, compte Xtream.
const runtime = new Map();
function stateOf(id) {
  if (!runtime.has(id)) runtime.set(id, { running: null, error: null, account: null });
  return runtime.get(id);
}

/** Compte complet, en clair, pour le modifier (admin, ou proprietaire de la source) : jamais dans une liste. */
function accountFields(id) {
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  const pick = (x) => Object.fromEntries(['server', 'url', 'mac', ...BOX_FIELDS, 'username', 'password'].map((k) => [k, x[k] || '']));
  return { ...pick(s), backups: Object.fromEntries((s.backups || []).map((b) => [b.id, { ...pick(b), server: b.server || s.server }])) };
}

// ---- Abonnements de secours (src/iptv/accounts.js) --------------------------------------------------

const MAX_BACKUPS = 20;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const nameKey = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Nom affiche d'un abonnement (admin ou proprietaire) : adresse MAC, ou identifiant Xtream. */
const backupLabel = (kind, b) => (kind === 'stalker' ? b.mac : b.username);

function backupOf(s, bid) {
  const b = (s.backups || []).find((x) => x.id === String(bid || ''));
  if (!b) throw new Error('Abonnement introuvable');
  return b;
}

/** Une ligne de l'ajout : adresse MAC (puis numero de serie, Device ID, Device ID 2), ou identifiant et mot de passe. */
function parseBackupLine(kind, line) {
  if (kind === 'stalker') {
    const [mac, sn = '', deviceId = '', deviceId2 = ''] = line.split(/[\s;,|]+/).filter(Boolean);
    return { mac, sn, deviceId, deviceId2 };
  }
  if (/^https?:\/\//i.test(line)) {
    let u;
    try {
      u = new URL(line);
    } catch {
      throw new Error('Adresse du serveur invalide');
    }
    return { server: `${u.protocol}//${u.host}${u.pathname}`, username: u.searchParams.get('username') || '', password: u.searchParams.get('password') || '' };
  }
  const m = line.match(/^(\S+)\s+(\S+)$/) || line.match(/^([^:;,|]+)[:;,|](.+)$/);
  if (!m) throw new Error('Écris l’identifiant puis le mot de passe, séparés par un espace');
  return { username: m[1].trim(), password: m[2].trim() };
}

/** Champs verifies d'un abonnement de secours (memes regles que le compte principal). */
function cleanBackup(s, input, { local, current } = {}) {
  const base = s.kind === 'xtream' ? { server: current?.server || s.server } : { server: s.server };
  const acc = cleanAccount({ ...input, kind: s.kind, name: 'secours' }, { local, current: { ...(current || {}), ...base } });
  const out = {};
  for (const k of accounts.IDENTITY[s.kind]) out[k] = acc[k];
  // Meme serveur que le compte principal : suit ses changements d'adresse.
  if (out.server === s.server) delete out.server;
  return out;
}

const identityOf = (kind, b, server) => (kind === 'stalker' ? b.mac : `${b.server || server}|${b.username}`);
function assertNew(s, b, bid) {
  const mine = identityOf(s.kind, b, s.server);
  if (identityOf(s.kind, s, s.server) === mine) throw new Error("C'est déjà l'abonnement principal");
  if ((s.backups || []).some((x) => x.id !== bid && identityOf(s.kind, x, s.server) === mine)) throw new Error('Abonnement déjà dans la liste');
}

/** Connexion a un abonnement de secours, et chaines du compte principal qui y manquent. */
async function checkBackup(s, b, { force = false } = {}) {
  const { account, entries } = await download(accounts.toAccount(s, b), { force });
  const theirs = new Map(entries.filter((e) => e.kind === 'live' && e.xid).map((e) => [`x:${e.xid}`, nameKey(e.name)]));
  // Autre serveur : le meme numero peut designer une autre chaine, le nom doit correspondre aussi.
  const other = !!b.server && b.server !== s.server;
  const own = store.keysAndNames(s.id);
  const missing = own.filter((c) => !theirs.has(c.key) || (other && theirs.get(c.key) !== nameKey(c.name))).map((c) => c.key);
  if (own.length && missing.length > own.length * 0.9) throw new Error("Cet abonnement n'a pas les mêmes chaînes : il ne vient sûrement pas du même fournisseur");
  return { account, missing };
}

function keepCheck(s, b, { account, missing }) {
  b.account = account;
  b.missing = missing.length;
  b.checkedAt = Date.now();
  b.error = null;
  accounts.setMissing(s.id, b.id, missing);
}

/** Ajoute des abonnements de secours, un par ligne : verifies l'un apres l'autre. */
async function addBackups(id, text, { local }) {
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  if (!accounts.IDENTITY[s.kind]) throw new Error('Une liste M3U ne peut pas avoir d’abonnement de secours');
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error(s.kind === 'stalker' ? 'Écris au moins une adresse MAC' : 'Écris au moins un identifiant et son mot de passe');
  const results = [];
  let asked = false;
  for (const [i, line] of lines.entries()) {
    const r = { line: i + 1, ok: false };
    results.push(r);
    try {
      if ((s.backups || []).length >= MAX_BACKUPS) throw new Error(`${MAX_BACKUPS} abonnements de secours au maximum`);
      const b = { id: crypto.randomBytes(6).toString('hex'), enabled: true, ...cleanBackup(s, parseBackupLine(s.kind, line), { local }) };
      r.label = backupLabel(s.kind, b);
      assertNew(s, b);
      if (asked) await wait(1500);
      asked = true;
      const found = await checkBackup(s, b, { force: true });
      if (byId(id) !== s) throw new Error('Source introuvable');
      assertNew(s, b);
      s.backups = [...(s.backups || []), b];
      keepCheck(s, b, found);
      config.save();
      Object.assign(r, { ok: true, missing: found.missing.length });
      log(`${s.name} : abonnement de secours ajouté (${s.backups.length} au total)`);
    } catch (e) {
      r.error = e.message;
    }
  }
  return results;
}

/** Modifie un abonnement de secours : activation, ou identite (verifiee avant d'enregistrer). */
async function updateBackup(id, bid, input, { local }) {
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  const b = backupOf(s, bid);
  const relay = require('./iptv/relay');
  const accId = `${s.id}~${b.id}`;
  if (accounts.IDENTITY[s.kind].some((k) => input[k] !== undefined)) {
    const next = cleanBackup(s, input, { local, current: b });
    const keys = accounts.IDENTITY[s.kind].filter((k) => k !== 'maxConnections');
    if (keys.some((k) => (next[k] || '') !== (b[k] || ''))) {
      assertNew(s, next, b.id);
      relay.closeAccount(accId);
      const found = await checkBackup(s, { ...next, id: b.id }, { force: true });
      if (s.kind === 'stalker') stalker.forget(accounts.toAccount(s, b));
      for (const k of keys) b[k] = next[k];
      accounts.clear(accId);
      keepCheck(s, b, found);
    }
    b.maxConnections = next.maxConnections;
  }
  if (typeof input.enabled === 'boolean') {
    b.enabled = input.enabled;
    if (!b.enabled) relay.closeAccount(accId);
  }
  config.save();
}

/** Verifie a nouveau un abonnement de secours, et le remet en service s'il etait de cote. */
async function testBackup(id, bid) {
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  const b = backupOf(s, bid);
  try {
    keepCheck(s, b, await checkBackup(s, b, { force: true }));
    accounts.clear(`${s.id}~${b.id}`);
  } catch (e) {
    b.error = e.message;
    b.checkedAt = Date.now();
    throw e;
  } finally {
    config.save();
  }
}

function removeBackup(id, bid) {
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  const b = backupOf(s, bid);
  s.backups = s.backups.filter((x) => x !== b);
  config.save();
  require('./iptv/relay').closeAccount(`${s.id}~${b.id}`);
  if (s.kind === 'stalker') stalker.forget(accounts.toAccount(s, b));
  accounts.forget(s.id, b.id);
  log(`${s.name} : abonnement de secours retiré (${s.backups.length} restants)`);
}

function orderBackups(id, list) {
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  const order = [].concat(list || []).map(String);
  const cur = s.backups || [];
  if (order.length !== cur.length || !cur.every((b) => order.includes(b.id))) throw new Error('Ordre invalide');
  s.backups = order.map((x) => cur.find((b) => b.id === x));
  config.save();
}

/** Verifie les secours d'une source, chacun a son tour et une fois par jour au plus. */
const BACKUP_EVERY = 24 * 3600e3;
const backupDue = (b) => b.enabled !== false && Date.now() - (b.checkedAt || 0) >= BACKUP_EVERY;
const backupJobs = new Set();
async function refreshBackups(s) {
  if (backupJobs.has(s.id) || !(s.backups || []).some(backupDue)) return;
  backupJobs.add(s.id);
  try {
    for (const b of [...s.backups]) {
      if (!backupDue(b)) continue;
      const release = await turns.acquire(`${s.id}~${b.id}`);
      const still = () => byId(s.id) === s && s.backups.includes(b);
      // Retire, desactive ou verifie a la main pendant l'attente.
      if (!still() || !backupDue(b)) {
        release(false);
        continue;
      }
      try {
        const found = await checkBackup(s, b);
        if (still()) keepCheck(s, b, found);
      } catch (e) {
        b.error = e.message;
        b.checkedAt = Date.now();
        log(`${s.name} : abonnement de secours ${s.backups.indexOf(b) + 1} illisible (${e.message})`);
      } finally {
        release();
      }
      config.save();
    }
  } finally {
    backupJobs.delete(s.id);
  }
}

/** Abonnements d'une source pour l'interface : etat de chacun, jamais d'identifiant secret. */
function describeBackups(s) {
  if (!accounts.IDENTITY[s.kind]) return undefined;
  const relay = require('./iptv/relay');
  const usage = relay.usage();
  const state = (id) => ({ playing: usage[id] || [], aside: accounts.asideOf(id) });
  return {
    total: relay.totalLimit(s),
    main: { label: backupLabel(s.kind, s), maxConnections: relay.limitOf(s), ...state(s.id) },
    list: (s.backups || []).map((b) => ({
      id: b.id,
      label: backupLabel(s.kind, b),
      host: b.server ? fetch.redact(b.server) : undefined,
      enabled: b.enabled !== false,
      maxConnections: Number(b.maxConnections) || (s.kind === 'stalker' ? 1 : b.account?.maxConnections || 0),
      // Xtream : nombre choisi (0 : automatique) et nombre annonce par le fournisseur.
      chosen: Number(b.maxConnections) || 0,
      announced: b.account?.maxConnections || 0,
      status: b.account?.status || null,
      expires: b.account?.expires || null,
      missing: b.missing || 0,
      checkedAt: b.checkedAt || null,
      error: b.error || null,
      ...state(`${s.id}~${b.id}`)
    }))
  };
}

/** Etat court de chaque source, pour le tableau de bord (rien n'est demande aux fournisseurs). */
function summary() {
  const relay = require('./iptv/relay');
  return all().map((s) => {
    const st = stateOf(s.id);
    const account = st.account || s.account || null;
    const backups = (s.backups || []).filter((b) => b.enabled !== false);
    return {
      id: s.id,
      name: s.name,
      error: st.error || s.lastError || null,
      refreshing: !!st.running,
      lastRefresh: s.lastRefresh || null,
      status: account?.status || null,
      expires: account?.expires || null,
      used: [s.id, ...backups.map((b) => `${s.id}~${b.id}`)].reduce((n, id) => n + relay.connectionsOf(id), 0),
      limit: relay.totalLimit(s),
      backups: backups.map((b) => ({ error: !!b.error, expires: b.account?.expires || null }))
    };
  });
}

/** Fiche d'une source pour l'interface : jamais d'identifiants, seulement l'hote. */
function describe(s, viewer) {
  const st = stateOf(s.id);
  const c = config.get();
  const users = c.profiles
    .map((p) => ({ p, a: (p.iptv || []).find((x) => x.lib === s.id) }))
    .filter((x) => x.a)
    .map(({ p, a }) => ({ profileId: p.id, name: p.name, mode: modeFor(p, s.id), enabled: a.enabled !== false }));
  const owner = s.owner ? c.profiles.find((p) => p.id === s.owner) : null;
  return {
    id: s.id,
    kind: s.kind,
    name: s.name,
    image: s.image || null,
    host: fetch.redact(addressOf(s)),
    username: s.kind === 'm3u' ? undefined : s.username,
    hasPassword: s.kind === 'm3u' ? undefined : !!s.password,
    // Portail Stalker : MAC masquee pour un utilisateur a qui la source est seulement attribuee.
    mac: s.kind === 'stalker' ? (!viewer || s.owner === viewer ? s.mac : stalker.maskMac(s.mac)) : undefined,
    maxConnections: s.kind === 'stalker' ? Number(s.maxConnections) || 1 : s.kind === 'xtream' ? Number(s.maxConnections) || 0 : undefined,
    userAgent: s.userAgent || '',
    network: s.network || 'direct',
    useProviderGuide: s.useProviderGuide !== false,
    epgUrls: (s.epgUrls || []).map((u) => ({ host: fetch.redact(u) })),
    owner: s.owner || null,
    ownerName: owner?.name || null,
    private: !!s.owner,
    mine: viewer ? s.owner === viewer : undefined,
    options: { ...defaultOptions(), ...(s.options || {}) },
    addedAt: s.addedAt,
    lastRefresh: s.lastRefresh || null,
    nextRefresh: s.lastRefresh ? s.lastRefresh + refreshEvery() : null,
    refreshing: !!st.running,
    waiting: turns.waiting(s.id),
    error: st.error || s.lastError || null,
    account: accountOut(s, st.account || s.account),
    counts: store.counts(s.id),
    merged: s.options?.lineup === 'merged' ? require('./iptv/merge').counts(s.id) : null,
    guides: epg.describe(s),
    vod: vod.counts(s.id),
    vodProgress: vod.portalProgress(s),
    hasBackups: accounts.hasBackups(s),
    backups: !viewer || s.owner === viewer ? describeBackups(s) : undefined,
    users
  };
}

function refreshEvery() {
  return Math.min(168, Math.max(1, Number(config.get().settings.iptvRefreshHours) || 12)) * 3600e3;
}

/** Sources visibles : toutes pour l'admin, celles du serveur attribuees et les siennes pour un utilisateur. */
function list({ role = 'admin', profileId } = {}) {
  return all()
    .filter((s) => role === 'admin' || s.owner === profileId || (!s.owner && config.getProfile(profileId)?.iptv?.some((a) => a.lib === s.id)))
    .map((s) => describe(s, profileId));
}

/** Champs d'un compte saisis dans l'admin, verifies. local = adresse du reseau local permise. */
function cleanAccount(input, { local, current } = {}) {
  const kind = KINDS.includes(input.kind) ? input.kind : current?.kind;
  if (!kind) throw new Error('Type de source invalide');
  const out = { kind };
  out.name = String(input.name ?? current?.name ?? '').trim().slice(0, 80);
  if (!out.name) throw new Error('Le nom est obligatoire');
  out.userAgent = String(input.userAgent ?? current?.userAgent ?? '').trim().slice(0, 300);
  out.network = NETWORKS.includes(input.network) ? input.network : current?.network || 'direct';
  if (kind === 'xtream') {
    out.server = input.server ? xtream.normalizeServer(input.server) : current?.server;
    if (!out.server) throw new Error("L'adresse du serveur est obligatoire");
    out.username = String(input.username ?? current?.username ?? '').trim();
    if (!out.username) throw new Error("L'identifiant est obligatoire");
    // Mot de passe laisse vide : on garde l'actuel.
    out.password = input.password ? String(input.password) : current?.password || '';
    if (!out.password) throw new Error('Le mot de passe est obligatoire');
    // Lectures en meme temps : 0 = nombre annonce par le fournisseur.
    out.maxConnections = Math.min(100, Math.max(0, Math.round(Number(input.maxConnections ?? current?.maxConnections)) || 0));
    if (!local && fetch.isLocalAddress(out.server)) throw new Error("Seul l'administrateur peut ajouter une source du réseau local");
  } else if (kind === 'stalker') {
    out.server = input.server ? stalker.normalizePortal(input.server) : current?.server;
    if (!out.server) throw new Error("L'adresse du portail est obligatoire");
    out.mac = input.mac ? stalker.normalizeMac(input.mac) : current?.mac;
    if (!out.mac) throw new Error("L'adresse MAC est obligatoire");
    // Champ vide : valeur actuelle gardee ; "-" : effacee.
    for (const k of [...BOX_FIELDS, 'username', 'password']) {
      const v = k === 'password' ? String(input[k] ?? '') : String(input[k] ?? '').trim();
      out[k] = v === '-' ? '' : (v || current?.[k] || '').slice(0, 200);
    }
    out.maxConnections = Math.min(20, Math.max(1, Math.round(Number(input.maxConnections ?? current?.maxConnections)) || 1));
    if (!local && fetch.isLocalAddress(out.server)) throw new Error("Seul l'administrateur peut ajouter une source du réseau local");
  } else {
    let url = input.url ? String(input.url).trim() : current?.url;
    if (!url || !/^https?:\/\//i.test(url)) throw new Error("L'adresse de la liste M3U est invalide");
    out.url = url;
    if (!local && fetch.isLocalAddress(url)) throw new Error("Seul l'administrateur peut ajouter une source du réseau local");
  }
  if (input.useProviderGuide !== undefined) out.useProviderGuide = !!input.useProviderGuide;
  if (Array.isArray(input.epgUrls)) {
    out.epgUrls = input.epgUrls.map((u) => String(u || '').trim()).filter(Boolean);
    for (const u of out.epgUrls) {
      if (!/^https?:\/\//i.test(u)) throw new Error('Adresse de guide invalide');
      if (!local && fetch.isLocalAddress(u)) throw new Error("Seul l'administrateur peut ajouter un guide du réseau local");
    }
  }
  return out;
}

/** Telecharge la liste d'un compte (sans rien enregistrer) : { account, entries, guides }. */
async function download(src, opts) {
  const release = turns.hold(src.id);
  try {
    return await downloadNow(src, opts);
  } finally {
    release();
  }
}
async function downloadNow(src, { force = false } = {}) {
  if (src.kind === 'stalker') {
    // force : demande par quelqu'un (un refus recent du portail n'est pas repris tel quel).
    await stalker.login(src, { force });
    const account = await stalker.account(src);
    const { entries } = await stalker.liveEntries(src, account);
    return { account, entries, guides: [] };
  }
  if (src.kind === 'xtream') {
    const account = await xtream.login(src);
    const { entries } = await xtream.liveEntries(src, account);
    return { account, entries, guides: [] };
  }
  const { entries, guides } = await m3u.parse({ url: src.url, source: src });
  if (!entries.length) throw new Error('La liste ne contient aucune chaîne lisible');
  return { account: null, entries, guides };
}

// Apercus (2e etape de l'ajout) : liste telechargee une fois, gardee 5 minutes.
const previews = new Map();
setInterval(() => {
  for (const [k, v] of previews) if (Date.now() - v.at > 5 * 60e3) previews.delete(k);
}, 60e3).unref();

/** portal : films et series d'un portail Stalker (totaux, categories sans leur nombre de titres). */
function groupsPreview(entries, vodRows, portal) {
  const groups = new Map();
  for (const e of entries) {
    if (e.kind !== 'live') continue;
    const k = store.groupKey(e);
    if (!groups.has(k)) groups.set(k, { key: k, name: e.group || '', channels: 0 });
    groups.get(k).channels++;
  }
  if (portal) return { groups: [...groups.values()], movies: portal.movie.total, series: portal.series.total, movieGroups: portal.movie.groups, seriesGroups: portal.series.groups };
  const movieGroups = vod.categoryCounts(vodRows, 'movie');
  const seriesGroups = vod.categoryCounts(vodRows, 'series');
  const total = (list) => list.reduce((n, g) => n + g.count, 0);
  return { groups: [...groups.values()], movies: total(movieGroups), series: total(seriesGroups), movieGroups, seriesGroups };
}

/** 1re etape de l'ajout : verifie le compte et renvoie ses groupes (token pour l'ajout). */
async function preview(input, { local }) {
  const acc = cleanAccount(input, { local });
  const src = { ...acc, id: 'preview' };
  const data = await download(src, { force: true });
  // Films et series aussi (categories a choisir), gardes pour l'ajout.
  if (src.kind === 'stalker') data.portalVod = await vod.portalPreview(src).catch(() => null);
  else data.vodRows = await vod.rowsOf(src, data.entries).catch(() => []);
  const token = crypto.randomBytes(12).toString('hex');
  previews.set(token, { at: Date.now(), acc, data });
  const live = data.entries.filter((e) => e.kind === 'live');
  return { token, kind: src.kind, account: accountOut(src, data.account), channels: live.length, ...groupsPreview(data.entries, data.vodRows || [], data.portalVod) };
}

/** Ajoute une source (apres l'apercu, ou directement). owner = id du profil pour une source privee. */
async function add(input, { local, owner = null } = {}) {
  const prev = input.token && previews.get(input.token);
  const acc = prev ? prev.acc : cleanAccount(input, { local });
  const data = prev ? prev.data : await download({ ...acc, id: 'new' });
  const s = {
    id: crypto.randomBytes(8).toString('hex'),
    ...acc,
    epgUrls: acc.epgUrls || [],
    useProviderGuide: acc.useProviderGuide !== false,
    owner,
    addedAt: Date.now(),
    options: { ...defaultOptions(), ...cleanOptions(input.options || {}) }
  };
  all().push(s);
  // Source privee : tout de suite sur le profil de son proprietaire.
  if (owner) {
    const p = config.getProfile(owner);
    if (p) install(p, s, input.mode || defaultMode(s));
  }
  config.save();
  apply(s, data);
  if (prev) previews.delete(input.token);
  log(`source ajoutée : ${s.name} (${KIND_NAMES[s.kind]}, ${fetch.redact(addressOf(s))})`);
  return s;
}

function cleanOptions(o) {
  const out = {};
  for (const k of ['live', 'movies', 'series', 'search', 'newEnabled']) if (typeof o[k] === 'boolean') out[k] = o[k];
  for (const k of ['excluded', 'excludedMovies', 'excludedSeries']) if (Array.isArray(o[k])) out[k] = [...new Set(o[k].map(String))].slice(0, 20000);
  if (['provider', 'merged'].includes(o.lineup)) out.lineup = o.lineup;
  if (['fhd', 'best'].includes(o.qualityOrder)) out.qualityOrder = o.qualityOrder;
  return out;
}

/** Enregistre une liste telechargee : chaines rapprochees, etat du compte. */
function apply(s, data) {
  const st = stateOf(s.id);
  // Chaines toujours rapprochees : "Chaines en direct" decoche les masque seulement des apps
  // (les modifications de l'admin restent).
  const live = data.entries.filter((e) => e.kind === 'live');
  const r = store.reconcile(s.id, live, { newEnabled: s.options?.newEnabled !== false, excluded: s.options?.excluded || [] });
  st.error = null;
  st.account = data.account;
  s.account = data.account;
  s.listGuides = data.guides || [];
  s.lastRefresh = Date.now();
  s.lastError = null;
  config.save();
  log(`${s.name} : ${r.channels} chaînes dans ${r.groups} groupes (${r.added} nouvelles, ${r.removed} retirées)`);
  // Guides : association tout de suite (guides deja connus), puis guides telecharges a nouveau.
  epg.mapSource(s);
  refreshGuides(s.id).catch(() => {});
  // Films et series (bibliotheques et source de recherche), en arriere-plan.
  vod.refreshSource(s, data.entries || [], data.vodRows || null).catch((e) => log(`${s.name} : VOD illisible (${e.message})`));
  return r;
}

/** Telecharge les guides d'une source (en arriere-plan apres chaque liste). */
const guideJobs = new Map();
function refreshGuides(id) {
  const s = byId(id);
  if (!s) return Promise.reject(new Error('Source introuvable'));
  if (guideJobs.has(id)) return guideJobs.get(id);
  const release = turns.hold(s.id);
  const job = epg
    .refreshSource(s, all())
    .then(() => config.save())
    .finally(() => {
      guideJobs.delete(id);
      release();
    });
  guideJobs.set(id, job);
  return job;
}

/**
 * Ordre de priorite des guides d'une source (ids, du prefere au secours). Association recalculee
 * tout de suite, puis guides telecharges a nouveau : le guide passe devant garde alors tous les
 * programmes de ses nouvelles chaines (pas seulement les 3 prochaines heures).
 */
function setGuideOrder(id, ids) {
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  const known = epg.guidesOf({ ...s, guideOrder: [] }).map((g) => g.id);
  const order = [...new Set([].concat(ids || []).map(String))].filter((x) => known.includes(x));
  s.guideOrder = [...order, ...known.filter((x) => !order.includes(x))];
  config.save();
  epg.mapSource(s);
  refreshGuides(s.id).catch(() => {});
  return s;
}

/** Telecharge a nouveau une source (une seule fois a la fois). Un echec garde les chaines. */
function refresh(id, { force = false } = {}) {
  const s = byId(id);
  if (!s) return Promise.reject(new Error('Source introuvable'));
  const st = stateOf(s.id);
  if (st.running) return st.running;
  st.running = (async () => {
    try {
      const data = await download(s, { force });
      // Demande par quelqu'un, et le compte repond : il n'est plus mis de cote.
      if (force) accounts.clear(s.id);
      return apply(s, data);
    } catch (e) {
      st.error = e.message;
      s.lastError = e.message;
      // Nouvel essai dans 30 minutes plutot qu'au prochain cycle.
      s.lastRefresh = Date.now() - refreshEvery() + 30 * 60e3;
      config.save();
      log(`${s.name} : téléchargement impossible (${e.message})`);
      throw e;
    } finally {
      st.running = null;
    }
  })();
  return st.running;
}

/** Modifie une source : compte (mot de passe vide = garde), options, guides. */
async function update(id, input, { local }) {
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  const identity = ['server', 'username', 'password', 'url', 'mac', ...BOX_FIELDS];
  const accountFields = [...identity, 'maxConnections', 'name', 'userAgent', 'network', 'useProviderGuide', 'epgUrls'];
  if (accountFields.some((k) => input[k] !== undefined)) {
    const acc = cleanAccount({ ...input, kind: s.kind }, { local, current: s });
    const changed = [...identity, 'userAgent'].some((k) => (acc[k] || '') !== (s[k] || ''));
    // Nouvelle adresse ou nouveau compte : verifie avant d'enregistrer.
    if (changed) await download({ ...s, ...acc }, { force: true });
    // Autre serveur : les secours qui le suivent sont a verifier a nouveau.
    if (changed && acc.server !== s.server) for (const b of s.backups || []) if (!b.server) b.checkedAt = 0;
    if (changed && s.kind === 'stalker') {
      require('./iptv/relay').closeSource(s.id);
      if (identity.some((k) => (acc[k] || '') !== (s[k] || ''))) stalker.forget(s);
      // Autre portail : ses films et series n'ont pas les memes numeros.
      if (acc.server !== s.server) {
        vod.drop(s.id);
        delete s.vodSync;
      }
    }
    Object.assign(s, acc);
  }
  const before = { lineup: s.options?.lineup || 'provider', qualityOrder: s.options?.qualityOrder || 'fhd' };
  if (input.options) s.options = { ...defaultOptions(), ...(s.options || {}), ...cleanOptions(input.options) };
  config.save();
  // Organisation des chaines changee : chaines recalculees, chaines ouvertes fermees (autres cles).
  if (before.lineup !== s.options.lineup || before.qualityOrder !== s.options.qualityOrder) {
    require('./iptv/merge').invalidate(s.id);
    if (before.lineup !== s.options.lineup) require('./iptv/relay').closeSource(s.id);
    log(`source ${s.name} : ${s.options.lineup === 'merged' ? `chaînes regroupées (${s.options.qualityOrder === 'best' ? 'toujours la meilleure qualité' : 'FHD d’abord'})` : 'liste du fournisseur'}`);
  }
  // Portail Stalker : films et series lus des qu'une option en a besoin.
  if (s.kind === 'stalker' && ['movies', 'series', 'search'].some((k) => input.options?.[k] === true)) vod.syncPortal(s);
  // Categories de films ou de series : bibliotheques relues a la prochaine ouverture.
  if (input.options && (input.options.excludedMovies || input.options.excludedSeries)) require('./catalog').invalidate(`${vod.PREFIX}${s.id}|`);
  // Guides changes : association et telechargement.
  if ((input.useProviderGuide !== undefined || input.epgUrls !== undefined) && !identity.some((k) => input[k])) {
    epg.mapSource(s);
    refreshGuides(s.id).catch(() => {});
  }
  if (identity.some((k) => input[k]) || (input.options && Object.keys(input.options).some((k) => !['live', 'movies', 'series', 'search', 'excludedMovies', 'excludedSeries', 'lineup', 'qualityOrder'].includes(k)))) refresh(s.id).catch(() => {});
  return s;
}

function remove(id) {
  const c = config.get();
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  c.iptv = c.iptv.filter((x) => x !== s);
  for (const p of c.profiles) p.iptv = (p.iptv || []).filter((a) => a.lib !== s.id);
  config.save();
  require('./libraryImages').dropFile(s.image);
  store.drop(s.id);
  vod.drop(s.id);
  if (s.kind === 'stalker') {
    for (const b of s.backups || []) stalker.forget(accounts.toAccount(s, b));
    stalker.forget(s);
    epg.dropPortal(s);
  }
  runtime.delete(s.id);
  log(`source retirée : ${s.name}`);
}

/** Attribue une source a un profil (a la fin), ou change son mode s'il l'a deja. */
function install(p, s, mode) {
  if (s.owner && s.owner !== p.id) throw new Error("Cette source est privée : elle n'est utilisable que par son propriétaire");
  if (!config.MODES.includes(mode)) mode = defaultMode(s);
  p.iptv = p.iptv || [];
  const a = p.iptv.find((x) => x.lib === s.id);
  if (a) {
    a.mode = mode;
    return 'updated';
  }
  p.iptv.push({ lib: s.id, enabled: true, mode });
  return 'added';
}

/** Une source vers plusieurs profils (cases a cocher de l'admin). */
function assignToProfiles(id, profileIds, mode) {
  const s = byId(id);
  if (!s) throw new Error('Source introuvable');
  const results = [].concat(profileIds || []).map((pid) => {
    const p = config.getProfile(pid);
    if (!p) return { profileId: pid, ok: false, error: 'Profil introuvable' };
    try {
      return { profileId: p.id, ok: true, action: install(p, s, mode) };
    } catch (e) {
      return { profileId: p.id, ok: false, error: e.message };
    }
  });
  config.save();
  return { applied: results.filter((r) => r.ok).length, results };
}

/** Source d'un profil : activation, mode, ou retrait. */
function setForProfile(p, id, { enabled, mode, remove: drop } = {}) {
  const a = (p.iptv || []).find((x) => x.lib === id);
  if (!a) throw new Error('Source absente de ce profil');
  if (drop) p.iptv = p.iptv.filter((x) => x !== a);
  if (typeof enabled === 'boolean') a.enabled = enabled;
  if (mode !== undefined) {
    if (!config.MODES.includes(mode)) throw new Error('Mode de lecture invalide');
    a.mode = mode;
  }
  config.save();
}

/** Ordre des sources d'un profil : liste complete de leurs ids. */
function orderForProfile(p, idList) {
  const cur = p.iptv || [];
  if (!Array.isArray(idList) || idList.length !== cur.length || !cur.every((a) => idList.includes(a.lib))) throw new Error('Ordre invalide');
  p.iptv = idList.map((id) => cur.find((a) => a.lib === id));
  config.save();
}

/** Sources actives d'un profil, dans son ordre : [{ source, mode }]. */
function activeFor(profile) {
  return (profile?.iptv || [])
    .filter((a) => a.enabled !== false)
    .map((a) => ({ source: byId(a.lib), mode: a.mode }))
    .filter((x) => x.source && (!x.source.owner || x.source.owner === profile.id));
}

/** Ids des sources actives d'un profil qui importent les chaines en direct. */
function liveSourcesFor(profile) {
  return activeFor(profile)
    .filter((x) => x.source.options?.live !== false)
    .map((x) => x.source.id);
}

/**
 * Mode de lecture d'une source pour un profil. Avec des abonnements de secours, jamais "lu a la
 * source" : Stremfin doit voir chaque lecture pour savoir quel abonnement est libre.
 */
function modeFor(profile, sourceId) {
  const s = byId(sourceId);
  const mode = (profile?.iptv || []).find((a) => a.lib === sourceId)?.mode || defaultMode(s);
  return mode === 'none' && accounts.hasBackups(s) ? 'direct' : mode;
}

/**
 * Mode par defaut : celui des addons. Portail Stalker : jamais "lu a la source" sans l'avoir choisi
 * (certains portails refusent leurs liens aux autres appareils, et Stremfin ne peut plus compter les
 * lectures).
 */
function defaultMode(s) {
  const mode = config.get().settings.addonMode;
  return mode === 'none' && s?.kind === 'stalker' ? 'direct' : mode;
}

// Actualisation reguliere : chaque source une fois son delai passe (verifie toutes les 10 min), a son
// tour (iptv/turns.js) : jamais deux comptes en meme temps.
let timer = null;
const queued = new Set();
const isDue = (s) => !s.lastRefresh || Date.now() - s.lastRefresh >= refreshEvery();
async function refreshInTurn(s) {
  if (queued.has(s.id)) return;
  queued.add(s.id);
  const release = await turns.acquire(s.id);
  queued.delete(s.id);
  // Retiree ou deja actualisee a la main pendant l'attente.
  const go = byId(s.id) === s && isDue(s);
  try {
    if (go) await refresh(s.id);
  } catch {
    // Deja note dans l'etat de la source et le journal.
  } finally {
    release(go);
  }
}
function startRefreshing() {
  clearInterval(timer);
  // Redemarrage juste apres une actualisation : la pause entre deux comptes est respectee aussi.
  for (const s of all()) for (const at of [s.lastRefresh, ...(s.backups || []).map((b) => b.checkedAt)]) turns.seed(at || 0);
  const tick = () => {
    for (const s of all()) {
      if (isDue(s)) refreshInTurn(s);
      refreshBackups(s).catch(() => {});
    }
  };
  setTimeout(tick, 90e3).unref();
  setTimeout(() => {
    for (const s of all()) {
      // Catalogue d'un portail pas fini de lire : reprise, a son tour.
      vod.resumePortal(s);
      // Ids TMDB des films et series sans id : recherche en arriere-plan, sans rien demander au
      // fournisseur (reprend ou elle en etait).
      vod.resolveSource(s).catch(() => {});
    }
  }, 120e3).unref();
  timer = setInterval(tick, 10 * 60e3);
  timer.unref();
}

module.exports = {
  KINDS,
  setGuideOrder,
  all,
  byId,
  list,
  summary,
  describe,
  preview,
  add,
  update,
  remove,
  refresh,
  accountFields,
  addBackups,
  updateBackup,
  testBackup,
  removeBackup,
  orderBackups,
  refreshGuides,
  install,
  assignToProfiles,
  setForProfile,
  orderForProfile,
  activeFor,
  liveSourcesFor,
  modeFor,
  startRefreshing,
  stateOf
};
