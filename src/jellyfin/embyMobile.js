// App Emby pour telephone (Android, iOS) et client web d'Emby : la meme interface web, qui demande
// des routes et des champs que l'app Android TV n'utilise pas. Rien ici ne concerne les apps Jellyfin.
const express = require('express');
const ids = require('../ids');
const cache = require('../cache');
const jfHome = require('../jfHome');
const dto = require('./dto');
const library = require('./library');
const livetv = require('./livetv');
const playback = require('./playback');

const lower = (q) => Object.fromEntries(Object.entries(q || {}).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v.join(',') : String(v)]));
const empty = (req, res) => res.json([]);

// Cette interface met ses informations et son jeton dans l'adresse, pas dans des en-tetes.
const isWebApp = (req) => !!req.query['X-Emby-Token'];

// Reglages d'affichage de l'app (vue, tri...), par profil.
const TTL = 10 * 365 * 864e5;
const keyOf = (req) => `usersettings|${req.profile.id}`;
const saved = (req) => cache.peek(keyOf(req))?.v || {};
const strings = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== null && typeof v !== 'object').map(([k, v]) => [k, String(v)]));

// Emby efface avec "POST .../Delete" la ou Jellyfin envoie "DELETE ...".
const ERASE = /^\/(Users\/[^/]+\/(PlayedItems|FavoriteItems)\/[^/]+|Users\/[^/]+\/Items\/[^/]+\/Rating|LiveTv\/(Timers|SeriesTimers)\/[^/]+|Videos\/ActiveEncodings)\/Delete\/?(?=\?|$)/i;

// Onglets d'une bibliotheque (Subviews) : sans eux, la page des films de l'app plante.
const TABS = { movies: ['movies', 'genres', 'folders'], tvshows: ['series', 'genres', 'folders'], boxsets: ['folders'], folders: ['folders'] };
const ALL_TABS = ['movies', 'series', 'genres', 'folders'];

/** Accueil reorganise dans l'app : garde pour le profil, comme depuis les autres apps. */
function saveHome(req, changes) {
  if (!Object.keys(changes).some((k) => /^homesection\d$/.test(k))) return;
  // L'app peut n'envoyer que les lignes changees : les autres gardent leur place.
  const now = jfHome.sectionsOf(req.profile) || ['smalllibrarytiles', 'resume', 'nextup', 'latestmedia'];
  const sections = Array.from({ length: 10 }, (_, i) => changes[`homesection${i}`] || now[i] || 'none');
  while (sections.length && sections[sections.length - 1] === 'none') sections.pop();
  if (jfHome.fromApp(req.profile, sections)) console.log(`[api] Accueil Emby : ${req.profile.name} a son propre accueil (change dans l'app)`);
}

/** Routes des apps Emby, apres l'authentification. isEmby : (req) => app Emby ou non. */
function routes(isEmby) {
  const router = express.Router();
  // Apps Jellyfin : rien ne change.
  router.use((req, res, next) => (isEmby(req) ? next() : next('router')));

  router.use((req, res, next) => {
    if (req.method === 'POST' && ERASE.test(req.url)) {
      req.method = 'DELETE';
      req.url = req.url.replace(/\/Delete\/?(?=\?|$)/i, '');
    }
    next();
  });

  router.get(['/Users/:u/Items/:id', '/Items/:id'], (req, res, next) => {
    const send = res.json.bind(res);
    res.json = (o) => {
      if (o && !o.Subviews && (o.Type === 'CollectionFolder' || o.Type === 'UserView') && o.CollectionType !== 'livetv') {
        // "Genres" : seulement si les catalogues de la bibliotheque en donnent.
        const genres = !!library.viewByUuid(req.profile, o.Id)?.genres?.length;
        o = { ...o, Subviews: (TABS[o.CollectionType] || ALL_TABS).filter((x) => x !== 'genres' || genres) };
      }
      return send(o);
    };
    next();
  });

  // Choix de la version : l'app ne lit pas les versions de la fiche, elle les attend dans la
  // reponse de PlaybackInfo (IsPlayback=false, sans version demandee). Celle par defaut en tete.
  router.all('/Items/:id/PlaybackInfo', (req, res, next) => {
    const q = lower(req.query);
    const kind = ids.get(req.params.id)?.kind;
    if (!isWebApp(req) || q.isplayback !== 'false' || q.mediasourceid || req.body?.MediaSourceId || !['movie', 'episode'].includes(kind)) return next();
    const send = res.json.bind(res);
    res.json = (o) => {
      const first = o?.MediaSources?.[0];
      if (!first || o.MediaSources.length > 1) return send(o);
      playback
        .versionSources(req.profile, ids.norm(req.params.id))
        .then((list) => {
          // La meme release que celle par defaut n'est pas proposee deux fois.
          const others = list.filter((v) => v.Id !== first.Id && v.Name !== first.Name);
          if (list.length > 1) o.MediaSources.push(...dto.completePlayback({ MediaSources: others }).MediaSources);
        })
        .catch(() => {})
        .finally(() => send(o));
      return res;
    };
    next();
  });

  // Appareil sur le reseau local ou non : a distance, l'app se limite d'elle-meme a environ 7 Mb/s.
  // req.ip tient compte du reverse proxy (trust proxy).
  router.get('/System/Endpoint', (req, res) => {
    const ip = String(req.ip || '').replace(/^::ffff:/i, '');
    const local = /^(127\.|::1$)/.test(ip);
    const lan = local || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|f[cd][0-9a-f]{2}:|fe80:)/i.test(ip);
    res.json({ IsLocal: local, IsInNetwork: lan });
  });

  // Reglages de l'utilisateur : un objet a plat (Emby 4.9 et plus).
  router.get('/UserSettings/:u', (req, res) => {
    const out = { ...saved(req) };
    const sections = jfHome.sectionsOf(req.profile);
    if (Array.isArray(sections)) for (let i = 0; i < 10; i++) out[`homesection${i}`] = sections[i] || 'none';
    res.json(out);
  });
  router.post('/UserSettings/:u', (req, res) => {
    const all = strings(req.body);
    cache.put(keyOf(req), all, TTL);
    saveHome(req, all);
    res.status(204).end();
  });
  router.post('/UserSettings/:u/Partial', (req, res) => {
    const changes = strings(req.body);
    const all = { ...saved(req), ...changes };
    // null = reglage retire.
    for (const [k, v] of Object.entries(req.body || {})) if (v === null) delete all[k];
    cache.put(keyOf(req), all, TTL);
    saveHome(req, changes);
    res.status(204).end();
  });
  // La route de Stremfin n'applique deja que les champs recus.
  router.post('/Users/:u/Configuration/Partial', (req, res, next) => {
    req.url = req.url.replace(/\/Partial\/?(?=\?|$)/i, '');
    next();
  });

  // "Retirer de Reprendre" : comme dans Plex, la position revient a zero.
  router.post('/Users/:u/Items/:id/HideFromResume', (req, res) => {
    if (lower(req.query).hide === 'false') return res.status(204).end();
    const d = playback.updateUserData(req.profile, req.params.id, { PlaybackPositionTicks: 0 });
    d ? res.json(d) : res.status(404).end();
  });

  // Bons formats, sans contenu. Lettres (A-Z) : les bibliotheques suivent l'ordre des catalogues.
  router.get(['/Items/Prefixes', '/Artists/Prefixes', '/Features', '/Items/:id/Images'], empty);
  router.get('/Items/:id/DeleteInfo', (req, res) => res.json({ Paths: [] }));

  // Accueil de la TV en direct : l'app cherche les programmes (films, sport, enfants...) dans /Items.
  router.get(['/Users/:u/Items', '/Items'], (req, res, next) => {
    const q = lower(req.query);
    if (String(q.includeitemtypes).toLowerCase() !== 'program' || q.ids) return next();
    // "Nouveautes" : le guide ne dit pas si un episode est inedit.
    if (q.isneworpremiere === 'true') return res.json(dto.queryResult([]));
    const { startindex, limit: max, ...rest } = q;
    const start = Number(startindex) || 0;
    const limit = Number(max) || 50;
    if (!rest.maxstartdate) rest.maxstartdate = new Date(Date.now() + 12 * 36e5).toISOString();
    let items = livetv.programsList(req.profile, rest).items;
    // Une seule fois par titre, la prochaine diffusion.
    if (q.groupprogramsbyseries === 'true') items = [...Map.groupBy(items, (i) => i.Name).values()].map((l) => l[0]);
    res.json(dto.queryResult(items.slice(start, start + limit), items.length, start));
  });

  // TV en direct : dossier, et guide par chaine.
  router.get('/LiveTv/Folder', (req, res) => (livetv.hasChannels(req.profile) ? res.json(livetv.viewDto(req.profile)) : res.status(404).end()));
  router.get('/LiveTv/EPG', (req, res) => {
    const q = lower(req.query);
    const start = Number(q.startindex) || 0;
    const wanted = String(q.channelids || '').split(',').map(ids.norm).filter(Boolean);
    const page = wanted.length ? {} : { start, limit: Math.min(200, Number(q.limit) || 200) };
    const out = livetv.channelsOf(req.profile, { ...page, favorites: q.isfavorite === 'true' ? true : undefined, groups: livetv.groupsFromQuery(req.profile, q), search: q.searchterm, current: false });
    const channels = wanted.length ? out.items.filter((c) => wanted.includes(ids.norm(c.Id))) : out.items;
    const total = wanted.length ? channels.length : out.total;
    // Limit=0 : l'app ne veut que le nombre de chaines.
    if (q.limit === '0' || !channels.length) return res.json(dto.queryResult([], total, start));
    const { startindex, limit, ...bounds } = q;
    const programs = livetv.programsList(req.profile, { ...bounds, channelids: channels.map((c) => c.Id).join(',') }).items;
    const byChannel = Map.groupBy(programs, (p) => ids.norm(p.ChannelId));
    res.json(dto.queryResult(channels.map((c) => ({ Channel: c, Programs: byChannel.get(ids.norm(c.Id)) || [] })), total, start));
  });
  return router;
}

/**
 * Pages lues avant la connexion. L'app lit /emby/web/manifest.json (server.js), index.html et
 * strings/en-US.json, et refuse le serveur ("doit etre mis a jour") si elle y trouve le nom de
 * Jellyfin, donc la page de son client web. Page neutre, sous /emby seulement.
 */
function pages(app) {
  app.get(['/web/', '/web/index.html'], (req, res, next) => {
    if (!req.embyPrefix) return next();
    res.type('html').send('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Stremfin</title></head><body><p>Serveur Stremfin. <a href="/">Ouvrir</a></p></body></html>');
  });
  app.get('/web/strings/:file', (req, res, next) => (req.embyPrefix ? res.json({}) : next()));
}

module.exports = { routes, pages };
