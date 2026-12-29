// Tour de role des abonnements IPTV (Xtream, Stalker, M3U, et leurs abonnements de secours) : jamais
// deux comptes actualises en meme temps, et plusieurs minutes entre deux. Des comptes interroges a la
// suite depuis la meme adresse IP peuvent faire bannir le serveur par le fournisseur.
//
//   acquire(compte) : actualisation automatique, attend son tour ;
//   hold(compte)    : demande de quelqu'un (admin), ou suite d'un travail deja commence sur ce compte
//                     (guide, films) : part tout de suite, mais les autres comptes attendent sa fin.
// Les deux donnent la fonction a appeler a la fin (false : finalement rien n'a ete demande).
const GAP = 5 * 60e3;

const holders = new Map(); // compte -> nombre de travaux en cours
const queue = []; // { key, resolve }, dans l'ordre d'arrivee
let last = { key: null, at: 0 };
let timer = null;

function hold(key) {
  holders.set(key, (holders.get(key) || 0) + 1);
  let open = true;
  return (used = true) => {
    if (!open) return;
    open = false;
    const n = holders.get(key) - 1;
    if (n) holders.set(key, n);
    else holders.delete(key);
    if (used) last = { key, at: Date.now() };
    next();
  };
}

/** Lance le suivant si c'est le moment, sinon programme son depart. */
function next() {
  clearTimeout(timer);
  timer = null;
  const start = (i) => {
    const [x] = queue.splice(i, 1);
    x.resolve(hold(x.key));
  };
  // Meme compte que celui en cours, ou que le dernier : rien a espacer.
  for (let i = queue.length - 1; i >= 0; i--) if (holders.has(queue[i].key)) start(i);
  if (!queue.length || holders.size) return;
  const same = queue.findIndex((x) => x.key === last.key);
  if (same >= 0) return start(same);
  const wait = last.at + GAP - Date.now();
  if (wait <= 0) return start(0);
  timer = setTimeout(next, wait);
  timer.unref();
}

function acquire(key) {
  return new Promise((resolve) => {
    queue.push({ key, resolve });
    next();
  });
}

const waiting = (key) => queue.some((x) => x.key === key);

/** Au demarrage : date de la derniere actualisation connue, tous comptes confondus. */
function seed(at) {
  if (at > last.at && at <= Date.now()) last = { key: null, at };
}

module.exports = { GAP, hold, acquire, waiting, seed };
