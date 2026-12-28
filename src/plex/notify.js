// Notifications des apps Plex (WebSocket /:/websockets/notifications) : les apps l'ouvrent au
// demarrage et le gardent ouvert. Stremfin y annonce les programmations creees ou annulees (icones du
// guide, onglet DVR Schedule) ; le canal est maintenu vivant par des pings.
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const auth = require('./auth');

const PATH = /^\/:\/websockets\/notifications\/?$/;

// Connexions ouvertes (ws.profileId : le profil de l'app).
const open = new Set();
const openOf = (profileId) => [...open].filter((ws) => ws.profileId === profileId && ws.readyState === 1);

/**
 * Programmation creee ou annulee (memes types que socket.timerChanged) : l'app relit alors la liste des
 * programmations, d'ou vient l'icone du guide. Comme PMS, et un peu apres la reponse a l'app.
 */
function timerChanged(profileId, type, id) {
  setTimeout(() => {
    const list = openOf(profileId);
    if (!list.length) return;
    const uuid = crypto.randomUUID();
    const activity = (event, progress) => ({
      type: 'activity',
      size: 1,
      ActivityNotification: [{ event, uuid, Activity: { uuid, type: 'provider.subscriptions.process', cancellable: true, userID: 1, title: 'Processing subscriptions', subtitle: '', progress } }]
    });
    const change = {
      type: 'provider.subscription.change',
      size: 1,
      MediaProviderSubscriptionNotification: [{ event: /Created$/.test(type) ? 'created' : 'deleted', id: require('./keys').keyOf(id), type: /^Series/.test(type) ? 'show' : 'episode' }]
    };
    for (const c of [change, activity('started', 0), activity('ended', 100)]) {
      const msg = JSON.stringify({ NotificationContainer: c });
      for (const ws of list) ws.send(msg);
    }
    console.debug(new Date().toISOString(), `[plex-tv] ${type} annoncé à ${list.length} app(s) Plex`);
  }, 300).unref();
}

function attach(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    const u = new URL(req.url, 'http://x');
    if (!PATH.test(u.pathname)) return socket.destroy();
    const token = u.searchParams.get('X-Plex-Token') || req.headers['x-plex-token'];
    let profile;
    try {
      const acc = await auth.accountOf(token);
      profile = acc && auth.profileFor(acc);
      if (!profile) return socket.destroy();
    } catch {
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.profileId = profile.id;
      wss.emit('connection', ws);
    });
  });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('error', () => {});
    open.add(ws);
    ws.on('close', () => open.delete(ws));
  });

  const timer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000).unref();
  server.on('close', () => {
    clearInterval(timer);
    for (const ws of wss.clients) ws.terminate();
  });
}

module.exports = { attach, timerChanged };
