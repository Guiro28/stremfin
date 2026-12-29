// Mise a jour disponible (tableau de bord) : versions publiees lues sur GitHub, au plus toutes les
// 6 h et seulement quand l'admin ouvre la page. Image de developpement : nombre de changements
// arrives sur la branche dev depuis.
const { getJson } = require('./http');

const REPO = 'Guiro28/stremfin';
const EVERY = 6 * 3600e3;
const RETRY = 30 * 60e3;
let state = { at: 0, ok: false, value: null };
let running = null;

const parts = (v) => String(v || '').match(/^v?(\d+)\.(\d+)\.(\d+)$/)?.slice(1).map(Number) || null;
const newer = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
};

const ask = (path) => getJson(`https://api.github.com/repos/${REPO}/${path}`, { timeout: 10000, headers: { 'user-agent': 'Stremfin', accept: 'application/vnd.github+json' } });

/** { status: 'release' | 'dev' | 'ok', latest, ahead } pour la version { version, sha } installee. */
async function look({ version, sha }, get = ask) {
  const tags = (await get('tags?per_page=100')).filter((t) => parts(t.name));
  const best = tags.reduce((a, t) => (!a || newer(parts(t.name), parts(a.name)) ? t : a), null);
  if (!best) return null;
  const latest = best.name.replace(/^v/, '');
  const mine = parts(version);
  if (mine && newer(parts(latest), mine)) return { status: 'release', latest };
  const own = tags.find((t) => t.name.replace(/^v/, '') === version);
  if (sha && own?.commit?.sha !== sha) {
    // Commit inconnu de GitHub (essai en local) : rien a comparer.
    const c = await get(`compare/${sha}...dev`).catch(() => null);
    if (c?.ahead_by > 0) return { status: 'dev', latest, ahead: c.ahead_by };
  }
  return { status: 'ok', latest };
}

/** Dernier resultat connu (null : pas encore lu, ou GitHub injoignable) ; relu en arriere-plan. */
function current(installed) {
  if (!running && Date.now() - state.at > (state.ok ? EVERY : RETRY)) {
    running = look(installed)
      .then((value) => (state = { at: Date.now(), ok: true, value }))
      .catch(() => (state = { ...state, at: Date.now(), ok: false }))
      .finally(() => (running = null));
  }
  return { checking: !!running && !state.value, value: state.value };
}

module.exports = { current, _test: { look } };
