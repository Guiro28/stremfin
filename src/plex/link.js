// Compte Plex d'un profil : la personne se connecte elle-meme a plex.tv (code PIN), Stremfin lit
// son compte, l'invite dans le foyer Plex du proprietaire, accepte l'invitation avec son jeton
// (oublie aussitot, jamais enregistre ni ecrit dans le journal) et associe le compte au profil.
// Le compte du proprietaire ne passe pas par la : l'admin l'associe directement a un profil.
const config = require('../config');
const plextv = require('./plextv');
const auth = require('./auth');

// Codes PIN en cours, par profil.
const pins = new Map();

function log(...a) {
  console.log(new Date().toISOString(), '[plex]', ...a);
}

function plexCfg() {
  return config.get().plex;
}

function serverName() {
  return config.get().settings.serverName || 'Stremfin';
}

function savePlex(patch) {
  Object.assign(config.get().plex, patch);
  config.save();
}

class LinkError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function assertReady() {
  const p = plexCfg();
  if (!p.enabled || !p.serverToken) throw new LinkError(400, "Le serveur Plex n'est pas activé ou pas rattaché à un compte Plex");
  return p;
}

/** Comptes Plex associes a un profil (sans jeton), pour l'admin et l'espace utilisateur. */
function accountsOf(profileId) {
  const p = plexCfg();
  const known = new Map(auth.listAccounts().map((a) => [a.id, a]));
  const info = p.accountInfo || {};
  return Object.entries(p.accounts || {})
    .filter(([, v]) => v === profileId)
    .map(([k]) => {
      const id = Number(k);
      const a = known.get(id) || {};
      const i = info[id] || {};
      return {
        id,
        name: a.name || i.name || String(id),
        thumb: a.thumb || i.thumb || '',
        owner: id === p.ownerId,
        home: id === p.ownerId || !!a.home || !!i.home
      };
    });
}

/** Associe un compte Plex a un profil (un compte ne va qu'a un seul profil). */
function assign(accountId, profileId, info) {
  const p = plexCfg();
  const accounts = { ...(p.accounts || {}), [accountId]: profileId };
  const accountInfo = { ...(p.accountInfo || {}) };
  if (info) accountInfo[accountId] = { ...(accountInfo[accountId] || {}), ...info };
  savePlex({ accounts, accountInfo });
}

/** Le compte du proprietaire regarde avec ce profil (admin seulement). */
function assignOwner(profileId) {
  const p = assertReady();
  assign(p.ownerId, profileId, { name: p.ownerName, thumb: p.ownerThumb, home: true });
  return accountsOf(profileId);
}

/** Demarre la liaison : lien plex.tv et code a valider par la personne. */
async function start(profileId) {
  const p = assertReady();
  const pin = await plextv.createPin(p, serverName());
  pins.set(profileId, { pin, expiresAt: pin.expiresAt });
  return { url: pin.url, code: pin.code, expiresAt: pin.expiresAt };
}

/** Le compte rejoint le foyer du proprietaire. Renvoie { home, warning }. */
async function joinHome(p, name, user, userToken) {
  try {
    const members = await plextv.homeUsers(p, name);
    if (members.some((m) => m.id === user.id)) return { home: true };
    await plextv.inviteHome(p, name, user.username || user.title);
    const accepted = await plextv.acceptHomeInvite(p, name, userToken, p.ownerId);
    return accepted ? { home: true } : { home: false, warning: 'invite' };
  } catch (e) {
    log(`foyer Plex : ajout de ${user.username || user.id} impossible :`, e.message);
    return { home: false, warning: 'refused', detail: e.message };
  }
}

/**
 * Etat de la liaison en cours : waiting, expired, linked (avec le compte) ou error.
 * admin : l'admin peut deplacer un compte deja lie a un autre profil.
 */
async function poll(profileId, { admin = false } = {}) {
  const pend = pins.get(profileId);
  if (!pend) return { state: 'none' };
  if (Date.now() > pend.expiresAt) {
    pins.delete(profileId);
    return { state: 'expired' };
  }
  const p = assertReady();
  const name = serverName();
  const token = await plextv.checkPin(p, name, pend.pin);
  if (!token) return { state: 'waiting' };
  pins.delete(profileId);
  try {
    const user = await plextv.user(plextv.appIdent(p, name), token);
    if (user.id === p.ownerId) {
      if (!admin) return { state: 'error', error: 'Ce compte Plex est celui du propriétaire du serveur : seul l’admin peut l’associer à un profil.' };
      return { state: 'linked', accounts: assignOwner(profileId) };
    }
    const current = p.accounts?.[user.id];
    if (!admin && current && current !== 'none' && current !== profileId) {
      return { state: 'error', error: 'Ce compte Plex est déjà lié à un autre profil.' };
    }
    const joined = await joinHome(p, name, user, token);
    assign(user.id, profileId, { name: user.title || user.username, thumb: user.thumb, home: joined.home });
    log(`compte Plex ${user.username || user.id} lié au profil ${config.getProfile(profileId)?.name || profileId}${joined.home ? ' (foyer Plex)' : ''}`);
    await auth.sync().catch(() => {});
    return { state: 'linked', accounts: accountsOf(profileId), warning: joined.warning || null };
  } finally {
    // Appareil "Stremfin (liaison)" retire du compte de la personne ; son jeton est ensuite oublie.
    plextv.forgetLinkDevice(p, name, token).catch(() => {});
  }
}

/**
 * Delie un compte d'un profil. removeFromHome (admin) : le retire aussi du foyer Plex.
 * Le compte du proprietaire revient au profil par defaut.
 */
async function unlink(profileId, accountId, { removeFromHome = false } = {}) {
  const p = plexCfg();
  if (p.accounts?.[accountId] !== profileId) throw new LinkError(404, 'Ce compte Plex n’est pas lié à ce profil');
  const accounts = { ...p.accounts };
  delete accounts[accountId];
  savePlex({ accounts });
  let removed = false;
  if (removeFromHome && accountId !== p.ownerId && p.serverToken) {
    try {
      await plextv.removeHomeUser(p, serverName(), accountId);
      removed = true;
      const accountInfo = { ...(p.accountInfo || {}) };
      if (accountInfo[accountId]) accountInfo[accountId] = { ...accountInfo[accountId], home: false };
      savePlex({ accountInfo });
    } catch (e) {
      log(`foyer Plex : retrait du compte ${accountId} impossible :`, e.message);
      throw new LinkError(502, `Compte délié, mais plex.tv refuse de le retirer du foyer : ${e.message}`);
    }
  }
  await auth.sync().catch(() => {});
  return { accounts: accountsOf(profileId), removed };
}

/** Profil supprime : ses comptes Plex et sa liaison en cours sont oublies. */
function forgetProfile(profileId) {
  pins.delete(profileId);
  const p = plexCfg();
  const accounts = Object.fromEntries(Object.entries(p.accounts || {}).filter(([, v]) => v !== profileId));
  if (Object.keys(accounts).length !== Object.keys(p.accounts || {}).length) savePlex({ accounts });
}

module.exports = { start, poll, unlink, assignOwner, accountsOf, forgetProfile, LinkError };
