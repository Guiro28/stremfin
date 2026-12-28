// Enregistrements (DVR) dans les apps Plex, pour les profils qui ont le droit d'enregistrer. Le moteur est
// celui des apps Emby et Jellyfin (iptv/dvr.js) ; ici, seulement les routes et les formes de Plex,
// d'apres celles d'Ether (internal/frontends/plex/livetv_dvr.go) et de PMS :
//  - /media/subscriptions/template : la fenetre "Enregistrer" d'un programme. Une ligne par choix (type
//    4 = cette diffusion, 2 = la serie, 1 = film), avec ses reglages et les parametres que l'app renverra ;
//  - /media/subscriptions : les regles (creer, lire, regler, supprimer) ;
//  - /media/subscriptions/scheduled et /media/grabbers/operations/dvr-<id> : les programmations (onglet
//    DVR Schedule, icone du guide, bouton Annuler) ;
//  - deux bibliotheques, "Films enregistrés" et "Séries enregistrées" : Plex n'enregistre un programme
//    que vers une bibliotheque de son type.
// Un enregistrement a le meme id que dans les apps Emby : reprise et "vu" sont communs.
const crypto = require('crypto');
const fs = require('fs');
const config = require('../config');
const dvr = require('../iptv/dvr');
const ids = require('../ids');
const keys = require('./keys');
const { send } = require('./encode');

const ONCE = 4;
const SERIES = 2;
const MOVIE = 1;
const GRABBER = 'tv.plex.grabbers.stremfin';
const ACTIVE = ['scheduled', 'recording'];

// Modules charges au premier appel : ils se servent aussi de celui-ci.
const jl = () => require('../jellyfin/livetv');
const tv = () => require('./livetv');
const lib = () => require('./library');
const sec = (ms) => Math.floor(ms / 1000);

const L = {
  fr: { movies: 'Films enregistrés', shows: 'Séries enregistrées', live: 'en cours', record: 'Enregistrer', airing: 'Enregistrer cette émission', series: 'Enregistrer la série', before: 'Minutes avant', after: 'Minutes après', airings: 'Diffusions', all: 'Toutes les diffusions', fresh: 'Nouvelles seulement', keep: 'Garder', keepAll: 'Tous les épisodes', last: 'Le dernier', lasts: (n) => `Les ${n} derniers` },
  en: { movies: 'Recorded Movies', shows: 'Recorded TV Shows', live: 'recording', record: 'Record', airing: 'Record this airing', series: 'Record the series', before: 'Minutes before', after: 'Minutes after', airings: 'Airings', all: 'All airings', fresh: 'New airings only', keep: 'Keep', keepAll: 'All episodes', last: 'The latest one', lasts: (n) => `The latest ${n}` },
  es: { movies: 'Películas grabadas', shows: 'Series grabadas', live: 'en curso', record: 'Grabar', airing: 'Grabar esta emisión', series: 'Grabar la serie', before: 'Minutos antes', after: 'Minutos después', airings: 'Emisiones', all: 'Todas las emisiones', fresh: 'Solo las nuevas', keep: 'Conservar', keepAll: 'Todos los episodios', last: 'El último', lasts: (n) => `Los ${n} últimos` },
  de: { movies: 'Aufgenommene Filme', shows: 'Aufgenommene Serien', live: 'läuft', record: 'Aufnehmen', airing: 'Diese Sendung aufnehmen', series: 'Serie aufnehmen', before: 'Minuten vorher', after: 'Minuten nachher', airings: 'Ausstrahlungen', all: 'Alle Ausstrahlungen', fresh: 'Nur neue', keep: 'Behalten', keepAll: 'Alle Folgen', last: 'Die letzte', lasts: (n) => `Die letzten ${n}` },
  it: { movies: 'Film registrati', shows: 'Serie registrate', live: 'in corso', record: 'Registra', airing: 'Registra questa trasmissione', series: 'Registra la serie', before: 'Minuti prima', after: 'Minuti dopo', airings: 'Trasmissioni', all: 'Tutte le trasmissioni', fresh: 'Solo le nuove', keep: 'Conserva', keepAll: 'Tutti gli episodi', last: "L'ultimo", lasts: (n) => `Gli ultimi ${n}` }
};
const t9n = () => L[config.get().settings.language] || L.en;

/** Le profil peut-il enregistrer depuis les apps Plex ? (droit donne par l'admin, et des chaines) */
function canRecord(profile) {
  return !!profile?.allowRecording && tv().enabledFor(profile);
}

// ---- Bibliotheques "enregistrements" ----------------------------------------------------------

const sectionTitle = (movie) => (movie ? t9n().movies : t9n().shows);
const sectionId = (profile, movie) => crypto.createHash('sha1').update(`recordings:${profile.id}:${movie ? 'movie' : 'show'}`).digest('hex').slice(0, 32);
const sectionKey = (profile, movie) => keys.keyOf(sectionId(profile, movie));

function sectionOf(profile, movie) {
  const id = sectionId(profile, movie);
  const uuid = id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  return { key: keys.keyOf(id), id, ts: '1', uuid, type: movie ? 'movie' : 'show', title: sectionTitle(movie), recordings: true, movie, lib: null, view: { genres: [] } };
}

/** Bibliotheques d'enregistrements du profil : les deux s'il peut enregistrer, sinon celles qui ont un contenu. */
function sections(profile) {
  if (!profile) return [];
  const can = canRecord(profile);
  return [true, false].filter((movie) => can || recordingsOf(profile, movie).length).map((movie) => sectionOf(profile, movie));
}

/** Enregistrements du profil (films ou series), les plus recents d'abord. */
function recordingsOf(profile, movie) {
  return dvr.timersOf(profile).filter((t) => t.file && ['done', 'recording'].includes(t.status) && dvr.isMovie(t) === movie).sort((a, b) => b.start - a.start);
}

/** Version unique d'un enregistrement : son fichier. info : analyse ffprobe, si elle est connue. */
const sourceOf = (d, t, info) => ({ Id: d.Id, Container: 'ts', Size: fs.statSync(t.file, { throwIfNoEntry: false })?.size, MediaStreams: info?.streams || [], DefaultAudioStreamIndex: info?.streams?.find((s) => s.Type === 'Audio')?.Index });

/** Fiche Plex d'un enregistrement (d : sa fiche Jellyfin, voir recordingDto). */
function metaOf(profile, d, info = null) {
  const t = dvr.timer(d.TimerId);
  if (!t) return null;
  const movie = dvr.isMovie(t);
  const n = keys.keyOf(d.Id);
  const s = sectionOf(profile, movie);
  // Duree du fichier : lue dedans, sinon celle du programme et de ses marges.
  const known = info || jl().fileInfo(t);
  const dur = known?.duration || Math.max(1000, t.stop + t.post - (t.start - t.pre));
  const m = {
    ...lib().toMeta({ ...d, RunTimeTicks: dur * 1e4 }, {}),
    guid: `stremfin://recording/${t.id}`,
    type: movie ? 'movie' : 'episode',
    title: (movie ? t.name : t.episode || t.name) + (t.status === 'recording' ? ` (${t9n().live})` : ''),
    year: new Date(t.start).getFullYear(),
    librarySectionID: s.key,
    librarySectionTitle: s.title,
    librarySectionKey: `/library/sections/${s.key}`,
    librarySectionUUID: s.uuid,
    Media: lib().mediaOf({ ...d, RunTimeTicks: dur * 1e4 }, [sourceOf(d, t, known)])
  };
  if (!movie) Object.assign(m, { grandparentTitle: t.name, grandparentThumb: m.thumb });
  for (const x of [m.Media[0], m.Media[0].Part[0]]) x.container = 'mpegts';
  m.Media[0].Part[0].Stream = require('./playback').streamsOf(n, sourceOf(d, t, known));
  return m;
}

/**
 * Le profil a-t-il des enregistrements a supprimer ? Plex n'a qu'un reglage pour tout le serveur
 * (allowMediaDeletion) : l'app propose alors Supprimer partout, et la route refuse les autres titres.
 */
const canDelete = (profile) => sections(profile).length > 0;

/** Contenu d'une bibliotheque d'enregistrements (/library/sections/N/all). */
function listAll(req, res, s) {
  const { start, limit } = lib().paging(req);
  const all = recordingsOf(req.profile, s.movie);
  const page = limit ? all.slice(start, start + limit) : all.slice(start);
  send(req, res, { identifier: lib().LIB_ID, librarySectionID: s.key, librarySectionTitle: s.title, librarySectionUUID: s.uuid, title1: s.title, offset: start, totalSize: all.length, Metadata: page.map((t) => metaOf(req.profile, jl().recordingDto(req.profile, t))) });
}

/** Onglet Recommande d'une bibliotheque d'enregistrements : une seule rangee, les derniers. */
function sectionHubs(req, s, count = 12) {
  const all = recordingsOf(req.profile, s.movie);
  const items = all.slice(0, Math.max(1, count));
  if (!items.length) return [];
  return [
    {
      key: `/library/sections/${s.key}/all`,
      title: s.title,
      type: s.type,
      hubIdentifier: `stremfin.recordings.${s.key}`,
      context: `hub.${s.type}.recordings`,
      size: items.length,
      more: all.length > items.length,
      style: 'shelf',
      promoted: true,
      Metadata: items.map((t) => metaOf(req.profile, jl().recordingDto(req.profile, t)))
    }
  ];
}

// ---- Lecture (voir playback.js) ---------------------------------------------------------------

/** Lecture d'un enregistrement par une app : comme preparePlay, avec son fichier pour seule version. */
async function preparePlay(req, entry, request) {
  const d = jl().recordingFromEntry(req.profile, entry);
  if (!d) return null;
  const info = await jl().probeFile(dvr.timer(d.TimerId));
  const src = jl().recordingPlaybackInfo(req, entry, request, info?.streams).MediaSources[0];
  if (!src) return { uuid: d.Id, d, src: null };
  const hlsId = src.TranscodingUrl ? (src.TranscodingUrl.match(/\/hls\/([0-9a-f]{32})\//) || [])[1] : null;
  return { uuid: d.Id, d, src: { ...src, Id: d.Id }, partN: keys.keyOf(d.Id), msid: d.Id, direct: !hlsId, hlsId, meta: metaOf(req.profile, d, info) };
}

/** Fichier d'un enregistrement pour la route des flux, ou null. */
function fileOf(entry) {
  const t = dvr.timer(entry.data.timer);
  return t?.file && fs.existsSync(t.file) ? { uuid: entry.uuid, file: t.file } : null;
}

// ---- Fenetre "Enregistrer" ---------------------------------------------------------------------

/** Valeur envoyee par l'app, dans le corps (formulaire) ou dans l'adresse. */
const field = (req, k) => req.body?.[k] ?? req.query[k];

/** Id du programme vise : parametres de la fenetre, guid ou cle du guide. */
function programId(req) {
  const id = field(req, 'hints[ratingKey]') || field(req, 'ratingKey');
  if (id) return String(id).replace(/-/g, '').toLowerCase();
  const from = field(req, 'hints[guid]') || field(req, 'guid') || field(req, 'hints[grandparentGuid]') || field(req, 'key');
  return (/([0-9a-f]{32})/.exec(String(from || '')) || [])[1] || null;
}

/** Programme vise par la requete, sur une chaine du profil : { r (chaine), p (programme) }, ou null. */
function airingOf(req) {
  const x = tv().recallProgram(req.profile, programId(req));
  return x && tv().channelOf(req.profile, x.r.uuid) ? x : null;
}

function parameters(x, uuid, kind) {
  return new URLSearchParams({
    'hints[guid]': `stremfin://program/${uuid}`,
    'hints[ratingKey]': uuid,
    'hints[title]': x.p.title || '',
    'hints[type]': String(kind),
    'params[mediaProviderID]': '1',
    'params[airingTimes]': String(sec(x.p.start)),
    'params[airingChannels]': x.r.uuid,
    'params[libraryType]': kind === MOVIE ? '1' : '2'
  }).toString();
}

/** Reglages d'une regle : marges, et pour une serie les diffusions voulues et le nombre a garder. */
function settings(kind, { pre, post }, { newOnly = false, keep = 0 } = {}) {
  const row = (id, label, type, value, def, enumValues = '', { advanced = false, hidden = false } = {}) => ({ id, label, type, value: String(value), default: String(def), enumValues, advanced, hidden });
  const hidden = (id, type, value) => row(id, '', type, value, value, '', { hidden: true });
  const text = t9n();
  const pad = dvr.padding();
  const min = (ms) => Math.round(ms / 60e3);
  const rows = [
    row('startOffsetMinutes', text.before, 'int', min(pre), min(pad.pre), '', { advanced: true }),
    row('endOffsetMinutes', text.after, 'int', min(post), min(pad.post), '', { advanced: true }),
    hidden('oneShot', 'bool', kind !== SERIES),
    hidden('recordPartials', 'bool', true),
    hidden('minVideoQuality', 'int', 0),
    hidden('replaceLowerQuality', 'bool', false),
    hidden('comskipEnabled', 'int', -1),
    hidden('comskipMethod', 'int', 0),
    hidden('autoDeletionItemPolicyWatchedLibrary', 'int', 0)
  ];
  if (kind !== SERIES) return rows;
  // Nombre choisi dans une autre app (Emby) : ajoute a la liste, pour ne pas etre change par erreur.
  const choices = [...new Set([0, 5, 3, 1, keep])].map((n) => `${n}:${n === 0 ? text.keepAll : n === 1 ? text.last : text.lasts(n)}`);
  return [
    ...rows,
    row('onlyNewAirings', text.airings, 'int', newOnly ? 1 : 0, 0, `0:${text.all}|1:${text.fresh}`),
    row('autoDeletionItemPolicyUnwatchedLibrary', text.keep, 'int', keep, 0, choices.join('|'), { advanced: true })
  ];
}

/** Reglages envoyes par l'app : seulement ceux de la requete { pre, post, options }. */
function wantedSettings(req) {
  const num = (k) => {
    const v = field(req, `prefs[${k}]`) ?? field(req, k);
    const n = v == null || v === '' ? NaN : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  const ms = (k) => (num(k) === undefined ? undefined : Math.min(num(k), 1440) * 60e3);
  const options = {};
  if (num('onlyNewAirings') !== undefined) options.newOnly = num('onlyNewAirings') > 0;
  if (num('autoDeletionItemPolicyUnwatchedLibrary') !== undefined) options.keep = Math.floor(num('autoDeletionItemPolicyUnwatchedLibrary'));
  return { pre: ms('startOffsetMinutes'), post: ms('endOffsetMinutes'), options };
}

/** Une ligne de la fenetre "Enregistrer", vers la bibliotheque de son type. */
function templateRow(profile, x, uuid, kind, title, selected) {
  const { p, r } = x;
  const movie = kind === MOVIE;
  const key = sectionKey(profile, movie);
  const item = {
    ratingKey: uuid,
    key: `${tv().PROVIDER}/metadata/${uuid}`,
    guid: `stremfin://program/${uuid}`,
    title: movie ? p.title : p.subtitle || p.title,
    grandparentTitle: movie ? undefined : p.title,
    summary: p.descr || '',
    thumb: p.icon || r.logo || undefined,
    year: new Date(p.start).getFullYear()
  };
  const row = {
    type: kind,
    title,
    targetLibrarySectionID: key,
    targetSectionLocationID: key,
    librarySectionTitle: sectionTitle(movie),
    selected,
    airingsType: 'New and Repeat Airings',
    parameters: parameters(x, uuid, kind),
    Setting: settings(kind, dvr.padding())
  };
  if (kind === SERIES) row.Directory = { _el: 'Directory', type: 'show', ...item };
  else row.Video = { _el: 'Video', type: 'movie', ...item };
  return row;
}

// ---- Regles et programmations -------------------------------------------------------------------

/**
 * Programme d'une programmation : exactement sa fiche du guide. L'app relie la programmation a sa case
 * par cette fiche (bloc Media). Programme sorti du guide : la meme, refaite depuis la programmation.
 */
function guideItem(profile, chan, start, t) {
  const uuid = jl().programUuid(chan, start);
  jl().remember(uuid, { chan, start });
  const x = jl().programByUuid(uuid);
  const c = tv().channelOf(profile, chan) || { r: x?.r || { uuid: chan, name: '' }, vcn: '' };
  const p = x?.p || { start, stop: t.stop || start, title: t.name || t.title, subtitle: t.episode || undefined, descr: t.overview || '', icon: t.image || undefined, categories: [] };
  return tv().programMeta(c, p, profile);
}

/** Emission d'une serie programmee, d'apres la diffusion choisie au depart. */
function showOf(s, profile) {
  const m = guideItem(profile, s.chan, dvr.optionsOf(s).at || s.created, s);
  return { _el: 'Directory', type: 'show', ratingKey: m.ratingKey, key: m.key, guid: m.guid, title: s.title, thumb: m.thumb, art: m.art };
}

// Programmations d'un profil, relues une seule fois par reponse (un guide a des centaines de cases).
let memo = null;
function activeOf(profile) {
  if (!memo) {
    memo = new Map();
    setImmediate(() => (memo = null));
  }
  let a = memo.get(profile.id);
  if (!a) {
    const active = dvr.timersOf(profile).filter((t) => ACTIVE.includes(t.status));
    a = { byProgram: new Map(active.map((t) => [`${t.chan}|${t.program_start}`, t])), series: dvr.seriesOf(profile).length > 0 };
    memo.set(profile.id, a);
  }
  return a;
}

/** Marque un programme du guide deja programme, comme PMS : par sa regle, ou par celle de sa serie. */
function stamp(profile, m, chan, p) {
  if (!profile?.allowRecording) return;
  const a = activeOf(profile);
  const t = a.byProgram.get(`${chan}|${p.start}`);
  const series = t?.series_timer || (a.series && dvr.seriesFor(profile, chan, p.title)?.id);
  if (series) Object.assign(m, { grandparentSubscriptionID: String(keys.keyOf(series)), grandparentSubscriptionType: 'show' });
  if (t && !t.series_timer) Object.assign(m, { subscriptionID: String(keys.keyOf(t.id)), subscriptionType: m.type });
}

/** Regle Plex (MediaSubscription) d'une emission seule ou d'une serie. */
function subscription(x, isSeries, profile, { grabs = false, details = false } = {}) {
  const movie = !isSeries && dvr.isMovie(x);
  const options = isSeries ? dvr.optionsOf(x) : {};
  const out = {
    key: String(keys.keyOf(x.id)),
    type: isSeries ? SERIES : movie ? MOVIE : ONCE,
    title: x.title || x.name,
    targetLibrarySectionID: sectionKey(profile, movie),
    librarySectionTitle: sectionTitle(movie),
    airingsType: options.newOnly ? 'New Airings Only' : 'New and Repeat Airings',
    createdAt: sec(x.created)
  };
  if (isSeries) out.Directory = showOf(x, profile);
  else out.Video = guideItem(profile, x.chan, x.program_start || x.start, x);
  if (details) out.Setting = settings(out.type, x, options);
  if (grabs) {
    const mine = isSeries ? dvr.timersOf(profile).filter((t) => t.series_timer === x.id) : [x];
    out.MediaGrabOperation = mine.filter((t) => ACTIVE.includes(t.status)).map((t) => grab(t, profile));
  }
  return out;
}

const GRAB_STATUS = { recording: 'inprogress', done: 'complete', failed: 'error' };

/** Programmation Plex (MediaGrabOperation). Sa cle sert au bouton Annuler. */
function grab(t, profile) {
  return {
    key: `/media/grabbers/operations/dvr-${t.id}`,
    id: `dvr-${t.id}`,
    mediaSubscriptionID: keys.keyOf(t.series_timer || t.id),
    mediaIndex: 0,
    status: GRAB_STATUS[t.status] || t.status,
    rolling: false,
    provider: tv().PROVIDER,
    grabberIdentifier: GRABBER,
    grabberProtocol: 'livetv',
    Metadata: guideItem(profile, t.chan, t.program_start || t.start, t)
  };
}

// ---- Routes ---------------------------------------------------------------------------------------

function routes(app) {
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const opts = (req, details = false) => ({ grabs: String(field(req, 'includeGrabs') || '') === '1', details });
  const active = (req) => dvr.timersOf(req.profile).filter((t) => ACTIVE.includes(t.status));
  // Jamais la programmation ni la regle d'un autre profil.
  const own = (req, x) => (x && x.profile === req.profile.id ? x : null);

  app.get('/media/grabbers', (req, res) => send(req, res, { MediaGrabber: canRecord(req.profile) ? [{ identifier: GRABBER, title: 'Stremfin', protocol: 'livetv', type: 'grabber' }] : [] }));

  // Fiche d'un enregistrement (les autres titres : library.js).
  app.get('/library/metadata/:n', wrap(async (req, res, next) => {
    const e = ids.get(keys.uuidOf(req.params.n) || '');
    if (e?.kind !== 'recording') return next();
    const d = jl().recordingFromEntry(req.profile, e);
    if (!d) return res.status(404).end();
    const m = metaOf(req.profile, d, await jl().probeFile(dvr.timer(d.TimerId)));
    send(req, res, { allowSync: false, identifier: lib().LIB_ID, librarySectionID: m.librarySectionID, librarySectionTitle: m.librarySectionTitle, Metadata: [m] });
  }));

  // Suppression (fichier compris) d'un ou plusieurs enregistrements (1,2,3) ; aucun autre titre ne s'efface.
  app.delete('/library/metadata/:n', (req, res) => {
    const list = req.params.n.split(',').map((n) => ids.get(keys.uuidOf(n) || ''));
    if (list.some((e) => e?.kind !== 'recording')) return res.status(403).end();
    const timers = list.map((e) => own(req, dvr.timer(e.data.timer)));
    if (timers.includes(null)) return res.status(404).end();
    const kept = timers.filter((t) => !dvr.removeRecording(t.id));
    res.status(kept.length ? 500 : 200).end();
  });

  app.get('/media/subscriptions/template', (req, res) => {
    if (!canRecord(req.profile)) return res.status(403).end();
    const x = airingOf(req);
    if (!x) return res.status(404).end();
    const row = (kind, title, selected) => templateRow(req.profile, x, programId(req), kind, title, selected);
    const rows = jl().flagsOf(x.p).IsMovie ? [row(MOVIE, t9n().record, true)] : [row(ONCE, t9n().airing, true), row(SERIES, t9n().series, false)];
    send(req, res, { size: 1, SubscriptionTemplate: [{ MediaSubscription: rows }] });
  });

  app.post('/media/subscriptions', (req, res) => {
    if (!canRecord(req.profile)) return res.status(403).end();
    const x = airingOf(req);
    if (!x) return res.status(404).end();
    const { pre, post, options } = wantedSettings(req);
    // Deja programme : dvr.js rend la programmation existante. 409, pour que l'app ne la croie pas creee.
    const isSeries = Number(field(req, 'type')) === SERIES;
    const known = isSeries ? dvr.seriesFor(req.profile, x.r.uuid, x.p.title) : dvr.timersOf(req.profile).find((t) => t.chan === x.r.uuid && t.program_start === x.p.start);
    const made = isSeries ? known || dvr.addSeries(req.profile, x.r, x.p, { pre, post, options }) : dvr.schedule(req.profile, x.r, x.p, { pre, post });
    if (known && made.id === known.id) return res.status(409).end();
    send(req, res, { size: 1, MediaSubscription: [subscription(made, isSeries, req.profile, opts(req))] });
  });

  app.get('/media/subscriptions/scheduled', (req, res) => {
    const list = active(req).map((t) => grab(t, req.profile));
    send(req, res, { identifier: tv().PROVIDER, size: list.length, MediaGrabOperation: list });
  });
  app.post('/media/subscriptions/process', (req, res) => send(req, res, { size: 0 }));

  app.get('/media/subscriptions', (req, res) => {
    const subs = [
      ...dvr.seriesOf(req.profile).map((s) => subscription(s, true, req.profile, opts(req))),
      ...active(req).filter((t) => !t.series_timer).map((t) => subscription(t, false, req.profile, opts(req)))
    ];
    send(req, res, { identifier: tv().PROVIDER, size: subs.length, MediaSubscription: subs });
  });

  /** Regle visee (serie ou emission seule), ou null. */
  const ruleOf = (req) => {
    const id = keys.uuidOf(req.params.id);
    const s = id && own(req, dvr.oneSeries(id));
    const x = s || (id && own(req, dvr.timer(id)));
    return x ? { x, isSeries: !!s } : null;
  };
  const sendRule = (req, res) => {
    const r = ruleOf(req);
    if (!r) return res.status(404).end();
    send(req, res, { size: 1, MediaSubscription: [subscription(r.x, r.isSeries, req.profile, opts(req, true))] });
  };
  app.get('/media/subscriptions/:id', sendRule);
  app.put('/media/subscriptions/:id', (req, res) => {
    const r = ruleOf(req);
    if (!r) return res.status(404).end();
    const { pre, post, options } = wantedSettings(req);
    if (r.isSeries) dvr.updateSeries(r.x.id, { pre, post, options });
    else dvr.setPadding(r.x.id, pre, post);
    sendRule(req, res);
  });
  app.delete('/media/subscriptions/:id', (req, res) => {
    const r = ruleOf(req);
    if (!r) return res.status(404).end();
    if (r.isSeries) dvr.removeSeries(r.x.id);
    else dvr.cancel(r.x.id);
    res.status(200).end();
  });

  // Programmation seule (bouton Annuler). Sans "dvr-", c'est une chaine ouverte en direct : livetv.js.
  const operation = (fn) => (req, res, next) => {
    if (!req.params.op.startsWith('dvr-')) return next();
    const t = own(req, dvr.timer(req.params.op.slice(4)));
    return t ? fn(req, res, t) : res.status(404).end();
  };
  app.get('/media/grabbers/operations/:op', operation((req, res, t) => send(req, res, { size: 1, MediaGrabOperation: [grab(t, req.profile)] })));
  app.delete('/media/grabbers/operations/:op', operation((req, res, t) => {
    dvr.cancel(t.id);
    res.status(200).end();
  }));
}

module.exports = { canRecord, canDelete, sections, listAll, sectionHubs, metaOf, preparePlay, fileOf, stamp, routes };
