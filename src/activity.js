// Lectures en cours de tous les profils, quelle que soit l'app (Plex, Emby, Jellyfin) et la source
// (addon, chaine, replay, enregistrement). Sert a limiter le nombre de lectures en meme temps d'un
// profil, et a montrer la TV dans "Lecture en cours" des statistiques.
//
// Un appareil = une lecture : changer de titre ou de chaine remplace la precedente. Une lecture est
// en cours tant que l'app en donne des nouvelles (rapports de lecture) ou recoit de la video. Elle
// n'est jamais coupee : seul un nouvel appareil est refuse quand la limite est atteinte.
const crypto = require('crypto');
const config = require('./config');
const ids = require('./ids');
const clientContext = require('./jellyfin/clientContext');

const TICK = 2000;
const SAMPLES = 30;
const QUIET = 90e3; // sans nouvelles (app fermee sans prevenir) : la place est rendue
const PAUSED = 5 * 60e3; // en pause, ou video deja recue d'avance : les apps se taisent plus longtemps
const JUST_STOPPED = 15e3; // demandes en retard d'une lecture qui vient de s'arreter
const IPTV = { channel: 'channel', replayprog: 'replay', recording: 'recording' };

const lives = new Map(); // "profil|appareil" -> lecture
const stopped = new Map(); // "profil|appareil" -> { uuid, at } : dernier arret
const refusals = new Map(); // derniers refus annonces

function log(...a) {
  console.log(new Date().toISOString(), '[play]', ...a);
}

const keyOf = (v) => `${v.profileId}|${v.device}`;

/** Lectures en meme temps permises a un profil (0 = illimite) : son reglage, sinon celui par defaut. */
function limitOf(profile) {
  return Number(profile?.maxStreams ?? config.get().settings.maxStreams) || 0;
}

/** Spectateur d'une requete Jellyfin / Emby, ou null sans jeton. */
function viewerOf(req, emby) {
  const t = req.tok;
  if (!req.profile || !t) return null;
  return { profileId: req.profile.id, device: t.device_id || t.token, app: emby ? 'Emby' : 'Jellyfin', client: t.client || '', name: t.device || '' };
}

/** Spectateur d'une requete Plex, ou null. */
function plexViewer(req) {
  const x = req.plex || {};
  if (!req.profile || !x.clientId) return null;
  return { profileId: req.profile.id, device: x.clientId, app: 'Plex', client: x.product || 'Plex', name: x.deviceName || x.device || x.product || 'Plex' };
}

/** Meme titre, y compris ses deux versions (tt... / tmdb:...). */
function same(a, b) {
  return a === b || ids.get(a)?.data.twin === b || ids.get(b)?.data.twin === a;
}

function alive(e, now = Date.now()) {
  return now - e.at < (e.paused || e.conns.size ? PAUSED : QUIET);
}

/** Lectures en cours d'un profil sur ses autres appareils. */
function others(viewer) {
  const own = keyOf(viewer);
  return [...lives.values()].filter((e) => e.viewer.profileId === viewer.profileId && e.key !== own && alive(e));
}

/**
 * L'app demande a lire un titre : limite atteinte ({ max, list }) ou null. Un titre relance juste
 * apres son arret compte de nouveau.
 */
function ask(viewer) {
  const hit = full(viewer);
  if (!hit && viewer) stopped.delete(keyOf(viewer));
  return hit;
}

/** Limite atteinte pour cet appareil : { max, list }, ou null si la lecture est permise. */
function full(viewer) {
  if (!viewer) return null;
  const max = limitOf(config.getProfile(viewer.profileId));
  if (!max) return null;
  const mine = lives.get(keyOf(viewer));
  if (mine && alive(mine)) return null;
  const list = others(viewer);
  return list.length >= max ? { max, list } : null;
}

const MESSAGES = {
  fr: ['Limite de lectures atteinte', (n, d) => `Ton profil permet ${n} lecture${n > 1 ? 's' : ''} simultanée${n > 1 ? 's' : ''}. En cours : ${d}.`],
  en: ['Playback limit reached', (n, d) => `Your profile allows ${n} playback${n > 1 ? 's' : ''} at the same time. Now playing: ${d}.`],
  es: ['Límite de reproducciones alcanzado', (n, d) => `Tu perfil permite ${n} ${n > 1 ? 'reproducciones' : 'reproducción'} a la vez. En curso: ${d}.`],
  de: ['Wiedergabelimit erreicht', (n, d) => `Dein Profil erlaubt ${n} gleichzeitige Wiedergabe${n > 1 ? 'n' : ''}. Läuft gerade: ${d}.`],
  it: ['Limite di riproduzioni raggiunto', (n, d) => `Il tuo profilo permette ${n} ${n > 1 ? 'riproduzioni' : 'riproduzione'} contemporaneamente. In corso: ${d}.`]
};

/** Refus : note dans le journal, message dans l'app (WebSocket). Renvoie le texte a afficher. */
function refused(viewer, hit) {
  const [title, text] = MESSAGES[config.get().settings.language] || MESSAGES.fr;
  const plain = (s) => String(s || '').replace(/\+/g, ' ').trim();
  const where = hit.list.map((e) => plain(e.viewer.name) || e.viewer.app).join(', ');
  const body = text(hit.max, where);
  const key = keyOf(viewer);
  const now = Date.now();
  // L'app redemande souvent le meme flux plusieurs fois de suite : un seul message.
  if ((refusals.get(key) || 0) < now - 5000) {
    if (refusals.size > 200) refusals.clear();
    refusals.set(key, now);
    log(`${config.getProfile(viewer.profileId)?.name || '?'} : lecture refusée sur ${plain(viewer.name) || viewer.app}, limite de ${hit.max} atteinte (en cours : ${where})`);
    require('./jellyfin/socket').message(viewer.profileId, viewer.device, title, body);
  }
  return `${title}. ${body}`;
}

/**
 * Nouvelles d'une lecture. opts : res (reponse video en cours d'envoi), report (l'app annonce la
 * lecture elle-meme), paused, position et duration (ms).
 */
function touch(viewer, uuid, { res = null, report = false, paused, position, duration } = {}) {
  if (!viewer || !uuid) return;
  const key = keyOf(viewer);
  const now = Date.now();
  let e = lives.get(key);
  if (!e || !same(e.uuid, uuid)) {
    // Demande en retard : lecture qui vient de s'arreter, ou titre deja remplace sur l'appareil.
    const last = stopped.get(key);
    if (!report && last && same(last.uuid, uuid) && now - last.at < JUST_STOPPED) return;
    e = { id: crypto.createHash('sha1').update(`${key}|${uuid}|${now}`).digest('hex').slice(0, 16), key, viewer, uuid, startedAt: now, at: now, paused: false, position: null, positionAt: 0, duration: 0, conns: new Map(), bytes: 0, transferred: 0, rate: 0, series: [] };
    lives.set(key, e);
  }
  e.at = now;
  e.viewer = viewer;
  if (paused !== undefined) e.paused = paused;
  if (Number.isFinite(position)) {
    e.position = position;
    e.positionAt = now;
  }
  if (duration) e.duration = duration;
  const socket = res?.socket;
  if (socket && !e.conns.has(res)) {
    const c = { socket, seen: socket.bytesWritten };
    e.conns.set(res, c);
    res.on('close', () => {
      if (!e.conns.delete(res)) return;
      count(e, c);
      e.at = Date.now();
    });
  }
}

/** Octets envoyes depuis le dernier passage : la video avance, la lecture est en cours. */
function count(e, c) {
  const n = Math.max(0, c.socket.bytesWritten - c.seen);
  c.seen += n;
  e.bytes += n;
  e.transferred += n;
  return n;
}

/**
 * Debut ou suite d'une lecture : false si le profil a deja toutes ses lectures sur d'autres
 * appareils (rien n'est alors compte). Sans spectateur connu, la lecture est permise.
 */
function enter(viewer, uuid, opts) {
  const hit = full(viewer);
  if (hit) {
    refused(viewer, hit);
    return false;
  }
  touch(viewer, uuid, opts);
  return true;
}

/** Fin annoncee par l'app. Ignoree si l'appareil lit deja autre chose. */
function stop(viewer, uuid) {
  if (!viewer) return;
  const key = keyOf(viewer);
  if (stopped.size > 500) for (const [k, x] of stopped) if (Date.now() - x.at > JUST_STOPPED) stopped.delete(k);
  stopped.set(key, { uuid, at: Date.now() });
  const e = lives.get(key);
  if (e && same(e.uuid, uuid)) lives.delete(key);
}

setInterval(() => {
  const now = Date.now();
  for (const [k, e] of lives) {
    for (const c of e.conns.values()) if (count(e, c)) e.at = now;
    e.rate = Math.round((e.bytes * 8) / (TICK / 1000));
    e.bytes = 0;
    e.series.push(e.rate);
    if (e.series.length > SAMPLES) e.series.shift();
    if (!alive(e, now)) lives.delete(k);
  }
}, TICK).unref();

/** Chaine, replay ou enregistrement en cours, au format du panneau "Lecture en cours". */
function liveItem(e, now) {
  const entry = ids.get(e.uuid);
  const kind = IPTV[entry?.kind];
  if (!kind) return null;
  const store = require('./iptv/store');
  const p = config.getProfile(e.viewer.profileId);
  const channel = kind === 'channel' ? store.channel(e.uuid) : kind === 'replay' ? store.channel(entry.data.chan) : null;
  let title = channel?.name || entry.data.name || '?';
  let program = null;
  let position = null;
  let duration = 0;
  let logo = channel?.logo ? channel.uuid : null;
  if (kind === 'channel') {
    // Avancement du programme en cours ; sans guide, le temps passe sur la chaine.
    const on = channel && require('./iptv/epg').airing(channel);
    program = on?.title || null;
    position = on ? now - on.start : now - e.startedAt;
    duration = on ? on.stop - on.start : 0;
  } else {
    if (kind === 'replay') program = entry.data.name || null;
    else {
      const t = require('./iptv/dvr').timer(entry.data.timer);
      const ch = t && store.channel(t.chan);
      title = ch?.name || t?.name || title;
      program = t ? [t.name, t.episode].filter(Boolean).join(' · ') : null;
      logo = ch?.logo ? ch.uuid : null;
      duration = t ? t.stop - t.start : 0;
    }
    if (kind === 'replay') duration = Math.max(0, (entry.data.stop || 0) - (entry.data.start || 0));
    duration = duration || e.duration;
    position = e.position === null ? null : e.position + (e.paused ? 0 : now - e.positionAt);
    if (duration && position !== null) position = Math.min(duration, position);
  }
  const source = channel && require('./iptvSources').byId(channel.source);
  // Lue a la source par l'app : la video ne passe pas par le serveur, son debit est inconnu.
  const unseen = !e.transferred;
  return {
    id: e.id,
    state: e.paused ? 'paused' : 'playing',
    profileName: p?.name || '?',
    avatarUrl: p?.avatar ? `/Users/${p.id}/Images/Primary?tag=${p.avatarAt}` : null,
    contentId: e.uuid,
    title,
    kind,
    program,
    season: null,
    episode: null,
    metadata: { title, poster: logo ? `/Items/${logo}/Images/Primary` : null, backdrop: null },
    release: null,
    size: 0,
    transcode: require('./transcode/hls').methodOf(e.viewer.profileId, e.viewer.device, e.uuid),
    addonName: source?.name || null,
    addonLogo: null,
    position,
    duration,
    exact: true,
    rate: e.rate,
    transferred: e.transferred,
    series: e.series,
    rateEstimated: false,
    rateUnknown: unseen,
    startedAt: e.startedAt,
    app: e.viewer.app,
    client: e.viewer.client,
    device: e.viewer.name,
    sources: [e.viewer.client || 'Stremfin']
  };
}

/** TV en cours (chaines, replays, enregistrements) pour les profils donnes (tous si refs est vide). */
function iptvNow(refs = null) {
  const now = Date.now();
  return [...lives.values()]
    .filter((e) => alive(e, now) && (!refs || refs.includes(e.viewer.profileId)))
    .map((e) => liveItem(e, now))
    .filter(Boolean);
}

module.exports = { viewerOf, plexViewer, viewer: clientContext.viewer, limitOf, ask, refused, same, touch, enter, stop, iptvNow };
