// Interface web (page a la racine, API sous /stremfin/api) : tout ce qui se regle passe par ici, rien a editer a la main sur
// le serveur. Session "admin" : tout ; session "user" : uniquement son propre profil.
const path = require('path');
const express = require('express');
const config = require('./config');
const stremio = require('./stremio');
const catalog = require('./catalog');
const cache = require('./cache');
const ids = require('./ids');
const avatars = require('./avatars');
const tmdb = require('./tmdb');
const libraryImages = require('./libraryImages');
const { st } = require('./db');
const adminAuth = require('./adminAuth');
const auth = require('./jellyfin/auth');
const pkg = require('../package.json');
const backup = require('./backup');
const nuvio = require('./nuvio');
const collections = require('./collections');
const setup = require('./setup');
const addonHealth = require('./addonHealth');
const libraries = require('./libraries');
const layout = require('./layout');
const home = require('./home');
const jfHome = require('./jfHome');
const tracking = require('./tracking');
const stats = require('./stats');
const addons = require('./addons');
const xperience = require('./xperience');
const noSource = require('./noSource');
const { request, readAll } = require('./http');
const upstream = require('./upstream');
const { verifyPassword } = require('./security');

const router = express.Router();
const STARTED = Date.now();

// Fichiers de l'interface (publics : les donnees, elles, passent par l'API authentifiee).
// La page elle-meme est servie a la racine du serveur.
router.use('/ui', express.static(path.join(__dirname, '..', 'public', 'admin'), { index: false, maxAge: 0 }));

router.use('/api/auth', express.json(), adminAuth.router);

/**
 * Version et commit (public : affiches en bas de la barre laterale, comme Nuvio Manager).
 * GIT_SHA / BUILD_DATE sont fournis par l'image Docker (CI) ; en local, le commit est lu dans .git.
 */
const VERSION = (() => {
  let sha = process.env.GIT_SHA || '';
  if (!sha) {
    try {
      const git = path.join(__dirname, '..', '.git');
      const head = require('fs').readFileSync(path.join(git, 'HEAD'), 'utf8').trim();
      if (!head.startsWith('ref: ')) sha = head;
      else {
        const ref = head.slice(5);
        const file = path.join(git, ref);
        sha = require('fs').existsSync(file)
          ? require('fs').readFileSync(file, 'utf8').trim()
          : (require('fs').readFileSync(path.join(git, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(' ' + ref)) || '').split(' ')[0];
      }
    } catch {}
  }
  return { version: pkg.version, sha: /^[0-9a-f]{7,40}$/.test(sha) ? sha : '', date: process.env.BUILD_DATE || '', repoUrl: 'https://github.com/Guiro28/stremfin' };
})();
router.get('/api/version', (req, res) => res.json(VERSION));
// Icone (banniere Android TV) d'une ressource de la page Telechargements : publique, comme le fichier.
router.get('/dl-icon/:id', (req, res) => {
  const img = require('./downloads').bannerFile(req.params.id);
  if (!img) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.type(img.type).sendFile(img.file);
});
// Fichier envoye dans la page Telechargements : adresse publique a jeton, sans connexion (l'app
// Downloader de la TV n'a pas de session). Plages (Range) acceptees pour reprendre un telechargement.
router.get('/dl/:token/:name', (req, res) => {
  const f = require('./downloads').publicFile(req.params.token);
  if (!f) return res.status(404).type('text').send('Fichier introuvable');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (/\.apk$/i.test(f.name)) res.type('application/vnd.android.package-archive');
  res.attachment(f.name);
  res.sendFile(f.file);
});
router.use('/api', adminAuth.requireApi);
router.put('/api/profiles/:id/library-image', express.raw({ type: (req) => !String(req.headers['content-type'] || '').includes('json'), limit: avatars.MAX_BYTES + 1024 }));
router.put('/api/profiles/:id/avatar', express.raw({ type: () => true, limit: avatars.MAX_BYTES + 1024 }));
router.put('/api/branding/logo', express.raw({ type: () => true, limit: avatars.MAX_BYTES + 1024 }));
router.put('/api/backups/upload', express.raw({ type: () => true, limit: '1gb' }));
router.put('/api/no-source', express.raw({ type: () => true, limit: '51mb' }));
router.put(['/api/iptv/:id/image', '/api/iptv/:id/groups/image'], express.raw({ type: (req) => !String(req.headers['content-type'] || '').includes('json'), limit: avatars.MAX_BYTES + 1024 }));
router.put('/api/iptv/:id/merged/groups/image', express.raw({ type: (req) => !String(req.headers['content-type'] || '').includes('json'), limit: avatars.MAX_BYTES + 1024 }));
router.put('/api/downloads/:id/banner', express.raw({ type: () => true, limit: avatars.MAX_BYTES + 1024 }));
router.put(['/api/collections/:id/image', '/api/profiles/:id/collections/:cid/image'], express.raw({ type: (req) => !String(req.headers['content-type'] || '').includes('json'), limit: avatars.MAX_BYTES + 1024 }));
// 8 Mo : fichiers .json de collections envoyes depuis l'interface.
router.use('/api', express.json({ limit: '8mb' }));

const adminOnly = adminAuth.requireAdmin;

// Adresses d'addons (jetons) jamais envoyees aux utilisateurs.
const addonMask = require('./addonMask');
router.use('/api', addonMask.middleware);

// Un utilisateur n'accede qu'a son propre profil.
router.use('/api/profiles/:id', (req, res, next) => {
  if (req.role === 'admin' || ids.norm(req.params.id) === req.sessionProfileId) return next();
  res.status(403).json({ error: 'Accès refusé' });
});

/** Infos utiles a toutes les pages (admin ou utilisateur). */
router.get('/api/server-info', (req, res) => {
  const s = config.get().settings;
  res.json({ serverName: s.serverName, publicUrl: s.publicUrl, tmdb: tmdb.enabled(), role: req.role });
});

function fail(res, status, error) {
  return res.status(status).json({ error });
}

/** Execute fn et renvoie une erreur 400 lisible si elle leve une exception. */
function attempt(res, fn) {
  try {
    return fn();
  } catch (e) {
    fail(res, 400, e.message);
    return undefined;
  }
}

function profileOr404(req, res) {
  const p = config.getProfile(req.params.id);
  if (!p) fail(res, 404, 'Profil introuvable');
  return p;
}

function avatarUrl(p) {
  return p.avatar ? `/Users/${p.id}/Images/Primary?tag=${p.avatarAt}` : null;
}

function devicesOf(profileId) {
  return st.tokenList
    .all()
    .filter((t) => !profileId || t.profile === profileId)
    .map((t) => ({
      id: t.token.slice(0, 12),
      profileId: t.profile,
      profileName: config.getProfile(t.profile)?.name || '?',
      client: t.client,
      device: t.device,
      version: t.version,
      created: t.created,
      lastSeen: t.last_seen
    }));
}

function profileSummary(p) {
  const devices = devicesOf(p.id);
  return {
    id: p.id,
    name: p.name,
    avatarUrl: avatarUrl(p),
    hasPassword: !!p.passwordHash,
    showOnLogin: !!p.showOnLogin,
    disabled: !!p.disabled,
    addonsCount: p.addons.length,
    librariesCount: libraries.visible(p).length,
    downloadsCount: require('./downloads').forProfile(p.id).length,
    devicesCount: devices.length,
    lastSeen: Math.max(0, ...devices.map((d) => d.lastSeen)),
    watchedCount: st.udCount.get(p.id).n
  };
}

/** Comptes Plex lies au profil (seulement si le serveur Plex est actif et rattache). */
function plexAccountsOf(p) {
  const c = config.get().plex;
  if (!c.enabled || !c.serverToken) return null;
  return require('./plex/link').accountsOf(p.id);
}

function profileDetail(p) {
  const pos = catalog.positionOf(p);
  // Organisation des bibliotheques suivie (la sienne ou celle par defaut).
  const eff = layout.of(p);
  return {
    ...profileSummary(p),
    createdAt: p.createdAt,
    // Lectures en meme temps : choix de l'admin (null = par defaut), et limite appliquee (0 = illimite).
    maxStreams: p.maxStreams ?? null,
    streamLimit: require('./activity').limitOf(p),
    streamDefault: config.get().settings.maxStreams,
    // Droit d'enregistrer la TV en direct (choix de l'admin).
    allowRecording: !!p.allowRecording,
    // Taille maximale par qualite (Go) du profil, et valeurs par defaut du serveur.
    maxSizes: p.maxSizes || {},
    sizeDefault: config.get().settings.maxSizes || {},
    // Configuration guidee pas encore terminee (profil cree par invitation).
    setup: setup.active(p),
    collectionsCount: (p.collections || []).length,
    homeSections: jfHome.sectionsOf(p),
    homeSectionsLayout: jfHome.followsDefault(p) ? 'default' : 'custom',
    latestExcludes: eff.latestExcludes || [],
    myMediaExcludes: eff.myMediaExcludes || [],
    libraryLayout: layout.followsDefault(p) ? 'default' : 'custom',
    hidePlayedInLatest: !!p.hidePlayedInLatest,
    displayMissingEpisodes: !!p.displayMissingEpisodes,
    libraries: catalog.views(p).map((v) => {
      const custom = libraryImages.custom(p, v.key);
      const auto = custom ? null : libraryImages.autoImage(p, v);
      return { key: v.key, name: v.name, type: v.type, image: custom || null, preview: custom || auto || ids.get(v.uuid)?.data.image || null };
    }),
    preferredLanguages: p.preferredLanguages || [],
    playback: { ...config.PLAYBACK, ...(p.playback || {}) },
    hideWatched: !!p.hideWatched,
    onlyReleased: !!p.onlyReleased,
    defaultQuality: p.defaultQuality || '1080',
    versionMode: p.versionMode === 'releases' ? 'releases' : 'quality',
    customCss: p.customCss || '',
    plexAccounts: plexAccountsOf(p),
    tracking: tracking.describe(p),
    addons: p.addons.map((a, index) => ({
      index,
      lib: a.lib,
      url: a.url,
      mode: a.mode,
      health: addonHealth.state(a),
      // Ajoute par l'utilisateur lui-meme (sinon : par l'admin).
      mine: !!a.own,
      enabled: a.enabled !== false,
      catalogsHidden: !!a.catalogsHidden,
      catalogCount: (a.manifest?.catalogs || []).length,
      name: stremio.nameOf(a),
      description: a.manifest?.description || '',
      version: a.manifest?.version,
      logo: a.manifest?.logo,
      configurable: !!a.manifest?.behaviorHints?.configurable,
      configureUrl: a.manifest?.behaviorHints?.configurable ? stremio.baseOf(a.url) + '/configure' : null,
      resources: (a.manifest?.resources || []).map((r) => (typeof r === 'string' ? r : r.name)),
      types: a.manifest?.types || []
    })),
    // Sources IPTV du profil, dans son ordre (sans identifiants).
    iptv: (p.iptv || [])
      .map((a) => ({ a, s: require('./iptvSources').byId(a.lib) }))
      .filter((x) => x.s)
      .map(({ a, s }) => ({ id: s.id, name: s.name, image: s.image || null, kind: s.kind, enabled: a.enabled !== false, mode: require('./iptvSources').modeFor(p, s.id), relayed: require('./iptv/accounts').hasBackups(s), private: !!s.owner, channels: require('./iptv/store').counts(s.id).shown })),
    catalogs: catalog
      .allCatalogs(p)
      .map((c, i) => ({ c, i }))
      .sort((a, b) => pos(a.c) - pos(b.c) || a.i - b.i)
      .map(({ c }) => ({
        key: c.key,
        addonName: c.addonName,
        builtin: c.addonUrl === tmdb.ADDON_URL,
        type: c.type,
        defaultName: c.defaultName,
        name: eff.catalogs?.[c.key]?.name || '',
        enabled: catalog.isEnabled(p, c),
        browsable: c.browsable,
        searchable: c.searchable
      })),
    devices: devicesOf(p.id)
  };
}

const mask = (v) => (v ? '••••••••' + v.slice(-4) : '');

/** Cle TMDB et secret Trakt ne repartent jamais en clair vers le navigateur. */
function publicSettings(s) {
  return { ...s, uiLogo: require('./branding').logo()?.url || '', tmdbApiKey: mask(s.tmdbApiKey), traktClientSecret: mask(s.traktClientSecret), alkoKey: mask(s.alkoKey), alkoDebridKey: mask(s.alkoDebridKey) };
}

// ---- Tableau de bord -----------------------------------------------------------------

// ---- Journal (page Journal) ------------------------------------------------------------------

/** Dernieres lignes du journal (apres l'id donne) et reglages du journal. */
router.get('/api/logs', adminOnly, (req, res) => {
  const logger = require('./logger');
  const s = config.get().settings;
  res.json({ level: logger.level(), logRequests: !!s.logRequests, forcedRequests: process.env.LOG_REQUESTS === '1', entries: logger.since(Number(req.query.after) || 0, Math.min(3000, Number(req.query.limit) || 1000)) });
});

/** Lignes en direct (Server-Sent Events). */
router.get('/api/logs/stream', adminOnly, (req, res) => {
  const logger = require('./logger');
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  // Premiere trame tout de suite : le navigateur sait que le flux est ouvert.
  res.write(': ouvert\n\n');
  const send = (e) => res.write(`id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`);
  for (const e of logger.since(Number(req.query.after) || Number(req.headers['last-event-id']) || 0, 500)) send(e);
  const off = logger.subscribe(send);
  // Commentaire regulier : garde la connexion ouverte derriere un reverse proxy.
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => {
    clearInterval(ping);
    off();
  });
});

/** Fichier du journal (ancien puis courant), jetons deja masques. */
router.get('/api/logs/download', adminOnly, (req, res) => {
  const files = require('./logger').files();
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="stremfin-${new Date().toISOString().slice(0, 10)}.log"`);
  if (!files.length) return res.end('');
  const next = (i) => {
    if (i >= files.length) return res.end();
    const r = require('fs').createReadStream(files[i]);
    r.on('end', () => next(i + 1));
    r.on('error', () => next(i + 1));
    r.pipe(res, { end: false });
  };
  next(0);
});

router.get('/api/overview', adminOnly, (req, res) => {
  const c = config.get();
  const now = Date.now();
  const tokens = st.tokenList.all();
  const recent = [];
  const { sameKey } = require('./jellyfin/library');
  for (const p of c.profiles) {
    // La progression est gardee sur les deux versions d'un titre (tt... / tmdb:...) : une seule ligne.
    const seen = new Map();
    for (const r of st.udRecent.all(p.id, 40)) {
      const e = ids.get(r.uuid);
      if (!e) continue;
      const series = e.kind === 'episode' ? ids.get(e.data.seriesUuid) : null;
      const key = sameKey(e);
      const known = seen.get(key);
      if (known) {
        known.image ||= series?.data.poster || e.data.poster;
        continue;
      }
      if (seen.size >= 8) continue;
      const line = {
        profile: p.name,
        title: series ? `${series.data.name} · S${e.data.season}E${e.data.episode}` : e.data.name,
        subtitle: series ? e.data.name : e.data.releaseInfo,
        image: series?.data.poster || e.data.poster,
        played: !!r.played,
        position: r.position,
        at: r.last_played
      };
      seen.set(key, line);
      recent.push(line);
    }
  }
  recent.sort((a, b) => b.at - a.at);
  const brokenAddons = c.profiles.flatMap((p) => p.addons.filter((a) => !a.manifest).map((a) => ({ profile: p.name, url: a.url })));
  res.json({
    version: pkg.version,
    uptime: now - STARTED,
    serverName: c.settings.serverName,
    profiles: c.profiles.length,
    devices: tokens.length,
    activeDevices: tokens.filter((t) => now - t.last_seen < 24 * 3600e3).length,
    tmdb: tmdb.enabled(),
    introSkip: !!c.settings.introSkip,
    cacheEntries: st.cacheCount.get().n,
    indexedItems: st.idsCount.get().n,
    brokenAddons,
    recent: recent.slice(0, 12)
  });
});

// ---- Clip "aucune source disponible" (Reglages -> Lecture et reseau) -----------------------------

router.get('/api/no-source', adminOnly, (req, res) => res.json(noSource.describe()));
router.get('/api/no-source/video', adminOnly, (req, res) => {
  const c = noSource.clip();
  res.type(c.container === 'mp4' ? 'video/mp4' : c.container === 'webm' ? 'video/webm' : 'video/x-matroska');
  res.sendFile(c.file, { headers: { 'Cache-Control': 'no-store' } });
});
// Corps : la video. En-tetes : duree (ms), codec et taille de l'image (video creee dans le navigateur).
router.put('/api/no-source', adminOnly, (req, res) => {
  const info = { durationMs: req.headers['x-duration'], codec: req.headers['x-codec'], width: req.headers['x-width'], height: req.headers['x-height'] };
  const r = attempt(res, () => noSource.save(req.body, info));
  if (r) res.json(r);
});
router.delete('/api/no-source', adminOnly, (req, res) => {
  noSource.remove();
  noSource.prepare();
  res.json(noSource.describe());
});

// ---- Statut des proxys (carte "Etat" du tableau de bord) ------------------------------------------

/**
 * Sortie testee via la page "trace" de Cloudflare : joignable ou non.
 * Resultat garde 5 min par sortie (IP du serveur, ou proxy externe configure).
 */
const proxyChecks = new Map();
async function traceVia(upstream) {
  const key = upstream ? `${upstream.mode}|${upstream.url}` : 'direct';
  const hit = proxyChecks.get(key);
  if (hit && Date.now() - hit.at < 5 * 60e3) return hit.value;
  let value;
  try {
    const { res } = await request('https://www.cloudflare.com/cdn-cgi/trace', { upstream, timeout: 8000 });
    await readAll(res);
    value = { ok: res.statusCode === 200 };
  } catch {
    value = { ok: false };
  }
  proxyChecks.set(key, { at: Date.now(), value });
  return value;
}

/** Adresse de proxy sans identifiants (messages d'erreur, journal). */
const hideCreds = (s) => String(s || '').replace(/(\w+:\/\/)[^@\s/]*@/g, '$1***@');

/** Page trace de Cloudflare par des agents donnes (ou en direct) : ip, lieu, temps. */
async function traceWith(agents) {
  const t0 = Date.now();
  const { res } = await request('https://www.cloudflare.com/cdn-cgi/trace', { agents, timeout: 10000 });
  const text = (await readAll(res)).toString('utf8');
  const field = (k) => new RegExp(`^${k}=(.*)$`, 'm').exec(text)?.[1]?.trim() || null;
  if (res.statusCode !== 200 || !field('ip')) throw new Error(`Réponse inattendue (HTTP ${res.statusCode})`);
  return { ip: field('ip'), loc: field('loc'), colo: field('colo'), ms: Date.now() - t0 };
}

// Test du proxy externe saisi dans les reglages (avant ou apres l'enregistrement) : la sortie
// doit repondre, et par une autre IP que celle du serveur.
router.post('/api/settings/upstream/test', adminOnly, async (req, res) => {
  const mode = String(req.body?.mode || '');
  const url = String(req.body?.url || '').trim();
  if (!['socks', 'http'].includes(mode)) return fail(res, 400, 'Choisissez SOCKS5 ou Proxy HTTP');
  if (!/^(socks5h?|socks4|https?):\/\/[^\s]+$/i.test(url)) return fail(res, 400, 'URL du proxy de sortie invalide');
  if (mode === 'socks' && !/^socks/i.test(url)) return fail(res, 400, 'Un proxy SOCKS5 commence par socks5:// (ou socks5h://)');
  if (mode === 'http' && !/^https?:/i.test(url)) return fail(res, 400, 'Un proxy HTTP commence par http:// (ou https://)');
  let agents;
  try {
    agents = upstream.makeAgents({ mode, url });
  } catch (e) {
    return res.json({ ok: false, error: hideCreds(e.message) });
  }
  const [via, direct] = await Promise.allSettled([traceWith(agents), traceWith(null)]);
  if (via.status === 'rejected') {
    const e = via.reason || {};
    // Code de l'erreur, ou dans son texte (l'agent SOCKS ne garde que le message).
    const sig = `${e.code || ''} ${e.message || ''}`;
    const why = /ECONNREFUSED/.test(sig) ? 'connexion refusée (proxy arrêté ou mauvais port)'
      : /ENOTFOUND|EAI_AGAIN/.test(sig) ? 'hôte du proxy introuvable'
      : /timeout|ETIMEDOUT/i.test(sig) ? 'pas de réponse en 10 s'
      : /407|auth/i.test(sig) ? 'identifiants refusés par le proxy'
      : hideCreds(e.message || 'erreur inconnue');
    return res.json({ ok: false, error: why });
  }
  const v = via.value;
  const serverIp = direct.status === 'fulfilled' ? direct.value.ip : null;
  // Tableau de bord : statut recalcule avec ce resultat si c'est le proxy enregistre.
  proxyChecks.delete(`${mode}|${url}`);
  res.json({ ok: true, ...v, sameIp: !!serverIp && serverIp === v.ip });
});

// Serveur, mise a jour, TV, addons et points a surveiller : relu toutes les 5 s par la page.
router.get('/api/overview/live', adminOnly, async (req, res) => {
  res.json(await require('./dashboard').live(VERSION));
});

router.get('/api/overview/proxies', adminOnly, async (req, res) => {
  const c = config.get();
  const up = c.settings.upstream;
  const configured = up.mode !== 'direct' && !!up.url;
  // Nombre d'addons (par profil) dans chaque mode.
  const uses = (mode) => c.profiles.reduce((n, p) => n + p.addons.filter((a) => a.mode === mode).length, 0);
  const [internal, external] = await Promise.all([traceVia(undefined), configured ? traceVia(up) : null]);
  res.json({
    internal: { ...internal, addons: uses('direct') },
    external: { configured, ...(external || { ok: false }), addons: uses('proxy') }
  });
});

// ---- Statistiques de visionnage ------------------------------------------------------------
// Admin : profils choisis (?profiles=id,id ; "__none__" = aucun) ; utilisateur : le sien.

// Lecture en cours (panneau de la page Statistiques, rafraichi toutes les 3 s).
router.get('/api/stats/now-playing', (req, res) => {
  res.json({ items: stats.nowPlaying(req.role === 'admin' ? null : [req.sessionProfileId]) });
});

router.get('/api/stats', (req, res) => {
  const days = Number(req.query.days);
  if (!Number.isInteger(days) || days < 0 || days > 3650) return fail(res, 400, 'Période invalide');
  let refs = null;
  if (req.role !== 'admin') refs = [req.sessionProfileId];
  else if (req.query.profiles === '__none__') refs = [];
  else if (req.query.profiles) refs = String(req.query.profiles).split(',').filter(Boolean);
  const r = stats.summary({ days, refs });
  // Un utilisateur ne voit pas la liste des autres profils.
  if (req.role !== 'admin') r.availableProfiles = r.availableProfiles.filter((p) => p.ref === req.sessionProfileId);
  res.json(r);
});

// ---- Apps Plex ---------------------------------------------------------------------------
// Serveur Plex (port a part) et lien avec plex.tv. Le jeton du serveur ne sort jamais d'ici.

function plexView() {
  const plex = require('./plex');
  const auth = require('./plex/auth');
  return {
    ...plex.status(),
    accounts: auth.listAccounts(),
    trailers: require('./trailers').view(),
    profiles: config.get().profiles.map((p) => ({ id: p.id, name: p.name, disabled: !!p.disabled }))
  };
}

router.get('/api/plex', adminOnly, (req, res) => res.json(plexView()));

router.put('/api/plex', adminOnly, async (req, res) => {
  const b = req.body || {};
  const patch = {};
  if (b.enabled !== undefined) patch.enabled = !!b.enabled;
  if (b.port !== undefined) {
    const port = Number(b.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return fail(res, 400, 'Port invalide (1024 à 65535)');
    if (port === (Number(process.env.PORT) || 8096)) return fail(res, 400, 'Ce port est déjà celui de Stremfin');
    patch.port = port;
  }
  if (b.extraUrls !== undefined) {
    const list = (Array.isArray(b.extraUrls) ? b.extraUrls : String(b.extraUrls).split(/[\s,]+/)).map((u) => String(u).trim().replace(/\/+$/, '')).filter(Boolean);
    const bad = list.find((u) => !/^https?:\/\/[^\s/]+(:\d+)?$/i.test(u));
    if (bad) return fail(res, 400, `Adresse invalide : ${bad} (ex. https://plex.mondomaine.com ou http://1.2.3.4:32400)`);
    patch.extraUrls = [...new Set(list)].slice(0, 10);
  }
  const plex = require('./plex');
  plex.savePlex(patch);
  await plex.apply();
  if (patch.extraUrls || patch.port) plex.publish();
  res.json(plexView());
});

// Bandes-annonces YouTube : yt-dlp active ou non, installe (ou mis a jour) sur demande de l'admin.
router.put('/api/plex/trailers', adminOnly, (req, res) => {
  const { enabled, auto, plex, cacheMb } = req.body || {};
  config.updateSettings({ ...(enabled !== undefined && { trailersYtdlp: !!enabled }), ...(auto !== undefined && { trailersYtdlpAuto: !!auto }), ...(plex !== undefined && { trailersPlex: !!plex }), ...(cacheMb !== undefined && { trailersCacheMb: Number(cacheMb) }) });
  if (auto) require('./trailers').autoUpdate(true); // verifie tout de suite, en arriere-plan
  if (cacheMb !== undefined) require('./trailers').trim(); // plus petit : la place est rendue tout de suite
  res.json(plexView());
});
router.delete('/api/plex/trailers/cache', adminOnly, (req, res) => {
  require('./trailers').clearCache();
  res.json(plexView());
});
router.post('/api/plex/trailers/install', adminOnly, async (req, res) => {
  try {
    await require('./trailers').install();
    res.json(plexView());
  } catch (e) {
    fail(res, 502, e.message);
  }
});

router.post('/api/plex/link', adminOnly, async (req, res) => {
  try {
    res.json(await require('./plex').startLink());
  } catch (e) {
    fail(res, 502, e.message);
  }
});

router.get('/api/plex/link', adminOnly, async (req, res) => {
  try {
    const r = await require('./plex').pollLink();
    res.json({ ...r, view: r.state === 'linked' ? plexView() : undefined });
  } catch (e) {
    fail(res, 502, e.message);
  }
});

router.delete('/api/plex/link', adminOnly, async (req, res) => {
  const r = await require('./plex').unlink();
  res.json({ ...r, view: plexView() });
});

router.post('/api/plex/refresh', adminOnly, async (req, res) => {
  await require('./plex/auth').sync();
  await require('./plex').publish();
  res.json(plexView());
});

// Invitations : liens a usage unique pour creer un profil (et lier son compte Plex).
// Telechargements (page Telechargements de l'admin) et ceux d'un profil (onglet de sa page).
const downloads = require('./downloads');
async function downloadsCall(res, fn) {
  try {
    return await fn();
  } catch (e) {
    fail(res, e.status || 500, e.message);
    return undefined;
  }
}
router.get('/api/downloads', adminOnly, (req, res) => res.json(downloads.adminView()));
router.post('/api/downloads', adminOnly, async (req, res) => {
  const d = await downloadsCall(res, () => downloads.create(req.body));
  if (d) res.json(d);
});
router.put('/api/downloads/order', adminOnly, (req, res) => {
  downloads.reorder(req.body?.ids);
  res.json(downloads.adminView());
});
router.put('/api/downloads/:id', adminOnly, async (req, res) => {
  const d = await downloadsCall(res, () => downloads.update(req.params.id, req.body));
  if (d === null) return fail(res, 404, 'Ressource introuvable');
  if (d) res.json(d);
});
router.post('/api/downloads/:id/refresh', adminOnly, async (req, res) => {
  const d = await downloadsCall(res, () => downloads.refresh(req.params.id));
  if (d === null) return fail(res, 404, 'Ressource introuvable');
  if (d) res.json(d);
});
router.delete('/api/downloads/:id', adminOnly, (req, res) => {
  if (!downloads.remove(req.params.id)) return fail(res, 404, 'Ressource introuvable');
  res.json({ ok: true });
});
// Fichier de la ressource (APK...) : corps brut lu en flux, nom dans ?name=.
router.put('/api/downloads/:id/file', adminOnly, async (req, res) => {
  const d = await downloadsCall(res, () => downloads.saveFile(req.params.id, req.query.name, req));
  if (d === null) return fail(res, 404, 'Ressource introuvable');
  if (d) res.json(d);
});
router.put('/api/downloads/:id/banner', adminOnly, async (req, res) => {
  const d = await downloadsCall(res, () => downloads.saveBanner(req.params.id, req.body));
  if (d === null) return fail(res, 404, 'Ressource introuvable');
  if (d) res.json(d);
});
router.delete('/api/downloads/:id/banner', adminOnly, (req, res) => {
  const d = downloads.removeBanner(req.params.id);
  if (!d) return fail(res, 404, 'Ressource introuvable');
  res.json(d);
});
router.delete('/api/downloads/:id/file', adminOnly, (req, res) => {
  const d = downloads.removeFile(req.params.id);
  if (!d) return fail(res, 404, 'Ressource introuvable');
  res.json(d);
});
router.get('/api/profiles/:id/downloads', (req, res) => {
  const p = profileOr404(req, res);
  if (p) res.json(downloads.forProfile(p.id));
});

router.get('/api/invites', adminOnly, (req, res) => res.json(require('./invites').view()));

router.post('/api/invites', adminOnly, (req, res) => {
  const b = req.body || {};
  try {
    const r = require('./invites').create({ template: b.template || null, days: b.days, note: b.note, offers: b.offers, maxStreams: b.maxStreams, addonMode: b.addonMode || null });
    res.json({ ...r, invites: require('./invites').view() });
  } catch (e) {
    fail(res, e.status || 400, e.message);
  }
});

router.delete('/api/invites/:id', adminOnly, (req, res) => {
  if (!require('./invites').revoke(String(req.params.id))) return fail(res, 404, 'Invitation introuvable');
  res.json(require('./invites').view());
});

// Compte Plex d'un profil (admin, ou l'utilisateur pour son propre profil).
function plexLinkError(res, e) {
  fail(res, e.status && e.status < 600 ? e.status : 502, e.message);
}

router.post('/api/profiles/:id/plex/link', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  try {
    res.json(await require('./plex/link').start(p.id));
  } catch (e) {
    plexLinkError(res, e);
  }
});

router.get('/api/profiles/:id/plex/link', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  try {
    res.json(await require('./plex/link').poll(p.id, { admin: req.role === 'admin' }));
  } catch (e) {
    plexLinkError(res, e);
  }
});

router.post('/api/profiles/:id/plex/owner', adminOnly, (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  try {
    res.json({ accounts: require('./plex/link').assignOwner(p.id) });
  } catch (e) {
    plexLinkError(res, e);
  }
});

router.delete('/api/profiles/:id/plex/accounts/:accountId', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  const accountId = Number(req.params.accountId);
  if (!Number.isInteger(accountId) || accountId <= 0) return fail(res, 400, 'Compte invalide');
  // Le compte du proprietaire ne se delie que par l'admin ; le retrait du foyer aussi.
  if (req.role !== 'admin' && accountId === config.get().plex.ownerId) return fail(res, 403, "Réservé à l'administrateur");
  try {
    res.json(await require('./plex/link').unlink(p.id, accountId, { removeFromHome: req.role === 'admin' && req.query.home === '1' }));
  } catch (e) {
    plexLinkError(res, e);
  }
});

// Profil Stremfin d'un compte Plex : un id de profil, "none" (refuse) ou null (par defaut).
router.put('/api/plex/accounts/:id', adminOnly, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Compte invalide');
  const v = req.body?.profileId ?? null;
  if (v !== null && v !== 'none' && !config.getProfile(v)) return fail(res, 400, 'Profil introuvable');
  const plex = require('./plex');
  const accounts = { ...(config.get().plex.accounts || {}) };
  if (v === null) delete accounts[id];
  else accounts[id] = v;
  plex.savePlex({ accounts });
  res.json(plexView());
});

// ---- Reglages du serveur ---------------------------------------------------------------

router.get('/api/settings', adminOnly, (req, res) => res.json(publicSettings(config.get().settings)));

router.put('/api/settings', adminOnly, async (req, res) => {
  const patch = { ...(req.body || {}) };
  // Alkodiques a ses propres routes (cles verifiees, synchronisation relancee).
  for (const k of Object.keys(patch)) if (k.startsWith('alko')) delete patch[k];
  const before = config.get().settings;
  // Valeur masquee renvoyee telle quelle : la cle ne change pas.
  for (const k of ['tmdbApiKey', 'traktClientSecret']) if (typeof patch[k] === 'string' && patch[k].startsWith('•')) delete patch[k];
  if (patch.tmdbApiKey) {
    try {
      await tmdb.checkKey(patch.tmdbApiKey.trim());
    } catch {
      return fail(res, 400, 'Clé TMDB refusée par TMDB');
    }
  }
  if (patch.publicUrl && !/^https?:\/\/[^\s]+$/i.test(String(patch.publicUrl).trim())) return fail(res, 400, 'URL publique invalide');
  if (patch.torrentServer && !/^https?:\/\/[^\s]+$/i.test(String(patch.torrentServer).trim())) return fail(res, 400, 'URL du serveur de streaming invalide');
  if (patch.scrobUrl && !/^https?:\/\/[^\s]+$/i.test(String(patch.scrobUrl).trim())) return fail(res, 400, 'Adresse du serveur Scrob invalide');
  if (patch.upstream?.url && patch.upstream.mode !== 'direct' && !/^(socks5h?|socks4|https?):\/\/[^\s]+$/i.test(patch.upstream.url.trim())) {
    return fail(res, 400, 'URL du proxy de sortie invalide');
  }
  const keyChanged = patch.tmdbApiKey !== undefined && patch.tmdbApiKey !== before.tmdbApiKey;
  const langChanged = patch.metadataLanguage !== undefined && patch.metadataLanguage !== before.metadataLanguage;
  const ffmpegChanged = (patch.ffmpegPath !== undefined && patch.ffmpegPath !== before.ffmpegPath) || (patch.transcodeHw !== undefined && patch.transcodeHw !== before.transcodeHw);
  const s = config.updateSettings(patch);
  if (keyChanged || langChanged) tmdb.warm();
  if (ffmpegChanged) await require('./transcode/ffmpeg').refresh();
  res.json(publicSettings(s));
});

// Logo de l'interface web (src/branding.js) ; son nom est un reglage (uiName).
router.put('/api/branding/logo', adminOnly, (req, res) => {
  if (attempt(res, () => (require('./branding').saveLogo(req.body), true))) res.json(publicSettings(config.get().settings));
});
router.delete('/api/branding/logo', adminOnly, (req, res) => {
  require('./branding').removeLogo();
  res.json(publicSettings(config.get().settings));
});

// ---- Alkodiques (src/alko.js) : connexion a StreamFusion et AllDebrid ---------------------------------

const alkoRoute = (fn) => async (req, res) => {
  try {
    res.json(await fn(req.body || {}));
  } catch (e) {
    fail(res, e.status || 500, e.message);
  }
};
router.get('/api/alko', adminOnly, alkoRoute(() => require('./alko').view()));
router.put('/api/alko', adminOnly, alkoRoute((body) => require('./alko').save(body)));
router.delete('/api/alko', adminOnly, alkoRoute(() => require('./alko').reset()));
router.post('/api/alko/test', adminOnly, alkoRoute((body) => require('./alko').test(body)));
router.post('/api/alko/sync', adminOnly, alkoRoute(() => {
  const alko = require('./alko');
  alko.sync();
  return { ok: true };
}));

// ---- Conversion video : etat de FFmpeg et de l'encodeur, conversions en cours ----------------------

function transcodeInfo() {
  const st = require('./transcode/ffmpeg').status();
  return {
    ffmpeg: { ready: st.ready, ok: st.ok, path: st.path, version: st.version, encoder: st.encoder, tried: st.tried, zscale: st.zscale, error: st.error, checkedAt: st.checkedAt },
    sessions: require('./transcode/hls').list()
  };
}
router.get('/api/transcode', adminOnly, (req, res) => res.json(transcodeInfo()));
router.post('/api/transcode/detect', adminOnly, async (req, res) => {
  await require('./transcode/ffmpeg').refresh();
  res.json(transcodeInfo());
});

// ---- Suivi (Trakt, Simkl, Scrob, historique Nuvio) d'un profil ----------------------------------------

// Compte Nuvio du profil (lecture seule) : appairage par code, profils du compte, retrait.
router.post('/api/profiles/:id/tracking/nuvio/pair', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  try {
    res.json(await nuvio.pairStart(p.id));
  } catch (e) {
    fail(res, 502, e.message);
  }
});

router.post('/api/profiles/:id/tracking/nuvio/pair/:pairId', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  try {
    res.json(await nuvio.pairPoll(req.params.pairId, nuvio.forProfile(p), p.id));
  } catch (e) {
    fail(res, 400, e.message);
  }
});

router.get('/api/profiles/:id/tracking/nuvio/profiles', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  try {
    res.json(await nuvio.profiles(nuvio.forProfile(p)));
  } catch (e) {
    fail(res, 502, e.message);
  }
});

router.delete('/api/profiles/:id/tracking/nuvio', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  tracking.unlinkNuvio(p);
  res.json(profileDetail(p));
});

router.post('/api/profiles/:id/tracking/:service/pair', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  if (!['trakt', 'simkl', 'scrob'].includes(req.params.service)) return fail(res, 404, 'Service inconnu');
  try {
    res.json(await tracking.pairStart(p, req.params.service));
  } catch (e) {
    fail(res, 400, e.message);
  }
});

router.post('/api/profiles/:id/tracking/pair/:pairId', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  try {
    res.json(await tracking.pairPoll(p, req.params.pairId));
  } catch (e) {
    fail(res, 400, e.message);
  }
});

router.delete('/api/profiles/:id/tracking/:service', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  if (!['trakt', 'simkl', 'scrob'].includes(req.params.service)) return fail(res, 404, 'Service inconnu');
  tracking.unlink(p, req.params.service);
  res.json(profileDetail(p));
});

router.patch('/api/profiles/:id/tracking', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  tracking.update(p, req.body);
  res.json(profileDetail(p));
});

router.post('/api/profiles/:id/tracking/import', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  res.json({ results: await tracking.importProfile(p), profile: profileDetail(p) });
});

// ---- Bibliotheques a theme et leurs groupes (src/collections.js) ----------------------------------

router.get('/api/collections', adminOnly, (req, res) => res.json(collections.list()));

// Fournies avec Stremfin (Streaming, Kids, Genres) : liste, puis ajout ou retour a leur version.
router.get('/api/collections/builtin', adminOnly, (req, res) => res.json(collections.builtins()));

router.post('/api/collections/builtin', adminOnly, (req, res) => {
  const added = attempt(res, () => collections.addBuiltins(req.body?.ids));
  if (!added) return;
  if (Array.isArray(req.body.profiles)) {
    for (const id of added) collections.assign(id, [...new Set([...collections.list().find((c) => c.id === id).profiles, ...req.body.profiles])]);
  }
  res.json({ added: added.length });
});

// Ce que designe une adresse TMDB ou un numero : { name, items: [{ type, total, source }] }.
// Aussi pour les utilisateurs, qui creent leurs propres bibliotheques.
router.post('/api/collections/tmdb', async (req, res) => {
  try {
    res.json(await require('./tmdbLinks').resolve(req.body?.input, req.body?.kind));
  } catch (e) {
    fail(res, 400, e.message);
  }
});

router.post('/api/collections', adminOnly, (req, res) => {
  const id = attempt(res, () => collections.saveManual(null, req.body));
  if (!id) return;
  collections.assign(id, Array.isArray(req.body.profiles) ? req.body.profiles : []);
  res.json({ id });
});

// Contenu d'un theme, ou groupes ajoutes a Films et Series (id "main").
router.put('/api/collections/:id', adminOnly, (req, res) => {
  if (req.params.id !== collections.MAIN_ID && !collections.byId(req.params.id)) return fail(res, 404, 'Bibliothèque introuvable');
  const id = attempt(res, () => collections.saveManual(req.params.id, req.body));
  if (id) res.json({ id });
});

// Copie ou deplace un groupe vers une autre bibliotheque : { to, move }.
router.post('/api/collections/:id/groups/:fid/transfer', adminOnly, (req, res) => {
  const id = attempt(res, () => collections.transferGroup(req.params.id, req.params.fid, String(req.body?.to || ''), !!req.body?.move));
  if (id) res.json({ id });
});

// Ordre des titres d'un ou plusieurs groupes : { groups: [id], sort } ("" : celui de leurs listes).
router.put('/api/collections/:id/sort', adminOnly, (req, res) => {
  if (attempt(res, () => (collections.setSort(req.params.id, req.body?.groups, String(req.body?.sort || '')), true))) res.json({ ok: true });
});

// Miniature d'un theme ou d'un groupe (?target=groupe), pour l'interface.
router.get('/api/collections/:id/thumb', async (req, res) => {
  let c = collections.byId(req.params.id);
  if (c && req.role !== 'admin' && !setup.canSeeCollection(config.getProfile(req.sessionProfileId), c)) c = null;
  const target = String(req.query.target || '');
  if (!c || !collections.imageTarget(c, target)) return res.status(404).end();
  try {
    const url = await collections.thumbUrl(c, target);
    if (!url) return res.status(404).end();
    // Gardee peu de temps : l'image generee remplace bientot celle du premier titre.
    res.setHeader('Cache-Control', 'private, max-age=60');
    const name = /^\/stremfin\/library\/([^?/]+)/.exec(url)?.[1];
    const img = name && libraryImages.file(name);
    if (!img) return res.redirect(302, url);
    const file = require('./thumbs').file(img.file);
    res.type(file === img.file ? img.type : 'image/jpeg').sendFile(file);
  } catch {
    if (!res.headersSent) res.status(404).end();
  }
});

router.put('/api/collections/:id/profiles', adminOnly, (req, res) => {
  if (!collections.assign(req.params.id, req.body?.profiles)) return fail(res, 404, 'Collection introuvable');
  res.json({ ok: true });
});

// Image de la tuile "Mes medias" d'un theme, ou d'un de ses groupes (?target=groupe) : fichier
// envoye ou adresse (JSON { url }).
const themeOf = (id) => (id === collections.MAIN_ID ? collections.mainTheme() : collections.list().find((x) => x.id === id));
function imageTargetOr404(req, res) {
  const c = collections.byId(req.params.id);
  const target = String(req.query.target || '');
  if (!c || !collections.imageTarget(c, target)) {
    fail(res, 404, 'Collection introuvable');
    return null;
  }
  return { c, target };
}

router.put('/api/collections/:id/image', adminOnly, (req, res) => {
  const t = imageTargetOr404(req, res);
  if (!t) return;
  const ok = attempt(res, () => (Buffer.isBuffer(req.body) ? libraryImages.saveCollectionFile(t.c, t.target, req.body) : libraryImages.setCollectionUrl(t.c, t.target, req.body?.url)));
  if (ok) res.json(themeOf(t.c.id));
});

// Genere l'image d'un theme ou d'un de ses groupes (jaquettes et nom, style Polyfin).
router.post('/api/collections/:id/image/generate', adminOnly, async (req, res) => {
  const t = imageTargetOr404(req, res);
  if (!t) return;
  try {
    await libraryImages.generateCollection(t.c, t.target, collections.generationSpec(t.c, t.target));
  } catch (e) {
    return fail(res, 400, e.message);
  }
  res.json(themeOf(t.c.id));
});

router.delete('/api/collections/:id/image', adminOnly, (req, res) => {
  const t = imageTargetOr404(req, res);
  if (!t) return;
  libraryImages.clearCollection(t.c, t.target);
  res.json(themeOf(t.c.id));
});

router.delete('/api/collections/:id', adminOnly, (req, res) => {
  if (!collections.remove(req.params.id)) return fail(res, 404, 'Collection introuvable');
  res.json({ ok: true });
});

// ---- Profils ------------------------------------------------------------------------------

router.get('/api/profiles', adminOnly, (req, res) => res.json(config.get().profiles.map(profileSummary)));

router.post('/api/profiles', adminOnly, async (req, res) => {
  const p = attempt(res, () => config.addProfile(req.body?.name, req.body?.password));
  if (!p) return;
  await stremio.refreshManifests(p);
  res.json(profileDetail(p));
});

router.get('/api/profiles/:id', (req, res) => {
  const p = profileOr404(req, res);
  if (p) res.json(profileDetail(p));
});

const USER_FIELDS = ['maxSizes', 'password', 'preferredLanguages', 'playback', 'defaultQuality', 'versionMode', 'customCss', 'hideWatched', 'onlyReleased', 'catalogs', 'catalogOrder', 'homeSections', 'latestExcludes', 'myMediaExcludes', 'hidePlayedInLatest', 'displayMissingEpisodes'];

router.patch('/api/profiles/:id', (req, res) => {
  let body = req.body || {};
  const current = profileOr404(req, res);
  if (!current) return;
  if (req.role !== 'admin') {
    body = Object.fromEntries(Object.entries(body).filter(([k]) => USER_FIELDS.includes(k)));
    if (body.password && !verifyPassword(req.body.currentPassword, current.passwordHash)) return fail(res, 401, 'Mot de passe actuel incorrect');
  }
  // Reglage des bibliotheques : un profil qui suivait le defaut prend sa propre organisation.
  if (['catalogs', 'catalogOrder', 'latestExcludes', 'myMediaExcludes'].some((k) => k in body)) layout.makeCustom(current);
  // Sections de l'accueil Jellyfin : le profil prend son propre accueil.
  if ('homeSections' in body) current.homeSectionsLayout = 'custom';
  const p = attempt(res, () => config.updateProfile(req.params.id, body));
  if (!p) return;
  // Nouveau mot de passe ou profil desactive : les appareils sont deconnectes.
  if (body.password || body.disabled === true) st.tokenDelProfile.run(p.id);
  // Profil desactive par l'admin : son espace web aussi.
  if (body.disabled === true) st.adminSessionDelProfile.run(p.id);
  res.json(profileDetail(p));
});

router.post('/api/profiles/:id/duplicate', adminOnly, async (req, res) => {
  if (!profileOr404(req, res)) return;
  const p = attempt(res, () => config.duplicateProfile(req.params.id, req.body?.name, req.body?.password));
  if (p) res.json(profileDetail(p));
});

router.delete('/api/profiles/:id', adminOnly, (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  if (config.get().profiles.length <= 1) return fail(res, 400, 'Il faut garder au moins un profil');
  avatars.remove(p);
  // Ses propres collections partent avec lui.
  for (const c of config.get().collections.filter((x) => x.owner === p.id)) collections.remove(c.id);
  require('./plex/link').forgetProfile(p.id);
  config.removeProfile(p.id);
  st.tokenDelProfile.run(p.id);
  st.udDelProfile.run(p.id);
  st.playDelProfile.run(p.id);
  st.adminSessionDelProfile.run(p.id);
  res.json({ ok: true });
});

// ---- Configuration guidee et collections d'un profil (voir setup.js) ----

/** fn(profil, admin) puis les choix a jour. */
const setupAction = (fn) => async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  const admin = req.role === 'admin';
  try {
    await fn?.(p, admin, req);
    require('./jellyfin/livetv').forget();
    res.json(setup.view(p, admin));
  } catch (e) {
    fail(res, e.status || 400, e.message);
  }
};
router.get('/api/profiles/:id/setup', setupAction());
router.put('/api/profiles/:id/setup', setupAction((p, admin, req) => setup.choose(p, admin, req.body)));
router.post('/api/profiles/:id/setup/done', setupAction((p) => setup.done(p)));
// Addons proposes pour les listes d'un groupe : tous ("default", admin), ou ceux du profil.
router.get('/api/profiles/:id/group-addons', (req, res) => {
  if (req.params.id === layout.DEFAULT_ID) return req.role === 'admin' ? res.json(collections.addonChoices()) : fail(res, 403, 'Accès refusé');
  const p = profileOr404(req, res);
  if (p) res.json(collections.addonChoices(req.role === 'admin' ? null : p));
});
router.post('/api/profiles/:id/collections', setupAction((p, admin, req) => setup.saveCollection(p, admin, null, req.body)));
router.put('/api/profiles/:id/collections/:cid', setupAction((p, admin, req) => setup.saveCollection(p, admin, req.params.cid, req.body)));
router.delete('/api/profiles/:id/collections/:cid', setupAction((p, admin, req) => setup.removeCollection(p, req.params.cid)));
// Bibliotheques du serveur ou de Stremfin que ce profil peut ajouter, puis leur ajout : { ids, rawIds }.
router.get('/api/profiles/:id/collections', (req, res) => {
  const p = profileOr404(req, res);
  if (p) res.json(collections.available(p));
});
router.post('/api/profiles/:id/collections/add', setupAction((p, admin, req) => collections.give(p, req.body?.ids, req.body?.rawIds)));
// Comme /api/collections/:id, pour ce profil seulement : il recoit sa version au premier changement.
router.post('/api/profiles/:id/collections/:cid/restore', setupAction((p, admin, req) => setup.restoreCollection(p, req.params.cid)));
router.post('/api/profiles/:id/collections/:cid/groups/:fid/transfer', setupAction((p, admin, req) => setup.transferGroup(p, req.params.cid, req.params.fid, String(req.body?.to || ''), !!req.body?.move)));
router.put('/api/profiles/:id/collections/:cid/sort', setupAction((p, admin, req) => setup.editCollection(p, req.params.cid, (c) => collections.setSort(c.id, req.body?.groups, String(req.body?.sort || '')))));
const pictureAction = (fn) =>
  setupAction((p, admin, req) => {
    const target = String(req.query.target || '');
    return setup.editCollection(p, req.params.cid, (c) => {
      if (!collections.imageTarget(c, target)) throw new Error('Groupe introuvable');
      return fn(c, target, req);
    });
  });
router.put('/api/profiles/:id/collections/:cid/image', pictureAction((c, target, req) => (Buffer.isBuffer(req.body) ? libraryImages.saveCollectionFile(c, target, req.body) : libraryImages.setCollectionUrl(c, target, req.body?.url))));
router.post('/api/profiles/:id/collections/:cid/image/generate', pictureAction((c, target) => libraryImages.generateCollection(c, target, collections.generationSpec(c, target))));
router.delete('/api/profiles/:id/collections/:cid/image', pictureAction((c, target) => libraryImages.clearCollection(c, target)));

router.put('/api/profiles/:id/avatar', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  if (attempt(res, () => (avatars.save(p, req.body), true))) res.json(profileDetail(p));
});

// Avatars Xperience (comme Nuvio Manager) : catalogue, puis avatar choisi telecharge pour le profil.
router.get('/api/xperience-avatars', async (req, res) => res.json(await xperience.catalogue()));
router.post('/api/profiles/:id/avatar/xperience', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  try {
    await xperience.useAvatar(p, req.body?.url);
    res.json(profileDetail(p));
  } catch (e) {
    fail(res, 400, e.message);
  }
});

router.delete('/api/profiles/:id/avatar', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  avatars.remove(p);
  res.json(profileDetail(p));
});

// ---- Bibliotheques d'un profil (page Bibliotheques) -----------------------------------------
// Films et Series (rangees = catalogues du profil), puis une bibliotheque a theme par collection
// et par type (rangees = dossiers). Reglages par profil : ordre, nom, visible dans les apps,
// rangee sur l'accueil, image, et rangees (ordre, nom, masquees).

const MAIN_LIBS = [
  ['films', 'movie'],
  ['series', 'series']
];
const SAGAS_CAT = 'tmdb-sagas';

/** Apercu d'une rangee "catalogue" : image choisie, generee, ou fond de son premier titre. */
function viewPreview(p, v) {
  return libraryImages.custom(p, v.key) || libraryImages.autoImage(p, v) || ids.get(v.uuid)?.data.image || null;
}

/**
 * Themes regles dans la page Bibliotheques. Organisation par defaut : tous ceux du serveur, meme
 * sans profil, et ceux des utilisateurs (sans leurs versions de ceux du serveur, reglees dans leur
 * profil). Profil : les siens (own : prive).
 */
function themesDetail(p) {
  return collections.list().filter((c) => (p.isDefault ? !c.copy : (p.collections || []).includes(c.id))).map(({ profiles, versions, ...c }) => ({ ...c, ...(p.isDefault ? { profiles, versions } : {}), own: !!c.owner && c.owner === p.id }));
}

function librariesDetail(p) {
  const all = catalog.allCatalogs(p);
  // Reglages suivis (le profil, ou l'organisation par defaut) ; p sert au calcul des sources.
  const eff = layout.of(p);
  const pos = catalog.positionOf(p);
  const sorted = (list) => list.map((c, i) => ({ c, i })).sort((a, b) => pos(a.c) - pos(b.c) || a.i - b.i).map((x) => x.c);
  const sourceOf = (c) => (c.addonUrl === tmdb.ADDON_URL ? 'TMDB' : c.addonName || '');
  const views = new Map(catalog.views(p).map((v) => [v.key, v]));
  const built = new Map(libraries.forAdmin(p).map((l) => [l.key, l]));
  const hidden = new Set(eff.myMediaExcludes || []);
  const latestOff = new Set(eff.latestExcludes || []);
  const out = [];
  // Films et Series : toujours listees, meme sans rangee active (pour pouvoir en reactiver).
  for (const [id, type] of MAIN_LIBS) {
    const key = `lib:${id}`;
    const l = built.get(key);
    const rows = sorted(all.filter((c) => c.browsable && c.type === type)).map((c) => ({
      id: c.key,
      name: eff.catalogs?.[c.key]?.name || '',
      defaultName: c.defaultName,
      source: sourceOf(c),
      hidden: !catalog.isEnabled(p, c)
    }));
    const sagasCat = type === 'movie' && tmdb.enabled() ? all.find((c) => c.catId === SAGAS_CAT) : null;
    // Images des groupes : celle choisie, ou celle generee (catalogues actifs).
    for (const r of rows) {
      const v = views.get(r.id);
      r.image = eff.catalogs?.[r.id]?.image || null;
      r.preview = r.image || (v ? viewPreview(p, v) : null);
    }
    const firstView = rows.map((r) => views.get(r.id)).find(Boolean);
    // Groupes ajoutes par l'admin, a leur place parmi les catalogues.
    for (const g of libraries.mainGroups(p, type)) {
      rows.push({ id: g.id, name: eff.catalogs?.[g.id]?.name || '', defaultName: g.defaultName, source: '', hidden: !g.enabled, folderId: g.folderId });
    }
    const at = (r) => pos({ key: r.id });
    rows.forEach((r, i) => (r.i = i));
    rows.sort((a, b) => (at(a) === at(b) ? a.i - b.i : at(a) - at(b)));
    rows.forEach((r) => delete r.i);
    out.push({
      key,
      kind: 'main',
      type,
      name: eff.catalogs?.[key]?.name || '',
      defaultName: catalog.label(type),
      image: eff.catalogs?.[key]?.image || null,
      preview: eff.catalogs?.[key]?.image || (firstView ? viewPreview(p, firstView) : null),
      hidden: hidden.has(key),
      latest: !latestOff.has(key),
      rows,
      sagas: sagasCat ? { enabled: catalog.isEnabled(p, sagasCat) } : null,
      active: !!l
    });
  }
  for (const l of built.values()) {
    if (l.main) continue;
    out.push({
      key: l.key,
      kind: 'theme',
      type: l.type,
      colId: l.colId,
      collection: l.colName,
      name: eff.catalogs?.[l.key]?.name || '',
      defaultName: l.defaultName,
      image: eff.catalogs?.[l.key]?.image || null,
      preview: l.image || null,
      hidden: hidden.has(l.key),
      latest: !latestOff.has(l.key),
      rows: l.rows.map((r) => ({ id: r.id, name: r.name === r.defaultName ? '' : r.name, defaultName: r.defaultName, source: l.colName, hidden: !!r.hidden })),
      active: true
    });
  }
  // TV en direct et Replay (sources IPTV) : nom, image, visibilite, place dans l'ordre.
  for (const l of libraries.liveLibs(p, { all: true })) {
    out.push({
      key: l.key,
      kind: 'live',
      type: l.id,
      name: eff.catalogs?.[l.key]?.name || '',
      defaultName: l.defaultName,
      image: eff.catalogs?.[l.key]?.image || null,
      preview: eff.catalogs?.[l.key]?.image || (l.available || p.isDefault ? libraryImages.autoLiveImage(p, l.id) : null),
      hidden: l.hidden,
      latest: false,
      rows: [],
      active: p.isDefault ? true : l.available
    });
  }
  // Ordre des bibliotheques (celui des apps), Films et Series a leur place.
  const order = (eff.catalogOrder || []).filter((k) => String(k).startsWith('lib:'));
  const rank = (x) => {
    const i = order.indexOf(x.key);
    return i < 0 ? order.length : i;
  };
  const libs = out.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i).map((y) => y.x);
  // Catalogues qui ne servent qu'a la recherche.
  const search = all
    .filter((c) => !c.browsable && c.searchable)
    .map((c) => ({ id: c.key, name: eff.catalogs?.[c.key]?.name || c.defaultName, source: sourceOf(c), type: c.type, enabled: catalog.isEnabled(p, c) }));
  return { libraries: libs, themes: themesDetail(p), main: collections.mainTheme(p.isDefault ? null : p), search, tmdb: tmdb.enabled(), layout: p.isDefault ? 'base' : layout.followsDefault(p) ? 'default' : 'custom', hasDefault: !!layout.defaults() };
}

const cleanName = (v) => String(v || '').trim().slice(0, 60);

function applyLibraries(p, body) {
  // Profil qui suivait le defaut : il prend sa propre organisation, puis on la modifie.
  if (!p.isDefault) layout.makeCustom(p);
  const all = catalog.allCatalogs(p);
  const byKey = new Map(all.map((c) => [c.key, c]));
  const cur = new Map(librariesDetail(p).libraries.map((l) => [l.key, l]));
  p.catalogs = p.catalogs || {};
  const setCat = (key, patch) => {
    const e = { ...(p.catalogs[key] || {}), ...patch };
    for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
    p.catalogs[key] = e;
  };
  const myMedia = new Set(p.myMediaExcludes || []);
  const latest = new Set(p.latestExcludes || []);
  const rowOrder = [];
  for (const [key, conf] of Object.entries(body.libraries || {})) {
    const lib = cur.get(key);
    if (!lib || !conf || typeof conf !== 'object') continue;
    const name = cleanName(conf.name);
    setCat(key, { name: name && name !== lib.defaultName ? name : undefined });
    if (typeof conf.hidden === 'boolean') conf.hidden ? myMedia.add(key) : myMedia.delete(key);
    if (typeof conf.latest === 'boolean' && lib.kind !== 'live') conf.latest ? latest.delete(key) : latest.add(key);
    const rows = Array.isArray(conf.rows) ? conf.rows.filter((r) => r && typeof r.id === 'string') : null;
    if (lib.kind === 'main') {
      for (const r of rows || []) {
        const g = lib.rows.find((x) => x.id === r.id && x.folderId);
        const c = g || byKey.get(r.id);
        if (!c || (!g && (!c.browsable || c.type !== lib.type))) continue;
        const rn = cleanName(r.name);
        setCat(r.id, { enabled: !r.hidden, name: rn && rn !== c.defaultName ? rn : undefined });
        rowOrder.push(r.id);
      }
      if (lib.sagas && typeof conf.sagas === 'boolean') {
        const sc = all.find((c) => c.catId === SAGAS_CAT);
        if (sc) setCat(sc.key, { enabled: conf.sagas });
      }
    } else if (rows && lib.kind === 'theme') {
      const known = new Map(lib.rows.map((r) => [r.id, r]));
      const kept = rows.filter((r) => known.has(r.id));
      const names = {};
      for (const r of kept) {
        const rn = cleanName(r.name);
        if (rn && rn !== known.get(r.id).defaultName) names[r.id] = rn;
      }
      setCat(key, { rows: { order: kept.map((r) => r.id), hidden: kept.filter((r) => r.hidden).map((r) => r.id), names } });
    }
  }
  for (const [key, on] of Object.entries(body.search || {})) {
    const c = byKey.get(key);
    if (c && !c.browsable && c.searchable && typeof on === 'boolean') setCat(key, { enabled: on });
  }
  // Ordre : bibliotheques, puis rangees de Films et Series, puis le reste comme avant.
  const libOrder = Array.isArray(body.order) ? body.order.map(String).filter((k) => cur.has(k)) : [];
  const first = [...libOrder, ...rowOrder];
  p.catalogOrder = [...first, ...(p.catalogOrder || []).filter((k) => !first.includes(k))];
  p.myMediaExcludes = [...myMedia];
  p.latestExcludes = [...latest];
  if (p.isDefault) layout.commit(p);
  else config.save();
}

/** Profil dont on regle les bibliotheques, ou l'organisation par defaut ("default", admin seulement). */
function layoutTarget(req, res) {
  if (req.params.id !== layout.DEFAULT_ID) return profileOr404(req, res);
  if (req.role !== 'admin') return void fail(res, 403, 'Accès refusé');
  return layout.defaultProfile();
}

/** Reponse des routes d'image : le profil, ou un accuse pour l'organisation par defaut. */
const imageReply = (p) => (p.isDefault ? { ok: true } : profileDetail(p));

router.get('/api/profiles/:id/libraries', (req, res) => {
  const p = layoutTarget(req, res);
  if (p) res.json(librariesDetail(p));
});

// Profils qui ont leur propre organisation des bibliotheques (page Bibliotheques de l'admin).
router.get('/api/library-layout', adminOnly, (req, res) => {
  res.json({
    profiles: config.get().profiles.map((p) => ({ id: p.id, name: p.name, disabled: !!p.disabled, custom: !layout.followsDefault(p) }))
  });
});

// Le profil revient a l'organisation par defaut.
router.post('/api/profiles/:id/libraries/reset', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  if (!layout.defaults()) return fail(res, 400, "Aucune organisation par défaut n'est encore réglée");
  layout.useDefault(p);
  res.json(librariesDetail(p));
});

router.put('/api/profiles/:id/libraries', (req, res) => {
  const p = layoutTarget(req, res);
  if (!p) return;
  if (!attempt(res, () => (applyLibraries(p, req.body || {}), true))) return;
  res.json(librariesDetail(p));
});

// ---- Accueil des apps Plex (src/home.js) : par defaut (id "default") ou par profil ------------

function homeDetail(target) {
  const isDefault = !!target.isDefault;
  const rows = isDefault ? home.defaultRows() : home.rowsOf(target);
  return {
    layout: isDefault ? 'base' : home.followsDefault(target) ? 'default' : 'custom',
    rows: rows.map((r) => ({ ...r, defaultName: home.defaultTitle(r) })),
    // Titres automatiques de chaque option : le nom grise suit la periode choisie avant l'enregistrement.
    titles: home.autoTitles(),
    // Rangees des bibliotheques, pour le type "row".
    libraries: home.choices(target),
    tmdb: tmdb.enabled()
  };
}

router.get('/api/profiles/:id/plex-home', (req, res) => {
  const p = layoutTarget(req, res);
  if (p) res.json(homeDetail(p));
});

router.put('/api/profiles/:id/plex-home', (req, res) => {
  const p = layoutTarget(req, res);
  if (!p) return;
  if (!attempt(res, () => (home.save(p.isDefault ? home.DEFAULT_ID : p, req.body?.rows), true))) return;
  res.json(homeDetail(p));
});

router.post('/api/profiles/:id/plex-home/reset', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  home.useDefault(p);
  res.json(homeDetail(p));
});

// ---- Accueil des apps Jellyfin et Emby (src/jfHome.js) : sections, par defaut ou par profil ---

function jfHomeDetail(target) {
  const isDefault = !!target.isDefault;
  return {
    layout: isDefault ? 'base' : jfHome.followsDefault(target) ? 'default' : 'custom',
    sections: isDefault ? jfHome.defaultSections() : jfHome.sectionsOf(target),
    // Bibliotheques proposees comme contenu de la banniere des apps Emby.
    ...(isDefault ? { spotlightLibraries: require('./jellyfin/embyHome').choices(target) } : {})
  };
}

router.get('/api/profiles/:id/jf-home', (req, res) => {
  const p = layoutTarget(req, res);
  if (p) res.json(jfHomeDetail(p));
});

router.put('/api/profiles/:id/jf-home', (req, res) => {
  const p = layoutTarget(req, res);
  if (!p) return;
  if (!attempt(res, () => (jfHome.save(p.isDefault ? jfHome.DEFAULT_ID : p, req.body?.sections ?? null), true))) return;
  res.json(jfHomeDetail(p));
});

router.post('/api/profiles/:id/jf-home/reset', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  jfHome.useDefault(p);
  res.json(jfHomeDetail(p));
});

// Profils qui ont leur propre accueil (Jellyfin/Emby et Plex).
router.get('/api/home-profiles', adminOnly, (req, res) => {
  res.json({
    profiles: config.get().profiles.map((p) => ({ id: p.id, name: p.name, disabled: !!p.disabled, jf: !jfHome.followsDefault(p), plex: !home.followsDefault(p) }))
  });
});

// ---- Images des tuiles "Mes medias" ---------------------------------------------------------

/** Cle de bibliotheque valide pour ce profil (parmi ses catalogues, ou une bibliotheque "lib:..."). */
function libraryKey(p, key) {
  if (String(key || '').startsWith('lib:')) return librariesDetail(p).libraries.some((l) => l.key === key) ? key : null;
  return catalog.allCatalogs(p).some((c) => c.key === key) ? key : null;
}

router.put('/api/profiles/:id/library-image', (req, res) => {
  const p = layoutTarget(req, res);
  if (!p) return;
  const key = libraryKey(p, req.query.key);
  if (!key) return fail(res, 404, 'Bibliothèque introuvable');
  if (!p.isDefault) layout.makeCustom(p);
  // Fichier envoye (corps binaire) ou adresse d'image (JSON { url }).
  const ok = attempt(res, () => (Buffer.isBuffer(req.body) ? libraryImages.saveFile(p, key, req.body) : libraryImages.setUrl(p, key, req.body?.url)));
  if (ok) res.json(imageReply(p));
});

// Genere l'image d'une bibliotheque (jaquettes de ses titres et son nom, style Polyfin).
router.post('/api/profiles/:id/library-image/generate', async (req, res) => {
  const p = layoutTarget(req, res);
  if (!p) return;
  const key = String(req.query.key || '');
  const live = libraries.liveLibs(p, { all: true }).find((l) => l.key === key);
  const lib = key.startsWith('lib:') ? libraries.forProfile(p).find((l) => l.key === key) : null;
  // Bibliotheque : image faite avec les jaquettes de tous ses titres, et son nom.
  const view = lib ? { ...libraries.libraryView(p, lib), key, name: lib.name } : catalog.views(p).find((v) => v.key === key);
  if (!view && !live) return fail(res, 404, 'Bibliothèque introuvable (elle doit être active)');
  if (!p.isDefault) layout.makeCustom(p);
  try {
    if (live) await libraryImages.generateLive(p, live.id);
    else await libraryImages.generate(p, view, lib ? libraries.libraryView(p, lib) : null);
  } catch (e) {
    return fail(res, 400, e.message);
  }
  res.json(imageReply(p));
});

router.delete('/api/profiles/:id/library-image', (req, res) => {
  const p = layoutTarget(req, res);
  if (!p) return;
  const key = libraryKey(p, req.query.key);
  if (!key) return fail(res, 404, 'Bibliothèque introuvable');
  if (!p.isDefault) layout.makeCustom(p);
  libraryImages.clear(p, key);
  // Ancienne image gardee avec la bibliotheque elle-meme (page commune, ou version de ce profil).
  const theme = config.get().collections.find((c) => (p.isDefault ? !c.owner : c.owner === p.id) && c.type && `lib:${collections.libIdOf(c)}` === key);
  if (theme) libraryImages.clearCollection(theme, '');
  config.save();
  res.json(imageReply(p));
});

/** Nouvel ordre des bibliotheques actives (Mes medias et rangees) ; les autres suivent. */
router.put('/api/profiles/:id/libraries/order', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  const keys = Array.isArray(req.body?.keys) ? req.body.keys.map(String) : null;
  if (!keys) return fail(res, 400, 'Ordre invalide');
  const all = profileDetail(p).catalogs.map((c) => c.key);
  const order = [...keys.filter((k) => all.includes(k)), ...all.filter((k) => !keys.includes(k))];
  layout.makeCustom(p);
  const updated = attempt(res, () => config.updateProfile(p.id, { catalogOrder: order }));
  if (updated) res.json(profileDetail(updated));
});

// ---- Addons d'un profil ----------------------------------------------------------------------

/**
 * Ajout d'addons au profil : { url } (l'addon rejoint aussi la bibliotheque du serveur) ou,
 * pour l'admin, { ids } pris dans la bibliotheque. Mode de connexion : toujours celui des Reglages
 * (il ne se change que depuis la page Addons).
 */
router.post('/api/profiles/:id/addons', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  const mode = config.get().settings.addonMode;
  try {
    if (Array.isArray(req.body?.ids)) {
      if (req.role !== 'admin') return fail(res, 403, 'Accès refusé');
      addons.assignMany(p.id, req.body.ids, mode);
      return res.json(profileDetail(p));
    }
    const url = config.normalizeManifestUrl(req.body?.url);
    if (p.addons.some((a) => a.url === url)) return fail(res, 409, 'Cet addon est déjà installé sur ce profil');
    const l = await addons.add(url, '', { reuse: true });
    addons.install(p, l, mode);
    // Ajoute par l'utilisateur : il en connait l'adresse (voir addonMask.js).
    if (req.role !== 'admin') p.addons.find((a) => a.lib === l.id).own = true;
    config.save();
    res.json(profileDetail(p));
  } catch (e) {
    fail(res, 400, e.message);
  }
});

/** Retrouve un addon par son index en verifiant l'URL (evite d'agir sur le mauvais apres un reordre). */
function addonAt(p, req) {
  const a = p.addons[Number(req.params.idx)];
  const url = req.role === 'admin' ? req.query.url : req.query.url && addonMask.unhide(p, req.query.url);
  if (!a || (url && url !== a.url)) return null;
  return a;
}

router.patch('/api/profiles/:id/addons/:idx', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  const a = addonAt(p, req);
  if (!a) return fail(res, 404, 'Addon introuvable, recharge la page');
  if (typeof req.body?.enabled === 'boolean') a.enabled = req.body.enabled;
  // Addon utilise seulement pour ses sources / fiches : ses catalogues ne sont plus proposes.
  if (typeof req.body?.catalogsHidden === 'boolean') a.catalogsHidden = req.body.catalogsHidden;
  config.save();
  res.json(profileDetail(p));
});

router.delete('/api/profiles/:id/addons/:idx', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  const a = addonAt(p, req);
  if (!a) return fail(res, 404, 'Addon introuvable, recharge la page');
  p.addons.splice(p.addons.indexOf(a), 1);
  config.save();
  res.json(profileDetail(p));
});

/** Nouvel ordre des addons : liste complete de leurs URL. */
router.put('/api/profiles/:id/addons/order', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  const urls = req.body?.urls;
  if (!Array.isArray(urls) || urls.length !== p.addons.length || !p.addons.every((a) => urls.includes(a.url))) {
    return fail(res, 400, 'Ordre invalide, recharge la page');
  }
  p.addons.sort((a, b) => urls.indexOf(a.url) - urls.indexOf(b.url));
  config.save();
  res.json(profileDetail(p));
});

router.post('/api/profiles/:id/addons/refresh', async (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  await stremio.refreshManifests(p, true);
  res.json(profileDetail(p));
});

/** Copie les addons d'un autre profil (ajout des manquants, ou remplacement complet). */
router.post('/api/profiles/:id/addons/copy', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  const from = config.getProfile(req.body?.from);
  if (!from || from.id === p.id) return fail(res, 400, 'Profil source invalide');
  const copy = (a) => ({ ...JSON.parse(JSON.stringify(a)), own: undefined });
  if (req.body?.mode === 'replace') p.addons = from.addons.map(copy);
  else for (const a of from.addons) if (!p.addons.some((x) => x.url === a.url)) p.addons.push(copy(a));
  config.save();
  res.json(profileDetail(p));
});

// ---- Bibliotheque d'addons (reprise de Nuvio Manager) ------------------------------------------

function libraryView() {
  const s = config.get().settings;
  const profiles = config.get().profiles;
  return {
    addons: addons.list().map((a) => ({
      ...a,
      health: addonHealth.state(a),
      users: a.users.map((u) => ({ ...u, avatarUrl: avatarUrl(config.getProfile(u.profileId)) }))
    })),
    profiles: profiles.map((p) => ({ id: p.id, name: p.name, avatarUrl: avatarUrl(p), disabled: !!p.disabled })),
    defaultMode: s.addonMode,
    // Proxy externe configure (mode "proxy" utilisable).
    external: s.upstream.mode !== 'direct' && !!s.upstream.url
  };
}

router.get('/api/library', adminOnly, (req, res) => res.json(libraryView()));
// Voyants en ligne / hors ligne seuls, relus par la page ouverte : { id de l'addon: { checking, error } }.
const healthOf = (list) => Object.fromEntries(list.map((a) => [a.lib || a.id, addonHealth.state(a)]));
router.get('/api/library/health', adminOnly, (req, res) => res.json(healthOf(config.get().addons)));
router.get('/api/profiles/:id/addons/health', (req, res) => {
  const p = profileOr404(req, res);
  if (p) res.json(healthOf(p.addons));
});

const libraryAction = (fn) => async (req, res) => {
  try {
    const r = await fn(req);
    res.json({ ...libraryView(), ...(r && typeof r === 'object' && 'applied' in r ? r : {}) });
  } catch (e) {
    fail(res, 400, e.message);
  }
};

router.post('/api/library', adminOnly, libraryAction((req) => addons.add(req.body?.url, req.body?.name)));
router.post('/api/library/refresh', adminOnly, libraryAction(() => stremio.refreshManifests(null, true)));
// Plusieurs addons vers un profil : { profileId, ids (dans l'ordre), mode }.
router.post('/api/library/assign', adminOnly, libraryAction((req) => addons.assignMany(req.body?.profileId, req.body?.ids, req.body?.mode)));
router.patch('/api/library/:id', adminOnly, libraryAction((req) => addons.update(req.params.id, { url: req.body?.url, name: req.body?.name })));
router.delete('/api/library/:id', adminOnly, libraryAction((req) => addons.remove(req.params.id)));
// Un addon vers plusieurs profils : { profiles: [id], mode }.
router.post('/api/library/:id/assign', adminOnly, libraryAction((req) => addons.assignToProfiles(req.params.id, req.body?.profiles, req.body?.mode)));
// Modes par profil : { changes: [{ profileId, mode | "remove" }] }.
router.post('/api/library/:id/modes', adminOnly, libraryAction((req) => addons.setModes(req.params.id, req.body?.changes)));

// ---- Sources IPTV (comptes Xtream, listes M3U) -------------------------------------------------
// Admin : sources du serveur (attribuees aux profils) et vue sur les sources privees. Utilisateur :
// ses propres sources (privees, seulement sur son profil) et celles du serveur qu'il a.

const iptv = require('./iptvSources');
const iptvStore = require('./iptv/store');

function iptvView(req) {
  const s = config.get().settings;
  const view = {
    sources: iptv.list({ role: req.role, profileId: req.sessionProfileId }),
    defaultMode: s.addonMode,
    external: s.upstream.mode !== 'direct' && !!s.upstream.url,
    refreshHours: s.iptvRefreshHours || 12
  };
  // Avatars des profils qui utilisent chaque source, comme pour les addons (libraryView).
  if (req.role === 'admin') view.sources = view.sources.map((x) => ({ ...x, users: x.users.map((u) => ({ ...u, avatarUrl: avatarUrl(config.getProfile(u.profileId)) })) }));
  if (req.role === 'admin') view.profiles = config.get().profiles.map((p) => ({ id: p.id, name: p.name, avatarUrl: avatarUrl(p), disabled: !!p.disabled }));
  return view;
}

/** Source que la session peut gerer (admin : toutes ; utilisateur : les siennes). */
function iptvSourceOr404(req, res, { manage = true } = {}) {
  const s = iptv.byId(req.params.id);
  if (!s) return fail(res, 404, 'Source introuvable'), null;
  if (req.role === 'admin' || s.owner === req.sessionProfileId) return s;
  // Source du serveur attribuee : visible, pas modifiable.
  if (!manage && !s.owner && config.getProfile(req.sessionProfileId)?.iptv?.some((a) => a.lib === s.id)) return s;
  return fail(res, 403, 'Accès refusé'), null;
}

const iptvAction = (fn) => async (req, res) => {
  try {
    const r = await fn(req, res);
    if (res.headersSent) return;
    require('./jellyfin/livetv').forget();
    res.json(r === undefined ? iptvView(req) : r);
  } catch (e) {
    if (!res.headersSent) fail(res, 400, e.message);
  }
};

router.get('/api/iptv', (req, res) => res.json(iptvView(req)));
// 1re etape de l'ajout : compte verifie, groupes de la liste (jeton garde 5 minutes).
router.post('/api/iptv/preview', iptvAction((req) => iptv.preview(req.body || {}, { local: req.role === 'admin' })));
router.post(
  '/api/iptv',
  iptvAction(async (req) => {
    const s = await iptv.add(req.body || {}, { local: req.role === 'admin', owner: req.role === 'admin' ? null : req.sessionProfileId });
    return { ...iptvView(req), added: s.id };
  })
);
router.patch('/api/iptv/:id', iptvAction(async (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) await iptv.update(s.id, req.body || {}, { local: req.role === 'admin' });
}));
router.delete('/api/iptv/:id', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) {
    require('./iptv/relay').closeSource(s.id);
    iptv.remove(s.id);
  }
}));
router.post('/api/iptv/:id/refresh', iptvAction(async (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) await iptv.refresh(s.id, { force: true });
}));
// Compte en clair (adresse, MAC, identifiants), pour la fenetre "Modifier le compte".
router.get('/api/iptv/:id/account', (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) res.set('Cache-Control', 'no-store').json(iptv.accountFields(s.id));
});
// Abonnements de secours : ajout (un par ligne), modification, verification, ordre, retrait.
router.post('/api/iptv/:id/backups', iptvAction(async (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const results = await iptv.addBackups(s.id, req.body?.text, { local: req.role === 'admin' });
  return { ...iptvView(req), results };
}));
router.put('/api/iptv/:id/backups/order', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) iptv.orderBackups(s.id, req.body?.ids);
}));
router.patch('/api/iptv/:id/backups/:bid', iptvAction(async (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) await iptv.updateBackup(s.id, req.params.bid, req.body || {}, { local: req.role === 'admin' });
}));
router.post('/api/iptv/:id/backups/:bid/test', iptvAction(async (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) await iptv.testBackup(s.id, req.params.bid);
}));
router.delete('/api/iptv/:id/backups/:bid', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) iptv.removeBackup(s.id, req.params.bid);
}));
// Source du serveur vers des profils : { profiles: [id], mode }.
router.post('/api/iptv/:id/assign', adminOnly, iptvAction((req) => {
  const r = iptv.assignToProfiles(req.params.id, req.body?.profiles, req.body?.mode);
  return { ...iptvView(req), ...r };
}));

// Icone d'une source dans l'interface : fichier envoye (corps binaire) ou adresse (JSON { url }).
router.put('/api/iptv/:id/image', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  if (Buffer.isBuffer(req.body)) libraryImages.storeFile(s, `iptv-${s.id}`, req.body);
  else libraryImages.storeUrl(s, req.body?.url);
}));
router.delete('/api/iptv/:id/image', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  libraryImages.dropFile(s.image);
  delete s.image;
  config.save();
}));

// Groupes d'une source.
router.get('/api/iptv/:id/groups', (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) res.json({ groups: iptvStore.groupsOf(s.id) });
});
router.patch('/api/iptv/:id/groups', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const keys = [].concat(req.body?.keys || req.body?.key || []).map(String);
  for (const k of keys) iptvStore.updateGroup(s.id, k, { name: req.body?.name, enabled: req.body?.enabled });
  return { groups: iptvStore.groupsOf(s.id) };
}));
router.put('/api/iptv/:id/groups/order', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  iptvStore.orderGroups(s.id, [].concat(req.body?.keys || []).map(String));
  return { groups: iptvStore.groupsOf(s.id) };
}));
router.post('/api/iptv/:id/groups', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const key = iptvStore.addGroup(s.id, req.body?.name);
  return { key, groups: iptvStore.groupsOf(s.id) };
}));
router.post('/api/iptv/:id/groups/remove', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const image = iptvStore.groupImage(s.id, String(req.body?.key || ''));
  iptvStore.removeGroup(s.id, String(req.body?.key || ''));
  libraryImages.dropFile(image);
  return { groups: iptvStore.groupsOf(s.id) };
}));

// Image d'un groupe (onglet Tags des apps Emby) : fichier envoye (corps binaire) ou adresse
// (JSON { url }) ; ?key= designe le groupe. DELETE la retire.
router.put('/api/iptv/:id/groups/image', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const key = String(req.query.key || '');
  if (!iptvStore.groupsOf(s.id).some((g) => g.key === key)) throw new Error('Groupe introuvable');
  const holder = { image: iptvStore.groupImage(s.id, key) };
  const hash = require('crypto').createHash('sha1').update(`${s.id}|${key}`).digest('hex').slice(0, 12);
  if (Buffer.isBuffer(req.body)) libraryImages.storeFile(holder, `iptvgroup-${hash}`, req.body);
  else libraryImages.storeUrl(holder, req.body?.url);
  iptvStore.setGroupImage(s.id, key, holder.image);
  return { groups: iptvStore.groupsOf(s.id) };
}));
router.delete('/api/iptv/:id/groups/image', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const key = String(req.query.key || '');
  libraryImages.dropFile(iptvStore.groupImage(s.id, key));
  iptvStore.setGroupImage(s.id, key, null);
  return { groups: iptvStore.groupsOf(s.id) };
}));

// Categories des films et des series d'une source (groupes VOD) : { movie: [...], series: [...] }.
router.get('/api/iptv/:id/vodgroups', (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const vod = require('./iptv/vod');
  res.json({ movie: vod.categoriesOf(s, 'movie'), series: vod.categoriesOf(s, 'series') });
});
// { kind: movie|series, keys: [nom], enabled }.
router.patch('/api/iptv/:id/vodgroups', iptvAction(async (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const vod = require('./iptv/vod');
  const kind = req.body?.kind === 'series' ? 'series' : 'movie';
  const keys = [].concat(req.body?.keys ?? req.body?.key ?? []).map(String);
  const hidden = vod.hiddenOf(s, kind);
  for (const k of keys) req.body?.enabled ? hidden.delete(k) : hidden.add(k);
  await iptv.update(s.id, { options: { [vod.EXCLUDED[kind]]: [...hidden] } }, { local: req.role === 'admin' });
  return { [kind]: vod.categoriesOf(s, kind) };
}));

// Chaines d'une source : pages de 100, filtres groupe / etat / recherche / replay.
router.get('/api/iptv/:id/channels', (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const q = req.query;
  const r = iptvStore.channelsOf(s.id, { group: q.group || undefined, state: q.state || undefined, search: q.search || undefined, epg: q.epg || undefined, archive: q.archive === 'true', start: Number(q.start) || 0, limit: Number(q.limit) || 100 });
  const epgMod = require('./iptv/epg');
  const hosts = guideHosts(s);
  res.json({
    total: r.total,
    items: r.items.map((c) => ({
      key: c.key,
      name: c.name,
      providerName: c.provider_name,
      logo: c.logo || null,
      number: c.number || '',
      group: c.group_key,
      groupName: c.group_name || '',
      enabled: !!c.enabled,
      groupEnabled: !!c.group_enabled,
      epgId: c.epg_id || '',
      guide: guideInfo(c, hosts),
      archiveDays: c.archive_days || 0,
      custom: { name: c.custom_name || '', logo: c.custom_logo || '', number: c.custom_number || '', group: c.custom_group || '', epg: c.custom_epg || '' },
      provider: { name: c.provider_name, logo: c.provider_logo || '', number: c.provider_number || '', group: c.provider_group, epg: c.provider_epg || '' }
    }))
  });
});
/** Hote de chaque guide d'une source (adresse masquee), pour dire d'ou viennent les programmes. */
function guideHosts(src) {
  const epgMod = require('./iptv/epg');
  return new Map(epgMod.guidesOf(src).map((g) => [g.id, epgMod.hostOf(g)]));
}
/** Chaine du guide associee : { id, host, now }, ou null. */
function guideInfo(c, hosts) {
  if (!c?.epg_channel) return null;
  return { id: c.epg_channel, host: hosts.get(c.epg_guide) || '', now: require('./iptv/epg').airing(c)?.title || null };
}
/**
 * Modifie des chaines : { keys } ou { match: { search, group } } (lot par mot-cle), patch
 * { enabled, name, logo, number, group, epg }. dryRun : seulement le nombre de chaines touchees.
 */
router.post('/api/iptv/:id/channels/update', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const b = req.body || {};
  const keys = Array.isArray(b.keys) ? b.keys.map(String) : b.match ? iptvStore.keysMatching(s.id, b.match) : [];
  if (b.dryRun) return { count: keys.length };
  const patch = b.patch || {};
  if (patch.group && !iptvStore.groupsOf(s.id).some((g) => g.key === patch.group)) throw new Error('Groupe introuvable');
  const count = iptvStore.updateChannels(s.id, keys, patch);
  // Guide associe a la main : association recalculee, programmes de la chaine telecharges.
  if (patch.epg !== undefined || patch.name !== undefined) {
    const before = iptvStore.counts(s.id).mapped;
    require('./iptv/epg').mapSource(s);
    if (patch.epg !== undefined || iptvStore.counts(s.id).mapped !== before) iptv.refreshGuides(s.id).catch(() => {});
  }
  // Une seule chaine (edition rapide) : ses valeurs a jour, guide associe compris.
  if (keys.length === 1) {
    const c = iptvStore.channelByKey(s.id, keys[0]);
    if (c) return { count, channel: { key: c.key, name: c.name, number: c.number || '', guide: guideInfo(c, guideHosts(s)) } };
  }
  return { count };
}));
// Guides : etat, nouveau telechargement, recherche d'une chaine du guide (association a la main).
router.get('/api/iptv/:id/guides', (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) res.json({ guides: require('./iptv/epg').describe(s), useProviderGuide: s.useProviderGuide !== false, counts: iptvStore.counts(s.id) });
});
router.post('/api/iptv/:id/guides/refresh', iptvAction(async (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) await iptv.refreshGuides(s.id);
}));
// Guide ajoute a la main ({ url }), retire ({ id }) ; guide du fournisseur ({ useProviderGuide }).
router.post('/api/iptv/:id/guides', iptvAction(async (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const url = String(req.body?.url || '').trim();
  await iptv.update(s.id, { epgUrls: [...(s.epgUrls || []), url] }, { local: req.role === 'admin' });
  return { guides: require('./iptv/epg').describe(s) };
}));
// Ordre de priorite des guides : { ids } (du prefere au secours).
router.put('/api/iptv/:id/guides/order', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  iptv.setGuideOrder(s.id, req.body?.ids);
  return { guides: require('./iptv/epg').describe(s), counts: iptvStore.counts(s.id) };
}));
router.post('/api/iptv/:id/guides/remove', iptvAction(async (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const epgMod = require('./iptv/epg');
  await iptv.update(s.id, { epgUrls: (s.epgUrls || []).filter((u) => epgMod.guideId(u) !== String(req.body?.id || '')) }, { local: req.role === 'admin' });
  return { guides: epgMod.describe(s) };
}));
router.get('/api/iptv/:id/guides/search', (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) res.json({ items: require('./iptv/epg').search(s, String(req.query.q || '')) });
});
router.put('/api/iptv/:id/channels/order', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  iptvStore.orderChannels(s.id, [].concat(req.body?.keys || []).map(String));
  return { ok: true };
}));

// ---- Mode "chaines regroupees" (src/iptv/merge.js) : ses propres groupes et chaines ----------
const iptvMerge = require('./iptv/merge');
const mkeysOf = (b) => [].concat(b?.mkeys ?? b?.mkey ?? []).map(String);

router.get('/api/iptv/:id/merged/groups', (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) res.json({ groups: iptvMerge.groupsOf(s.id) });
});
router.patch('/api/iptv/:id/merged/groups', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const keys = [].concat(req.body?.keys ?? req.body?.key ?? []).map(String);
  for (const k of keys) iptvMerge.updateGroup(s.id, k, { name: req.body?.name, enabled: req.body?.enabled });
  return { groups: iptvMerge.groupsOf(s.id) };
}));
router.put('/api/iptv/:id/merged/groups/order', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  iptvMerge.orderGroups(s.id, [].concat(req.body?.keys || []).map(String));
  return { groups: iptvMerge.groupsOf(s.id) };
}));
router.post('/api/iptv/:id/merged/groups', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const key = iptvMerge.addGroup(s.id, req.body?.name);
  return { key, groups: iptvMerge.groupsOf(s.id) };
}));
router.post('/api/iptv/:id/merged/groups/remove', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const key = String(req.body?.key || '');
  const image = iptvMerge.groupImage(s.id, key);
  iptvMerge.removeGroup(s.id, key);
  libraryImages.dropFile(image);
  return { groups: iptvMerge.groupsOf(s.id) };
}));
router.put('/api/iptv/:id/merged/groups/image', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const key = String(req.query.key || '');
  if (!iptvMerge.groupsOf(s.id).some((g) => g.key === key)) throw new Error('Groupe introuvable');
  const holder = { image: iptvMerge.groupImage(s.id, key) };
  const hash = require('crypto').createHash('sha1').update(`${s.id}|merged|${key}`).digest('hex').slice(0, 12);
  if (Buffer.isBuffer(req.body)) libraryImages.storeFile(holder, `iptvmgroup-${hash}`, req.body);
  else libraryImages.storeUrl(holder, req.body?.url);
  iptvMerge.setGroupImage(s.id, key, holder.image);
  return { groups: iptvMerge.groupsOf(s.id) };
}));
router.delete('/api/iptv/:id/merged/groups/image', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const key = String(req.query.key || '');
  libraryImages.dropFile(iptvMerge.groupImage(s.id, key));
  iptvMerge.setGroupImage(s.id, key, null);
  return { groups: iptvMerge.groupsOf(s.id) };
}));
// Chaines regroupees : pages de 100, filtres groupe / etat / recherche / kind (multi|single).
router.get('/api/iptv/:id/merged/channels', (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const q = req.query;
  const r = iptvMerge.channelsOf(s.id, { group: q.group || undefined, state: q.state || undefined, search: q.search || undefined, kind: q.kind || undefined, start: Number(q.start) || 0, limit: Number(q.limit) || 100 });
  res.json({ ...r, counts: iptvMerge.counts(s.id) });
});
// { mkeys, patch: { enabled, name, logo, number, group, epg } }.
router.post('/api/iptv/:id/merged/channels/update', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const mkeys = mkeysOf(req.body);
  const patch = req.body?.patch || {};
  const count = iptvMerge.updateChannels(s.id, mkeys, patch);
  if (patch.epg !== undefined) {
    require('./iptv/epg').mapSource(s);
    iptv.refreshGuides(s.id).catch(() => {});
  }
  return { count, channel: mkeys.length === 1 ? iptvMerge.adminChannelOf(s.id, mkeys[0]) : undefined };
}));
router.put('/api/iptv/:id/merged/channels/order', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  iptvMerge.orderChannels(s.id, mkeysOf(req.body));
  return { ok: true };
}));
// Associer des chaines en une : { mkeys, name }.
router.post('/api/iptv/:id/merged/associate', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const mkey = iptvMerge.associate(s.id, mkeysOf(req.body), req.body?.name);
  require('./iptv/relay').closeSource(s.id);
  return { mkey, channel: iptvMerge.adminChannelOf(s.id, mkey) };
}));
// Separer une variante : { key } (cle de la chaine du fournisseur).
router.post('/api/iptv/:id/merged/detach', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const mkey = iptvMerge.detach(s.id, String(req.body?.key || ''));
  return { mkey };
}));
// Remettre une chaine a la regle automatique : { mkey }.
router.post('/api/iptv/:id/merged/reset', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  iptvMerge.reset(s.id, String(req.body?.mkey || ''));
  return { ok: true };
}));
// Variantes d'une chaine : { mkey, order: [cles], off: { cle: true|false } }.
router.post('/api/iptv/:id/merged/variants', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  const mkey = String(req.body?.mkey || '');
  iptvMerge.setVariants(s.id, mkey, { order: req.body?.order, off: req.body?.off });
  return { channel: iptvMerge.adminChannelOf(s.id, mkey) };
}));
router.get('/api/iptv/:id/merged/suggestions', (req, res) => {
  const s = iptvSourceOr404(req, res);
  if (s) res.json({ items: iptvMerge.suggestions(s.id), lost: iptvMerge.lostOf(s.id) });
});
router.post('/api/iptv/:id/merged/suggestions/ignore', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  iptvMerge.ignoreSuggestion(s.id, mkeysOf(req.body));
  return { items: iptvMerge.suggestions(s.id) };
}));
router.post('/api/iptv/:id/merged/lost/clear', iptvAction((req, res) => {
  const s = iptvSourceOr404(req, res);
  if (!s) return;
  iptvMerge.clearLost(s.id);
  return { ok: true };
}));

// Sources d'un profil : activation, mode de lecture, retrait, ordre.
router.patch('/api/profiles/:id/iptv/:sid', iptvAction((req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  const s = iptv.byId(req.params.sid);
  // Un utilisateur retire une source du serveur de son profil, mais ne l'y ajoute pas.
  iptv.setForProfile(p, req.params.sid, { enabled: req.body?.enabled, mode: req.body?.mode, remove: req.body?.remove === true && (req.role === 'admin' || s?.owner === p.id || !s?.owner) });
}));
router.put('/api/profiles/:id/iptv/order', iptvAction((req, res) => {
  const p = profileOr404(req, res);
  if (p) iptv.orderForProfile(p, req.body?.ids);
}));

// ---- Enregistrements (TV en direct) --------------------------------------------------------------

router.get('/api/recordings', adminOnly, (req, res) => {
  const dvr = require('./iptv/dvr');
  const o = dvr.overview();
  const fs = require('fs');
  const s = config.get().settings;
  const name = (pid) => config.getProfile(pid)?.name || '?';
  const sizeOf = (t) => {
    try {
      return t.file ? fs.statSync(t.file).size : t.size || 0;
    } catch {
      return t.size || 0;
    }
  };
  const timers = o.timers.map((t) => {
    const ch = iptvStore.channel(t.chan);
    return { id: t.id, name: t.name, episode: t.episode, channel: ch?.name || '?', profile: name(t.profile), start: t.start, stop: t.stop, status: t.status, error: t.error, size: sizeOf(t), series: !!t.series_timer, file: !!t.file };
  });
  res.json({
    folder: o.folder,
    used: timers.reduce((n, t) => n + (t.size || 0), 0),
    settings: { recordingsPath: s.recordingsPath || '', recordingPrePadding: s.recordingPrePadding, recordingPostPadding: s.recordingPostPadding, recordingMaxConcurrent: s.recordingMaxConcurrent },
    timers,
    series: o.series.map((x) => ({ id: x.id, title: x.title, channel: x.any_channel ? null : iptvStore.channel(x.chan)?.name || '?', profile: name(x.profile) }))
  });
});
router.delete('/api/recordings/series/:id', adminOnly, (req, res) => {
  if (!require('./iptv/dvr').removeSeries(req.params.id)) return fail(res, 404, 'Série introuvable');
  res.json({ ok: true });
});
// Tous les enregistrements termines ou echoues (ce qui est programme ou en cours reste).
router.delete('/api/recordings', adminOnly, (req, res) => res.json(require('./iptv/dvr').removeAll()));
router.delete('/api/recordings/:id', adminOnly, (req, res) => {
  const dvr = require('./iptv/dvr');
  const t = dvr.timer(req.params.id);
  if (!t) return fail(res, 404, 'Enregistrement introuvable');
  if (t.status === 'scheduled') dvr.cancel(t.id);
  else if (!dvr.removeRecording(t.id)) return fail(res, 409, 'Fichier impossible à supprimer : un autre programme l’utilise.');
  res.json({ ok: true });
});

// ---- Appareils ---------------------------------------------------------------------------------

router.get('/api/devices', adminOnly, (req, res) => res.json(devicesOf()));

router.delete('/api/devices/:prefix', (req, res) => {
  const t = st.tokenList
    .all()
    .find((x) => x.token.startsWith(req.params.prefix) && (req.role === 'admin' || x.profile === req.sessionProfileId));
  if (t) st.tokenDel.run(t.token);
  res.json({ ok: !!t });
});

router.delete('/api/profiles/:id/devices', (req, res) => {
  const p = profileOr404(req, res);
  if (!p) return;
  st.tokenDelProfile.run(p.id);
  res.json(profileDetail(p));
});

router.post('/api/quickconnect', (req, res) => {
  // Un utilisateur approuve toujours pour son propre profil.
  const p = config.getProfile(req.role === 'admin' ? req.body?.profileId : req.sessionProfileId);
  if (!p) return fail(res, 404, 'Profil introuvable');
  if (p.disabled) return fail(res, 400, 'Ce profil est désactivé');
  if (!auth.qcAuthorize(req.body?.code, p.id)) return fail(res, 400, 'Code inconnu ou expiré');
  res.json({ ok: true });
});

// ---- Maintenance ----------------------------------------------------------------------------------

router.post('/api/maintenance/clear-cache', adminOnly, (req, res) => {
  cache.clear();
  res.json({ ok: true });
});

router.post('/api/maintenance/refresh-addons', adminOnly, async (req, res) => {
  await stremio.refreshManifests(null, true);
  const broken = config.get().addons.filter((l) => !l.manifest).length;
  res.json({ ok: true, broken });
});

router.post('/api/maintenance/reindex-tmdb', adminOnly, (req, res) => {
  if (!tmdb.enabled()) return fail(res, 400, 'Aucune clé TMDB configurée');
  tmdb.warm(true);
  res.json({ ok: true });
});

// ---- Sauvegardes ----------------------------------------------------------------------------------

router.get('/api/backups', adminOnly, (req, res) => {
  const s = config.get().settings;
  res.json({ backups: backup.list(), settings: { backupEnabled: s.backupEnabled !== false, backupHour: s.backupHour, backupRetention: s.backupRetention } });
});

router.post('/api/backups', adminOnly, async (req, res) => {
  try {
    res.json(await backup.create('manual'));
  } catch (e) {
    fail(res, 500, e.message);
  }
});

router.put('/api/backups/upload', adminOnly, (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, 'Fichier vide');
  const r = attempt(res, () => backup.importUpload(req.body));
  if (r) res.json(r);
});

router.get('/api/backups/:name/download', adminOnly, (req, res) => {
  const file = backup.file(req.params.name);
  if (!file) return fail(res, 404, 'Sauvegarde introuvable');
  res.download(file, req.params.name);
});

router.delete('/api/backups/:name', adminOnly, (req, res) => {
  if (!backup.remove(req.params.name)) return fail(res, 404, 'Sauvegarde introuvable');
  res.json({ ok: true });
});

// Restauration : preparee maintenant, appliquee au redemarrage (relance automatique sous
// Docker avec "restart: unless-stopped").
router.post('/api/backups/:name/restore', adminOnly, (req, res) => {
  if (!attempt(res, () => (backup.prepareRestore(req.params.name), true))) return;
  res.json({ ok: true, restarting: true });
  setTimeout(() => process.exit(0), 800);
});

router.use('/api', (req, res) => fail(res, 404, 'Route inconnue'));

module.exports = router;
