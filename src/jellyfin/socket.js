// WebSocket /socket : les apps Jellyfin et Emby l'ouvrent pour etre prevenues des changements.
// On le maintient ouvert (KeepAlive) et on y annonce les changements de lecture (UserDataChanged) :
// reprise, vu / pas vu et favoris se mettent a jour dans les apps sans recharger.
const { WebSocketServer } = require('ws');
const config = require('../config');
const { st } = require('../db');
const upgrade = require('../upgrade');

// Id de chaque message, comme Jellyfin : le SDK des apps (Android TV 0.20) le rend obligatoire.
const messageId = () => require('crypto').randomUUID().replace(/-/g, '');

// Connexions ouvertes, par profil.
const clients = new Map();

function attach(server) {
  const wss = new WebSocketServer({ noServer: true, ...upgrade.LIMITS });
  // Deux pings : une app en veille sur un telephone peut en manquer un.
  upgrade.watch(server, wss, 2);

  upgrade.listen(server, 'socket', (u, req, socket, head) => {
    // Jellyfin : /socket ; apps Emby : /emby/embywebsocket.
    if (!/^\/(emby\/)?(socket|embywebsocket)\/?$/i.test(u.pathname)) return upgrade.refuse(socket, 404);
    // Jeton dans l'adresse, ou dans l'en-tete Authorization (app Android TV 0.20 et SDK recents).
    const token = u.searchParams.get('api_key') || u.searchParams.get('ApiKey') || u.searchParams.get('apiKey') || require('./auth').parseAuth({ headers: req.headers, query: {} }).token;
    const row = token && st.tokenGet.get(token);
    const profile = row && config.getProfile(row.profile);
    // Profil desactive : refuse, comme pour les autres demandes (src/jellyfin/auth.js).
    if (!profile || profile.disabled) return upgrade.refuse(socket, 401);
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.emby = /embywebsocket/i.test(u.pathname);
      wss.emit('connection', ws, row.profile, row.device_id || row.token);
    });
  });

  wss.on('connection', (ws, profileId, device) => {
    ws.device = device;
    if (!clients.has(profileId)) clients.set(profileId, new Set());
    clients.get(profileId).add(ws);
    ws.on('close', () => {
      const open = clients.get(profileId);
      open?.delete(ws);
      if (open && !open.size) clients.delete(profileId);
    });
    const send = (MessageType, Data) => ws.send(JSON.stringify({ MessageType, MessageId: messageId(), Data }));
    send('ForceKeepAlive', 60);
    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg?.MessageType === 'KeepAlive') send('KeepAlive');
    });
  });
}

// Changements regroupes par profil et envoyes une fois par seconde au plus (la progression est
// rapportee toutes les quelques secondes pendant une lecture).
const pending = new Map();

/**
 * Annonce aux apps du profil les donnees de lecture changees (data : UserData, ou fonction qui
 * le calcule a l'envoi et peut renvoyer null pour ne rien annoncer).
 */
function userDataChanged(profileId, uuid, data) {
  if (!clients.get(profileId)?.size) return;
  if (!pending.has(profileId)) {
    pending.set(profileId, new Map());
    setTimeout(() => flush(profileId), 1000).unref();
  }
  pending.get(profileId).set(uuid, data);
}

function flush(profileId) {
  const items = pending.get(profileId);
  pending.delete(profileId);
  if (!items?.size) return;
  const list = [];
  for (const v of items.values()) {
    try {
      const d = typeof v === 'function' ? v() : v;
      if (d) list.push(d);
    } catch {}
  }
  if (!list.length) return;
  const msg = JSON.stringify({ MessageType: 'UserDataChanged', MessageId: messageId(), Data: { UserId: profileId, UserDataList: list } });
  for (const ws of clients.get(profileId) || []) {
    try {
      ws.send(msg);
    } catch {}
  }
}

/**
 * Programmation creee ou annulee : TimerCreated, TimerCancelled, SeriesTimerCreated ou
 * SeriesTimerCancelled. Envoyee un peu apres, pour arriver apres la reponse a l'app qui l'a demandee.
 * Apps Emby : l'emission est aussi annoncee comme modifiee (son bouton Enregistrer a change).
 */
function timerChanged(profileId, type, id, programId) {
  setTimeout(() => {
    const say = (ws, MessageType, Data) => ws.send(JSON.stringify({ MessageType, MessageId: messageId(), Data }));
    const open = [...(clients.get(profileId) || [])];
    for (const ws of open) {
      try {
        say(ws, type, { Id: id, ProgramId: programId });
        if (ws.emby && programId) say(ws, 'LibraryChanged', { FoldersAddedTo: [], FoldersRemovedFrom: [], ItemsAdded: [], ItemsRemoved: [], ItemsUpdated: [programId], CollectionFolders: [], IsEmpty: false });
      } catch {}
    }
    console.debug(new Date().toISOString(), `[socket] ${type} annoncé à ${open.length} app(s), dont ${open.filter((w) => w.emby).length} Emby`);
  }, 700).unref();
}

/** Message affiche dans l'app d'un appareil (si elle est connectee et sait l'afficher). */
function message(profileId, device, title, text) {
  const msg = JSON.stringify({ MessageType: 'GeneralCommand', MessageId: messageId(), Data: { Name: 'DisplayMessage', Arguments: { Header: title, Text: text, TimeoutMs: '8000' } } });
  for (const ws of clients.get(profileId) || []) {
    if (ws.device !== device) continue;
    try {
      ws.send(msg);
    } catch {}
  }
}

module.exports = { attach, userDataChanged, timerChanged, message };
