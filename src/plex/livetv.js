// TV en direct dans les apps Plex : le fournisseur de guide ("Live TV & DVR") de Plex Media
// Server, alimente par les sources IPTV du profil (chaines, guide des programmes, groupes).
// Forme des reponses : specification officielle de PMS (developer.plex.tv/pms) et ses exemples.
//  - /media/providers : un fournisseur tv.plex.providers.epg.xmltv:1 (onglets "En ce moment" et
//    "Guide", filtres du guide = groupes de chaines) ;
//  - /livetv/dvrs : un DVR (Stremfin) ;
//  - {fournisseur}/lineups/dvr/channels, /grid, /hubs/discover, /watchnow, /metadata : chaines
//    et programmes ;
//  - POST /livetv/dvrs/1/channels/{chaine}/tune : ouvre une session de lecture, lue ensuite en
//    HLS a /livetv/sessions/{session}/{lecteur}/index.m3u8 (ou par le transcodeur universel).
// Rien n'est simule cote abonnement : les fonctions du compte (ownerFeatures) restent celles que
// donne plex.tv. C'est l'app qui decide d'afficher ou non la TV en direct.
const crypto = require('crypto');
const config = require('../config');
const activity = require('../activity');
const ids = require('../ids');
const store = require('../iptv/store');
const epg = require('../iptv/epg');
const relay = require('../iptv/relay');
const sources = require('../iptvSources');
const hls = require('../transcode/hls');
const keys = require('./keys');
const { send, wantsJson } = require('./encode');

const PORT = Number(process.env.PORT) || 8096;
const DVR_KEY = '1';
const PROVIDER = `tv.plex.providers.epg.xmltv:${DVR_KEY}`;
const P = `/${PROVIDER}`;
// Meme chemin pour les routes Express : le ":" y serait pris pour un parametre.
const R = P.replace(':', String.fromCharCode(92) + ':');

function log(...a) {
  console.log(new Date().toISOString(), '[plex-tv]', ...a);
}

const jl = () => require('../jellyfin/livetv');
const sec = (ms) => Math.floor(ms / 1000);

/** Le profil a-t-il des chaines (sources IPTV) ? */
function enabledFor(profile) {
  return !!profile && jl().hasChannels(profile);
}

// ---- Chaines -------------------------------------------------------------------------------

// Chaines visibles du profil, numerotees (numero de la source, sinon position), gardees 30 s.
const lineupMemo = new Map();
function lineup(profile) {
  const hit = lineupMemo.get(profile.id);
  if (hit && Date.now() - hit.at < 30e3) return hit;
  const { items } = store.visible(sources.liveSourcesFor(profile));
  const list = items.map((r, i) => ({ r, vcn: String(r.number || i + 1) }));
  const out = { at: Date.now(), list, byUuid: new Map(list.map((c) => [c.r.uuid, c])), byVcn: new Map(list.map((c) => [c.vcn, c])) };
  lineupMemo.set(profile.id, out);
  return out;
}

/** Chaine d'un identifiant envoye par l'app (uuid de la chaine, ou numero). */
function channelOf(profile, id) {
  const l = lineup(profile);
  const v = decodeURIComponent(String(id || ''));
  return l.byUuid.get(ids.norm(v)) || l.byVcn.get(v) || null;
}

function channelNode(c) {
  const hd = c.r.merged ? ['4k', 'hdr', 'fhd', 'hd'].includes(c.r.quality) : /\b(hd|fhd|uhd|4k)\b/i.test(c.r.name);
  return { id: c.r.uuid, gridKey: c.r.uuid, vcn: c.vcn, isHd: hd ? 1 : undefined, thumb: c.r.logo || undefined, title: c.r.name, callSign: c.r.name, language: 'fr' };
}

// ---- Programmes ----------------------------------------------------------------------------

/** Programme de remplissage (chaine sans guide) : un bloc de 2 h, cle "f<chaine><debut en s>". */
const FILL = 2 * 3600e3;
function fillerAt(c, at) {
  const start = Math.floor(at / FILL) * FILL;
  return { start, stop: start + FILL, title: c.r.name, descr: '', categories: [], filler: true };
}
const fillerKey = (c, p) => `f${c.r.uuid}${sec(p.start)}`;

/** Programme d'une cle de fiche : { c, p } ou null. */
function programOf(profile, key) {
  const k = decodeURIComponent(String(key || ''));
  const m = k.match(/^f([0-9a-f]{32})(\d+)$/);
  if (m) {
    const c = channelOf(profile, m[1]);
    return c ? { c, p: fillerAt(c, Number(m[2]) * 1000) } : null;
  }
  const x = recallProgram(profile, k);
  if (!x) return null;
  const c = lineup(profile).byUuid.get(x.r.uuid);
  return c ? { c, p: x.p } : null;
}

/**
 * Programme d'un id du guide. Apres un redemarrage, les ids servis sont oublies alors que l'app garde
 * son guide : l'id est retrouve en parcourant le guide des chaines du profil (d'hier a dans 8 jours),
 * le jour en cours d'abord.
 */
const unknownIds = new Map(); // id introuvable -> heure (pas de nouvelle recherche pendant une minute)
function recallProgram(profile, uuid) {
  const x = jl().programByUuid(uuid);
  if (x || !profile || !/^[0-9a-f]{32}$/.test(uuid || '')) return x || null;
  const day = 864e5;
  const now = Date.now();
  if (now - (unknownIds.get(`${profile.id}|${uuid}`) || 0) < 60e3) return null;
  for (const [from, to] of [[now - day / 4, now + day], [now + day, now + 8 * day], [now - day, now - day / 4]]) {
    for (const c of lineup(profile).list) {
      for (const p of epg.programs(c.r, from, to)) {
        if (jl().programUuid(c.r.uuid, p.start) !== uuid) continue;
        jl().remember(uuid, { chan: c.r.uuid, start: p.start });
        return jl().programByUuid(uuid);
      }
    }
  }
  if (unknownIds.size > 500) unknownIds.clear();
  unknownIds.set(`${profile.id}|${uuid}`, now);
  return null;
}

/** Element Plex (Video : film ou episode) d'un programme, avec sa chaine dans Media. */
/** Numero stable d'une chaine (channelID : un entier, pas le numero de chaine). */
const chanNum = (uuid) => parseInt(crypto.createHash('sha1').update(`chan:${uuid}`).digest('hex').slice(0, 7), 16);

// Images du guide en http sur un serveur qui sait aussi repondre en https (les apps Android
// refusent souvent les images non chiffrees).
const HTTPS_HOSTS = /^http:\/\/(static-cdn\.tv\.sfr\.net)\//i;
const secureImage = (u) => (u && HTTPS_HOSTS.test(u) ? u.replace(/^http:/i, 'https:') : u);

// Images du guide et logos : adresse du serveur, de la forme des jaquettes de la bibliotheque
// (/library/metadata/<n>/thumb/<marque>), redirigee vers l'image. Les apps Android TV ne chargent
// sur l'accueil que les images du serveur ; la marque (adresse signee) evite tout autre renvoi.
const imgSecret = () => config.get().plex?.partSecret || 'stremfin';
const imgSign = (d) => crypto.createHmac('sha256', imgSecret()).update(d).digest('base64url').slice(0, 12);
function serverImage(u) {
  if (!u || !/^https?:\/\//i.test(u)) return u || undefined;
  const d = Buffer.from(u).toString('base64url');
  const n = parseInt(crypto.createHash('sha1').update(u).digest('hex').slice(0, 7), 16);
  return `/library/metadata/${n}/thumb/${imgSign(d)}.${d}`;
}
/** Adresse d'origine d'une marque fabriquee par serverImage(), sinon null. */
function imageOfMark(mark) {
  const m = /^([\w-]{12})\.([\w-]+)$/.exec(String(mark || ''));
  if (!m || imgSign(m[2]) !== m[1]) return null;
  const u = Buffer.from(m[2], 'base64url').toString('utf8');
  return /^https?:\/\//i.test(u) ? u : null;
}

function programMeta(c, p, profile) {
  const now = Date.now();
  const uuid = p.filler ? fillerKey(c, p) : jl().programUuid(c.r.uuid, p.start);
  // Programme retenu (fiche demandee ensuite par l'app), comme pour les apps Emby.
  if (!p.filler) jl().remember(uuid, { chan: c.r.uuid, start: p.start });
  const f = p.filler ? {} : jl().flagsOf(p);
  const movie = !!f.IsMovie;
  const onAir = p.start <= now && p.stop > now;
  const icon = serverImage(secureImage(p.icon));
  const logo = serverImage(c.r.logo);
  const image = icon || logo;
  const m = {
    _el: 'Video',
    ratingKey: uuid,
    key: `${P}/metadata/${uuid}`,
    guid: `stremfin://program/${uuid}`,
    type: movie ? 'movie' : 'episode',
    title: !movie && p.subtitle ? p.subtitle : p.title,
    summary: p.descr || '',
    thumb: image,
    art: icon,
    duration: p.stop - p.start,
    addedAt: sec(p.start),
    onAir: onAir ? true : undefined,
    skipParent: movie ? undefined : true,
    Genre: (p.categories || []).map((t) => ({ tag: t })),
    Media: [
      {
        id: parseInt(crypto.createHash('sha1').update(uuid).digest('hex').slice(0, 7), 16),
        beginsAt: sec(p.start),
        endsAt: sec(p.stop),
        duration: p.stop - p.start,
        onAir: onAir ? true : undefined,
        protocol: 'livetv',
        channelIdentifier: c.r.uuid,
        channelID: chanNum(c.r.uuid),
        channelCallSign: c.r.name,
        channelTitle: c.r.name,
        channelThumb: c.r.logo || undefined,
        channelArt: c.r.logo || undefined,
        channelVcn: c.vcn,
        gridKey: c.r.uuid
      }
    ]
  };
  if (!movie) {
    // Episode : titre de l'emission (grandparent) ; saison et numero seulement s'ils sont connus.
    Object.assign(m, { grandparentTitle: p.title, grandparentThumb: image, grandparentKey: `${P}/metadata/${uuid}`, grandparentRatingKey: uuid });
    if (p.season) Object.assign(m, { parentIndex: p.season, parentTitle: `Saison ${p.season}` });
    if (p.episode) m.index = p.episode;
  }
  // Images aussi en liste (Image) : les apps Plex recentes s'en servent pour les cartes et le fond.
  const alt = m.grandparentTitle || m.title;
  m.Image = [];
  if (image) m.Image.push({ alt, type: 'coverPoster', url: image }, { alt, type: 'snapshot', url: image });
  if (icon) m.Image.push({ alt, type: 'background', url: icon });
  if (!m.Image.length) delete m.Image;
  if (!p.filler) require('./dvr').stamp(profile, m, c.r.uuid, p);
  return m;
}

/** Programmes d'une chaine entre deux instants (remplissage si elle n'a pas de guide). */
function programsOf(c, from, to, { fill = true } = {}) {
  const list = epg.programs(c.r, from, to);
  if (list.length || !fill) return list;
  const out = [];
  for (let t = Math.floor(from / FILL) * FILL; t < to; t += FILL) out.push(fillerAt(c, t));
  return out;
}

/** Programme en cours d'une chaine (ou remplissage). */
function airing(c) {
  return epg.airing(c.r) || fillerAt(c, Date.now());
}

// ---- Fournisseur (/media/providers) --------------------------------------------------------

function provider(req) {
  const groups = store.visibleGroups(sources.liveSourcesFor(req.profile));
  const canRecord = require('./dvr').canRecord(req.profile);
  return {
    id: 1,
    parentID: Number(DVR_KEY),
    identifier: PROVIDER,
    providerIdentifier: 'tv.plex.providers.epg.xmltv',
    title: 'Live TV & DVR',
    types: 'video',
    protocols: 'livetv',
    epgSource: 'XMLTV',
    friendlyName: config.get().settings.serverName || 'Stremfin',
    Feature: [
      {
        type: 'content',
        key: `${P}/sections`,
        Directory: [
          {
            id: PROVIDER,
            hubKey: `${P}/hubs/discover`,
            title: 'Live TV & DVR',
            Pivot: [
              { id: 'dvr.whatson', key: `${P}/hubs/discover`, type: 'hub', title: "What's On", context: 'content.dvr.discover', symbol: 'star' },
              { id: 'dvr.guide', key: 'view://dvr/guide', type: 'view', title: 'Guide', context: 'content.dvr.guide', symbol: 'guide' },
              // Onglet des programmations (voir dvr.js).
              ...(canRecord ? [{ id: 'dvr.schedule', key: 'view://dvr/recording-schedule', type: 'view', title: 'DVR Schedule', context: 'content.dvr.schedule', symbol: 'schedule' }] : [])
            ]
          },
          { type: 'mixed', key: `${P}/watchnow`, title: 'Guide', icon: '/:/resources/dvr/dvr-watchnow-icon.png' }
        ]
      },
      { type: 'search', key: `${P}/hubs/search` },
      { type: 'metadata', key: `${P}/metadata` },
      { type: 'livetv', key: '/livetv/dvrs' },
      // Bouton Enregistrer des apps (sans key, comme PMS).
      ...(canRecord ? [{ type: 'subscribe', flavor: 'record' }] : []),
      { type: 'imagetranscoder', key: '/photo/:/transcode' },
      { type: 'promoted', key: `${P}/hubs/discover?promoted=1&includeTypeFirst=1` },
      {
        type: 'grid',
        key: `${P}/grid`,
        // Filtres du guide : les groupes de chaines (memes noms et ordre que dans l'admin).
        GridChannelFilter: groups.map((g) => ({ key: `${P}/lineups/dvr/channels?genre=${encodeURIComponent(`${g.source}|${g.key}`)}`, title: g.name, genreRatingKey: `${g.source}|${g.key}` }))
      },
      { type: 'timeline', key: '/:/timeline', scrobbleKey: '/:/scrobble', unscrobbleKey: '/:/unscrobble' }
    ]
  };
}

/** DVR annonce (un seul : les chaines du profil). epgIdentifier et lineup relient le DVR au fournisseur
 *  du guide : sans eux, les apps Android plantent apres le reglage (fournisseur introuvable). */
function dvrNode(req) {
  const p = config.get().plex;
  const name = config.get().settings.serverName || 'Stremfin';
  const l = lineup(req.profile).list;
  return {
    key: DVR_KEY,
    epgIdentifier: PROVIDER,
    uuid: `${p.machineId}-livetv`,
    language: 'fra',
    country: 'FRA',
    lineup: `lineup://${PROVIDER}/dvr`,
    lineupTitle: name,
    refreshedAt: sec(Date.now()),
    Device: [
      {
        key: DVR_KEY,
        parentID: DVR_KEY,
        make: 'Stremfin',
        model: 'IPTV',
        modelNumber: 'IPTV',
        protocol: 'livetv',
        sources: 'IPTV',
        state: '1',
        status: '1',
        tuners: String(Math.max(1, ...sources.liveSourcesFor(req.profile).map((id) => relay.totalLimit(sources.byId(id)) || 1))),
        title: name,
        uri: `device://tv.plex.grabbers.stremfin/${DVR_KEY}`,
        uuid: `${p.machineId}-livetv-device`,
        lastSeenAt: sec(Date.now()),
        ChannelMapping: l.map((c) => ({ channelKey: c.r.uuid, deviceIdentifier: c.vcn, enabled: '1', lineupIdentifier: c.vcn }))
      }
    ]
  };
}

// ---- Sessions de lecture -------------------------------------------------------------------

// Session : jeton de relay (non devinable) -> chaine, profil, lecteur, conversion eventuelle.
const live = new Map();
setInterval(() => {
  for (const [k, s] of live) if (Date.now() - s.at > 6 * 3600e3) live.delete(k);
}, 60e3).unref();

const LIVE_PATH = /^\/livetv\/sessions\/([0-9a-f]{32})/;
function isLivePath(v) {
  return LIVE_PATH.test(String(v || ''));
}
function liveOf(v) {
  const m = String(v || '').match(LIVE_PATH);
  const s = m && live.get(m[1]);
  if (s) s.at = Date.now();
  return s || null;
}

/** Ouvre une session sur une chaine : analyse du flux (pistes), comme pour les apps Emby. */
async function tune(profile, c) {
  const src = sources.byId(c.r.source);
  const mode = sources.modeFor(profile, c.r.source);
  let isHls = /\.m3u8(\?|$)/i.test(c.r.url);
  const id = relay.newSession({ channel: c.r.uuid, source: c.r.source, profileId: profile.id, mode, name: c.r.name });
  let info;
  try {
    info = await jl().probe(c.r, id, isHls);
    // Portail Stalker : le vrai format n'est connu qu'a la premiere ouverture (voir jellyfin/livetv).
    const now = info.guessed && src?.kind === 'stalker' ? store.channel(c.r.uuid) : null;
    if (now && now.url !== c.r.url) {
      isHls = /\.m3u8(\?|$)/i.test(now.url);
      info = await jl().probe(now, id, isHls);
    }
  } catch (e) {
    if (e instanceof relay.LimitError) throw e;
    info = { streams: jl().GUESS, guessed: true };
  }
  const s = { id, consumer: '0', chan: c.r.uuid, profileId: profile.id, mode, isHls, src, streams: info.streams, bitrate: info.bitrate, at: Date.now(), startedAt: Date.now(), name: c.r.name, hlsId: null, viewer: activity.viewer() };
  live.set(id, s);
  // Decoupage lance tout de suite : l'app ne demande la liste qu'environ une demi-seconde plus tard.
  if (src && !isHls && !jl().providerHls(c.r, src) && hls.available({ copyOnly: true })) hls.warm(remuxOf(s, c.r));
  return s;
}

/** Element de lecture d'une session (forme de PMS, comme Ether) : un clip "live", version HLS et pistes. */
function sessionMeta(profile, s) {
  const c = lineup(profile).byUuid.get(s.chan) || { r: store.channel(s.chan) || { uuid: s.chan, name: s.name }, vcn: '' };
  const p = airing(c);
  const logo = c.r.logo || undefined;
  const partN = keys.keyOf(s.id);
  const video = s.streams.find((x) => x.Type === 'Video') || {};
  const audio = s.streams.find((x) => x.Type === 'Audio') || {};
  const Stream = require('./playback').streamsOf(partN, { MediaStreams: s.streams, DefaultAudioStreamIndex: audio.Index });
  return {
    _el: 'Video',
    ratingKey: s.id,
    key: `/livetv/sessions/${s.id}`,
    guid: `plex://livetv/session/${s.id}`,
    type: 'clip',
    title: p.filler ? c.r.name : p.title,
    summary: p.descr || '',
    thumb: p.icon || logo,
    art: p.icon || logo,
    live: true,
    genuineMediaAnalysis: !s.guessed,
    Media: [
      {
        id: partN,
        uuid: s.id,
        origin: 'livetv',
        container: 'mpegts',
        protocol: 'hls',
        beginsAt: sec(s.startedAt || s.at),
        channelIdentifier: c.r.uuid,
        channelTitle: c.r.name,
        channelCallSign: c.r.name,
        channelVcn: c.vcn,
        channelThumb: logo,
        channelArt: logo,
        onAir: true,
        videoCodec: video.Codec,
        audioCodec: audio.Codec,
        audioChannels: audio.Channels,
        width: video.Width,
        height: video.Height,
        videoResolution: video.Height ? (video.Height >= 2000 ? '4k' : video.Height >= 1000 ? '1080' : video.Height >= 700 ? '720' : 'sd') : undefined,
        bitrate: s.bitrate ? Math.round(s.bitrate / 1000) : undefined,
        Part: [{ id: partN, key: `/livetv/sessions/${s.id}/${s.consumer}/index.m3u8`, container: 'mpegts', protocol: 'hls', decision: 'directplay', Stream }]
      }
    ]
  };
}

/** Apps natives (Android, iOS, tvOS, Apple) : reponse de reglage "native" de PMS. */
function nativeClient(req) {
  const pl = String(req.plex?.platform || req.get('X-Plex-Platform') || '').toLowerCase();
  const pr = String(req.plex?.product || req.get('X-Plex-Product') || '').toLowerCase();
  return ['android', 'ios', 'tvos'].includes(pl) || pr.includes('apple');
}

/** Element d'une session pour les apps natives : serveur d'origine (source) et type "live". */
function withSource(req, md) {
  return nativeClient(req) ? { ...md, source: `server://${config.get().plex.machineId}`, itemType: 'live' } : md;
}

/** Reponse du reglage : abonnement "roulant" avec son operation de capture (comme PMS et Ether). */
function tuneBody(req, s) {
  const md = sessionMeta(req.profile, s);
  const c = lineup(req.profile).byUuid.get(s.chan);
  const prog = c ? programMeta(c, airing(c)) : md;
  const machineId = config.get().plex.machineId;
  const subId = keys.keyOf(`sub:${s.id}`);
  const opKey = `/media/grabbers/operations/${s.id}`;
  if (nativeClient(req)) {
    const item = withSource(req, md);
    return {
      size: 1,
      MediaSubscription: [
        {
          key: String(subId),
          type: 4,
          title: s.name,
          channelIdentifier: s.chan,
          MediaGrabOperation: [{ key: opKey, id: s.id, mediaSubscriptionID: subId, mediaIndex: 0, status: 'inprogress', rolling: true, provider: machineId, Metadata: item }],
          Timeline: { Metadata: [prog] }
        }
      ]
    };
  }
  const op = { key: opKey, id: s.id, mediaSubscriptionID: String(subId), provider: PROVIDER, mediaIndex: 0, status: 'inprogress', rolling: true, Metadata: md };
  return { size: 1, identifier: PROVIDER, Metadata: [md], MediaSubscription: [{ key: s.id, type: 12, title: s.name, MediaGrabOperation: op, Timeline: { Metadata: [prog] } }] };
}

/** Reconditionnement en HLS (sans conversion) d'une chaine MPEG-TS, cree une fois par session. */
function remuxOf(s, r) {
  const known = s.hlsId && hls.get(s.hlsId);
  if (known) return known;
  const video = s.streams.find((x) => x.Type === 'Video');
  const audio = s.streams.find((x) => x.Type === 'Audio');
  const decision = { directPlay: false, reasons: ['ContainerNotSupported'], copyVideo: true, copyAudio: true, transcoding: { container: 'ts', videoCodec: 'h264', audioCodec: 'aac', maxAudioChannels: 8, maxBitrate: 0 } };
  const input = `http://127.0.0.1:${PORT}/Videos/${r.uuid}/live/stream.ts?ls=${s.id}&relay=1`;
  const url = hls.prepare({ itemUuid: r.uuid, msid: s.id, token: '', container: 'ts', live: true, input, runtime: 0, decision, audio, video, bitrate: s.bitrate, profileId: s.profileId, name: r.name });
  s.hlsId = url.match(/\/hls\/([0-9a-f]{32})\//)[1];
  return hls.get(s.hlsId);
}

/** Liste HLS de la session : celle du fournisseur (relayee ou lue a la source), sinon FFmpeg (copie). */
async function serveSession(req, res, s) {
  const r = store.channel(s.chan);
  const src = r && sources.byId(r.source);
  const rs = relay.session(s.id);
  if (!r || !src || !rs) return res.status(404).end();
  const up = jl().providerHls(r, src);
  if (up || s.isHls) {
    const urlOf = (v) => jl().providerHls(v, src) || v.url;
    // Chaine regroupee lue a la source : la premiere variante qui repond.
    const url = s.mode === 'none' && (await relay.sourceUrl(rs, r, src, urlOf));
    if (url) return res.redirect(302, url);
    return relay.serveChannelPlaylist(req, res, rs, r, src, `/livetv/sessions/${s.id}/${s.consumer}`, urlOf);
  }
  // Flux MPEG-TS sans version HLS : reconditionne en HLS par FFmpeg, sans conversion.
  if (!(s.hlsId && hls.get(s.hlsId)) && !hls.available({ copyOnly: true })) return res.status(503).send('FFmpeg indisponible');
  const h = remuxOf(s, r);
  res.redirect(302, `/video/:/transcode/universal/session/${h.id}/base/index.m3u8`);
}

function guard(res, fn) {
  return Promise.resolve()
    .then(fn)
    .catch((e) => {
      log(`flux : ${e.message}`);
      if (!res.headersSent) res.status(e instanceof relay.LimitError ? 503 : 502).send(e.message);
      else res.destroy();
    });
}

// ---- Transcodeur universel (path=/livetv/sessions/...) ---------------------------------------

/** Decision : la chaine est servie en HLS (pistes copiees). */
function decision(req, res, q) {
  const s = liveOf(q.path || q.key);
  if (!s || s.profileId !== req.profile.id) return res.status(404).end();
  const m = sessionMeta(req.profile, s);
  const part = m.Media[0].Part[0];
  part.decision = 'transcode';
  for (const st of part.Stream) {
    st.decision = 'copy';
    st.location = 'segments-' + (st.streamType === 1 ? 'video' : 'audio');
  }
  m.Media[0].selected = 1;
  send(req, res, {
    identifier: 'com.plexapp.plugins.library',
    allowSync: false,
    generalDecisionCode: 1001,
    generalDecisionText: 'Direct play not available; Conversion OK.',
    directPlayDecisionCode: 3000,
    directPlayDecisionText: 'Live TV is streamed over HLS.',
    transcodeDecisionCode: 1001,
    transcodeDecisionText: 'Direct play not available; Conversion OK.',
    Metadata: [m]
  });
}

/** Demarrage : liste principale qui renvoie a la liste de la session. */
function start(req, res, q) {
  const s = liveOf(q.path || q.key);
  if (!s || s.profileId !== req.profile.id) return res.status(404).end();
  const v = s.streams.find((x) => x.Type === 'Video') || {};
  const bw = Math.max(2e6, Number(s.bitrate) || 8e6);
  res.type('application/vnd.apple.mpegurl').setHeader('Cache-Control', 'no-store');
  res.send(['#EXTM3U', `#EXT-X-STREAM-INF:BANDWIDTH=${Math.round(bw)},RESOLUTION=${v.Width || 1920}x${v.Height || 1080}`, `/livetv/sessions/${s.id}/${s.consumer}/index.m3u8`, ''].join('\n'));
}

/** Minuteur de lecture : garde la session ouverte, ou la ferme a l'arret. */
function timeline(req, q) {
  const s = liveOf(q.key);
  if (!s) return;
  if (String(q.state) !== 'stopped') activity.touch(s.viewer, s.chan, { report: true, paused: q.state === 'paused' });
  else {
    activity.stop(s.viewer, s.chan);
    if (s.hlsId) hls.stopFor({ sessionId: s.hlsId }); // seulement la sienne : la chaine peut deja etre relancee
    live.delete(s.id);
    log(`${s.name} : lecture arrêtée`);
  }
}

// ---- Routes ----------------------------------------------------------------------------------

/** Listes HLS des sessions : sans jeton (le lecteur ne le renvoie pas toujours ; session non devinable). */
function publicRoutes(app) {
  const of = (req) => {
    const s = live.get(String(req.params.s));
    if (s) s.at = Date.now();
    return s && s.consumer === req.params.c ? s : null;
  };
  app.get('/livetv/sessions/:s/:c/index.m3u8', (req, res) =>
    guard(res, async () => {
      const s = of(req);
      if (!s) return res.status(404).end();
      if (!activity.enter(s.viewer, s.chan, { res })) return res.status(503).end();
      await serveSession(req, res, s);
    })
  );
  app.get('/livetv/sessions/:s/:c/p/:rid.m3u8', (req, res) =>
    guard(res, async () => {
      const s = of(req);
      const r = s && store.channel(s.chan);
      const rs = s && relay.session(s.id);
      if (!r || !rs) return res.status(404).end();
      activity.touch(s.viewer, s.chan, { res });
      await relay.servePlaylistById(req, res, rs, r, sources.byId(r.source), req.params.rid, `/livetv/sessions/${s.id}/${s.consumer}`);
    })
  );
  app.get('/livetv/sessions/:s/:c/f/:rid.:ext', (req, res) =>
    guard(res, async () => {
      const s = of(req);
      const r = s && store.channel(s.chan);
      const rs = s && relay.session(s.id);
      if (!r || !rs) return res.status(404).end();
      activity.touch(s.viewer, s.chan, { res });
      await relay.serveHidden(req, res, rs, r, sources.byId(r.source), req.params.rid);
    })
  );
}

function qOf(req) {
  const out = {};
  for (const [k, v] of Object.entries(req.query || {})) out[k] = Array.isArray(v) ? v[0] : v;
  return out;
}

/** Instant d'un parametre de guide (secondes, "now", "+1s"...), en ms. */
function timeOf(v) {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  if (s === 'now') return Date.now();
  const rel = s.match(/^([+-])(\d+)([smhd])$/);
  if (rel) return Date.now() + (rel[1] === '-' ? -1 : 1) * Number(rel[2]) * { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[rel[3]];
  const n = Number(s);
  return Number.isFinite(n) ? n * 1000 : undefined;
}

function routes(app) {
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const need = (req, res) => {
    if (enabledFor(req.profile)) return true;
    res.status(404).end();
    return false;
  };

  app.get('/livetv/dvrs', (req, res) => send(req, res, { identifier: PROVIDER, Dvr: enabledFor(req.profile) ? [dvrNode(req)] : [] }));
  app.get('/livetv/dvrs/:id', (req, res) => {
    if (!need(req, res)) return;
    send(req, res, { identifier: PROVIDER, Dvr: req.params.id === DVR_KEY ? [dvrNode(req)] : [] });
  });
  app.get('/livetv/dvrs/:id/prefs', (req, res) => send(req, res, { Setting: [] }));

  // Reglage d'une chaine : ouvre la session de lecture.
  app.post('/livetv/dvrs/:id/channels/:channel/tune', wrap(async (req, res) => {
    if (!need(req, res)) return;
    const c = channelOf(req.profile, req.params.channel);
    if (!c) return res.status(404).end();
    const full = activity.ask(activity.viewer());
    if (full) return res.status(503).type('text/plain').send(activity.refused(activity.viewer(), full));
    let s;
    try {
      s = await tune(req.profile, c);
    } catch (e) {
      log(`${c.r.name} : ${e.message}`);
      return res.status(503).end();
    }
    activity.touch(s.viewer, s.chan);
    log(`${c.r.name} : chaîne réglée pour ${req.plex.product || "l'app"} (${req.profile.name})`);
    res.setHeader('X-Plex-Activity', `livetv-${s.id}`);
    send(req, res, tuneBody(req, s));
  }));

  app.get('/livetv/sessions', (req, res) => {
    const items = [...live.values()].filter((s) => s.profileId === req.profile?.id).map((s) => withSource(req, sessionMeta(req.profile, s)));
    send(req, res, { identifier: PROVIDER, Metadata: items });
  });
  app.get('/livetv/sessions/:s', (req, res) => {
    const s = live.get(String(req.params.s));
    if (!s || s.profileId !== req.profile?.id) return res.status(404).end();
    send(req, res, { identifier: PROVIDER, Metadata: [withSource(req, sessionMeta(req.profile, s))] });
  });
  // Operation de capture (lecture en direct) : son etat, ou son arret.
  app.get('/media/grabbers/operations/:s', (req, res) => {
    const s = live.get(String(req.params.s));
    if (!s || s.profileId !== req.profile?.id) return res.status(404).end();
    send(req, res, { MediaGrabOperation: [{ key: `/media/grabbers/operations/${s.id}`, id: s.id, status: 'inprogress', rolling: true, provider: PROVIDER, Metadata: withSource(req, sessionMeta(req.profile, s)) }] });
  });
  app.delete('/media/grabbers/operations/:s', (req, res) => {
    const s = live.get(String(req.params.s));
    if (s && s.profileId === req.profile?.id) timeline(req, { key: `/livetv/sessions/${s.id}`, state: 'stopped' });
    res.status(200).end();
  });
  // Chaines regardees recemment (fiche du reglage) : aucune.
  app.get(`${R}/hubs/channels/recent`, (req, res) => send(req, res, { identifier: PROVIDER, Hub: [] }));
  app.delete('/livetv/sessions/:s', (req, res) => {
    const s = live.get(String(req.params.s));
    if (s && s.profileId === req.profile?.id) timeline(req, { key: `/livetv/sessions/${s.id}`, state: 'stopped' });
    res.status(200).end();
  });

  // Chaines (filtre "genre" = un groupe).
  app.get(`${R}/lineups/dvr/channels`, (req, res) => {
    if (!need(req, res)) return;
    const genre = qOf(req).genre;
    let list = lineup(req.profile).list;
    if (genre) {
      const g = decodeURIComponent(genre);
      list = list.filter((c) => `${c.r.source}|${c.r.group_key}` === g);
    }
    send(req, res, { Channel: list.map(channelNode) });
  });

  // Guide : programmes des chaines demandees (channelGridKey), sur une journee ou une fenetre.
  app.get(`${R}/grid`, (req, res) => {
    if (!need(req, res)) return;
    const q = qOf(req);
    const l = lineup(req.profile);
    const wanted = String(q.channelGridKey || q.channelIdentifier || '').split(',').map((x) => x.trim()).filter(Boolean);
    let from = timeOf(q['endsAt>'] ?? q['endsAt>=']);
    let to = timeOf(q['beginsAt<'] ?? q['beginsAt<=']);
    if (q.date) {
      const d = new Date(`${q.date}T00:00:00Z`);
      if (Number.isFinite(d.getTime())) {
        from = from ?? d.getTime();
        to = to ?? d.getTime() + 864e5;
      }
    }
    // Sans chaine precise : celles qui ont un guide, sur une fenetre courte (le guide entier serait enorme).
    const chans = wanted.length ? wanted.map((k) => channelOf(req.profile, k)).filter(Boolean) : l.list.filter((c) => c.r.epg_guide);
    from = from ?? Date.now() - 3600e3;
    to = to ?? from + (wanted.length ? 864e5 : 3 * 3600e3);
    const items = [];
    for (const c of chans) for (const p of programsOf(c, from, to, { fill: wanted.length > 0 })) items.push(programMeta(c, p, req.profile));
    items.sort((a, b) => a.Media[0].beginsAt - b.Media[0].beginsAt);
    send(req, res, { identifier: PROVIDER, Metadata: items });
  });

  // Fermeture de la session par l'app (DELETE /{session}, a la fin de la lecture).
  app.delete(/^\/([0-9a-f]{32})$/, (req, res) => {
    const s = live.get(req.params[0]);
    if (s && s.profileId === req.profile?.id) timeline(req, { key: `/livetv/sessions/${s.id}`, state: 'stopped' });
    res.status(200).end();
  });

  // Programmes associes (fiche) : aucun.
  app.get(`${R}/metadata/:id/related`, (req, res) => send(req, res, { identifier: PROVIDER, Hub: [] }));

  // Fiche d'un programme.
  app.get([`${R}/metadata/:id`, `${R}/metadata/:id/children`], (req, res) => {
    if (!need(req, res)) return;
    const x = programOf(req.profile, req.params.id);
    if (!x) return res.status(404).end();
    send(req, res, { Metadata: [programMeta(x.c, x.p, req.profile)] });
  });

  // "En ce moment" : ce qui passe sur les chaines (premieres chaines, puis par groupe). Au bout d'une
  // rangee, l'app demande la suite a son adresse (key) : des programmes, pas une liste de chaines.
  const nowOn = (list, start, size, profile) => list.slice(start, start + size).map((c) => programMeta(c, airing(c), profile));
  const inGroup = (list, gk) => list.filter((c) => `${c.r.source}|${c.r.group_key}` === gk);
  const hub = (id, title, items, key, more = false) => ({ hubKey: key, key, hubIdentifier: id, title, type: 'mixed', context: 'hub.tv.whatson', style: 'shelf', more: more ? 1 : 0, size: items.length, Metadata: items });
  app.get(`${R}/hubs/discover`, (req, res) => {
    if (!need(req, res)) return;
    const { list: all } = lineup(req.profile);
    // Autant de vignettes que l'app en demande : elle compte la suite a partir de ce nombre.
    const count = Math.min(50, Math.max(1, parseInt(qOf(req).count, 10) || 25));
    const row = (id, title, list, key) => hub(id, title, nowOn(list, 0, count, req.profile), key, list.length > count);
    const hubs = [row('tv.whatson', 'En ce moment', all, `${P}/watchnow/all`)];
    for (const g of store.visibleGroups(sources.liveSourcesFor(req.profile)).slice(0, 8)) {
      const gk = `${g.source}|${g.key}`;
      const list = inGroup(all, gk);
      if (list.length) hubs.push(row(`tv.whatson.${gk}`, g.name, list, `${P}/watchnow/all?genre=${encodeURIComponent(gk)}`));
    }
    send(req, res, { identifier: PROVIDER, Hub: hubs });
  });
  app.get(`${R}/watchnow`, (req, res) => {
    if (!need(req, res)) return;
    send(req, res, { Type: [{ active: 0, key: `${P}/watchnow/all`, title: 'All Channels', type: 'mixed' }] });
  });
  app.get(`${R}/watchnow/all`, (req, res) => {
    if (!need(req, res)) return;
    const q = qOf(req);
    const l = q.genre ? inGroup(lineup(req.profile).list, String(q.genre)) : lineup(req.profile).list;
    const start = Math.max(0, parseInt(q['X-Plex-Container-Start'] || req.headers['x-plex-container-start'] || 0, 10) || 0);
    const size = Math.min(200, parseInt(q['X-Plex-Container-Size'] || req.headers['x-plex-container-size'] || 100, 10) || 100);
    const items = nowOn(l, start, size, req.profile);
    send(req, res, { identifier: PROVIDER, offset: start, totalSize: l.length, Metadata: items });
  });

  // Recherche : chaines dont le nom contient le texte, avec leur programme en cours.
  app.get(`${R}/hubs/search`, (req, res) => {
    if (!need(req, res)) return;
    const needle = String(qOf(req).query || '').trim().toLowerCase();
    const found = needle ? lineup(req.profile).list.filter((c) => c.r.name.toLowerCase().includes(needle)).slice(0, 30) : [];
    send(req, res, { identifier: PROVIDER, Hub: [hub('tv.search', 'Chaînes', found.map((c) => programMeta(c, airing(c), req.profile)), `${P}/hubs/search`)] });
  });
}

module.exports = { enabledFor, provider, routes, publicRoutes, isLivePath, decision, start, timeline, PROVIDER, imageOfMark, channelOf, programMeta, recallProgram };
