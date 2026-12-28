// Enregistrements (DVR) des chaines IPTV, sur le modele de Jellyfin et de Polyfin :
//   - programmations (timers) : un programme du guide, avec marges avant et apres ; series
//     (series timers) : tous les programmes a venir de meme titre sur la chaine (ou sur toutes) ;
//   - enregistrement : FFmpeg copie le flux de la chaine (sans conversion) dans un fichier .ts,
//     en lisant la connexion partagee de la chaine (un spectateur de la meme chaine ne prend pas
//     une 2e connexion). Une connexion du compte est prise ; une chaine en cours d'enregistrement
//     n'est jamais fermee pour en ouvrir une autre ;
//   - fichiers dans <data>/recordings (ou le dossier des reglages), lus par les apps comme une video.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { db } = require('../db');
const config = require('../config');
const store = require('./store');
const epg = require('./epg');

function log(...args) {
  console.log(new Date().toISOString(), '[dvr]', ...args);
}

db.exec(`
  CREATE TABLE IF NOT EXISTS dvr_timers (
    id            TEXT PRIMARY KEY,
    profile       TEXT NOT NULL,
    chan          TEXT NOT NULL,
    program_start INTEGER,
    start         INTEGER NOT NULL,
    stop          INTEGER NOT NULL,
    pre           INTEGER NOT NULL DEFAULT 0,
    post          INTEGER NOT NULL DEFAULT 0,
    name          TEXT NOT NULL,
    episode       TEXT,
    overview      TEXT,
    image         TEXT,
    series_timer  TEXT,
    status        TEXT NOT NULL DEFAULT 'scheduled',
    file          TEXT,
    size          INTEGER,
    error         TEXT,
    created       INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS dvr_timers_profile ON dvr_timers (profile, start);
  CREATE UNIQUE INDEX IF NOT EXISTS dvr_timers_prog ON dvr_timers (profile, chan, program_start);
  CREATE TABLE IF NOT EXISTS dvr_series (
    id          TEXT PRIMARY KEY,
    profile     TEXT NOT NULL,
    chan        TEXT NOT NULL,
    title       TEXT NOT NULL,
    any_channel INTEGER NOT NULL DEFAULT 0,
    pre         INTEGER NOT NULL DEFAULT 0,
    post        INTEGER NOT NULL DEFAULT 0,
    image       TEXT,
    created     INTEGER NOT NULL
  );
`);
// Reglages d'une serie (JSON), ajoutes apres coup.
if (!db.prepare('PRAGMA table_info(dvr_series)').all().some((c) => c.name === 'options')) db.exec('ALTER TABLE dvr_series ADD COLUMN options TEXT');
// Film ou emission, d'apres les categories du guide (vide : programmation d'avant cette colonne).
if (!db.prepare('PRAGMA table_info(dvr_timers)').all().some((c) => c.name === 'movie')) db.exec('ALTER TABLE dvr_timers ADD COLUMN movie INTEGER');

const q = {
  timer: db.prepare('SELECT * FROM dvr_timers WHERE id = ?'),
  timers: db.prepare('SELECT * FROM dvr_timers WHERE profile = ? ORDER BY start'),
  allTimers: db.prepare('SELECT * FROM dvr_timers ORDER BY start DESC'),
  due: db.prepare("SELECT * FROM dvr_timers WHERE status = 'scheduled' AND start - pre <= ? AND stop + post > ?"),
  missed: db.prepare("UPDATE dvr_timers SET status = 'failed', error = ? WHERE status = 'scheduled' AND stop + post <= ?"),
  byProg: db.prepare('SELECT * FROM dvr_timers WHERE profile = ? AND chan = ? AND program_start = ?'),
  put: db.prepare(`INSERT OR IGNORE INTO dvr_timers (id, profile, chan, program_start, start, stop, pre, post, name, episode, overview, image, series_timer, status, created, movie)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`),
  setStatus: db.prepare('UPDATE dvr_timers SET status = ?, error = ?, file = COALESCE(?, file), size = COALESCE(?, size) WHERE id = ?'),
  setPadding: db.prepare('UPDATE dvr_timers SET pre = ?, post = ? WHERE id = ?'),
  del: db.prepare('DELETE FROM dvr_timers WHERE id = ?'),
  hide: db.prepare("UPDATE dvr_timers SET status = 'cancelled', error = NULL, file = NULL, size = NULL, series_timer = ? WHERE id = ?"),
  cancelled: db.prepare("SELECT * FROM dvr_timers WHERE status = 'cancelled'"),
  series: db.prepare('SELECT * FROM dvr_series WHERE profile = ? ORDER BY created'),
  allSeries: db.prepare('SELECT * FROM dvr_series'),
  oneSeries: db.prepare('SELECT * FROM dvr_series WHERE id = ?'),
  putSeries: db.prepare('INSERT INTO dvr_series (id, profile, chan, title, any_channel, pre, post, image, created, options) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
  setSeries: db.prepare('UPDATE dvr_series SET any_channel = ?, pre = ?, post = ?, options = ? WHERE id = ?'),
  seriesTimers: db.prepare('SELECT * FROM dvr_timers WHERE series_timer = ? ORDER BY start'),
  delSeries: db.prepare('DELETE FROM dvr_series WHERE id = ?'),
  dropSeriesTimers: db.prepare("DELETE FROM dvr_timers WHERE series_timer = ? AND status IN ('scheduled', 'cancelled') AND file IS NULL")
};

const settings = () => config.get().settings;
const newId = () => crypto.randomBytes(16).toString('hex');

/** Dossier des enregistrements (reglage, sinon <data>/recordings). */
function folder() {
  return settings().recordingsPath || path.join(config.DATA_DIR, 'recordings');
}

function padding() {
  const s = settings();
  return { pre: Math.max(0, Number(s.recordingPrePadding ?? 2)) * 60e3, post: Math.max(0, Number(s.recordingPostPadding ?? 5)) * 60e3 };
}

// ---- Programmations ---------------------------------------------------------------------

/** Previent les apps ouvertes du profil. */
function announce(type, t, start) {
  const programId = start ? require('../jellyfin/livetv').programUuid(t.chan, start) : undefined;
  require('../jellyfin/socket').timerChanged(t.profile, type, t.id, programId);
  require('../plex/notify').timerChanged(t.profile, type, t.id);
}

/** Film (true) ou emission (false) ? Anciennes programmations : sans titre d'episode, un film. */
const isMovie = (t) => (t.movie == null ? !t.episode : !!t.movie);

/** Essai rate qui n'a rien laisse sur le disque : l'emission peut etre programmee de nouveau. */
function lost(t) {
  return t.status === 'failed' && !(t.file && fs.statSync(t.file, { throwIfNoEntry: false })?.size);
}

/** Droit d'enregistrer, donne par l'admin dans la fiche du profil. */
const allowed = (profile) => !!profile?.allowRecording;

function assertAllowed(profile) {
  if (!allowed(profile)) throw Object.assign(new Error("Ce profil n'a pas le droit d'enregistrer la TV en direct"), { status: 403 });
}

/** Programme une emission (chaine, programme du guide). Renvoie la programmation. */
function schedule(profile, ch, p, { pre, post, series } = {}) {
  assertAllowed(profile);
  const pad = padding();
  const known = q.byProg.get(profile.id, ch.uuid, p.start);
  if (known) {
    if (known.status === 'cancelled') q.del.run(known.id);
    else if (!series && lost(known)) {
      removeRecording(known.id);
      q.del.run(known.id);
    } else return known;
  }
  const id = newId();
  const episode = p.subtitle || null;
  q.put.run(id, profile.id, ch.uuid, p.start, p.start, p.stop, pre ?? pad.pre, post ?? pad.post, p.title, episode, p.descr || null, p.icon || ch.logo || null, series || null, Date.now(), require('../jellyfin/livetv').flagsOf(p).IsMovie ? 1 : 0);
  log(`${profile.name} : « ${p.title} » programmé sur ${ch.name} (${new Date(p.start).toISOString().slice(0, 16)})`);
  const t = q.timer.get(id);
  // Series : une seule annonce pour toutes ses emissions (addSeries).
  if (!series) announce('TimerCreated', t, t.program_start);
  return t;
}

function timersOf(profile) {
  return q.timers.all(profile.id);
}
function timer(id) {
  return q.timer.get(String(id || '').replace(/-/g, '').toLowerCase());
}

/**
 * Oublie une programmation. A venir et voulue par une serie : gardee, annulee et cachee, jusqu'a l'heure
 * de l'emission (voir purge), sinon la serie la programmerait de nouveau.
 */
function forget(t) {
  const series = t.program_start > Date.now() && (oneSeries(t.series_timer) || seriesFor({ id: t.profile }, t.chan, t.name));
  if (series) q.hide.run(series.id, t.id);
  else q.del.run(t.id);
}

/** Retire les programmations annulees qui ne servent plus. */
function purge() {
  for (const t of q.cancelled.all()) {
    if (t.file && !sizeOf(t.file)) removeFile(t.file);
    forget(t);
  }
}

/** Annule une programmation : elle disparait. En cours : l'enregistrement s'arrete, ce qui est fait reste. */
function cancel(id) {
  const t = timer(id);
  if (!t) return false;
  const job = jobs.get(t.id);
  if (job) job.stop('annulé');
  if (t.status === 'scheduled') forget(t);
  if (['scheduled', 'recording'].includes(t.status)) announce('TimerCancelled', t, t.program_start);
  return true;
}

function setPadding(id, pre, post) {
  const t = timer(id);
  if (t) q.setPadding.run(Math.max(0, pre ?? t.pre), Math.max(0, post ?? t.post), t.id);
}

const sizeOf = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size || 0;

/** Efface le fichier d'un enregistrement, et le dossier de son titre s'il est vide. false : fichier retenu. */
function removeFile(file) {
  try {
    fs.unlinkSync(file);
  } catch (e) {
    if (e.code !== 'ENOENT') {
      log(`fichier impossible à supprimer (${e.code}) : ${file}`);
      return false;
    }
  }
  try {
    if (path.resolve(path.dirname(file)) !== path.resolve(folder())) fs.rmdirSync(path.dirname(file));
  } catch {}
  return true;
}

/** Supprime un enregistrement (son fichier aussi). false : inconnu, ou fichier retenu par un autre programme. */
function removeRecording(id) {
  const t = timer(id);
  if (!t) return false;
  const job = jobs.get(t.id);
  // Encore en cours : le fichier n'est effacable (Windows) qu'une fois FFmpeg arrete (voir start).
  if (job) job.removed = true;
  else if (t.file && !removeFile(t.file)) return false;
  cancel(t.id);
  forget(t);
  log(`enregistrement supprimé : ${t.name}`);
  return true;
}

/** Supprime tous les enregistrements termines ou echoues, fichiers compris : { removed, failed }. */
function removeAll() {
  const list = q.allTimers.all().filter((t) => ['done', 'failed'].includes(t.status));
  const removed = list.filter((t) => removeRecording(t.id)).length;
  return { removed, failed: list.length - removed };
}

// ---- Series --------------------------------------------------------------------------------

function seriesOf(profile) {
  return q.series.all(profile.id);
}
function oneSeries(id) {
  return q.oneSeries.get(String(id || '').replace(/-/g, '').toLowerCase());
}

/** Reglages d'une serie (choisis dans l'app), avec leurs valeurs par defaut. */
function optionsOf(s) {
  let o = {};
  try {
    o = JSON.parse(s.options || '{}') || {};
  } catch {}
  return { newOnly: false, anyTime: true, at: null, days: [], channels: [s.chan], keep: 0, max: 0, skipOwned: false, ...o };
}

const wanted = (s) => (s.any_channel ? null : optionsOf(s).channels);

/** Serie deja programmee par le profil pour ce titre sur cette chaine, ou null. */
function seriesFor(profile, chan, title) {
  const t = String(title || '').toLowerCase();
  return q.series.all(profile.id).find((s) => s.title.toLowerCase() === t && (!wanted(s) || wanted(s).includes(chan))) || null;
}

function addSeries(profile, ch, p, { anyChannel = false, pre, post, options = {} } = {}) {
  assertAllowed(profile);
  const known = seriesFor(profile, ch.uuid, p.title);
  if (known) return known;
  const pad = padding();
  const id = newId();
  q.putSeries.run(id, profile.id, ch.uuid, p.title, anyChannel ? 1 : 0, pre ?? pad.pre, post ?? pad.post, p.icon || ch.logo || null, Date.now(), JSON.stringify({ at: p.start, ...options }));
  log(`${profile.name} : série « ${p.title} » programmée${anyChannel ? ' (toutes les chaînes)' : ` sur ${ch.name}`}`);
  planSeries(id, true);
  announce('SeriesTimerCreated', q.oneSeries.get(id), p.start);
  return q.oneSeries.get(id);
}

/** Change les reglages d'une serie : ses emissions a venir suivent (retirees, ajoutees, marges). */
function updateSeries(id, { anyChannel, pre, post, options = {} } = {}) {
  const s = oneSeries(id);
  if (!s) return false;
  const merged = { ...optionsOf(s), ...options };
  const any = anyChannel === undefined ? s.any_channel : anyChannel ? 1 : 0;
  q.setSeries.run(any, Math.max(0, pre ?? s.pre), Math.max(0, post ?? s.post), JSON.stringify(merged), s.id);
  const now = q.oneSeries.get(s.id);
  for (const t of q.seriesTimers.all(s.id)) {
    if (t.status !== 'scheduled') continue;
    const ch = store.channel(t.chan);
    const p = ch?.epg_guide ? epg.programAt(ch.epg_guide, ch.epg_channel, t.program_start) : null;
    if ((wanted(now) && !wanted(now).includes(t.chan)) || (p && !fits(now, p))) q.del.run(t.id);
    else q.setPadding.run(now.pre, now.post, t.id);
  }
  planSeries(s.id);
  log(`série « ${s.title} » : réglages changés`);
  return true;
}

function removeSeries(id) {
  const s = oneSeries(id);
  if (!s) return false;
  q.dropSeriesTimers.run(s.id);
  q.delSeries.run(s.id);
  announce('SeriesTimerCancelled', s);
  return true;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const minutesOf = (ms) => new Date(ms).getHours() * 60 + new Date(ms).getMinutes();

/** Cette diffusion correspond-elle aux reglages de la serie ? */
function fits(s, p) {
  const o = optionsOf(s);
  if (o.newOnly && p.rerun) return false;
  if (o.days.length && !o.days.includes(DAYS[new Date(p.start).getDay()])) return false;
  if (!o.anyTime && o.at) {
    // Meme heure a 10 minutes pres (comme Jellyfin), minuit compris.
    const gap = Math.abs(minutesOf(p.start) - minutesOf(o.at));
    if (Math.min(gap, 1440 - gap) > 10) return false;
  }
  if (o.skipOwned && p.subtitle) {
    // Meme episode deja enregistre, ou programme sur une diffusion precedente.
    const same = (t) => t.episode === p.subtitle && t.program_start !== p.start && (['done', 'recording'].includes(t.status) || (t.status === 'scheduled' && t.program_start < p.start));
    if (q.seriesTimers.all(s.id).some(same)) return false;
  }
  return true;
}

/** Programme les prochaines diffusions des series (3 jours a venir), ou d'une seule (only). */
function planSeries(only = null, revive = false) {
  const now = Date.now();
  const sources = require('../iptvSources');
  for (const s of only ? [q.oneSeries.get(only)] : q.allSeries.all()) {
    const profile = config.getProfile(s.profile);
    if (!allowed(profile)) continue;
    const live = sources.liveSourcesFor(profile);
    const channels = s.any_channel ? store.visible(live, { limit: 20000 }).items.filter((r) => r.epg_guide) : wanted(s).map((c) => store.channel(c)).filter((r) => r && live.includes(r.source));
    const title = s.title.toLowerCase();
    for (const ch of channels) {
      for (const p of epg.programs(ch, now, now + 3 * 864e5)) {
        if (p.title.toLowerCase() !== title || p.start < now || !fits(s, p)) continue;
        // Emission annulee a la main : elle le reste, sauf si la serie vient d'etre programmee.
        if (!revive && q.byProg.get(profile.id, ch.uuid, p.start)?.status === 'cancelled') continue;
        schedule(profile, ch, p, { pre: s.pre, post: s.post, series: s.id });
      }
    }
  }
}

/** Serie limitee a ses derniers enregistrements : les plus anciens sont supprimes. */
function trimSeries(id) {
  const s = id && q.oneSeries.get(id);
  const keep = s ? optionsOf(s).keep : 0;
  if (!keep) return;
  const done = q.seriesTimers.all(s.id).filter((t) => t.status === 'done' && t.file);
  for (const t of done.sort((x, y) => y.start - x.start).slice(keep)) removeRecording(t.id);
}

// ---- Enregistrement -------------------------------------------------------------------------

const jobs = new Map();
const PORT = Number(process.env.PORT) || 8096;

function safe(s) {
  return String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Enregistrement';
}

function fileFor(t) {
  const d = new Date(t.start);
  const z = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}h${z(d.getMinutes())}`;
  const dir = path.join(folder(), safe(t.name));
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${safe(t.name)}${t.episode ? ' - ' + safe(t.episode) : ''} ${stamp}.ts`);
}

function start(t) {
  const ffmpeg = require('../transcode/ffmpeg').status();
  const profile = config.getProfile(t.profile);
  const ch = store.channel(t.chan);
  const sources = require('../iptvSources');
  if (!ffmpeg.path) return q.setStatus.run('failed', 'FFmpeg introuvable', null, null, t.id);
  if (!profile || !ch || !sources.liveSourcesFor(profile).includes(ch.source)) return q.setStatus.run('failed', 'Chaîne indisponible', null, null, t.id);
  // Droit retire depuis la programmation : rien n'est enregistre.
  if (!allowed(profile)) return q.setStatus.run('failed', "Ce profil n'a plus le droit d'enregistrer", null, null, t.id);
  const max = Math.max(1, Number(settings().recordingMaxConcurrent) || 2);
  if (jobs.size >= max) return; // reessaye au prochain passage
  let mode = sources.modeFor(profile, ch.source);
  if (mode === 'none') mode = 'direct';
  const relay = require('./relay');
  const sess = relay.newSession({ channel: ch.uuid, source: ch.source, profileId: profile.id, mode, name: ch.name });
  const isHls = /\.m3u8(\?|$)/i.test(ch.url);
  const input = `http://127.0.0.1:${PORT}/Videos/${ch.uuid}/live/${isHls ? 'index.m3u8' : 'stream.ts'}?ls=${sess}&relay=1&rec=1`;
  const file = fileFor(t);
  const serie = t.series_timer && q.oneSeries.get(t.series_timer);
  const limit = (serie && optionsOf(serie).max) || Infinity;
  const remain = Math.min(limit, Math.max(10, Math.round((t.stop + t.post - Date.now()) / 1000)));
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-fflags', '+genpts+discardcorrupt', '-i', input, '-map', '0:v?', '-map', '0:a?', '-c', 'copy', '-t', String(remain), '-f', 'mpegts', '-y', file];
  const proc = spawn(ffmpeg.path, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  proc.stderr.on('data', (c) => (err = (err + c).slice(-1500)));
  const job = {
    id: t.id,
    proc,
    stop(why) {
      job.why = why;
      try {
        proc.kill('SIGINT');
      } catch {}
      setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {}
      }, 5000).unref();
    }
  };
  jobs.set(t.id, job);
  q.setStatus.run('recording', null, file, 0, t.id);
  log(`« ${t.name} » : enregistrement commencé (${ch.name}, ${Math.round(remain / 60)} min)`);
  proc.on('exit', (code) => {
    jobs.delete(t.id);
    const size = sizeOf(file);
    const cancelled = job.why === 'annulé';
    if (job.removed || (cancelled && !size)) {
      removeFile(file);
      if (!job.removed) forget(t);
      return;
    }
    const ok = size > 100 * 1024 && (code === 0 || job.why || Date.now() >= t.stop);
    q.setStatus.run(cancelled || ok ? 'done' : 'failed', ok || cancelled ? null : (err.trim().split('\n').pop() || `FFmpeg arrêté (code ${code})`).slice(0, 300), file, size, t.id);
    log(`« ${t.name} » : enregistrement ${ok ? 'terminé' : cancelled ? 'arrêté' : 'échoué'} (${Math.round(size / 1e6)} Mo)`);
    if (ok) trimSeries(t.series_timer);
  });
}

function tick() {
  const now = Date.now();
  q.missed.run('Programme passé sans enregistrement (serveur arrêté ?)', now);
  for (const t of q.due.all(now, now)) if (!jobs.has(t.id)) start(t);
}

let timers = [];
function startScheduler() {
  for (const x of timers) clearInterval(x);
  // Enregistrements coupes par un arret du serveur : termines avec ce qu'ils ont.
  db.prepare("UPDATE dvr_timers SET status = 'done' WHERE status = 'recording' AND file IS NOT NULL").run();
  purge();
  timers = [setInterval(tick, 10e3), setInterval(() => planSeries(), 10 * 60e3), setInterval(purge, 10 * 60e3)];
  timers.forEach((x) => x.unref());
  setTimeout(() => planSeries(), 60e3).unref();
}

// Stremfin s'arrete : les enregistrements aussi (les fichiers restent lisibles).
process.on('exit', () => {
  for (const j of jobs.values()) {
    try {
      j.proc.kill('SIGKILL');
    } catch {}
  }
});

function isRecording(id) {
  return jobs.has(id);
}

/** Etat pour l'admin : programmations de tous les profils (sauf les annulees) et place utilisee. */
function overview() {
  const all = q.allTimers.all().filter((t) => t.status !== 'cancelled');
  const used = all.reduce((n, t) => n + (t.size || 0), 0);
  return { timers: all, series: q.allSeries.all(), used, folder: folder() };
}

module.exports = { isMovie, schedule, timersOf, timer, cancel, setPadding, removeRecording, removeAll, seriesOf, oneSeries, optionsOf, seriesFor, addSeries, updateSeries, removeSeries, planSeries, startScheduler, isRecording, overview, folder, padding };
