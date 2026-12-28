// Lecture dans les apps Plex : file de lecture (playQueues), decision (lecture directe ou
// conversion), flux direct (/library/parts), conversion HLS (/video/:/transcode/universal),
// sous-titres, choix des pistes, progression (/:/timeline) et marqueurs "passer l'intro".
// La source, la decision et la conversion sont celles de Stremfin (jellyfin/playback.js,
// transcode/decide.js, transcode/hls.js), avec un profil d'appareil deduit de la plateforme.
const crypto = require('crypto');
const ids = require('../ids');
const activity = require('../activity');
const config = require('../config');
const jlib = require('../jellyfin/library');
const jplay = require('../jellyfin/playback');
const hls = require('../transcode/hls');
const keys = require('./keys');
const { send } = require('./encode');

function log(...a) {
  console.log(new Date().toISOString(), '[plex]', ...a);
}

const TICKS_PER_MS = 10000;
const STREAM_BASE = 100; // id d'une piste = numero de la version * 100 + index de la piste

function lib() {
  return require('./library');
}

/** Memoire bornee (Map avec expiration). */
function memo(max, ttl) {
  const m = new Map();
  return {
    get(k) {
      const v = m.get(k);
      if (!v) return undefined;
      if (v.exp < Date.now()) {
        m.delete(k);
        return undefined;
      }
      return v.v;
    },
    set(k, v) {
      m.delete(k);
      m.set(k, { v, exp: Date.now() + ttl });
      if (m.size > max) m.delete(m.keys().next().value);
    },
    delete: (k) => m.delete(k),
    values: () => [...m.values()].filter((x) => x.exp >= Date.now()).map((x) => x.v)
  };
}

// Versions montrees sur la fiche (mediaIndex des apps -> version), pistes choisies par version,
// sessions de lecture (session Plex -> session HLS et version), files de lecture.
const versions = memo(2000, 12 * 3600e3);
const picks = memo(2000, 12 * 3600e3);
const sessions = memo(500, 12 * 3600e3);
const queues = memo(300, 12 * 3600e3);
const playing = memo(500, 6 * 3600e3);
let nextQueueItem = 1;
// Versions deja analysees (pistes du fichier), par profil : les menus audio et sous-titres des
// apps Plex viennent de la fiche, pas de la decision de lecture.
const analysed = memo(3000, 6 * 3600e3);

/**
 * Source analysee d'une version (pistes reelles), ou null si elle n'est pas prete dans le delai
 * (l'analyse continue alors en arriere-plan et servira a la fiche suivante).
 */
// Analyses en cours (une seule par version, partagee entre la fiche et la lecture).
const analysing = new Map();

// Alkodiques active, coupe ou regle autrement : les versions sont analysees a nouveau.
const analysedKey = (profile, msid) => `${profile.id}|${msid}|${require('../alko').stamp()}`;

function analysedSource(profile, uuid, msid, wait = 6000) {
  const k = analysedKey(profile, msid);
  const hit = analysed.get(k);
  if (hit) return Promise.resolve(hit);
  let job = analysing.get(k);
  if (!job) {
    job = jplay
      .playbackInfo(profile, '', uuid, msid, {}, { analyse: true })
      .then((info) => {
        const src = info?.MediaSources?.[0];
        // Pistes devinees (fichier illisible) : pas gardees, la prochaine fiche relit le fichier.
        if (src?.MediaStreams?.length && info.tracked) analysed.set(k, src);
        return src || null;
      })
      .catch(() => null)
      .finally(() => analysing.delete(k));
    analysing.set(k, job);
  }
  return Promise.race([job, new Promise((r) => setTimeout(() => r(null), wait))]);
}

/**
 * Pistes des versions d'une fiche (Media[].Part[].Stream) : toutes les versions retenues sont
 * analysees en meme temps (au plus quelques secondes). Les apps Plex gardent les pistes de la
 * fiche : sans elles, changer de qualite pendant la lecture donnait un menu audio vide. Une
 * analyse plus longue continue en arriere-plan et sert a la fiche et a la lecture suivantes.
 */
async function fillStreams(profile, d, media, sources, wait = 6000) {
  const L = lib();
  await Promise.all(
    media.map(async (m, i) => {
      const msid = sources[i]?.Id;
      if (!msid) return;
      const src = await analysedSource(profile, d.Id, msid, wait);
      if (!src?.MediaStreams?.length) return;
      const partN = keys.keyOf(msid);
      const full = L.mediaOf(d, [{ ...sources[i], ...src, Id: msid, Name: sources[i].Name }])[0];
      const part = { ...m.Part[0], Stream: streamsOf(partN, src, picks.get(`${profile.id}|${partN}`) || {}, full.bitrate) };
      Object.assign(m, { ...full, selected: m.selected, title: m.title, Part: [part] });
    })
  );
}

/**
 * Versions de l'element lu, pour la file de lecture : les apps Plex remplacent alors la fiche par
 * celle de la file, et y prennent le debit et la taille d'image de leur menu de qualite. null si la
 * fiche n'a pas ete ouverte, ou si les versions ont change depuis (mediaIndex ne correspondrait plus).
 */
async function queueMedia(profile, d, played) {
  const known = versions.get(`${profile.id}|${d.Id}`);
  if (!known?.length) return null;
  const sources = await jplay.versionSources(profile, d.Id, 2000);
  if (sources?.length !== known.length || sources.some((s, i) => s.Id !== known[i])) return null;
  const media = lib().mediaOf(d, sources);
  await fillStreams(profile, d, media, sources, 1500);
  // Version en cours de lecture, et non la premiere : c'est elle que l'app garde ensuite.
  if (known.includes(played)) media.forEach((m, i) => (m.selected = known[i] === played ? true : undefined));
  return media;
}

function rememberVersions(profile, uuid, sources) {
  versions.set(`${profile.id}|${uuid}`, sources.map((s) => s.Id));
}

/** Element vise par path=/library/metadata/N (ou key, ratingKey). */
function itemFromPath(v) {
  const m = String(v || '').match(/\/library\/metadata\/(\d+)/) || String(v || '').match(/^(\d+)$/);
  return m ? keys.uuidOf(m[1]) : null;
}

// ---- Profils d'appareil (ce que l'app lit telle quelle) -------------------------------------

const ANDROID = { container: 'mkv,matroska,mp4,m4v,mov,webm,ts,mpegts,avi', video: 'h264,hevc,vp9,av1,mpeg2video,mpeg4,vc1', audio: 'aac,ac3,eac3,mp3,opus,flac,vorbis,dts,truehd,pcm_s16le,mp2', channels: 8 };
const APPLE = { container: 'mkv,matroska,mp4,m4v,mov,ts,mpegts,avi', video: 'h264,hevc,av1,vp9,mpeg4,mpeg2video', audio: 'aac,ac3,eac3,mp3,opus,flac,alac,dts,truehd,pcm_s16le', channels: 8 };
const WEB = { container: 'mp4,m4v,mov,webm', video: 'h264,vp9,av1', audio: 'aac,mp3,opus,flac,vorbis', channels: 2 };

/** Profils supplementaires annonces par l'app (X-Plex-Client-Profile-Extra : add-direct-play-profile(...)). */
function extraDirect(extra) {
  const out = [];
  for (const m of String(extra || '').matchAll(/add-direct-play-profile\(([^)]*)\)/g)) {
    const p = new URLSearchParams(m[1]);
    if (p.get('type') && p.get('type') !== 'videoProfile') continue;
    out.push({ Type: 'Video', Container: p.get('container') || '', VideoCodec: p.get('videoCodec') || '', AudioCodec: p.get('audioCodec') || '' });
  }
  return out;
}

function familyOf(info) {
  const s = `${info.platform} ${info.product} ${info.device}`.toLowerCase();
  if (/android|fire ?tv|shield|bravia|google tv/.test(s)) return ANDROID;
  if (/ios|tvos|iphone|ipad|apple ?tv|macos|osx/.test(s)) return APPLE;
  if (/chrome|firefox|safari|edge|opera|web/.test(s)) return WEB;
  // Apps de salon (Roku, LG, Samsung...) et inconnues : comme Android, la conversion reste possible.
  return ANDROID;
}

/** Requete au format PlaybackInfo de Jellyfin (DeviceProfile...), pour transcode/decide.js. */
function deviceRequest(req, q) {
  const f = familyOf(req.plex);
  const directPlay = String(q.directPlay ?? '1') !== '0';
  const directStream = String(q.directStream ?? '1') !== '0';
  const web = f === WEB;
  const request = {
    DeviceProfile: {
      DirectPlayProfiles: [{ Type: 'Video', Container: f.container, VideoCodec: f.video, AudioCodec: f.audio }, ...extraDirect(req.plex.profileExtra)],
      TranscodingProfiles: [{ Type: 'Video', Protocol: 'hls', Container: 'ts', VideoCodec: web ? 'h264' : 'h264,hevc', AudioCodec: web ? 'aac,mp3' : 'aac,ac3,eac3,mp3', MaxAudioChannels: String(f.channels) }],
      CodecProfiles: [{ Type: 'VideoAudio', Conditions: [{ Condition: 'LessThanEqual', Property: 'AudioChannels', Value: String(f.channels) }] }]
    },
    EnableDirectPlay: directPlay,
    EnableDirectStream: directPlay
  };
  if (!directPlay) {
    // L'app demande une conversion (qualite reduite, lecture directe refusee) : pas de lecture directe.
    request.DeviceProfile.DirectPlayProfiles = [];
    request.EnableDirectPlay = false;
    request.EnableDirectStream = false;
    if (!directStream) request.AllowVideoStreamCopy = false;
  }
  const kbps = Number(q.maxVideoBitrate || q.videoBitrate);
  if (kbps > 0) request.MaxStreamingBitrate = kbps * 1000;
  return request;
}

// ---- Pistes ---------------------------------------------------------------------------------

const LANG3 = { fr: 'fra', en: 'eng', es: 'spa', de: 'deu', it: 'ita', pt: 'por', nl: 'nld', ja: 'jpn', zh: 'zho', ko: 'kor', ru: 'rus', ar: 'ara', pl: 'pol', sv: 'swe', da: 'dan', no: 'nor', fi: 'fin', tr: 'tur', el: 'ell', he: 'heb', hi: 'hin', cs: 'ces', hu: 'hun', ro: 'ron', uk: 'ukr' };
const LANG2 = Object.fromEntries(Object.entries(LANG3).map(([a, b]) => [b, a]));
LANG2.fre = 'fr';
LANG2.ger = 'de';
LANG2.dut = 'nl';
LANG2.chi = 'zh';
LANG2.cze = 'cs';
LANG2.gre = 'el';
LANG2.rum = 'ro';

// Noms de codecs de sous-titres comme Plex les ecrit.
const SUB_CODEC = { subrip: 'srt', srt: 'srt', pgssub: 'pgs', hdmv_pgs_subtitle: 'pgs', pgs: 'pgs', dvd_subtitle: 'vobsub', dvdsub: 'vobsub', vobsub: 'vobsub', ass: 'ass', ssa: 'ssa', webvtt: 'vtt', vtt: 'vtt', mov_text: 'mov_text', dvb_subtitle: 'dvb_subtitle' };

function langCodes(l) {
  const v = String(l || '').toLowerCase().split(/[-_]/)[0];
  if (!v) return {};
  if (v.length === 2) return { languageTag: v, languageCode: LANG3[v] || v };
  const tag = LANG2[v] || v;
  return { languageTag: tag, languageCode: LANG3[tag] || v };
}

/** Pistes Plex d'une source Jellyfin (MediaStreams). selected : index audio et sous-titre choisis. */
function streamsOf(partN, src, selected = {}, bitrate = undefined) {
  const out = [];
  const audioIdx = Number.isInteger(selected.audio) ? selected.audio : src.DefaultAudioStreamIndex;
  const subIdx = Number.isInteger(selected.sub) ? selected.sub : src.DefaultSubtitleStreamIndex;
  for (const s of src.MediaStreams || []) {
    const id = partN * STREAM_BASE + (s.Index ?? 0);
    const lang = langCodes(s.Language);
    if (s.Type === 'Video') {
      out.push({
        id,
        streamType: 1,
        default: true,
        selected: true,
        codec: s.Codec,
        index: s.Index,
        bitrate: s.BitRate ? Math.round(s.BitRate / 1000) : bitrate,
        height: s.Height,
        width: s.Width,
        bitDepth: s.BitDepth,
        profile: s.Profile ? String(s.Profile).toLowerCase() : undefined,
        colorTrc: s.VideoRangeType === 'HDR10' ? 'smpte2084' : undefined,
        DOVIPresent: /^DOVI/.test(s.VideoRangeType || '') ? true : undefined,
        displayTitle: s.DisplayTitle || `${s.Height ? s.Height + 'p' : ''} ${String(s.Codec || '').toUpperCase()}`.trim(),
        extendedDisplayTitle: s.DisplayTitle || undefined
      });
    } else if (s.Type === 'Audio') {
      out.push({
        id,
        streamType: 2,
        selected: s.Index === audioIdx ? true : undefined,
        default: s.IsDefault ? true : undefined,
        codec: s.Codec,
        index: s.Index,
        channels: s.Channels,
        audioChannelLayout: s.ChannelLayout,
        language: s.Language,
        ...lang,
        title: s.Title,
        displayTitle: s.DisplayTitle || String(s.Codec || '').toUpperCase(),
        extendedDisplayTitle: s.DisplayTitle
      });
    } else if (s.Type === 'Subtitle') {
      out.push({
        id,
        streamType: 3,
        selected: s.Index === subIdx ? true : undefined,
        default: s.IsDefault ? true : undefined,
        forced: s.IsForced ? true : undefined,
        hearingImpaired: s.IsHearingImpaired ? true : undefined,
        codec: s.IsExternal ? 'srt' : SUB_CODEC[String(s.Codec || '').toLowerCase()] || String(s.Codec || '').toLowerCase(),
        index: s.IsExternal ? undefined : s.Index,
        key: s.IsExternal ? `/library/streams/${id}` : undefined,
        format: s.IsExternal ? 'srt' : undefined,
        language: s.Language,
        ...lang,
        title: s.Title,
        displayTitle: s.DisplayTitle,
        extendedDisplayTitle: s.DisplayTitle
      });
    }
  }
  return out;
}

// ---- Source et decision ---------------------------------------------------------------------

/** Version demandee : mediaIndex (ordre de la fiche) ou mediaID, sinon la premiere. */
function versionOf(profile, uuid, q) {
  const list = versions.get(`${profile.id}|${uuid}`) || [];
  const byId = q.mediaID && keys.uuidOf(q.mediaID);
  if (byId) return byId;
  const i = parseInt(q.mediaIndex, 10);
  if (Number.isInteger(i) && list[i]) return list[i];
  return list[0] || null;
}

/**
 * Version que l'appareil est en train de lire, quand il demande une conversion (palier de qualite)
 * sans autre version precise : Plex redemande parfois la premiere de la fiche au lieu de celle en cours.
 */
function playedVersion(req, uuid, q) {
  if (String(q.directPlay ?? '1') !== '0' || q.mediaID || (parseInt(q.mediaIndex, 10) || 0) > 0) return null;
  if (!playing.get(`${req.profile.id}|${req.plex.clientId}|${uuid}`)) return null;
  const msid = sessionOf(req, uuid)?.msid;
  return msid && (versions.get(`${req.profile.id}|${uuid}`) || []).includes(msid) ? msid : null;
}

/**
 * Prepare la lecture d'un element pour une app : source (PlaybackInfo de Stremfin) et decision.
 * Renvoie { uuid, d (fiche), src (MediaSource), partN, direct, hlsId, msid } ou null.
 */
async function preparePlay(req, uuid, q) {
  const p = req.profile;
  const entry = ids.get(uuid);
  if (entry?.kind === 'recording') {
    const pick = picks.get(`${p.id}|${keys.keyOf(uuid)}`) || {};
    const request = deviceRequest(req, q);
    if (Number.isInteger(pick.audio)) request.AudioStreamIndex = pick.audio;
    const play = await require('./dvr').preparePlay(req, entry, request);
    return play && { ...play, pick };
  }
  let d = await jlib.itemDto(p, uuid);
  if (!d || !(d.Type === 'Movie' || d.Type === 'Episode')) return null;
  if (!versions.get(`${p.id}|${d.Id}`)) rememberVersions(p, d.Id, await jplay.versionSources(p, d.Id));
  const wanted = playedVersion(req, d.Id, q) || versionOf(p, d.Id, q);
  const request = deviceRequest(req, q);
  const partN0 = wanted ? keys.keyOf(wanted) : null;
  const pick = partN0 ? picks.get(`${p.id}|${partN0}`) : null;
  if (pick && Number.isInteger(pick.audio)) request.AudioStreamIndex = pick.audio;
  if (pick && Number.isInteger(pick.sub)) request.SubtitleStreamIndex = pick.sub;
  // Les sous-titres du fichier sont envoyes pendant une conversion : une version plus legere doit les avoir.
  request.KeepSubtitle = true;
  // Analyse de cette version deja lancee par la fiche : on l'attend plutot que de la refaire.
  const pending = wanted && analysing.get(analysedKey(p, wanted));
  if (pending) await pending;
  const info = await jplay.playbackInfo(p, '', d.Id, wanted || undefined, request);
  const src = info.MediaSources?.[0];
  if (!src) return { uuid: d.Id, d, src: null };
  const partN = keys.keyOf(src.Id);
  if (partN !== partN0 && pick) picks.set(`${p.id}|${partN}`, pick);
  if (src.MediaStreams?.length && info.tracked) analysed.set(analysedKey(p, src.Id), src);
  const hlsId = src.TranscodingUrl ? (src.TranscodingUrl.match(/\/hls\/([0-9a-f]{32})\//) || [])[1] : null;
  const sub = hlsId && chosenSubtitle(src, picks.get(`${p.id}|${partN}`));
  if (sub && !sub.IsExternal && isTextSub(sub)) hls.withSubtitle(hlsId, sub.Index);
  return { uuid: d.Id, d, src, partN, msid: src.Id, direct: !hlsId, hlsId, pick: picks.get(`${p.id}|${partN}`) || {} };
}

/** Sous-titre choisi pour une source (piste MediaStream), ou null. */
function chosenSubtitle(src, pick) {
  const i = Number.isInteger(pick?.sub) ? pick.sub : src?.DefaultSubtitleStreamIndex;
  return (src?.MediaStreams || []).find((s) => s.Type === 'Subtitle' && s.Index === i) || null;
}

const isTextSub = (s) => ['srt', 'ass', 'ssa', 'vtt', 'mov_text', 'text'].includes(SUB_CODEC[String(s.Codec || '').toLowerCase()] || String(s.Codec || '').toLowerCase());

/** Derniere session de lecture d'un titre sur l'appareil de la requete (version vraiment lue), ou undefined. */
function sessionOf(req, uuid) {
  return sessions.values().filter((s) => s.uuid === uuid && s.profileId === req.profile.id && s.viewer?.device === req.plex.clientId).at(-1);
}

function sessionKey(req, q) {
  return String(q.session || req.plex.sessionId || req.plex.clientId || 'default');
}

/** Element de reponse "decision" / file de lecture : fiche + version avec ses pistes. */
function playMeta(req, play) {
  const L = lib();
  const m = play.meta || L.toMeta(play.d, { full: false });
  const media = play.meta ? play.meta.Media[0] : L.mediaOf(play.d, [play.src])[0];
  const part = media.Part[0];
  part.Stream = streamsOf(play.partN, play.src, play.pick, media.bitrate);
  if (play.direct) {
    part.decision = 'directplay';
    media.selected = true;
  } else {
    // Comme PMS : la reponse decrit le flux envoye (codecs, taille, debit), pas le fichier d'origine.
    const out = hls.output(play.hlsId);
    media.protocol = 'hls';
    media.selected = true;
    part.decision = 'transcode';
    part.protocol = 'hls';
    if (out) {
      const h = out.height || 0;
      Object.assign(media, {
        container: out.container,
        videoCodec: out.videoCodec,
        audioCodec: out.audioCodec,
        audioChannels: out.audioChannels,
        width: out.width,
        height: out.height,
        videoResolution: h ? (h > 1100 ? '4k' : h > 760 ? '1080' : h > 500 ? '720' : 'sd') : media.videoResolution,
        bitrate: out.bitrate ? Math.round(out.bitrate / 1000) : media.bitrate,
        optimizedForStreaming: true
      });
      if (!out.copyVideo || out.lighter) media.videoProfile = undefined;
      part.container = out.container;
      part.optimizedForStreaming = true;
    }
    for (const s of part.Stream) {
      if (s.streamType === 3 && !s.key) {
        // Sous-titre du fichier : texte envoye a part (universal/subtitles), image impossible a envoyer.
        if (!s.selected) continue;
        if (isTextSub({ Codec: s.codec })) Object.assign(s, { decision: 'transcode', location: 'segments-subs', codec: 'srt', format: 'srt' });
        else s.decision = 'ignore';
        continue;
      }
      const copied = s.streamType === 1 ? out?.copyVideo : s.streamType === 2 ? out?.copyAudio : true;
      s.decision = copied ? 'copy' : 'transcode';
      if (out && s.streamType === 1 && (!copied || out.lighter)) Object.assign(s, { codec: out.videoCodec, width: out.width, height: out.height, bitrate: media.bitrate, bitDepth: copied ? undefined : 8, profile: undefined, colorTrc: undefined, DOVIPresent: undefined });
      if (out && s.streamType === 2 && s.selected && (!copied || out.lighter)) Object.assign(s, { codec: out.audioCodec, channels: out.audioChannels, audioChannelLayout: undefined });
      s.location = s.streamType === 3 ? 'sidecar' : 'segments-' + (s.streamType === 1 ? 'video' : 'audio');
    }
  }
  media.Part = [part];
  m.Media = [media];
  return m;
}

// ---- Routes ---------------------------------------------------------------------------------

/** Routes accessibles sans jeton (le lecteur ne le renvoie pas toujours ; identifiants non devinables). */
function publicRoutes(app) {
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // Flux direct d'une version : /library/parts/N/horodatage/file.ext
  const part = wrap(async (req, res) => {
    const msid = keys.uuidOf(req.params.n);
    if (!msid) return res.status(404).end();
    // Jeton accepte, ou adresse signee (lecteurs qui ne renvoient pas le jeton).
    if (!req.profile && !keys.partSigOk(msid, req.params.ts)) return res.status(401).end();
    const e = ids.get(msid);
    // Enregistrement : a son profil seulement (ou par son adresse signee).
    if (e?.kind === 'recording' && e.data.profileId !== req.profile?.id && !keys.partSigOk(msid, req.params.ts)) return res.status(404).end();
    const itemId = e?.kind === 'quality' ? e.data.itemUuid : msid;
    const src = e?.kind === 'recording' ? require('./dvr').fileOf(e) : await jplay.resolveSource(req, itemId, msid);
    if (!src) return res.status(404).end();
    if (!src.clip) {
      // Lecteur qui ne renvoie ni jeton ni appareil : celui de la decision de lecture.
      const known = [...new Map(sessions.values().filter((s) => s.msid === msid && s.viewer).map((s) => [s.viewer.device, s.viewer])).values()];
      const viewer = activity.viewer() || (known.length === 1 ? known[0] : null);
      if (!activity.enter(viewer, src.uuid || itemId, req.method === 'HEAD' ? {} : { res })) return res.status(503).end();
    }
    try {
      await jplay.pipe(req, res, src);
    } catch (err) {
      log(`flux injoignable : ${err.message}`);
      if (!res.headersSent) res.status(502).end();
    }
  });
  app.get('/library/parts/:n/:ts/:file', part);
  app.head('/library/parts/:n/:ts/:file', part);

  // Conversion HLS : liste et segments de la session (identifiant non devinable).
  app.get('/video/:/transcode/universal/session/:s/base/index.m3u8', wrap(async (req, res) => {
    const s = hls.get(req.params.s, res);
    if (!s) return res.status(404).end();
    const text = await hls.playlist(s);
    if (!text) return res.status(503).end();
    res.type('application/vnd.apple.mpegurl').setHeader('Cache-Control', 'no-store');
    res.send(text);
  }));
  app.get('/video/:/transcode/universal/session/:s/base/init.mp4', wrap(async (req, res) => {
    const s = hls.get(req.params.s);
    const file = s && (await hls.init(s));
    if (!file) return res.status(404).end();
    res.type('video/mp4').sendFile(file);
  }));
  app.get('/video/:/transcode/universal/session/:s/base/:file', wrap(async (req, res) => {
    const s = hls.get(req.params.s, res);
    const m = String(req.params.file).match(/^(\d+)\.(ts|mp4)$/);
    if (!s || !m) return res.status(404).end();
    const file = await hls.segment(s, parseInt(m[1], 10));
    if (!file) return res.status(404).end();
    res.type(m[2] === 'ts' ? 'video/mp2t' : 'video/mp4').setHeader('Cache-Control', 'no-store');
    res.sendFile(file);
  }));
}

function routes(app) {
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const L = lib();
  const qOf = (req) => {
    const out = {};
    for (const [k, v] of Object.entries(req.query || {})) out[k] = Array.isArray(v) ? v[0] : v;
    return out;
  };

  // Sous-titre externe (addons de sous-titres).
  app.get(['/library/streams/:id', '/library/streams/:id.:ext'], (req, res) => {
    const id = parseInt(req.params.id, 10);
    const partN = Math.floor(id / STREAM_BASE);
    const msid = keys.uuidOf(partN);
    if (!msid) return res.status(404).end();
    req.params = { msid, index: String(id % STREAM_BASE), ext: req.params.ext || 'srt' };
    return jplay.subtitle(req, res);
  });

  // Decision : lecture directe ou conversion, avec les pistes de la version.
  app.get(['/video/:/transcode/universal/decision', '/music/:/transcode/universal/decision'], wrap(async (req, res) => {
    const q = qOf(req);
    if (require('./livetv').isLivePath(q.path || q.key)) return require('./livetv').decision(req, res, q);
    const uuid = itemFromPath(q.path || q.key);
    if (!uuid) return res.status(400).end();
    const full = activity.ask(activity.viewer());
    const play = full ? {} : await preparePlay(req, uuid, q);
    if (!play) return res.status(404).end();
    const base = { identifier: L.LIB_ID, allowSync: false, mediaTagPrefix: '/system/bundle/media/flags/', mediaTagVersion: 1700000000 };
    if (full) {
      const why = activity.refused(activity.viewer(), full);
      return send(req, res, { ...base, generalDecisionCode: 2000, generalDecisionText: why, directPlayDecisionCode: 3000, directPlayDecisionText: why, transcodeDecisionCode: 4000, transcodeDecisionText: why });
    }
    if (!play.src) {
      return send(req, res, { ...base, generalDecisionCode: 2000, generalDecisionText: 'Neither direct play nor conversion is available.', directPlayDecisionCode: 3000, directPlayDecisionText: 'No source available.', transcodeDecisionCode: 4000, transcodeDecisionText: 'No source available.' });
    }
    sessions.set(sessionKey(req, q), { uuid: play.uuid, msid: play.msid, hlsId: play.hlsId, partN: play.partN, profileId: req.profile.id, viewer: activity.viewer() });
    const meta = playMeta(req, play);
    const codes = play.direct
      ? { generalDecisionCode: 1000, generalDecisionText: 'Direct play OK.', directPlayDecisionCode: 1000, directPlayDecisionText: 'Direct play OK.' }
      : { generalDecisionCode: 1001, generalDecisionText: 'Direct play not available; Conversion OK.', directPlayDecisionCode: 3000, directPlayDecisionText: 'App cannot direct play this item.', transcodeDecisionCode: 1001, transcodeDecisionText: 'Direct play not available; Conversion OK.' };
    send(req, res, { ...base, ...codes, librarySectionID: meta.librarySectionID, Metadata: [meta] });
  }));

  // Demarrage de la conversion : liste principale HLS.
  app.get('/video/:/transcode/universal/start.m3u8', wrap(async (req, res) => {
    const q = qOf(req);
    if (require('./livetv').isLivePath(q.path || q.key)) return require('./livetv').start(req, res, q);
    const uuid = itemFromPath(q.path || q.key);
    if (!uuid) return res.status(400).end();
    if (!activity.enter(activity.viewer(), uuid, { res })) return res.status(503).end();
    let sess = sessions.get(sessionKey(req, q));
    let s = sess?.uuid === uuid && sess.hlsId ? hls.get(sess.hlsId) : null;
    if (!s) {
      // Pas de decision avant (ou lecture directe refusee par l'app) : conversion forcee.
      const play = await preparePlay(req, uuid, { ...q, directPlay: '0' });
      if (!play?.hlsId) return res.status(play?.src ? 500 : 404).end();
      sess = { uuid: play.uuid, msid: play.msid, hlsId: play.hlsId, partN: play.partN, profileId: req.profile.id, viewer: activity.viewer() };
      sessions.set(sessionKey(req, q), sess);
      s = hls.get(play.hlsId);
    }
    if (!s) return res.status(404).end();
    const master = await hls.master(s);
    res.type('application/vnd.apple.mpegurl').setHeader('Cache-Control', 'no-store');
    res.send(master.replace('main.m3u8', `session/${s.id}/base/index.m3u8`));
  }));
  // Sous-titre choisi pendant une conversion (l'app le demande a part). Sans sous-titre a envoyer :
  // reponse vide, une erreur arreterait la lecture.
  app.get('/video/:/transcode/universal/subtitles', wrap(async (req, res) => {
    const q = qOf(req);
    const uuid = itemFromPath(q.path || q.key);
    const sess = sessions.get(sessionKey(req, q)) || sessionOf(req, uuid);
    const s = sess?.profileId === req.profile.id && sess.hlsId ? hls.get(sess.hlsId) : null;
    if (s && Number.isInteger(s.subtitle)) return hls.sendSubtitle(s, res);
    const src = sess?.msid && analysed.get(analysedKey(req.profile, sess.msid));
    const sub = src && chosenSubtitle(src, picks.get(`${req.profile.id}|${sess.partN}`));
    if (sub?.IsExternal) {
      req.params = { msid: sess.msid, index: String(sub.Index), ext: 'srt' };
      return jplay.subtitle(req, res);
    }
    res.type('application/x-subrip; charset=utf-8').send('');
  }));
  // DASH (app web Plex) : pas pris en charge, l'app se rabat sur la lecture directe ou HLS.
  app.get('/video/:/transcode/universal/start.mpd', (req, res) => res.status(400).end());
  app.all('/video/:/transcode/universal/ping', (req, res) => {
    const sess = sessions.get(sessionKey(req, qOf(req)));
    if (sess?.hlsId) hls.get(sess.hlsId);
    res.status(200).end();
  });
  app.all('/video/:/transcode/universal/stop', (req, res) => {
    const sess = sessions.get(sessionKey(req, qOf(req)));
    if (sess) hls.stopFor({ itemUuid: sess.uuid, profileId: sess.profileId, device: activity.viewer()?.device });
    res.status(200).end();
  });
  app.get('/transcode/sessions', (req, res) => send(req, res, { TranscodeSession: [] }));

  // Choix des pistes : PUT /library/parts/N?audioStreamID=..&subtitleStreamID=..
  app.put('/library/parts/:n', (req, res) => {
    const q = qOf(req);
    const n = parseInt(req.params.n, 10);
    const cur = { ...(picks.get(`${req.profile.id}|${n}`) || {}) };
    if (q.audioStreamID !== undefined) cur.audio = parseInt(q.audioStreamID, 10) % STREAM_BASE;
    if (q.subtitleStreamID !== undefined) cur.sub = Number(q.subtitleStreamID) > 0 ? parseInt(q.subtitleStreamID, 10) % STREAM_BASE : -1;
    picks.set(`${req.profile.id}|${n}`, cur);
    res.status(200).end();
  });

  // File de lecture.
  app.post('/playQueues', wrap(async (req, res) => {
    const q = qOf(req);
    const uri = decodeURIComponent(String(q.uri || ''));
    const uuid = itemFromPath(uri) || itemFromPath(q.key);
    if (!uuid) return res.status(400).end();
    const p = req.profile;
    const entry = ids.get(uuid);
    let items = [];
    let selected = 0;
    if (entry?.kind === 'series' || entry?.kind === 'season') {
      items = entry.kind === 'series' ? await jlib.episodesOf(p, uuid) : await jlib.episodesOf(p, entry.data.seriesUuid, { seasonId: uuid });
      const firstUnseen = items.findIndex((d) => !d.UserData?.Played);
      selected = firstUnseen > 0 ? firstUnseen : 0;
    } else if (entry?.kind === 'episode' && String(q.continuous || '1') !== '0') {
      const all = await jlib.episodesOf(p, entry.data.seriesUuid);
      const i = all.findIndex((d) => d.Id === uuid);
      items = i >= 0 ? all.slice(i, i + 50) : [await jlib.itemDto(p, uuid)];
    } else {
      items = [await jlib.itemDto(p, uuid)];
    }
    items = items.filter(Boolean);
    if (!items.length) return res.status(404).end();
    const id = crypto.randomInt(1, 2 ** 31 - 1);
    const queue = { id, profileId: p.id, uri: q.uri || '', items: items.map((d) => ({ itemId: nextQueueItem++, uuid: d.Id })), selected };
    queues.set(String(id), queue);
    await sendQueue(req, res, queue, items);
  }));
  app.get('/playQueues/:id', wrap(async (req, res) => {
    const queue = queues.get(req.params.id);
    if (!queue || queue.profileId !== req.profile.id) return res.status(404).end();
    const items = await Promise.all(queue.items.map((x) => jlib.itemDto(req.profile, x.uuid)));
    await sendQueue(req, res, queue, items);
  }));
  app.put(['/playQueues/:id', '/playQueues/:id/items/:item/move', '/playQueues/:id/shuffle', '/playQueues/:id/unshuffle'], wrap(async (req, res) => {
    const queue = queues.get(req.params.id);
    if (!queue) return res.status(404).end();
    const items = await Promise.all(queue.items.map((x) => jlib.itemDto(req.profile, x.uuid)));
    await sendQueue(req, res, queue, items);
  }));
  app.delete(['/playQueues/:id', '/playQueues/:id/items/:item'], (req, res) => res.status(200).end());

  // Progression : /:/timeline (lecture, pause, arret), et l'ancien /:/progress.
  app.all(['/:/timeline', '/:/progress'], (req, res) => {
    const q = qOf(req);
    // TV en direct : garde la session de la chaine ouverte (ou la ferme a l'arret).
    if (/^\/livetv\/sessions\//.test(String(q.key || ''))) {
      require('./livetv').timeline(req, q);
      return send(req, res, { size: 0 });
    }
    // Numeros seulement (les programmes du guide ont des cles en texte).
    const uuid = (/^\d+$/.test(String(q.ratingKey || '')) && keys.uuidOf(q.ratingKey)) || itemFromPath(q.key);
    if (uuid) timeline(req, uuid, q);
    send(req, res, { size: 0 });
  });

  app.get('/status/sessions', (req, res) => send(req, res, { Metadata: [] }));
  app.get(['/status/sessions/history/all', '/history'], (req, res) => send(req, res, { Metadata: [] }));
  app.get('/library/metadata/:n/subtitles', (req, res) => send(req, res, { Stream: [] }));
}

// Marqueurs ajoutes aux elements de la file autour de l'element lu (le lecteur des apps Plex les
// prend dans la file de lecture, pas dans la fiche).
const QUEUE_MARKERS = 3;

async function sendQueue(req, res, queue, items) {
  const L = lib();
  const c = req.query?.center;
  const center = queue.items.findIndex((x) => String(x.itemId) === String(Array.isArray(c) ? c[0] : c));
  const from = center >= 0 ? center : queue.selected;
  const near = (d, i) => d && i >= from && i < from + QUEUE_MARKERS && (d.Type === 'Episode' || d.Type === 'Movie');
  const [markers, chapters] = await Promise.all([
    Promise.all(items.map((d, i) => (near(d, i) ? markersOf(d.Id).catch(() => []) : []))),
    Promise.all(items.map((d, i) => (near(d, i) ? chaptersOf(req.profile, d.Id, Math.round((d.RunTimeTicks || 0) / TICKS_PER_MS)) : [])))
  ]);
  const media = items[from] && near(items[from], from) ? await queueMedia(req.profile, items[from], sessionOf(req, items[from].Id)?.msid).catch(() => null) : null;
  const metas = items.map((d, i) => {
    const m = L.toMetas(req.profile, [d])[0];
    if (m) {
      if (i === from && media) m.Media = media;
      m.playQueueItemID = queue.items[i].itemId;
      if (markers[i].length) m.Marker = markers[i];
      if (chapters[i].length) m.Chapter = chapters[i];
    }
    return m;
  }).filter(Boolean);
  const sel = queue.items[queue.selected] || queue.items[0];
  send(req, res, {
    identifier: L.LIB_ID,
    mediaTagPrefix: '/system/bundle/media/flags/',
    mediaTagVersion: 1700000000,
    playQueueID: queue.id,
    playQueueSelectedItemID: sel.itemId,
    playQueueSelectedItemOffset: queue.selected,
    playQueueSelectedMetadataItemID: String(keys.keyOf(sel.uuid)),
    playQueueShuffled: false,
    playQueueSourceURI: queue.uri,
    playQueueTotalCount: queue.items.length,
    playQueueVersion: 1,
    Metadata: metas
  });
}

/** Rapport de lecture (comme /Sessions/Playing de Jellyfin) : reprise, vu, statistiques, Trakt. */
function timeline(req, uuid, q) {
  const p = req.profile;
  const state = String(q.state || 'playing');
  const key = `${p.id}|${req.plex.clientId}|${uuid}`;
  const sess = sessionOf(req, uuid);
  const body = { ItemId: uuid, PositionTicks: Number(q.time) * TICKS_PER_MS, IsPaused: state === 'paused', MediaSourceId: sess?.msid };
  if (!Number.isFinite(body.PositionTicks)) delete body.PositionTicks;
  const fakeReq = { app: 'Plex', tok: { client: req.plex.product || 'Plex', device: req.plex.deviceName || req.plex.device || 'Plex', device_id: req.plex.clientId }, authInfo: {} };
  let stage;
  if (state === 'stopped') {
    activity.stop(activity.viewer(), uuid);
    if (!playing.get(key)) return;
    playing.delete(key);
    stage = 'stopped';
  } else if (!playing.get(key)) {
    playing.set(key, true);
    stage = 'start';
  } else {
    playing.set(key, true);
    stage = 'progress';
  }
  try {
    jplay.report(p, body, stage, fakeReq);
  } catch (e) {
    log('rapport de lecture :', e.message);
  }
}

/** Marqueurs "passer l'intro" / generique (TheIntroDB), sans faire attendre la fiche. */
async function markersOf(uuid, maxWait = 1500) {
  const timeout = new Promise((r) => setTimeout(() => r([]), maxWait));
  const segs = await Promise.race([jplay.mediaSegments(uuid).catch(() => []), timeout]);
  const list = (segs || []).filter((s) => s.Type === 'Intro' || s.Type === 'Outro').sort((a, b) => a.StartTicks - b.StartTicks);
  const lastOutro = list.map((s) => s.Type).lastIndexOf('Outro');
  return list
    .map((s, i) => ({
      id: keys.keyOf(ids.uuidOf(`${uuid}|marker|${i}`)),
      type: s.Type === 'Intro' ? 'intro' : 'credits',
      startTimeOffset: Math.round(s.StartTicks / TICKS_PER_MS),
      endTimeOffset: Math.round(s.EndTicks / TICKS_PER_MS),
      final: i === lastOutro
    }));
}

/**
 * Chapitres du fichier au format Plex (balises Chapter, sans image), connus apres une premiere
 * lecture ou la lecture des pistes de la fiche. durationMs : fin du dernier chapitre.
 */
async function chaptersOf(profile, uuid, durationMs = 0) {
  const ch = await jplay.fileChapters(profile, uuid).catch(() => []);
  return ch.map((c, i) => {
    const next = ch[i + 1];
    const end = c.end != null ? c.end * 1000 : next ? next.start * 1000 : durationMs || c.start * 1000;
    return {
      id: keys.keyOf(ids.uuidOf(`${uuid}|chapter|${i}`)),
      index: i + 1,
      startTimeOffset: Math.round(c.start * 1000),
      endTimeOffset: Math.round(Math.max(end, c.start * 1000)),
      tag: jplay.chapterName(c, i)
    };
  });
}

module.exports = { publicRoutes, routes, markersOf, chaptersOf, rememberVersions, streamsOf, fillStreams };
