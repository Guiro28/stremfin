// Routes de l'API Jellyfin. Les apps Jellyfin (Android TV, Swiftfin, Findroid, Streamyfin,
// Infuse, web...) s'y connectent comme a un vrai serveur.
const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const ids = require('../ids');
const catalog = require('../catalog');
const cache = require('../cache');
const { st } = require('../db');
const auth = require('./auth');
const dto = require('./dto');
const library = require('./library');
const clientContext = require('./clientContext');
const activity = require('../activity');
const playback = require('./playback');
const avatars = require('../avatars');
const tmdb = require('../tmdb');
const { db } = require('../db');
const { verifyPassword } = require('../security');
const livetv = require('./livetv');
const libraries = require('../libraries');
const jfHome = require('../jfHome');
const embyHome = require('./embyHome');

const router = express.Router({ caseSensitive: false });

// ---- Utilitaires ------------------------------------------------------------

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

/** Query avec cles en minuscules (les apps ecrivent parentId, ParentId, parentid...). */
function lq(req) {
  const out = {};
  for (const [k, v] of Object.entries(req.query || {})) out[k.toLowerCase()] = Array.isArray(v) ? v.join(',') : v;
  return out;
}

function int(v, def) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : def;
}

function list(v) {
  return String(v || '')
    .split(/[,|]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function baseUrl(req) {
  const s = config.get().settings;
  if (s.publicUrl) return s.publicUrl;
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}

// Les apps Emby refusent un serveur qui n'annonce pas une version Emby 4.x (4 nombres) :
// embyHome.version(), selon que l'accueil est compose par l'app ou decrit par Stremfin.
const embyTokens = new Set();

function isEmby(req) {
  return !!req.authInfo?.emby || (req.tok && embyTokens.has(req.tok.token));
}

function publicInfo(req) {
  const s = config.get().settings;
  if (isEmby(req)) {
    return {
      LocalAddress: baseUrl(req),
      LocalAddresses: [baseUrl(req)],
      RemoteAddresses: [],
      ServerName: s.serverName,
      Version: embyHome.version(),
      Id: config.get().serverId
    };
  }
  return {
    LocalAddress: baseUrl(req),
    ServerName: s.serverName,
    Version: dto.VERSION,
    ProductName: 'Jellyfin Server',
    OperatingSystem: '',
    Id: config.get().serverId,
    StartupWizardCompleted: true
  };
}

function authResult(req, profile, tok) {
  if (req.authInfo?.emby) embyTokens.add(tok.token);
  return {
    User: dto.userDto(profile, { autoLogin: isEmby(req) }),
    SessionInfo: dto.sessionDto(tok, profile, req.ip),
    AccessToken: tok.token,
    ServerId: config.get().serverId
  };
}

const TYPE_MAP = { movie: 'movie', series: 'series' };

/** IncludeItemTypes Jellyfin -> types Stremio. null = aucun type gere demande. */
function stremioTypes(types) {
  if (!types.length) return ['movie', 'series'];
  const out = types.map((t) => TYPE_MAP[t.toLowerCase()]).filter(Boolean);
  return out.length ? out : null;
}

/**
 * Ajoute les "versions" (4K / 1080p / 720p) aux films et episodes quand l'app demande
 * Fields=MediaSources, ou toujours sur une fiche (`always`) : c'est ce qui affiche le
 * selecteur de version.
 */
function decorate(items, q, profile, always = false) {
  const fields = list(q.fields).map((f) => f.toLowerCase());
  if (always || fields.includes('mediasources')) {
    for (const i of items) if (i && (i.Type === 'Movie' || i.Type === 'Episode')) i.MediaSources = playback.qualitySources(profile, i.Id);
  }
  return items;
}

/**
 * Chapitres demandes dans une liste (Fields=Chapters) : le lecteur les prend souvent dans la
 * liste de lecture. Apps Emby : vrais chapitres du fichier et marqueurs d'intro / generique (dans
 * une liste on n'attend pas TheIntroDB : seuls les marqueurs deja en cache sont ajoutes, les autres
 * sont recherches en arriere-plan). Apps Jellyfin : vrais chapitres du fichier.
 * Longue liste (bibliotheque) : chapitres deja connus seulement, sans chercher de sources.
 */
async function addChapters(req, q, items) {
  if (!list(q.fields).some((f) => f.toLowerCase() === 'chapters')) return;
  const emby = isEmby(req);
  const wait = items.length > 2 ? 0 : undefined;
  await Promise.all(
    items
      .filter((i) => i && (i.Type === 'Movie' || i.Type === 'Episode'))
      .map(async (i) => {
        const ch = emby ? await playback.embyChapters(i.Id, 150, req.profile, wait) : await playback.jellyfinChapters(req.profile, i.Id, wait).catch(() => []);
        if (ch.length) i.Chapters = ch;
      })
  );
}

/** Tri Jellyfin (SortBy / SortOrder) -> tri des catalogues TMDB : name, date, rating, popularity. */
function sortOf(q) {
  const by = list(q.sortby)[0]?.toLowerCase();
  if (!by) return undefined;
  const dir = String(q.sortorder || '').toLowerCase().startsWith('desc') ? 'desc' : 'asc';
  if (['sortname', 'name'].includes(by)) return `name.${dir}`;
  if (['premieredate', 'productionyear', 'datecreated', 'dateadded'].includes(by)) return `date.${dir}`;
  if (['communityrating', 'criticrating'].includes(by)) return `rating.${dir}`;
  return 'popularity.desc';
}

/**
 * Tri d'une bibliotheque. Les apps Emby demandent toujours "par nom" par defaut : sauf
 * reglage contraire, on garde alors l'ordre du catalogue (populaires, tendances...), deja
 * prepare en cache. Les autres tris choisis dans l'app (date, note) sont respectes.
 */
function librarySort(req, q) {
  const sort = sortOf(q);
  if (isEmby(req) && sort?.startsWith('name.') && config.get().settings.embySort !== 'name') return undefined;
  return sort;
}

/**
 * Bibliotheques du profil : id vu par les apps -> cle dans les reglages du profil. Bibliotheques
 * "a la Ether" ("lib:<id>"), et anciens catalogues (apps qui ont garde d'anciens reglages).
 */
function viewKeys(profile) {
  const out = new Map(catalog.views(profile).map((v) => [v.uuid, v.key]));
  for (const lib of libraries.forProfile(profile)) out.set(libraries.uuidOf(profile, lib), libraries.keyOf(lib));
  // TV en direct et Replay : reglees comme des bibliotheques.
  out.set(livetv.viewUuid(profile), 'lib:livetv');
  out.set(livetv.replayViewUuid(profile), 'lib:replay');
  return out;
}

/** Bibliotheques montrees aux apps (entrees "library"), masquees comprises si demande. */
function libraryDtos(profile, { withHidden = false } = {}) {
  return libraries
    .forProfile(profile)
    .filter((l) => withHidden || !l.hidden)
    .map((l) => library.lightDto(profile, ids.get(libraries.uuidOf(profile, l))))
    .filter(Boolean);
}

/** Bibliotheque d'un identifiant envoye par une app (ParentId), sinon null. */
function libraryOf(profile, id) {
  return id ? libraries.fromEntry(profile, ids.get(id)) : null;
}

/** Rangees (et sagas pour Films) d'une bibliotheque, en collections ("BoxSet"). */
async function libraryCollections(profile, lib, { start = 0, limit = 0 } = {}) {
  const { items, total } = await libraries.collectionsOf(profile, lib, { start, limit: limit || 300 });
  const out = [];
  for (const it of items) {
    const d = library.lightDto(profile, ids.get(it.uuid));
    if (!d) continue;
    if (it.count) d.ChildCount = it.count;
    out.push(d);
  }
  return { items: out, total };
}

function filterPlayed(items, q) {
  if (q.isplayed === 'true') return items.filter((i) => i.UserData?.Played);
  if (q.isplayed === 'false') return items.filter((i) => !i.UserData?.Played);
  return items;
}

// ---- Routes publiques -------------------------------------------------------

router.get('/System/Info/Public', (req, res) => res.json(publicInfo(req)));
// Apps Emby : un texte contenant "jellyf" leur fait croire a un serveur incompatible.
router.all('/System/Ping', (req, res) => res.type('text/plain').send(isEmby(req) ? 'Emby Server' : 'Jellyfin Server'));
// Liste des profils a l'ecran "Qui regarde ?" : seulement ceux deja connectes depuis CET
// appareil (un appareil inconnu ne voit personne). L'app Emby ne reprend la session
// enregistree que si le profil apparait ici.
router.get('/Users/Public', (req, res) => {
  const deviceId = req.authInfo.deviceid;
  // Profils marques "visibles a la connexion" + ceux deja connectes depuis cet appareil.
  const ids = new Set(config.get().profiles.filter((p) => p.showOnLogin).map((p) => p.id));
  if (deviceId) for (const t of st.tokenList.all()) if (t.device_id === deviceId) ids.add(t.profile);
  const users = [...ids]
    .map((id) => config.getProfile(id))
    .filter((p) => p && !p.disabled)
    .map((p) => dto.userDto(p, { autoLogin: isEmby(req) }));
  res.json(users);
});

// Avatar d'un profil (public, comme sur Jellyfin : l'ecran de connexion l'affiche).
router.get(['/Users/:id/Images/:type', '/Users/:id/Images/:type/:index'], (req, res) => {
  const img = avatars.get(config.getProfile(req.params.id));
  if (!img) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.type(img.type).sendFile(img.file);
});
// CSS du client web : celui du profil connecte (vide avant la connexion).
router.get('/Branding/Configuration', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ LoginDisclaimer: '', CustomCss: req.profile?.customCss || '', SplashscreenEnabled: false });
});
router.get(['/Branding/Css', '/Branding/Css.css'], (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.type('text/css').send(req.profile?.customCss || '');
});

/** Champ du corps sans tenir compte de la casse (Pw, pw, PW...). */
function field(body, ...names) {
  const lower = Object.fromEntries(Object.entries(body || {}).map(([k, v]) => [k.toLowerCase(), v]));
  for (const n of names) if (lower[n] !== undefined && lower[n] !== '') return String(lower[n]);
  return undefined;
}

/** Connexion : nom d'utilisateur + mot de passe du profil (crees par l'admin), et rien d'autre. */
function authenticate(b) {
  const p = config.findProfileByName(field(b, 'username', 'name'));
  const pw = field(b, 'pw', 'password');
  if (!p || p.disabled || !p.passwordHash || !pw) return null;
  return verifyPassword(pw, p.passwordHash) ? p : null;
}

router.post('/Users/AuthenticateByName', (req, res) => {
  const b = req.body || {};
  const pw = field(b, 'pw', 'password');
  const profile = authenticate(b);
  if (!profile) {
    // Jamais les valeurs : seulement le format et le nom des champs recus, pour diagnostiquer.
    log(`[auth] echec de connexion (${req.authInfo.client || '?'} / ${req.authInfo.device || '?'}) ` +
      `type=${req.headers['content-type'] || '-'} champs=[${Object.keys(b).join(', ')}] mdp=${pw ? pw.length + ' car.' : 'vide'}`);
    return res.status(401).send('Invalid username or password entered.');
  }
  const tok = auth.createToken(profile, req.authInfo);
  log(`[auth] ${profile.name} connecte depuis ${tok.client || '?'} (${tok.device || '?'})`);
  res.json(authResult(req, profile, tok));
});

router.get('/QuickConnect/Enabled', (req, res) => res.json(true));
router.all('/QuickConnect/Initiate', (req, res) => res.json(auth.qcInitiate(req.authInfo)));
router.get('/QuickConnect/Connect', (req, res) => {
  const s = auth.qcState(lq(req).secret);
  if (!s) return res.status(404).send('Unknown secret');
  res.json(s);
});
router.post('/Users/AuthenticateWithQuickConnect', (req, res) => {
  const r = auth.qcConsume(req.body?.Secret ?? req.body?.secret);
  if (!r?.profile) return res.status(401).send('Quick connect not authorized');
  const tok = auth.createToken(r.profile, r.info);
  log(`[auth] ${r.profile.name} connecte par Quick Connect (${tok.client || '?'})`);
  res.json(authResult(req, r.profile, tok));
});

// Images : publiques chez Jellyfin (les apps ne passent pas toujours le jeton).
router.get(['/Items/:id/Images/:type', '/Items/:id/Images/:type/:index', '/Items/:id/Images/:type/:index/*rest'], async (req, res) => {
  let url = await library.imageUrl(req.params.id, req.params.type, int(req.params.index, 0), lq(req).tag);
  // Image d'un groupe de chaines : proxifiee si c'est une adresse, fichier du serveur sinon.
  let proxied = ['channel', 'replaychan', 'replayprog', 'recording'].includes(ids.get(req.params.id)?.kind) || (ids.get(req.params.id)?.kind === 'chantag' && /^https?:/i.test(url || ''));
  // Programme du guide : son image (pas dans la table des ids).
  if (!url && ['primary', 'thumb', 'backdrop'].includes(String(req.params.type).toLowerCase())) {
    url = livetv.programImage(req.params.id);
    proxied = !!url;
  }
  if (!url) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  // Logo de chaine IPTV, image du guide : servis par le serveur (souvent en http, que le client
  // web en https n'afficherait pas, et sur des serveurs qui refusent les requetes d'un autre site).
  if (proxied) return proxyImage(res, url);
  res.redirect(302, url);
});

async function proxyImage(res, url) {
  try {
    const { request } = require('../http');
    const { res: r } = await request(url, { timeout: 10000, headers: { 'user-agent': 'Mozilla/5.0', accept: 'image/*' } });
    const type = String(r.headers['content-type'] || '');
    if ((r.statusCode || 0) >= 400 || !type.startsWith('image/') || /svg/.test(type)) {
      r.resume();
      return res.status(404).end();
    }
    res.type(type);
    if (r.headers['content-length']) res.setHeader('Content-Length', r.headers['content-length']);
    r.pipe(res);
  } catch {
    if (!res.headersSent) res.status(404).end();
  }
}

// Conversion HLS (voir transcode/hls.js) : liste principale, liste des segments, segments.
// Publiques comme le flux video : l'identifiant de session est impossible a deviner.
const hls = require('../transcode/hls');
router.get('/Videos/:id/hls/:session/master.m3u8', async (req, res) => {
  const s = hls.get(req.params.session);
  if (!s) return res.status(404).end();
  if (!activity.enter(s.viewer, s.itemUuid, { res })) return res.status(503).end();
  res.type('application/vnd.apple.mpegurl').setHeader('Cache-Control', 'no-store');
  res.send((await hls.master(s)).replace('main.m3u8', `main.m3u8?api_key=${encodeURIComponent(lq(req).api_key || '')}`));
});
router.get('/Videos/:id/hls/:session/main.m3u8', async (req, res) => {
  const s = hls.get(req.params.session, res);
  if (!s) return res.status(404).end();
  const text = await hls.playlist(s);
  // Chaine en direct dont FFmpeg n'ecrit rien (flux coupe, connexions du compte prises).
  if (!text) return res.status(503).end();
  res.type('application/vnd.apple.mpegurl').setHeader('Cache-Control', 'no-store');
  res.send(text);
});
router.get('/Videos/:id/hls/:session/init.mp4', async (req, res) => {
  const s = hls.get(req.params.session);
  const file = s && (await hls.init(s));
  if (!file) return res.status(404).end();
  res.type('video/mp4').sendFile(file);
});
router.get('/Videos/:id/hls/:session/:n.:ext', async (req, res) => {
  const s = hls.get(req.params.session, res);
  const n = parseInt(req.params.n, 10);
  if (!s || !Number.isFinite(n) || !['ts', 'mp4'].includes(req.params.ext)) return res.status(404).end();
  const file = await hls.segment(s, n);
  if (!file) return res.status(404).end();
  res.type(req.params.ext === 'ts' ? 'video/mp2t' : 'video/mp4').setHeader('Cache-Control', 'no-store');
  res.sendFile(file);
});

// Chaines IPTV : flux relaye ou liste HLS (jeton de session non devinable, voir livetv.js).
livetv.publicRoutes(router);

// Flux video : la source est designee par un id non devinable, le jeton est optionnel.
const streamPaths = ['/Videos/:id/stream', '/Videos/:id/stream.:ext', '/Videos/:id/:file.:ext', '/Items/:id/Download'];
router.get(streamPaths, stream);
router.head(streamPaths, stream);
async function stream(req, res) {
  const q = lq(req);
  const src = await playback.resolveSource(req, req.params.id, q.mediasourceid);
  if (!src) return res.status(req.profile ? 404 : 401).send('Source introuvable');
  // Lecture comptee pour ce profil (sauf le clip "aucune source" et ce que FFmpeg lit ici meme).
  if (!src.clip && !playback.isInternal(req)) {
    const uuid = src.uuid || playback.unwrap(req.params.id).entry?.uuid;
    if (!activity.enter(activity.viewerOf(req, isEmby(req)), uuid, req.method === 'HEAD' ? {} : { res })) return res.status(503).send('Limite de lectures atteinte');
  }
  try {
    await playback.pipe(req, res, src);
  } catch (e) {
    log(`[play] erreur: ${e.message}`);
    if (!res.headersSent) res.status(502).send('Source injoignable');
  }
}

router.get(['/Videos/:id/:msid/Subtitles/:index/:start/Stream.:ext', '/Videos/:id/:msid/Subtitles/:index/Stream.:ext'], playback.subtitle);

// ---- A partir d'ici : authentification obligatoire ----------------------------

router.use(auth.required);
// App Emby ou Jellyfin : connue pendant la construction des fiches (images des dossiers).
router.use((req, res, next) => clientContext.run({ emby: isEmby(req), viewer: activity.viewerOf(req, isEmby(req)) }, next));
// Ce que demandent en plus l'app Emby pour telephone et le client web d'Emby.
router.use(require('./embyMobile').routes(isEmby));
// Pastille "episodes restants" (comme Polyfin) : avant l'envoi d'une reponse, les series dont les
// episodes sortis ne sont pas encore connus sont lues, 1,5 s au plus ; les autres l'ont ensuite.
router.use((req, res, next) => {
  if (req.method !== 'GET' || !req.profile) return next();
  const json = res.json.bind(res);
  res.json = (body) => {
    const list = Array.isArray(body?.Items) ? body.Items : Array.isArray(body) ? body : body?.Type === 'Series' ? [body] : null;
    if (!list?.some((d) => d?.Type === 'Series')) return json(body);
    library
      .withSeriesCounts(req.profile, list)
      .catch(() => {})
      .finally(() => {
        if (!res.headersSent) json(body);
      });
    return res;
  };
  next();
});

// TV en direct : /LiveTv/* (chaines ; guide, replay et enregistrements ensuite).
livetv.routes(router);

// Bandeau Spotlight du theme Abyss (client web) : films tendance TMDB, meme hors bibliotheques.
// Chaque film devient un element Stremfin : sa fiche s'ouvre et se lit via les addons.
router.get('/Stremfin/Spotlight', async (req, res) => {
  let metas = [];
  try {
    // Option du profil "Seulement ce qui est sorti" : comme partout ailleurs.
    metas = await tmdb.spotlight();
    if (req.profile) metas = await library.keepReleased(req.profile, metas);
  } catch (e) {
    console.log(new Date().toISOString(), `[spotlight] ${e.message}`);
  }
  const entries = library.registerMetas(metas);
  res.json({
    Items: metas.map((m, i) => ({
      Id: entries[i].uuid,
      Type: 'Movie',
      Name: m.name,
      Overview: m.description || '',
      ProductionYear: Number(m.releaseInfo) || undefined,
      CommunityRating: Number(m.imdbRating) || undefined,
      OfficialRating: m.certification || undefined,
      RunTimeTicks: parseInt(m.runtime, 10) * 6e8 || undefined
    }))
  });
});

router.get('/System/Info', (req, res) =>
  res.json({
    ...publicInfo(req),
    OperatingSystemDisplayName: '',
    PackageName: 'stremfin',
    HasPendingRestart: false,
    IsShuttingDown: false,
    SupportsLibraryMonitor: false,
    WebSocketPortNumber: Number(process.env.PORT) || 8096,
    CompletedInstallations: [],
    CanSelfRestart: false,
    CanLaunchWebBrowser: false,
    ProgramDataPath: '',
    WebPath: '',
    ItemsByNamePath: '',
    CachePath: '',
    LogPath: '',
    InternalMetadataPath: '',
    TranscodingTempPath: '',
    CastReceiverApplications: [],
    HasUpdateAvailable: false,
    EncoderLocation: 'System',
    SystemArchitecture: 'X64'
  })
);
router.get('/System/Endpoint', (req, res) => res.json({ IsLocal: false, IsInNetwork: false }));
router.get('/System/Configuration', (req, res) =>
  res.json({ EnableMetrics: false, ServerName: config.get().settings.serverName, UICulture: 'fr-FR', IsStartupWizardCompleted: true, QuickConnectAvailable: true })
);

router.post('/QuickConnect/Authorize', (req, res) => res.json(auth.qcAuthorize(lq(req).code, req.profile.id)));

// ---- Utilisateur ------------------------------------------------------------

router.get('/Users/Me', (req, res) => res.json(dto.userDto(req.profile, { autoLogin: isEmby(req) })));
router.get('/Users', (req, res) => res.json([dto.userDto(req.profile)]));
router.get('/Users/:u', (req, res) => {
  if (ids.norm(req.params.u) !== req.profile.id) return res.status(404).send('User not found');
  res.json(dto.userDto(req.profile, { autoLogin: isEmby(req) }));
});
// Preferences de lecture choisies dans les reglages de l'app (langues audio et sous-titres).
// Jellyfin 10.9+ : POST /Users/Configuration?userId=... ; Emby et anciens Jellyfin : /Users/{id}/Configuration.
router.post(['/Users/Configuration', '/Users/:u/Configuration'], (req, res) => {
  const target = req.params.u || lq(req).userid;
  if (target && ids.norm(target) !== req.profile.id) return res.status(403).send('Forbidden');
  const b = req.body || {};
  const playback = {};
  if (typeof b.AudioLanguagePreference === 'string') playback.audioLanguage = b.AudioLanguagePreference;
  if (typeof b.SubtitleLanguagePreference === 'string') playback.subtitleLanguage = b.SubtitleLanguagePreference;
  if (typeof b.SubtitleMode === 'string') playback.subtitleMode = b.SubtitleMode;
  if (typeof b.PlayDefaultAudioTrack === 'boolean') playback.playDefaultAudioTrack = b.PlayDefaultAudioTrack;
  if (typeof b.RememberAudioSelections === 'boolean') playback.rememberAudio = b.RememberAudioSelections;
  if (typeof b.RememberSubtitleSelections === 'boolean') playback.rememberSubtitles = b.RememberSubtitleSelections;
  if (typeof b.EnableNextEpisodeAutoPlay === 'boolean') playback.nextEpisodeAutoPlay = b.EnableNextEpisodeAutoPlay;
  // Accueil et affichage : bibliotheques (ids des apps -> cles de catalogue du profil).
  const patch = { playback };
  const keyOf = viewKeys(req.profile);
  const keys = (v) => (Array.isArray(v) ? v.map((x) => keyOf.get(ids.norm(String(x)))).filter(Boolean) : null);
  // Organisation suivie (la sienne ou celle par defaut, voir layout.js) : seul un vrai changement
  // compte ; un profil qui suit le defaut prend alors sa propre organisation.
  const layout = require('../layout');
  const eff = layout.of(req.profile);
  const sameSet = (x, y) => JSON.stringify([...new Set(x || [])].sort()) === JSON.stringify([...new Set(y || [])].sort());
  const ordered = keys(b.OrderedViews);
  if (ordered?.length) {
    const current = require('../libraries').appOrder(req.profile).map((x) => x.key).filter((k) => ordered.includes(k));
    // L'ordre des apps ne connait que les bibliotheques actives : les autres gardent leur place relative, apres.
    if (JSON.stringify(current) !== JSON.stringify(ordered.filter((k) => current.includes(k)))) {
      patch.catalogOrder = [...ordered, ...(eff.catalogOrder || []).filter((k) => !ordered.includes(k))];
    }
  }
  // Les apps ne voient que les bibliotheques ("lib:...") : les catalogues masques dans l'admin le restent.
  const keepAdmin = (cur, got) => [...(cur || []).filter((k) => !String(k).startsWith('lib:')), ...got.filter((k) => String(k).startsWith('lib:'))];
  const latest = keys(b.LatestItemsExcludes);
  if (latest && !sameSet(keepAdmin(eff.latestExcludes, latest), eff.latestExcludes)) patch.latestExcludes = keepAdmin(eff.latestExcludes, latest);
  const myMedia = keys(b.MyMediaExcludes);
  if (myMedia && !sameSet(keepAdmin(eff.myMediaExcludes, myMedia), eff.myMediaExcludes)) patch.myMediaExcludes = keepAdmin(eff.myMediaExcludes, myMedia);
  if ((patch.catalogOrder || patch.latestExcludes || patch.myMediaExcludes) && layout.followsDefault(req.profile)) {
    layout.makeCustom(req.profile);
    log(`[user] ${req.profile.name} : bibliothèques réglées depuis l'app, organisation personnalisée`);
  }
  if (typeof b.HidePlayedInLatest === 'boolean') patch.hidePlayedInLatest = b.HidePlayedInLatest;
  if (typeof b.DisplayMissingEpisodes === 'boolean') patch.displayMissingEpisodes = b.DisplayMissingEpisodes;
  config.updateProfile(req.profile.id, patch);
  const pb = req.profile.playback;
  log(`[user] ${req.profile.name} : audio ${pb.audioLanguage || 'langues du profil'}, sous-titres ${pb.subtitleLanguage || 'langue du profil'} (${pb.subtitleMode})`);
  res.status(204).end();
});

// Mot de passe change depuis l'app (Parametres -> Profil). Jellyfin 10.9+ : POST /Users/Password?userId=... ;
// client web, Emby et anciens Jellyfin : /Users/{id}/Password. Les autres appareils sont deconnectes,
// comme sur Jellyfin ; celui qui fait le changement reste connecte.
router.post(['/Users/Password', '/Users/:u/Password'], (req, res) => {
  const target = req.params.u || lq(req).userid;
  if (target && ids.norm(target) !== req.profile.id) return res.status(403).send('Forbidden');
  const b = req.body || {};
  if (b.ResetPassword === true) return res.status(403).send("Seul l'administrateur de Stremfin peut réinitialiser un mot de passe.");
  const current = String(b.CurrentPw ?? b.CurrentPassword ?? b.currentPw ?? '');
  const next = String(b.NewPw ?? b.NewPassword ?? b.newPw ?? '');
  if (!verifyPassword(current, req.profile.passwordHash)) {
    log(`[user] ${req.profile.name} : mot de passe actuel incorrect`);
    return res.status(403).send('Mot de passe actuel incorrect.');
  }
  try {
    config.updateProfile(req.profile.id, { password: next });
  } catch (e) {
    return res.status(400).send(e.message);
  }
  db.prepare('DELETE FROM tokens WHERE profile = ? AND token <> ?').run(req.profile.id, req.tok.token);
  log(`[user] ${req.profile.name} : mot de passe change depuis ${req.tok.client || "l'app"}`);
  res.status(204).end();
});

// Avatar envoye depuis l'app : le client web envoie l'image en base64, d'autres apps en binaire.
const avatarBody = express.raw({ type: () => true, limit: Math.ceil((avatars.MAX_BYTES * 4) / 3) + 4096 });
router.post(['/Users/:u/Images/:type', '/Users/:u/Images/:type/:index'], avatarBody, (req, res) => {
  if (ids.norm(req.params.u) !== req.profile.id) return res.status(403).send('Forbidden');
  if (req.params.type.toLowerCase() !== 'primary') return res.status(400).send("Seul l'avatar (Primary) peut être changé.");
  let buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!avatars.sniff(buf)) {
    const text = buf.toString('latin1').replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(text)) buf = Buffer.from(text, 'base64');
  }
  try {
    avatars.save(req.profile, buf);
  } catch (e) {
    return res.status(400).send(e.message);
  }
  log(`[user] ${req.profile.name} : avatar change depuis ${req.tok.client || "l'app"}`);
  res.status(204).end();
});
router.delete(['/Users/:u/Images/:type', '/Users/:u/Images/:type/:index'], (req, res) => {
  if (ids.norm(req.params.u) !== req.profile.id) return res.status(403).send('Forbidden');
  if (req.params.type.toLowerCase() !== 'primary') return res.status(400).send("Seul l'avatar (Primary) peut être supprimé.");
  avatars.remove(req.profile);
  log(`[user] ${req.profile.name} : avatar supprime depuis ${req.tok.client || "l'app"}`);
  res.status(204).end();
});

// Bibliotheques de l'utilisateur. Celles retirees de "Mes medias" restent visibles dans les
// reglages de l'app, qui les demandent avec includeHidden=true pour pouvoir les remettre.
function viewDtos(profile, withHidden = false) {
  // Bibliotheques "a la Ether" (Films, Series, une paire par collection), TV en direct et Replay,
  // dans l'ordre choisi (admin ou app).
  const views = [];
  for (const x of libraries.appOrder(profile)) {
    if (x.hidden && !withHidden) continue;
    const d = x.lib ? library.lightDto(profile, ids.get(libraries.uuidOf(profile, x.lib))) : x.live.id === 'livetv' ? livetv.viewDto(profile) : livetv.replayViewDto(profile);
    if (d) views.push(d);
  }
  return views;
}
router.get(['/Users/:u/Views', '/UserViews'], (req, res) => {
  res.json(dto.queryResult(viewDtos(req.profile, lq(req).includehidden === 'true')));
});
router.get('/Library/MediaFolders', (req, res) => {
  res.json(dto.queryResult(libraryDtos(req.profile, { withHidden: true })));
});
router.get(['/Users/:u/GroupingOptions', '/UserViews/GroupingOptions', '/Library/VirtualFolders'], (req, res) => res.json([]));

// ---- Listes -----------------------------------------------------------------

async function latestItems(profile, q, parentId) {
  const limit = Math.min(int(q.limit, 16), 100);
  if (!parentId) return [];
  const entry = ids.get(parentId);
  const lib = libraries.fromEntry(profile, entry);
  if (!entry || (entry.kind !== 'view' && !lib)) return [];
  const view = lib ? libraries.libraryView(profile, lib) : library.viewByUuid(profile, entry.uuid);
  if (!view) return [];
  const sort = view.sortable && /^tmdb-cat-/.test(view.catId) ? 'recent' : undefined;
  // "Masquer les elements vus dans les ajouts recents" : on prend plus large pour remplir la rangee.
  const hidePlayed = !!profile.hidePlayedInLatest;
  const load = library.viewItems(profile, view, { start: 0, limit: hidePlayed ? Math.min(limit * 3, 100) : limit, sort });
  // Bibliotheque dont les rangees ne sont pas encore chargees (juste apres un demarrage) : rangee
  // vide pour cet affichage plutot qu'une attente qui bloque l'accueil ; elle continue de se charger.
  const got = lib ? await Promise.race([load, new Promise((r) => setTimeout(() => r(null), 10000))]) : await load;
  if (!got) return [];
  const { items } = got;
  const shown = hidePlayed ? items.filter((i) => !i.UserData?.Played).slice(0, limit) : items;
  return decorate(filterPlayed(shown, q), q, profile);
}
router.get(['/Users/:u/Items/Latest', '/Items/Latest'], async (req, res) => {
  const q = lq(req);
  res.json(await latestItems(req.profile, q, q.parentid));
});

router.get(['/Users/:u/Items/Resume', '/UserItems/Resume'], (req, res) => {
  const q = lq(req);
  const types = list(q.includeitemtypes);
  const items = library.resume(req.profile, int(q.limit, 20), types.length ? types : null);
  res.json(dto.queryResult(decorate(items, q, req.profile)));
});

router.get('/Items/Filters', (req, res) => {
  const v = library.viewByUuid(req.profile, lq(req).parentid);
  res.json({ Genres: v?.genres || [], Tags: [], OfficialRatings: [], Years: [] });
});
router.get('/Items/Filters2', (req, res) => {
  const v = library.viewByUuid(req.profile, lq(req).parentid);
  res.json({ Genres: (v?.genres || []).map((g) => ({ Name: g, Id: ids.uuidOf(`genre|${g}`) })), Tags: [] });
});
router.get('/Items/Counts', (req, res) =>
  res.json({ MovieCount: 0, SeriesCount: 0, EpisodeCount: 0, ArtistCount: 0, ProgramCount: 0, TrailerCount: 0, SongCount: 0, AlbumCount: 0, MusicVideoCount: 0, BoxSetCount: 0, BookCount: 0, ItemCount: 0 })
);

router.get('/Genres', (req, res) => {
  const q = lq(req);
  const v = library.viewByUuid(req.profile, q.parentid);
  const items = (v?.genres || []).map((g) => dto.genreItem(g, v.uuid));
  const start = int(q.startindex, 0);
  const limit = int(q.limit, 0);
  res.json(dto.queryResult(limit ? items.slice(start, start + limit) : items.slice(start), items.length, start));
});

router.get(['/Users/:u/Items', '/Items'], async (req, res) => {
  const p = req.profile;
  const q = lq(req);
  const start = int(q.startindex, 0);
  const limit = int(q.limit, 0);
  const types = list(q.includeitemtypes);
  const filters = list(q.filters).map((f) => f.toLowerCase());
  const send = async (items, total) => {
    await addChapters(req, q, items);
    res.json(dto.queryResult(decorate(items, q, req.profile), total, start));
  };
  const typeOk = (i) => !types.length || types.some((t) => t.toLowerCase() === i.Type.toLowerCase());

  if (q.ids) {
    const items = list(q.ids).map((id) => library.lightDto(p, ids.get(id)) || livetv.itemFor(p, id)).filter(Boolean);
    return send(items, items.length);
  }

  if (q.personids || q.studioids || q.artistids) return send([], 0);

  // Chaines IPTV : "IncludeItemTypes=TvChannel" (accueil, recherche), et la vue TV en direct, que
  // Jellyfin laisse vide (les apps passent par /LiveTv/Channels).
  if (types.length && types.every((t) => t.toLowerCase() === 'tvchannel')) {
    const out = livetv.channelsOf(p, { start, limit, search: q.searchterm, groups: livetv.groupsFromQuery(p, q), favorites: filters.includes('isfavorite') || q.isfavorite === 'true' ? true : undefined });
    return send(out.items, out.total);
  }
  if (q.parentid && ids.get(q.parentid)?.kind === 'livetv') return send([], 0);

  if (q.searchterm) {
    const stypes = stremioTypes(types);
    if (!stypes) return send([], 0);
    const metas = await library.keepReleased(p, await catalog.search(p, String(q.searchterm), stypes));
    const all = library.metasToDtos(p, metas);
    const { items, total } = library.page(all, { start, limit: limit || 50 });
    return send(items, total);
  }

  if (filters.includes('isfavorite') || q.isfavorite === 'true') {
    const all = library.favorites(p).filter(typeOk);
    const { items, total } = library.page(all, { start, limit });
    return send(items, total);
  }

  if (filters.includes('isresumable')) {
    const all = library.resume(p, 100).filter(typeOk);
    const { items, total } = library.page(all, { start, limit });
    return send(items, total);
  }

  // Onglet Collections d'une bibliotheque : ses rangees (Netflix, Action...) et, dans Films, les sagas.
  const parentLib = libraryOf(p, q.parentid);
  if (parentLib && types.length && types.every((t) => t.toLowerCase() === 'boxset')) {
    const { items, total } = await libraryCollections(p, parentLib, { start, limit });
    return send(items, total);
  }

  let parentId = q.parentid;
  // Pas de parent mais un type demande ("tous les films") : premiere bibliotheque de ce type.
  if (!parentId && types.length) {
    const stypes = stremioTypes(types);
    const l = stypes && libraries.visible(p).find((x) => stypes.includes(x.type));
    if (!l) return send([], 0);
    parentId = libraries.uuidOf(p, l);
  }
  if (!parentId) return send([], 0);

  let genre;
  if (q.genres) genre = list(q.genres)[0];
  else if (q.genreids) genre = ids.get(list(q.genreids)[0])?.data?.name;

  const wantEpisodes = types.some((t) => t.toLowerCase() === 'episode') && q.recursive === 'true';
  const { items, total } = await library.children(p, parentId, { start, limit: limit || 100, genre, episodes: wantEpisodes, sort: librarySort(req, q) });
  const parent = ids.get(parentId);
  // Collection (dossiers) et dossier de collection (films et series melanges) : pas de filtre de type.
  const loose = ['colfolder', 'colcat'].includes(parent?.kind) || (parent?.kind === 'view' && parent.data.type === 'nuviocol');
  const shown = filterPlayed(loose ? items : items.filter(typeOk), q);
  // Replay : date et heure de diffusion sous chaque programme.
  const web = req.tok?.client === 'Jellyfin Web' || /\/web\//.test(req.headers.referer || '');
  if (parent?.kind === 'replaychan') livetv.showAired(shown, { emby: isEmby(req), web });
  // Client web : reconnait les chaines parmi les dossiers, pour montrer leur logo entier (public/web-programs.js).
  if (parent?.kind === 'replay' && web) for (const d of shown) d.ChannelId = ids.get(d.Id)?.data.chan;
  send(shown, shown.length === items.length ? total : shown.length + start);
});

// Onglet "Reseaux TV" (series) et Studios : les rangees de la bibliotheque (Netflix, Disney+...),
// ouvertes comme des collections.
router.get(['/Studios', '/Users/:u/Studios'], async (req, res) => {
  const q = lq(req);
  const lib = libraryOf(req.profile, q.parentid);
  if (!lib) return res.json(dto.queryResult([]));
  const start = int(q.startindex, 0);
  const { items, total } = await libraryCollections(req.profile, lib, { start, limit: int(q.limit, 0) });
  // Pas les sagas : ce ne sont pas des reseaux.
  const rows = items.filter((d) => d.Type === 'BoxSet' && ids.get(d.Id)?.kind === 'libcol');
  res.json(dto.queryResult(rows, rows.length === items.length ? total : rows.length + start, start));
});

// ---- Series -----------------------------------------------------------------

// Reglages envoyes par les apps (memes valeurs par defaut que Jellyfin) : anciennete maximale
// (nextUpDateCutoff, "jours dans A suivre"), episode deja commence (enableResumable), revisionnage
// (enableRewatching). DisableFirstEpisode n'existe plus dans Jellyfin : ignore.
router.get('/Shows/NextUp', async (req, res) => {
  const q = lq(req);
  const start = int(q.startindex, 0);
  const items = await library.nextUp(req.profile, {
    start,
    limit: int(q.limit, 20),
    seriesId: q.seriesid,
    cutoff: Date.parse(q.nextupdatecutoff || '') || 0,
    resumable: q.enableresumable !== 'false',
    rewatching: q.enablerewatching === 'true'
  });
  res.json(dto.queryResult(decorate(items, q, req.profile), undefined, start));
});

router.get('/Shows/:id/Seasons', async (req, res) => {
  const items = await library.seasonsOf(req.profile, req.params.id);
  res.json(dto.queryResult(items));
});

router.get('/Shows/:id/Episodes', async (req, res) => {
  const q = lq(req);
  let items = await library.episodesOf(req.profile, req.params.id, { seasonId: q.seasonid, season: q.season });
  if (q.startitemid) {
    const i = items.findIndex((x) => x.Id === ids.norm(q.startitemid));
    if (i > 0) items = items.slice(i);
  }
  const start = int(q.startindex, 0);
  const { items: pageItems, total } = library.page(items, { start, limit: int(q.limit, 0) });
  await addChapters(req, q, pageItems);
  res.json(dto.queryResult(decorate(pageItems, q, req.profile), total, start));
});

router.get(['/Items/:id/Similar', '/Movies/:id/Similar', '/Shows/:id/Similar'], async (req, res) => {
  const items = await library.similar(req.profile, req.params.id, int(lq(req).limit, 12));
  res.json(dto.queryResult(items));
});

// Onglet Suggestions de la bibliotheque Films : une liste de rangees (pas un QueryResult).
router.get('/Movies/Recommendations', async (req, res) => {
  const q = lq(req);
  const between = (v, d, max) => Math.min(Math.max(int(v, d), 1), max);
  res.json(await require('./recommend').movies(req.profile, { categories: between(q.categorylimit, 5, 10), perRow: between(q.itemlimit, 8, 40) }));
});

// ---- Recherche --------------------------------------------------------------

router.get('/Search/Hints', async (req, res) => {
  const q = lq(req);
  const stypes = stremioTypes(list(q.includeitemtypes));
  if (!q.searchterm || !stypes) return res.json({ SearchHints: [], TotalRecordCount: 0 });
  const metas = await library.keepReleased(req.profile, await catalog.search(req.profile, String(q.searchterm), stypes));
  const items = library.metasToDtos(req.profile, metas).slice(0, int(q.limit, 30));
  res.json({
    SearchHints: items.map((i) => ({
      ItemId: i.Id,
      Id: i.Id,
      Name: i.Name,
      Type: i.Type,
      IsFolder: i.IsFolder,
      MediaType: i.MediaType,
      ProductionYear: i.ProductionYear,
      RunTimeTicks: i.RunTimeTicks,
      PrimaryImageTag: i.ImageTags.Primary,
      ThumbImageTag: i.ImageTags.Thumb,
      ThumbImageItemId: i.ImageTags.Thumb ? i.Id : undefined,
      BackdropImageTag: i.BackdropImageTags[0],
      BackdropImageItemId: i.BackdropImageTags[0] ? i.Id : undefined,
      Artists: []
    })),
    TotalRecordCount: items.length
  });
});

// ---- Element ----------------------------------------------------------------

router.get(['/Users/:u/Items/:id/Intros', '/Items/:id/Intros'], (req, res) => res.json(dto.queryResult([])));
router.get(['/Users/:u/Items/:id/SpecialFeatures', '/Items/:id/SpecialFeatures', '/Users/:u/Items/:id/LocalTrailers', '/Items/:id/LocalTrailers', '/Items/:id/Ancestors'], (req, res) => res.json([]));
router.get('/Items/:id/ThemeMedia', (req, res) => {
  const empty = { Items: [], TotalRecordCount: 0, StartIndex: 0, OwnerId: req.params.id };
  res.json({ ThemeVideosResult: empty, ThemeSongsResult: empty, SoundtrackSongsResult: empty });
});
router.get('/MediaSegments/:id', async (req, res) => {
  const types = list(lq(req).includesegmenttypes);
  res.json(dto.queryResult(await playback.mediaSegments(req.params.id, types.length ? types : null)));
});

router.get(['/Users/:u/Items/:id', '/Items/:id', '/UserItems/:id'], async (req, res) => {
  const item = (await library.itemDto(req.profile, req.params.id)) || livetv.itemFor(req.profile, req.params.id);
  if (!item) return res.status(404).send('Item not found');
  const out = decorate([item], lq(req), req.profile, true)[0];
  // Fiche d'un film ou episode : versions selon le profil (qualites trouvees ou releases).
  if (out.Type === 'Movie' || out.Type === 'Episode') out.MediaSources = await playback.versionSources(req.profile, out.Id);
  // Chapitres du fichier (connus apres une premiere lecture). Apps Emby : avec les marqueurs
  // "Passer l'intro / le generique".
  if (out.Type === 'Movie' || out.Type === 'Episode') out.Chapters = isEmby(req) ? await playback.embyChapters(out.Id, 2000, req.profile) : await playback.jellyfinChapters(req.profile, out.Id).catch(() => []);
  res.json(out);
});

// ---- Lecture ----------------------------------------------------------------

router.all('/Items/:id/PlaybackInfo', async (req, res) => {
  const q = lq(req);
  const entry = ids.get(req.params.id);
  // Profil qui a deja toutes ses lectures sur d'autres appareils (pas pour une simple fiche, que
  // les apps Emby marquent IsPlayback=false).
  const full = String(q.isplayback ?? req.body?.IsPlayback) !== 'false' && activity.ask(activity.viewer());
  if (full) {
    activity.refused(activity.viewer(), full);
    return res.json({ MediaSources: [], PlaySessionId: '', ErrorCode: 'RateLimitExceeded' });
  }
  if (entry?.kind === 'channel') {
    const body = req.method === 'POST' && req.body && typeof req.body === 'object' ? req.body : {};
    return res.json(dto.completePlayback(await livetv.playbackInfo(req, entry, body)));
  }
  if (entry?.kind === 'replayprog') {
    const body = req.method === 'POST' && req.body && typeof req.body === 'object' ? req.body : {};
    return res.json(dto.completePlayback(await livetv.replayPlaybackInfo(req, entry, body)));
  }
  if (entry?.kind === 'recording') {
    const body = req.method === 'POST' && req.body && typeof req.body === 'object' ? req.body : {};
    return res.json(dto.completePlayback(livetv.recordingPlaybackInfo(req, entry, body)));
  }
  const msid = req.body?.MediaSourceId || q.mediasourceid;
  // La requete de l'app (POST) : son profil de lecture (DeviceProfile), la piste audio choisie...
  const body = req.method === 'POST' && req.body && typeof req.body === 'object' ? req.body : {};
  const request = { ...body };
  if (!Number.isInteger(request.AudioStreamIndex) && q.audiostreamindex !== undefined) request.AudioStreamIndex = parseInt(q.audiostreamindex, 10);
  if (!request.MaxStreamingBitrate && q.maxstreamingbitrate) request.MaxStreamingBitrate = Number(q.maxstreamingbitrate);
  res.json(dto.completePlayback(await playback.playbackInfo(req.profile, req.tok.token, req.params.id, msid, request)));
});

router.post('/Sessions/Playing', (req, res) => {
  playback.report(req.profile, req.body, 'start', req);
  res.status(204).end();
});
router.post('/Sessions/Playing/Progress', (req, res) => {
  playback.report(req.profile, req.body, 'progress', req);
  res.status(204).end();
});
router.post('/Sessions/Playing/Stopped', (req, res) => {
  playback.report(req.profile, req.body, 'stopped', req);
  res.status(204).end();
});
router.post('/Sessions/Playing/Ping', (req, res) => res.status(204).end());
// Le client web arrete la conversion en cours (changement de version, de piste audio, fin).
router.delete('/Videos/ActiveEncodings', (req, res) => {
  res.status(204).end();
});

// Anciennes routes de progression (encore utilisees par certaines apps).
router.post(['/Users/:u/PlayingItems/:id', '/PlayingItems/:id'], (req, res) => {
  playback.report(req.profile, { ItemId: req.params.id, PositionTicks: lq(req).positionticks }, 'start', req);
  res.status(204).end();
});
router.post(['/Users/:u/PlayingItems/:id/Progress', '/PlayingItems/:id/Progress'], (req, res) => {
  playback.report(req.profile, { ItemId: req.params.id, PositionTicks: lq(req).positionticks }, 'progress', req);
  res.status(204).end();
});
router.delete(['/Users/:u/PlayingItems/:id', '/PlayingItems/:id'], (req, res) => {
  playback.report(req.profile, { ItemId: req.params.id, PositionTicks: lq(req).positionticks }, 'stopped', req);
  res.status(204).end();
});

// ---- Vu / favoris / j'aime ----------------------------------------------------

router.post(['/Users/:u/PlayedItems/:id', '/UserPlayedItems/:id'], async (req, res) => {
  const d = await playback.setPlayed(req.profile, req.params.id, true);
  d ? res.json(d) : res.status(404).end();
});
router.delete(['/Users/:u/PlayedItems/:id', '/UserPlayedItems/:id'], async (req, res) => {
  const d = await playback.setPlayed(req.profile, req.params.id, false);
  d ? res.json(d) : res.status(404).end();
});
router.post(['/Users/:u/FavoriteItems/:id', '/UserFavoriteItems/:id'], (req, res) => {
  const d = playback.setFlag(req.profile, req.params.id, { favorite: 1 });
  d ? res.json(d) : res.status(404).end();
});
router.delete(['/Users/:u/FavoriteItems/:id', '/UserFavoriteItems/:id'], (req, res) => {
  const d = playback.setFlag(req.profile, req.params.id, { favorite: 0 });
  d ? res.json(d) : res.status(404).end();
});
router.post(['/Users/:u/Items/:id/Rating', '/UserItems/:id/Rating'], (req, res) => {
  const d = playback.setFlag(req.profile, req.params.id, { likes: lq(req).likes === 'false' ? 0 : 1 });
  d ? res.json(d) : res.status(404).end();
});
router.delete(['/Users/:u/Items/:id/Rating', '/UserItems/:id/Rating'], (req, res) => {
  const d = playback.setFlag(req.profile, req.params.id, { likes: null });
  d ? res.json(d) : res.status(404).end();
});
router.get(['/Users/:u/Items/:id/UserData', '/UserItems/:id/UserData'], (req, res) => {
  const e = ids.get(req.params.id);
  if (!e) return res.status(404).end();
  res.json(dto.userData(e.uuid, library.udRow(req.profile, e.uuid)));
});
router.post(['/Users/:u/Items/:id/UserData', '/UserItems/:id/UserData'], (req, res) => {
  const d = playback.updateUserData(req.profile, req.params.id, req.body || {});
  d ? res.json(d) : res.status(404).end();
});

// ---- Sessions / appareil ---------------------------------------------------------

router.post(['/Sessions/Capabilities', '/Sessions/Capabilities/Full'], (req, res) => res.status(204).end());
router.get('/Sessions', (req, res) => res.json([dto.sessionDto(req.tok, req.profile, req.ip)]));
router.post('/Sessions/Logout', (req, res) => {
  st.tokenDel.run(req.tok.token);
  res.status(204).end();
});

router.get('/DisplayPreferences/:id', (req, res) => {
  const q = lq(req);
  const key = `dp|${req.profile.id}|${req.params.id}|${q.client || ''}`;
  const saved = cache.peek(key)?.v;
  const prefs = saved || {
      Id: req.params.id,
      SortBy: 'SortName',
      RememberIndexing: false,
      PrimaryImageHeight: 250,
      PrimaryImageWidth: 250,
      CustomPrefs: {},
      ScrollDirection: 'Horizontal',
      ShowBackdrop: true,
      RememberSorting: false,
      SortOrder: 'Ascending',
      ShowSidebar: false,
      Client: q.client || 'emby'
    };
  // Programmes d'une chaine de Replay : en vignettes, tant que l'utilisateur n'a pas choisi une autre vue dans l'app.
  if (ids.get(req.params.id)?.kind === 'replaychan') {
    const wide = q.client === 'ATV' ? { 'folders-ImageType': '1', 'folders-PosterSize': '0', 'folders-ShowLabels': 'true' } : q.client === 'jellyfin-androidtv' ? { ImageType: 'THUMB' } : {};
    return res.json({ ...prefs, CustomPrefs: { ...wide, ...(prefs.CustomPrefs || {}) } });
  }
  const sections = jfHome.sectionsOf(req.profile);
  if (req.params.id.toLowerCase() === 'usersettings' && Array.isArray(sections)) {
    prefs.CustomPrefs = { ...(prefs.CustomPrefs || {}) };
    for (let i = 0; i < 10; i++) prefs.CustomPrefs[`homesection${i}`] = sections[i] || 'none';
  }
  res.json(prefs);
});
router.post('/DisplayPreferences/:id', (req, res) => {
  const q = lq(req);
  const body = req.body || {};
  cache.put(`dp|${req.profile.id}|${req.params.id}|${q.client || ''}`, body, 10 * 365 * 864e5);
  // L'utilisateur a reorganise son accueil dans l'app : l'admin affiche la meme chose.
  const custom = body.CustomPrefs || {};
  if (req.params.id.toLowerCase() === 'usersettings' && Object.keys(custom).some((k) => /^homesection\d$/.test(k))) {
    const sections = [];
    for (let i = 0; i < 10; i++) sections.push(custom[`homesection${i}`] || 'none');
    while (sections.length && sections[sections.length - 1] === 'none') sections.pop();
    // Un profil qui suivait l'accueil par defaut passe alors a son propre accueil.
    try {
      if (jfHome.fromApp(req.profile, sections)) log(`Accueil Jellyfin : ${req.profile.name} a son propre accueil (change dans l'app)`);
    } catch {}
  }
  res.status(204).end();
});

router.get('/Localization/Options', (req, res) =>
  res.json([
    { Name: 'Français', Value: 'fr' },
    { Name: 'English', Value: 'en-US' }
  ])
);
// Langues proposees dans les reglages audio / sous-titres des apps.
router.get('/Localization/Cultures', (req, res) => res.json(require('../languages').cultures(config.get().settings.language)));
router.get(['/Localization/Countries', '/Localization/ParentalRatings', '/Plugins', '/Packages', '/ScheduledTasks', '/SyncPlay/List'], (req, res) => res.json([]));

// App Emby Android TV : la reponse WakeOnLanInfo referme l'ecran "Qui regarde ?". Si elle
// arrive avant la fin de la verification de licence de l'app (en ligne, ~0,5 s), l'accueil
// s'ouvre sans fenetre visible et Android 14 le bloque. On repond donc un peu plus tard,
// comme un vrai serveur Emby dont la licence est en cache (accueil ouvert avant la reponse).
router.get('/System/WakeOnLanInfo', async (req, res) => {
  if (isEmby(req)) await new Promise((r) => setTimeout(r, 2500));
  res.json([]);
});

router.get('/Playback/BitrateTest', (req, res) => {
  const size = Math.min(int(lq(req).size, 500000), 10_000_000);
  res.type('application/octet-stream').send(crypto.randomBytes(size));
});

// ---- Routes des apps sans equivalent dans Stremfin (reponse vide, sans bruit dans le journal) ----

// Avatar par la route de Jellyfin 10.9+ (/UserImage?userId=...).
router.get('/UserImage', (req, res) => {
  const img = avatars.get(config.getProfile(String(lq(req).userid || req.profile?.id || '')));
  if (!img) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.type(img.type).sendFile(img.file);
});
// Accueil des apps Emby decrit par Stremfin (src/jellyfin/embyHome.js), si le reglage est actif.
// Sinon : aucune rangee, l'app garde son accueil par defaut.
router.get('/Users/:u/HomeSections', (req, res) => res.json(embyHome.enabled() ? embyHome.sections(req.profile) : []));
// Rangees modifiees dans l'app : l'accueil se regle dans l'admin, la demande est ignoree.
router.post(['/Users/:u/HomeSections', '/Users/:u/HomeSections/:action'], (req, res) => res.status(204).end());
router.get('/Users/:u/Sections', (req, res) => res.json(dto.queryResult([])));
router.get('/Users/:u/Sections/:s/Items', async (req, res) => {
  const p = req.profile;
  const q = lq(req);
  const id = req.params.s;
  if (!embyHome.enabled()) return res.json(dto.queryResult([]));
  const limit = Math.min(int(q.limit, 24), 100);
  let items = [];
  try {
    if (id === embyHome.SPOTLIGHT) items = decorate(await embyHome.spotlight(p, Math.min(limit, 12)), q, p);
    else if (id === 'userviews') items = viewDtos(p);
    else if (id === 'resume') items = decorate(library.resume(p, limit), q, p);
    else if (id === 'nextup') items = decorate(await library.nextUp(p, { limit }), q, p);
    else if (id === 'onnow') items = embyHome.onNow(p, limit);
    else if (id === 'activerecordings') items = embyHome.recordings(p, limit);
    else if (id.startsWith(embyHome.LATEST)) items = await latestItems(p, q, id.slice(embyHome.LATEST.length));
  } catch (e) {
    // Une rangee en panne reste vide ; les autres s'affichent.
    log(`[emby] rangee d'accueil ${id} : ${e.message}`);
  }
  const start = int(q.startindex, 0);
  res.json(dto.queryResult(start ? items.slice(start) : items, items.length, start));
});
// Vignettes de defilement d'Emby (ThumbnailSet) : pas de vignettes.
router.get('/Items/:id/ThumbnailSet', (req, res) => res.json({ ...dto.queryResult([]), Thumbnails: [] }));
// Episodes a venir : pas de calendrier de diffusion.
router.get('/Shows/Upcoming', (req, res) => res.json(dto.queryResult([])));
// Musiques de generique d'un titre : aucune.
router.get(['/Items/:id/ThemeSongs', '/Items/:id/ThemeVideos'], (req, res) => res.json({ Items: [], TotalRecordCount: 0, StartIndex: 0, OwnerId: req.params.id }));
// Infos d'un flux en direct demandees par Emby : la lecture passe par PlaybackInfo.
router.post('/LiveStreams/MediaInfo', (req, res) => res.status(204).end());
// Journal envoye par le client web Jellyfin (erreurs de lecture) : garde en debogage.
router.post('/ClientLog/Document', (req, res) => {
  const text = typeof req.body === 'string' ? req.body : req.body && Object.keys(req.body).length ? JSON.stringify(req.body) : '';
  if (text) console.debug(`[api] journal envoyé par l'app : ${text.slice(0, 1500)}`);
  res.json({ FileName: 'stremfin-client.log' });
});

// ---- Le reste : reponse vide plutot qu'une erreur (on note la route pour l'ajouter) ----

const unknown = new Set();
router.use((req, res) => {
  const key = `${req.method} ${req.path.replace(/[0-9a-f]{32}/gi, ':id')}`;
  if (!unknown.has(key)) {
    unknown.add(key);
    log(`[api] route Jellyfin/Emby non gérée (réponse vide) : ${key}`);
  }
  if (req.method === 'GET') return res.json(dto.queryResult([]));
  res.status(204).end();
});

module.exports = router;
