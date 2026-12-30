// Bibliotheques "a la Ether" : peu de bibliotheques, chacune faite de groupes. Un groupe est une
// rangee et une collection dans Plex, une collection dans Jellyfin et Emby.
// - Films / Series : un groupe par catalogue actif du profil (TMDB, addons, IPTV), et ceux crees
//   par l'admin ou par le profil pour lui seul (collections.mainOf), dans l'ordre du profil.
// - Bibliotheques a theme du profil (src/collections.js), chacune de films ou de series
//   ("Streaming · Films") : ses groupes (Netflix, Disney+...).
// Le contenu d'une bibliotheque est l'union de ses groupes (addon virtuel stremfin://libraries,
// pagine et mis en cache par src/catalog.js). Les sagas TMDB peuvent s'ajouter aux collections de Films.
// Utilise par les apps Plex (src/plex/library.js) et Jellyfin / Emby (src/jellyfin).
// Ordre et masquage choisis dans les apps : cles "lib:<id>" dans catalogOrder et myMediaExcludes.
const crypto = require('crypto');
const ids = require('./ids');
const catalog = require('./catalog');
const layout = require('./layout');
const collections = require('./collections');
const tmdb = require('./tmdb');
const libraryImages = require('./libraryImages');
const config = require('./config');

const ADDON_URL = 'stremfin://libraries';
const PAGE = 50;
const TYPES = ['movie', 'series'];

const short = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 10);

/** Cle de la bibliotheque dans les reglages du profil (ordre, masquage). */
const keyOf = (lib) => `lib:${lib.id}`;

/** Reglages d'une bibliotheque dans le profil (nom, image, rangees), ranges avec ceux des catalogues. */
const settingsOf = (profile, key) => profile.catalogs?.[key] || {};

/** Cle des reglages d'un groupe cree dans Films ou Series (nom, actif), dans profile.catalogs. */
const groupKey = (folderId, type) => `grp:${folderId}:${type}`;

/** Groupes crees dans Films ou Series : [{ id, name, defaultName, view, folderId, colId, enabled }]. */
function mainGroups(profile, type) {
  const c = collections.mainOf(profile);
  if (!c) return [];
  const eff = layout.of(profile);
  return collections.typedFolders(c, type).map((f) => {
    const id = groupKey(f.id, type);
    const conf = settingsOf(eff, id);
    return { id, name: conf.name || f.title, defaultName: f.title, view: collections.folderView(c.id, f.id, type), folderId: f.id, colId: c.id, enabled: conf.enabled !== false };
  });
}

/**
 * Rangees d'une bibliotheque a theme, avec les reglages du profil : ordre, noms, masquees.
 * Les masquees sont gardees (hidden = true) pour l'admin.
 */
function themedRows(profile, key, folders, make) {
  const conf = settingsOf(profile, key).rows || {};
  const order = conf.order || [];
  const hidden = new Set(conf.hidden || []);
  const names = conf.names || {};
  const rank = (f) => {
    const i = order.indexOf(f.id);
    return i < 0 ? order.length : i;
  };
  return folders
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i)
    .map(({ f }) => ({ ...make(f), name: names[f.id] || f.title, defaultName: f.title, hidden: hidden.has(f.id) }));
}

/**
 * Bibliotheques du profil : [{ id, key, name, defaultName, type, image, main, colId, hidden, latest,
 * rows: [{ id, name, view, folderId }], sagas }]. Celles masquees dans les apps ("Mes medias") ont
 * hidden = true : a filtrer pour l'affichage. Les rangees masquees ne sont pas dans rows.
 */
function forProfile(profile) {
  return build(profile).map((l) => ({ ...l, rows: l.rows.filter((r) => !r.hidden) })).filter((l) => l.rows.length);
}

/** Comme forProfile, avec les rangees masquees (hidden = true) : pour l'admin. */
function forAdmin(profile) {
  return build(profile);
}

function build(profile) {
  const views = catalog.views(profile);
  const pos = catalog.positionOf(profile);
  const added = Object.fromEntries(TYPES.map((t) => [t, mainGroups(profile, t).filter((g) => g.enabled)]));
  // Reglages suivis : ceux du profil, ou l'organisation par defaut (layout.js).
  profile = layout.of(profile);
  const hidden = new Set(profile.myMediaExcludes || []);
  const out = [];
  for (const type of TYPES) {
    // Catalogues puis groupes crees par l'admin, ranges ensemble dans l'ordre du profil.
    const rows = [...views.filter((v) => v.type === type && !hidden.has(v.key)).map((v) => ({ id: v.key, name: v.name, view: v })), ...added[type]]
      .map((r, i) => ({ r, i, at: pos({ key: r.id }) }))
      .sort((a, b) => (a.at === b.at ? a.i - b.i : a.at - b.at))
      .map((x) => x.r);
    // Sagas TMDB : collections de Films, si le profil les affiche.
    const sagas = type === 'movie' && tmdb.enabled() ? views.find((v) => v.type === 'collection' && v.catId === 'tmdb-sagas' && !hidden.has(v.key)) || null : null;
    const id = type === 'movie' ? 'films' : 'series';
    if (rows.length) out.push({ id, defaultName: catalog.label(type), type, image: null, main: true, rows, sagas });
  }
  for (const v of views) {
    if (v.type !== 'nuviocol' || hidden.has(v.key)) continue;
    const c = collections.byId(String(v.catId).replace(/^col:/, ''));
    if (!c) continue;
    for (const type of c.type ? [c.type] : TYPES) {
      const id = collections.libIdOf(c, type);
      const rows = themedRows(profile, `lib:${id}`, collections.typedFolders(c, type), (f) => ({ id: f.id, view: collections.folderView(c.id, f.id, type), folderId: f.id }));
      if (rows.length) out.push({ id, defaultName: c.type ? v.name : `${v.name} · ${catalog.label(type)}`, type, image: collections.tileOf(c), main: false, colId: c.id, colName: v.name, rows });
    }
  }
  for (const l of out) {
    const conf = settingsOf(profile, keyOf(l));
    l.key = keyOf(l);
    l.name = conf.name || l.defaultName;
    // Image choisie pour le profil, sinon celle de la collection.
    l.image = conf.image || l.image;
    l.latest = !(profile.latestExcludes || []).includes(l.key);
  }
  // Ordre choisi dans les apps (sinon celui du calcul), puis masquage.
  const order = (profile.catalogOrder || []).filter((k) => String(k).startsWith('lib:'));
  const rank = (l) => {
    const i = order.indexOf(keyOf(l));
    return i < 0 ? order.length : i;
  };
  const sorted = out.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map((x) => x.l);
  for (const l of sorted) l.hidden = hidden.has(keyOf(l));
  return sorted;
}

// ---- TV en direct et Replay -------------------------------------------------------------
// Vues des sources IPTV, reglees comme les bibliotheques (cles "lib:livetv" et "lib:replay") :
// nom, image, masquage et place dans l'ordre (anciennes cles "livetv" / "replay" converties au
// chargement de la config).

const LIVE_IDS = ['livetv', 'replay'];

/**
 * TV en direct et Replay : [{ id, key, kind: 'live', defaultName, name, image, hidden, available }].
 * all : les deux, meme sans chaine ou sans replay (admin, organisation par defaut) ; sinon celles
 * que le profil a.
 */
function liveLibs(profile, { all = false } = {}) {
  const lt = require('./jellyfin/livetv');
  const eff = layout.of(profile);
  const hidden = new Set(eff.myMediaExcludes || []);
  const out = [];
  for (const id of LIVE_IDS) {
    const available = !profile.isDefault && (id === 'livetv' ? lt.hasChannels(profile) : lt.hasReplay(profile));
    if (!available && !all) continue;
    const key = `lib:${id}`;
    const conf = settingsOf(eff, key);
    const defaultName = id === 'livetv' ? lt.liveLabel() : lt.replayLabel();
    out.push({ id, key, kind: 'live', defaultName, name: conf.name || defaultName, image: conf.image || null, hidden: hidden.has(key), available });
  }
  return out;
}

/** Nom et image choisis pour TV en direct ou Replay (id "livetv" | "replay"). */
function liveConf(profile, id) {
  const conf = settingsOf(layout.of(profile), `lib:${id}`);
  return { name: conf.name || null, image: conf.image || null };
}

/**
 * Tout ce que les apps Jellyfin / Emby voient comme bibliotheques, dans l'ordre choisi :
 * [{ key, hidden, lib } | { key, hidden, live }]. TV en direct et Replay vont a la fin tant
 * qu'on ne les a pas placees.
 */
function appOrder(profile) {
  const order = (layout.of(profile).catalogOrder || []).filter((k) => String(k).startsWith('lib:'));
  const all = [...forProfile(profile).map((l) => ({ key: keyOf(l), hidden: l.hidden, lib: l })), ...liveLibs(profile).map((l) => ({ key: l.key, hidden: l.hidden, live: l }))];
  const rank = (x) => {
    const i = order.indexOf(x.key);
    return i < 0 ? order.length : i;
  };
  return all.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x) - rank(b.x) || a.i - b.i).map((y) => y.x);
}

/** Bibliotheques affichees (non masquees). */
function visible(profile) {
  return forProfile(profile).filter((l) => !l.hidden);
}

/** Identifiant (uuid) d'une bibliotheque, le meme pour les apps Plex et Jellyfin. */
function uuidOf(profile, lib) {
  // Image calculee a l'affichage (imageOf) : elle peut changer ou etre retiree dans l'admin.
  return ids.register(`lib|${profile.id}|${lib.id}`, 'library', { profileId: profile.id, libId: lib.id, type: lib.type, name: lib.name });
}

/** Bibliotheque d'un identifiant (entree "library"), pour ce profil. */
function fromEntry(profile, entry) {
  if (!entry || entry.kind !== 'library' || entry.data.profileId !== profile.id) return null;
  return byId(profile, entry.data.libId);
}

/** Bibliotheque d'un profil par sa cle de reglage ("lib:<id>"), rangees masquees comprises. */
function byKey(profile, key) {
  return forAdmin(profile).find((l) => l.key === key) || null;
}

/** Listes des rangees de toutes les bibliotheques (prechauffage). */
function rowViews(profile) {
  return forProfile(profile).flatMap((l) => l.rows.map((r) => r.view));
}

function byId(profile, libId) {
  return forProfile(profile).find((l) => l.id === libId) || null;
}

/** Liste paginee de toute la bibliotheque (union de ses rangees). */
function libraryView(profile, lib) {
  return {
    key: `lib|${profile.id}|${lib.id}|${short(lib.rows.map((r) => r.view.key).join('\n'))}`,
    addonUrl: ADDON_URL,
    type: lib.type,
    catId: `lib:${profile.id}:${lib.id}`,
    hasSkip: true,
    image: lib.image
  };
}

/** Point d'entree de l'addon virtuel (appele par stremio.catalog). */
async function libCatalog(type, id, extra = {}) {
  const rest = String(id).replace(/^lib:/, '');
  const i = rest.indexOf(':');
  // Organisation par defaut : son profil virtuel (sources de tous les profils), pas un vrai profil.
  const pid = rest.slice(0, i);
  const layout = require('./layout');
  const profile = pid === layout.DEFAULT_ID ? layout.defaultProfile() : require('./config').getProfile(pid);
  const lib = profile && byId(profile, rest.slice(i + 1));
  if (!lib) return { metas: [] };
  const max = Math.max(2000, require('./config').get().settings.catalogMaxItems || 0);
  return catalog.mergeViews(lib.rows.map((r) => r.view), Number(extra.skip) || 0, { pageSize: PAGE, max });
}

/** Identifiant (uuid) d'une rangee, vue comme une collection par les apps. */
function rowUuid(profile, lib, row, data = {}) {
  return ids.register(`libcol|${profile.id}|${lib.id}|${row.id}`, 'libcol', { profileId: profile.id, libId: lib.id, rowId: row.id, type: lib.type, name: row.name, ...data });
}

/** Liste d'une rangee (entree "libcol" des identifiants). */
function rowView(profile, entry) {
  const lib = byId(profile, entry.data.libId);
  return lib?.rows.find((r) => r.id === entry.data.rowId)?.view || null;
}

/** Images des groupes d'un theme (par groupe), gardees 10 min tant qu'aucun reglage ne change. */
const folderImages = new Map();
async function imagesOf(colId) {
  const hit = folderImages.get(colId);
  const c = collections.byId(colId);
  if (hit && hit.rev === config.revision() && Date.now() - hit.at < 600e3) return hit.map;
  const metas = c ? await collections.folderMetas(c).catch(() => []) : [];
  const map = new Map(metas.map((m) => [m.folderId, m]));
  folderImages.set(colId, { at: Date.now(), rev: config.revision(), map });
  return map;
}

/**
 * Images d'un groupe, vu comme une collection. Groupe fait de listes : les siennes. Catalogue
 * (Films, Series) : celle choisie dans l'admin, sinon celle generee (jaquettes et nom), sinon le
 * fond de son premier titre en attendant.
 */
async function rowImages(profile, lib, row) {
  if (row.folderId) {
    const img = (await imagesOf(row.colId || lib.colId)).get(row.folderId) || {};
    return { poster: img.poster || undefined, background: img.background || img.poster || undefined, logo: img.logo || undefined, shape: img.shape || undefined };
  }
  let image = libraryImages.custom(profile, row.view.key) || libraryImages.autoImage(profile, row.view);
  if (!image) {
    const first = await Promise.race([catalog.slice(row.view, 0, 1).then((r) => r.metas[0]), new Promise((r) => setTimeout(r, 5000).unref())]).catch(() => null);
    image = first?.background || first?.poster;
  }
  return { poster: image || undefined, background: image || undefined, shape: 'LANDSCAPE' };
}

/**
 * Collections d'une bibliotheque : ses groupes, puis les sagas TMDB (Films, si le profil les
 * affiche). Renvoie { items: [{ uuid, name, type, poster, background, count, saga }], total }.
 */
async function collectionsOf(profile, lib, { start = 0, limit = PAGE } = {}) {
  const folders = await Promise.all(
    lib.rows.map(async (r) => {
      const data = await rowImages(profile, lib, r);
      return { uuid: rowUuid(profile, lib, r, data), name: r.name, type: lib.type, ...data, count: catalog.knownCount(r.view), saga: false };
    })
  );
  const end = start + limit;
  const items = folders.slice(start, end);
  let total = folders.length;
  if (lib.sagas) {
    const from = Math.max(0, start - folders.length);
    const want = Math.max(0, end - Math.max(start, folders.length));
    const r = await catalog.slice(lib.sagas, from, want || 1).catch(() => ({ metas: [], total: 0 }));
    const entries = require('./jellyfin/library').registerMetas(want ? r.metas : []);
    for (const e of entries) items.push({ uuid: e.uuid, name: e.data.name, type: 'movie', poster: e.data.poster, background: e.data.background, count: undefined, saga: true });
    total += r.total || 0;
  }
  return { items, total };
}

module.exports = { ADDON_URL, LIVE_IDS, groupKey, mainGroups, liveLibs, liveConf, appOrder, keyOf, forProfile, forAdmin, byKey, visible, uuidOf, fromEntry, rowViews, byId, libraryView, catalog: libCatalog, rowUuid, rowView, collectionsOf };
