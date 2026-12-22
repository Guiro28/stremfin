// Adresses d'addons cachees aux utilisateurs : elles contiennent souvent un jeton (compte debrid de
// l'admin...). Dans leur espace, l'adresse d'un addon qu'ils n'ont pas ajoute eux-memes (a.own) est
// remplacee par un repere stable, aussi dans les cles de catalogues ; il est retraduit a la reception.
const crypto = require('crypto');
const config = require('./config');
const stremio = require('./stremio');

const markOf = (url) => 'stremfin-addon:' + crypto.createHash('sha256').update(url).digest('hex').slice(0, 24);

/** [adresse, repere] d'une liste d'addons : adresse complete d'abord, puis sa base. */
const pairs = (list) => {
  const urls = [...new Set(list.map((a) => a.url).filter(Boolean))];
  return [...urls.map((u) => [u, markOf(u) + '/manifest.json']), ...urls.map((u) => [stremio.baseOf(u), markOf(u)])].sort((a, b) => b[0].length - a[0].length);
};
const swap = (text, list, from, to) => list.reduce((s, x) => (s.includes(x[from]) ? s.split(x[from]).join(x[to]) : s), text);

/** Reponse vue par ce profil. */
function hide(profile, value) {
  const c = config.get();
  const own = new Set((profile?.addons || []).filter((a) => a.own).map((a) => a.url));
  const list = pairs([...c.addons, ...c.profiles.flatMap((p) => p.addons)].filter((a) => !own.has(a.url)));
  const out = JSON.parse(swap(JSON.stringify(value), list, 0, 1));
  for (const a of [].concat(out?.addons || [], out?.profile?.addons || [])) if (String(a?.configureUrl || '').startsWith('stremfin-addon:')) a.configureUrl = null;
  return out;
}

/** Reperes recus de ce profil : seulement ceux de ses propres addons. */
const unhide = (profile, text) => {
  const list = pairs(profile?.addons || []).sort((a, b) => b[1].length - a[1].length);
  return swap(String(text), list, 1, 0);
};

function middleware(req, res, next) {
  if (req.role === 'admin') return next();
  const profile = () => config.getProfile(req.sessionProfileId);
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) req.body = JSON.parse(unhide(profile(), JSON.stringify(req.body)));
  const json = res.json.bind(res);
  res.json = (value) => json(value && typeof value === 'object' ? hide(profile(), value) : value);
  next();
}

module.exports = { hide, unhide, middleware };
