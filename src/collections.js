// Bibliotheque de collections : ajoutees a partir d'un fichier .json (format des collections
// Nuvio / Xperience, envoye ou lu a une adresse) et des addons qu'il cite, gardees une fois au
// niveau du serveur, puis attribuees aux profils. Pour les apps, chaque collection est une
// bibliotheque, ses dossiers des sous-dossiers, et chaque source d'un dossier (catalogue d'addon,
// decouverte TMDB, liste Trakt) un dossier de plus ; un dossier a une seule source montre
// directement ses titres.
// Le tout passe par un addon virtuel : pagination, anticipation et prechauffage de
// src/catalog.js s'appliquent sans changement.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const cache = require('./cache');
const { getJson } = require('./http');
const libraryImages = require('./libraryImages');

const ADDON_URL = 'stremfin://collections';
const PAGE = 50;
// Titres lus par source au plus : le plafond des catalogues (reglage), 2000 au moins.
const maxItems = () => Math.max(2000, config.get().settings.catalogMaxItems || 0);
const REFRESH_EVERY = 6 * 3600e3;
const HOUR = 3600e3;

function log(...args) {
  console.log(new Date().toISOString(), '[collections]', ...args);
}

// ---- Bibliotheque ----------------------------------------------------------------------------

function all() {
  return config.get().collections;
}

function byId(id) {
  return all().find((c) => c.id === id) || null;
}

/** Collection deja dans la bibliotheque (meme id dans le .json). */
function byRawId(rawId) {
  return all().find((c) => String(c.data?.id) === String(rawId)) || null;
}

/** Id Stremfin d'une nouvelle collection (sans separateurs de cle). */
function newId(rawId) {
  const base = String(rawId).replace(/[^\w-]/g, '').slice(0, 60) || crypto.randomBytes(6).toString('hex');
  let id = base;
  for (let n = 2; byId(id); n++) id = `${base}-${n}`;
  return id;
}

function revOf(data) {
  return crypto.createHash('sha1').update(JSON.stringify(data)).digest('hex').slice(0, 8);
}

/** Adresse sans son chemin (qui peut contenir un jeton) : pour l'interface et le journal. */
const hostOf = (u) => String(u || '').replace(/^(https?:\/\/[^/]+).*/, '$1/…');

/** Collections d'un .json : tableau, ou { collections: [...] }. */
function parseCollections(json) {
  let j = json;
  if (typeof j === 'string') {
    try {
      j = JSON.parse(j);
    } catch {
      throw new Error('Fichier .json illisible');
    }
  }
  const list = Array.isArray(j) ? j : Array.isArray(j?.collections) ? j.collections : null;
  if (!list) throw new Error("Ce n'est pas un fichier de collections");
  const out = list.filter((c) => c && c.id && Array.isArray(c.folders));
  if (!out.length) throw new Error('Aucune collection dans ce fichier');
  return out;
}

// Collections fournies avec Stremfin (Streaming, Kids, Genres) : listes TMDB, sans addon.
const BUILTIN = path.join(__dirname, '..', 'assets', 'collections');

/** Fichier image des collections fournies (/stremfin/collections/<nom>), ou null. */
function builtinImage(name) {
  const f = path.join(BUILTIN, 'img', path.basename(String(name)));
  return /\.(webp|jpg|gif)$/.test(f) && fs.existsSync(f) ? f : null;
}

/** Collections lues dans le fichier envoye (json), a l'adresse du .json (jsonUrl), ou fournies (builtin). */
async function readCollections({ json, jsonUrl, builtin }) {
  if (builtin) {
    if (!require('./tmdb').enabled()) throw new Error('Ajoute d’abord ta clé TMDB (Réglages → Métadonnées)');
    return parseCollections(fs.readFileSync(path.join(BUILTIN, 'stremfin.json'), 'utf8'));
  }
  if (jsonUrl) {
    if (!safeUrl(jsonUrl)) throw new Error('Adresse du .json invalide');
    let j;
    try {
      j = await getJson(jsonUrl, { upstream: config.get().settings.upstream, timeout: 20000 });
    } catch (e) {
      throw new Error(`.json injoignable : ${e.message}`);
    }
    return parseCollections(j);
  }
  if (json === undefined || json === null || json === '') throw new Error('Envoie un fichier .json ou donne son adresse');
  return parseCollections(json);
}

/** Adresses d'addons donnees dans l'interface (une par ligne), au format manifest.json. */
function addonList(urls) {
  const list = (Array.isArray(urls) ? urls : String(urls || '').split(/\s+/)).map((u) => String(u).trim()).filter(Boolean);
  return [...new Set(list)].map((u) => {
    try {
      return config.normalizeManifestUrl(u);
    } catch {
      throw new Error(`Adresse d'addon invalide : ${hostOf(u)}`);
    }
  });
}

/**
 * Addons cites par des collections (les sources ne donnent souvent que leur id) : cherches
 * parmi les adresses donnees, puis les addons deja connus (collections deja ajoutees, profils).
 * Renvoie { addons: { addonId: { url, name, catalogs } }, missing: [ids], errors: [messages] }.
 */
async function resolveAddons(addonUrls, raws) {
  const wanted = new Set();
  for (const raw of raws) {
    for (const f of raw.folders || []) {
      for (const src of f.sources || []) if ((src.provider || 'addon') === 'addon' && src.addonId && !safeUrl(src.addonBaseUrl)) wanted.add(src.addonId);
    }
  }
  const candidates = [...addonUrls];
  for (const c of all()) for (const [id, a] of Object.entries(c.addons || {})) if (wanted.has(id)) candidates.push(a.url);
  for (const p of config.get().profiles) for (const a of p.addons) if (wanted.has(a.manifest?.id)) candidates.push(a.url);
  const addons = {};
  const errors = [];
  await Promise.all(
    [...new Set(candidates)].map(async (url) => {
      try {
        const m = await getJson(url, { upstream: config.get().settings.upstream, timeout: 15000 });
        if (m?.id && wanted.has(m.id) && !addons[m.id]) {
          addons[m.id] = { url, name: String(m.name || m.id), catalogs: Object.fromEntries((m.catalogs || []).map((k) => [`${k.type}|${k.id}`, String(k.name || k.id)])) };
        }
      } catch (e) {
        if (addonUrls.includes(url)) errors.push(`Addon injoignable : ${hostOf(url)} (${e.message})`);
        log(`manifest KO ${hostOf(url)} : ${e.message}`);
      }
    })
  );
  return { addons, missing: [...wanted].filter((id) => !addons[id]), errors };
}

/**
 * Collection remplacee par celle de Stremfin : une image choisie qui venait de l'ancien .json
 * (couverture ou GIF d'un dossier) devient la meme image, servie par Stremfin.
 */
function keepChosenImages(c, raw) {
  const fields = ['coverImageUrl', 'heroBackdropUrl', 'focusGifUrl', 'titleLogoUrl'];
  const urls = new Map();
  for (const f of c.data.folders || []) {
    const next = raw.folders.find((x) => String(x.id) === String(f.id));
    for (const k of fields) if (next?.[k] && safeUrl(f[k])) urls.set(f[k], next[k]);
  }
  for (const h of [c, ...Object.values(c.images || {})]) if (urls.has(h.image)) h.image = urls.get(h.image);
}

/** Ajoute ou met a jour une collection ; origin = { json: adresse du .json ou null, addonUrls } ou { builtin: true }. */
function store(raw, addons, origin) {
  const now = Date.now();
  let c = byRawId(raw.id);
  if (c && origin.builtin) keepChosenImages(c, raw);
  if (!c) {
    c = { id: newId(raw.id), importedAt: now };
    all().push(c);
  }
  // Seulement les addons de cette collection (une adresse deja connue reste si l'addon ne repond pas).
  const used = {};
  for (const f of raw.folders || []) {
    for (const src of f.sources || []) {
      const a = addons[src.addonId] || c.addons?.[src.addonId];
      if (!src.addonId || !a) continue;
      // Noms des seuls catalogues utilises (pour l'interface).
      const key = `${src.type}|${src.catalogId}`;
      used[src.addonId] ??= { url: a.url, name: a.name, catalogs: {} };
      if (a.catalogs?.[key]) used[src.addonId].catalogs[key] = a.catalogs[key];
    }
  }
  Object.assign(c, { title: String(raw.title || raw.name || 'Collection'), origin, data: raw, addons: used, rev: revOf({ raw, used }), updatedAt: now, missing: false });
  // Anciennes collections importees d'un compte Nuvio.
  delete c.nuvioProfile;
  delete c.nuvioProfileName;
  return c;
}

/** Apercu d'un .json avant l'ajout : ses collections et les addons manquants. */
async function preview(input) {
  const raws = await readCollections(input);
  const r = await resolveAddons(addonList(input.addonUrls), raws);
  return {
    collections: raws.map((raw) => ({
      rawId: String(raw.id),
      title: String(raw.title || raw.name || 'Collection'),
      folders: raw.folders.length,
      sources: raw.folders.reduce((n, f) => n + (f.sources?.length || 0), 0),
      backdrop: imageOf({ data: raw }) || safeUrl(raw.folders[0]?.coverImageUrl),
      imported: !!byRawId(raw.id),
      // Deja la version fournie avec Stremfin (et non la meme collection venue d'un .json).
      builtin: !!byRawId(raw.id)?.origin?.builtin
    })),
    addons: Object.values(r.addons).map((a) => a.name),
    missing: r.missing,
    errors: r.errors
  };
}

/** Ajoute (ou met a jour) les collections choisies d'un .json. Renvoie leurs ids. */
async function importFrom(input, rawIds) {
  const wanted = new Set((rawIds || []).map(String));
  const raws = (await readCollections(input)).filter((raw) => wanted.has(String(raw.id)));
  if (!raws.length) throw new Error('Aucune collection choisie');
  const addonUrls = addonList(input.addonUrls);
  const { addons } = await resolveAddons(addonUrls, raws);
  const origin = input.builtin ? { builtin: true } : { json: input.jsonUrl ? String(input.jsonUrl) : null, addonUrls };
  const added = raws.map((raw) => store(raw, addons, origin).id);
  config.save();
  log(`${added.length} collection(s) ajoutee(s) depuis ${origin.builtin ? 'Stremfin' : origin.json ? hostOf(origin.json) : 'un fichier .json'}`);
  return added;
}

/**
 * Met a jour les collections venues d'une adresse de .json (relue) ; celles qui n'y sont plus
 * restent, marquees. Les collections venues d'un fichier se mettent a jour en le renvoyant.
 * Celles fournies avec Stremfin suivent sa version.
 */
async function refresh() {
  let updated = 0;
  let missing = 0;
  const errors = [];
  if (all().some((c) => c.origin?.builtin) && require('./tmdb').enabled()) {
    for (const raw of await readCollections({ builtin: true })) {
      const c = byRawId(raw.id);
      if (!c?.origin?.builtin || revOf({ raw, used: {} }) === c.rev) continue;
      store(raw, {}, c.origin);
      updated++;
    }
  }
  const groups = new Map();
  for (const c of all()) {
    if (!c.origin?.json) continue;
    if (!groups.has(c.origin.json)) groups.set(c.origin.json, []);
    groups.get(c.origin.json).push(c);
  }
  for (const [jsonUrl, list] of groups) {
    try {
      const raws = await readCollections({ jsonUrl });
      const addonUrls = [...new Set(list.flatMap((c) => c.origin.addonUrls || []))];
      const { addons } = await resolveAddons(addonUrls, raws);
      const found = new Map(raws.map((raw) => [String(raw.id), raw]));
      for (const c of list) {
        const raw = found.get(String(c.data.id));
        if (raw) {
          const rev = c.rev;
          if (store(raw, addons, c.origin).rev !== rev) updated++;
        } else if (!c.missing) {
          c.missing = true;
          missing++;
        }
      }
    } catch (e) {
      errors.push(`${hostOf(jsonUrl)} : ${e.message}`);
      log(`mise a jour KO ${hostOf(jsonUrl)} : ${e.message}`);
    }
  }
  config.save();
  if (groups.size) log(`mise a jour : ${updated} modifiee(s), ${missing} disparue(s)`);
  return { updated, missing, errors };
}

// ---- Collections creees dans l'admin -------------------------------------------------------------

const MAX_FOLDERS = 60;
const MAX_LISTS = 40;

/**
 * Cree (id null) ou modifie une collection faite dans l'admin : { title, folders: [{ id?, title,
 * lists: [{ from: "dossier:n" (liste deja presente) ou source, title }] }] }, dans l'ordre voulu.
 * Les images choisies suivent leur dossier ou leur liste. owner : profil qui la cree pour lui seul.
 */
function saveManual(id, body, owner = null) {
  const { cleanSource } = require('./tmdbLinks');
  const c = id ? byId(id) : null;
  if (id && !c?.origin?.manual) throw new Error('Cette collection ne se modifie pas ici');
  const text = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const title = text(body?.title, 80);
  if (!title) throw new Error('Donne un nom à la collection');
  const input = Array.isArray(body.folders) ? body.folders : [];
  if (!input.length) throw new Error('Ajoute au moins un dossier');
  if (input.length > MAX_FOLDERS) throw new Error(`${MAX_FOLDERS} dossiers au plus`);
  const old = new Map((c?.data.folders || []).map((f) => [fid(f), f]));
  // Cibles d'images ("dossier", "dossier:n") : sans nouvelle place, elles disparaissent.
  const moves = new Map();
  for (const [key, f] of old) {
    moves.set(key, null);
    f.sources.forEach((_, i) => moves.set(`${key}:${i}`, null));
  }
  const used = new Set();
  const folders = input.map((f) => {
    const name = text(f?.title, 80);
    if (!name) throw new Error('Donne un nom à chaque dossier');
    const lists = Array.isArray(f.lists) ? f.lists : [];
    if (lists.length > MAX_LISTS) throw new Error(`${MAX_LISTS} listes au plus par dossier`);
    const key = old.has(f.id) && !used.has(f.id) ? f.id : crypto.randomBytes(8).toString('hex');
    used.add(key);
    if (old.has(key)) moves.set(key, key);
    const sources = lists.map((l, i) => {
      const [from, n] = String(l?.from || '').split(':');
      const src = l?.from ? old.get(from)?.sources[Number(n)] : l?.source;
      if (!src) throw new Error('Liste TMDB invalide');
      if (l.from) moves.set(l.from, `${key}:${i}`);
      return cleanSource({ ...src, title: text(l.title, 120) || src.title });
    });
    return { id: key, title: name, tileShape: 'LANDSCAPE', sources };
  });
  for (const [from, to] of moves) if (from === to) moves.delete(from);
  if (c) {
    libraryImages.moveTargets(c, moves);
    // Images generees d'apres les titres : a refaire pour ce dont le contenu a change.
    const same = (a, b) => JSON.stringify(a?.sources) === JSON.stringify(b?.sources);
    for (const f of folders) if (old.has(f.id) && !same(old.get(f.id), f)) libraryImages.dropAuto(c, f.id);
    if (!same(c.data.folders[0], folders[0])) libraryImages.dropAuto(c, '');
  }
  const created = !c;
  const saved = store({ id: c?.data.id || `stremfin-${crypto.randomBytes(8).toString('hex')}`, title, autoTile: true, folders }, {}, { manual: true });
  if (created && owner) saved.owner = owner;
  config.save();
  log(`collection « ${title} » ${c ? 'modifiee' : 'creee'} (${folders.length} dossier(s))`);
  return saved.id;
}

/**
 * Image d'un dossier ou d'une liste pour l'admin (celle des apps) : choisie, fournie par la
 * collection, generee, sinon celle du premier titre en attendant.
 */
async function thumbUrl(c, target) {
  const [folderId, index] = String(target).split(':');
  const own = customImage(c, target);
  if (own) return own;
  if (index === undefined) {
    const f = (c.data.folders || []).find((x) => fid(x) === folderId);
    const cover = safeUrl(f?.coverImageUrl) || safeUrl(f?.heroBackdropUrl);
    if (cover) return cover;
  }
  const spec = generationSpec(c, target);
  if (!spec) return null;
  const auto = libraryImages.autoCollectionImage(c, target, spec);
  if (auto) return auto;
  const first = await firstOf(spec.view);
  return (first?.background || first?.poster || '').replace('/w1280/', '/w300/').replace('/w500/', '/w185/') || null;
}

function remove(id) {
  const c = byId(id);
  if (c) require('./libraryImages').clearCollectionAll(c);
  const before = all().length;
  config.get().collections = all().filter((c) => c.id !== id);
  if (all().length === before) return false;
  for (const p of config.get().profiles) p.collections = (p.collections || []).filter((x) => x !== id);
  config.save();
  return true;
}

/** Attribue une collection a la liste de profils donnee (et la retire des autres). */
function assign(id, profileIds) {
  if (!byId(id)) return false;
  const owner = byId(id).owner;
  // Collection d'un utilisateur : seulement pour lui.
  const keep = new Set((profileIds || []).map(String).filter((x) => !owner || x === owner));
  for (const p of config.get().profiles) {
    const list = (p.collections || []).filter((x) => x !== id);
    if (keep.has(p.id)) list.push(id);
    p.collections = list;
  }
  config.save();
  return true;
}

let timer = null;
function start() {
  clearTimeout(timer);
  const run = () => {
    refresh()
      .catch((e) => log(`mise a jour KO : ${e.message}`))
      .finally(() => {
        timer = setTimeout(run, REFRESH_EVERY);
        timer.unref();
      });
  };
  timer = setTimeout(run, 5 * 60e3);
  timer.unref();
}

// ---- Sources ----------------------------------------------------------------------------------

/** Image GIF (d'apres son adresse) : animee, mais ignoree par les apps Emby. */
function isGif(u) {
  try {
    return /\.gif$/i.test(new URL(u, 'http://stremfin').pathname);
  } catch {
    return false;
  }
}

/** Adresse http(s) d'un .json, ou image fournie avec Stremfin. */
function safeUrl(u) {
  return /^(https?:\/\/\S+|\/stremfin\/collections\/[\w.-]+)$/i.test(String(u || '')) ? String(u) : null;
}

/** Adresse du manifest d'une source "addon" : donnee par la source, trouvee chez Nuvio, ou l'addon de meme id d'un profil. */
function addonManifestUrl(src, c) {
  if (c?.addons?.[src.addonId]) return c.addons[src.addonId].url;
  const base = safeUrl(src.addonBaseUrl);
  if (base) return base.replace(/\/manifest\.json(\?.*)?$/, '').replace(/\/+$/, '') + '/manifest.json';
  for (const p of config.get().profiles) {
    const a = p.addons.find((x) => x.manifest?.id && x.manifest.id === src.addonId);
    if (a) return a.url;
  }
  return null;
}

// Id de dossier sur dans les ids de catalogue (":" y sert de separateur).
const fid = (f) => encodeURIComponent(String(f.id));

const mediaTypeOf = (src) => (String(src.mediaType || '').toUpperCase() === 'TV' ? 'series' : 'movie');

// Titres prepares d'avance par liste TMDB (pages de 20) : le reste est charge au defilement.
const TMDB_WARM = 200;

/** Dossier fait seulement de listes TMDB : prepare moins loin, lui aussi. */
function folderWarmMax(c, folderId) {
  const sources = (c?.data.folders || []).find((f) => fid(f) === folderId)?.sources || [];
  return sources.length && sources.every((s) => s.provider === 'tmdb') ? TMDB_WARM : undefined;
}

/** Catalogue (au sens de src/catalog.js) d'une source, ou null si inutilisable. */
function sourceView(c, folderId, i, src) {
  const provider = src.provider || 'addon';
  if (provider === 'addon') {
    const url = addonManifestUrl(src, c);
    if (!url || !src.type || !src.catalogId) return null;
    const genre = src.genre && src.genre !== 'None' ? String(src.genre) : undefined;
    return { key: `csrc|${url}|${src.type}|${src.catalogId}|${genre || ''}`, addonUrl: url, type: src.type, catId: src.catalogId, hasSkip: true, defaultGenre: genre };
  }
  if (provider === 'tmdb' || provider === 'trakt') {
    return { key: `csrc|${c.id}|${c.rev}|${folderId}|${i}`, addonUrl: ADDON_URL, type: mediaTypeOf(src), catId: `src:${c.id}:${folderId}:${i}`, hasSkip: true, warmMax: provider === 'tmdb' ? TMDB_WARM : undefined };
  }
  return null;
}

/** Sources utilisables d'un dossier (d'un type, si donne), sans doublons : [{ index, src, view }]. */
function folderCatalogs(c, folderId, type) {
  const f = (c.data.folders || []).find((x) => fid(x) === folderId);
  const out = [];
  const seen = new Set();
  (f?.sources || []).forEach((src, index) => {
    const view = sourceView(c, folderId, index, src);
    if (view && !seen.has(view.key) && (!type || view.type === type)) {
      seen.add(view.key);
      out.push({ index, src, view });
    }
  });
  return out;
}

const folderSources = (c, folderId, type) => folderCatalogs(c, folderId, type).map((x) => x.view);

// Sorte de liste des collections fournies (champ "list" d'une source), dans la langue du serveur.
const LIST_KIND = {
  fr: { new: 'nouveautés', top: 'les mieux notés', now: 'populaires en ce moment', originals: 'productions originales' },
  en: { new: 'new releases', top: 'top rated', now: 'popular right now', originals: 'originals' },
  es: { new: 'novedades', top: 'los mejor valorados', now: 'populares ahora', originals: 'producciones originales' },
  de: { new: 'Neuheiten', top: 'am besten bewertet', now: 'gerade beliebt', originals: 'Eigenproduktionen' },
  it: { new: 'novità', top: 'i più votati', now: 'popolari ora', originals: 'produzioni originali' }
};

/** Nom d'un catalogue de source (nom du manifest de l'addon de preference). */
function catalogName(c, src) {
  const name = String(src.title || { tmdb: 'TMDB', trakt: 'Trakt' }[src.provider] || '');
  const kind = (LIST_KIND[config.get().settings.language] || LIST_KIND.en)[src.list];
  if (kind) return `${name} : ${kind}`;
  if (src.provider === 'tmdb' || src.provider === 'trakt') return name;
  return String(src.title || src.catalogName || c.addons?.[src.addonId]?.catalogs?.[`${src.type}|${src.catalogId}`] || src.catalogId);
}

/** Page d'une liste Trakt (identifiant d'app Trakt requis : Reglages -> Metadonnees). */
async function traktPage(src, skip) {
  const key = config.get().settings.traktClientId;
  const listId = Number(src.traktListId);
  if (!key || !listId) return { metas: [] };
  const kind = mediaTypeOf(src) === 'series' ? 'show' : 'movie';
  const page = Math.floor(skip / PAGE) + 1;
  const url = `https://api.trakt.tv/lists/${listId}/items/${kind}?page=${page}&limit=${PAGE}`;
  const items = await cache.cached(
    'trakt|' + url,
    6 * HOUR,
    () => getJson(url, { headers: { 'trakt-api-key': key, 'trakt-api-version': '2', 'content-type': 'application/json' } }),
    { stale: 3 * 24 * HOUR }
  );
  const list = (Array.isArray(items) ? items : []).map((x) => x[kind]).filter(Boolean);
  if (src.sortHow === 'desc') list.reverse();
  return {
    metas: list
      .map((m) => ({ id: m.ids?.imdb || (m.ids?.tmdb ? `tmdb:${m.ids.tmdb}` : null), type: mediaTypeOf(src), name: m.title, releaseInfo: m.year ? String(m.year) : undefined }))
      .filter((m) => m.id)
  };
}

// ---- Addon virtuel ------------------------------------------------------------------------------

/** Image choisie dans l'interface pour un dossier ("dossier") ou un sous-dossier ("dossier:n"). */
const customImage = (c, target) => c.images?.[target]?.image || null;

/** Image d'origine de la collection (.json) : son fond, sinon celui de son premier dossier. */
function nuvioImageOf(c) {
  // Collections fournies : tuile generee par Stremfin (jaquettes et nom), sauf image choisie.
  if (c.data.autoTile) return safeUrl(c.data.backdropImageUrl);
  const f = (c.data.folders || [])[0] || {};
  return safeUrl(c.data.backdropImageUrl) || safeUrl(f.heroBackdropUrl) || safeUrl(f.coverImageUrl);
}

/** Image de la bibliotheque ("Mes medias") : celle choisie dans l'interface, sinon celle du .json. */
function imageOf(c) {
  return c.image || nuvioImageOf(c);
}

/** Tuile de ses bibliotheques a theme : son image, sinon celle generee (null tant qu'elle n'est pas prete). */
function tileOf(c) {
  return imageOf(c) || libraryImages.autoCollectionImage(c, '', generationSpec(c, ''));
}

function shapeOf(c) {
  const shapes = (c.data.folders || []).map((f) => String(f.tileShape || 'POSTER').toUpperCase());
  return shapes.length && shapes.every((s) => s === 'LANDSCAPE') ? 'LANDSCAPE' : shapes[0] || 'POSTER';
}

/** Collections du profil, comme un addon a un catalogue par collection (pour src/catalog.js). */
function addon(profile) {
  const list = (profile.collections || []).map(byId).filter(Boolean);
  if (!list.length) return [];
  return [
    {
      url: ADDON_URL,
      manifest: {
        id: 'stremfin.collections',
        name: 'Collections',
        version: '1.0.0',
        resources: ['catalog'],
        types: ['nuviocol'],
        catalogs: list.map((c) => ({
          type: 'nuviocol',
          id: `col:${c.id}`,
          name: c.title,
          plainName: true,
          pinned: !!c.data.pinToTop,
          image: imageOf(c),
          extra: [{ name: 'skip' }]
        }))
      }
    }
  ];
}

/**
 * Catalogue d'un dossier (sous-dossier d'une collection dans les apps). Avec un type : seulement
 * ses sources de ce type (rangee d'une bibliotheque a theme, voir libraries.js).
 */
function folderView(colId, folderId, type) {
  const c = byId(colId);
  if (type) return { key: `colt|${colId}|${c?.rev || ''}|${folderId}|${type}`, addonUrl: ADDON_URL, type, catId: `colt:${colId}:${folderId}:${type}`, hasSkip: true, warmMax: folderWarmMax(c, folderId) };
  return { key: `colf|${colId}|${c?.rev || ''}|${folderId}`, addonUrl: ADDON_URL, type: 'movie', catId: `colf:${colId}:${folderId}`, hasSkip: true, warmMax: folderWarmMax(c, folderId) };
}

/** Dossiers d'une collection qui ont des sources de ce type : [{ id, title }]. */
function typedFolders(c, type) {
  return (c.data.folders || []).filter((f) => folderCatalogs(c, fid(f), type).length).map((f) => ({ id: fid(f), title: String(f.title || '') }));
}

/** Dossiers d'une collection, avec leur image. */
async function folderMetas(c) {
  const { slice } = require('./catalog');
  const shape = shapeOf(c);
  // Couverture (vignette), fond (page du dossier), GIF anime et logo fournis par la collection.
  const folders = (c.data.folders || []).map((f) => ({
    id: fid(f),
    title: String(f.title || ''),
    cover: safeUrl(f.coverImageUrl),
    hero: safeUrl(f.heroBackdropUrl),
    gif: f.focusGifEnabled === false ? null : safeUrl(f.focusGifUrl),
    logo: safeUrl(f.titleLogoUrl),
    shape: String(f.tileShape || shape).toUpperCase()
  }));
  return Promise.all(
    folders.map(async (f) => {
      let own = customImage(c, f.id);
      // Image choisie dans l'interface qui est un GIF : traitee comme le GIF du dossier.
      let gif = f.gif;
      if (own && isGif(own)) {
        gif = own;
        own = null;
      }
      let poster = own || f.cover;
      // Fond : le GIF anime (les apps Emby l'affichent derriere), sinon l'image de fond.
      let background = own || gif || f.hero || f.cover;
      // Sans image : celle generee par Stremfin (jaquettes du dossier et son nom), des qu'elle est prete.
      const auto = poster ? null : libraryImages.autoCollectionImage(c, f.id, generationSpec(c, f.id));
      if (auto) {
        poster = auto;
        background = gif || f.hero || auto;
      } else if (!poster) {
        // Sans image de couverture : celle du premier titre du dossier.
        const first = await Promise.race([slice(folderView(c.id, f.id), 0, 1).then((r) => r.metas[0]), new Promise((r) => setTimeout(r, 5000))]).catch(() => null);
        poster = f.shape === 'LANDSCAPE' ? f.hero || first?.background || first?.poster : first?.poster;
        background = gif || f.hero || first?.background || first?.poster;
      }
      return { id: `colf:${c.id}:${f.id}`, type: 'colfolder', name: f.title, poster, background, gif: gif || undefined, logo: f.logo, colId: c.id, folderId: f.id, shape: f.shape, fr: true };
    })
  );
}

/** Premier titre d'une liste (pour l'image d'un dossier), sans attendre plus de 5 s. */
function firstOf(view) {
  const { slice } = require('./catalog');
  return Promise.race([slice(view, 0, 1).then((r) => r.metas[0]), new Promise((r) => setTimeout(r, 5000))]).catch(() => null);
}

/**
 * Sous-dossiers d'un dossier : un par catalogue ("Disney+ · Films"), avec l'image de son
 * premier titre. null si le dossier n'a qu'une source : ses titres s'affichent directement.
 */
async function subfolders(colId, folderId) {
  const c = byId(colId);
  const list = c ? folderCatalogs(c, folderId) : [];
  if (list.length < 2) return null;
  const { label } = require('./catalog');
  return Promise.all(
    list.map(async ({ index, src, view }) => {
      const own = customImage(c, `${folderId}:${index}`);
      const auto = own ? null : libraryImages.autoCollectionImage(c, `${folderId}:${index}`, generationSpec(c, `${folderId}:${index}`));
      const first = own || auto ? null : await firstOf(view);
      const image = own || auto || first?.background || first?.poster;
      return { id: `colc:${colId}:${folderId}:${index}`, type: 'colcat', name: `${catalogName(c, src)} · ${label(view.type)}`, poster: image, background: image, colId, folderId, srcIndex: index, shape: 'LANDSCAPE', fr: true };
    })
  );
}

/**
 * Ce que montre l'image generee d'une cible (voir libraryImages) : la liste dont elle prend les
 * jaquettes, son nom, et son format. "" : la collection (titres de son premier dossier) ; "dossier" :
 * le dossier (affiche, ou paysage s'il l'est) ; "dossier:n" : un sous-dossier (paysage). null si
 * la cible n'existe pas.
 */
function generationSpec(c, target) {
  if (!target) {
    // La collection : les titres de son premier dossier qui en a (les couvertures des dossiers
    // sont souvent des logos en WebP ou en GIF).
    const first = (c.data.folders || []).find((x) => folderCatalogs(c, fid(x)).length);
    return first ? { view: folderView(c.id, fid(first)), name: c.title, poster: false } : null;
  }
  const [folderId, index] = String(target).split(':');
  const f = (c.data.folders || []).find((x) => fid(x) === folderId);
  if (!f) return null;
  if (index === undefined) {
    return { view: folderView(c.id, folderId), name: String(f.title || ''), poster: String(f.tileShape || shapeOf(c)).toUpperCase() !== 'LANDSCAPE' };
  }
  const x = folderCatalogs(c, folderId).find((y) => y.index === Number(index));
  if (!x) return null;
  const { label } = require('./catalog');
  return { view: x.view, name: `${catalogName(c, x.src)} · ${label(x.view.type)}`, poster: false };
}

/** Image automatique deja prete d'une cible (pour l'interface), ou null. */
function autoImageOf(c, target) {
  const a = c.autoImages?.[target || ''];
  return a?.file ? `/stremfin/library/${a.file}?v=${a.at}` : null;
}

/** Liste d'un sous-dossier (une source). */
function sourceViewOf(colId, folderId, index) {
  const c = byId(colId);
  return (c && folderCatalogs(c, folderId).find((x) => x.index === Number(index))?.view) || null;
}

/** Listes a preparer en arriere-plan pour une collection (dossiers ou leurs sous-dossiers). */
function warmViews(c) {
  return (c.data.folders || []).flatMap((f) => {
    const list = folderCatalogs(c, fid(f));
    return list.length === 1 ? [folderView(c.id, fid(f))] : list.map((x) => x.view);
  });
}

/**
 * Contenu d'un dossier : ses sources fusionnees en alternance, sans doublons.
 * partial : une source n'a rien donne (addon qui prepare encore sa liste), a refaire bientot.
 */
function folderPage(c, folderId, skip, type) {
  return require('./catalog').mergeViews(folderSources(c, folderId, type), skip, { pageSize: PAGE, max: maxItems() });
}

/** Point d'entree de l'addon virtuel (appele par stremio.catalog). */
async function catalog(type, id, extra = {}) {
  const skip = Number(extra.skip) || 0;
  const [kind, colId, folderId, index] = String(id).split(':');
  const c = byId(colId);
  if (!c) return { metas: [] };
  if (kind === 'col') return { metas: skip ? [] : await folderMetas(c) };
  if (kind === 'colf') return folderPage(c, folderId, skip);
  // Dossier limite a un type (rangee d'une bibliotheque a theme) : index = movie | series.
  if (kind === 'colt') return folderPage(c, folderId, skip, index === 'series' ? 'series' : 'movie');
  if (kind === 'src') {
    const src = (c.data.folders || []).find((f) => fid(f) === folderId)?.sources?.[Number(index)];
    if (src?.provider === 'tmdb') return require('./tmdb').collectionSource(src, skip);
    if (src?.provider === 'trakt') return traktPage(src, skip);
  }
  return { metas: [] };
}

// ---- Pour l'interface -------------------------------------------------------------------------

function sourceLabel(src, c) {
  const provider = src.provider || 'addon';
  if (provider === 'tmdb') return { provider, title: src.title, label: catalogName(c, src), type: mediaTypeOf(src), needsKey: !require('./tmdb').enabled() };
  if (provider === 'trakt') return { provider, label: src.title || `#${src.traktListId}`, needsKey: !config.get().settings.traktClientId };
  let host = '';
  try {
    host = new URL(addonManifestUrl(src, c) || '').hostname;
  } catch {}
  const genre = src.genre && src.genre !== 'None' ? ` · ${src.genre}` : '';
  const a = c.addons?.[src.addonId];
  const name = src.addonName || a?.name || host || src.addonId || 'Addon';
  const catalog = src.title || src.catalogName || a?.catalogs?.[`${src.type}|${src.catalogId}`] || src.catalogId;
  return { provider, label: `${name} · ${catalog}${genre}`, type: src.type, broken: !addonManifestUrl(src, c) };
}

function describe(c) {
  return {
    id: c.id,
    title: c.title,
    // Origine : creee dans l'admin, fournie avec Stremfin, adresse du .json (relue toutes les 6 h), fichier .json, ou ancien import Nuvio.
    origin: c.origin?.builtin ? { kind: 'stremfin' } : c.origin?.manual ? { kind: 'manual' } : c.origin?.json ? { kind: 'url', host: hostOf(c.origin.json) } : c.origin ? { kind: 'file' } : { kind: 'nuvio' },
    // Creee par un utilisateur : seul son profil l'a.
    owner: c.owner || null,
    ownerName: c.owner ? config.getProfile(c.owner)?.name || '?' : null,
    backdrop: imageOf(c),
    pinned: !!c.data.pinToTop,
    // Image de la tuile : choisie ici (image), sinon celle du .json (nuvioImage).
    image: c.image || null,
    nuvioImage: nuvioImageOf(c),
    autoImage: autoImageOf(c, ''),
    missing: !!c.missing,
    updatedAt: c.updatedAt,
    rev: c.rev,
    folders: (c.data.folders || []).map((f) => {
      const id = fid(f);
      // Sous-dossiers seulement si le dossier a plusieurs sources (sinon : titres directement).
      const subs = folderCatalogs(c, id).length > 1;
      return {
        id,
        title: String(f.title || ''),
        shape: String(f.tileShape || 'POSTER').toUpperCase(),
        image: customImage(c, id),
        nuvioImage: safeUrl(f.coverImageUrl) || safeUrl(f.heroBackdropUrl),
        autoImage: autoImageOf(c, id),
        subfolders: subs,
        sources: (f.sources || []).map((src, i) => ({ ...sourceLabel(src, c), index: i, image: subs ? customImage(c, `${id}:${i}`) : null, autoImage: subs ? autoImageOf(c, `${id}:${i}`) : null }))
      };
    }),
    profiles: config.get().profiles.filter((p) => (p.collections || []).includes(c.id)).map((p) => p.id)
  };
}

function list() {
  return all().map(describe);
}

/** La cible d'image existe-t-elle ? ("" collection, "dossier", "dossier:n" sous-dossier) */
function imageTarget(c, target) {
  if (!target) return true;
  const [folder, index] = String(target).split(':');
  const list = folderCatalogs(c, folder);
  if (!(c.data.folders || []).some((f) => fid(f) === folder)) return false;
  return index === undefined || (list.length > 1 && list.some((x) => x.index === Number(index)));
}

module.exports = { ADDON_URL, builtinImage, saveManual, thumbUrl, tileOf, imageTarget, list, preview, importFrom, refresh, remove, assign, start, addon, folderView, typedFolders, folderMetas, subfolders, sourceViewOf, warmViews, catalog, byId, imageOf, generationSpec };
