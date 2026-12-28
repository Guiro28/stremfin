// Serveur des apps Plex : un second serveur HTTP (port 32400 par defaut) qui parle l'API de
// Plex Media Server. Le catalogue, les fiches et la lecture sont ceux de Stremfin (voir
// library.js et playback.js de ce dossier, qui traduisent les fiches au format Plex).
const os = require('os');
const express = require('express');
const config = require('../config');
const activity = require('../activity');
const clientContext = require('../jellyfin/clientContext');
const auth = require('./auth');
const { send } = require('./encode');
const plextv = require('./plextv');

function log(...a) {
  console.log(new Date().toISOString(), '[plex]', ...a);
}

function plexCfg() {
  return config.get().plex;
}

function serverName() {
  return config.get().settings.serverName || 'Stremfin';
}

/** Attributs du serveur (racine et /media/providers), comme PMS. */
function serverAttrs(req) {
  const p = plexCfg();
  const claimed = !!p.serverToken;
  const hls = require('../transcode/hls').available();
  // TV en direct : les apps Plex (interface TV d'Android) exigent un serveur de conversion pour lire
  // une chaine, comme avec PMS. Le reconditionnement en HLS (sans rien convertir) suffit, et reste
  // permis meme conversion desactivee ; les films restent alors servis tels quels.
  const liveTv = require('./livetv').enabledFor(req?.profile);
  const liveHls = liveTv && require('../transcode/hls').available({ copyOnly: true });
  return {
    allowCameraUpload: false,
    allowChannelAccess: false,
    allowMediaDeletion: require('./dvr').canDelete(req?.profile),
    allowSharing: true,
    allowSync: false,
    allowTuners: require('./dvr').canRecord(req?.profile),
    apiVersion: '1.1.1',
    backgroundProcessing: false,
    certificate: false,
    companionProxy: false,
    countryCode: 'fra',
    diagnostics: '',
    eventStream: true,
    friendlyName: serverName(),
    hubSearch: true,
    itemClusters: false,
    // TV en direct (sources IPTV du profil) : 7 comme PMS avec un DVR.
    livetv: liveTv ? 7 : 0,
    machineIdentifier: p.machineId,
    mediaProviders: true,
    multiuser: true,
    musicAnalysis: 0,
    myPlex: claimed,
    myPlexMappingState: claimed ? 'mapped' : 'unknown',
    myPlexSigninState: claimed ? 'ok' : 'none',
    myPlexSubscription: false,
    myPlexUsername: p.ownerName || '',
    offlineTranscode: 0,
    ownerFeatures: claimed ? require('./auth').ownerFeatures().join(',') : '',
    platform: { win32: 'Windows', darwin: 'MacOSX', linux: 'Linux' }[process.platform] || 'Linux',
    platformVersion: os.release(),
    pluginHost: false,
    pushNotifications: false,
    readOnlyLibraries: true,
    streamingBrainABRVersion: 3,
    streamingBrainVersion: 2,
    sync: false,
    transcoderActiveVideoSessions: 0,
    transcoderAudio: hls,
    transcoderLyrics: false,
    transcoderPhoto: true,
    transcoderSubtitles: hls,
    transcoderVideo: hls || liveHls,
    transcoderVideoBitrates: '64,96,208,320,720,1500,2000,3000,4000,8000,10000,12000,20000',
    transcoderVideoQualities: '0,1,2,3,4,5,6,7,8,9,10,11,12',
    transcoderVideoResolutions: '128,128,160,240,320,480,768,720,720,1080,1080,1080,1080',
    updatedAt: Math.floor(Date.now() / 1000),
    updater: false,
    version: plextv.PMS_VERSION,
    voiceSearch: false
  };
}

const ROOT_DIRS = ['activities', 'butler', 'channels', 'clients', 'devices', 'diagnostics', 'hubs', 'library', 'livetv', 'media', 'player', 'playlists', 'playQueues', 'search', 'server', 'servers', 'statistics', 'system', 'transcode', 'updater'];

function build() {
  const app = express();
  app.use((req, res, next) => require('../logger').run(req, next));
  app.disable('x-powered-by');
  app.set('etag', false);
  app.set('trust proxy', 'loopback, uniquelocal');
  // Plex est sensible a la casse : /library et /Library sont des chemins differents.
  app.set('case sensitive routing', true);
  // Chemins Plex avec "/:/" (/:/timeline, /video/:/transcode...) : Express 5 y voit un parametre
  // sans nom. Le ":" est echappe dans toutes les routes declarees ici.
  const BS = String.fromCharCode(92);
  const esc = (p) => (typeof p === 'string' ? p.split('/:/').join(`/${BS}:/`) : Array.isArray(p) ? p.map(esc) : p);
  for (const m of ['get', 'post', 'put', 'delete', 'all']) {
    const orig = app[m].bind(app);
    app[m] = (path, ...handlers) => (handlers.length ? orig(esc(path), ...handlers) : orig(path));
  }

  // App web Plex (app.plex.tv) et apps de bureau : appels depuis une autre origine.
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] || '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, HEAD');
    res.setHeader('Access-Control-Expose-Headers', 'X-Plex-Protocol, Content-Range, Accept-Ranges');
    res.setHeader('X-Plex-Protocol', '1.0');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  // Journal des requetes (voir server.js) : niveau Debogage + "Requetes HTTP", ou LOG_REQUESTS=1.
  const logger = require('../logger');
  app.use((req, res, next) => {
    if (!logger.requestsEnabled()) return next();
    const t0 = Date.now();
    res.on('finish', () => {
      const who = String(req.headers['x-plex-product'] || req.query['X-Plex-Product'] || req.headers['user-agent'] || '').slice(0, 30);
      logger.write(res.statusCode >= 500 ? 'warn' : 'debug', 'plex-http', `${res.statusCode} ${req.method} ${plextv.redact(req.originalUrl)} ${Date.now() - t0}ms (${who})`);
    });
    next();
  });

  app.use(express.json({ limit: '2mb', strict: false }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(auth.attach);
  // Appareil et profil, pour compter les lectures en cours (voir activity.js).
  app.use((req, res, next) => clientContext.run({ emby: false, viewer: activity.plexViewer(req) }, next));

  // Publique : les apps verifient l'identite du serveur avant de s'y connecter.
  app.get('/identity', (req, res) => send(req, res, { size: 0, apiVersion: '1.1.1', claimed: !!plexCfg().serverToken, machineIdentifier: plexCfg().machineId, version: plextv.PMS_VERSION }));

  // Flux et segments : leur session suffit (identifiant impossible a deviner), les lecteurs
  // ne renvoient pas toujours le jeton.
  // Images des collections et des tuiles : les routes d'images y redirigent, sans jeton.
  require('../libraryImages').routes(app);
  require('./playback').publicRoutes(app);
  require('./livetv').publicRoutes(app);

  app.use(auth.required);

  app.get('/', (req, res) => send(req, res, { ...serverAttrs(req), Directory: ROOT_DIRS.map((d) => ({ count: 1, key: d, title: d })) }));
  // Jeton delegue (Cast, lecteurs externes) : celui de l'app elle-meme, qu'elle a deja.
  app.get('/security/token', (req, res) => send(req, res, { size: 0, token: req.plex.token }));
  app.get('/servers', (req, res) => {
    const p = plexCfg();
    send(req, res, {
      Server: [{ name: serverName(), host: req.hostname, address: req.hostname, port: p.port, machineIdentifier: p.machineId, version: plextv.PMS_VERSION }]
    });
  });
  app.get('/myplex/account', (req, res) => {
    const p = plexCfg();
    send(req, res, {
      size: 0,
      authToken: '',
      username: p.ownerName || '',
      mappingState: p.serverToken ? 'mapped' : 'unknown',
      mappingError: '',
      signInState: p.serverToken ? 'ok' : 'none',
      publicAddress: '',
      publicPort: 0,
      privateAddress: '',
      privatePort: p.port,
      subscriptionFeatures: '',
      subscriptionActive: false,
      subscriptionState: 'Unknown'
    });
  });
  app.get('/:/prefs', (req, res) =>
    send(req, res, {
      Setting: [
        { id: 'FriendlyName', label: 'Friendly name', summary: '', type: 'text', default: '', value: serverName(), hidden: false, advanced: false, group: 'general' },
        { id: 'allowMediaDeletion', label: 'Allow media deletion', summary: '', type: 'bool', default: 'true', value: String(require('./dvr').canDelete(req.profile)), hidden: false, advanced: false, group: 'library' },
        { id: 'MinutesAllowedPaused', label: 'Minutes allowed paused', summary: '', type: 'int', default: '0', value: '0', hidden: true, advanced: true, group: 'transcoder' }
      ]
    })
  );
  app.put('/:/prefs', (req, res) => res.status(200).end());
  // Compte de la personne connectee (Plex Web demande aussi /accounts/<son id>).
  const accountOf = (a) => ({ id: a.id, key: `/accounts/${a.id}`, name: a.title || a.username, defaultAudioLanguage: '', autoSelectAudio: true, defaultSubtitleLanguage: '', subtitleMode: 0, thumb: a.thumb || '' });
  app.get('/accounts', (req, res) => send(req, res, { identifier: 'com.plexapp.system.accounts', Account: [accountOf(req.account)] }));
  app.get('/accounts/:id', (req, res) => {
    const a = req.account;
    if (String(req.params.id) !== String(a.id)) return res.status(404).end();
    send(req, res, { identifier: 'com.plexapp.system.accounts', Account: [accountOf(a)] });
  });
  app.get('/system/agents', (req, res) =>
    send(req, res, {
      Agent: [
        { hasAttribution: false, hasPrefs: false, identifier: 'tv.plex.agents.movie', primary: true, name: 'Plex Movie' },
        { hasAttribution: false, hasPrefs: false, identifier: 'tv.plex.agents.series', primary: true, name: 'Plex Series' }
      ]
    })
  );
  app.get('/activities', (req, res) => send(req, res, { Activity: [] }));
  app.get('/butler', (req, res) => send(req, res, { ButlerTask: [] }));
  app.get('/clients', (req, res) => send(req, res, { Server: [] }));
  app.get('/devices', (req, res) => send(req, res, { identifier: 'com.plexapp.system.devices', Device: [] }));
  app.get('/updater/status', (req, res) => send(req, res, { canInstall: false, checkedAt: 0, downloadURL: '', status: 0 }));
  app.get(['/playlists', '/playlists/all'], (req, res) => send(req, res, { Metadata: [] }));
  app.get('/channels/all', (req, res) => send(req, res, { Directory: [] }));
  // Notifications en direct : les apps gardent la connexion ouverte (aucun evenement pour l'instant).
  app.get('/:/eventsource/notifications', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.write(': ok\n\n');
    const t = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => clearInterval(t));
  });

  require('./trailer').routes(app); // avant les routes des titres : ses numeros sont a part
  require('./dvr').routes(app); // avant les titres et le direct : il leur laisse ce qui n'est pas a lui
  require('./library').routes(app, { serverAttrs });
  require('./playback').routes(app);
  require('./livetv').routes(app);

  // Recherche de mise a jour (Plex Web, reglages) : jamais de mise a jour par Plex.
  app.put('/updater/check', (req, res) => res.status(200).end());
  // Notifications sans WebSocket (requete ordinaire) : le canal s'ouvre par une mise a niveau.
  app.get('/:/websockets/notifications', (req, res) => res.status(426).set('Upgrade', 'websocket').end());

  // Chemin inconnu : 404, note une fois dans le journal (pour savoir ce qui manque).
  const unknown = new Set();
  app.use((req, res) => {
    const k = `${req.method} ${req.path.replace(/\/\d+(?=\/|$)/g, '/{n}')}`;
    if (!unknown.has(k) && unknown.size < 500) {
      unknown.add(k);
      log(`route non prise en charge : ${k} (${String(req.headers['x-plex-product'] || req.query['X-Plex-Product'] || '?').slice(0, 30)})`);
    }
    res.status(404).type('text/html').send('<html><head><title>Not Found</title></head><body><h1>404 Not Found</h1></body></html>');
  });

  app.use((err, req, res, next) => {
    // Demande refusee par l'envoi d'un fichier (morceau hors du fichier : 416) : pas une erreur du serveur.
    if (err.status >= 400 && err.status < 500 && !res.headersSent) return res.status(err.status).end();
    log(`erreur ${req.method} ${req.path} : ${plextv.redact(err.stack || err.message)}`);
    if (!res.headersSent) res.status(500).end();
  });
  return app;
}

module.exports = { build, serverAttrs };
