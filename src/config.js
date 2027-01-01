const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashPassword, verifyPassword, passwordProblem } = require('./security');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'config.json');


// 32 caracteres sans ambiguite (pas de I, O, 0, 1) : 256 % 32 === 0, donc aucun biais.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function hex(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

/** Code de profil facon "K7F2M-9QX3T" : sert de mot de passe dans les apps Jellyfin. */
function newCode() {
  const b = crypto.randomBytes(10);
  let s = '';
  for (let i = 0; i < 10; i++) {
    s += CODE_ALPHABET[b[i] % CODE_ALPHABET.length];
    if (i === 4) s += '-';
  }
  return s;
}

function defaultSettings() {
  return {
    serverName: process.env.SERVER_NAME || 'Stremfin',
    // URL publique (ex: https://jelly.mondomaine.com). Vide = deduite de la requete.
    publicUrl: '',
    // Langue des libelles generes par le serveur (Saison, Films, Series...).
    language: 'fr',
    // Mode de connexion propose pour un addon ajoute a un profil (comme Nuvio Manager) :
    // none = l'app lit la video a la source, direct = via le serveur (son IP),
    // proxy = via le serveur et le proxy externe ci-dessous.
    // Par defaut : via le proxy externe s'il est fourni au premier lancement (Docker).
    addonMode: ['socks', 'http'].includes(process.env.UPSTREAM_MODE) && process.env.UPSTREAM_URL ? 'proxy' : 'direct',
    // Proxy externe (direct | socks | http) : addons en mode "proxy", catalogues et manifests.
    upstream: {
      mode: ['direct', 'socks', 'http'].includes(process.env.UPSTREAM_MODE) ? process.env.UPSTREAM_MODE : 'direct',
      url: process.env.UPSTREAM_URL || ''
    },
    // Alkodiques (src/alko.js) : fichiers AllDebrid verifies, lus par l'API de StreamFusion Reborn.
    // Option desactivee par defaut ; activee, ses versions passent devant celles des addons.
    // alkoMode : chemin de la video (none, direct, proxy) ; vide = le proxy externe s'il est regle.
    alkoEnabled: false,
    alkoUrl: '',
    alkoKey: '',
    alkoDebridKey: '',
    alkoMode: '',
    // Serveur de streaming Stremio (ex: http://stremio-server:11470) pour lire les torrents.
    torrentServer: process.env.TORRENT_SERVER || '',
    // Masque les episodes pas encore sortis.
    hideUnreleased: true,
    // Titres gardes en base par liste de catalogue (bibliotheque, dossier, genre) : au-dela, la
    // liste s'arrete. Une liste gardee s'ouvre tout de suite et se met a jour en arriere-plan.
    catalogMaxItems: 1000,
    // Clip "aucune source disponible" lance quand aucun addon ne fournit la video.
    noSourceVideo: true,
    // Delai max d'attente des addons de sources (ms).
    streamTimeout: 15000,
    // Conversion des videos qu'une app ne lit pas telles quelles (client web...) : "full" (son et
    // image), "audio" (son seulement, l'image doit etre lisible), "off" (jamais : servies telles quelles).
    transcodeMode: 'full',
    // Encodeur video : "auto" (le premier qui marche : NVIDIA, Intel, AMD, Apple, puis processeur),
    // ou impose : nvenc, qsv, vaapi, videotoolbox, amf, software.
    transcodeHw: 'auto',
    // Conversions en meme temps, au plus ; au-dela, les videos sont servies telles quelles.
    transcodeMaxSessions: 2,
    // Lectures en meme temps par profil (0 = illimite), sauf reglage propre au profil.
    maxStreams: 0,
    // Taille maximale d'un fichier propose, par qualite, en Go ({ 2160, 1080, 720, 480 } ; absente =
    // sans limite) : copiee dans chaque nouveau profil, qui la change ensuite librement.
    maxSizes: {},
    // Versions proposees sur les fiches, copie aussi dans chaque nouveau profil : "quality" (une par
    // qualite) ou "releases" (jusqu'a 5 par qualite).
    versionMode: 'quality',
    // Interface web (src/branding.js) : nom (vide = Stremfin) et fichier du logo (data/branding).
    uiName: '',
    uiLogo: '',
    // Debit maximal d'une image convertie (Mbit/s).
    transcodeMaxBitrate: 10,
    // Chemin de FFmpeg (vide : FFMPEG_PATH, puis ffmpeg/bin dans le dossier de Stremfin, puis le PATH).
    ffmpegPath: '',
    // Bandes-annonces de Plex sur les fiches Plex (si le compte rattache y a droit).
    trailersPlex: true,
    // Bandes-annonces YouTube dans Plex, lues par yt-dlp (src/trailers.js), que l'admin installe.
    trailersYtdlp: false,
    // yt-dlp mis a jour tout seul (une verification par jour).
    trailersYtdlpAuto: false,
    // Taille du cache des bandes-annonces, en Mo (les moins recentes sont retirees au-dela).
    trailersCacheMb: 512,
    // Cle API TMDB (v3) : fiches traduites, catalogues Stremfin (tendances, sagas, collections).
    tmdbApiKey: process.env.TMDB_API_KEY || '',
    // Applications Trakt (client id + secret) et Simkl (client id) : suivi des profils.
    // Creees par l'admin sur trakt.tv / simkl.com.
    traktClientId: '',
    traktClientSecret: '',
    simklClientId: '',
    // Serveur Scrob (auto-heberge) : chaque profil y associe son compte par code.
    scrobUrl: '',
    // Langue et pays des fiches TMDB (le pays sert aux sorties et classifications).
    metadataLanguage: 'fr-FR',
    // Boutons "Passer l'intro / le generique" (timestamps de TheIntroDB).
    introSkip: true,
    // Theme du client web Jellyfin servi par Stremfin : "abyss" ou "none" (Jellyfin d'origine).
    webTheme: 'abyss',
    // Banniere Spotlight (venue d'Abyss) sur l'accueil du client web, avec Abyss et ElegantFin.
    webSpotlight: true,
    // Contenu de Spotlight : "trending" (films tendance TMDB) ou "resume" (reprises).
    webSpotlightSource: 'trending',
    // Banniere en haut de l'accueil des apps Emby (src/jellyfin/embyHome.js) : Stremfin annonce
    // alors Emby 4.10 et decrit lui-meme l'accueil.
    embySpotlight: false,
    // Son contenu : tendances TMDB ("movies", "series", "mixed"), "resume" (reprises du profil) ou
    // une bibliotheque ("lib:<id>").
    embySpotlightSource: 'movies',
    // Tri par defaut des bibliotheques dans les apps Emby (qui demandent toujours "par nom") :
    // "catalog" = ordre du catalogue (populaires, tendances...), "name" = par nom.
    embySort: 'catalog',
    // Sauvegarde automatique quotidienne (data/backups) : heure (0-23) et nombre de
    // sauvegardes automatiques gardees.
    backupEnabled: true,
    backupHour: 4,
    backupRetention: 7,
    // IPTV : listes et guides telecharges a nouveau toutes les N heures (1 a 168).
    iptvRefreshHours: 12,
    // Films et episodes : ou chercher d'abord (alko, addons, iptv). A langue et qualite egales, la
    // premiere origine qui a le titre passe devant.
    sourceOrder: ['alko', 'addons', 'iptv'],
    // Enregistrements (TV en direct) : dossier (vide = <data>/recordings), marges avant / apres
    // (minutes) et enregistrements simultanes au plus.
    recordingsPath: '',
    recordingPrePadding: 2,
    recordingPostPadding: 5,
    recordingMaxConcurrent: 2,
    // Journal : niveau (debug | info | warn | error) et requetes HTTP (en debug seulement).
    logLevel: 'info',
    logRequests: false
  };
}

// Preferences de lecture d'un profil : langue audio (vide = langues prioritaires du profil),
// langue des sous-titres (vide = premiere langue prioritaire), et quand les afficher :
// Default (pistes marquees "par defaut" / "forcees"), Always, OnlyForced, Smart (si l'audio
// n'est pas dans la langue des sous-titres), None.
const SUBTITLE_MODES = ['Default', 'Always', 'OnlyForced', 'Smart', 'None'];
const PLAYBACK = { audioLanguage: '', subtitleLanguage: '', subtitleMode: 'Default', playDefaultAudioTrack: false, rememberAudio: true, rememberSubtitles: true, nextEpisodeAutoPlay: true };

function newProfile(name) {
  return {
    id: hex(16),
    name: name || 'Profil',
    code: newCode(),
    createdAt: Date.now(),
    // Aucun addon au depart : fiches, catalogues et traduction viennent de l'integration TMDB ;
    // les addons ajoutes servent aux sources (flux) et a leurs propres catalogues.
    addons: [],
    // Reglages par catalogue : { "<cle>": { enabled, name } } + ordre d'affichage.
    catalogs: {},
    catalogOrder: [],
    // Collections de la bibliotheque attribuees a ce profil (ids) : chacune devient une bibliotheque.
    collections: [],
    // Sources IPTV attribuees (comptes Xtream, listes M3U) : [{ lib, enabled, mode }], dans l'ordre.
    iptv: [],
    // Langues audio a faire remonter en premier dans la liste des sources.
    preferredLanguages: ['fr'],
    // Pistes au lancement (reglables aussi depuis les apps Jellyfin / Emby) : voir PLAYBACK.
    playback: { ...PLAYBACK },
    // Retire des catalogues les films deja vus.
    hideWatched: false,
    // Qualite lancee par defaut (2160, 1080, 720) ; a defaut, la plus proche disponible.
    defaultQuality: '1080',
    // Versions proposees sur une fiche : "quality" (4K, 1080p, 720p) ou "releases" (5 par qualite).
    versionMode: 'quality',
    // CSS applique au client web Jellyfin (navigateur, Jellyfin Media Player) pour ce profil.
    customCss: '',
    // Masque films/series pas encore sortis en VOD, DVD ou a la TV (necessite TMDB).
    onlyReleased: false,
    // Mot de passe du profil (hache scrypt), defini par l'admin ou par l'utilisateur.
    passwordHash: null,
    // Page d'accueil des apps : ordre des sections (homesection0..9 de Jellyfin), null = defaut de l'app.
    homeSections: null,
    // Bibliotheques sans rangee "ajouts recents" sur l'accueil (cles de catalogue).
    latestExcludes: [],
    // Bibliotheques retirees de "Mes medias" et du menu des apps (cles de catalogue), toujours actives.
    myMediaExcludes: [],
    // Rangees "ajouts recents" sans les titres deja vus.
    hidePlayedInLatest: false,
    // Episodes pas encore diffuses affiches dans les saisons (grises, non lisibles).
    displayMissingEpisodes: false,
    // Affiche le profil sur l'ecran "Qui regarde ?" de tous les appareils.
    showOnLogin: false,
    // Lectures en meme temps, choisies par l'admin : null = reglage par defaut, 0 = illimite.
    maxStreams: null,
    // Droit d'enregistrer la TV en direct, donne par l'admin.
    allowRecording: false,
    // Taille maximale d'un fichier propose, par qualite, en Go (voir settings.maxSizes).
    maxSizes: {},
    // Profil desactive : plus aucune connexion possible.
    disabled: false,
    // Avatar : nom du fichier dans data/avatars + date de mise a jour (sert d'etiquette d'image).
    avatar: null,
    avatarAt: null
  };
}

/**
 * Reglages Plex. serverToken = jeton du serveur donne par plex.tv au rattachement (jamais envoye a
 * l'interface). accounts = { idComptePlex: idProfil }.
 */
function defaultPlex() {
  return {
    enabled: false,
    port: Number(process.env.PLEX_PORT) || 32400,
    machineId: hex(20),
    appClientId: hex(16),
    // Cle des signatures des adresses de flux (/library/parts) : un numero de version se devine.
    partSecret: hex(32),
    serverToken: '',
    ownerId: 0,
    ownerName: '',
    ownerThumb: '',
    claimedAt: null,
    extraUrls: [],
    accounts: {},
    // Nom, photo et foyer des comptes lies a un profil (affichage seulement, jamais de jeton).
    accountInfo: {}
  };
}

let state = null;

function load() {
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    raw = {};
  }
  state = {
    serverId: raw.serverId || hex(16),
    // Compte de l'interface d'administration : { username, passwordHash }.
    admin: raw.admin || null,
    settings: { ...defaultSettings(), ...(raw.settings || {}) },
    profiles: Array.isArray(raw.profiles) ? raw.profiles.map((p) => ({ ...newProfile(p.name), ...p })) : [],
    // Bibliotheque d'addons du serveur : [{ id, url, name, manifest }], attribues ensuite aux profils.
    addons: Array.isArray(raw.addons) ? raw.addons : [],
    // Bibliotheques a theme et leurs groupes (voir collections.js), attribuees ensuite aux profils.
    collections: Array.isArray(raw.collections) ? raw.collections : [],
    // Sources IPTV (voir iptvSources.js) : owner = null (serveur) ou id du profil (source privee).
    iptv: Array.isArray(raw.iptv) ? raw.iptv : [],
    // Corrections de donnees deja faites (une seule fois chacune) : ["scrob-utc", ...].
    migrations: Array.isArray(raw.migrations) ? raw.migrations : [],
    // Liens d'invitation pour creer un profil (voir invites.js) : empreinte du jeton seulement.
    invites: Array.isArray(raw.invites) ? raw.invites : [],
    // Telechargements proposes aux profils (lien ou code Downloader, voir downloads.js).
    downloads: Array.isArray(raw.downloads) ? raw.downloads : [],
    // Accueil des apps Plex par defaut (page Accueil, voir home.js) ; null : celui de depart.
    homeDefaults: raw.homeDefaults && Array.isArray(raw.homeDefaults.rows) ? { rows: raw.homeDefaults.rows } : null,
    // Accueil des apps Jellyfin et Emby par defaut (sections, voir jfHome.js) ; null : pas encore regle.
    jfHomeDefaults: raw.jfHomeDefaults && typeof raw.jfHomeDefaults === 'object' ? { sections: Array.isArray(raw.jfHomeDefaults.sections) ? raw.jfHomeDefaults.sections : null } : null,
    // Organisation des bibliotheques par defaut (page Bibliotheques, voir layout.js).
    libraryDefaults: raw.libraryDefaults && typeof raw.libraryDefaults === 'object' ? { id: 'default', catalogs: {}, catalogOrder: [], myMediaExcludes: [], latestExcludes: [], ...raw.libraryDefaults } : null,
    // Apps Plex (voir src/plex) : rattachement a plex.tv et comptes Plex associes aux profils.
    plex: { ...defaultPlex(), ...(raw.plex && typeof raw.plex === 'object' ? raw.plex : {}) }
  };
  // Invitations d'abord rangees sous plex (version de developpement) : deplacees a la racine.
  if (Array.isArray(state.plex.invites)) {
    if (!state.invites.length) state.invites = state.plex.invites;
    delete state.plex.invites;
  }
  // Ancien reglage « chercher dans l'IPTV quand les addons ne trouvent rien » : devenu une option de chaque source.
  if (state.settings.iptvFallback === false) for (const s of state.iptv) s.options = { ...s.options, search: s.options?.search ?? false };
  delete state.settings.iptvFallback;
  state.settings.sourceOrder = cleanOrder(state.settings.sourceOrder);
  state.settings.upstream = { ...defaultSettings().upstream, ...(state.settings.upstream || {}) };
  migratePlatforms();
  // Index des catalogues (essai sur la branche dev, retire) : ses reglages sont supprimes.
  for (const k of Object.keys(state.settings)) if (/^index[A-Z]/.test(k)) delete state.settings[k];
  migrateStreamMode();
  migrateProxyMode();
  migrateLiveKeys();
  // Theme GlassFin retire : ElegantFin, dont il derive, prend sa place.
  if (state.settings.webTheme === 'glassfin') state.settings.webTheme = 'elegantfin';
  // Premier lancement en Docker : compte admin cree depuis AUTH_USER / AUTH_PASS.
  if (!state.admin && process.env.AUTH_USER && process.env.AUTH_PASS) {
    state.admin = { username: process.env.AUTH_USER.trim(), passwordHash: hashPassword(process.env.AUTH_PASS) };
    console.log(`[config] Compte admin "${state.admin.username}" cree depuis AUTH_USER/AUTH_PASS`);
  }
  if (!state.profiles.length) {
    const p = newProfile('Moi');
    state.profiles.push(p);
    console.log(`[config] Profil cree : "${p.name}" - code ${p.code}`);
  }
  save();
  return state;
}

// Ancienne bibliotheque "Plateformes" (remplacee par les collections) : reglages retires.
const PLATFORM_KEY = /\|(platforms\|tmdb-platforms|(movie|series)\|tmdb-provider-\d+)$/;
function migratePlatforms() {
  if (!state.settings.providers) return;
  delete state.settings.providers;
  for (const p of state.profiles) {
    p.catalogs = Object.fromEntries(Object.entries(p.catalogs || {}).filter(([k]) => !PLATFORM_KEY.test(k)));
    p.catalogOrder = (p.catalogOrder || []).filter((k) => !PLATFORM_KEY.test(k));
    p.latestExcludes = (p.latestExcludes || []).filter((k) => !PLATFORM_KEY.test(k));
  }
  // Cartes larges generees pour les plateformes.
  fs.rmSync(path.join(DATA_DIR, 'images'), { recursive: true, force: true });
  console.log('[config] Plateformes retirées (remplacées par les collections)');
}

// TV en direct et Replay masquees depuis une app (anciennes cles "livetv", "replay") : elles sont
// devenues des bibliotheques ("lib:livetv", "lib:replay", page Bibliotheques de l'admin).
function migrateLiveKeys() {
  for (const p of [...state.profiles, state.libraryDefaults].filter(Boolean)) {
    for (const f of ['myMediaExcludes', 'latestExcludes', 'catalogOrder']) {
      if (!Array.isArray(p[f]) || !p[f].some((k) => k === 'livetv' || k === 'replay')) continue;
      p[f] = [...new Set(p[f].map((k) => (k === 'livetv' || k === 'replay' ? `lib:${k}` : k)))];
    }
  }
}

// Ancien reglage global "Lecture des videos" : devient le mode de chaque addon des profils.
function migrateStreamMode() {
  const s = state.settings;
  if (s.streamMode === undefined) return;
  const external = s.upstream.mode !== 'direct' && !!s.upstream.url;
  s.addonMode = s.streamMode === 'redirect' ? 'none' : external ? 'proxy' : 'direct';
  delete s.streamMode;
  for (const p of state.profiles) for (const a of p.addons) if (!a.mode) a.mode = s.addonMode;
  console.log(`[config] Mode des addons : ${s.addonMode} (ancien reglage "Lecture des videos")`);
}

const MODES = ['none', 'direct', 'proxy'];

// Ancien nom du mode "proxy externe" (OLD_PROXY_MODE) : renomme partout dans les reglages enregistres
// (mode des addons et des sources IPTV des profils, reseau des sources IPTV).
const OLD_PROXY_MODE = 'warp';
function migrateProxyMode() {
  let n = 0;
  const fix = (o, k) => {
    if (o && o[k] === OLD_PROXY_MODE) {
      o[k] = 'proxy';
      n++;
    }
  };
  fix(state.settings, 'addonMode');
  for (const p of state.profiles) {
    for (const a of p.addons || []) fix(a, 'mode');
    for (const a of p.iptv || []) fix(a, 'mode');
  }
  for (const s of state.iptv || []) {
    fix(s, 'network');
    fix(s, 'mode');
  }
  if (n) console.log(`[config] Ancien mode du proxy externe renomme en "proxy" (${n} reglage(s))`);
  return n;
}

/**
 * Chaque addon d'un profil renvoie a la bibliotheque (lib = id) : addons des profils sans
 * correspondance ajoutes a la bibliotheque (meme URL = meme addon), puis URL, nom et manifest
 * recopies depuis la bibliotheque.
 */
function linkAddons() {
  const lib = state.addons;
  for (const p of state.profiles) {
    for (const a of p.addons) {
      let l = lib.find((x) => x.id === a.lib) || lib.find((x) => x.url === a.url);
      if (!l) {
        l = { id: hex(8), url: a.url, name: '', manifest: a.manifest || null, addedAt: Date.now() };
        lib.push(l);
      }
      if (!l.manifest && a.manifest) l.manifest = a.manifest;
      a.lib = l.id;
      a.url = l.url;
      a.name = l.name || '';
      a.manifest = l.manifest;
      if (!MODES.includes(a.mode)) a.mode = state.settings.addonMode;
    }
    // Un meme addon une seule fois par profil.
    const seen = new Set();
    p.addons = p.addons.filter((a) => !seen.has(a.lib) && seen.add(a.lib));
  }
}

/** Sources IPTV des profils : seulement celles qui existent, et une source privee chez son proprietaire. */
function linkIptv() {
  const byId = new Map(state.iptv.map((s) => [s.id, s]));
  for (const p of state.profiles) {
    const seen = new Set();
    p.iptv = (Array.isArray(p.iptv) ? p.iptv : []).filter((a) => {
      const s = byId.get(a.lib);
      if (!s || (s.owner && s.owner !== p.id) || seen.has(a.lib)) return false;
      seen.add(a.lib);
      if (!MODES.includes(a.mode)) a.mode = state.settings.addonMode;
      return true;
    });
  }
}

// Revision des reglages en memoire (+1 a chaque enregistrement) : caches des calculs (layout.js).
let rev = 0;
function revision() {
  return rev;
}

function save() {
  rev++;
  linkAddons();
  linkIptv();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, FILE);
}

function get() {
  return state;
}

/** Nombre de lectures en meme temps : 0 (illimite) a 10, ou null (reglage par defaut). */
function cleanStreams(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(10, Math.max(0, n)) : null;
}

const SIZE_KEYS = ['2160', '1080', '720', '480'];

/** Tailles maximales par qualite, en Go (au dixieme) ; vide ou 0 = sans limite. */
function cleanSizes(v) {
  const out = {};
  for (const k of SIZE_KEYS) {
    const n = Math.round(Number(String(v?.[k] ?? '').replace(',', '.')) * 10) / 10;
    if (Number.isFinite(n) && n > 0) out[k] = Math.min(1000, n);
  }
  return out;
}

const ORIGINS = ['alko', 'addons', 'iptv'];
/** Ordre de recherche complet : origines connues, les manquantes a la fin. */
const cleanOrder = (v) => [...new Set([...[].concat(v || []).filter((x) => ORIGINS.includes(x)), ...ORIGINS])];

function updateSettings(patch) {
  const s = state.settings;
  for (const k of Object.keys(defaultSettings())) {
    if (patch[k] === undefined) continue;
    if (['traktClientId', 'traktClientSecret', 'simklClientId'].includes(k)) {
      s[k] = String(patch[k] || '').trim().slice(0, 200);
    } else if (k === 'upstream') {
      s.upstream = {
        mode: ['direct', 'socks', 'http'].includes(patch.upstream?.mode) ? patch.upstream.mode : 'direct',
        url: String(patch.upstream?.url || '').trim()
      };
    } else if (k === 'maxStreams') {
      s.maxStreams = cleanStreams(patch.maxStreams) ?? 0;
    } else if (k === 'maxSizes') {
      s.maxSizes = cleanSizes(patch.maxSizes);
    } else if (k === 'sourceOrder') {
      s.sourceOrder = cleanOrder(patch.sourceOrder);
    } else if (k === 'uiName') {
      // Insere dans les pages et leurs textes : pas de caractere de balise ni d'accolade.
      s.uiName = String(patch.uiName || '').replace(/[<>&"`{}]/g, '').replace(/'/g, '’').replace(/\s+/g, ' ').trim().slice(0, 40);
    } else if (k === 'uiLogo') {
      // Change seulement par l'envoi d'une image (src/branding.js).
      continue;
    } else if (k === 'backupHour') {
      // Minuit (0) est une heure valable.
      const n = Number(patch[k]);
      if (Number.isInteger(n) && n >= 0 && n <= 23) s[k] = n;
    } else if (typeof s[k] === 'boolean') {
      s[k] = !!patch[k];
    } else if (typeof s[k] === 'number') {
      const n = Number(patch[k]);
      if (Number.isFinite(n) && n > 0) s[k] = n;
    } else {
      s[k] = String(patch[k]).trim();
    }
  }
  s.publicUrl = s.publicUrl.replace(/\/+$/, '');
  if (!['abyss', 'elegantfin', 'none'].includes(s.webTheme)) s.webTheme = 'abyss';
  if (!['trending', 'resume'].includes(s.webSpotlightSource)) s.webSpotlightSource = 'trending';
  if (!/^(movies|series|mixed|resume|lib:.+)$/.test(s.embySpotlightSource)) s.embySpotlightSource = 'movies';
  if (!['catalog', 'name'].includes(s.embySort)) s.embySort = 'catalog';
  if (!['debug', 'info', 'warn', 'error'].includes(s.logLevel)) s.logLevel = 'info';
  if (!['full', 'audio', 'off'].includes(s.transcodeMode)) s.transcodeMode = 'full';
  if (!['auto', 'nvenc', 'qsv', 'vaapi', 'videotoolbox', 'amf', 'software'].includes(s.transcodeHw)) s.transcodeHw = 'auto';
  s.transcodeMaxSessions = Math.min(10, Math.max(1, Math.round(Number(s.transcodeMaxSessions)) || 2));
  s.transcodeMaxBitrate = Math.min(100, Math.max(1, Math.round(Number(s.transcodeMaxBitrate)) || 10));
  s.trailersCacheMb = Math.min(50000, Math.max(100, Math.round(Number(s.trailersCacheMb)) || 512));
  s.catalogMaxItems = Math.min(10000, Math.max(100, Math.round(Number(s.catalogMaxItems)) || 1000));
  if (!['fr', 'en', 'es', 'de', 'it'].includes(s.language)) s.language = 'fr';
  s.backupHour = Math.min(23, Math.max(0, Math.round(Number(s.backupHour)) || 0));
  s.backupRetention = Math.min(365, Math.max(1, Math.round(Number(s.backupRetention)) || 7));
  s.iptvRefreshHours = Math.min(168, Math.max(1, Math.round(Number(s.iptvRefreshHours)) || 12));
  s.recordingPrePadding = Math.min(60, Math.max(0, Math.round(Number(patch.recordingPrePadding ?? s.recordingPrePadding)) || 0));
  s.recordingPostPadding = Math.min(120, Math.max(0, Math.round(Number(patch.recordingPostPadding ?? s.recordingPostPadding)) || 0));
  s.recordingMaxConcurrent = Math.min(10, Math.max(1, Math.round(Number(s.recordingMaxConcurrent)) || 2));
  s.torrentServer = s.torrentServer.replace(/\/+$/, '');
  s.scrobUrl = s.scrobUrl.replace(/\/+$/, '');
  if (!['quality', 'releases'].includes(s.versionMode)) s.versionMode = 'quality';
  if (!MODES.includes(s.addonMode)) s.addonMode = 'direct';
  save();
  return s;
}

// ---- Profils ----------------------------------------------------------------

// Sections de l'accueil des apps Jellyfin (valeurs de homesectionN).
const HOME_SECTIONS = ['smalllibrarytiles', 'librarybuttons', 'resume', 'nextup', 'latestmedia', 'resumeaudio', 'resumebook', 'livetv', 'activerecordings', 'none'];

function getProfile(id) {
  const n = String(id || '').toLowerCase().replace(/-/g, '');
  return state.profiles.find((p) => p.id === n);
}

/** Profil par nom d'utilisateur (insensible a la casse et aux espaces autour). */
function findProfileByName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  return state.profiles.find((p) => p.name.trim().toLowerCase() === n) || null;
}

function cleanName(name) {
  const n = String(name || '').trim().replace(/\s+/g, ' ');
  if (!n) throw new Error("Le nom d'utilisateur est obligatoire");
  if (n.length > 40) throw new Error("Nom d'utilisateur trop long (40 caractères max.)");
  return n;
}

function assertUniqueName(name, exceptId) {
  const other = findProfileByName(name);
  if (other && other.id !== exceptId) throw new Error(`Le nom « ${name} » est déjà utilisé`);
}

function requirePassword(password) {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  return hashPassword(password);
}

function addProfile(name, password) {
  const n = cleanName(name);
  assertUniqueName(n);
  const p = newProfile(n);
  p.passwordHash = requirePassword(password);
  p.maxSizes = { ...state.settings.maxSizes };
  p.versionMode = state.settings.versionMode;
  state.profiles.push(p);
  save();
  return p;
}

/** Copie d'un profil : memes addons, bibliotheques et preferences, nouveau nom et nouveau code. */
function duplicateProfile(id, name, password) {
  const src = getProfile(id);
  if (!src) return null;
  const n = cleanName(name);
  assertUniqueName(n);
  const p = newProfile(n);
  p.passwordHash = requirePassword(password);
  // Sources IPTV : seulement celles du serveur (une source privee reste a son proprietaire).
  p.iptv = (src.iptv || []).filter((a) => !state.iptv.find((s) => s.id === a.lib)?.owner).map((a) => ({ ...a }));
  for (const k of ['addons', 'catalogs', 'catalogOrder', 'collections', 'preferredLanguages', 'playback', 'hideWatched', 'defaultQuality', 'versionMode', 'customCss', 'onlyReleased', 'homeSections', 'latestExcludes', 'myMediaExcludes', 'hidePlayedInLatest', 'displayMissingEpisodes', 'maxStreams', 'allowRecording', 'maxSizes']) {
    if (src[k] !== undefined) p[k] = JSON.parse(JSON.stringify(src[k]));
  }
  // Modele sans taille maximale : celles par defaut, comme pour un profil vierge.
  if (!Object.keys(p.maxSizes || {}).length) p.maxSizes = { ...state.settings.maxSizes };
  for (const a of p.addons || []) delete a.own;
  // Comme les sources privees : les collections d'un utilisateur ne se copient pas. Sa version d'une
  // bibliotheque du serveur laisse la place a l'originale.
  const colOf = (id) => state.collections.find((c) => c.id === id);
  p.collections = [...new Set((p.collections || []).map((id) => (colOf(id)?.owner ? colOf(id).from : id)).filter((id) => id && colOf(id)))];
  state.profiles.push(p);
  save();
  return p;
}

function updateProfile(id, patch) {
  const p = getProfile(id);
  if (!p) return null;
  if (typeof patch.name === 'string') {
    const n = cleanName(patch.name);
    assertUniqueName(n, p.id);
    p.name = n;
  }
  if (typeof patch.password === 'string' && patch.password) p.passwordHash = requirePassword(patch.password);
  if (typeof patch.showOnLogin === 'boolean') p.showOnLogin = patch.showOnLogin;
  if (typeof patch.disabled === 'boolean') p.disabled = patch.disabled;
  if (typeof patch.allowRecording === 'boolean') p.allowRecording = patch.allowRecording;
  if ('maxStreams' in patch) p.maxStreams = cleanStreams(patch.maxStreams);
  if (patch.maxSizes && typeof patch.maxSizes === 'object') p.maxSizes = cleanSizes(patch.maxSizes);
  if (patch.homeSections === null) p.homeSections = null;
  else if (Array.isArray(patch.homeSections)) {
    p.homeSections = patch.homeSections.map(String).filter((x) => HOME_SECTIONS.includes(x)).slice(0, 10);
  }
  if (Array.isArray(patch.latestExcludes)) p.latestExcludes = patch.latestExcludes.map(String);
  if (Array.isArray(patch.myMediaExcludes)) p.myMediaExcludes = patch.myMediaExcludes.map(String);
  if (typeof patch.hidePlayedInLatest === 'boolean') p.hidePlayedInLatest = patch.hidePlayedInLatest;
  if (typeof patch.displayMissingEpisodes === 'boolean') p.displayMissingEpisodes = patch.displayMissingEpisodes;
  if (Array.isArray(patch.preferredLanguages)) {
    p.preferredLanguages = patch.preferredLanguages.map((l) => String(l).toLowerCase().trim()).filter(Boolean);
  }
  if (patch.playback && typeof patch.playback === 'object') {
    const { to2 } = require('./languages');
    const pb = { ...PLAYBACK, ...(p.playback || {}) };
    const x = patch.playback;
    if (typeof x.audioLanguage === 'string') pb.audioLanguage = to2(x.audioLanguage).slice(0, 8);
    if (typeof x.subtitleLanguage === 'string') pb.subtitleLanguage = to2(x.subtitleLanguage).slice(0, 8);
    if (SUBTITLE_MODES.includes(x.subtitleMode)) pb.subtitleMode = x.subtitleMode;
    for (const k of ['playDefaultAudioTrack', 'rememberAudio', 'rememberSubtitles', 'nextEpisodeAutoPlay']) if (typeof x[k] === 'boolean') pb[k] = x[k];
    p.playback = pb;
  }
  if (typeof patch.hideWatched === 'boolean') p.hideWatched = patch.hideWatched;
  if (typeof patch.onlyReleased === 'boolean') p.onlyReleased = patch.onlyReleased;
  if (['2160', '1080', '720', '480'].includes(String(patch.defaultQuality))) p.defaultQuality = String(patch.defaultQuality);
  if (['quality', 'releases'].includes(patch.versionMode)) p.versionMode = patch.versionMode;
  if (typeof patch.customCss === 'string') {
    if (patch.customCss.length > 100000) throw new Error('CSS trop long (100 Ko max.)');
    p.customCss = patch.customCss;
  }
  if (patch.catalogs && typeof patch.catalogs === 'object') {
    // Les images des tuiles "Mes medias" se reglent a part : on les garde.
    const before = p.catalogs || {};
    p.catalogs = Object.fromEntries(
      Object.entries(patch.catalogs).map(([k, v]) => [k, before[k]?.image ? { ...v, image: before[k].image } : v])
    );
    // Reglages des bibliotheques ("lib:...", page Bibliotheques) : geres a part, gardes.
    for (const [k, v] of Object.entries(before)) if (k.startsWith('lib:') && !(k in p.catalogs)) p.catalogs[k] = v;
  }
  if (Array.isArray(patch.catalogOrder)) p.catalogOrder = patch.catalogOrder.map(String);
  save();
  return p;
}

function removeProfile(id) {
  const before = state.profiles.length;
  state.profiles = state.profiles.filter((p) => p.id !== id);
  // Sources IPTV privees du profil : retirees avec lui (leurs chaines aussi, voir iptvSources).
  const orphans = state.iptv.filter((s) => s.owner === id);
  if (orphans.length) {
    state.iptv = state.iptv.filter((s) => s.owner !== id);
    try {
      for (const s of orphans) {
        require('./iptv/store').drop(s.id);
        require('./libraryImages').dropFile(s.image);
      }
    } catch {}
  }
  if (state.profiles.length !== before) save();
  return state.profiles.length !== before;
}

// ---- Compte admin -------------------------------------------------------------

function hasAdmin() {
  return !!state.admin?.passwordHash;
}

function checkAdmin(username, password) {
  if (!hasAdmin()) return false;
  const okUser = String(username || '').trim().toLowerCase() === state.admin.username.toLowerCase();
  // On verifie le mot de passe meme si le nom est faux (temps de reponse constant).
  const okPass = verifyPassword(password, state.admin.passwordHash);
  return okUser && okPass;
}

function setAdmin(username, password) {
  const u = String(username || '').trim();
  if (!u) throw new Error("Le nom d'utilisateur est obligatoire");
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  state.admin = { username: u, passwordHash: hashPassword(password) };
  save();
}

function renameAdmin(username) {
  const u = String(username || '').trim();
  if (!u) throw new Error("Le nom d'utilisateur est obligatoire");
  state.admin.username = u;
  save();
}

/** Normalise une URL d'addon : stremio:// -> https://, et toujours en /manifest.json. */
function normalizeManifestUrl(url) {
  let u = String(url || '').trim();
  if (u.startsWith('stremio://')) u = 'https://' + u.slice('stremio://'.length);
  if (!/^https?:\/\//i.test(u)) throw new Error('URL invalide');
  if (!/\/manifest\.json(\?.*)?$/.test(u)) u = u.replace(/\/+$/, '') + '/manifest.json';
  return u;
}

module.exports = { cleanStreams,
  revision,
  DATA_DIR,
  load,
  save,
  get,
  updateSettings,
  getProfile,
  findProfileByName,
  addProfile,
  duplicateProfile,
  updateProfile,
  removeProfile,
  normalizeManifestUrl,
  MODES,
  PLAYBACK,
  SUBTITLE_MODES,
  HOME_SECTIONS,
  hasAdmin,
  checkAdmin,
  setAdmin,
  renameAdmin
};
