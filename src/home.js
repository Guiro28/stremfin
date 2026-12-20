// Accueil des apps Plex : une liste de rangees reglable (comme Ether). L'accueil par defaut se regle
// dans l'admin (page Accueil) ; un profil peut avoir le sien (onglet Accueil de son espace),
// sinon il suit le defaut.
// Rangee : { id, type, name?, hidden?, opts? }. Types :
//   continue     Reprendre + A suivre (opts.hero : en grand)
//   top10        Top 10 TMDB (opts.period day|week, opts.media all|movie|series)
//   tmdb         liste TMDB (opts.list trending|popular|toprated|now, opts.media all|movie|series)
//   stremfinTop  titres les plus regardes sur ce serveur (opts.days 7|30)
//   because      "Parce que tu as regarde..." (opts.count 1 a 3 rangees)
//   short        "Peu de temps ?" : films courts populaires
//   newEpisodes  episodes sortis cette semaine des series en cours
//   row          une rangee d'une bibliotheque (opts.lib "lib:...", opts.row id de rangee)
//   libraries    une rangee par bibliotheque (celles dont "Accueil" est actif)
const config = require('./config');
const ids = require('./ids');
const tmdb = require('./tmdb');
const { db } = require('./db');

const DEFAULT_ID = 'default';
const TYPES = ['continue', 'top10', 'tmdb', 'stremfinTop', 'because', 'short', 'newEpisodes', 'row', 'libraries'];
const TMDB_LISTS = ['trending', 'popular', 'toprated', 'now'];
const MEDIA = ['all', 'movie', 'series'];

/** Accueil de depart (sur le modele d'Ether), tant que l'admin n'a rien regle. */
const BUILTIN = [
  { id: 'continue', type: 'continue', opts: { hero: true } },
  { id: 'top10', type: 'top10', opts: { period: 'day', media: 'all' } },
  { id: 'trending', type: 'tmdb', opts: { list: 'trending', media: 'all' } },
  { id: 'because', type: 'because', opts: { count: 2 } },
  { id: 'short', type: 'short' },
  { id: 'newep', type: 'newEpisodes' },
  { id: 'libraries', type: 'libraries' }
];

// ---- Textes (langue des fiches, comme le reste de l'accueil Plex) ------------------------------

const L = {
  fr: { continue: 'Reprendre', top10: { day: 'Top 10 du jour', week: 'Top 10 de la semaine' }, trending: 'Tendances de la semaine', popular: 'Populaires', toprated: 'Les mieux notés', now: 'À l’affiche', stremfinTop: 'Les plus regardés sur Stremfin', because: (n) => `Parce que tu as regardé ${n}`, short: 'Peu de temps ?', newEpisodes: 'Nouveaux épisodes', movies: 'films', series: 'séries' },
  en: { continue: 'Continue Watching', top10: { day: 'Top 10 Today', week: 'Top 10 This Week' }, trending: 'Trending This Week', popular: 'Popular', toprated: 'Top Rated', now: 'Now Playing', stremfinTop: 'Most Watched on Stremfin', because: (n) => `Because You Watched ${n}`, short: 'Short on Time', newEpisodes: 'New Episodes', movies: 'movies', series: 'TV shows' },
  es: { continue: 'Seguir viendo', top10: { day: 'Top 10 de hoy', week: 'Top 10 de la semana' }, trending: 'Tendencias de la semana', popular: 'Populares', toprated: 'Mejor valoradas', now: 'En cartelera', stremfinTop: 'Lo más visto en Stremfin', because: (n) => `Porque viste ${n}`, short: '¿Poco tiempo?', newEpisodes: 'Nuevos episodios', movies: 'películas', series: 'series' },
  de: { continue: 'Weiterschauen', top10: { day: 'Top 10 heute', week: 'Top 10 der Woche' }, trending: 'Trends der Woche', popular: 'Beliebt', toprated: 'Am besten bewertet', now: 'Aktuell', stremfinTop: 'Meistgesehen auf Stremfin', because: (n) => `Weil du ${n} gesehen hast`, short: 'Wenig Zeit?', newEpisodes: 'Neue Folgen', movies: 'Filme', series: 'Serien' },
  it: { continue: 'Continua a guardare', top10: { day: 'Top 10 di oggi', week: 'Top 10 della settimana' }, trending: 'Tendenze della settimana', popular: 'Popolari', toprated: 'I più votati', now: 'Al cinema', stremfinTop: 'I più visti su Stremfin', because: (n) => `Perché hai guardato ${n}`, short: 'Poco tempo?', newEpisodes: 'Nuovi episodi', movies: 'film', series: 'serie TV' }
};
const t = () => L[config.get().settings.language] || L.en;

/** Titre par defaut d'une rangee (sans le nom choisi), dans la langue donnee. */
function defaultTitle(row, s = t()) {
  const o = row.opts || {};
  // Libelles "films" / "series" (cles movies / series des textes).
  const media = (base) => (o.media === 'movie' ? `${base} · ${s.movies}` : o.media === 'series' ? `${base} · ${s.series}` : base);
  switch (row.type) {
    case 'continue':
      return s.continue;
    case 'top10':
      return media(s.top10[o.period === 'week' ? 'week' : 'day']);
    case 'tmdb':
      return media(s[o.list] || s.trending);
    case 'stremfinTop':
      return s.stremfinTop;
    case 'short':
      return s.short;
    case 'newEpisodes':
      return s.newEpisodes;
    default:
      return '';
  }
}

/**
 * Nom garde par erreur egal a un titre automatique (ancien reglage, autre periode, autre langue) :
 * ignore, pour que le titre suive les options (Top 10 du jour -> de la semaine).
 */
/** Titres automatiques de toutes les options (admin : le nom affiche suit la periode choisie). */
function autoTitles() {
  const out = {};
  for (const type of ['top10', 'tmdb']) {
    for (const period of ['day', 'week']) {
      for (const list of TMDB_LISTS) {
        for (const media of MEDIA) out[`${type}|${type === 'top10' ? period : list}|${media}`] = defaultTitle({ type, opts: { period, list, media } });
      }
    }
  }
  return out;
}

function isAutoName(row, name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return true;
  const variants = [];
  for (const s of Object.values(L)) {
    for (const period of ['day', 'week']) {
      for (const list of TMDB_LISTS) {
        for (const media of MEDIA) variants.push(defaultTitle({ ...row, opts: { ...row.opts, period, list, media } }, s));
      }
    }
  }
  return variants.some((v) => v && v.toLowerCase() === n);
}

/** Titre affiche : le nom choisi, sinon le titre automatique. */
function titleOf(row) {
  return row.name && !isAutoName(row, row.name) ? row.name : defaultTitle(row);
}

// ---- Reglages : accueil par defaut ou celui du profil ------------------------------------------

function defaultRows() {
  return config.get().homeDefaults?.rows || BUILTIN;
}

function followsDefault(profile) {
  return !profile?.plexHome?.rows;
}

function rowsOf(profile) {
  return followsDefault(profile) ? defaultRows() : profile.plexHome.rows;
}

const cleanName = (v) => String(v || '').trim().slice(0, 60);
const pick = (v, list, def) => (list.includes(v) ? v : def);

/** Rangees envoyees par l'admin, verifiees (types connus, options valides). */
function sanitize(rows) {
  if (!Array.isArray(rows)) throw new Error('Rangées invalides');
  const seen = new Set();
  const out = [];
  for (const r of rows.slice(0, 40)) {
    if (!r || !TYPES.includes(r.type)) continue;
    let id = String(r.id || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || Math.random().toString(36).slice(2, 10);
    while (seen.has(id)) id += 'x';
    seen.add(id);
    const o = r.opts || {};
    const row = { id, type: r.type };
    const name = cleanName(r.name);
    if (r.hidden) row.hidden = true;
    if (r.type === 'continue') row.opts = { hero: o.hero !== false };
    else if (r.type === 'top10') row.opts = { period: pick(o.period, ['day', 'week'], 'day'), media: pick(o.media, MEDIA, 'all') };
    else if (r.type === 'tmdb') row.opts = { list: pick(o.list, TMDB_LISTS, 'trending'), media: pick(o.media, MEDIA, 'all') };
    else if (r.type === 'stremfinTop') row.opts = { days: Number(o.days) === 30 ? 30 : 7 };
    else if (r.type === 'because') row.opts = { count: Math.min(3, Math.max(1, Math.round(Number(o.count) || 2))) };
    else if (r.type === 'row') {
      if (!String(o.lib || '').startsWith('lib:') || !o.row) continue;
      row.opts = { lib: String(o.lib), row: String(o.row) };
    }
    // Nom egal a un titre automatique : pas garde (le titre suit les options).
    if (name && (r.type === 'row' || r.type === 'because' || !isAutoName(row, name))) row.name = name;
    out.push(row);
  }
  return out;
}

/** Enregistre l'accueil par defaut (target "default") ou celui d'un profil. */
function save(target, rows) {
  const clean = sanitize(rows);
  if (target === DEFAULT_ID) config.get().homeDefaults = { rows: clean };
  else target.plexHome = { rows: clean };
  config.save();
  return clean;
}

/** Le profil revient a l'accueil par defaut. */
function useDefault(profile) {
  delete profile.plexHome;
  config.save();
}

// ---- Listes ----------------------------------------------------------------------------------

const jlib = () => require('./jellyfin/library');
const libs = () => require('./libraries');

/** Pages TMDB de 20 titres jusqu'a couvrir start + limit (max). */
async function tmdbPages(load, start, limit, max = 200) {
  const end = Math.min(start + limit, max);
  const out = [];
  for (let page = 1; out.length < end && page <= 10; page++) {
    const metas = await load(page);
    if (!metas.length) break;
    out.push(...metas);
  }
  return out.slice(0, max);
}

/** Liste TMDB, films et series meles si media = all (en alternant). */
async function tmdbList(list, media, page) {
  // Tendances de la semaine (le Top 10 prend celles du jour, par defaut).
  if (list === 'trending') return tmdb.trending(media, 'week', page);
  const one = async (type) => (await tmdb.catalog(type, `tmdb-${list}`, { skip: (page - 1) * 20 })).metas || [];
  if (media !== 'all') return one(media);
  const [m, s] = await Promise.all([one('movie'), one('series')]);
  const out = [];
  for (let i = 0; i < Math.max(m.length, s.length); i++) out.push(...[m[i], s[i]].filter(Boolean));
  return out;
}

/** Element (film ou serie) d'une lecture : l'episode devient sa serie. */
function titleEntry(uuid) {
  const e = ids.get(uuid);
  if (!e) return null;
  if (e.kind === 'episode') return e.data.seriesUuid ? ids.get(e.data.seriesUuid) : null;
  return ['movie', 'series'].includes(e.kind) ? e : null;
}

const topStmt = db.prepare('SELECT uuid, COUNT(DISTINCT profile) AS viewers, COUNT(*) AS plays FROM plays WHERE started >= ? GROUP BY uuid');

/** Titres les plus regardes sur le serveur (tous profils), par nombre de profils puis de lectures. */
function stremfinTop(profile, days) {
  const score = new Map();
  for (const r of topStmt.all(Date.now() - days * 24 * 3600e3)) {
    const e = titleEntry(r.uuid);
    if (!e) continue;
    const s = score.get(e.uuid) || { e, viewers: 0, plays: 0 };
    s.viewers = Math.max(s.viewers, r.viewers);
    s.plays += r.plays;
    score.set(e.uuid, s);
  }
  return [...score.values()]
    .sort((a, b) => b.viewers - a.viewers || b.plays - a.plays)
    .slice(0, 50)
    .map((s) => jlib().lightDto(profile, s.e))
    .filter(Boolean);
}

const seedStmt = db.prepare('SELECT uuid FROM userdata WHERE profile = ? AND played = 1 AND last_played IS NOT NULL ORDER BY last_played DESC LIMIT 120');
const playedOf = (d) => !!d?.UserData?.Played;

/** "Parce que tu as regarde..." : derniers titres termines qui ont des titres similaires pas vus. */
const becauseMemo = new Map();
async function becauseRows(profile, count) {
  const memo = becauseMemo.get(profile.id);
  if (memo && memo.exp > Date.now() && memo.count >= count) return memo.rows.slice(0, count);
  const seen = new Set();
  const rows = [];
  for (const { uuid } of seedStmt.all(profile.id)) {
    if (rows.length >= count) break;
    const e = titleEntry(uuid);
    // Un meme titre peut avoir deux versions (tt... et tmdb:...) : une seule fois, par nom et annee.
    const key = e && `${e.kind}|${String(e.data.name || '').toLowerCase()}|${String(e.data.year || e.data.releaseInfo || '').slice(0, 4)}`;
    if (!e || seen.has(key)) continue;
    seen.add(key);
    if (seen.size > 12) break;
    const items = (await jlib().similar(profile, e.uuid, 30).catch(() => [])).filter((d) => !playedOf(d));
    if (items.length >= 4) rows.push({ seed: e, items });
  }
  becauseMemo.set(profile.id, { exp: Date.now() + 15 * 60e3, count, rows });
  return rows;
}

/** Episodes sortis ces 7 derniers jours des series en cours (A suivre). */
async function newEpisodes(profile) {
  const since = Date.now() - 7 * 24 * 3600e3;
  const next = await jlib().nextUp(profile, { limit: 60, cutoff: Date.now() - 90 * 24 * 3600e3 });
  return next.filter((d) => d.PremiereDate && Date.parse(d.PremiereDate) >= since);
}

/**
 * Rangees a afficher pour le profil (sans "continue" ni "libraries", que l'accueil Plex gere
 * lui-meme). Chacune : { id, title, type, style, row, load(start, limit) -> { items, total } }.
 */
async function hubsFor(profile) {
  const out = [];
  const pageOf = (list) => (start, limit) => ({ items: list.slice(start, start + limit), total: list.length });
  // Listes TMDB chargees page par page : s'il en reste, le total annonce une page de plus.
  // extra : titres en plus a charger quand le filtre en retire (deja vus).
  // Option du profil "Seulement ce qui est sorti" : les titres pas encore sortis sont retires,
  // comme dans les bibliotheques et la recherche.
  const tmdbPage = async (load, start, limit, filter = () => true, extra = 0) => {
    const raw = await tmdbPages(load, 0, start + limit + extra);
    const list = jlib().metasToDtos(profile, await jlib().keepReleased(profile, raw)).filter(filter);
    const more = raw.length >= Math.min(start + limit + extra, 200) && raw.length < 200;
    return { items: list.slice(start, start + limit), total: more ? list.length + 20 : list.length };
  };
  for (const row of rowsOf(profile)) {
    if (row.hidden) continue;
    const o = row.opts || {};
    const base = { id: row.id, row, title: titleOf(row), type: 'mixed', style: 'shelf' };
    switch (row.type) {
      case 'continue':
      case 'libraries':
        out.push({ ...base, style: row.type === 'continue' && o.hero !== false ? 'hero' : 'shelf', special: row.type });
        break;
      case 'top10':
        out.push({ ...base, type: o.media === 'movie' ? 'movie' : o.media === 'series' ? 'show' : 'mixed', load: async (start, limit) => {
          // Deux pages de tendances : il reste 10 titres meme si les films pas encore sortis sont retires.
          const raw = await tmdbPages((p) => tmdb.trending(o.media, o.period, p), 0, 40);
          return pageOf(jlib().metasToDtos(profile, (await jlib().keepReleased(profile, raw)).slice(0, 10)))(start, limit);
        } });
        break;
      case 'tmdb':
        out.push({ ...base, type: o.media === 'movie' ? 'movie' : o.media === 'series' ? 'show' : 'mixed', load: (start, limit) => tmdbPage((p) => tmdbList(o.list, o.media, p), start, limit) });
        break;
      case 'stremfinTop':
        out.push({ ...base, load: async (start, limit) => pageOf(stremfinTop(profile, o.days || 7))(start, limit) });
        break;
      case 'short':
        out.push({ ...base, type: 'movie', load: (start, limit) => tmdbPage((p) => tmdb.shortMovies(p), start, limit, (d) => !playedOf(d), 20) });
        break;
      case 'newEpisodes':
        out.push({ ...base, type: 'episode', load: async (start, limit) => pageOf(await newEpisodes(profile))(start, limit) });
        break;
      case 'because': {
        const list = await becauseRows(profile, o.count || 2).catch(() => []);
        list.forEach((b, i) =>
          out.push({ ...base, id: `${row.id}.${i}`, title: row.name ? `${row.name} ${b.seed.data.name}` : t().because(b.seed.data.name), type: b.seed.kind === 'series' ? 'show' : 'movie', load: async (start, limit) => pageOf(b.items)(start, limit) })
        );
        break;
      }
      case 'row': {
        const lib = libs().byKey(profile, o.lib);
        const r = lib?.rows.find((x) => x.id === o.row);
        if (!r) break;
        out.push({ ...base, title: row.name || r.name, type: lib.type === 'series' ? 'show' : 'movie', lib, load: (start, limit) => jlib().viewItems(profile, r.view, { start, limit }) });
        break;
      }
    }
  }
  return out;
}

/** Rangees possibles pour l'editeur (rangees des bibliotheques du profil, ou du defaut). */
function choices(profile) {
  return libs()
    .forProfile(profile)
    .map((l) => ({ lib: l.key, name: l.name, type: l.type, rows: l.rows.map((r) => ({ id: r.id, name: r.name })) }));
}

module.exports = { DEFAULT_ID, TYPES, BUILTIN, defaultRows, followsDefault, rowsOf, sanitize, save, useDefault, hubsFor, defaultTitle, titleOf, isAutoName, autoTitles, choices };
