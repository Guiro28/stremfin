// Integration TMDB native : fiches (dans la langue choisie) pour tous les identifiants
// tt / tmdb, saisons et episodes, recommandations, et catalogues propres a Stremfin
// (categories, tendances, sagas) exposes comme un addon virtuel, et sources TMDB des collections.
const config = require('./config');
const cache = require('./cache');
const { getJson } = require('./http');
const background = require('./background');

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';
const HOUR = 3600e3;
const DAY = 24 * HOUR;

const ADDON_URL = 'stremfin://tmdb';

const LABELS = {
  fr: {
    trending: 'Tendances', popular: 'Populaires', toprated: 'Les mieux notés', nowMovie: 'Au cinéma',
    nowSeries: 'En cours de diffusion', sagas: 'Sagas', search: 'Recherche', movie: 'Films', series: 'Séries'
  },
  en: {
    trending: 'Trending', popular: 'Popular', toprated: 'Top rated', nowMovie: 'In theaters',
    nowSeries: 'On the air', sagas: 'Collections', search: 'Search', movie: 'Movies', series: 'Shows'
  },
  es: {
    trending: 'Tendencias', popular: 'Populares', toprated: 'Mejor valoradas', nowMovie: 'En cines',
    nowSeries: 'En emisión', sagas: 'Sagas', search: 'Búsqueda', movie: 'Películas', series: 'Series'
  },
  de: {
    trending: 'Trends', popular: 'Beliebt', toprated: 'Am besten bewertet', nowMovie: 'Im Kino',
    nowSeries: 'Läuft gerade', sagas: 'Filmreihen', search: 'Suche', movie: 'Filme', series: 'Serien'
  },
  it: {
    trending: 'Tendenze', popular: 'Popolari', toprated: 'I più votati', nowMovie: 'Al cinema',
    nowSeries: 'In onda', sagas: 'Saghe', search: 'Ricerca', movie: 'Film', series: 'Serie'
  }
};

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function apiKey() {
  return config.get().settings.tmdbApiKey || process.env.TMDB_API_KEY || '';
}

function enabled() {
  return !!apiKey();
}

function lang() {
  return config.get().settings.metadataLanguage || 'fr-FR';
}

function iso() {
  return lang().split('-')[0];
}

function region() {
  return (lang().split('-')[1] || 'FR').toUpperCase();
}

function labels() {
  return LABELS[iso()] || LABELS.en;
}

function img(path, size) {
  return path ? IMG + size + path : undefined;
}

// ---- Requetes ----------------------------------------------------------------

// Limite de requetes simultanees vers TMDB. Celles qu'une app attend passent devant celles du
// travail de fond, qui n'occupe jamais toutes les places.
const SLOTS = 12;
const LOW_SLOTS = 6;
let active = 0;
let lowActive = 0;
const urgent = [];
const low = new Map(); // cle -> requete du travail de fond en attente

function nextSlot() {
  while (active < SLOTS) {
    let job = urgent.shift();
    if (!job && lowActive < LOW_SLOTS && low.size) {
      const [key] = low.keys();
      job = low.get(key);
      low.delete(key);
    }
    if (!job) return;
    job();
  }
}

/** key : pour faire passer devant une requete de fond qu'une app attend maintenant (voir promote). */
function slot(fn, key = Symbol('tmdb')) {
  return new Promise((resolve, reject) => {
    const start = (isLow) => () => {
      active++;
      if (isLow) lowActive++;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          active--;
          if (isLow) lowActive--;
          nextSlot();
        });
    };
    if (background.active() && !low.has(key)) low.set(key, Object.assign(start(true), { urgent: start(false) }));
    else urgent.push(start(false));
    nextSlot();
  });
}

function promote(key) {
  const job = low.get(key);
  if (!job) return;
  low.delete(key);
  urgent.push(job.urgent);
  nextSlot();
}

/**
 * Id TMDB d'un titre d'apres son nom et son annee (films et series IPTV sans id). Pas de cache
 * (le resultat est garde par l'appelant). Retient le premier resultat dont le titre (ou le titre
 * original) correspond, a un an pres quand l'annee est connue. null si rien de sur.
 */
/**
 * Id TMDB d'un titre par recherche (nom exact, annee a un an pres si connue). Sans annee, plusieurs
 * titres du meme nom (Serenity 2005 / 2019) : le plus connu seulement s'il l'est nettement plus
 * (5 fois plus de votes), sinon null et out.ambiguous = true.
 */
async function searchId(type, title, year, norm, out = {}) {
  if (!enabled() || !title) return null;
  const mediaType = type === 'series' ? 'tv' : 'movie';
  const params = new URLSearchParams({ language: lang(), query: title, include_adult: 'false' });
  if (year) params.set(mediaType === 'movie' ? 'year' : 'first_air_date_year', String(year));
  let r = await slot(() => getJson(`${API}/search/${mediaType}?${params}&api_key=${apiKey()}`, { timeout: 15000 }));
  // Annee du fournisseur parfois fausse (date d'ajout) : nouvel essai sans annee.
  if (year && !r?.results?.length) {
    params.delete(mediaType === 'movie' ? 'year' : 'first_air_date_year');
    r = await slot(() => getJson(`${API}/search/${mediaType}?${params}&api_key=${apiKey()}`, { timeout: 15000 }));
  }
  const want = norm(title);
  const matches = [];
  for (const x of (r?.results || []).slice(0, year ? 8 : 20)) {
    const names = [x.title, x.original_title, x.name, x.original_name].filter(Boolean).map(norm);
    if (!names.includes(want)) continue;
    const y = Number(String(x.release_date || x.first_air_date || '').slice(0, 4)) || null;
    if (year && y && Math.abs(y - year) > 1) continue;
    if (year) return x.id;
    matches.push(x);
  }
  if (matches.length <= 1) return matches[0]?.id || null;
  const [a, b] = matches.map((x) => x.vote_count || 0).sort((x, y) => y - x);
  if (a >= 50 && a >= 5 * b) return matches.find((x) => (x.vote_count || 0) === a).id;
  out.ambiguous = true;
  return null;
}

/** Requete TMDB, refaite un peu plus tard si TMDB demande de ralentir (HTTP 429). */
async function fetchTmdb(url, key) {
  for (let n = 1; ; n++) {
    try {
      return await slot(() => getJson(url, { timeout: 15000 }), key);
    } catch (e) {
      if (n >= 4 || e.message !== 'HTTP 429') throw e;
      await new Promise((r) => setTimeout(r, 1000 * n));
    }
  }
}

/** GET TMDB en cache. La cle API n'entre pas dans la cle de cache. */
function get(path, params = {}, { ttl = DAY, stale = 7 * DAY, language = lang(), shrink } = {}) {
  const q = new URLSearchParams({ language, ...params });
  const ck = `tmdb|${path}|${q}`;
  if (!background.active()) promote(ck);
  return cache.cached(
    ck,
    ttl,
    // shrink : ne garde en cache que ce qui sert (reponses volumineuses).
    () => fetchTmdb(`${API}${path}?${q}&api_key=${apiKey()}`, ck).then((j) => (shrink && j ? shrink(j) : j)),
    { stale }
  );
}

/** Saisons d'une reponse /tv/{id}?append_to_response=season/N : seulement ce que lit episodes(). */
function slimSeasons(r) {
  const out = {};
  for (const [k, v] of Object.entries(r)) {
    if (!k.startsWith('season/')) continue;
    out[k] = {
      episodes: (v?.episodes || []).map((e) => ({
        episode_number: e.episode_number,
        name: e.name,
        overview: e.overview || undefined,
        still_path: e.still_path || undefined,
        air_date: e.air_date || undefined,
        runtime: e.runtime || undefined
      }))
    };
  }
  return out;
}

/** Verifie une cle (utilise par l'admin avant de l'enregistrer). */
async function checkKey(key) {
  await getJson(`${API}/configuration?api_key=${encodeURIComponent(key)}`, { timeout: 10000 });
  return true;
}

// ---- Identifiants -------------------------------------------------------------

/** Stremio (tt..., tmdb:123) -> { mediaType: movie|tv, id } ou null. */
async function resolve(type, sid) {
  const mediaType = type === 'series' ? 'tv' : type === 'movie' ? 'movie' : null;
  if (!mediaType || !sid) return null;
  const m = String(sid).match(/^tmdb:(\d+)$/);
  if (m) return { mediaType, id: Number(m[1]) };
  if (/^tt\d+$/.test(sid)) {
    const r = await get(`/find/${sid}`, { external_source: 'imdb_id' }, { ttl: 30 * DAY, stale: 90 * DAY });
    const hit = (mediaType === 'movie' ? r.movie_results : r.tv_results)?.[0];
    return hit ? { mediaType, id: hit.id } : null;
  }
  return null;
}

/** Id IMDb (tt...) d'un film ou d'une serie TMDB, ou null. */
async function imdbIdOf(type, id) {
  const mediaType = type === 'series' ? 'tv' : 'movie';
  const r = await get(`/${mediaType}/${Number(id)}/external_ids`, {}, { ttl: 30 * DAY, stale: 90 * DAY });
  return /^tt\d+$/.test(r?.imdb_id || '') ? r.imdb_id : null;
}

// ---- Fiches -------------------------------------------------------------------

function details(mediaType, id) {
  const append = ['credits', 'images', 'videos', 'external_ids', 'recommendations', mediaType === 'movie' ? 'release_dates' : 'content_ratings'];
  return get(`/${mediaType}/${id}`, {
    append_to_response: append.join(','),
    include_image_language: `${iso()},en,null`,
    include_video_language: `${iso()},en`
  });
}

function pickLogo(logos) {
  const list = logos || [];
  const by = (l) => list.filter((x) => x.iso_639_1 === l).sort((a, b) => b.vote_average - a.vote_average)[0];
  return (by(iso()) || by('en') || list[0])?.file_path;
}

// TMDB donne la meme langue a une bande-annonce doublee et a sa version sous-titree : seul le nom
// les distingue (« VF » ou « VOST », selon les langues).
const SUBBED = /\bv\.?o\.?(s\.?t?\.?)?([afe]|fr|vf)?\b|sous-?\s?titr|subtitul|sottotitol|untertitel|\bomu\b|\bsub(s|bed|titled|title|titles)?\b|\bsub[ -]?ita\b/i;
const DUBBED = {
  fr: /\bv\.?f\.?[fiq]?\b|version française|doublé/i,
  es: /doblad|\bcastellano\b|en español/i,
  de: /\bdeutsch\b/i,
  it: /\bitaliano\b|doppiat/i
};
/** Le nom d'une video dit-il qu'elle est doublee dans la langue des fiches ? */
const isDubbed = (name) => !SUBBED.test(name || '') && !!DUBBED[iso()]?.test(name || '');

/** Ordre des videos : bande-annonce doublee, puis teaser double, puis version sous-titree, puis les autres langues. */
function videoRank(v) {
  const trailer = v.type === 'Trailer';
  if (v.iso_639_1 !== iso()) return trailer ? 6 : 7;
  if (SUBBED.test(v.name || '')) return trailer ? 3 : 5;
  if (isDubbed(v.name)) return trailer ? 0 : 2;
  return trailer ? 1 : 4;
}

function certification(d, mediaType) {
  if (mediaType === 'movie') {
    const r = (d.release_dates?.results || []).find((x) => x.iso_3166_1 === region());
    return (r?.release_dates || []).map((x) => x.certification).find(Boolean);
  }
  return (d.content_ratings?.results || []).find((x) => x.iso_3166_1 === region())?.rating || undefined;
}

let genreNames = { movie: {}, tv: {} };

/** Apercu (format meta Stremio) a partir d'un resultat de liste TMDB. */
function previewOf(r, type) {
  const mediaType = type === 'series' ? 'tv' : 'movie';
  const date = r.release_date || r.first_air_date || '';
  return {
    id: `tmdb:${r.id}`,
    type,
    name: r.title || r.name,
    poster: img(r.poster_path, 'w500'),
    background: img(r.backdrop_path, 'w1280'),
    description: r.overview || undefined,
    releaseInfo: date.slice(0, 4) || undefined,
    released: date ? `${date}T00:00:00.000Z` : undefined,
    imdbRating: r.vote_average ? r.vote_average.toFixed(1) : undefined,
    genres: (r.genre_ids || []).map((g) => genreNames[mediaType][g]).filter(Boolean),
    moviedb_id: r.id,
    fr: true
  };
}

/** Fiche complete au format meta Stremio (ce qu'attend le reste de Stremfin). */
function toMeta(type, sid, d, mediaType) {
  const isMovie = mediaType === 'movie';
  const imdb = d.external_ids?.imdb_id || d.imdb_id || undefined;
  const date = d.release_date || d.first_air_date || '';
  const ended = ['Ended', 'Canceled'].includes(d.status);
  const runtime = isMovie ? d.runtime : d.episode_run_time?.[0] || d.last_episode_to_air?.runtime;
  const crew = d.credits?.crew || [];
  const links = [];
  for (const c of crew.filter((x) => x.job === 'Director').slice(0, 3)) links.push({ name: c.name, category: 'Directors' });
  for (const c of (d.created_by || []).slice(0, 3)) links.push({ name: c.name, category: 'Writers' });
  for (const c of crew.filter((x) => ['Screenplay', 'Writer'].includes(x.job)).slice(0, 4)) links.push({ name: c.name, category: 'Writers' });
  const videos = (d.videos?.results || [])
    .filter((v) => v.site === 'YouTube' && ['Trailer', 'Teaser'].includes(v.type))
    .sort((a, b) => videoRank(a) - videoRank(b));
  return {
    id: sid,
    type,
    name: d.title || d.name,
    description: d.overview || undefined,
    poster: img(d.poster_path, 'w500'),
    background: img(d.backdrop_path, 'w1280'),
    logo: img(pickLogo(d.images?.logos), 'w500'),
    releaseInfo: isMovie ? date.slice(0, 4) : `${date.slice(0, 4)}–${ended ? (d.last_air_date || '').slice(0, 4) : ''}`,
    released: date ? `${date}T00:00:00.000Z` : undefined,
    imdbRating: d.vote_average ? d.vote_average.toFixed(1) : undefined,
    genres: (d.genres || []).map((g) => g.name),
    runtime: runtime ? `${runtime} min` : undefined,
    imdb_id: imdb,
    moviedb_id: d.id,
    tagline: d.tagline || undefined,
    certification: certification(d, mediaType),
    studios: (isMovie ? d.production_companies : d.networks || []).map((x) => x.name).slice(0, 5),
    app_extras: {
      cast: (d.credits?.cast || []).slice(0, 25).map((c) => ({ name: c.name, character: c.character, photo: img(c.profile_path, 'w185') }))
    },
    links,
    trailers: videos.slice(0, 3).map((v) => ({ source: v.key, type: v.type, dubbed: videoRank(v) <= 2 })),
    collection: d.belongs_to_collection
      ? { id: d.belongs_to_collection.id, name: d.belongs_to_collection.name, poster: img(d.belongs_to_collection.poster_path, 'w500'), background: img(d.belongs_to_collection.backdrop_path, 'w1280') }
      : undefined,
    recommendations: (d.recommendations?.results || []).slice(0, 20).map((r) => previewOf(r, type)),
    fr: true
  };
}

/** Si le resume manque dans la langue choisie, on prend celui en anglais. */
async function withFallbackOverview(mediaType, id, d) {
  if (d.overview || iso() === 'en') return d;
  try {
    const en = await get(`/${mediaType}/${id}`, {}, { language: 'en-US' });
    return { ...d, overview: en.overview };
  } catch {
    return d;
  }
}

/** Episodes de toutes les saisons (20 saisons par requete grace a append_to_response). */
async function episodes(d, imdb) {
  const numbers = (d.seasons || []).map((s) => s.season_number);
  const out = [];
  for (let i = 0; i < numbers.length; i += 20) {
    const chunk = numbers.slice(i, i + 20);
    const r = await get(`/tv/${d.id}`, { append_to_response: chunk.map((n) => `season/${n}`).join(',') }, { ttl: 12 * HOUR, shrink: slimSeasons });
    for (const n of chunk) {
      for (const e of r[`season/${n}`]?.episodes || []) {
        const tmdbVid = `tmdb:${d.id}:${n}:${e.episode_number}`;
        out.push({
          // Id tt:saison:episode si connu : c'est le format que comprennent presque tous les addons de sources.
          id: imdb ? `${imdb}:${n}:${e.episode_number}` : tmdbVid,
          tmdbVid,
          season: n,
          episode: e.episode_number,
          name: e.name,
          overview: e.overview || undefined,
          thumbnail: img(e.still_path, 'w780'),
          released: e.air_date ? `${e.air_date}T00:00:00.000Z` : undefined,
          runtime: e.runtime ? `${e.runtime} min` : undefined
        });
      }
    }
  }
  return out;
}

/** Fiche complete (series : avec les episodes). null si TMDB ne connait pas l'id. */
async function meta(type, sid) {
  if (!enabled()) return null;
  const r = await resolve(type, sid);
  if (!r) return null;
  const d = await withFallbackOverview(r.mediaType, r.id, await details(r.mediaType, r.id));
  const m = toMeta(type, sid, d, r.mediaType);
  if (r.mediaType === 'tv') m.videos = await episodes(d, m.imdb_id);
  return m;
}

/** Version legere (sans episodes) pour traduire les elements des listes. */
async function previewMeta(type, sid) {
  if (!enabled()) return null;
  const r = await resolve(type, sid);
  if (!r) return null;
  return toMeta(type, sid, await details(r.mediaType, r.id), r.mediaType);
}

// Types de sortie TMDB : 4 = numerique (VOD), 5 = physique (DVD/Blu-ray), 6 = TV.
const HOME_RELEASE = [4, 5, 6];
const THEATRICAL_WINDOW = 180 * DAY;

/**
 * Le titre est-il deja sorti en VOD, DVD ou a la TV ?
 * Series : premiere diffusion passee. Films : sortie numerique/physique/TV passee
 * (n'importe quel pays), ou a defaut sortie en salle de plus de 6 mois.
 * Titre inconnu de TMDB : considere comme disponible (on ne masque pas a l'aveugle).
 */
async function released(type, sid, preview = {}) {
  const now = Date.now();
  if (type === 'series' && preview.released) return Date.parse(preview.released) <= now;
  if (!enabled()) return true;
  try {
    const r = await resolve(type, sid);
    if (!r) return true;
    // Requete legere (dates seules, ~20 Ko) : verifiee pour chaque titre des bibliotheques,
    // la fiche complete (~230 Ko) rendrait l'ouverture d'une bibliotheque tres lente.
    const d = await get(`/${r.mediaType}/${r.id}`, r.mediaType === 'movie' ? { append_to_response: 'release_dates' } : {});
    if (r.mediaType === 'tv') return !!d.first_air_date && Date.parse(d.first_air_date) <= now;
    const dates = (d.release_dates?.results || []).flatMap((c) => c.release_dates || []);
    if (dates.some((x) => HOME_RELEASE.includes(x.type) && Date.parse(x.release_date) <= now)) return true;
    return !!d.release_date && Date.parse(d.release_date) <= now - THEATRICAL_WINDOW;
  } catch {
    return true;
  }
}

async function collection(id) {
  const c = await get(`/collection/${id}`);
  return {
    id: `tmdbcol:${c.id}`,
    type: 'collection',
    name: c.name,
    description: c.overview || undefined,
    poster: img(c.poster_path, 'w500'),
    background: img(c.backdrop_path, 'w1280'),
    parts: (c.parts || [])
      .filter((p) => p.release_date)
      .sort((a, b) => a.release_date.localeCompare(b.release_date))
      .map((p) => previewOf(p, 'movie')),
    fr: true
  };
}

// ---- Catalogues ------------------------------------------------------------------

// Bibliotheques "Mes medias" : grandes categories, triables (nom, date, note) depuis les apps.
const CATEGORIES = [
  { id: 'tmdb-cat-movies', type: 'movie', fr: 'Films', en: 'Movies', es: 'Películas', de: 'Filme', it: 'Film', params: { without_genres: '16,99' } },
  { id: 'tmdb-cat-series', type: 'series', fr: 'Séries TV', en: 'TV shows', es: 'Series de TV', de: 'TV-Serien', it: 'Serie TV', params: { without_genres: '16,99,10762,10763,10764,10767' } },
  { id: 'tmdb-cat-anim-movies', type: 'movie', fr: "Films d'animation", en: 'Animated movies', es: 'Películas de animación', de: 'Animationsfilme', it: 'Film d\'animazione', params: { with_genres: '16' } },
  { id: 'tmdb-cat-anim-series', type: 'series', fr: "Séries d'animation", en: 'Animated series', es: 'Series de animación', de: 'Animationsserien', it: 'Serie d\'animazione', params: { with_genres: '16' } },
  { id: 'tmdb-cat-anime', type: 'series', fr: 'Animés', en: 'Anime', es: 'Anime', de: 'Anime', it: 'Anime', params: { with_genres: '16', with_original_language: 'ja' }, defaultEnabled: false },
  { id: 'tmdb-cat-docs', type: 'movie', fr: 'Documentaires', en: 'Documentaries', es: 'Documentales', de: 'Dokumentarfilme', it: 'Documentari', params: { with_genres: '99' }, defaultEnabled: false },
  { id: 'tmdb-cat-docuseries', type: 'series', fr: 'Séries documentaires', en: 'Docuseries', es: 'Series documentales', de: 'Dokuserien', it: 'Docuserie', params: { with_genres: '99' }, defaultEnabled: false },
  { id: 'tmdb-cat-kids', type: 'series', fr: 'Jeunesse', en: 'Kids', es: 'Infantil', de: 'Kinder', it: 'Bambini', params: { with_genres: '10762' }, defaultEnabled: false }
];

const tr = (x) => x[iso()] || x.en;

/**
 * Tri demande par l'app -> parametres /discover. Les tris par nom ou par date ne gardent que des
 * titres un minimum connus (sinon : des milliers de titres obscurs en tete de liste).
 */
function sortParams(mediaType, sort) {
  const [k, dir = 'desc'] = String(sort || 'popularity').split('.');
  const today = new Date().toISOString().slice(0, 10);
  const dateField = mediaType === 'movie' ? 'primary_release_date' : 'first_air_date';
  switch (k) {
    case 'name':
      return { sort_by: `${mediaType === 'movie' ? 'title' : 'name'}.${dir}`, 'vote_count.gte': 200 };
    case 'date':
      return { sort_by: `${dateField}.${dir}`, [`${dateField}.lte`]: today, 'vote_count.gte': 30 };
    case 'recent':
      return { sort_by: `${dateField}.desc`, [`${dateField}.lte`]: today, 'vote_count.gte': 20 };
    case 'rating':
      return { sort_by: `vote_average.${dir}`, 'vote_count.gte': 500 };
    default:
      return { sort_by: `popularity.${dir}` };
  }
}

function catalogDefs() {
  const L = labels();
  const defs = [];
  const genres = (t) => Object.values(genreNames[t === 'series' ? 'tv' : 'movie']);
  for (const c of CATEGORIES) {
    defs.push({ type: c.type, id: c.id, name: tr(c), plainName: true, extra: [{ name: 'genre', options: genres(c.type) }, { name: 'skip' }], defaultEnabled: c.defaultEnabled !== false });
  }
  for (const type of ['movie', 'series']) {
    const g = { name: 'genre', options: genres(type) };
    // Listes : desormais proposees en option (les categories alimentent "Mes medias").
    defs.push(
      { type, id: 'tmdb-trending', name: L.trending, extra: [{ name: 'skip' }], defaultEnabled: false },
      { type, id: 'tmdb-popular', name: L.popular, extra: [g, { name: 'skip' }], defaultEnabled: false },
      { type, id: 'tmdb-toprated', name: L.toprated, extra: [g, { name: 'skip' }], defaultEnabled: false },
      { type, id: 'tmdb-now', name: type === 'movie' ? L.nowMovie : L.nowSeries, extra: [{ name: 'skip' }], defaultEnabled: false }
    );
    defs.push({ type, id: 'tmdb-search', name: L.search, extra: [{ name: 'search', isRequired: true }] });
  }
  defs.push({ type: 'collection', id: 'tmdb-sagas', name: L.sagas, plainName: true, defaultEnabled: false, extra: [{ name: 'skip' }] });
  return defs;
}

/** Addon virtuel, place avant les addons du profil quand une cle TMDB est configuree. */
function addons() {
  if (!enabled()) return [];
  return [
    {
      url: ADDON_URL,
      manifest: { id: 'stremfin.tmdb', name: 'TMDB', version: '1.0.0', resources: ['catalog'], types: ['movie', 'series', 'collection'], catalogs: catalogDefs() }
    }
  ];
}

function genreId(type, name) {
  const map = genreNames[type === 'series' ? 'tv' : 'movie'];
  const hit = Object.entries(map).find(([, n]) => n === name);
  return hit ? hit[0] : null;
}

async function catalog(type, id, extra = {}) {
  const mediaType = type === 'series' ? 'tv' : 'movie';
  const page = Math.floor((Number(extra.skip) || 0) / 20) + 1;
  if (page > 500) return { metas: [] };
  const genre = extra.genre ? genreId(type, extra.genre) : null;
  let path;
  let params = { page };

  if (id === 'tmdb-sagas') return { metas: await sagas(Number(extra.skip) || 0) };
  const category = CATEGORIES.find((c) => c.id === id);
  if (id === 'tmdb-search') {
    if (!extra.search) return { metas: [] };
    path = `/search/${mediaType}`;
    params.query = extra.search;
  } else if (id === 'tmdb-trending') {
    path = `/trending/${mediaType}/day`;
  } else if (id === 'tmdb-now') {
    path = mediaType === 'movie' ? '/movie/now_playing' : '/tv/on_the_air';
    params.region = region();
  } else if (id === 'tmdb-popular' && !genre && !extra.sort) {
    path = `/${mediaType}/popular`;
    params.region = region();
  } else if (id === 'tmdb-toprated' && !genre && !extra.sort) {
    path = `/${mediaType}/top_rated`;
  } else {
    // Categorie, genre ou tri : /discover.
    path = `/discover/${mediaType}`;
    Object.assign(params, category?.params || {}, sortParams(mediaType, extra.sort || (id === 'tmdb-toprated' ? 'rating' : 'popularity')));
    // Genre choisi dans l'app : s'ajoute a celui de la categorie (ET logique).
    if (genre) params.with_genres = [params.with_genres, genre].filter(Boolean).join(',');
  }
  // Recherche : gardee une semaine (servie tout de suite, mise a jour en arriere-plan apres 6 h).
  const r = await get(path, params, id === 'tmdb-search' ? { ttl: 6 * HOUR, stale: 7 * DAY } : { ttl: 3 * HOUR, stale: 2 * DAY });
  return { metas: (r.results || []).map((x) => previewOf(x, type)) };
}

// ---- Filmographie d'une personne -----------------------------------------------------------

// Emissions ou la personne passe en invitee (talk-shows, actualites, telerealite) : pas sa filmographie.
const GUEST_GENRES = new Set([10767, 10763, 10764]);

/**
 * Films et series d'une personne (acteur, realisation, scenario), les plus connus d'abord, d'apres
 * son nom (les fiches de Stremfin ne gardent que le nom et la photo des personnes).
 * Renvoie { person: { id, name, photo, bio } | null, metas: [meta] }.
 */
async function personCredits(name) {
  if (!enabled() || !name) return { person: null, metas: [] };
  const s = await get('/search/person', { query: name }, { ttl: 7 * DAY, stale: 30 * DAY });
  const p = (s.results || []).find((x) => String(x.name).toLowerCase() === String(name).toLowerCase()) || (s.results || [])[0];
  if (!p) return { person: null, metas: [] };
  const [c, d] = await Promise.all([get(`/person/${p.id}/combined_credits`, {}, { ttl: DAY, stale: 7 * DAY }), get(`/person/${p.id}`, {}, { ttl: 7 * DAY, stale: 30 * DAY }).catch(() => ({}))]);
  const crewJobs = new Set(['Director', 'Writer', 'Screenplay', 'Creator', 'Novel']);
  const seen = new Set();
  const list = [...(c.cast || []), ...(c.crew || []).filter((x) => crewJobs.has(x.job))]
    .filter((x) => (x.media_type === 'movie' || x.media_type === 'tv') && !(x.genre_ids || []).some((g) => GUEST_GENRES.has(g)))
    .filter((x) => {
      const k = `${x.media_type}|${x.id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0))
    .slice(0, 80);
  return {
    person: { id: p.id, name: p.name, photo: img(p.profile_path, 'w185'), bio: d.biography || undefined },
    metas: list.map((x) => previewOf(x, x.media_type === 'tv' ? 'series' : 'movie'))
  };
}

// ---- Sources des collections Nuvio ---------------------------------------------------------

// Champs de "filters" deja traites a part (les autres passent tels quels a /discover).
// Pages lues au plus d'une liste TMDB (20 titres par page).
const LIST_PAGES = 50;
const SOURCE_FILTERS_DONE = ['withGenres', 'year'];

/** Valeur d'un filtre : "today", "today-30" ou "today+90" donne la date du jour decalee. */
function filterValue(v) {
  if (Array.isArray(v)) return v.join(',');
  const m = /^today([+-]\d+)?$/.exec(String(v));
  return m ? new Date(Date.now() + Number(m[1] || 0) * DAY).toISOString().slice(0, 10) : v;
}

/**
 * Une page (20 titres) d'une source TMDB de collection Nuvio : decouverte (tri, genres, annee,
 * autres filtres) ou liste, saga, societe, chaine, personne ou realisateur designe par tmdbId.
 */
async function collectionSource(src, skip = 0) {
  if (!enabled()) return { metas: [] };
  const type = String(src.mediaType || '').toUpperCase() === 'TV' ? 'series' : 'movie';
  const mediaType = type === 'series' ? 'tv' : 'movie';
  const page = Math.floor((Number(skip) || 0) / 20) + 1;
  if (page > 500) return { metas: [] };
  const kind = String(src.tmdbSourceType || 'DISCOVER').toUpperCase();
  const id = Number(src.tmdbId) || null;
  const opts = { ttl: 3 * HOUR, stale: 2 * DAY };
  // Liste limitee a un type (collections creees dans l'admin) : lue en entier, puis filtree, pour
  // que ses pages restent pleines meme si films et series y sont melanges.
  if (kind === 'LIST' && id && src.onlyType) {
    const first = await get(`/list/${id}`, { page: 1 }, opts);
    const pages = Math.min(LIST_PAGES, Number(first.total_pages) || 1);
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => get(`/list/${id}`, { page: i + 2 }, opts)));
    const all = [first, ...rest].flatMap((r) => r.items || []).filter((x) => (x.media_type || 'movie') === mediaType);
    const from = Number(skip) || 0;
    return { metas: all.slice(from, from + 20).map((x) => previewOf(x, type)), total: all.length };
  }
  if (kind === 'LIST' && id) {
    const r = await get(`/list/${id}`, { page }, opts);
    const items = (r.items || []).filter((x) => ['movie', 'tv'].includes(x.media_type || mediaType));
    return { metas: items.map((x) => previewOf(x, (x.media_type || mediaType) === 'tv' ? 'series' : 'movie')) };
  }
  // Films realises par quelqu'un (/discover melange tout ce qu'il a fait : production, scenario...).
  if (kind === 'DIRECTOR' && id) {
    const all = directed(await get(`/person/${id}/movie_credits`, {}, opts));
    const from = Number(skip) || 0;
    return { metas: all.slice(from, from + 20).map((x) => previewOf(x, 'movie')), total: all.length };
  }
  if (kind === 'COLLECTION' && id) return { metas: page > 1 ? [] : (await collection(id)).parts };
  const params = { page, ...discoverParams(src, kind, id, mediaType) };
  const r = await get(`/discover/${mediaType}`, params, opts);
  return { metas: (r.results || []).map((x) => previewOf(x, type)), total: r.total_results };
}

/** Parametres de /discover d'une source (sans la page). */
function discoverParams(src, kind, id, mediaType) {
  const f = src.filters || {};
  const params = { sort_by: src.sortBy || 'popularity.desc' };
  if (f.withGenres) params.with_genres = String(f.withGenres);
  if (f.year) params[mediaType === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = Number(f.year);
  for (const [k, v] of Object.entries(f)) {
    if (SOURCE_FILTERS_DONE.includes(k) || v === null || v === undefined || v === '') continue;
    params[k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())] = filterValue(v);
  }
  if (kind === 'COMPANY' && id) params.with_companies = id;
  if (kind === 'NETWORK' && id) params.with_networks = id;
  if (kind === 'PERSON' && id) params.with_people = id;
  // Tri par note : seulement des titres assez votes (sinon des inconnus a 10/10 en tete).
  if (/^vote_average/.test(params.sort_by) && !params['vote_count.gte']) params['vote_count.gte'] = 200;
  return params;
}

// ---- Groupe dans un ordre choisi ------------------------------------------------------------

const dateOf = (x) => x.release_date || x.first_air_date || '';
const titleOf = (x) => String(x.title || x.name || '');
const byTitle = new Intl.Collator('fr', { numeric: true, ignorePunctuation: true, sensitivity: 'base' });
// Ordres au choix d'un groupe : comparaison de deux titres (reponses de TMDB).
const ORDERS = {
  popular: (a, b) => (b.popularity || 0) - (a.popularity || 0),
  recent: (a, b) => dateOf(b).localeCompare(dateOf(a)),
  rating: (a, b) => (b.vote_average || 0) - (a.vote_average || 0) || (b.vote_count || 0) - (a.vote_count || 0),
  oldest: (a, b) => dateOf(a).localeCompare(dateOf(b)),
  name: (a, b) => byTitle.compare(titleOf(a), titleOf(b))
};

// Pages lues par source pour l'ordre alphabetique (20 titres par page, les plus populaires).
const NAME_PAGES = 25;

/** Votes demandes par les filtres d'une source, ou 0. */
const votesOf = (src) => Number(src.filters?.['vote_count.gte'] ?? src.filters?.voteCountGte) || 0;

/** Lecteur d'une source dans cet ordre : page(n) -> titres bruts de TMDB, null a la fin. */
function orderedReader(src, order, votes) {
  const mediaType = String(src.mediaType || '').toUpperCase() === 'TV' ? 'tv' : 'movie';
  const kind = String(src.tmdbSourceType || 'DISCOVER').toUpperCase();
  const id = Number(src.tmdbId) || null;
  const opts = { ttl: 3 * HOUR, stale: 2 * DAY };
  const typed = (x) => ({ ...x, media_type: x.media_type || mediaType });
  // Liste, saga, realisateur : lus en entier, puis tries ici.
  const whole = {
    LIST: async () => {
      const first = await get(`/list/${id}`, { page: 1 }, opts);
      const pages = Math.min(LIST_PAGES, Number(first.total_pages) || 1);
      const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => get(`/list/${id}`, { page: i + 2 }, opts)));
      return [first, ...rest].flatMap((r) => r.items || []).map(typed).filter((x) => (src.onlyType ? x.media_type === mediaType : ['movie', 'tv'].includes(x.media_type)));
    },
    COLLECTION: async () => ((await get(`/collection/${id}`)).parts || []).filter((x) => x.release_date).map((x) => ({ ...x, media_type: 'movie' })),
    DIRECTOR: async () => directed(await get(`/person/${id}/movie_credits`, {}, opts)).map((x) => ({ ...x, media_type: 'movie' }))
  }[kind];
  if (whole && id) return async (n) => (n > 1 ? null : (await whole()).sort(ORDERS[order]));

  const params = discoverParams(src, kind, id, mediaType);
  const date = mediaType === 'movie' ? 'primary_release_date' : 'first_air_date';
  params.sort_by = { popular: 'popularity.desc', recent: `${date}.desc`, rating: 'vote_average.desc', oldest: `${date}.asc`, name: 'popularity.desc' }[order];
  if (votes) params['vote_count.gte'] = Math.max(votes, Number(params['vote_count.gte']) || 0);
  if (order === 'recent' || order === 'oldest') {
    // Titres deja sortis seulement (sinon ceux annonces pour dans dix ans ouvrent la liste).
    const today = new Date().toISOString().slice(0, 10);
    if (!params[`${date}.lte`] || params[`${date}.lte`] > today) params[`${date}.lte`] = today;
  }
  const load = (n) => get(`/discover/${mediaType}`, { page: n, ...params }, opts);
  const rows = (r) => (r.results || []).map((x) => ({ ...x, media_type: mediaType }));
  // TMDB range par titre d'origine, pas par le titre affiche : les plus populaires sont tries ici.
  if (order === 'name') {
    return async (n) => {
      if (n > 1) return null;
      const first = await load(1);
      const pages = Math.min(NAME_PAGES, Number(first.total_pages) || 1);
      const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => load(i + 2)));
      return [first, ...rest].flatMap(rows).sort(ORDERS.name);
    };
  }
  return async (n) => {
    if (n > 500) return null;
    const list = rows(await load(n));
    return list.length ? list : null;
  };
}

/**
 * Plusieurs sources TMDB reunies dans un seul ordre (popular, recent, rating, oldest, name), sans
 * doublons : a chaque tour, le premier titre des listes, deja triees. partial : une source ne repond pas.
 */
async function orderedSources(sources, order, skip = 0, size = 50) {
  if (!enabled() || !ORDERS[order]) return { metas: [] };
  // Votes minimum : ceux que demandent les listes du groupe, pour que des inconnus n'ouvrent pas la liste.
  const asked = sources.map(votesOf).filter(Boolean);
  const votes = order === 'popular' || order === 'name' ? 0 : order === 'rating' ? (asked.length ? Math.max(...asked) : 200) : asked.length ? Math.min(...asked) : 10;
  let partial = false;
  const streams = sources.map((src) => ({ read: orderedReader(src, order, votes), items: [], at: 0, page: 0, done: false }));
  const next = async (s) => {
    try {
      const items = await s.read(++s.page);
      s.items = items || [];
      s.done = !items?.length;
    } catch {
      s.items = [];
      s.done = partial = true;
    }
    s.at = 0;
  };
  await Promise.all(streams.map(next));
  const want = skip + size;
  const out = [];
  const seen = new Set();
  for (;;) {
    let best = null;
    for (const s of streams) if (!s.done && (!best || ORDERS[order](s.items[s.at], best.items[best.at]) < 0)) best = s;
    if (!best || out.length >= want) break;
    const x = best.items[best.at++];
    const key = `${x.media_type}|${x.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(x);
    }
    if (best.at >= best.items.length) await next(best);
  }
  return { metas: out.slice(skip, want).map((x) => previewOf(x, x.media_type === 'tv' ? 'series' : 'movie')), partial };
}

/** Films realises par quelqu'un, d'apres ses credits, du plus connu au moins connu. */
function directed(r) {
  const seen = new Set();
  return (r.crew || [])
    .filter((x) => x.job === 'Director' && x.vote_count >= 20 && !(x.genre_ids || []).some((g) => g === 99 || g === 10402) && !seen.has(x.id) && seen.add(x.id))
    .sort((a, b) => b.vote_count - a.vote_count);
}

// ---- Sagas -------------------------------------------------------------------------
// TMDB n'a pas de liste des collections : on les deduit des films populaires et les
// mieux notes (belongs_to_collection), puis on les classe par popularite.

let sagasList = null;
let sagasLoading = null;

function loadSagas() {
  if (sagasLoading) return sagasLoading;
  sagasLoading = (async () => {
    const t0 = Date.now();
    const lists = [];
    for (let page = 1; page <= 5; page++) {
      lists.push(get('/movie/popular', { page }), get('/movie/top_rated', { page }));
    }
    for (let page = 1; page <= 3; page++) lists.push(get('/trending/movie/week', { page }));
    const movies = new Map();
    for (const r of await Promise.allSettled(lists)) {
      for (const m of r.value?.results || []) movies.set(m.id, m);
    }
    const found = new Map();
    await Promise.all(
      [...movies.values()].map(async (m) => {
        try {
          const d = await details('movie', m.id);
          const c = d.belongs_to_collection;
          if (c) found.set(c.id, (found.get(c.id) || 0) + (m.popularity || 0));
        } catch {}
      })
    );
    const cols = await Promise.all(
      [...found.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => collection(id).catch(() => null))
    );
    sagasList = cols.filter((c) => c && c.parts.length > 1);
    log(`[tmdb] ${sagasList.length} sagas indexées en ${Date.now() - t0} ms`);
    return sagasList;
  })().finally(() => {
    sagasLoading = null;
  });
  return sagasLoading;
}

async function sagas(skip) {
  const list = sagasList || (await loadSagas());
  return list.slice(skip, skip + 50).map(({ parts, ...c }) => c);
}

// ---- Prechauffage ---------------------------------------------------------------------

let warmTimer = null;

/** Charge les genres et indexe les sagas. force : on refait l'index des sagas. */
async function warm(force = false) {
  clearTimeout(warmTimer);
  if (force) sagasList = null;
  if (!enabled()) return;
  try {
    const [m, t] = await Promise.all([get('/genre/movie/list', {}, { ttl: 7 * DAY }), get('/genre/tv/list', {}, { ttl: 7 * DAY })]);
    genreNames = {
      movie: Object.fromEntries((m.genres || []).map((g) => [g.id, g.name])),
      tv: Object.fromEntries((t.genres || []).map((g) => [g.id, g.name]))
    };
    loadSagas().catch(() => {});
    warmTimer = setTimeout(() => { sagasList = null; warm(); }, DAY);
    warmTimer.unref();
  } catch (e) {
    log(`[tmdb] indisponible : ${e.message}`);
  }
}

// ---- Listes de l'accueil (src/home.js) ---------------------------------------------------

/** Tendances TMDB : media 'movie' | 'series' | 'all', period 'day' | 'week' ; page de 20. */
async function trending(media, period = 'day', page = 1) {
  if (!enabled()) return [];
  const m = media === 'series' ? 'tv' : media === 'movie' ? 'movie' : 'all';
  const r = await get(`/trending/${m}/${period === 'week' ? 'week' : 'day'}`, { page }, { ttl: 3 * HOUR, stale: 2 * DAY });
  return (r.results || [])
    .filter((x) => (m === 'all' ? ['movie', 'tv'].includes(x.media_type) : true))
    .map((x) => previewOf(x, (m === 'all' ? x.media_type : m) === 'tv' ? 'series' : 'movie'));
}

/** Films populaires et courts (moins de `maxMinutes`), bien notes : "Peu de temps ?". */
async function shortMovies(page = 1, maxMinutes = 100) {
  if (!enabled()) return [];
  const params = { page, 'with_runtime.lte': maxMinutes, 'with_runtime.gte': 60, 'vote_count.gte': 300, 'vote_average.gte': 6.5, sort_by: 'popularity.desc' };
  const r = await get('/discover/movie', params, { ttl: 12 * HOUR, stale: 7 * DAY });
  return (r.results || []).map((x) => previewOf(x, 'movie'));
}

// ---- Bandeau Spotlight du client web -------------------------------------------------

/**
 * Tendances du jour (fiches completes, dans la langue des fiches) pour le bandeau Spotlight : image
 * de fond, logo, resume, annee, note, duree. media : 'movie', 'series' ou 'all' (les deux).
 */
async function spotlight(limit = 10, media = 'movie') {
  if (!enabled()) return [];
  const m = media === 'series' ? 'tv' : media === 'all' ? 'all' : 'movie';
  const r = await get(`/trending/${m}/day`, { page: 1 }, { ttl: 3 * HOUR, stale: 2 * DAY });
  const list = (r.results || []).filter((x) => x.backdrop_path && (m !== 'all' || ['movie', 'tv'].includes(x.media_type))).slice(0, limit);
  const metas = await Promise.all(
    list.map(async (x) => {
      const kind = m === 'all' ? x.media_type : m;
      try {
        const d = await withFallbackOverview(kind, x.id, await details(kind, x.id));
        return toMeta(kind === 'tv' ? 'series' : 'movie', `tmdb:${x.id}`, d, kind);
      } catch (e) {
        log(`[spotlight] ${kind} ${x.id} : ${e.message}`);
        return null;
      }
    })
  );
  return metas.filter(Boolean);
}

module.exports = { iso, isDubbed, lookup: get, trending, shortMovies, personCredits, searchId, ADDON_URL, enabled, spotlight, collectionSource, orderedSources, checkKey, resolve, imdbIdOf, meta, previewMeta, released, collection, catalog, addons, warm };
