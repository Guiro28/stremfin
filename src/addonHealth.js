// Etat des addons (tableau de bord, page Addons, onglet Addons d'un profil) : un addon est en panne quand son manifest ne repond pas
// (relu quand l'admin regarde la page, au plus toutes les 10 min), ou quand ses dernieres demandes
// (catalogue, fiche, sources) ont toutes echoue. En memoire, sans adresse ni jeton dans les reponses.
const config = require('./config');
const { getJson } = require('./http');

const EVERY = 10 * 60e3;
const AGAIN = 60e3; // en panne : relu plus souvent
const FAILS = 3; // demandes ratees de suite
const FRESH = 60 * 60e3; // au-dela, des demandes ratees ne disent plus rien

const checks = new Map(); // adresse -> { at, error, running }
const calls = new Map(); // adresse -> { fails, at, error }

/** Cause d'un echec, en un mot que l'interface traduit : { code, http }. */
function reason(e) {
  const http = Number(String(e?.message).match(/^HTTP (\d{3})/)?.[1]) || 0;
  if (http) return { code: http === 401 || http === 403 ? 'refused' : http === 404 ? 'missing' : http === 429 ? 'limited' : 'http', http };
  if (/timeout/i.test(`${e?.code || ''} ${e?.message || ''}`) || e?.code === 'ETIMEDOUT') return { code: 'timeout' };
  if (e instanceof SyntaxError || /manifest invalide/i.test(e?.message || '')) return { code: 'invalid' };
  return { code: 'unreachable' };
}

/** Resultat d'une demande faite a un addon (e : l'erreur, ou rien). */
function note(url, e) {
  if (!e) return void calls.delete(url);
  const error = reason(e);
  // Titre inconnu de l'addon (404, 400...) : il repond, il n'est pas en panne.
  if (error.http >= 400 && error.http < 500 && !['refused', 'limited'].includes(error.code)) return void calls.delete(url);
  calls.set(url, { fails: (calls.get(url)?.fails || 0) + 1, at: Date.now(), error });
}

async function check(addon) {
  const c = checks.get(addon.url) || { at: 0, error: null };
  if (c.running) return;
  if (Date.now() - c.at < (c.error ? AGAIN : EVERY)) return;
  checks.set(addon.url, { ...c, running: true });
  let error = null;
  // Deux essais : une seule demande perdue n'est pas une panne.
  for (let i = 0; i < 2; i++) {
    try {
      const m = await getJson(addon.url, { upstream: config.get().settings.upstream, timeout: 12000 });
      if (!m?.id) throw new Error('Manifest invalide');
      error = null;
      break;
    } catch (e) {
      error = reason(e);
      if (!i) await new Promise((r) => setTimeout(r, 2000).unref());
    }
  }
  checks.set(addon.url, { at: Date.now(), error, running: false });
}

/** Le manifest vient d'etre lu pour une autre raison (ajout, bouton Recharger) : inutile de le redemander. */
const answered = (url) => void checks.set(url, { at: Date.now(), error: null, running: !!checks.get(url)?.running });
/** Il vient d'echouer : a verifier tout de suite (deux essais), sans attendre le prochain passage. */
const recheck = (url) => void (checks.get(url)?.running || checks.delete(url));

/** Etat d'un addon de la bibliotheque : { checking, error }, ou null (pas un addon HTTP). Ne fait jamais attendre. */
function state(l) {
  if (!/^https?:/i.test(l?.url || '')) return null;
  check(l).catch(() => {});
  const c = checks.get(l.url);
  const k = calls.get(l.url);
  const failing = k && k.fails >= FAILS && Date.now() - k.at < FRESH ? k.error : null;
  return { checking: !c?.at, error: c?.error || failing || null };
}

/** Addons utilises par au moins un profil : [{ name, logo, profiles, checking, error }]. Ne fait jamais attendre. */
function list() {
  const { addons, profiles } = config.get();
  return addons
    .filter((l) => /^https?:/i.test(l.url))
    .map((l) => ({ l, users: profiles.filter((p) => p.addons.some((a) => a.lib === l.id && a.enabled !== false)).length }))
    .filter((x) => x.users)
    .map(({ l, users }) => ({ name: l.name || l.manifest?.name || 'Addon', profiles: users, ...state(l) }));
}

module.exports = { note, answered, recheck, state, list, reason };
