// Liens d'invitation : l'admin cree un lien a usage unique ; la personne qui l'ouvre cree son profil
// Stremfin (copie d'un profil modele, ou profil vierge), utilisable dans les apps Jellyfin, Emby et
// Plex, puis le configure pas a pas (voir setup.js) avec ce que l'admin propose dans l'invitation.
// Seule l'empreinte du jeton est gardee (config.invites) : le lien s'affiche une seule fois.
const crypto = require('crypto');
const config = require('./config');

const DAY = 86400000;
const DURATIONS = [1, 7, 30];
const KEEP_DONE = 30 * DAY; // liens utilises ou expires gardes 30 jours dans la liste

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function list() {
  return config.get().invites || [];
}

function save(invites) {
  config.get().invites = invites;
  config.save();
}

function stateOf(inv, now = Date.now()) {
  if (inv.usedAt) return 'used';
  if (now > inv.expiresAt) return 'expired';
  return 'pending';
}

/** Liste pour l'admin (sans empreinte), en retirant les vieux liens termines. */
function view() {
  const now = Date.now();
  const kept = list().filter((i) => stateOf(i, now) === 'pending' || now - (i.usedAt || i.expiresAt) < KEEP_DONE);
  if (kept.length !== list().length) save(kept);
  return kept
    .map((i) => ({
      id: i.id,
      note: i.note || '',
      createdAt: i.createdAt,
      expiresAt: i.expiresAt,
      usedAt: i.usedAt || null,
      state: stateOf(i, now),
      maxStreams: i.maxStreams ?? null,
      addonMode: i.addonMode || null,
      template: i.template ? config.getProfile(i.template)?.name || null : null,
      profile: i.profileId ? config.getProfile(i.profileId)?.name || null : null
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Nouveau lien : renvoie le jeton (a mettre dans l'adresse, affiche une seule fois). */
function create({ template = null, days = 7, note = '', offers = null, maxStreams = null, addonMode = null } = {}) {
  if (template && !config.getProfile(template)) throw Object.assign(new Error('Profil modèle introuvable'), { status: 400 });
  if (addonMode && !config.MODES.includes(addonMode)) throw Object.assign(new Error('Mode de connexion invalide'), { status: 400 });
  const d = DURATIONS.includes(Number(days)) ? Number(days) : 7;
  const token = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const inv = { id: crypto.randomBytes(6).toString('hex'), hash: sha256(token), createdAt: now, expiresAt: now + d * DAY, template: template || null, note: String(note || '').trim().slice(0, 60), offers: require('./setup').cleanOffers(offers), maxStreams: config.cleanStreams(maxStreams), addonMode: addonMode || null, usedAt: null, profileId: null };
  save([...list(), inv]);
  return { id: inv.id, token };
}

function revoke(id) {
  const before = list();
  const after = before.filter((i) => i.id !== id);
  if (after.length === before.length) return false;
  save(after);
  return true;
}

/** Invitation encore valable pour ce jeton, ou null. */
function find(token) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token || ''))) return null;
  const h = sha256(token);
  const inv = list().find((i) => i.hash === h);
  return inv && stateOf(inv) === 'pending' ? inv : null;
}

/** Ce que la page d'invitation affiche (rien de sensible). */
function describe(token) {
  const inv = find(token);
  if (!inv) return null;
  const c = config.get();
  return { serverName: c.settings.serverName || 'Stremfin', note: inv.note || '', expiresAt: inv.expiresAt, address: c.settings.publicUrl || '', plex: !!(c.plex.enabled && c.plex.serverToken) };
}

/** Utilise le lien : cree le profil (copie du modele ou vierge). Renvoie le profil. */
function use(token, name, password) {
  const inv = find(token);
  if (!inv) throw Object.assign(new Error('Ce lien d’invitation n’est plus valable'), { status: 410 });
  const tpl = inv.template && config.getProfile(inv.template);
  const p = tpl ? config.duplicateProfile(tpl.id, name, password) : config.addProfile(name, password);
  // Lectures en meme temps choisies dans l'invitation ; sinon celles du modele, ou par defaut.
  if (inv.maxStreams != null) config.updateProfile(p.id, { maxStreams: inv.maxStreams });
  inv.usedAt = Date.now();
  inv.profileId = p.id;
  save(list());
  // Configuration guidee, avec ce que l'admin propose a cette personne.
  require('./setup').open(p, inv.offers, inv.addonMode);
  return p;
}

module.exports = { view, create, revoke, find, describe, use, DURATIONS };
