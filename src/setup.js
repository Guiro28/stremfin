// Configuration guidee d'un profil (juste apres sa creation, par l'admin ou par un lien
// d'invitation) : addons, bibliotheques a theme et sources IPTV a choisir. L'admin choisit parmi tout ce qui
// est sur le serveur ; un invite, parmi ce que l'admin lui propose dans l'invitation (profile.setup),
// et seulement tant que sa configuration n'est pas terminee. Ce qu'il ajoute lui-meme est a lui.
const config = require('./config');
const addons = require('./addons');
const iptv = require('./iptvSources');
const collections = require('./collections');
const tmdb = require('./tmdb');

const DAY = 86400000;
const TTL = 7 * DAY; // au-dela, les propositions de l'invitation ne sont plus valables
const KINDS = ['addons', 'collections', 'iptv'];
const MAX_OWN = 40; // bibliotheques creees par un utilisateur (sans ses versions de celles du serveur)

const error = (message, status) => Object.assign(new Error(message), { status });

/** Themes du serveur, sans celui, reserve, des groupes de Films et Series. */
const themes = () => config.get().collections.filter((x) => !collections.isMain(x));

/** Propositions d'une invitation : { addons: [id], collections: [id], iptv: [id] }, seulement ce qui existe. */
function cleanOffers(input) {
  const c = config.get();
  const known = {
    addons: new Set(c.addons.map((a) => a.id)),
    collections: new Set(themes().filter((x) => !x.owner).map((x) => x.id)),
    iptv: new Set(c.iptv.filter((s) => !s.owner).map((s) => s.id))
  };
  return Object.fromEntries(KINDS.map((k) => [k, [...new Set(Array.isArray(input?.[k]) ? input[k].map(String) : [])].filter((id) => known[k].has(id))]));
}

const active = (p) => !!p?.setup && Date.now() - p.setup.at < TTL;

/** Ids poses sur le profil. */
const onProfile = {
  addons: (p) => p.addons.map((a) => a.lib),
  collections: (p) => p.collections || [],
  iptv: (p) => (p.iptv || []).map((a) => a.lib)
};

/**
 * Ouvre la configuration d'un invite : propositions de l'admin, et ce que donne deja le profil modele.
 * addonMode : proxy des addons proposes, choisi dans l'invitation (null = celui des Reglages).
 */
function open(p, offers, addonMode = null) {
  const clean = cleanOffers(offers);
  const own = cleanOffers(Object.fromEntries(KINDS.map((k) => [k, onProfile[k](p)])));
  p.setup = { at: Date.now(), offers: Object.fromEntries(KINDS.map((k) => [k, [...new Set([...own[k], ...clean[k]])]])), ...(config.MODES.includes(addonMode) ? { addonMode } : {}) };
  config.save();
}

function done(p) {
  delete p.setup;
  config.save();
}

const offered = (p, kind, id) => active(p) && (p.setup.offers?.[kind] || []).includes(id);

/** Element que la session peut voir sur ce profil. */
function visible(p, admin, kind, id, owner) {
  if (owner) return owner === p.id;
  return admin || onProfile[kind](p).includes(id) || offered(p, kind, id);
}

/** Choix possibles pour un profil (jamais d'adresse ni d'identifiant : seulement les noms). */
function view(p, admin) {
  const c = config.get();
  // can : peut etre coche ou decoche. Un utilisateur garde ce que l'admin lui a donne.
  // Sauf ses bibliotheques, qu'il ajoute et retire librement.
  const can = (kind, id, owner) => admin || kind === 'collections' || owner === p.id || offered(p, kind, id);
  const pick = (kind, list) => {
    const on = new Set(onProfile[kind](p));
    return list.filter((x) => visible(p, admin, kind, x.id, x.owner)).map((x) => ({ id: x.id, on: on.has(x.id), own: !!x.owner, can: can(kind, x.id, x.owner) }));
  };
  const mine = new Set(p.addons.filter((a) => a.own).map((a) => a.lib));
  const libs = new Map(addons.list().map((a) => [a.id, a]));
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const cols = byId(collections.list());
  const srcs = byId(c.iptv);
  const order = (kind) => {
    const on = onProfile[kind](p);
    const rank = (id) => (on.includes(id) ? on.indexOf(id) : on.length);
    return (a, b) => rank(a.id) - rank(b.id);
  };
  return {
    active: active(p),
    tmdb: tmdb.enabled(),
    addons: pick('addons', c.addons).sort(order('addons')).map((x) => {
      const a = libs.get(x.id);
      // Un addon du profil se retire toujours (onglet Addons).
      return { ...x, mine: mine.has(x.id), can: x.can || x.on, name: a.name === a.url ? 'Addon' : a.name, logo: a.logo, description: a.description, ok: a.ok, resources: a.resources, catalogCount: a.catalogCount };
    }),
    // Celle dont le profil a sa propre version n'est pas proposee en plus.
    collections: pick('collections', themes().filter((x) => !collections.versionOf(p.id, x.id))).sort(order('collections')).map((x) => {
      const d = cols.get(x.id);
      return { ...x, title: d.title, type: d.type, kind: d.kind, copy: d.copy, rev: d.rev, folders: d.folders.map((f) => ({ id: f.id, title: f.title, sources: f.sources })) };
    }),
    iptv: pick('iptv', c.iptv).sort(order('iptv')).map((x) => {
      const s = srcs.get(x.id);
      return { ...x, can: x.can || x.on, name: s.name, image: s.image || null, kind: s.kind, channels: require('./iptv/store').counts(s.id).shown };
    })
  };
}

/** Coche ou decoche un addon, une collection ou une source IPTV du serveur pour ce profil. */
function choose(p, admin, { kind, id, on } = {}) {
  const c = config.get();
  if (!KINDS.includes(kind)) throw error('Choix invalide', 400);
  const item = (kind === 'collections' ? themes() : c[kind]).find((x) => x.id === String(id || ''));
  // Ce qui appartient a l'utilisateur se supprime, il ne se decoche pas.
  if (item?.owner) throw error('Choix invalide', 400);
  const has = !!item && onProfile[kind](p).includes(item.id);
  if (!item || !visible(p, admin, kind, item.id, item.owner)) throw error('Accès refusé', 403);
  // Hors propositions, un utilisateur peut toujours retirer ce qu'il a.
  const allowed = admin || offered(p, kind, item.id) || (has && !on);
  if (!allowed) throw error('Accès refusé', 403);
  if (!!on === has || (on && kind === 'collections' && collections.versionOf(p.id, item.id))) return;
  const mode = (offered(p, 'addons', item.id) && p.setup.addonMode) || c.settings.addonMode;
  if (kind === 'collections') p.collections = on ? [...(p.collections || []), item.id] : p.collections.filter((x) => x !== item.id);
  else if (kind === 'addons') {
    if (on) addons.install(p, item, mode);
    else p.addons = p.addons.filter((a) => a.lib !== item.id);
  } else if (on) iptv.assignToProfiles(item.id, [p.id]);
  else iptv.setForProfile(p, item.id, { remove: true });
  config.save();
}

// ---- Bibliotheques d'un profil ------------------------------------------------------------------------
// Tout ce qui est fait depuis un profil, par l'utilisateur ou par l'admin, ne concerne que lui : une
// bibliotheque creee est a lui, et celle du serveur qu'il modifie devient sa version.

/** fn(theme du profil), sur sa version ; faite pour l'occasion, elle est abandonnee si fn echoue. */
async function editCollection(p, id, fn) {
  const v = collections.personal(p, String(id));
  if (!v) throw error('Bibliothèque introuvable', 404);
  try {
    return await fn(v.c);
  } catch (e) {
    if (v.fresh) collections.dropPersonal(p, v.c);
    throw e;
  }
}

/** Cree (id null) ou modifie une bibliotheque a theme depuis un profil. */
async function saveCollection(p, admin, id, body) {
  if (id) return editCollection(p, id, (c) => collections.saveManual(c.id, body, null, admin));
  if (!admin && config.get().collections.filter((c) => c.owner === p.id && !c.from && !c.main).length >= MAX_OWN) throw error(`${MAX_OWN} bibliothèques au plus`, 400);
  const created = collections.saveManual(null, body, p.id, admin);
  p.collections = [...(p.collections || []), created];
  config.save();
  return created;
}

/** Copie ou deplace un groupe entre deux bibliotheques du profil. */
function transferGroup(p, fromId, folderId, toId, move) {
  return editCollection(p, toId, (to) => {
    // Simple copie : la bibliotheque de depart ne change pas.
    if (move) return editCollection(p, fromId, (from) => collections.transferGroup(from.id, folderId, to.id, true));
    const from = collections.isMain({ id: fromId }) ? collections.mainOf(p) : collections.byId(fromId);
    if (!from || !(from.owner ? from.owner === p.id : collections.isMain(from) || (p.collections || []).includes(from.id))) throw error('Bibliothèque introuvable', 404);
    return collections.transferGroup(from.id, folderId, to.id);
  });
}

/** Retire une bibliotheque du profil. La sienne est supprimee ; celle du serveur reste aux autres. */
function removeCollection(p, id) {
  const c = collections.byId(id);
  if (!c || collections.isMain(c) || !(p.collections || []).includes(id) || (c.owner && c.owner !== p.id)) throw error('Bibliothèque introuvable', 404);
  if (c.owner) return collections.remove(id);
  p.collections = p.collections.filter((x) => x !== id);
  config.save();
}

/** Le profil revient a la version du serveur. */
function restoreCollection(p, id) {
  const c = collections.byId(id);
  if (c?.owner !== p.id || !(c.from || c.main)) throw error('Bibliothèque introuvable', 404);
  if (c.from && !collections.byId(c.from)) throw error("La version du serveur n'existe plus", 400);
  collections.dropPersonal(p, c);
}

/** Miniature d'un theme : ceux du serveur, que chacun peut ajouter, et les siens. */
const canSeeCollection = (p, c) => !!p && (!c.owner || c.owner === p.id);

module.exports = { cleanOffers, open, done, active, view, choose, editCollection, saveCollection, transferGroup, removeCollection, restoreCollection, canSeeCollection };
