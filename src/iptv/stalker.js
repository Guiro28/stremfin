// Portail Stalker / Ministra (adresse MAC) : Stremfin se presente comme une box MAG.
//   connexion   stb/handshake -> jeton ; stb/get_profile le valide (status 1 : refuse, 2 :
//               identifiant demande, stb/do_auth) ; ensuite "Authorization: Bearer" + cookie mac
//   chaines     itv/get_genres, itv/get_all_channels (sinon itv/get_ordered_list page par page)
//   lecture     itv/create_link -> adresse valable quelques secondes, demandee a chaque lecture
//   films       vod/ et series/get_ordered_list page par page ; saisons : meme appel avec movie_id ;
//               lecture par vod/create_link (series = numero de l'episode)
//   guide       itv/get_epg_info (tout le guide a venir)
//   replay      epg/get_simple_data_table -> id du programme, puis tv_archive/create_link
// Un refus arrive en HTTP 200 avec un petit texte ("Authorization failed."), jamais en 401.
//
// L'adresse d'une chaine n'est donc pas fixe : la base garde "stalker://ch/<id>?c=<cmd>" (et
// "stalker://archive/<id>?s=&e=" pour un programme passe), et open() demande le vrai lien au moment
// de lire. ".m3u8" apres l'id : le portail sert cette chaine en HLS.
//
// Prudence : un portail peut lier l'identite (numero de serie, device id) a la MAC des le premier
// get_profile, et bloquer l'IP apres des refus. L'identite ne change donc jamais d'elle-meme, un
// refus n'est pas reessaye avant REFUSED_WAIT, et les pages sont lues une par une.
const crypto = require('crypto');
const { db } = require('../db');
const fetchIptv = require('./fetch');
const { request } = require('../http');

function log(...args) {
  console.log(new Date().toISOString(), '[stalker]', ...args);
}

const MAG_UA = 'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3';
// Certains serveurs video refusent la forme longue : 2e essai avec celle-ci.
const SHORT_UA = 'MAG200 stbapp ver: 2 rev: 250';
const VERSION =
  'ImageDescription: 0.2.18-r23-250; ImageDate: Wed Aug 29 10:49:53 EEST 2018; PORTAL version: 5.6.2; API Version: JS API version: 343; STB API version: 146; Player Engine version: 0x58c';
const REFUSED_WAIT = 10 * 60e3;
const MAX_LOGINS = 4; // par 5 min : au-dela, un autre appareil utilise la meme MAC
const LINK_REUSE = 10 * 60e3;
const MAX_PAGES = 2000;

/** Refus du portail : inutile (et risque) de reessayer tout de suite. */
class RefusedError extends Error {
  constructor(message) {
    super(message);
    this.refused = true;
  }
}

/** Id d'une chaine du portail dans son guide. */
const guideChannel = (id) => `portail:${id}`;

const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const truthy = (v) => v === true || String(v ?? '').toLowerCase() === 'true' || Number(v) >= 1;
const rowsIn = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
/** Texte du portail sans balises ni adresse MAC (messages affiches et journal). */
const plain = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, '…').replace(/\s+/g, ' ').trim().slice(0, 200);

// ---- Adresse et identite -----------------------------------------------------------------------

/** "hote:port/c/", "http://hote/stalker_portal/c" -> adresse complete, sans parametres. */
function normalizePortal(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error("L'adresse du portail est obligatoire");
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  let u;
  try {
    u = new URL(s);
  } catch {
    throw new Error('Adresse du portail invalide');
  }
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/index\.html?$/i, '').replace(/\/+$/, '')}`;
}

/** "00-1a-79-aa-bb-cc", "001A79AABBCC" -> "00:1A:79:AA:BB:CC". */
function normalizeMac(input) {
  const hex = String(input || '').replace(/[\s:.\-]/g, '').toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(hex)) throw new Error('Adresse MAC invalide (exemple : 00:1A:79:12:34:56)');
  return hex.match(/../g).join(':');
}

/** MAC affichee dans l'interface : milieu masque. */
function maskMac(mac) {
  const p = String(mac || '').split(':');
  return p.length === 6 ? `${p[0]}:${p[1]}:${p[2]}:••:••:${p[5]}` : '';
}

/**
 * Numero de serie envoye si aucun n'est saisi. Un portail peut le lier a la MAC (ou bloquer l'IP
 * s'il manque) : ne jamais changer ce calcul.
 */
function serialOf(src) {
  return src.sn || crypto.createHash('md5').update(src.mac).digest('hex').slice(0, 13).toUpperCase();
}

/** Adresses d'API a essayer pour ce que l'utilisateur a saisi, la plus probable d'abord. */
function endpointsOf(server) {
  const u = new URL(server);
  const at = (p) => `${u.protocol}//${u.host}${p}`;
  const path = u.pathname.replace(/\/+$/, '');
  if (/\.php$/i.test(path)) return [at(path)];
  const base = path.replace(/\/c$/i, '');
  const out = /stalker_portal|ministra/i.test(base)
    ? [`${base}/server/load.php`, `${base}/portal.php`]
    : [`${base}/portal.php`, `${base}/server/load.php`, `${base}/stalker_portal/server/load.php`];
  if (/\/c$/i.test(path)) out.push(`${path}/portal.php`);
  return [...new Set(out.map(at))];
}

/** Racine du portail d'une adresse d'API (logos, Referer). */
function baseOf(endpoint) {
  return endpoint.replace(/\/(server\/load|portal)\.php$/i, '');
}

function sameHost(a, b) {
  try {
    return new URL(a).hostname.replace(/\.$/, '') === new URL(b).hostname.replace(/\.$/, '');
  } catch {
    return false;
  }
}

const isLoopback = (h) => /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])$/i.test(h);

function timezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Paris';
}

// ---- Session ---------------------------------------------------------------------------------------

// Une session par identite (pas par source) : l'apercu de l'ajout et la source ajoutee ensuite
// partagent le meme jeton, donc une seule connexion au portail.
const sessions = new Map();

function fingerprint(src) {
  return sha1([src.server, src.mac, src.sn, src.deviceId, src.deviceId2, src.username, src.password, src.network].map((x) => x || '').join('|'));
}

function sessionOf(src) {
  const k = fingerprint(src);
  if (!sessions.has(k)) sessions.set(k, { endpoint: null, token: null, pending: null, logins: [], refused: null, watchdog: 120, shortUa: false, account: null });
  return sessions.get(k);
}

/** Session d'une source retiree ou modifiee : oubliee. */
function forget(src) {
  const s = sessions.get(fingerprint(src));
  if (s) clearInterval(s.timer);
  sessions.delete(fingerprint(src));
}

function apiHeaders(src, endpoint, token) {
  const h = {
    'user-agent': src.userAgent || MAG_UA,
    'x-user-agent': 'Model: MAG250; Link: WiFi',
    referer: `${baseOf(endpoint)}/c/`,
    cookie: `mac=${encodeURIComponent(src.mac)}; stb_lang=en; timezone=${encodeURIComponent(timezone())}`
  };
  if (token) h.authorization = `Bearer ${token}`;
  return h;
}

/** cmd tel qu'une box l'envoie : "%" garde (deja encode), seuls les separateurs sont proteges. */
function encodeCmd(cmd) {
  return String(cmd).replace(/[^\w\-.~:/?=+,@$[\]!*'()%]/g, encodeURIComponent);
}

function queryOf(params) {
  return Object.entries(params)
    .map(([k, v]) => `${k}=${k === 'cmd' ? encodeCmd(v) : encodeURIComponent(String(v))}`)
    .join('&');
}

/** Une requete au portail : { js } , { denied } (refus en texte) ou { page } (pas une API). */
async function send(src, endpoint, token, params, { upstream, timeout = 20000, max = 5e6, urgent = true } = {}) {
  const url = `${endpoint}?${queryOf({ ...params, JsHttpRequest: '1-xml' })}`;
  const { stream, finalUrl } = await fetchIptv.open(url, { source: src, upstream, timeout, urgent, sameHostHeaders: true, headers: apiHeaders(src, endpoint, token) });
  const text = (await fetchIptv.readLimited(stream, max)).toString('utf8').replace(/^\uFEFF/, '').trim();
  if (text.length < 300 && /^(authorization failed|access denied|unauthorized request)/i.test(text)) return { denied: text };
  if (!text) return { empty: true };
  try {
    const body = JSON.parse(text);
    if (typeof body.js?.error === 'string' && /authorization failed|invalid token|unauthorized/i.test(body.js.error)) return { denied: body.js.error };
    return { js: body.js, body };
  } catch {
    return { page: finalUrl || url };
  }
}

const unreachable = (e) => /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH/.test(`${e.code || ''} ${e.message}`);

/** Poignee de main sur une adresse d'API : jeton, ou raison de l'echec. */
async function handshake(src, endpoint, withToken) {
  const token = withToken ? crypto.randomBytes(16).toString('hex').toUpperCase() : '';
  const r = await send(src, endpoint, null, { type: 'stb', action: 'handshake', token, prehash: token ? sha1(token).toUpperCase() : '' }, { timeout: 15000 });
  if (r.js?.token) return { token: String(r.js.token) };
  return r;
}

/** Trouve l'adresse d'API du portail (celle deja connue d'abord) et y obtient un jeton. */
async function discover(src, before) {
  const known = src.account?.server === src.server ? src.account?.endpoint : null;
  const list = [...new Set([before, known, ...endpointsOf(src.server)].filter(Boolean))];
  const missing = [];
  let open = null;
  let last = null;
  for (let i = 0; i < list.length; i++) {
    const endpoint = list[i];
    try {
      const r = await handshake(src, endpoint);
      if (r.token) return { endpoint, token: r.token };
      if (r.denied) last = new RefusedError(`Le portail refuse la connexion : ${plain(r.denied)}`);
      // API sans jeton (certains panneaux) : gardee si rien d'autre ne repond.
      if (r.js !== undefined && !open) open = endpoint;
      // Page du portail (.../c/) : son API est a cote, parfois sur un autre hote.
      if (r.page && /\/c\/?(index\.html)?$/i.test(new URL(r.page).pathname)) {
        for (const e of endpointsOf(normalizePortal(r.page))) if (!list.includes(e) && list.length < 10) list.push(e);
      }
    } catch (e) {
      if (unreachable(e)) throw new Error('Portail injoignable (adresse ou port à vérifier)');
      if (e.status === 404) missing.push(endpoint);
      last = last || e;
    }
  }
  // Portails qui repondent 404 a une poignee de main sans jeton propose.
  for (const endpoint of missing.slice(0, 2)) {
    const r = await handshake(src, endpoint, true).catch(() => ({}));
    if (r.token) return { endpoint, token: r.token };
  }
  if (open) {
    const r = await send(src, open, null, { type: 'itv', action: 'get_genres' }).catch(() => ({}));
    if (rowsIn(r.js).length) return { endpoint: open, token: null };
  }
  if (last?.refused) throw last;
  throw new Error("Aucun portail Stalker trouvé à cette adresse. Copie l'adresse donnée par ton fournisseur, souvent terminée par /c/");
}

function profileParams(src, second) {
  const sn = serialOf(src);
  return {
    type: 'stb',
    action: 'get_profile',
    hd: 1,
    ver: VERSION,
    num_banks: 2,
    sn,
    stb_type: 'MAG250',
    client_type: 'STB',
    image_version: 218,
    video_out: 'hdmi',
    device_id: src.deviceId || '',
    device_id2: src.deviceId2 || src.deviceId || '',
    signature: '',
    auth_second_step: second ? 1 : 0,
    hw_version: '1.7-BD-00',
    not_valid_token: 0,
    metrics: JSON.stringify({ mac: src.mac, sn, type: 'STB', model: 'MAG250', uid: '', random: '' }),
    hw_version_2: sha1(src.mac),
    timestamp: Math.floor(Date.now() / 1000),
    api_signature: 262,
    prehash: ''
  };
}

const saidOf = (js) => [plain(js?.msg), plain(js?.block_msg)].filter(Boolean).join(' ');

/**
 * Certains panneaux renvoient status 1 pour un compte valable, sans explication : le portail tranche
 * lui-meme, une seule question. Un compte refuse n'a aucun groupe (ou seulement « * », tous).
 */
async function serves(src, s) {
  const r = await send(src, s.endpoint, s.token, { type: 'itv', action: 'get_genres' }).catch(() => ({}));
  return rowsIn(r.js).some((g) => g?.id !== undefined && String(g.id) !== '*');
}

/** Message clair pour un refus de get_profile. */
function refusal(js) {
  const said = saidOf(js);
  if (/device.?conflict|mismatch|damaged/i.test(said)) {
    return new RefusedError("Cette adresse MAC est déjà liée à un autre appareil. Recopie le numéro de série et les Device ID de ta box ou de ton app dans les options avancées");
  }
  return new RefusedError(`Le portail refuse cette adresse MAC${said ? ` : ${said}` : ' (inconnue, expirée, ou numéro de série différent)'}`);
}

async function doLogin(src, s) {
  const { endpoint, token } = await discover(src, s.endpoint);
  s.endpoint = endpoint;
  s.token = token;
  s.watchdog = 120;
  if (!token) return; // portail sans jeton : rien a valider
  const profile = async (second) => {
    let r;
    try {
      r = await send(src, endpoint, s.token, profileParams(src, second));
    } catch (e) {
      // Protection contre les faux appareils (panneaux de type Xtream) : 404 et IP bloquee.
      if ([401, 403, 404].includes(e.status)) throw new RefusedError("Le portail rejette cet appareil : vérifie l'adresse MAC et le numéro de série avant de réessayer (il peut bloquer ton adresse IP)");
      throw e;
    }
    if (r.denied) throw new RefusedError(`Le portail refuse cette adresse MAC : ${plain(r.denied)}`);
    if (!r.js || typeof r.js !== 'object') throw new Error('Le portail ne répond pas correctement (profil vide)');
    return r.js;
  };
  let js = await profile(false);
  if (Number(js.status) === 2) {
    if (!src.username) throw new RefusedError('Ce portail demande un identifiant et un mot de passe (options avancées)');
    const r = await send(src, endpoint, s.token, { type: 'stb', action: 'do_auth', login: src.username, password: src.password || '', device_id: src.deviceId || '', device_id2: src.deviceId2 || src.deviceId || '' });
    if (!truthy(r.js)) throw new RefusedError('Identifiant ou mot de passe refusés par le portail');
    js = await profile(true);
  }
  if (js.token) s.token = String(js.token);
  if (Number(js.status) >= 1) {
    const error = refusal(js);
    if (saidOf(js) || !(await serves(src, s))) {
      // Noms des champs remplis seulement : jamais leurs valeurs (identite de la box).
      log(`${fetchIptv.redact(src.server)} : profil refusé, status ${Number(js.status)}, blocked ${Number(js.blocked) || 0}, champs remplis : ${Object.keys(js).filter((k) => js[k] && js[k] !== '0').slice(0, 40).join(' ') || 'aucun'}`);
      throw error;
    }
    log(`${fetchIptv.redact(src.server)} : profil annoncé refusé (status ${Number(js.status)}) mais les chaînes sont données, connexion gardée`);
  }
  s.watchdog = Math.min(600, Math.max(30, Number(js.watchdog_timeout) || 120));
  s.profile = { expires: js.expire_billing_date || js.expirydate || js.end_date || null };
  // Premier signe de vie : certains portails ne servent les flux qu'apres lui.
  await ping(src, s, true);
}

/** Session ouverte, ou connexion au portail (une seule a la fois). force : ignore un refus recent. */
function login(src, { force = false } = {}) {
  const s = sessionOf(src);
  if (s.pending) return s.pending;
  if (s.ready) return Promise.resolve(s);
  const now = Date.now();
  if (s.refused && !force && now - s.refused.at < REFUSED_WAIT) return Promise.reject(new RefusedError(s.refused.message));
  s.logins = s.logins.filter((t) => now - t < 5 * 60e3);
  if (s.logins.length >= MAX_LOGINS) return Promise.reject(new Error('Le portail coupe la session sans arrêt : la même adresse MAC est sûrement utilisée par une autre box ou une autre app'));
  s.pending = doLogin(src, s)
    .then(() => {
      s.refused = null;
      s.ready = true;
      s.at = Date.now();
      s.logins.push(s.at);
      log(`${fetchIptv.redact(src.server)} : connecté (${s.token ? 'jeton obtenu' : 'portail sans jeton'})`);
      return s;
    })
    .catch((e) => {
      s.ready = false;
      s.token = null;
      if (e.refused) s.refused = { at: Date.now(), message: e.message };
      log(`${fetchIptv.redact(src.server)} : connexion impossible (${e.message})`);
      throw e;
    })
    .finally(() => (s.pending = null));
  return s.pending;
}

/** Appel authentifie : renvoie la reponse complete ({ js, ... }). Jeton perdu : une reconnexion. */
async function call(src, params, opts = {}) {
  const s = sessionOf(src);
  if (!s.ready || s.pending) await login(src);
  for (let attempt = 0; ; attempt++) {
    const used = s.token;
    const r = await send(src, s.endpoint, s.token, params, opts).catch((e) => {
      if (e.status === 401 || e.status === 403) return { denied: e.message };
      throw e;
    });
    // Reponse vide : jeton perime chez certains panneaux (sauf juste apres la connexion).
    if (r.denied || (r.empty && !attempt && Date.now() - s.at > 60e3)) {
      if (attempt) throw new Error('Le portail refuse la demande (session expirée)');
      // Une autre requete s'est peut-etre deja reconnectee entre-temps.
      if (s.token === used) {
        s.ready = false;
        await login(src);
      } else if (s.pending) await s.pending;
      continue;
    }
    if (r.page) throw new Error('Réponse illisible du portail');
    return r.empty ? { js: null, body: {} } : r;
  }
}

// ---- Signe de vie pendant une lecture ---------------------------------------------------------------

function ping(src, s, init = false) {
  // Jamais de reconnexion ici : si une autre box a pris la session, on ne se la dispute pas.
  return send(src, s.endpoint, s.token, { type: 'watchdog', action: 'get_events', init: init ? 1 : 0, cur_play_type: init ? 0 : 1, event_active_id: 0 }).catch(() => {});
}

function keepAlive(src) {
  const s = sessionOf(src);
  if (s.timer) return;
  s.timer = setInterval(() => {
    if (!s.ready || !require('./relay').connectionsOf(src.id)) {
      clearInterval(s.timer);
      s.timer = null;
      return;
    }
    ping(src, s);
  }, s.watchdog * 1000);
  s.timer.unref();
}

// ---- Compte et chaines ------------------------------------------------------------------------------

function dateOf(v) {
  if (!v) return null;
  const t = /^\d{9,10}$/.test(String(v)) ? Number(v) * 1000 : Date.parse(String(v).replace(/^(\d{4}-\d\d-\d\d) /, '$1T'));
  return Number.isFinite(t) && t > Date.UTC(2015, 0, 1) && t < Date.UTC(2100, 0, 1) ? t : null;
}

/** Connexion pour l'admin : etat du compte. */
async function account(src) {
  const s = await login(src);
  const info = (await call(src, { type: 'account_info', action: 'get_main_info' }).catch(() => ({}))).js || {};
  return {
    status: 'Active',
    // "phone" : date d'expiration chez les panneaux de type Xtream.
    expires: dateOf(info.end_date) || dateOf(info.exp_date) || dateOf(s.profile?.expires) || dateOf(info.phone),
    maxConnections: Number(src.maxConnections) || 1,
    trial: false,
    formats: [],
    endpoint: s.endpoint,
    server: src.server
  };
}

function b64(s) {
  return Buffer.from(String(s)).toString('base64url');
}

function channelUrl(id, cmd, { hls, link }) {
  return `stalker://ch/${encodeURIComponent(id)}${hls ? '.m3u8' : ''}?c=${b64(cmd)}${link ? '&l=1' : ''}`;
}

/** Adresse contenue dans un cmd ("ffrt http://...", "auto /media/1.mpg") : sans son prefixe. */
function bare(cmd) {
  return String(cmd || '').trim().replace(/^(?!\w+:\/\/)[\w-]+\s+(?=\S)/, '').trim();
}

/** Adresse lisible telle quelle dans un cmd, ou null si le portail doit donner un lien. */
function directUrl(cmd, endpoint) {
  const url = bare(cmd);
  if (!/^https?:\/\//i.test(url)) return null;
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  // "http://localhost/ch/123_" : consigne pour le portail, pas une adresse.
  if (/^\/ch\/\d+_/.test(u.pathname)) return null;
  if (isLoopback(u.hostname) && !(endpoint && sameHost(url, endpoint))) return null;
  return url;
}

const isHlsUrl = (url) => /\.m3u8(\?|$)|[?&](ext|extension)=\.?m3u8(&|$)/i.test(url);
const isFlaggedHls = (url) => /^stalker:\/\/ch\/[^?]*\.m3u8\?/.test(url);
/** Lien fixe qui contient un jeton de session : perime a la prochaine connexion. */
const isVolatile = (url) => /[?&](play_token|token)=|\/play\//i.test(url);

function logoOf(logo, endpoint) {
  const l = String(logo || '').trim();
  if (/^https?:\/\//i.test(l)) return l;
  if (!l) return '';
  if (l.startsWith('/')) return new URL(l, endpoint).toString();
  return `${baseOf(endpoint)}/misc/logos/320/${encodeURI(l)}`;
}

/** Toutes les chaines : en un appel, sinon page par page (une a la fois). */
async function allChannels(src) {
  const one = await call(src, { type: 'itv', action: 'get_all_channels' }, { timeout: 90000, max: 200e6 }).catch((e) => {
    if (e.refused) throw e;
    return { js: null };
  });
  const list = rowsIn(one.js?.data ?? (Array.isArray(one.js) ? one.js : null)).filter((c) => c && c.id !== undefined);
  if (list.length) return list;
  const seen = new Map();
  for (let p = 1; p <= MAX_PAGES; p++) {
    const r = await call(src, { type: 'itv', action: 'get_ordered_list', genre: '*', force_ch_link_check: '', fav: 0, sortby: 'number', hd: 0, p }, { urgent: false });
    const rows = rowsIn(r.js?.data);
    const before = seen.size;
    for (const c of rows) if (c?.id !== undefined) seen.set(String(c.id), c);
    // Page vide ou deja vue (certains portails ignorent "p") : fin de la liste.
    if (!rows.length || seen.size === before || seen.size >= (Number(r.js?.total_items) || Infinity)) break;
  }
  return [...seen.values()];
}

/** Chaines en direct du portail, au format des entrees M3U (voir m3u.parse). */
async function liveEntries(src, acc) {
  const s = await login(src);
  const genres = new Map(rowsIn((await call(src, { type: 'itv', action: 'get_genres' })).js).filter((g) => g && g.id !== '*').map((g) => [String(g.id), plain(g.title)]));
  const list = await allChannels(src);
  if (!list.length) throw new Error('Le portail ne donne aucune chaîne');
  if (list.length > 100000) throw new Error('Trop de chaînes (plus de 100 000)');
  const needsLink = (c, cmd) => truthy(c.use_http_tmp_link) || truthy(c.use_load_balancing) || !directUrl(cmd, s.endpoint);
  const cmdOf = (c) => String(c.cmd || c.cmds?.[0]?.url || '').trim();
  // Format des liens (MPEG-TS ou HLS), le meme pour tout le portail en general : celui vu a la
  // lecture (learnFormat), sinon lu sur un lien, sans l'ouvrir.
  const known = new Map(db.prepare("SELECT key, url FROM iptv_channels WHERE source = ? AND url LIKE 'stalker://ch/%'").all(String(src.id || '')).map((r) => [r.key, isFlaggedHls(r.url)]));
  let hlsLinks = [...known.values()].filter(Boolean).length > known.size / 2;
  let asked = 0;
  for (const c of known.size ? [] : list) {
    const cmd = cmdOf(c);
    if (!cmd || !needsLink(c, cmd) || /^[^\p{L}\p{N}]{2}/u.test(String(c.name || '##').trim())) continue;
    try {
      hlsLinks = isHlsUrl(await createLink(src, 'itv', cmd, String(c.id)));
      break;
    } catch {
      if (++asked >= 3) break;
    }
  }
  const entries = [];
  for (const c of list) {
    const id = String(c.id);
    const name = plain(c.name);
    const cmd = cmdOf(c);
    if (!name || !cmd) continue;
    const link = needsLink(c, cmd);
    const direct = directUrl(cmd, s.endpoint);
    const genre = String(c.tv_genre_id ?? '');
    const archive = truthy(c.enable_tv_archive) || truthy(c.tv_archive) || truthy(c.archive);
    // Duree d'archive en heures.
    const days = archive ? Math.max(1, Math.ceil((Number(c.tv_archive_duration) || 24) / 24)) : 0;
    entries.push({
      kind: 'live',
      xid: id,
      name,
      tvgId: String(c.xmltv_id || c.epg_channel_id || ''),
      tvgName: '',
      logo: logoOf(c.logo, s.endpoint),
      number: /^\d+(\.\d+)?$/.test(String(c.number ?? '')) ? String(c.number) : '',
      group: genres.get(genre) || '',
      groupId: genre,
      url: channelUrl(id, cmd, { link, hls: direct && !link ? isHlsUrl(direct) : (known.get(`x:${id}`) ?? hlsLinks) }),
      headers: {},
      catchup: days ? { mode: 'stalker', days, source: '' } : null
    });
  }
  acc.formats = [hlsLinks ? 'm3u8' : 'ts'];
  return { entries };
}

/**
 * Format reel d'une chaine, vu a la lecture : garde pour les prochaines fois. Premiere chaine de
 * ce format chez ce portail : toutes ses chaines a lien sont supposees pareilles.
 */
function learnFormat(source, id, hls) {
  const sourceId = source.parent || source.id;
  const rows = db.prepare("SELECT key, url FROM iptv_channels WHERE source = ? AND url LIKE 'stalker://ch/%'").all(sourceId);
  const linked = rows.filter((r) => r.url.endsWith('&l=1'));
  const first = !linked.some((r) => isFlaggedHls(r.url) === hls);
  const set = db.prepare('UPDATE iptv_channels SET url = ? WHERE source = ? AND key = ?');
  for (const r of rows) {
    if (isFlaggedHls(r.url) === hls || !(r.key === `x:${id}` || (first && linked.includes(r)))) continue;
    set.run(hls ? r.url.replace('?', '.m3u8?') : r.url.replace('.m3u8?', '?'), sourceId, r.key);
  }
  require('./merge').invalidate(sourceId);
}

// ---- Films et series --------------------------------------------------------------------------------

/** cmd lisible d'un film ou d'une saison : JSON en base64 (panneaux de type Xtream), sinon {}. */
function cmdInfo(cmd) {
  try {
    const o = JSON.parse(Buffer.from(String(cmd), 'base64').toString('utf8'));
    return o && typeof o === 'object' ? o : {};
  } catch {
    return {};
  }
}

/** Categories de films (vod) ou de series du portail : [{ id, name }]. */
async function vodCategories(src, type) {
  const r = await call(src, { type, action: 'get_categories' }, { urgent: false });
  return rowsIn(r.js).filter((c) => c && c.id !== undefined && String(c.id) !== '*').map((c) => ({ id: String(c.id), name: plain(c.title) }));
}

/** Une page de films (vod) ou de series, les plus recents d'abord : { rows, total, size }. */
async function vodPage(src, type, p, extra = {}, urgent = false) {
  const r = await call(src, { type, action: 'get_ordered_list', category: '*', genre: '*', p, sortby: 'added', ...extra }, { urgent, timeout: 30000 });
  const rows = rowsIn(r.js?.data).filter((x) => x && x.id !== undefined);
  return { rows, total: Number(r.js?.total_items) || 0, size: Number(r.js?.max_page_items) || rows.length };
}

/** Ids du portail ("95:95") sans ":" : il separe les parties des identifiants de Stremfin. */
const vodId = (id) => String(id).replace(/:/g, '_');
const portalId = (id) => String(id).replace(/_/g, ':');

/** Adresse interne d'un film : le vrai lien est demande au portail a la lecture. */
const vodUrl = (id, cmd) => `stalker://vod/${encodeURIComponent(vodId(id))}?c=${b64(cmd)}`;

/** Extension du fichier annoncee par le portail (mkv, mp4...), ou null. */
function vodExt(cmd) {
  const m = JSON.stringify(cmdInfo(cmd).target_container || '').match(/\b(mkv|mp4|avi|m4v|mov|ts|webm|mpg|flv|wmv)\b/i);
  return m ? m[1].toLowerCase() : null;
}

/** Episodes d'une serie : une ligne par saison chez le portail, avec ses numeros d'episodes. */
async function vodEpisodes(src, id) {
  const out = new Map();
  for (let p = 1; p <= 10; p++) {
    const r = await vodPage(src, 'series', p, { movie_id: portalId(id), season_id: 0, episode_id: 0 }, true);
    const before = out.size;
    for (const x of r.rows) {
      const season = Number(cmdInfo(x.cmd).season_num ?? String(x.id).split(':')[1] ?? (String(x.name).match(/\d+/) || [])[0]);
      if (!x.cmd || !Number.isFinite(season)) continue;
      for (const n of rowsIn(x.series).map(Number).filter((n) => n > 0)) {
        out.set(`${season}:${n}`, { season, episode: n, title: null, ext: 'mkv', url: `stalker://episode/${encodeURIComponent(vodId(x.id))}?c=${b64(x.cmd)}&n=${n}` });
      }
    }
    if (!r.rows.length || out.size === before || p * r.size >= r.total) break;
  }
  return [...out.values()].sort((a, b) => a.season - b.season || a.episode - b.episode);
}

// ---- Liens de lecture --------------------------------------------------------------------------------

const LINK_ERRORS = {
  limit: 'le portail annonce trop de lectures simultanées',
  nothing_to_play: 'chaîne indisponible sur le portail',
  link_fault: 'le portail n’arrive pas à donner un lien',
  access_denied: 'chaîne absente de ton abonnement'
};

/** Demande un lien de lecture. type : itv, tv_archive ou vod (series : numero de l'episode). */
async function createLink(src, type, cmd, id, upstream, series = '') {
  const r = await call(src, { type, action: 'create_link', cmd, series, forced_storage: 0, disable_ad: 0, download: 0 }, { upstream, timeout: 10000 });
  const error = r.js?.error || r.body?.error;
  let url = bare(r.js?.cmd || r.js?.url || (typeof r.js === 'string' ? r.js : ''));
  if (error && !/^(0|false)$/i.test(String(error))) throw new Error(LINK_ERRORS[error] || `le portail répond « ${plain(error)} »`);
  if (!url) throw new Error('le portail ne donne pas de lien');
  // Lien relatif, ou "?token=..." seul.
  try {
    url = new URL(url, sessionOf(src).endpoint).toString();
  } catch {
    throw new Error('lien du portail illisible');
  }
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error(`protocole ${u.protocol.replace(':', '')} non géré`);
  if (isLoopback(u.hostname) && !sameHost(url, sessionOf(src).endpoint)) throw new Error('lien du portail inutilisable');
  // Defaut connu de certains panneaux : "stream=" vide, le numero de la chaine manque.
  if (type === 'itv' && /[?&]stream=(&|$)/.test(url)) url = url.replace(/([?&]stream=)(?=&|$)/, `$1${encodeURIComponent(cmd.match(/\/ch\/(\d+)_/)?.[1] || id)}`);
  return url;
}

function parse(url) {
  const u = new URL(url);
  const p = u.searchParams;
  return {
    kind: u.host,
    id: decodeURIComponent(u.pathname.slice(1)).replace(/\.m3u8$/, ''),
    cmd: p.get('c') ? Buffer.from(p.get('c'), 'base64url').toString('utf8') : '',
    link: p.get('l') === '1',
    episode: Number(p.get('n')) || 0,
    start: Number(p.get('s')) || 0,
    stop: Number(p.get('e')) || 0
  };
}

async function resolve(src, t, { fresh, upstream }) {
  const s = sessionOf(src);
  if (!s.ready || s.pending) await login(src);
  if (t.kind === 'archive') {
    const prog = await programmeId(src, t.id, t.start, t.stop);
    return createLink(src, 'tv_archive', `auto /media/${prog}.mpg`, t.id, upstream);
  }
  if (t.kind === 'vod' || t.kind === 'episode') return createLink(src, 'vod', t.cmd, t.id, upstream, t.episode || '');
  const direct = directUrl(t.cmd, s.endpoint);
  // Abonnement de secours : un lien fixe est celui du compte principal, on redemande la chaine.
  if (direct && src.parent) return createLink(src, 'itv', `ffmpeg http://localhost/ch/${t.id}_`, t.id, upstream);
  if (direct && !t.link && !fresh && !isVolatile(direct)) return direct;
  // Lien fixe avec un jeton de session : on redemande la chaine par son numero.
  const cmds = direct && isVolatile(direct) ? [`ffmpeg http://localhost/ch/${t.id}_`, t.cmd] : [t.cmd];
  let err;
  for (const cmd of cmds) {
    try {
      return await createLink(src, 'itv', cmd, t.id, upstream);
    } catch (e) {
      err = e;
      if (e.refused) throw e;
    }
  }
  if (direct) return direct;
  throw err;
}

/**
 * En-tetes d'un flux : l'identite de la box seulement pour l'hote du portail (un autre serveur
 * n'a pas a la recevoir, son lien contient deja son jeton).
 */
function streamHeaders(src, url, { short = false } = {}) {
  const s = sessionOf(src);
  const ua = src.userAgent || (short || s.shortUa ? SHORT_UA : MAG_UA);
  if (s.endpoint && sameHost(url, s.endpoint)) return { ...apiHeaders(src, s.endpoint, s.token), 'user-agent': ua, accept: '*/*' };
  return { 'user-agent': ua, accept: '*/*' };
}

const links = new Map(); // "source|adresse stalker" -> { url, at }
setInterval(() => {
  for (const [k, l] of links) if (Date.now() - l.at > LINK_REUSE) links.delete(k);
}, 5 * 60e3).unref();

/** Lien d'une liste HLS ou d'un replay devenu inutilisable : le prochain open() en demande un autre. */
/**
 * "Lu a la source" : lien neuf d'une chaine, que l'app ouvre elle-meme (sans l'identite de la box).
 * Le portail le fait expirer en quelques secondes : une app qui se reconnecte repasse par Stremfin.
 */
async function appLink(url, source, upstream) {
  return resolve(source, parse(url), { fresh: false, upstream });
}

function dropLink(source, url) {
  links.delete(`${source.id}|${url}`);
}

/**
 * Ouvre une adresse "stalker://" : lien demande au portail, puis reponse du serveur video
 * ({ res, finalUrl }). reuse : reprend le dernier lien (listes HLS relues, avance dans un replay).
 * Lien refuse : un seul autre essai, avec un lien neuf.
 */
async function open(url, { source, upstream, headers = {}, method = 'GET', timeout = 20000, signal, reuse = false } = {}) {
  const t = parse(url);
  const key = `${source.id}|${url}`;
  for (let attempt = 0; ; attempt++) {
    const hit = reuse && !attempt ? links.get(key) : null;
    const link = hit ? hit.url : await resolve(source, t, { fresh: attempt > 0, upstream });
    if (signal?.aborted) throw new Error('pas de réponse');
    keepAlive(source);
    if (t.kind === 'archive' && isHlsUrl(link)) throw new Error('replay en HLS non géré');
    const short = attempt > 0;
    const r = await request(link, { upstream, method, timeout, signal, keepAlive: true, sameHostHeaders: true, headers: { ...streamHeaders(source, link, { short }), ...headers } });
    const code = r.res.statusCode || 0;
    if (code < 400 || code === 416) {
      links.set(key, { url: link, at: Date.now() });
      if (short) sessionOf(source).shortUa = true;
      if (t.kind === 'ch') {
        const hls = isHlsUrl(link) || /mpegurl/i.test(String(r.res.headers['content-type'] || ''));
        if (hls !== isFlaggedHls(url)) {
          learnFormat(source, t.id, hls);
          r.res.destroy();
          links.delete(key);
          throw Object.assign(new Error(`chaîne en ${hls ? 'HLS' : 'MPEG-TS'}, format corrigé`), { format: true });
        }
        // Liste HLS relue toutes les quelques secondes : a son adresse finale, comme un lecteur.
        if (hls) links.set(key, { url: r.finalUrl, at: Date.now() });
      }
      return r;
    }
    r.res.destroy();
    links.delete(key);
    if (attempt || signal?.aborted) throw Object.assign(new Error(`le fournisseur répond ${code}`), { status: code });
    // Lien reutilise perime : tout de suite. Sinon la connexion precedente n'est peut-etre pas
    // encore liberee chez le fournisseur (une seule lecture par MAC).
    if (!hit) await sleep(1200);
  }
}

// ---- Replay : id du programme chez le portail ---------------------------------------------------------

const programmes = new Map(); // "source|chaine|debut" -> id

function dayOf(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Programme du portail qui couvre au moins la moitie de [start, stop] (les guides different un peu). */
function overlapping(rows, start, stop) {
  let best = null;
  for (const r of rows) {
    const a = Number(r.start_timestamp) * 1000;
    const b = Number(r.stop_timestamp) * 1000;
    if (!a || !(b > a) || r.id === undefined) continue;
    const common = Math.min(b, stop) - Math.max(a, start);
    if (common >= Math.min(b - a, stop - start) / 2 && (!best || common > best.common)) best = { id: String(r.id), common };
  }
  return best?.id || null;
}

async function programmeId(src, channel, start, stop) {
  const key = `${src.id}|${channel}|${start}`;
  if (programmes.has(key)) return programmes.get(key);
  // Jour au fuseau du portail, inconnu : le jour local, puis ses voisins possibles.
  for (const day of new Set([dayOf(start), dayOf(start - 12 * 3600e3), dayOf(start + 12 * 3600e3)])) {
    let lo = 1;
    let hi = 1;
    let first = true;
    // Pages triees par heure (une dizaine de programmes chacune) : recherche par moities.
    for (let p = 1, n = 0; n < 8; n++) {
      const { js } = await call(src, { type: 'epg', action: 'get_simple_data_table', ch_id: channel, date: day, p });
      const rows = rowsIn(js?.data);
      const id = overlapping(rows, start, stop);
      if (id) {
        if (programmes.size > 2000) programmes.clear();
        programmes.set(key, id);
        return id;
      }
      if (!rows.length) break;
      if (first) {
        hi = Math.ceil((Number(js.total_items) || rows.length) / (Number(js.max_page_items) || rows.length));
        first = false;
      }
      if (Number(rows[0].start_timestamp) * 1000 > start) hi = p - 1;
      else lo = p + 1;
      if (lo > hi) break;
      p = Math.floor((lo + hi) / 2);
    }
  }
  throw new Error('programme absent du guide du portail');
}

/** Programme passe present chez le portail (sinon, erreur claire avant de lancer la lecture). */
async function checkArchive(src, url) {
  const t = parse(url);
  const { list } = require('./accounts').usable(src, [`x:${t.id}`]);
  for (let i = 0; i < Math.max(1, list.length); i++) {
    try {
      return await programmeId(list[i] || src, t.id, t.start, t.stop);
    } catch (e) {
      if (!e.refused || i >= list.length - 1) throw e;
    }
  }
}

/** Requete au premier compte que le portail accepte (lecture du guide, sans connexion video). */
async function callAny(list, params, opts) {
  for (let i = 0; ; i++) {
    try {
      return await call(list[i], params, opts);
    } catch (e) {
      if (!e.refused || i === list.length - 1) throw e;
    }
  }
}

const pastRead = new Map(); // "source|chaine|jour" -> derniere lecture

/**
 * Programmes passes d'une chaine (replay), quand elle utilise le guide du portail : lus jour par
 * jour, le plus recent d'abord. Attend 10 s au plus, la suite arrive en arriere-plan.
 */
async function loadPast(src, ch, from, now) {
  if (src?.kind !== 'stalker' || !String(ch.epg_channel || '').startsWith(guideChannel(''))) return;
  const epg = require('./epg');
  const accounts = require('./accounts');
  // Guide lu par le premier abonnement en etat (le principal, sauf refus).
  const call = (_, ...args) => callAny(accounts.accountsOf(src).sort((a, b) => !!accounts.asideOf(a.id) - !!accounts.asideOf(b.id)), ...args);
  if (!epg.guidesOf(src).some((g) => g.portal && g.id === ch.epg_guide)) return;
  const id = ch.epg_channel.slice(guideChannel('').length);
  const job = (async () => {
    for (let at = now; dayOf(at) >= dayOf(from); at -= 864e5) {
      const day = dayOf(at);
      const key = `${src.id}|${id}|${day}`;
      if (Date.now() - (pastRead.get(key) || 0) < (at === now ? 30 * 60e3 : 12 * 3600e3)) continue;
      pastRead.set(key, Date.now());
      try {
        const rows = [];
        const seen = new Set();
        for (let p = 1; p <= 30; p++) {
          const { js } = await call(src, { type: 'epg', action: 'get_simple_data_table', ch_id: id, date: day, p });
          const fresh = rowsIn(js?.data).filter((r) => r?.id !== undefined && !seen.has(r.id) && seen.add(r.id));
          rows.push(...fresh);
          if (!fresh.length || seen.size >= (Number(js.total_items) || 0)) break;
        }
        epg.addPast(ch.epg_guide, ch.epg_channel, rows.filter((r) => !(r.mark_archive !== undefined && !truthy(r.mark_archive) && Number(r.stop_timestamp) * 1000 < now)).map(guideRow).filter(Boolean));
      } catch (e) {
        pastRead.delete(key);
        log(`${ch.name} : programmes passés du ${day} illisibles (${e.message})`);
        return;
      }
    }
  })();
  await Promise.race([job, sleep(10e3)]);
}

// ---- Guide du portail -------------------------------------------------------------------------------

/** Programme du portail pour la base (voir epg.programRow) : { start, stop, row }, ou null. */
function guideRow(p) {
  const start = Number(p?.start_timestamp) * 1000;
  const stop = Number(p?.stop_timestamp) * 1000;
  if (!start || !(stop > start)) return null;
  const genre = plain(p.category || p.genre);
  // titre, sous-titre, resume, categories, image, saison, episode, rediffusion
  return { start, stop, row: [plain(p.name) || '?', null, String(p.descr || '').trim() || null, genre ? JSON.stringify([genre]) : null, null, null, null, 0] };
}

/**
 * Guide a venir du portail, avec la meme forme que epg.readGuide : onChannels(liste) renvoie les
 * chaines a garder, onProgram(programme, garder) pour chacun.
 */
async function readGuide(src, onChannels, onProgram) {
  const { js } = await call(src, { type: 'itv', action: 'get_epg_info', period: 168 }, { timeout: 120000, max: 300e6, urgent: false });
  const data = js?.data && typeof js.data === 'object' && !Array.isArray(js.data) ? js.data : {};
  const ids = Object.keys(data).filter((id) => rowsIn(data[id]).length);
  if (!ids.length) throw new Error('Ce portail ne donne pas de guide complet : ajoute un guide XMLTV');
  const known = new Map(db.prepare('SELECT key, name, logo FROM iptv_channels WHERE source = ?').all(src.id).map((r) => [r.key, r]));
  const keep = onChannels(ids.map((id) => ({ id: guideChannel(id), names: [known.get(`x:${id}`)?.name].filter(Boolean), icon: known.get(`x:${id}`)?.logo || null }))) || new Set();
  let programs = 0;
  for (const id of ids) {
    for (const p of rowsIn(data[id])) {
      const row = guideRow(p);
      if (row && onProgram({ channel: guideChannel(id), ...row }, keep)) programs++;
    }
  }
  return { channels: ids.length, programs };
}

module.exports = { vodCategories, vodPage, vodId, vodUrl, vodExt, vodEpisodes, checkArchive, loadPast, normalizePortal, normalizeMac, maskMac, endpointsOf, login, account, liveEntries, open, streamHeaders, appLink, dropLink, forget, readGuide, guideChannel, RefusedError };
