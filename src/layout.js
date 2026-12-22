// Organisation des bibliotheques : celle par defaut (page Bibliotheques de l'admin), suivie par
// tous les profils, ou celle d'un profil qui l'a personnalisee depuis son espace (ou une app).
// Organisation = reglages des catalogues et bibliotheques (nom, actif, rangees, image : cles de
// profile.catalogs), ordre (catalogOrder), bibliotheques masquees (myMediaExcludes) et sans
// rangee d'accueil (latestExcludes).
// Le defaut couvre toutes les sources du serveur ; un profil n'en voit que les siennes, et garde
// ses propres reglages pour ce que le defaut ne connait pas (addon installe sur ce seul profil).
const config = require('./config');

const DEFAULT_ID = 'default';
// Reglages d'un catalogue ou d'une bibliotheque pris dans le defaut.
const FIELDS = ['name', 'enabled', 'rows', 'image'];

/** Reglages par defaut (objet garde dans la config), ou null s'il n'y en a pas encore. */
function defaults() {
  return config.get().libraryDefaults || null;
}

function isDefaultHolder(p) {
  return !!p && (p.id === DEFAULT_ID || p.isDefault);
}

/** Le profil suit-il l'organisation par defaut ? */
function followsDefault(profile) {
  return !!defaults() && !isDefaultHolder(profile) && profile?.libraryLayout !== 'custom';
}

/**
 * Reglages effectifs d'un profil (objet a lire seulement) : le profil lui-meme s'il a sa propre
 * organisation, sinon le defaut applique a ses sources.
 */
function effective(profile) {
  if (!followsDefault(profile)) return profile;
  const d = defaults();
  const catalogs = { ...(profile.catalogs || {}) };
  for (const [k, v] of Object.entries(d.catalogs || {})) {
    const e = { ...(catalogs[k] || {}) };
    for (const f of FIELDS) {
      if (v?.[f] !== undefined) e[f] = v[f];
      else delete e[f];
    }
    catalogs[k] = e;
  }
  const order = d.catalogOrder || [];
  const own = (list) => (list || []).filter((k) => !String(k).startsWith('lib:'));
  return {
    ...profile,
    catalogs,
    catalogOrder: [...order, ...(profile.catalogOrder || []).filter((k) => !order.includes(k))],
    // Bibliotheques ("lib:...") : celles du defaut ; le reste (TV en direct...) reste au profil.
    myMediaExcludes: [...own(profile.myMediaExcludes), ...(d.myMediaExcludes || []).filter((k) => String(k).startsWith('lib:'))],
    latestExcludes: [...own(profile.latestExcludes), ...(d.latestExcludes || []).filter((k) => String(k).startsWith('lib:'))]
  };
}

const memo = new WeakMap();
/** effective(), garde en cache jusqu'au prochain enregistrement des reglages. */
function of(profile) {
  if (!profile || !followsDefault(profile)) return profile;
  const m = memo.get(profile);
  if (m && m.rev === config.revision()) return m.eff;
  const eff = effective(profile);
  memo.set(profile, { rev: config.revision(), eff });
  return eff;
}

/** Le profil prend sa propre organisation, copiee de celle qu'il suit (avant de la modifier). */
function makeCustom(profile) {
  if (!followsDefault(profile)) return profile;
  const eff = effective(profile);
  profile.catalogs = JSON.parse(JSON.stringify(eff.catalogs));
  profile.catalogOrder = [...eff.catalogOrder];
  profile.myMediaExcludes = [...eff.myMediaExcludes];
  profile.latestExcludes = [...eff.latestExcludes];
  profile.libraryLayout = 'custom';
  return profile;
}

/** Le profil revient a l'organisation par defaut (ses propres reglages restent, inutilises). */
function useDefault(profile) {
  delete profile.libraryLayout;
  config.save();
}

/** Objet des reglages par defaut (cree vide au besoin). */
function holder() {
  const s = config.get();
  if (!s.libraryDefaults) s.libraryDefaults = { id: DEFAULT_ID, catalogs: {}, catalogOrder: [], myMediaExcludes: [], latestExcludes: [] };
  return s.libraryDefaults;
}

/**
 * Profil "par defaut" pour calculer et regler l'organisation par defaut : toutes les sources des
 * profils (addons, collections, sources IPTV) et les reglages par defaut. catalogs est l'objet du
 * defaut lui-meme (les images s'y enregistrent) ; les listes se recopient avec commit().
 */
function defaultProfile() {
  const h = holder();
  const profiles = config.get().profiles.filter((p) => !p.disabled);
  const addons = new Map();
  const cols = new Set();
  const iptv = new Map();
  for (const p of profiles) {
    for (const a of p.addons || []) {
      if (a.enabled === false || !a.manifest) continue;
      const cur = addons.get(a.url);
      if (!cur || (cur.catalogsHidden && !a.catalogsHidden)) addons.set(a.url, a);
    }
    // Sans les collections privees : elles ne concernent que leur proprietaire.
    for (const c of p.collections || []) if (!config.get().collections.find((x) => x.id === c)?.owner) cols.add(c);
    for (const s of p.iptv || []) if (s.enabled !== false && !iptv.has(s.lib)) iptv.set(s.lib, s);
  }
  return {
    ...h,
    id: DEFAULT_ID,
    isDefault: true,
    name: 'default',
    addons: [...addons.values()],
    collections: [...cols],
    iptv: [...iptv.values()],
    catalogs: h.catalogs,
    catalogOrder: [...(h.catalogOrder || [])],
    myMediaExcludes: [...(h.myMediaExcludes || [])],
    latestExcludes: [...(h.latestExcludes || [])]
  };
}

/** Recopie les listes reglees sur le profil par defaut dans les reglages par defaut. */
function commit(dp) {
  const h = holder();
  h.catalogs = dp.catalogs;
  h.catalogOrder = dp.catalogOrder;
  h.myMediaExcludes = dp.myMediaExcludes;
  h.latestExcludes = dp.latestExcludes;
  config.save();
}

/** Ce que voient les apps avec l'organisation suivie (pour comparer deux organisations). */
function signature(profile) {
  const catalog = require('./catalog');
  const libraries = require('./libraries');
  const eff = of(profile);
  const pos = catalog.positionOf(profile);
  const cats = catalog
    .allCatalogs(profile)
    .map((c, i) => ({ c, i }))
    .sort((a, b) => pos(a.c) - pos(b.c) || a.i - b.i)
    .map(({ c }) => [c.key, catalog.isEnabled(profile, c), eff.catalogs?.[c.key]?.name || ''])
    .filter((x) => x[1]);
  const libs = libraries.forAdmin(profile).map((l) => [l.key, l.name, !!l.hidden, l.latest !== false, l.image || '', l.rows.map((r) => [r.id, r.name, !!r.hidden])]);
  return JSON.stringify({ cats, libs });
}

/**
 * Premier demarrage avec l'organisation par defaut : elle reprend celle du premier profil actif ;
 * les autres profils la suivent s'ils voient la meme chose, sinon ils gardent la leur.
 */
function init() {
  const s = config.get();
  if (s.libraryDefaults) return;
  const base = s.profiles.find((p) => !p.disabled) || s.profiles[0];
  if (!base) return;
  const copy = (v) => JSON.parse(JSON.stringify(v || []));
  const lib = (list) => copy(list).filter((k) => String(k).startsWith('lib:'));
  const before = new Map(s.profiles.map((p) => [p.id, signature({ ...p, libraryLayout: 'custom' })]));
  s.libraryDefaults = { id: DEFAULT_ID, catalogs: JSON.parse(JSON.stringify(base.catalogs || {})), catalogOrder: copy(base.catalogOrder), myMediaExcludes: lib(base.myMediaExcludes), latestExcludes: lib(base.latestExcludes) };
  const summary = [];
  for (const p of s.profiles) {
    delete p.libraryLayout;
    memo.delete(p);
    if (signature(p) !== before.get(p.id)) p.libraryLayout = 'custom';
    summary.push(`${p.name} : ${p.libraryLayout === 'custom' ? 'personnalisée' : 'par défaut'}`);
  }
  config.save();
  console.log(new Date().toISOString(), `[bibliotheques] organisation par défaut reprise de « ${base.name} » (${summary.join(', ')})`);
}

/** Profil (ou profil par defaut) d'un identifiant. */
function profileOf(id) {
  return id === DEFAULT_ID ? defaultProfile() : config.getProfile(id);
}

module.exports = { init, signature, of, DEFAULT_ID, defaults, followsDefault, effective, makeCustom, useDefault, holder, defaultProfile, commit, profileOf, isDefaultHolder };
