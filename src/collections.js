// Bibliotheques a theme (Streaming, Marvel...) : un theme contient des groupes (Netflix, Disney+...),
// et chaque groupe une ou plusieurs listes : listes TMDB ou catalogues d'addons du serveur. Un theme
// est de films ou de series (type) et donne une bibliotheque dans les apps (src/libraries.js). Gardes une
// fois au niveau du serveur, puis attribues aux profils. Fournis avec Stremfin
// (Streaming, Genres, Sagas...), crees dans l'admin, ou par un utilisateur pour lui seul.
// Un profil qui change le contenu d'un theme du serveur recoit sa propre version (personal) : les
// autres gardent l'original.
// Le tout passe par un addon virtuel : pagination, anticipation et prechauffage de
// src/catalog.js s'appliquent sans changement.
// Noms internes d'origine, gardes parce qu'ils sont dans les reglages enregistres : collections,
// folders (groupes), sources (listes), et le type de catalogue "nuviocol".
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const libraryImages = require('./libraryImages');

const ADDON_URL = 'stremfin://collections';
// Theme reserve : les groupes que l'admin ajoute a Films et a Series (tous les profils les ont).
const MAIN_ID = 'main';
const PAGE = 50;
const TYPES = ['movie', 'series'];
// Titres lus par source au plus : le plafond des catalogues (reglage), 2000 au moins.
const maxItems = () => Math.max(2000, config.get().settings.catalogMaxItems || 0);

function log(...args) {
  console.log(new Date().toISOString(), '[bibliotheques]', ...args);
}

// ---- Themes du serveur -------------------------------------------------------------------------

function all() {
  return config.get().collections;
}

function byId(id) {
  return all().find((c) => c.id === id) || null;
}

/** Theme deja dans le serveur (meme id d'origine). */
function byRawId(rawId) {
  return all().find((c) => String(c.data?.id) === String(rawId)) || null;
}

/** Groupes ajoutes a Films et Series : ceux du serveur, ou la version d'un profil. */
const isMain = (c) => c.id === MAIN_ID || !!c.main;
const mainIdOf = (p) => `${MAIN_ID}-${p.id}`;

/** Groupes ajoutes a Films et Series que voit ce profil : sa version, sinon ceux du serveur. */
function mainOf(profile) {
  return (profile && byId(mainIdOf(profile))) || byId(MAIN_ID);
}

/** Version propre a un profil d'un theme du serveur, ou undefined. */
const versionOf = (profileId, id) => all().find((c) => c.owner === profileId && c.from === id);

/** Id Stremfin d'un nouveau theme (sans separateurs de cle). */
function newId(rawId) {
  const base = String(rawId).replace(/[^\w-]/g, '').slice(0, 60) || crypto.randomBytes(6).toString('hex');
  let id = base;
  for (let n = 2; byId(id); n++) id = `${base}-${n}`;
  return id;
}

function revOf(data) {
  return crypto.createHash('sha1').update(JSON.stringify(data)).digest('hex').slice(0, 8);
}

// Bibliotheques fournies avec Stremfin : listes TMDB, sans addon. stremfin.json : Streaming, Kids,
// Genres ; themes.json : Sagas, Studios, Decennies... Ne pas changer les ids (themes et groupes).
const BUILTIN = path.join(__dirname, '..', 'assets', 'collections');

/** Fichier image des bibliotheques fournies (/stremfin/collections/<nom>), ou null. */
function builtinImage(name) {
  const f = path.join(BUILTIN, 'img', path.basename(String(name)));
  return /\.(webp|jpg|gif)$/.test(f) && fs.existsSync(f) ? f : null;
}

/** Bibliotheques fournies : une de films et une de series par theme du fichier. */
function readBuiltins() {
  const read = (file) => {
    const j = JSON.parse(fs.readFileSync(path.join(BUILTIN, file), 'utf8'));
    return Array.isArray(j) ? j : j.collections;
  };
  return ['stremfin.json', 'themes.json'].flatMap(read).flatMap((raw) => TYPES.map((type) => part(raw, type)).filter((x) => x.folders.length));
}

/** Films ou series : ce que donne une liste. */
const typeOf = (src) => ((src.provider || 'addon') === 'addon' ? src.type : mediaTypeOf(src));

const withType = (title, type) => `${title} · ${require('./catalog').label(type)}`;

/** Moitie films ou series d'un theme qui melange les deux : ses groupes, avec leurs seules listes de ce type. */
function part(data, type) {
  const folders = (data.folders || []).map((f) => ({ ...f, sources: (f.sources || []).filter((s) => typeOf(s) === type) })).filter((f) => f.sources.length);
  // tiles : image de la bibliotheque de films et de celle de series, avec le nom ecrit dessus.
  const { tiles, ...rest } = data;
  data = tiles?.[type] ? { ...rest, tile: tiles[type] } : rest;
  return { ...data, id: type === 'movie' ? data.id : `${data.id}-series`, type, title: withType(data.title || 'Bibliothèque', type), folders };
}

/**
 * Id de la bibliotheque d'un theme dans les apps. Series separees d'un ancien theme mixte : elles
 * gardent l'id que les apps connaissent (ref).
 */
const libIdOf = (c, type = c.type) => `col:${c.ref || c.id}:${type}`;

/**
 * Theme remplace par celui de Stremfin : une image choisie qui venait de l'ancien (couverture ou
 * GIF d'un groupe) devient la meme image, servie par Stremfin.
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

/** Ajoute ou met a jour un theme ; origin = { builtin: true } (suit Stremfin) ou { manual: true }. */
function store(raw, origin, id = null) {
  const now = Date.now();
  let c = byRawId(raw.id);
  if (c && origin.builtin) keepChosenImages(c, raw);
  if (!c) {
    c = { id: id || newId(raw.id), importedAt: now };
    all().push(c);
  }
  Object.assign(c, { origin, data: raw, rev: revOf(raw), updatedAt: now });
  if (raw.type) c.type = raw.type;
  // Nom choisi dans l'admin : garde quand la bibliotheque fournie est mise a jour.
  c.title = c.customTitle || String(raw.title || 'Bibliothèque');
  return c;
}

/** Bibliotheques fournies avec Stremfin, avec leur etat : absente, suivie, ou modifiee dans l'admin. */
function builtins() {
  return readBuiltins().map((raw) => {
    const c = byRawId(raw.id);
    return {
      rawId: String(raw.id),
      title: String(raw.title),
      type: raw.type,
      folders: raw.folders.length,
      cover: tileImage(raw, raw.title) || safeUrl(raw.folders[0]?.coverImageUrl),
      state: !c ? 'absent' : c.origin?.builtin ? 'followed' : 'modified'
    };
  });
}

/** Ajoute des bibliotheques fournies, ou les remet a la version de Stremfin. Renvoie leurs ids. */
function addBuiltins(rawIds) {
  if (!require('./tmdb').enabled()) throw new Error('Ajoute d’abord ta clé TMDB (Réglages → Métadonnées)');
  const wanted = new Set((rawIds || []).map(String));
  const raws = readBuiltins().filter((raw) => wanted.has(String(raw.id)));
  if (!raws.length) throw new Error('Aucune bibliothèque choisie');
  const added = raws.map((raw) => {
    const c = byRawId(raw.id);
    // Retour a la version de Stremfin : les images des groupes qui n'y sont pas ne servent plus.
    if (c) {
      const kept = new Set(raw.folders.map(fid));
      libraryImages.moveTargets(c, new Map(Object.keys(c.images || {}).filter((t) => !kept.has(t.split(':')[0])).map((t) => [t, null])));
      delete c.sorts;
    }
    return store(raw, { builtin: true }).id;
  });
  config.save();
  log(`${added.length} bibliotheque(s) de Stremfin ajoutee(s) ou retablie(s)`);
  return added;
}

/** Les bibliotheques fournies, non modifiees dans l'admin, suivent la version de Stremfin. */
function refresh() {
  let updated = 0;
  for (const raw of readBuiltins()) {
    const c = byRawId(raw.id);
    if (!c?.origin?.builtin || revOf(raw) === revOf(c.data)) continue;
    store(raw, c.origin);
    updated++;
  }
  if (!updated) return;
  config.save();
  log(`${updated} bibliotheque(s) de Stremfin mise(s) a jour`);
}

// ---- Conversion (une seule fois) -------------------------------------------------------------------

const MIGRATION = 'groups-2026';
const SPLIT = 'types-2026';
const SAGAS = 'tmdb-sagas';

/**
 * Passage aux bibliotheques faites de groupes, apres une sauvegarde : les collections venues d'un
 * .json (Nuvio, Xperience) deviennent des themes ordinaires, sans leurs listes Trakt, et les sagas ne
 * sont plus dans les collections de Films (une option de cette bibliotheque les remet). Puis un theme
 * qui melange films et series devient deux themes (splitTypes).
 */
async function convert() {
  const s = config.get();
  const first = !s.migrations.includes(MIGRATION);
  const mixed = s.migrations.includes(SPLIT) ? [] : s.collections.filter((c) => !isMain(c) && !c.type);
  if (!first && s.migrations.includes(SPLIT)) return;
  const old = first ? s.collections.filter((c) => !c.origin?.builtin && !c.origin?.manual) : [];
  const holders = first ? [s.libraryDefaults, ...s.profiles].filter(Boolean) : [];
  const sagas = holders.flatMap((h) => Object.entries(h.catalogs || {}).filter(([k, v]) => k.endsWith(`|collection|${SAGAS}`) && v?.enabled));
  if (old.length || sagas.length || mixed.length) {
    try {
      await require('./backup').create('auto');
    } catch (e) {
      // Sans sauvegarde, rien n'est converti : nouvel essai au prochain demarrage.
      return log(`conversion remise a plus tard, sauvegarde impossible : ${e.message}`);
    }
  }
  for (const [, v] of sagas) v.enabled = false;
  for (const c of old) {
    let trakt = 0;
    const moves = new Map();
    for (const f of c.data.folders || []) {
      const list = Array.isArray(f.sources) ? f.sources : [];
      const kept = [];
      list.forEach((src, i) => {
        if (src.provider === 'trakt') {
          trakt++;
          moves.set(`${fid(f)}:${i}`, null);
          return;
        }
        if (kept.length !== i) moves.set(`${fid(f)}:${i}`, `${fid(f)}:${kept.length}`);
        // Addon deja sur le serveur : la liste le suit s'il change d'adresse.
        const url = (src.provider || 'addon') === 'addon' && addonManifestUrl(src, c);
        const lib = url && s.addons.find((a) => a.url === url);
        kept.push(lib ? { ...src, lib: lib.id } : src);
      });
      f.sources = kept;
    }
    if (moves.size) libraryImages.moveTargets(c, moves);
    for (const k of ['nuvioProfile', 'nuvioProfileName', 'missing']) delete c[k];
    c.origin = { manual: true };
    c.rev = revOf(c.data);
    log(`« ${c.title} » ne suit plus son fichier .json${trakt ? ` (${trakt} liste(s) Trakt retiree(s))` : ''}`);
  }
  if (first) s.migrations.push(MIGRATION);
  for (const c of mixed) splitTypes(c);
  if (!s.migrations.includes(SPLIT)) s.migrations.push(SPLIT);
  config.save();
}

/**
 * Un theme de films et de series devient deux themes, avec leurs images. Celui des series est donne
 * aux memes profils, juste apres ; dans les apps, les deux bibliotheques gardent leur id et leurs reglages.
 */
function splitTypes(c) {
  const s = config.get();
  const data = c.data;
  const old = data.folders || [];
  const types = TYPES.filter((t) => old.some((f) => (f.sources || []).some((x) => typeOf(x) === t)));
  const named = (x, type) => {
    if (x.customTitle) x.customTitle = withType(x.customTitle, type);
    x.type = type;
    x.title = x.customTitle || x.data.title;
    x.rev = revOf(x.data);
  };
  // Images generees : a refaire, leur nom et leur contenu changent.
  for (const t of Object.keys(c.autoImages || {})) libraryImages.dropAuto(c, t);
  if (types.length < 2) {
    const type = types[0] || 'movie';
    c.data = { ...data, id: type === 'series' ? `${data.id}-series` : data.id, type, title: withType(data.title || c.title, type) };
    return named(c, type);
  }
  // Nouvelle place des images de listes ("groupe:n") dans chaque moitie.
  const places = (type) => {
    const out = new Map();
    for (const f of old) {
      let n = 0;
      (f.sources || []).forEach((x, i) => out.set(`${fid(f)}:${i}`, typeOf(x) === type ? `${fid(f)}:${n++}` : null));
      out.set(fid(f), n ? fid(f) : null);
    }
    return out;
  };
  const { id, images, autoImages, image, ...rest } = c;
  const d = { id: newId(`${id}-series`), ref: id, ...rest, data: part(data, 'series') };
  s.collections.splice(s.collections.indexOf(c) + 1, 0, d);
  libraryImages.copyTarget(c, '', d, '');
  for (const [from, to] of places('series')) if (to) libraryImages.copyTarget(c, from, d, to);
  const moves = places('movie');
  for (const [from, to] of moves) if (from === to) moves.delete(from);
  libraryImages.moveTargets(c, moves);
  c.data = part(data, 'movie');
  named(c, 'movie');
  named(d, 'series');

  const add = (list, from, to) => (Array.isArray(list) && list.includes(from) ? list.flatMap((x) => (x === from ? [from, to] : [x])) : list);
  const key = (x) => `${ADDON_URL}|nuviocol|col:${x}`;
  for (const h of [s.libraryDefaults, ...s.profiles].filter(Boolean)) {
    if (h.collections) h.collections = add(h.collections, id, d.id);
    for (const k of ['catalogOrder', 'myMediaExcludes', 'latestExcludes']) if (h[k]) h[k] = add(h[k], key(id), key(d.id));
    const e = h.catalogs?.[key(id)];
    if (e) {
      const { auto, image: own, card, ...conf } = e;
      const name = conf.name;
      if (name) e.name = withType(name, 'movie');
      h.catalogs[key(d.id)] = { ...conf, ...(name ? { name: withType(name, 'series') } : {}) };
    }
    if (h.setup?.offers?.collections) h.setup.offers.collections = add(h.setup.offers.collections, id, d.id);
  }
  for (const i of s.invites || []) if (i.offers?.collections) i.offers.collections = add(i.offers.collections, id, d.id);
  log(`« ${data.title || c.title} » separee en films et series`);
}

// ---- Contenu d'un theme, regle dans l'admin -----------------------------------------------------------

const MAX_FOLDERS = 60;
const MAX_LISTS = 40;
const text = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Addon du serveur d'une liste ({ id, url, name, manifest }), ou undefined. */
const libOf = (src) => (src.lib ? config.get().addons.find((a) => a.id === src.lib) : undefined);

/** Catalogues d'un addon utilisables comme listes : [{ type, id, name, genres, genreRequired }]. */
function addonCatalogs(manifest) {
  return (manifest?.catalogs || [])
    .filter((k) => k.type === 'movie' || k.type === 'series')
    .map((k) => {
      const extras = require('./catalog').extrasOf(k);
      const genre = extras.find((e) => e.name === 'genre');
      const usable = !extras.some((e) => e.isRequired && e.name !== 'skip' && e.name !== 'genre');
      return { type: k.type, id: k.id, name: String(k.name || k.id), genres: Array.isArray(genre?.options) ? genre.options.map(String) : [], genreRequired: !!genre?.isRequired, usable };
    })
    .filter((k) => k.usable && (!k.genreRequired || k.genres.length))
    .map(({ usable, ...k }) => k);
}

/** Addons proposes pour les listes d'un groupe (tous, ou ceux d'un profil) : jamais leur adresse. */
function addonChoices(profile = null) {
  const own = profile && new Set(profile.addons.map((a) => a.lib));
  return config
    .get()
    .addons.filter((a) => a.manifest && (!own || own.has(a.id)))
    .map((a) => ({ id: a.id, name: String(a.name || a.manifest.name || 'Addon'), catalogs: addonCatalogs(a.manifest) }))
    .filter((a) => a.catalogs.length);
}

/** Nouvelle liste envoyee par l'interface, verifiee. owner : profil d'une bibliotheque privee. */
function cleanList(src, owner) {
  if (src?.provider !== 'addon') return require('./tmdbLinks').cleanSource(src);
  const a = libOf(src);
  const profile = owner && config.getProfile(owner);
  // Un utilisateur ne se sert que des addons de son profil.
  if (!a || (owner && !profile?.addons.some((x) => x.lib === a.id))) throw new Error('Addon introuvable');
  const k = addonCatalogs(a.manifest).find((x) => x.type === src.type && x.id === src.catalogId);
  if (!k) throw new Error('Ce catalogue n’existe plus dans l’addon');
  const genre = k.genres.includes(String(src.genre)) ? String(src.genre) : k.genreRequired ? k.genres[0] : undefined;
  const out = { provider: 'addon', lib: a.id, type: k.type, catalogId: k.id, title: text(src.title, 120) || k.name };
  if (genre) out.genre = genre;
  return out;
}

/**
 * Cree (id null) ou modifie un theme : { title, folders: [{ id?, title, lists: [{ from: "groupe:n"
 * (liste deja presente) ou source, title }] }] }, dans l'ordre voulu. Les images suivent leur groupe
 * ou leur liste, et ce qui n'est pas touche reste tel quel. Une bibliotheque fournie dont le contenu
 * change ne suit plus Stremfin. A la creation, type : "movie" ou "series" (tout le contenu est de ce
 * type). owner : profil qui la cree pour lui seul. anyAddon : l'admin prend aussi les addons que ce
 * profil n'a pas.
 */
function saveManual(id, body, owner = null, anyAddon = false) {
  const c = id ? byId(id) : null;
  const main = id === MAIN_ID || !!c?.main;
  if (id && !c && !main) throw new Error('Bibliothèque introuvable');
  const title = main ? 'Films et séries' : text(body?.title, 80);
  if (!title) throw new Error('Donne un nom à la bibliothèque');
  const type = main ? null : c?.type || body?.type;
  if (!main && !TYPES.includes(type)) throw new Error('Choisis des films ou des séries');
  const input = Array.isArray(body?.folders) ? body.folders : [];
  if (input.length > MAX_FOLDERS) throw new Error(`${MAX_FOLDERS} groupes au plus`);
  const old = new Map((c?.data.folders || []).map((f) => [fid(f), f]));
  // Cibles d'images ("groupe", "groupe:n") : sans nouvelle place, elles disparaissent.
  const moves = new Map();
  for (const [key, f] of old) {
    moves.set(key, null);
    (f.sources || []).forEach((_, i) => moves.set(`${key}:${i}`, null));
  }
  const used = new Set();
  const folders = input.map((f) => {
    const name = text(f?.title, 80);
    if (!name) throw new Error('Donne un nom à chaque groupe');
    const lists = Array.isArray(f.lists) ? f.lists : [];
    if (lists.length > MAX_LISTS) throw new Error(`${MAX_LISTS} listes au plus par groupe`);
    const before = old.has(f.id) && !used.has(f.id) ? old.get(f.id) : null;
    const key = before ? f.id : crypto.randomBytes(8).toString('hex');
    used.add(key);
    if (before) moves.set(key, key);
    const sources = lists.map((l, i) => {
      if (!l?.from) {
        const src = cleanList({ ...l?.source, title: text(l?.title, 120) || l?.source?.title }, anyAddon ? null : c?.owner || owner);
        if (type && typeOf(src) !== type) throw new Error(type === 'movie' ? 'Cette bibliothèque ne prend que des films' : 'Cette bibliothèque ne prend que des séries');
        return src;
      }
      const [from, n] = String(l.from).split(':');
      const src = old.get(from)?.sources?.[Number(n)];
      if (!src) throw new Error('Liste introuvable');
      moves.set(l.from, `${key}:${i}`);
      const wanted = text(l.title, 120);
      if (!wanted || wanted === catalogName(c, src)) return src;
      // Renommee : le nom choisi remplace aussi la sorte de liste (« nouveautes »...).
      const { list, ...rest } = src;
      return { ...rest, title: wanted };
    });
    return before ? { ...before, title: name, sources } : { id: key, title: name, tileShape: 'LANDSCAPE', sources };
  });
  const changed = !c || JSON.stringify(folders) !== JSON.stringify(c.data.folders);
  const renamed = c && title !== c.title;
  if (c && !changed && !renamed) return c.id;
  for (const [from, to] of moves) if (from === to) moves.delete(from);
  if (c && changed) {
    libraryImages.moveTargets(c, moves);
    // Images generees d'apres les titres : a refaire pour ce dont le contenu a change.
    const same = (a, b) => JSON.stringify(a?.sources) === JSON.stringify(b?.sources);
    for (const f of folders) if (old.has(f.id) && !same(old.get(f.id), f)) libraryImages.dropAuto(c, f.id);
    if (!same((c.data.folders || [])[0], folders[0])) libraryImages.dropAuto(c, '');
  }
  if (c?.origin?.builtin && !changed) {
    // Bibliotheque fournie seulement renommee : elle continue de suivre Stremfin.
    c.title = c.customTitle = title;
    c.updatedAt = Date.now();
    config.save();
    return c.id;
  }
  if (c) delete c.customTitle;
  const raw = { autoTile: true, ...c?.data, id: c?.data.id || (main ? MAIN_ID : `stremfin-${crypto.randomBytes(8).toString('hex')}`), title, folders, ...(type ? { type } : {}) };
  const saved = store(raw, { manual: true }, main ? MAIN_ID : null);
  if (!c && owner) saved.owner = owner;
  pruneSorts(saved);
  config.save();
  log(`« ${title} » ${c ? 'modifiee' : 'creee'} (${folders.length} groupe(s))`);
  return saved.id;
}

/** Copie (ou deplace) un groupe vers un autre theme, avec son image. to : id d'un theme, ou MAIN_ID. */
function transferGroup(fromId, folderId, toId, move = false) {
  const a = byId(fromId);
  const f = a?.data.folders.find((x) => fid(x) === folderId);
  let b = byId(toId);
  if (!f || (!b && toId !== MAIN_ID)) throw new Error('Bibliothèque ou groupe introuvable');
  if (a === b) throw new Error('Ce groupe est déjà dans cette bibliothèque');
  if (!b) b = byId(saveManual(MAIN_ID, { folders: [] }));
  if (b.data.folders.length >= MAX_FOLDERS) throw new Error(`${MAX_FOLDERS} groupes au plus`);
  const id = crypto.randomBytes(8).toString('hex');
  // Adresse de secours d'un ancien addon : la liste copiee garde la sienne.
  const taken = (f.sources || []).filter((src) => !b.type || typeOf(src) === b.type);
  if (f.sources?.length && !taken.length) throw new Error(b.type === 'movie' ? 'Cette bibliothèque ne prend que des films' : 'Cette bibliothèque ne prend que des séries');
  const sources = taken.map((src) => {
    const known = !src.lib && a.addons?.[src.addonId];
    if (known) b.addons = { ...b.addons, [src.addonId]: b.addons?.[src.addonId] || known };
    return { ...src };
  });
  const put = (c, folders) => {
    if (c.customTitle) c.data = { ...c.data, title: c.customTitle };
    delete c.customTitle;
    store({ ...c.data, folders }, { manual: true });
  };
  libraryImages.copyTarget(a, folderId, b, id);
  put(b, [...b.data.folders, { ...f, id, sources }]);
  if (orderOf(a, folderId)) b.sorts = { ...b.sorts, [id]: orderOf(a, folderId) };
  if (move) {
    libraryImages.moveTargets(a, new Map([folderId, ...(f.sources || []).map((_, i) => `${folderId}:${i}`)].map((t) => [t, null])));
    put(a, a.data.folders.filter((x) => x !== f));
    libraryImages.dropAuto(a, '');
    pruneSorts(a);
  }
  config.save();
  log(`groupe « ${f.title} » ${move ? 'deplace' : 'copie'} de « ${a.title} » vers « ${b.title} »`);
  return id;
}

// ---- Version propre a un profil ----------------------------------------------------------------------

const viewKey = (id) => `${ADDON_URL}|nuviocol|col:${id}`;

/**
 * Theme que ce profil peut modifier sans rien changer aux autres : le sien, ou une copie de celui du
 * serveur, qui le remplace chez lui. La copie garde l'id que les apps connaissent (ref) et ceux des
 * groupes : noms, ordre, masquage et images du profil ne bougent pas. id MAIN_ID : les groupes de Films
 * et de Series. Renvoie { c, fresh } (fresh : la copie vient d'etre faite), ou null.
 */
function personal(p, id) {
  const main = id === MAIN_ID || id === mainIdOf(p);
  const c = main ? byId(MAIN_ID) : byId(id);
  const mine = main ? byId(mainIdOf(p)) : c?.owner === p.id ? c : versionOf(p.id, id);
  if (mine) return { c: mine, fresh: false };
  if (!main && (!c || c.owner || !(p.collections || []).includes(id))) return null;
  const now = Date.now();
  const rawId = main ? mainIdOf(p) : `stremfin-${crypto.randomBytes(8).toString('hex')}`;
  const title = c?.title || 'Films et séries';
  const data = { autoTile: true, folders: [], ...JSON.parse(JSON.stringify(c?.data || {})), id: rawId, title };
  const d = { id: main ? rawId : newId(rawId), owner: p.id, origin: { manual: true }, data, title, rev: revOf(data), importedAt: now, updatedAt: now };
  if (main) d.main = true;
  else Object.assign(d, { from: c.id, ref: c.ref || c.id, type: c.type });
  for (const k of ['sorts', 'addons']) if (c?.[k]) d[k] = JSON.parse(JSON.stringify(c[k]));
  all().push(d);
  if (c) {
    for (const t of ['', ...Object.keys(c.images || {})]) libraryImages.copyTarget(c, t, d, t);
    libraryImages.copyAuto(c, d);
  }
  if (!main) {
    p.collections = p.collections.map((x) => (x === c.id ? d.id : x));
    // Reglages gardes au nom du theme lui-meme (anciens profils) : ils valent aussi pour la copie.
    const conf = require('./layout').of(p).catalogs?.[viewKey(c.id)];
    if (conf) {
      const { image, card, auto, ...rest } = conf;
      p.catalogs = { ...p.catalogs, [viewKey(d.id)]: rest };
    }
    for (const k of ['catalogOrder', 'myMediaExcludes', 'latestExcludes']) {
      if (p[k]?.includes(viewKey(c.id))) p[k] = p[k].flatMap((x) => (x === viewKey(c.id) ? [x, viewKey(d.id)] : [x]));
    }
  }
  config.save();
  return { c: d, fresh: true };
}

/** Le profil abandonne sa version : celle du serveur, si elle existe encore, reprend sa place. */
function dropPersonal(p, d) {
  const back = d.from && byId(d.from) ? [d.from] : [];
  if (!d.main) p.collections = (p.collections || []).flatMap((x) => (x === d.id ? back : [x]));
  remove(d.id);
}

/** Themes que ce profil peut ajouter : ceux du serveur qu'il n'a pas, puis ceux fournis avec Stremfin. */
function available(p) {
  const has = new Set(p.collections || []);
  const server = all()
    .filter((c) => !c.owner && !isMain(c) && !has.has(c.id) && !versionOf(p.id, c.id))
    .map((c) => ({ id: c.id, rev: c.rev, title: c.title, type: c.type, folders: (c.data.folders || []).length }));
  const builtin = require('./tmdb').enabled() ? builtins().filter((x) => x.state === 'absent') : [];
  return [...server, ...builtin.map(({ rawId, title, type, folders, cover }) => ({ rawId, title, type, folders, cover }))];
}

/** Ajoute des themes a ce seul profil : ids du serveur, et rawIds des bibliotheques fournies. */
function give(p, ids, rawIds) {
  const wanted = new Set([...(ids || []), ...(rawIds || [])].map(String));
  const list = available(p).filter((x) => wanted.has(x.id || x.rawId));
  if (!list.length) throw new Error('Aucune bibliothèque choisie');
  const raws = list.filter((x) => x.rawId).map((x) => x.rawId);
  const added = [...list.filter((x) => x.id).map((x) => x.id), ...(raws.length ? addBuiltins(raws) : [])];
  p.collections = [...(p.collections || []), ...added];
  config.save();
  return added;
}

/**
 * Image d'un dossier ou d'une liste pour l'admin (celle des apps) : choisie, fournie par la
 * collection, generee, sinon celle du premier titre en attendant.
 */
async function thumbUrl(c, target) {
  const [folderId, index] = String(target).split(':');
  const own = target ? customImage(c, target) : imageOf(c);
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
  prune();
  config.save();
  return true;
}

/** Oublie la place, les noms et les images des themes supprimes, dans toutes les organisations. */
function prune() {
  const gone = (k) => {
    if (/^lib:col:/.test(k)) return !all().some((c) => (c.type ? [c.type] : TYPES).some((t) => k === `lib:${libIdOf(c, t)}`));
    const m = /^stremfin:\/\/collections\|nuviocol\|col:(.+)$/.exec(k);
    return !!m && !byId(m[1]);
  };
  let n = 0;
  for (const h of [config.get().libraryDefaults, ...config.get().profiles].filter(Boolean)) {
    const keys = Object.keys(h.catalogs || {}).filter(gone);
    libraryImages.forget(h, keys);
    n += keys.length;
    if (Array.isArray(h.catalogOrder) && h.catalogOrder.some(gone)) {
      h.catalogOrder = h.catalogOrder.filter((k) => !gone(k));
      n++;
    }
  }
  return n;
}

/** Attribue une collection a la liste de profils donnee (et la retire des autres). Un profil qui en a sa propre version la garde. */
function assign(id, profileIds) {
  if (!byId(id)) return false;
  const owner = byId(id).owner;
  // Collection d'un utilisateur : seulement pour lui.
  const keep = new Set((profileIds || []).map(String).filter((x) => !owner || x === owner));
  for (const p of config.get().profiles) {
    const list = (p.collections || []).filter((x) => x !== id);
    if (keep.has(p.id) && !versionOf(p.id, id)) list.push(id);
    p.collections = list;
  }
  config.save();
  return true;
}

/** Au demarrage : conversion (une fois), puis version de Stremfin des bibliotheques fournies. */
async function start() {
  try {
    await convert();
    if (prune()) config.save();
    refresh();
  } catch (e) {
    log(`demarrage KO : ${e.message}`);
  }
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

/** Image a une adresse http(s), ou fournie avec Stremfin. */
function safeUrl(u) {
  return /^(https?:\/\/\S+|\/stremfin\/collections\/[\w.-]+)$/i.test(String(u || '')) ? String(u) : null;
}

/**
 * Adresse du manifest d'une source "addon" : addon du serveur (lib), ou, pour une ancienne liste venue
 * d'un .json, adresse gardee avec le theme, donnee par la source, ou addon de meme id d'un profil.
 */
function addonManifestUrl(src, c) {
  if (src.lib) return libOf(src)?.url || null;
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
    const def = libOf(src)?.manifest?.catalogs?.find((k) => k.type === src.type && k.id === src.catalogId);
    const hasSkip = !def || require('./catalog').extrasOf(def).some((e) => e.name === 'skip');
    return { key: `csrc|${url}|${src.type}|${src.catalogId}|${genre || ''}`, addonUrl: url, type: src.type, catId: src.catalogId, hasSkip, defaultGenre: genre };
  }
  if (provider === 'tmdb') {
    return { key: `csrc|${c.id}|${c.rev}|${folderId}|${i}`, addonUrl: ADDON_URL, type: mediaTypeOf(src), catId: `src:${c.id}:${folderId}:${i}`, hasSkip: true, warmMax: TMDB_WARM };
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
  const name = String(src.title || (src.provider === 'tmdb' ? 'TMDB' : ''));
  const kind = (LIST_KIND[config.get().settings.language] || LIST_KIND.en)[src.list];
  if (kind) return `${name} : ${kind}`;
  if (src.provider === 'tmdb') return name;
  return String(src.title || src.catalogName || c.addons?.[src.addonId]?.catalogs?.[`${src.type}|${src.catalogId}`] || src.catalogId);
}

// ---- Addon virtuel ------------------------------------------------------------------------------

/** Image choisie dans l'interface pour un dossier ("dossier") ou un sous-dossier ("dossier:n"). */
const customImage = (c, target) => c.images?.[target]?.image || null;

/** Image fournie avec Stremfin pour une bibliotheque, tant qu'elle porte le nom ecrit dessus. */
const tileImage = (data, title) => (data.tile && data.tile.name === title ? safeUrl(data.tile.image) : null);

/** Image d'origine d'un theme (bibliotheque fournie, ancien .json) : son fond, sinon celui de son premier groupe. */
function ownImageOf(c) {
  const tile = tileImage(c.data, c.title);
  if (tile) return tile;
  // Tuile generee par Stremfin (jaquettes et nom), sauf image choisie.
  if (c.data.autoTile) return safeUrl(c.data.backdropImageUrl);
  const f = (c.data.folders || [])[0] || {};
  return safeUrl(c.data.backdropImageUrl) || safeUrl(f.heroBackdropUrl) || safeUrl(f.coverImageUrl);
}

/** Image de la bibliotheque ("Mes medias") : celle choisie dans l'interface, sinon la sienne. */
function imageOf(c) {
  return c.image || ownImageOf(c);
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
  const order = c && orderOf(c, folderId) ? `|${orderOf(c, folderId)}` : '';
  if (type) return { key: `colt|${colId}|${c?.rev || ''}|${folderId}|${type}${order}`, addonUrl: ADDON_URL, type, catId: `colt:${colId}:${folderId}:${type}`, hasSkip: true, warmMax: folderWarmMax(c, folderId) };
  return { key: `colf|${colId}|${c?.rev || ''}|${folderId}${order}`, addonUrl: ADDON_URL, type: 'movie', catId: `colf:${colId}:${folderId}`, hasSkip: true, warmMax: folderWarmMax(c, folderId) };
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

// Ordres au choix pour les titres d'un groupe (src/tmdb.js) ; sans choix : ses listes en alternance.
const SORTS = ['popular', 'recent', 'rating', 'oldest', 'name'];

/** Ordre choisi pour un groupe, ou null. Garde a part du contenu (c.sorts) : une bibliotheque fournie suit toujours Stremfin. */
const orderOf = (c, folderId) => (SORTS.includes(c.sorts?.[folderId]) ? c.sorts[folderId] : null);

/** Choisit l'ordre des titres d'un ou plusieurs groupes ("" : celui de leurs listes). */
function setSort(id, folderIds, sort) {
  const c = byId(id);
  const known = new Set((c?.data.folders || []).map(fid));
  if (!Array.isArray(folderIds) || !folderIds.length || !folderIds.every((x) => known.has(x))) throw new Error('Bibliothèque ou groupe introuvable');
  if (sort && !SORTS.includes(sort)) throw new Error('Ordre inconnu');
  c.sorts = { ...c.sorts, ...Object.fromEntries(folderIds.map((x) => [x, sort || undefined])) };
  pruneSorts(c);
  config.save();
}

/** Oublie l'ordre des groupes disparus. */
function pruneSorts(c) {
  if (!c.sorts) return;
  const known = new Set((c.data.folders || []).map(fid));
  c.sorts = Object.fromEntries(Object.entries(c.sorts).filter(([k, v]) => v && known.has(k)));
  if (!Object.keys(c.sorts).length) delete c.sorts;
}

/**
 * Contenu d'un dossier : ses sources fusionnees en alternance, sans doublons, ou dans l'ordre choisi.
 * Une liste d'addon garde toujours son ordre : elle alterne avec les listes TMDB, triees ensemble.
 * partial : une source n'a rien donne (addon qui prepare encore sa liste), a refaire bientot.
 */
function folderPage(c, folderId, skip, type) {
  const list = folderCatalogs(c, folderId, type);
  const order = orderOf(c, folderId);
  const sorted = order ? list.filter((x) => x.src.provider === 'tmdb') : [];
  if (sorted.length && sorted.length === list.length) return orderedPage(c, folderId, skip, type);
  const views = list.filter((x) => !sorted.includes(x)).map((x) => x.view);
  if (sorted.length) views.unshift({ key: `cols|${c.id}|${c.rev}|${folderId}|${type || ''}|${order}`, addonUrl: ADDON_URL, type: type || 'movie', catId: `cols:${c.id}:${folderId}:${type || ''}`, hasSkip: true });
  return require('./catalog').mergeViews(views, skip, { pageSize: PAGE, max: maxItems() });
}

/** Listes TMDB d'un groupe, reunies dans l'ordre choisi. */
function orderedPage(c, folderId, skip, type) {
  const sources = folderCatalogs(c, folderId, type).filter((x) => x.src.provider === 'tmdb').map((x) => x.src);
  return require('./tmdb').orderedSources(sources, orderOf(c, folderId), skip, PAGE);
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
  if (kind === 'cols') return orderedPage(c, folderId, skip, index);
  if (kind === 'src') {
    const src = (c.data.folders || []).find((f) => fid(f) === folderId)?.sources?.[Number(index)];
    if (src?.provider === 'tmdb') return require('./tmdb').collectionSource(src, skip);
  }
  return { metas: [] };
}

// ---- Pour l'interface -------------------------------------------------------------------------

function sourceLabel(src, c) {
  const provider = src.provider || 'addon';
  if (provider === 'tmdb') return { provider, title: catalogName(c, src), label: catalogName(c, src), from: 'TMDB', type: mediaTypeOf(src), needsKey: !require('./tmdb').enabled() };
  const lib = libOf(src);
  const genre = src.genre && src.genre !== 'None' ? ` · ${src.genre}` : '';
  const a = c.addons?.[src.addonId];
  const name = lib?.name || lib?.manifest?.name || src.addonName || a?.name || src.addonId || 'Addon';
  return { provider, title: catalogName(c, src), label: `${name} · ${catalogName(c, src)}${genre}`, from: `${name}${genre}`, type: src.type, broken: !addonManifestUrl(src, c) };
}

function describe(c) {
  return {
    id: c.id,
    title: c.title,
    // "movie" ou "series" (null : groupes de Films et de Series).
    type: c.type || null,
    // Fournie avec Stremfin (et suivie), ou creee ou modifiee dans l'admin.
    kind: c.origin?.builtin ? 'stremfin' : 'manual',
    // Bibliotheque de Stremfin modifiee dans l'admin : elle peut revenir a sa version.
    rawId: String(c.data.id),
    restorable: !c.origin?.builtin && builtinIds().has(String(c.data.id)),
    // Creee par un utilisateur : seul son profil l'a.
    owner: c.owner || null,
    // Version d'un profil : theme du serveur dont elle vient, s'il existe encore.
    from: c.from && byId(c.from) ? c.from : null,
    copy: !!c.from,
    // Profils qui ont leur propre version de celui-ci.
    versions: c.owner ? [] : all().filter((x) => x.from === c.id).map((x) => x.owner),
    ownerName: c.owner ? config.getProfile(c.owner)?.name || '?' : null,
    // Image de la tuile : choisie ici, sinon la sienne, sinon celle generee.
    image: c.image || null,
    ownImage: ownImageOf(c),
    autoImage: autoImageOf(c, ''),
    rev: c.rev,
    folders: (c.data.folders || []).map((f) => {
      const id = fid(f);
      return {
        id,
        title: String(f.title || ''),
        image: customImage(c, id),
        ownImage: safeUrl(f.coverImageUrl) || safeUrl(f.heroBackdropUrl),
        autoImage: autoImageOf(c, id),
        // Ordre des titres (pas pour un groupe fait seulement de listes d'addon).
        sort: orderOf(c, id) || '',
        sortable: (f.sources || []).some((src) => src.provider === 'tmdb'),
        sources: (f.sources || []).map((src, i) => ({ ...sourceLabel(src, c), index: i }))
      };
    }),
    profiles: config.get().profiles.filter((p) => (p.collections || []).includes(c.id)).map((p) => p.id)
  };
}

let rawIds = null;
const builtinIds = () => (rawIds ||= new Set(readBuiltins().map((raw) => String(raw.id))));

/** Themes pour l'interface, sans celui, reserve, des groupes de Films et Series. */
function list() {
  return all().filter((c) => !isMain(c)).map(describe);
}

/** Groupes ajoutes a Films et Series (meme forme qu'un theme) : ceux du serveur, ou ceux que voit un profil. */
function mainTheme(profile = null) {
  const c = profile ? mainOf(profile) : byId(MAIN_ID);
  return c ? { ...describe(c), own: !!c.owner } : { id: MAIN_ID, title: '', kind: 'manual', rev: '', folders: [], profiles: [] };
}

/** La cible d'image existe-t-elle ? ("" collection, "dossier", "dossier:n" sous-dossier) */
function imageTarget(c, target) {
  if (!target) return true;
  const [folder, index] = String(target).split(':');
  const list = folderCatalogs(c, folder);
  if (!(c.data.folders || []).some((f) => fid(f) === folder)) return false;
  return index === undefined || (list.length > 1 && list.some((x) => x.index === Number(index)));
}

module.exports = { ADDON_URL, MAIN_ID, isMain, mainOf, versionOf, personal, dropPersonal, available, give, libIdOf, builtinImage, builtins, addBuiltins, addonChoices, saveManual, transferGroup, setSort, thumbUrl, tileOf, imageTarget, list, mainTheme, remove, assign, start, addon, folderView, typedFolders, folderMetas, subfolders, sourceViewOf, warmViews, catalog, byId, imageOf, generationSpec };
