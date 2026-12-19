// Client plex.tv : lien avec le compte Plex du proprietaire (code PIN), rattachement du serveur,
// publication de ses adresses et bibliotheques, presence "en ligne" et jetons des spectateurs.
// Les apps Plex trouvent un serveur uniquement par plex.tv : sans rattachement, rien n'apparait.
// Les jetons ne sortent jamais vers l'interface ni le journal.
const https = require('https');
const tls = require('tls');
const os = require('os');
const crypto = require('crypto');

const BASE = 'https://plex.tv';
const SERVERS = 'https://servers.plex.tv';
const AUTH_APP = 'https://app.plex.tv/auth';
// Version de PMS annoncee : les apps activent leurs fonctions selon la version du serveur.
const PMS_VERSION = '1.43.4.10903-e5521bd8c';

function log(...a) {
  console.log(new Date().toISOString(), '[plex.tv]', ...a);
}

/** Masque les jetons dans un texte (journal, message d'erreur). */
function redact(s) {
  return String(s || '').replace(/((?:X-Plex-Token|auth_token|token)=)[^&\s"]+/gi, '$1…').replace(/claim-[A-Za-z0-9_-]+/g, 'claim-…');
}

function platform() {
  return { win32: 'Windows', darwin: 'MacOSX', linux: 'Linux' }[process.platform] || process.platform;
}

/** En-tetes X-Plex-* : identite du serveur (provides=server) ou de l'assistant de connexion. */
function headers(ident, token) {
  const h = {
    'X-Plex-Product': ident.product,
    'X-Plex-Version': ident.version,
    'X-Plex-Client-Identifier': ident.clientId,
    'X-Plex-Device-Name': ident.name,
    'X-Plex-Device': platform(),
    'X-Plex-Platform': platform(),
    'X-Plex-Platform-Version': os.release(),
    'User-Agent': `${ident.product}/${ident.version}`
  };
  if (ident.provides) h['X-Plex-Provides'] = ident.provides;
  if (token) h['X-Plex-Token'] = token;
  return h;
}

function serverIdent(plex, name) {
  return { product: 'Plex Media Server', version: PMS_VERSION, clientId: plex.machineId, name: name || 'Stremfin', provides: 'server' };
}

/** Identite de l'assistant : apparait comme "Stremfin" dans les appareils autorises du compte. */
function appIdent(plex, name) {
  return { product: 'Stremfin', version: '1.0', clientId: plex.appClientId, name: `${name || 'Stremfin'} (liaison)`, provides: '' };
}

class PlexTvError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function call(method, url, { ident, token, query, body, contentType, accept = 'application/json', timeout = 15000 } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(query || {})) {
    for (const x of [].concat(v)) u.searchParams.append(k, x);
  }
  const h = { ...headers(ident, token), Accept: accept };
  if (contentType) h['Content-Type'] = contentType;
  let res;
  try {
    res = await fetch(u, { method, headers: h, body, signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    throw new PlexTvError(0, e.name === 'TimeoutError' ? 'plex.tv ne répond pas' : 'plex.tv injoignable');
  }
  const text = await res.text();
  if (!res.ok) {
    let msg = '';
    try {
      const j = JSON.parse(text);
      msg = j.errors?.[0]?.message || j.error || '';
    } catch {
      msg = (text.match(/<error[^>]*>([^<]*)</i) || [])[1] || '';
    }
    throw new PlexTvError(res.status, redact(msg) || `plex.tv : HTTP ${res.status}`);
  }
  return text;
}

const json = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Mini-lecteur XML : elements et attributs (les reponses plex.tv n'ont presque pas de texte). */
function xmlElements(text, name) {
  const out = [];
  const re = new RegExp(`<${name}(\\s[^>]*?)?\\s*(/?)>`, 'g');
  let m;
  while ((m = re.exec(text))) {
    const attrs = {};
    for (const a of (m[1] || '').matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]] = decodeXml(a[2]);
    // Enfants directs d'un element non vide (ex. <token><invited .../></token>).
    let inner = '';
    if (!m[2]) {
      const end = text.indexOf(`</${name}>`, re.lastIndex);
      if (end > 0) inner = text.slice(re.lastIndex, end);
    }
    out.push({ attrs, inner });
  }
  return out;
}

function decodeXml(s) {
  return s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

// --- Connexion du proprietaire (code PIN) -------------------------------------------------------

async function createPin(plex, name) {
  const p = json(await call('POST', `${BASE}/api/v2/pins`, { ident: appIdent(plex, name), query: { strong: 'true' } }));
  if (!p?.id || !p?.code) throw new PlexTvError(0, 'Réponse de plex.tv inattendue');
  const ctx = new URLSearchParams({ clientID: plex.appClientId, code: p.code, 'context[device][product]': 'Stremfin' });
  return { id: p.id, code: p.code, expiresAt: Date.parse(p.expiresAt) || Date.now() + (p.expiresIn || 1800) * 1000, url: `${AUTH_APP}#?${ctx}` };
}

/** Jeton du compte une fois le code valide, sinon null. */
async function checkPin(plex, name, pin) {
  const p = json(await call('GET', `${BASE}/api/v2/pins/${pin.id}`, { ident: appIdent(plex, name), query: { code: pin.code } }));
  return p?.authToken || null;
}

/** Fonctions du compte (identifiants puis noms, l'ordre de PMS pour ownerFeatures). */
async function features(ident, token) {
  const l = json(await call('GET', `${BASE}/api/v2/features`, { ident, token }));
  const list = Array.isArray(l) ? l : [];
  return [...list.map((f) => f.uuid), ...list.map((f) => f.id)].filter(Boolean).map(String);
}

async function user(ident, token) {
  const u = json(await call('GET', `${BASE}/api/v2/user`, { ident, token }));
  if (!u?.id) throw new PlexTvError(0, 'Compte Plex illisible');
  return { id: u.id, uuid: u.uuid, username: u.username || u.title, title: u.title || u.username, thumb: u.thumb || '', subscription: !!u.subscription?.active };
}

/**
 * Rattache le serveur au compte : jeton de rattachement (claim-...) puis echange contre le jeton
 * propre du serveur, comme le fait PMS. Le jeton du compte n'est pas garde.
 */
async function claim(plex, name, userToken) {
  const owner = await user(appIdent(plex, name), userToken);
  const t = json(await call('GET', `${BASE}/api/claim/token.json`, { ident: appIdent(plex, name), token: userToken }));
  if (!String(t?.token || '').startsWith('claim-')) throw new PlexTvError(0, 'plex.tv n’a pas donné de jeton de rattachement');
  const text = await call('POST', `${BASE}/api/claim/exchange`, { ident: serverIdent(plex, name), query: { token: t.token }, accept: 'application/xml' });
  const tok = (text.match(/<authentication-token>\s*([^<\s]+)\s*</) || [])[1] || json(text)?.authToken || (text.match(/authToken="([^"]+)"/) || [])[1];
  if (!tok) throw new PlexTvError(0, 'plex.tv n’a pas donné de jeton au serveur');
  return { serverToken: tok, owner };
}

// --- Publication ------------------------------------------------------------------------------

/** Adresses par lesquelles les apps joignent le serveur (essayees dans l'ordre par les apps). */
async function publishConnections(plex, name, uris) {
  await call('PUT', `${BASE}/devices/${encodeURIComponent(plex.machineId)}`, {
    ident: serverIdent(plex, name),
    token: plex.serverToken,
    accept: 'application/xml',
    query: {
      'Connection[][uri]': uris.length ? uris : [''],
      httpsEnabled: uris.some((u) => u.startsWith('https://')) ? '1' : '0',
      httpsRequired: '0',
      dnsRebindingProtection: '0',
      natLoopbackSupported: '0'
    }
  });
}

/** Date au format PMS (microsecondes, 4 bits d'etat a zero replies). */
function registrationDate(ms) {
  let v = BigInt(ms) * 1000n & ~0xfn;
  v ^= (v >> 3n) & 0x38n;
  v ^= (v >> 3n) & 0x7n;
  return v.toString();
}

const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Infos du serveur et bibliotheques (servent a l'ecran de partage de Plex). */
async function registerServer(plex, name, { localAddresses = [], port, libraries = [] }) {
  const dirs = libraries.map((l) => `<Directory key="${l.key}" type="${l.type}" title="${attr(l.title)}" uuid="${l.uuid}"/>`).join('');
  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<MediaContainer size="${1 + libraries.length}"><Server name="${attr(name)}" localAddresses="${attr(localAddresses.join(','))}" port="${port}" ` +
    `machineIdentifier="${plex.machineId}" version="${PMS_VERSION}" date="${registrationDate(Date.now())}" relay="0"></Server>${dirs}</MediaContainer>`;
  await call('POST', `${SERVERS}/servers.xml`, {
    ident: serverIdent(plex, name),
    query: { auth_token: plex.serverToken },
    body,
    contentType: 'application/xml',
    accept: 'application/xml'
  });
}

/** Comptes qui ont acces au serveur : proprietaire, amis et membres du foyer, avec leur jeton. */
async function accessTokens(plex, name) {
  const text = await call('GET', `${SERVERS}/api/v2/server/access_tokens`, {
    ident: serverIdent(plex, name),
    query: { auth_token: plex.serverToken },
    accept: 'application/xml'
  });
  const out = [];
  for (const t of xmlElements(text, 'token')) {
    const a = t.attrs;
    if (a.tokenDisabled === '1' || a.disabled === '1') continue;
    const inv = xmlElements(t.inner, 'invited')[0]?.attrs || {};
    const token = a.token || a.accessToken || a.authToken;
    // Identite du compte sur l'enfant <invited> (reponses v2), sinon sur l'element lui-meme.
    // Jetons des appareils du proprietaire (owned="1") : pas d'enfant <invited>, c'est son compte.
    const owned = a.owned === '1' || a.owned === 'true';
    const id = Number(inv.id || 0) || Number(a.userID || a.user_id || a.userId || a.invitedId || 0) || (owned ? Number(plex.ownerId) || 0 : 0);
    if (!token || !id) continue;
    out.push({
      token,
      id,
      username: inv.username || a.username || '',
      title: inv.title || a.title || inv.username || a.username || '',
      thumb: inv.thumb || a.thumb || '',
      owned,
      home: a.home === '1' || inv.home === '1'
    });
  }
  return out;
}

async function removeDevice(plex, name) {
  await call('DELETE', `${BASE}/devices/${encodeURIComponent(plex.machineId)}`, { ident: serverIdent(plex, name), token: plex.serverToken, accept: 'application/xml' });
}

// --- Foyer Plex (Plex Home) ----------------------------------------------------------------------
// Appels du proprietaire faits avec le jeton du serveur ; l'invite accepte avec son propre jeton,
// recu par code PIN et oublie aussitot apres.

const ownerOpts = (plex, name) => ({ ident: serverIdent(plex, name), token: plex.serverToken, accept: 'application/xml' });

/** Membres du foyer du proprietaire. */
async function homeUsers(plex, name) {
  const text = await call('GET', `${BASE}/api/home/users`, ownerOpts(plex, name));
  return xmlElements(text, 'User').map(({ attrs: a }) => ({
    id: Number(a.id) || 0,
    username: a.username || a.title || '',
    title: a.title || a.username || '',
    thumb: a.thumb || '',
    admin: a.admin === '1',
    restricted: a.restricted === '1'
  }));
}

/** Invite un compte Plex existant (nom d'utilisateur ou e-mail) dans le foyer. */
async function inviteHome(plex, name, username) {
  await call('POST', `${BASE}/api/home/users`, { ...ownerOpts(plex, name), query: { invitedEmail: username } });
}

/** L'invite accepte l'invitation du proprietaire dans son foyer. Renvoie true si une a ete acceptee. */
async function acceptHomeInvite(plex, name, userToken, ownerId) {
  const opts = { ident: appIdent(plex, name), token: userToken, accept: 'application/xml' };
  const list = xmlElements(await call('GET', `${BASE}/api/invites/requests`, opts), 'Invite').map((x) => x.attrs).filter((a) => a.home === '1');
  const inv = list.find((a) => Number(a.id) === Number(ownerId)) || (list.length === 1 ? list[0] : null);
  if (!inv) return false;
  await call('PUT', `${BASE}/api/invites/requests/${encodeURIComponent(inv.id)}`, {
    ...opts,
    query: { friend: inv.friend === '1' ? 1 : 0, home: 1, server: inv.server === '1' ? 1 : 0 }
  });
  return true;
}

/** Retire un membre du foyer. */
async function removeHomeUser(plex, name, id) {
  await call('DELETE', `${BASE}/api/home/users/${encodeURIComponent(id)}`, ownerOpts(plex, name));
}

/** Retire du compte de l'invite l'appareil "Stremfin (liaison)" cree par le code PIN. */
async function forgetLinkDevice(plex, name, userToken) {
  const opts = { ident: appIdent(plex, name), token: userToken, accept: 'application/xml' };
  const dev = xmlElements(await call('GET', `${BASE}/devices.xml`, opts), 'Device').map((x) => x.attrs).find((a) => a.clientIdentifier === plex.appClientId);
  if (dev?.id) await call('DELETE', `${BASE}/devices/${encodeURIComponent(dev.id)}.xml`, opts);
}

// --- Presence (flux pubsub) --------------------------------------------------------------------

/**
 * Tant que ce flux SSE est ouvert, plex.tv montre le serveur en ligne dans les apps. Les hotes
 * *.plex.bz presentent un certificat *.plex.tv : on le verifie au nom pubsub.plex.tv.
 * onMessage recoit les commandes poussees (notifySharingChange, notifyHomeChange...).
 */
function presence(getPlex, name, onMessage) {
  let req = null;
  let stopped = false;
  let timer = null;
  let delay = 5000;

  const again = () => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(open, delay);
    delay = Math.min(delay * 2, 5 * 60000);
  };

  async function open() {
    const plex = getPlex();
    if (stopped || !plex.serverToken || !plex.ownerId) return;
    let hosts = [];
    try {
      const text = await call('GET', `${BASE}/services/pubsub/servers`, { ident: serverIdent(plex, name), token: plex.serverToken, accept: 'application/xml' });
      hosts = xmlElements(text, 'Server').map((s) => s.attrs.host).filter(Boolean);
    } catch (e) {
      log('présence : liste des serveurs pubsub illisible :', e.message);
    }
    if (!hosts.length) return again();
    const host = hosts[0];
    const path = `/sub/eventsource/${plex.ownerId}/${encodeURIComponent(plex.machineId)}?X-Plex-Token=${encodeURIComponent(plex.serverToken)}`;
    req = https.request(
      {
        host,
        path,
        method: 'GET',
        servername: 'pubsub.plex.tv',
        checkServerIdentity: (h, cert) => tls.checkServerIdentity('pubsub.plex.tv', cert),
        headers: { ...headers(serverIdent(plex, name)), Accept: 'text/event-stream' }
      },
      (res) => {
        if (res.statusCode !== 200) {
          log(`présence refusée par plex.tv (HTTP ${res.statusCode})`);
          res.resume();
          return again();
        }
        delay = 5000;
        log('serveur en ligne sur plex.tv');
        onMessage('_online');
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buf += chunk;
          let i;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (!line.startsWith('data:')) continue;
            const m = line.match(/command="([^"]+)"/);
            if (m) {
              try {
                onMessage(m[1], line);
              } catch {}
            }
          }
        });
        const down = () => {
          onMessage('_offline');
          again();
        };
        res.on('end', down);
        res.on('error', down);
      }
    );
    // Sans rien recu pendant 3 min (les "keep-alive" arrivent toutes les 30 s environ) : reconnexion.
    req.setTimeout(3 * 60000, () => req.destroy(new Error('silence')));
    req.on('error', (e) => {
      if (!stopped && e.message !== 'silence') log('présence interrompue :', redact(e.message));
      again();
    });
    req.end();
  }

  open();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
      if (req) req.destroy();
    },
    restart() {
      if (req) req.destroy();
      delay = 1000;
      stopped = false;
      clearTimeout(timer);
      timer = setTimeout(open, 500);
    }
  };
}

const newMachineId = () => crypto.randomBytes(20).toString('hex');

module.exports = { homeUsers, inviteHome, acceptHomeInvite, removeHomeUser, forgetLinkDevice, appIdent, serverIdent, features,
  PMS_VERSION,
  PlexTvError,
  redact,
  createPin,
  checkPin,
  claim,
  user,
  publishConnections,
  registerServer,
  accessTokens,
  removeDevice,
  presence,
  newMachineId,
  xmlElements
};
