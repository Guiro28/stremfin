// Ouverture et surveillance des WebSockets, communes aux apps Jellyfin et Emby (src/jellyfin/socket.js)
// et Plex (src/plex/notify.js). Une adresse mal formee, un client qui raccroche ou une trame invalide
// ne ferme que la connexion concernee, jamais le serveur.
const { STATUS_CODES } = require('http');

// Les apps n'envoient que de petits messages (KeepAlive, SessionsStart...), sans compression.
const LIMITS = {
  maxPayload: 64 * 1024,
  maxFragments: 64,
  maxBufferedChunks: 1024,
  perMessageDeflate: false
};
const PING_EVERY = 30000;

const ignore = () => {};

/** Refuse l'ouverture avec une reponse HTTP courte, puis ferme la connexion. */
function refuse(socket, code) {
  if (!socket.writable) return socket.destroy();
  socket.once('finish', socket.destroy);
  socket.end(`HTTP/1.1 ${code} ${STATUS_CODES[code]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** Adresse de la demande, ou null si elle est mal formee. */
function urlOf(req) {
  try {
    return new URL(req.url, 'http://x');
  } catch {
    return null;
  }
}

/**
 * Ecoute les ouvertures de WebSocket : handler(url, req, socket, head), asynchrone ou non.
 * Node retire son ecoute des erreurs de la connexion a ce moment-la : sans la notre, un client qui
 * raccroche pendant la verification du jeton arreterait le serveur.
 */
function listen(server, label, handler) {
  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', ignore);
    try {
      const url = urlOf(req);
      if (!url) return refuse(socket, 400);
      await handler(url, req, socket, head);
    } catch (e) {
      // Ni l'adresse ni le message d'erreur : ils peuvent contenir le jeton.
      console.log(new Date().toISOString(), `[${label}] ouverture du WebSocket impossible (${e?.code || e?.name || 'erreur'})`);
      socket.destroy();
    }
  });
}

/** Ping toutes les 30 s ; ferme les connexions restees sans reponse a `missed` pings de suite. */
function watch(server, wss, missed) {
  wss.on('connection', (ws) => {
    const alive = () => (ws.missed = 0);
    alive();
    ws.on('pong', alive);
    ws.on('message', alive);
    // Trame invalide ou message trop gros : ws ferme lui-meme la connexion.
    ws.on('error', ignore);
  });
  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.missed >= missed) {
        ws.terminate();
        continue;
      }
      ws.missed++;
      ws.ping();
    }
  }, PING_EVERY).unref();
  server.on('close', () => {
    clearInterval(timer);
    for (const ws of wss.clients) ws.terminate();
  });
}

module.exports = { LIMITS, listen, refuse, watch };
