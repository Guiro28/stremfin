// Alkodiques : catalogue de fichiers AllDebrid deja verifies, tenu par StreamFusion Reborn et lu par
// son API en lecture seule (/api/alko/v1). Option du serveur, desactivee par defaut : sans elle, les
// addons restent la base de Stremfin. Activee, ses versions passent devant celles des addons.
//
// Copie locale (data/alko.db, a part : elle se refait, les sauvegardes ne la contiennent pas) : une
// fiche ne fait aucun appel a StreamFusion ni a AllDebrid. Le lien source d'un fichier (prive) n'est
// jamais garde : il est demande au lancement, puis debride avec la cle AllDebrid de l'admin.
// Ni les cles, ni les liens n'apparaissent dans le journal ou les messages d'erreur.
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');
const background = require('./background');
const fileBase = require('./fileBase');
const { request, readAll } = require('./http');

const FILE = path.join(config.DATA_DIR, 'alko.db');
const CYCLE = 10 * 60e3;
const PAGE = 1000;
const TIMEOUT = 40000;
// Journal de StreamFusion en retard ou inactif : relecture complete, mais pas plus souvent.
const FULL_EVERY = 12 * 3600e3;
const AD_API = 'https://api.alldebrid.com/v4';
// Lien debride reutilise (l'app relit la video par morceaux), puis redemande.
const LINK_TTL = 2 * 3600e3;
// AllDebrid en panne ou cle refusee : les addons prennent le relais sans reessayer a chaque lecture.
const DOWN_TTL = 60e3;

const log = (...a) => console.log(new Date().toISOString(), '[alko]', ...a);
const settings = () => config.get().settings;

// ---- Reglages ------------------------------------------------------------------------------------

const configured = () => !!(settings().alkoUrl && settings().alkoKey);
const proxyReady = () => settings().upstream?.mode !== 'direct' && !!settings().upstream?.url;

/** Chemin de la video. Sans choix de l'admin : le proxy externe s'il est regle, sinon celui des addons. */
function mode() {
  return settings().alkoMode || (proxyReady() ? 'proxy' : settings().addonMode === 'proxy' ? 'direct' : settings().addonMode);
}
/** AllDebrid doit voir la meme adresse IP au debridage et a la lecture. */
const upstream = () => (mode() === 'proxy' ? settings().upstream : undefined);

// ---- Base locale ---------------------------------------------------------------------------------

let store = null;

function open() {
  if (store) return store;
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  const db = new DatabaseSync(FILE);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    CREATE TABLE IF NOT EXISTS files (
      id      TEXT PRIMARY KEY,
      kind    TEXT NOT NULL,
      tmdb    INTEGER NOT NULL,
      season  INTEGER,
      episode INTEGER,
      name    TEXT NOT NULL,
      size    INTEGER,
      tracks  TEXT,
      gen     INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS files_title ON files (tmdb, kind, season, episode);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  store = {
    db,
    put: db.prepare(`INSERT INTO files (id, kind, tmdb, season, episode, name, size, tracks, gen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, tmdb = excluded.tmdb, season = excluded.season, episode = excluded.episode,
        name = excluded.name, size = excluded.size, tracks = excluded.tracks, gen = excluded.gen`),
    del: db.prepare('DELETE FROM files WHERE id = ?'),
    movie: db.prepare("SELECT * FROM files WHERE tmdb = ? AND kind = 'movie'"),
    episode: db.prepare("SELECT * FROM files WHERE tmdb = ? AND kind = 'episode' AND season = ? AND episode = ?"),
    old: db.prepare('SELECT id FROM files WHERE gen <> ? LIMIT 5000'),
    metaGet: db.prepare('SELECT value FROM meta WHERE key = ?'),
    metaPut: db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  };
  return store;
}

function transaction(fn) {
  const { db } = open();
  db.exec('BEGIN');
  try {
    fn();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const EMPTY = { url: '', epoch: null, seq: 0, gen: 0, ready: false, counts: null, fullAt: 0, syncAt: 0 };
let info = null;
function meta() {
  if (!info) {
    const row = open().metaGet.get('state');
    info = { ...EMPTY, ...(row ? JSON.parse(row.value) : {}) };
  }
  return info;
}
function saveMeta(patch) {
  info = { ...meta(), ...patch };
  open().metaPut.run('state', JSON.stringify(info));
}

// ---- Pistes (media_info : sortie de ffprobe) -----------------------------------------------------

const CODEC = { hdmv_pgs_subtitle: 'PGSSUB', dvd_subtitle: 'dvdsub', dvb_subtitle: 'dvbsub' };

/** Pistes au format de src/probe.js, ou null si le fichier n'a pas ete analyse. */
function tracksFrom(mediaInfo) {
  let m = mediaInfo;
  try {
    if (typeof m === 'string') m = JSON.parse(m);
  } catch {
    return null;
  }
  const streams = Array.isArray(m?.streams) ? m.streams : [];
  if (!streams.some((s) => s.codec_type === 'audio') || !streams.some((s) => s.codec_type === 'video')) return null;
  const out = [];
  streams.forEach((s, i) => {
    if (!['video', 'audio', 'subtitle'].includes(s.codec_type)) return;
    // Jaquette jointe au fichier : pas une piste video.
    if (s.codec_type === 'video' && (s.disposition?.attached_pic || /^(mjpeg|png|bmp|gif)$/.test(s.codec_name || ''))) return;
    const t = { index: Number.isInteger(s.index) ? s.index : i, type: s.codec_type, codecId: CODEC[s.codec_name] || s.codec_name || '', language: s.tags?.language || 'und' };
    if (s.tags?.title) t.name = String(s.tags.title).slice(0, 200);
    if (s.disposition?.default) t.default = true;
    if (s.disposition?.forced) t.forced = true;
    if (s.disposition?.hearing_impaired) t.hearingImpaired = true;
    if (s.width) t.width = s.width;
    if (s.height) t.height = s.height;
    if (s.channels) t.channels = s.channels;
    out.push(t);
  });
  return out;
}

const int = (v) => (Number.isInteger(v) ? v : null);

function putAll(elements, gen) {
  const s = open();
  for (const x of elements) {
    if (!x?.playback_id || !Number.isInteger(x.tmdb) || !['movie', 'episode'].includes(x.kind)) continue;
    const tracks = tracksFrom(x.media_info);
    s.put.run(String(x.playback_id), x.kind, x.tmdb, int(x.season), int(x.episode), String(x.filename || ''), Number(x.filesize) || null, tracks ? JSON.stringify(tracks) : null, gen);
  }
}

// ---- API de StreamFusion -------------------------------------------------------------------------

// Messages en francais : ils servent de cle de traduction dans l'admin.
const MESSAGE = {
  key: 'StreamFusion refuse la clé de lecture',
  api: 'API Alkodiques introuvable à cette adresse : StreamFusion trop ancien ou Alkodiques désactivé',
  views: 'StreamFusion n’a pas encore préparé son catalogue Alkodiques',
  redirect: 'Cette adresse renvoie vers une autre page : vérifie le http ou https et la protection par mot de passe',
  unreachable: 'StreamFusion ne répond pas à cette adresse',
  answer: 'Réponse inattendue de StreamFusion',
  empty: 'Connexion réussie, mais le catalogue Alkodiques est vide dans StreamFusion'
};
const failure = (code) => Object.assign(new Error(MESSAGE[code]), { code });

async function call(pathname, { url = settings().alkoUrl, key = settings().alkoKey, body, timeout = TIMEOUT } = {}) {
  let res;
  let text;
  try {
    const payload = body && JSON.stringify(body);
    // Sans suivre les redirections : la cle reste sur l'adresse donnee.
    ({ res } = await request(`${url}/api/alko/v1${pathname}`, {
      method: body ? 'POST' : 'GET',
      maxRedirects: 0,
      timeout,
      signal: AbortSignal.timeout(timeout),
      headers: { accept: 'application/json', 'user-agent': 'Stremfin', 'alko-key': key, ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}) },
      body: payload
    }));
    text = (await readAll(res)).toString('utf8');
  } catch {
    throw failure('unreachable');
  }
  const status = res.statusCode;
  if (status >= 300 && status < 400) throw failure('redirect');
  if (status === 401 || status === 403) throw failure('key');
  if (status === 404) throw failure('api');
  if (status === 410) throw Object.assign(failure('answer'), { code: 'gone' });
  if (status === 503) throw failure('views');
  if (status >= 500) throw failure('unreachable');
  if (status !== 200) throw failure('answer');
  try {
    return JSON.parse(text);
  } catch {
    // Page HTML a la place de l'API (mauvaise adresse, page de connexion).
    throw failure('api');
  }
}

// ---- Synchronisation -----------------------------------------------------------------------------

const progress = { running: false, full: false, done: 0, error: null };
let round = 0; // change avec les reglages : une synchronisation commencee avant s'arrete
class Stopped extends Error {}
const check = (r) => {
  if (r !== round || !settings().alkoEnabled || !configured()) throw new Stopped();
};

// Import par quarts d'UUID, en meme temps : environ 2 min pour 580 000 fichiers.
const EDGES = ['', '40000000-0000-4000-8000-000000000000', '80000000-0000-4000-8000-000000000000', 'c0000000-0000-4000-8000-000000000000'];

async function fullImport(state, r) {
  const gen = meta().gen + 1;
  progress.full = true;
  progress.done = 0;
  const t0 = Date.now();
  log(meta().ready ? 'relecture complète du catalogue' : 'première lecture du catalogue');
  let failed = null;
  await Promise.all(
    EDGES.map(async (from, i) => {
      const to = EDGES[i + 1] || null;
      let after = from;
      while (!failed) {
        const page = await call(`/catalogue?limite=${PAGE}${after ? `&apres=${encodeURIComponent(after)}` : ''}`);
        check(r);
        if (page.etat?.epoque !== state.epoque) throw failure('answer');
        let list = Array.isArray(page.elements) ? page.elements : [];
        const over = to ? list.findIndex((x) => x.playback_id > to) : -1;
        if (over >= 0) list = list.slice(0, over);
        transaction(() => putAll(list, gen));
        progress.done += list.length;
        if (over >= 0 || !page.suivant) return;
        after = page.suivant;
        await background.breathe();
      }
    }).map((p) =>
      p.catch((e) => {
        failed = failed || e;
      })
    )
  );
  if (failed) throw failed;
  check(r);
  // Catalogue lu en entier : les fichiers qui n'y sont plus sont retires, par petits lots.
  if (progress.done) {
    for (;;) {
      const gone = open().old.all(gen);
      if (!gone.length) break;
      transaction(() => gone.forEach((x) => open().del.run(x.id)));
      await background.breathe();
    }
  }
  saveMeta({ url: settings().alkoUrl, epoch: state.epoque, seq: state.last_seq || 0, gen, ready: progress.done > 0, fullAt: Date.now(), counts: count() });
  log(`${progress.done} fichiers lus en ${Math.round((Date.now() - t0) / 1000)} s`);
  if (!progress.done) throw failure('empty');
}

/** Suit le journal : chaque fichier cite est relu ; absent de la reponse, il est retire. */
async function catchUp(r) {
  let changed = 0;
  for (;;) {
    const page = await call(`/modifications?depuis=${meta().seq}&limite=5000`);
    check(r);
    if (page.etat?.epoque !== meta().epoch) throw Object.assign(failure('answer'), { code: 'gone' });
    const list = Array.isArray(page.modifications) ? page.modifications : [];
    const wanted = [...new Set(list.map((m) => m.playback_id))];
    const found = [];
    for (let i = 0; i < wanted.length; i += 1000) {
      const part = await call('/fichiers', { body: { playback_ids: wanted.slice(i, i + 1000) } });
      check(r);
      if (part.etat?.epoque !== meta().epoch || !Array.isArray(part.elements)) throw Object.assign(failure('answer'), { code: 'gone' });
      found.push(...part.elements);
      await background.breathe();
    }
    const upToDate = page.etat.journal_actif && page.etat.journal_seq === page.etat.last_seq;
    const last = list.reduce((n, m) => Math.max(n, m.seq || 0), meta().seq);
    const next = page.suivant || (upToDate ? Math.max(last, page.etat.last_seq) : last);
    const present = new Set(found.map((x) => x.playback_id));
    transaction(() => {
      putAll(found, meta().gen);
      for (const id of wanted) if (!present.has(id)) open().del.run(id);
      saveMeta({ seq: next });
    });
    changed += wanted.length;
    if (!page.suivant) return { changed, upToDate };
  }
}

function count() {
  const { db } = open();
  const n = (sql) => db.prepare(sql).get().n;
  return {
    files: n('SELECT COUNT(*) AS n FROM files'),
    movies: n("SELECT COUNT(DISTINCT tmdb) AS n FROM files WHERE kind = 'movie'"),
    series: n("SELECT COUNT(DISTINCT tmdb) AS n FROM files WHERE kind = 'episode'"),
    episodes: n("SELECT COUNT(*) AS n FROM (SELECT 1 FROM files WHERE kind = 'episode' GROUP BY tmdb, season, episode)")
  };
}

async function cycle() {
  if (progress.running || !settings().alkoEnabled || !configured()) return;
  const r = round;
  Object.assign(progress, { running: true, full: false, done: 0 });
  try {
    // Autre StreamFusion : son catalogue n'a rien a voir avec la copie en place.
    if (meta().url && meta().url !== settings().alkoUrl) clear();
    const state = await call('/etat');
    check(r);
    const m = meta();
    const lost = !m.ready || m.epoch !== state.epoque || (state.purge_seq || 0) > m.seq || (state.last_seq || 0) < m.seq;
    if (lost) await fullImport(state, r);
    else {
      const res = await catchUp(r).catch((e) => {
        if (e.code === 'gone') return null;
        throw e;
      });
      if (!res || (!res.upToDate && Date.now() - m.fullAt > FULL_EVERY)) await fullImport(state, r);
      else if (res.changed) {
        saveMeta({ counts: count() });
        log(`${res.changed} fichier(s) mis à jour`);
      }
    }
    saveMeta({ syncAt: Date.now() });
    progress.error = null;
  } catch (e) {
    if (!(e instanceof Stopped)) {
      if (progress.error !== e.message) log(`synchronisation impossible : ${e.message}`);
      progress.error = e.message;
    }
  } finally {
    Object.assign(progress, { running: false, full: false });
    // Reglages changes pendant la synchronisation : elle repart avec les nouveaux.
    if (r !== round) sync();
  }
}

/** Lance une synchronisation en arriere-plan (sans effet si une autre tourne deja). */
function sync() {
  setImmediate(() => background.run(() => cycle().catch((e) => log(e.message))));
}

function clear() {
  open().db.exec('DELETE FROM files; DELETE FROM meta;');
  // Rend la place au disque (environ 500 Mo pour un catalogue complet).
  try {
    open().db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE);');
  } catch (e) {
    log(`place non rendue au disque : ${e.message}`);
  }
  info = null;
}

function start() {
  sync();
  setInterval(sync, CYCLE).unref();
}

// ---- Versions d'un titre -------------------------------------------------------------------------

/** L'option est-elle utilisable ? (activee, cles presentes, catalogue deja lu une fois) */
function active() {
  return !!(settings().alkoEnabled && configured() && settings().alkoDebridKey && meta().ready);
}

/** Change quand les versions proposees peuvent changer (cle des recherches gardees en memoire). */
const stamp = () => (active() ? `alko:${mode()}:${meta().gen}` : '');

/**
 * Fichiers d'un film (tmdb) ou d'un episode (tmdb de la serie, saison, episode). Pistes absentes du
 * catalogue : celles que Stremfin a lues lui-meme dans le fichier (fileBase).
 */
function files(kind, tmdb, season, episode) {
  if (!active() || !Number.isInteger(tmdb)) return [];
  const rows = kind === 'movie' ? open().movie.all(tmdb) : open().episode.all(tmdb, season, episode);
  return rows
    .map((r) => {
      const file = fileBase.alkoKey(r);
      return { id: r.id, file, name: r.name, size: r.size || undefined, tracks: r.tracks ? JSON.parse(r.tracks) : fileBase.get(file)?.tracks || null };
    })
    // Fichiers aux pistes connues d'abord (fiche complete tout de suite), puis les plus gros.
    .sort((a, b) => !!b.tracks - !!a.tracks || (b.size || 0) - (a.size || 0));
}

// ---- Liens AllDebrid -----------------------------------------------------------------------------

const AD_MESSAGE = {
  key: 'AllDebrid refuse la clé API',
  ip: 'AllDebrid refuse l’adresse IP du serveur : règle un proxy externe et choisis-le ici',
  premium: 'Ce compte AllDebrid n’a pas d’abonnement actif',
  unreachable: 'AllDebrid ne répond pas',
  file: 'AllDebrid ne donne plus ce fichier'
};
const adFailure = (code) => Object.assign(new Error(AD_MESSAGE[code]), { code, alldebrid: true });

function adCode(code) {
  if (/^AUTH_BLOCKED|^NO_SERVER$/.test(code)) return 'ip';
  if (/^AUTH_/.test(code)) return 'key';
  if (/PREMIUM|FREE_TRIAL/.test(code)) return 'premium';
  if (/MAINTENANCE/.test(code)) return 'unreachable';
  return 'file';
}

async function alldebrid(pathname, { key = settings().alkoDebridKey, form, via = upstream() } = {}) {
  let data;
  try {
    const body = form && new URLSearchParams(form).toString();
    const { res } = await request(AD_API + pathname, {
      method: form ? 'POST' : 'GET',
      upstream: via,
      maxRedirects: 0,
      timeout: 12000,
      signal: AbortSignal.timeout(15000),
      headers: { accept: 'application/json', 'user-agent': 'Stremfin', authorization: `Bearer ${key}`, ...(body ? { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) } : {}) },
      body
    });
    data = JSON.parse((await readAll(res)).toString('utf8'));
  } catch {
    throw adFailure('unreachable');
  }
  if (data?.status !== 'success') throw adFailure(adCode(String(data?.error?.code || '')));
  return data.data || {};
}

const links = new Map(); // fichier + chemin -> { url, at }
const asking = new Map();
let downUntil = 0;
const down = () => Date.now() < downUntil;
// Panne vue par le travail de fond (complete.js) : il s'arrete, sans ecarter Alkodiques des lectures.
let troubleAt = 0;
const calm = () => !down() && Date.now() - troubleAt > 10 * 60e3;
const linkKey = (id) => `${id}|${mode()}`;

/** Lien de lecture d'un fichier : lien source relu chez StreamFusion, puis debride. Garde en memoire seulement. */
function link(id) {
  const k = linkKey(id);
  const hit = links.get(k);
  if (hit && Date.now() - hit.at < LINK_TTL) return Promise.resolve(hit.url);
  if (asking.has(k)) return asking.get(k);
  const job = (async () => {
    try {
      const j = await call('/fichiers', { body: { playback_ids: [id] }, timeout: 12000 });
      const el = (j.elements || []).find((x) => x.playback_id === id);
      let src = null;
      try {
        src = new URL(el?.source_url);
      } catch {}
      // Seulement un lien de fichier AllDebrid, sur son adresse exacte.
      if (src?.protocol !== 'https:' || src.host !== 'alldebrid.com' || !/^\/f\/[^/]+$/.test(src.pathname)) throw adFailure('file');
      const d = await alldebrid('/link/unlock', { form: { link: src.toString() } });
      if (!/^https:\/\//i.test(d.link || '')) throw adFailure('file');
      links.set(k, { url: d.link, at: Date.now() });
      if (links.size > 500) links.delete(links.keys().next().value);
      return d.link;
    } catch (e) {
      // Fichier retire : lui seul. Autre panne : toutes les versions Alkodiques sont ecartees un moment.
      if (e.code !== 'file') {
        if (background.active()) troubleAt = Date.now();
        else downUntil = Date.now() + DOWN_TTL;
      }
      log(`lien indisponible : ${e.message}`);
      throw e;
    } finally {
      asking.delete(k);
    }
  })();
  asking.set(k, job);
  return job;
}

/** Lien refuse par AllDebrid (expire) : le suivant sera redemande. */
const forget = (id) => links.delete(linkKey(id));

// ---- Admin ---------------------------------------------------------------------------------------

const mask = (v) => (v ? '••••••••' + v.slice(-4) : '');

function view() {
  const s = settings();
  const m = s.alkoUrl || meta().ready ? meta() : EMPTY;
  return {
    enabled: s.alkoEnabled,
    url: s.alkoUrl,
    key: mask(s.alkoKey),
    debridKey: mask(s.alkoDebridKey),
    mode: s.alkoMode,
    autoMode: proxyReady() ? 'proxy' : mode(),
    proxyReady: proxyReady(),
    active: active(),
    ready: m.ready,
    counts: m.counts,
    found: fileBase.counts(),
    syncAt: m.syncAt,
    sync: { running: progress.running, full: progress.full, done: progress.done, error: progress.error }
  };
}

/** Etat court, pour le tableau de bord. */
function summary() {
  const s = settings();
  if (!s.alkoEnabled) return { enabled: false };
  const m = meta();
  return { enabled: true, active: active(), files: m.counts?.files || 0, syncAt: m.syncAt, importing: progress.running && progress.full, done: progress.done, error: progress.error };
}

const bad = (message) => Object.assign(new Error(message), { status: 400 });

/** Adresse de base : le chemin de l'admin ou de l'API colle avec est retire. */
function cleanUrl(v) {
  const text = String(v || '').trim();
  if (!text) return '';
  let u;
  try {
    u = new URL(text);
  } catch {
    throw bad('Adresse de StreamFusion invalide');
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw bad('Adresse de StreamFusion invalide');
  return u.origin + u.pathname.replace(/\/(admin|api)(\/.*)?$/, '').replace(/\/+$/, '');
}

/** Valeur masquee renvoyee telle quelle : la cle en place. */
const keyOf = (v, current) => {
  const text = String(v ?? '').trim();
  return text.startsWith('•') ? current : text;
};

function wanted(body = {}) {
  const s = settings();
  const w = { alkoUrl: cleanUrl(body.url ?? s.alkoUrl), alkoKey: keyOf(body.key ?? '•', s.alkoKey), alkoDebridKey: keyOf(body.debridKey ?? '•', s.alkoDebridKey), alkoMode: ['none', 'direct', 'proxy'].includes(body.mode ?? s.alkoMode) ? body.mode ?? s.alkoMode : '' };
  if ([w.alkoKey, w.alkoDebridKey].some((k) => /[\s\u0000-\u001f]|[^\x20-\x7e]/.test(k) || k.length > 500)) throw bad('Clé invalide : recopie-la sans espace ni retour à la ligne');
  return w;
}

function save(body) {
  const s = settings();
  const patch = { ...wanted(body), alkoEnabled: body.enabled === undefined ? s.alkoEnabled : !!body.enabled };
  if (patch.alkoEnabled && !(patch.alkoUrl && patch.alkoKey && patch.alkoDebridKey)) throw bad('Remplis l’adresse et les deux clés avant d’activer Alkodiques');
  const source = patch.alkoUrl !== s.alkoUrl || patch.alkoKey !== s.alkoKey || patch.alkoEnabled !== s.alkoEnabled;
  const debrid = patch.alkoDebridKey !== s.alkoDebridKey || patch.alkoMode !== s.alkoMode;
  config.updateSettings(patch);
  if (debrid || source) {
    links.clear();
    downUntil = 0;
  }
  if (source) {
    round++;
    progress.error = null;
    if (patch.alkoEnabled) sync();
  }
  return view();
}

/** Oublie la connexion et la copie du catalogue. */
function reset() {
  config.updateSettings({ alkoEnabled: false, alkoUrl: '', alkoKey: '', alkoDebridKey: '', alkoMode: '' });
  round++;
  links.clear();
  progress.error = null;
  clear();
  return view();
}

/** Bouton "Tester" : StreamFusion puis AllDebrid, avec les valeurs du formulaire (pas encore enregistrees). */
async function test(body) {
  const w = wanted(body);
  const via = (w.alkoMode || (proxyReady() ? 'proxy' : '')) === 'proxy' ? settings().upstream : undefined;
  const run = async (missing, message, fn) => {
    if (missing) return { ok: false, message };
    try {
      return { ok: true, message: await fn() };
    } catch (e) {
      return { ok: false, message: e.message };
    }
  };
  const [streamfusion, debrid] = await Promise.all([
    run(!w.alkoUrl || !w.alkoKey, 'Adresse ou clé de lecture manquante', async () => {
      const at = { url: w.alkoUrl, key: w.alkoKey, timeout: 15000 };
      await call('/etat', at);
      const j = await call('/catalogue?limite=1', at);
      if (!j.elements?.length) throw failure('empty');
      return 'Connexion réussie, le catalogue répond';
    }),
    run(!w.alkoDebridKey, 'Clé AllDebrid manquante', async () => {
      const { user } = await alldebrid('/user', { key: w.alkoDebridKey, via });
      if (!user?.isPremium) throw adFailure('premium');
      return via ? 'Clé acceptée, abonnement actif (vérifié à travers le proxy externe)' : 'Clé acceptée, abonnement actif';
    })
  ]);
  return { streamfusion, debrid };
}

module.exports = { tracksOf: tracksFrom, start, sync, active, stamp, mode, upstream, files, link, forget, down, calm, view, summary, save, reset, test, _test: { tracksFrom, cleanUrl, cycle, open, meta } };
