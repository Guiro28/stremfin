// Notifications des apps Plex (WebSocket /:/websockets/notifications) : les apps l'ouvrent au
// demarrage et le gardent ouvert. Stremfin n'y pousse rien pour l'instant (pas d'analyse de
// bibliotheque ni d'activites) ; le canal est maintenu vivant par des pings.
const { WebSocketServer } = require('ws');
const auth = require('./auth');

const PATH = /^\/:\/websockets\/notifications\/?$/;

function attach(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    const u = new URL(req.url, 'http://x');
    if (!PATH.test(u.pathname)) return socket.destroy();
    const token = u.searchParams.get('X-Plex-Token') || req.headers['x-plex-token'];
    try {
      const acc = await auth.accountOf(token);
      if (!acc || !auth.profileFor(acc)) return socket.destroy();
    } catch {
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('error', () => {});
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

module.exports = { attach };
