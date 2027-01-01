// Notifications des apps Plex (WebSocket /:/websockets/notifications) : les apps l'ouvrent au
// demarrage et le gardent ouvert. Stremfin y annonce les programmations creees ou annulees (icones du
// guide, onglet DVR Schedule) ; le canal est maintenu vivant par des pings.
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const auth = require('./auth');
const upgrade = require('../upgrade');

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
      for (const ws of list) {
        try {
          ws.send(msg);
        } catch {}
      }
    }
    console.debug(new Date().toISOString(), `[plex-tv] ${type} annoncé à ${list.length} app(s) Plex`);
  }, 300).unref();
}

function attach(server) {
  const wss = new WebSocketServer({ noServer: true, ...upgrade.LIMITS });
  upgrade.watch(server, wss, 1);

  upgrade.listen(server, 'plex', async (u, req, socket, head) => {
    if (!PATH.test(u.pathname)) return upgrade.refuse(socket, 404);
    const token = u.searchParams.get('X-Plex-Token') || req.headers['x-plex-token'];
    const acc = await auth.accountOf(token);
    const profile = acc && auth.profileFor(acc);
    if (!profile) return upgrade.refuse(socket, 401);
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.profileId = profile.id;
      wss.emit('connection', ws);
    });
  });

  wss.on('connection', (ws) => {
    open.add(ws);
    ws.on('close', () => open.delete(ws));
  });
}

module.exports = { attach, timerChanged };
