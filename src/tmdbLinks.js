// Liste TMDB d'une collection creee dans l'admin, d'apres ce que l'utilisateur colle : l'adresse
// d'une page de themoviedb.org (liste, saga, studio, chaine, mot-cle, genre, personne, decouverte
// avec ses filtres) ou un simple numero, dont il precise alors la nature.
const tmdb = require('./tmdb');

const KINDS = ['LIST', 'COLLECTION', 'COMPANY', 'NETWORK', 'KEYWORD', 'GENRE', 'PERSON'];
const PAGES = { list: 'LIST', collection: 'COLLECTION', company: 'COMPANY', network: 'NETWORK', keyword: 'KEYWORD', genre: 'GENRE', person: 'PERSON' };
const BOTH = ['MOVIE', 'TV'];
const SORT = /^(popularity|vote_average|vote_count|revenue|title|original_title|name|original_name|(primary_)?release_date|first_air_date)\.(asc|desc)$/;
// Filtres de /discover acceptes (la cle d'API, la page ou la langue d'une adresse collee sont ignorees).
const FILTER = /^(with|without)_[a-z_]+(\.(gte|lte))?$|^(vote_average|vote_count|primary_release_date|release_date|first_air_date|air_date)\.(gte|lte)$|^(primary_release_year|first_air_date_year|region|watch_region|timezone|screened_theatrically|certification(\.(gte|lte))?|certification_country)$/;
// Pages "Populaires", "Les mieux notes"... du site.
const PRESETS = {
  popular: {},
  'top-rated': { sortBy: 'vote_average.desc' },
  'now-playing': { filters: { 'primary_release_date.gte': 'today-45', 'primary_release_date.lte': 'today' } },
  'on-the-air': { filters: { 'air_date.gte': 'today-7', 'air_date.lte': 'today' } },
  'airing-today': { filters: { 'air_date.gte': 'today', 'air_date.lte': 'today' } }
};

/** Filtres surs (noms connus, valeurs courtes), et ceux du site ramenes a ceux de l'API (ott -> watch). */
function cleanFilters(input) {
  const out = {};
  for (const [k0, v0] of Object.entries(input || {})) {
    const k = String(k0).replace(/_ott_/, '_watch_').replace(/^ott_region$/, 'watch_region');
    const v = String(v0 ?? '').trim();
    if (v && v.length <= 300 && FILTER.test(k)) out[k] = v;
  }
  return out;
}

/** Nature et reglages d'une adresse ou d'un numero : { kind, id, types, sortBy, filters }. */
function parse(input, kind = 'LIST') {
  const text = String(input || '').trim();
  if (!text) throw new Error("Colle l'adresse d'une page TMDB, ou un numéro");
  if (/^\d{1,10}$/.test(text)) return { kind: KINDS.includes(kind) ? kind : 'LIST', id: Number(text), types: BOTH };
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new Error('Adresse TMDB non reconnue');
  }
  if (!/^(www\.|api\.)?(themoviedb\.org|tmdb\.org)$/i.test(u.hostname)) throw new Error("Ce n'est pas une adresse de themoviedb.org");
  const parts = u.pathname.split('/').filter(Boolean).filter((p, i) => !(i === 0 && /^[34]$/.test(p)));
  const typeOf = (p) => ({ movie: ['MOVIE'], tv: ['TV'] })[p];
  const [first, second, third] = parts;
  if (PAGES[first]) {
    const id = Number(/^\d+/.exec(second || '')?.[0]);
    if (!id) throw new Error('Adresse TMDB non reconnue');
    return { kind: PAGES[first], id, types: typeOf(third) || BOTH };
  }
  const types = first === 'discover' ? typeOf(second) : typeOf(first);
  if (!types) throw new Error('Adresse TMDB non reconnue');
  if (first !== 'discover' && /^\d/.test(second || '')) throw new Error("C'est la page d'un seul titre : colle l'adresse d'une liste, d'une saga, d'un studio…");
  const preset = first === 'discover' || !second ? {} : PRESETS[second];
  if (!preset) throw new Error('Adresse TMDB non reconnue');
  const q = Object.fromEntries(u.searchParams);
  return { kind: 'DISCOVER', id: null, types, sortBy: SORT.test(q.sort_by) ? q.sort_by : preset.sortBy, filters: { ...cleanFilters(q), ...preset.filters } };
}

/** Source au format des collections, verifiee (elle revient de l'interface a l'enregistrement). */
function cleanSource(s) {
  const kind = String(s?.tmdbSourceType || '').toUpperCase();
  const id = Number(s?.tmdbId) || null;
  if (!['LIST', 'COLLECTION', 'COMPANY', 'NETWORK', 'PERSON', 'DISCOVER'].includes(kind)) throw new Error('Liste TMDB invalide');
  if (kind !== 'DISCOVER' && !(Number.isInteger(id) && id > 0)) throw new Error('Liste TMDB invalide');
  const out = { provider: 'tmdb', tmdbSourceType: kind, mediaType: s.mediaType === 'TV' ? 'TV' : 'MOVIE', title: String(s.title || 'TMDB').trim().slice(0, 120) || 'TMDB' };
  if (kind !== 'DISCOVER') out.tmdbId = id;
  if (kind === 'LIST') out.onlyType = true;
  if (SORT.test(s.sortBy)) out.sortBy = s.sortBy;
  const filters = cleanFilters(s.filters);
  if (Object.keys(filters).length) out.filters = filters;
  return out;
}

async function nameOf(kind, id) {
  if (kind === 'GENRE') {
    const [m, t] = await Promise.all(['movie', 'tv'].map((x) => tmdb.lookup(`/genre/${x}/list`)));
    const find = (r) => (r.genres || []).find((g) => g.id === id);
    if (!find(m) && !find(t)) throw new Error('HTTP 404');
    return { name: (find(m) || find(t)).name, types: [find(m) && 'MOVIE', find(t) && 'TV'].filter(Boolean) };
  }
  const r = await tmdb.lookup(`/${kind.toLowerCase()}/${id}`);
  return { name: r.name, types: kind === 'NETWORK' ? ['TV'] : ['COLLECTION', 'PERSON'].includes(kind) ? ['MOVIE'] : BOTH };
}

/**
 * Ce que designe une adresse ou un numero : { name, items: [{ type, total, source }] }, une
 * entree par type (films, series) qui a des titres.
 */
async function resolve(input, kind) {
  if (!tmdb.enabled()) throw new Error('Ajoute d’abord ta clé TMDB (Réglages → Métadonnées)');
  const p = parse(input, kind);
  let name = '';
  let types = p.types;
  try {
    if (p.kind !== 'DISCOVER') {
      const r = await nameOf(p.kind, p.id);
      name = String(r.name || '').trim();
      types = types.filter((x) => r.types.includes(x));
    }
    const base = { title: name || 'TMDB', sortBy: p.sortBy, filters: p.filters };
    if (p.kind === 'KEYWORD') Object.assign(base, { tmdbSourceType: 'DISCOVER', filters: { with_keywords: String(p.id) } });
    else if (p.kind === 'GENRE') Object.assign(base, { tmdbSourceType: 'DISCOVER', filters: { with_genres: String(p.id) } });
    else Object.assign(base, { tmdbSourceType: p.kind, tmdbId: p.id });
    const items = await Promise.all(
      types.map(async (mediaType) => {
        const source = cleanSource({ ...base, mediaType });
        const r = await tmdb.collectionSource(source, 0);
        return { type: mediaType === 'TV' ? 'series' : 'movie', total: r.total ?? r.metas.length, source };
      })
    );
    const found = items.filter((x) => x.total);
    if (!found.length) throw new Error('Aucun titre dans cette liste TMDB');
    return { name, items: found };
  } catch (e) {
    if (/HTTP 40[14]/.test(e.message)) throw new Error("Introuvable sur TMDB (liste privée, ou mauvais numéro)");
    throw e;
  }
}

module.exports = { resolve, cleanSource, parse };
