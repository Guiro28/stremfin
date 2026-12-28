// Navigation des apps Plex : bibliotheques, fiches, saisons et episodes, accueil (hubs),
// recherche, vu et progression. Les fiches viennent de Stremfin (src/jellyfin/library.js, format
// Jellyfin) et sont traduites ici au format de Plex Media Server.
const ids = require('../ids');
const config = require('../config');
const catalog = require('../catalog');
const libraries = require('../libraries');
const home = require('../home');
const noSource = require('../noSource');
const jlib = require('../jellyfin/library');
const playback = require('../jellyfin/playback');
const keys = require('./keys');
const { send } = require('./encode');

const TICKS_PER_MS = 10000;
const LIB_ID = 'com.plexapp.plugins.library';
const DEFAULT_PAGE = 50;

const L = {
  fr: { continue: 'Reprendre', recent: (n) => `Ajouts récents dans ${n}`, popular: (n) => `Populaires dans ${n}`, similar: 'Titres similaires', movies: 'Films', shows: 'Séries', episodes: 'Épisodes', nextUp: 'À suivre', trailer: 'Bande-annonce', trailerFailed: 'Bande-annonce indisponible pour le moment.' },
  en: { continue: 'Continue Watching', recent: (n) => `Recently Added in ${n}`, popular: (n) => `Popular in ${n}`, similar: 'More Like This', movies: 'Movies', shows: 'TV Shows', episodes: 'Episodes', nextUp: 'Up Next', trailer: 'Trailer', trailerFailed: 'Trailer unavailable right now.' },
  es: { continue: 'Seguir viendo', recent: (n) => `Añadido recientemente en ${n}`, popular: (n) => `Populares en ${n}`, similar: 'Similares', movies: 'Películas', shows: 'Series', episodes: 'Episodios', nextUp: 'A continuación', trailer: 'Tráiler', trailerFailed: 'Tráiler no disponible por el momento.' },
  de: { continue: 'Weiterschauen', recent: (n) => `Kürzlich hinzugefügt in ${n}`, popular: (n) => `Beliebt in ${n}`, similar: 'Ähnliche Titel', movies: 'Filme', shows: 'Serien', episodes: 'Folgen', nextUp: 'Als Nächstes', trailer: 'Trailer', trailerFailed: 'Trailer derzeit nicht verfügbar.' },
  it: { continue: 'Continua a guardare', recent: (n) => `Aggiunti di recente in ${n}`, popular: (n) => `Popolari in ${n}`, similar: 'Titoli simili', movies: 'Film', shows: 'Serie TV', episodes: 'Episodi', nextUp: 'Prossimi', trailer: 'Trailer', trailerFailed: 'Trailer al momento non disponibile.' }
};
const t = () => L[config.get().settings.language] || L.en;
const label = (k) => t()[k];

const int = (v, d) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};
const sec = (iso) => {
  const n = Date.parse(iso || '');
  return Number.isFinite(n) ? Math.floor(n / 1000) : undefined;
};
const dateOnly = (iso) => (iso ? String(iso).slice(0, 10) : undefined);
/** Nombre derive d'une etiquette d'image : change quand l'image change (cache des apps). */
const stamp = (tag) => (tag ? parseInt(String(tag).slice(0, 8), 16) : 1);
const uuidDashed = (u) => `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20, 32)}`;

/** Parametre de requete sans tenir compte de la casse (les apps varient). */
function qp(req, name) {
  const want = name.toLowerCase();
  for (const [k, v] of Object.entries(req.query || {})) if (k.toLowerCase() === want) return Array.isArray(v) ? v[0] : v;
  return undefined;
}

/** Pagination Plex : X-Plex-Container-Start / Size (en-tetes ou query). */
function paging(req, def = DEFAULT_PAGE) {
  const start = int(req.headers['x-plex-container-start'] ?? qp(req, 'X-Plex-Container-Start'), 0);
  const size = int(req.headers['x-plex-container-size'] ?? qp(req, 'X-Plex-Container-Size') ?? qp(req, 'count'), def);
  return { start: Math.max(0, start), limit: Math.max(0, Math.min(size, 500)) };
}

// ---- Bibliotheques ---------------------------------------------------------------------------

/**
 * Bibliotheques Plex du profil (voir src/libraries.js) : Films, Series, puis une bibliotheque a
 * theme par collection Nuvio et par type. Chacune a des rangees (onglet Recommande) et des
 * collections ; son contenu est l'union de ses rangees. Numero stable par profil et bibliotheque.
 */
function sectionsFor(profile) {
  return libraries.visible(profile).map((lib) => {
    const id = libraries.uuidOf(profile, lib);
    // Version de l'image dans son adresse : une image changee dans l'admin n'attend pas la fin du cache.
    const ts = require('crypto').createHash('sha1').update(String(lib.image || '')).digest('hex').slice(0, 8);
    return { key: keys.keyOf(id), id, ts, uuid: uuidDashed(id), type: lib.type === 'series' ? 'show' : 'movie', title: lib.name, lib, view: libraries.libraryView(profile, lib) };
  });
}

/** Toutes les bibliotheques montrees aux apps : celles du profil, puis ses enregistrements (dvr.js). */
function allSections(profile) {
  return [...sectionsFor(profile), ...require('./dvr').sections(profile)];
}

function sectionByKey(profile, n) {
  const uuid = keys.uuidOf(n);
  return uuid ? allSections(profile).find((s) => s.id === uuid) || null : null;
}

function sectionDir(s) {
  const now = Math.floor(Date.now() / 1000);
  const show = s.type === 'show';
  return {
    allowSync: false,
    art: `/library/sections/${s.key}/art/${s.ts || 1}`,
    composite: `/library/sections/${s.key}/composite/${s.ts || 1}`,
    filters: true,
    refreshing: false,
    thumb: `/library/sections/${s.key}/thumb/${s.ts || 1}`,
    key: String(s.key),
    type: s.type,
    title: s.title,
    agent: show ? 'tv.plex.agents.series' : 'tv.plex.agents.movie',
    scanner: show ? 'Plex TV Series' : 'Plex Movie',
    language: 'fr-FR',
    uuid: s.uuid,
    updatedAt: now,
    createdAt: now - 86400,
    scannedAt: now,
    content: true,
    directory: true,
    contentChangedAt: now,
    hidden: 0,
    Location: [{ id: s.key, path: `/stremfin/${s.title}` }]
  };
}

// ---- Traduction d'une fiche Jellyfin -> Plex --------------------------------------------------

const PLEX_TYPE = { Movie: 'movie', Series: 'show', Season: 'season', Episode: 'episode' };

/** Section (bibliotheque) a laquelle rattacher un titre, si on la connait. */
function sectionAttrs(section) {
  if (!section) return {};
  return { librarySectionID: section.key, librarySectionTitle: section.title, librarySectionKey: `/library/sections/${section.key}`, librarySectionUUID: section.uuid };
}

function tags(list, mapper = (x) => ({ tag: x })) {
  return (list || []).filter(Boolean).slice(0, 30).map(mapper);
}

/**
 * Debit moyen d'un fichier (kbit/s : taille / duree), ou undefined. Les apps Plex en tirent les
 * paliers de qualite qu'elles proposent : donne seulement si l'image peut etre convertie, sinon
 * elles demanderaient une qualite que Stremfin ne sait pas fournir.
 */
function bitrateOf(s, dur) {
  if (s.Bitrate) return Math.round(s.Bitrate / 1000);
  if (!s.Size || !dur || config.get().settings.transcodeMode !== 'full' || noSource.isClip(s.Id)) return undefined;
  return Math.round((s.Size * 8) / dur);
}

/** Medias d'un film ou episode (une entree par version : les apps proposent le choix). */
function mediaOf(d, sources) {
  const itemDur = d.RunTimeTicks ? Math.round(d.RunTimeTicks / TICKS_PER_MS) : undefined;
  return (sources || []).map((s, i) => {
    // Clip "aucune source" : sa propre duree (quelques secondes), pas celle du film.
    const dur = noSource.isClip(s.Id) && s.RunTimeTicks ? Math.round(s.RunTimeTicks / TICKS_PER_MS) : itemDur;
    const n = keys.keyOf(s.Id);
    const container = s.Container || 'mkv';
    const streams = s.MediaStreams || [];
    const v = streams.find((x) => x.Type === 'Video') || {};
    const a = streams.find((x) => x.Type === 'Audio' && x.Index === s.DefaultAudioStreamIndex) || streams.find((x) => x.Type === 'Audio') || {};
    const h = Number(v.Height) || 0;
    const res = h
      ? h > 1100 ? '4k' : h > 760 ? '1080' : h > 500 ? '720' : 'sd'
      : /2160|4k/i.test(s.Name || '') ? '4k' : /1080/.test(s.Name || '') ? '1080' : /720/.test(s.Name || '') ? '720' : /480|sd/i.test(s.Name || '') ? 'sd' : undefined;
    const part = {
      id: n,
      key: `/library/parts/${n}/${keys.partSig(s.Id)}/file.${container}`,
      duration: dur,
      file: `/stremfin/${(d.Name || 'video').replace(/[\\/:*?"<>|]/g, ' ')}.${container}`,
      size: s.Size || undefined,
      container,
      accessible: true,
      exists: true,
      Stream: []
    };
    return {
      id: n,
      duration: dur,
      container,
      videoResolution: res,
      videoCodec: v.Codec || undefined,
      audioCodec: a.Codec || undefined,
      audioChannels: a.Channels || undefined,
      width: v.Width || undefined,
      height: v.Height || undefined,
      bitrate: bitrateOf(s, dur),
      videoProfile: v.Profile ? String(v.Profile).toLowerCase() : undefined,
      title: s.Name && s.Name !== 'Auto' ? s.Name : undefined,
      selected: i === 0 ? true : undefined,
      Part: [part]
    };
  });
}

/**
 * Identifiant "guid" d'un element. Films : celui de leur fiche TMDB ou IMDb, car l'app Plex mobile
 * prend un film "agents.none" pour une video perso et montre son fond au lieu de son affiche.
 */
function guidOf(d, type) {
  if (type !== 'movie') return `com.plexapp.agents.none://${d.Id}`;
  if (d.ProviderIds?.Tmdb) return `com.plexapp.agents.themoviedb://${d.ProviderIds.Tmdb}?lang=${config.get().settings.language || 'en'}`;
  if (d.ProviderIds?.Imdb) return `com.plexapp.agents.imdb://${d.ProviderIds.Imdb}?lang=${config.get().settings.language || 'en'}`;
  return `com.plexapp.agents.stremfin://${d.Id}`;
}

/**
 * Fiche Plex d'une fiche Jellyfin. opts.full : details (acteurs, versions), opts.section :
 * bibliotheque d'origine, opts.sources : versions (films et episodes).
 */
function toMeta(d, opts = {}) {
  if (!d) return null;
  const n = keys.keyOf(d.Id);
  const ud = d.UserData || {};
  const type = PLEX_TYPE[d.Type] || (d.IsFolder ? 'collection' : 'movie');
  const folder = d.IsFolder || type === 'show' || type === 'season' || type === 'collection';
  const m = {
    _el: folder ? 'Directory' : 'Video',
    ratingKey: String(n),
    key: folder ? `/library/metadata/${n}/children` : `/library/metadata/${n}`,
    guid: guidOf(d, type),
    type,
    title: d.Name || '',
    titleSort: d.SortName && type !== 'season' ? d.SortName : undefined,
    originalTitle: d.OriginalTitle && d.OriginalTitle !== d.Name ? d.OriginalTitle : undefined,
    summary: d.Overview || '',
    tagline: d.Taglines?.[0],
    contentRating: d.OfficialRating,
    audienceRating: d.CommunityRating,
    audienceRatingImage: d.CommunityRating ? 'imdb://image.rating' : undefined,
    year: d.ProductionYear,
    originallyAvailableAt: dateOnly(d.PremiereDate),
    duration: d.RunTimeTicks ? Math.round(d.RunTimeTicks / TICKS_PER_MS) : undefined,
    addedAt: sec(d.DateCreated) || Math.floor(Date.now() / 1000) - 86400,
    updatedAt: sec(d.DateCreated) || Math.floor(Date.now() / 1000) - 86400,
    studio: d.Studios?.[0]?.Name,
    ...sectionAttrs(opts.section)
  };
  if (type === 'collection') {
    m.subtype = 'movie';
    m.key = `/library/collections/${n}/children`;
  }
  // Images : affiche (thumb), fond (art), logo.
  if (d.ImageTags?.Primary || type === 'episode' || type === 'season') m.thumb = `/library/metadata/${n}/thumb/${stamp(d.ImageTags?.Primary)}`;
  if (d.BackdropImageTags?.length) m.art = `/library/metadata/${n}/art/${stamp(d.BackdropImageTags[0])}`;
  if (d.ImageTags?.Logo) m.Image = [{ alt: d.Name, type: 'clearLogo', url: `/library/metadata/${n}/clearLogo/${stamp(d.ImageTags.Logo)}` }];
  if (m.thumb || m.art) {
    m.Image = [...(m.Image || [])];
    if (m.thumb) m.Image.push({ alt: d.Name, type: type === 'episode' ? 'snapshot' : 'coverPoster', url: m.thumb });
    if (m.art) m.Image.push({ alt: d.Name, type: 'background', url: m.art });
  }
  // Vu et reprise.
  // Plex : vu = viewCount > 0 (un element remis "pas vu" garde son nombre de vues chez Stremfin).
  const playCount = ud.Played ? Math.max(1, ud.PlayCount || 0) : 0;
  if (!folder) {
    if (ud.PlaybackPositionTicks) m.viewOffset = Math.round(ud.PlaybackPositionTicks / TICKS_PER_MS);
    if (playCount) m.viewCount = playCount;
    if (ud.LastPlayedDate) m.lastViewedAt = sec(ud.LastPlayedDate);
  }
  // Series et saisons : nombre d'episodes et d'episodes vus.
  if (type === 'show' || type === 'season') {
    const leaves = type === 'show' ? d.RecursiveItemCount : d.ChildCount;
    if (Number.isFinite(leaves)) {
      m.leafCount = leaves;
      m.viewedLeafCount = Number.isFinite(ud.UnplayedItemCount) ? Math.max(0, leaves - ud.UnplayedItemCount) : ud.Played ? leaves : 0;
    } else if (Number.isFinite(ud.UnplayedItemCount)) {
      m.leafCount = ud.UnplayedItemCount;
      m.viewedLeafCount = 0;
    }
    if (type === 'show' && Number.isFinite(d.ChildCount)) m.childCount = d.ChildCount;
    if (ud.LastPlayedDate) m.lastViewedAt = sec(ud.LastPlayedDate);
  }
  if (type === 'season') {
    const s = keys.keyOf(d.SeriesId);
    m.index = d.IndexNumber;
    m.parentRatingKey = String(s);
    m.parentKey = `/library/metadata/${s}`;
    m.parentTitle = d.SeriesName;
    m.parentThumb = `/library/metadata/${s}/thumb/${stamp(d.SeriesPrimaryImageTag)}`;
    m.parentGuid = `com.plexapp.agents.none://${d.SeriesId}`;
    if (d.ParentBackdropImageTags?.length) m.art = `/library/metadata/${s}/art/${stamp(d.ParentBackdropImageTags[0])}`;
  }
  if (type === 'episode') {
    const s = keys.keyOf(d.SeriesId);
    const se = d.SeasonId ? keys.keyOf(d.SeasonId) : null;
    m.index = d.IndexNumber;
    m.parentIndex = d.ParentIndexNumber;
    m.grandparentRatingKey = String(s);
    m.grandparentKey = `/library/metadata/${s}`;
    m.grandparentTitle = d.SeriesName;
    m.grandparentGuid = `com.plexapp.agents.none://${d.SeriesId}`;
    m.grandparentThumb = `/library/metadata/${s}/thumb/${stamp(d.SeriesPrimaryImageTag)}`;
    if (d.ParentBackdropImageTags?.length) {
      m.grandparentArt = `/library/metadata/${s}/art/${stamp(d.ParentBackdropImageTags[0])}`;
      m.art = m.art || m.grandparentArt;
    }
    if (se) {
      m.parentRatingKey = String(se);
      m.parentKey = `/library/metadata/${se}`;
      m.parentTitle = d.SeasonName;
      m.parentThumb = m.grandparentThumb;
    }
  }
  // Ids externes : les apps s'en servent pour les bandes-annonces et la liste de suivi.
  const guids = [];
  if (d.ProviderIds?.Imdb && type !== 'episode') guids.push({ id: `imdb://${d.ProviderIds.Imdb}` });
  if (d.ProviderIds?.Tmdb) guids.push({ id: `tmdb://${d.ProviderIds.Tmdb}` });
  if (guids.length) m.Guid = guids;
  if (d.Genres?.length) m.Genre = tags(d.Genres);
  if (opts.full) {
    const people = d.People || [];
    const role = people.filter((p) => p.Type === 'Actor').slice(0, 30);
    // Photo en adresse complete, comme Plex : les apps n'affichent pas une photo d'acteur relative au serveur.
    const person = (p, kind) => {
      const n = p.Id ? keys.keyOf(p.Id) : undefined;
      const photo = p.Id ? ids.get(p.Id)?.data?.photo : undefined;
      return { id: n, filter: n ? `${kind}=${n}` : undefined, tag: p.Name, tagKey: p.Id || undefined, thumb: photo || undefined };
    };
    if (role.length) m.Role = role.map((p) => ({ ...person(p, 'actor'), role: p.Role }));
    const dir = people.filter((p) => p.Type === 'Director');
    if (dir.length) m.Director = tags(dir, (p) => person(p, 'director'));
    const wr = people.filter((p) => p.Type === 'Writer');
    if (wr.length) m.Writer = tags(wr, (p) => person(p, 'writer'));
    if (d.Studios?.length) m.Studio = tags(d.Studios, (s) => ({ tag: s.Name }));
  }
  if (!folder && opts.sources) m.Media = mediaOf(d, opts.sources);
  return m;
}

/** Collection (saga, dossier) : jamais montree aux apps Plex. */
function isCollection(d) {
  return !PLEX_TYPE[d.Type] && (d.IsFolder || d.Type === 'BoxSet' || d.Type === 'Folder' || d.Type === 'CollectionFolder');
}

/**
 * Plusieurs fiches (listes) : versions factices pour que les apps sachent qu'elles se lisent.
 * Les collections sont retirees.
 */
/**
 * Rangee Top 10 : jaquettes numerotees (comme Ether), seulement dans la rangee (la fiche garde la
 * jaquette normale). offset : rang du premier titre - 1 (page "Tout voir").
 */
function rankMetas(metas, offset = 0) {
  metas.forEach((m, i) => {
    const rank = offset + i + 1;
    if (rank > 10 || !m.ratingKey || (m.type !== 'movie' && m.type !== 'show')) return;
    const url = `/library/metadata/${m.ratingKey}/thumb?ranked=${rank}`;
    m.thumb = url;
    m.Image = [...(m.Image || []).filter((x) => x.type !== 'coverPoster'), { alt: m.title, type: 'coverPoster', url }];
  });
  return metas;
}

/** Jaquettes numerotees preparees en arriere-plan (items : titres du Top 10 dans l'ordre). */
function warmRanked(items) {
  const rank = require('../rankImages');
  (async () => {
    for (const [i, d] of items.slice(0, 10).entries()) {
      const url = await jlib.imageUrl(d.Id, 'primary').catch(() => null);
      if (/^https?:\/\//i.test(url || '')) await rank.file(url, i + 1).catch(() => {});
    }
  })();
}

/** Top 10 de l'accueil de chaque profil, prepare toutes les 30 min (jaquettes numerotees pretes). */
async function warmTop10() {
  for (const p of config.get().profiles) {
    if (p.disabled) continue;
    for (const h of await home.hubsFor(p).catch(() => [])) {
      if (h.row?.type !== 'top10' || !h.load) continue;
      const r = await h.load(0, 10).catch(() => null);
      if (r?.items?.length) warmRanked(r.items);
    }
  }
}
setTimeout(() => warmTop10().catch(() => {}), 90e3).unref();
setInterval(() => warmTop10().catch(() => {}), 30 * 60e3).unref();

function toMetas(profile, items, opts = {}) {
  return items
    .filter((d) => d && !isCollection(d))
    .map((d) => (d.TimerId ? require('./dvr').metaOf(profile, d) : toMeta(d, { ...opts, sources: d.Type === 'Movie' || d.Type === 'Episode' ? playback.qualitySources(profile, d.Id).slice(0, 1) : undefined })))
    .filter(Boolean);
}

// ---- Listes ----------------------------------------------------------------------------------

/** Tri Plex (sort=titleSort:asc, addedAt:desc...) -> tri Stremfin. */
function sortOf(req) {
  const raw = String(qp(req, 'sort') || '');
  if (!raw) return undefined;
  const [field, dirRaw] = raw.split(',')[0].split(':');
  const dir = dirRaw === 'desc' ? 'desc' : 'asc';
  const f = field.toLowerCase();
  if (['titlesort', 'title'].includes(f)) return `name.${dir}`;
  if (['addedat', 'originallyavailableat', 'year', 'releasedate', 'lastviewedat'].includes(f)) return `date.${dir}`;
  if (['rating', 'audiencerating', 'userrating'].includes(f)) return `rating.${dir}`;
  return undefined;
}

function genreKey(name) {
  return keys.keyOf(ids.uuidOf(`genre|${name}`));
}

function genreOf(section, req) {
  const g = qp(req, 'genre');
  if (!g) return undefined;
  const n = parseInt(String(g).split(',')[0], 10);
  if (!Number.isFinite(n)) return String(g);
  return (section.view.genres || []).find((x) => genreKey(x) === n);
}

/** Filmographie d'une personne (numero Plex), limitee a un type (Movie / Series) si demande. */
async function personList(req, res, n, type, section) {
  const uuid = keys.uuidOf(String(n).split(',')[0]);
  const e = uuid && ids.get(uuid);
  if (!e || e.kind !== 'person') return send(req, res, { identifier: LIB_ID, Metadata: [] });
  const { metas } = await require('../tmdb').personCredits(e.data.name).catch(() => ({ metas: [] }));
  const wanted = (metas || []).filter((m) => !type || (type === 'Series' ? m.type === 'series' : m.type === 'movie'));
  let items = jlib.metasToDtos(req.profile, await jlib.keepReleased(req.profile, wanted));
  items = items.filter(Boolean);
  const { start, limit } = paging(req, 0);
  const page = limit ? items.slice(start, start + limit) : items.slice(start);
  send(req, res, { identifier: LIB_ID, librarySectionID: section?.key, title1: section?.title, title2: e.data.name, offset: start, totalSize: items.length, Metadata: toMetas(req.profile, page, { section }) });
}

/** Filtre vu / pas vu des apps (unwatched=1, viewCount=0...). */
function playedFilter(req) {
  if (qp(req, 'unwatched') === '1' || qp(req, 'unwatchedLeaves') === '1' || qp(req, 'viewCount') === '0') return (d) => !d.UserData?.Played;
  return null;
}

async function sectionItems(req, res, section) {
  const p = req.profile;
  const { start, limit } = paging(req);
  const { items, total } = await jlib.viewItems(p, section.view, { start, limit: limit || DEFAULT_PAGE, genre: genreOf(section, req), sort: sortOf(req) });
  await jlib.withSeriesCounts(p, items);
  const f = playedFilter(req);
  const shown = f ? items.filter(f) : items;
  send(req, res, {
    allowSync: false,
    art: `/library/sections/${section.key}/art/${section.ts || 1}`,
    identifier: LIB_ID,
    librarySectionID: section.key,
    librarySectionTitle: section.title,
    librarySectionUUID: section.uuid,
    mediaTagPrefix: '/system/bundle/media/flags/',
    mediaTagVersion: 1700000000,
    thumb: `/library/sections/${section.key}/thumb/${section.ts || 1}`,
    title1: section.title,
    title2: 'All',
    viewGroup: section.type,
    totalSize: f ? shown.length + start : total ?? start + items.length,
    offset: start,
    Metadata: toMetas(p, shown, { section })
  });
}

// ---- Collections -----------------------------------------------------------------------------

/** Collection au format Plex (rangee d'une bibliotheque, dossier de collection Nuvio, saga). */
function collectionMeta(c, section, index) {
  const n = keys.keyOf(c.uuid);
  const now = Math.floor(Date.now() / 1000);
  const m = {
    ratingKey: String(n),
    key: `/library/collections/${n}/children`,
    guid: `collection://${c.uuid}`,
    type: 'collection',
    subtype: section?.type || (c.type === 'series' ? 'show' : 'movie'),
    title: c.name,
    titleSort: c.name,
    summary: c.summary || '',
    index,
    smart: '1',
    addedAt: now - 86400,
    updatedAt: now,
    ...sectionAttrs(section)
  };
  if (c.poster) m.thumb = `/library/metadata/${n}/thumb/${stamp(require('crypto').createHash('md5').update(c.poster).digest('hex'))}`;
  if (c.background || c.poster) m.art = `/library/metadata/${n}/art/${stamp(require('crypto').createHash('md5').update(c.background || c.poster).digest('hex'))}`;
  if (Number.isFinite(c.count)) m.childCount = c.count;
  if (m.thumb || m.art) {
    m.Image = [];
    if (m.thumb) m.Image.push({ alt: c.name, type: 'coverPoster', url: m.thumb });
    if (m.art) m.Image.push({ alt: c.name, type: 'background', url: m.art });
  }
  m._el = 'Directory';
  return m;
}

/** Collection d'un identifiant (rangee "libcol" ou saga TMDB), avec sa bibliotheque. */
function collectionOf(profile, entry) {
  if (!entry) return null;
  const sections = sectionsFor(profile);
  if (entry.kind === 'libcol') {
    const section = sections.find((s) => s.lib.id === entry.data.libId) || null;
    return { c: { uuid: entry.uuid, name: entry.data.name, type: entry.data.type, poster: entry.data.poster, background: entry.data.background }, section };
  }
  if (entry.kind === 'collection') {
    const section = sections.find((s) => s.lib.main && s.type === 'movie') || null;
    return { c: { uuid: entry.uuid, name: entry.data.name, type: 'movie', poster: entry.data.poster, background: entry.data.background, summary: entry.data.overview || entry.data.description }, section };
  }
  return null;
}

/** Titres d'une collection, presentes dans une bibliotheque (filtre collection=<n> de /all). */
async function collectionList(req, res, n, section) {
  const p = req.profile;
  const uuid = keys.uuidOf(String(n).split(',')[0]);
  if (!uuid || !ids.get(uuid)) return send(req, res, { identifier: LIB_ID, Metadata: [] });
  const { start, limit } = paging(req);
  const { items, total } = await jlib.children(p, uuid, { start, limit: limit || DEFAULT_PAGE });
  await jlib.withSeriesCounts(p, items);
  send(req, res, { identifier: LIB_ID, librarySectionID: section.key, title1: section.title, title2: ids.get(uuid).data.name, viewGroup: section.type, offset: start, totalSize: total ?? start + items.length, Metadata: toMetas(p, items, { section }) });
}

/** Bibliotheque d'un element (pour les attributs librarySection*), si on la retrouve. */
function sectionOf(profile, entry) {
  if (!entry) return null;
  const type = entry.kind === 'series' || entry.kind === 'season' || entry.kind === 'episode' ? 'show' : 'movie';
  return sectionsFor(profile).find((s) => s.type === type) || null;
}

/** "Reprendre" + "A suivre" (Continue Watching des apps Plex). */
async function continueItems(profile, limit = 20) {
  const resume = jlib.resume(profile, limit);
  const next = await jlib.nextUp(profile, { limit }).catch(() => []);
  const seen = new Set(resume.map((d) => d.Id));
  const out = [...resume];
  for (const d of next) if (!seen.has(d.Id) && !out.some((x) => x.SeriesId && x.SeriesId === d.SeriesId)) out.push(d);
  return out.slice(0, limit);
}

function hub({ key, hubKey, title, type, id, items, more = true, context, size, style = 'shelf' }) {
  return {
    hubKey,
    key,
    title,
    type,
    hubIdentifier: id,
    context: context || `hub.${id}`,
    size: size ?? items.length,
    more,
    style,
    promoted: true,
    Metadata: items
  };
}

async function homeHubs(req, count = 12) {
  const p = req.profile;
  const out = [];
  // Rangees reglees (accueil par defaut ou celui du profil, voir src/home.js), chargees en
  // parallele avec la meme limite de temps : une rangee encore froide apparait a l'ouverture suivante.
  const specs = await inTime(home.hubsFor(p), ROW_BUDGET_MS).then((x) => x || home.hubsFor({ ...p, plexHome: { rows: home.rowsOf(p).filter((r) => r.type !== 'because') } }));
  const loaded = await Promise.all(
    specs.map(async (h) => {
      if (h.special === 'continue') return { h, hubs: [hub({ key: '/hubs/home/continueWatching', title: h.title, type: 'mixed', id: 'home.continue', items: toMetas(p, await continueItems(p, count)), more: false, style: h.style })] };
      if (h.special === 'libraries') return { h, hubs: await libraryHubs(p, count) };
      const r = await inTime(h.load(0, count).catch(() => null));
      const items = r?.items || [];
      if (!items.length) return { h, hubs: [] };
      await jlib.withSeriesCounts(p, items);
      const section = h.lib ? sectionsFor(p).find((s) => s.lib.key === h.lib.key) : undefined;
      const metas = toMetas(p, items, { section });
      if (h.row?.type === 'top10') {
        rankMetas(metas);
        warmRanked(items);
      }
      return { h, hubs: [hub({ key: `/hubs/stremfin/${encodeURIComponent(h.id)}`, title: h.title, type: h.type, id: `home.stremfin.${h.id}`, context: 'hub.home.stremfin', items: metas, size: items.length, more: (r.total ?? 0) > items.length, style: h.style })] };
    })
  );
  for (const x of loaded) out.push(...x.hubs);
  return out;
}

/** Une rangee par bibliotheque (celles dont la rangee d'accueil est active, admin ou app). */
async function libraryHubs(p, count) {
  const out = [];
  const sections = sectionsFor(p).filter((s) => s.lib.latest !== false);
  const loaded = await Promise.all(sections.map((s) => inTime(jlib.viewItems(p, s.view, { start: 0, limit: count }).catch(() => ({ items: [] })))));
  for (const [i, s] of sections.entries()) {
    const items = loaded[i]?.items;
    if (!items?.length) continue;
    await jlib.withSeriesCounts(p, items);
    out.push(
      hub({
        key: `/library/sections/${s.key}/all`,
        hubKey: undefined,
        title: s.title,
        type: s.type,
        id: `${s.type === 'show' ? 'home.television' : 'home.movies'}.recent.${s.key}`,
        context: `hub.${s.type === 'show' ? 'home.television' : 'home.movies'}.recent`,
        items: toMetas(p, items, { section: s })
      })
    );
  }
  return out;
}

// Temps maximal pour une rangee : une liste encore froide (juste apres un demarrage) est laissee de
// cote pour cet affichage, continue de se charger, et apparait au suivant. Les apps abandonnent
// (et tournent en rond) si la reponse tarde trop.
const ROW_BUDGET_MS = 4000;
const inTime = (promise, ms = ROW_BUDGET_MS) => Promise.race([promise, new Promise((r) => setTimeout(() => r(null), ms))]);

/** Onglet Recommande : "Reprendre", puis une rangee par source de la bibliotheque (comme Ether). */
async function sectionHubs(req, section, count = 12) {
  const p = req.profile;
  const out = [];
  if (section.recordings) return require('./dvr').sectionHubs(req, section, count);
  // Comme Ether : pas de "Reprendre" dans une bibliotheque (il est sur l'accueil), seulement ses rangees.
  const rows = await Promise.all(
    section.lib.rows.map((row) =>
      inTime(
        (async () => {
          const { items } = await jlib.viewItems(p, row.view, { start: 0, limit: count }).catch(() => ({ items: [] }));
          await jlib.withSeriesCounts(p, items);
          return { row, items };
        })()
      )
    )
  );
  for (const { row, items } of rows.filter(Boolean)) {
    const metas = toMetas(p, items, { section });
    if (!metas.length) continue;
    const n = keys.keyOf(libraries.rowUuid(p, section.lib, row));
    // Comme Ether : "Tout voir" ouvre la bibliotheque filtree sur la collection de la rangee.
    const h = hub({
      key: `/library/sections/${section.key}/all?collection=${n}`,
      title: row.name,
      type: section.type,
      id: `stremfin.row.${section.key}.${n}`,
      context: `hub.${section.type}.collection`,
      items: metas
    });
    delete h.promoted;
    out.push(h);
  }
  return out;
}

async function searchHubs(req) {
  const p = req.profile;
  const query = String(qp(req, 'query') || '').trim();
  if (!query) return [];
  const limit = int(qp(req, 'limit'), 20);
  const out = [];
  for (const [stype, ptype, title] of [['movie', 'movie', t().movies], ['series', 'show', t().shows]]) {
    const metas = await jlib.keepReleased(p, await catalog.search(p, query, [stype]).catch(() => []));
    const items = jlib.metasToDtos(p, metas).slice(0, limit);
    out.push(hub({ key: `/hubs/search?query=${encodeURIComponent(query)}&type=${ptype}`, title, type: ptype, id: ptype, context: '', items: toMetas(p, items), more: false }));
  }
  return out;
}

// ---- Routes ----------------------------------------------------------------------------------

// Temps maximal d'une fiche (/library/metadata/N) : sous les 10 s des apps Plex.
const FICHE_BUDGET = 8000;

function routes(app) {
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const notFound = (res) => res.status(404).end();

  app.get(['/library', '/library/'], (req, res) =>
    send(req, res, {
      allowSync: false,
      art: '/:/resources/library-art.png',
      content: 'library',
      identifier: LIB_ID,
      title1: 'Plex Library',
      Directory: [
        { key: 'sections', title: 'Library Sections' },
        { key: 'recentlyAdded', title: 'Recently Added Content' },
        { key: 'onDeck', title: 'On Deck Content' }
      ]
    })
  );

  // Fonctions du serveur et bibliotheques (les apps Plex recentes commencent par la).
  app.get('/media/providers', (req, res) => {
    const feature = (type, key, extra = {}) => ({ type, key, ...extra });
    send(req, res, {
      ...require('./server').serverAttrs(req),
      MediaProvider: [
        {
          identifier: LIB_ID,
          title: 'Library',
          types: 'video',
          protocols: 'stream',
          Feature: [
            feature('content', '/library/sections', {
              Directory: [
                { hubKey: '/hubs', title: 'Home' },
                ...allSections(req.profile).map((x) => ({
                  ...sectionDir(x),
                  id: x.key,
                  key: `/library/sections/${x.key}`,
                  hubKey: `/hubs/sections/${x.key}`,
                  // Pivots : onglets d'une bibliotheque dans les apps TV (Recommandes, Bibliotheque).
                  Pivot: [
                    { id: 'recommended', key: `/hubs/sections/${x.key}`, type: 'hub', title: 'Recommended', context: 'content.discover', symbol: 'star' },
                    { id: 'library', key: `/library/sections/${x.key}/all?type=${x.type === 'show' ? 2 : 1}`, type: 'list', title: 'Library', context: 'content.library', symbol: 'library' }
                  ]
                }))
              ]
            }),
            feature('actions', '/actions', { Action: [{ id: 'removeFromContinueWatching', key: '/actions/removeFromContinueWatching' }] }),
            feature('search', '/hubs/search'),
            feature('universalsearch', '/hubs/search'),
            feature('metadata', '/library/metadata'),
            feature('rate', '/:/rate'),
            feature('scrobble', '/:/scrobble'),
            feature('unscrobble', '/:/unscrobble'),
            feature('timeline', '/:/timeline'),
            feature('playqueue', '/playQueues', { flavor: 'universal' }),
            feature('continuewatching', '/hubs/continueWatching'),
            feature('promoted', '/hubs/promoted'),
            feature('imagetranscoder', '/photo/:/transcode')
          ]
        },
        // TV en direct : fournisseur de guide, si le profil a des chaines (voir livetv.js).
        ...(require('./livetv').enabledFor(req.profile) ? [require('./livetv').provider(req)] : [])
      ]
    });
  });

  app.get(['/library/sections', '/library/sections/all'], (req, res) =>
    send(req, res, { allowSync: false, identifier: LIB_ID, mediaTagPrefix: '/system/bundle/media/flags/', mediaTagVersion: 1700000000, title1: 'Plex Library', Directory: allSections(req.profile).map(sectionDir) })
  );

  app.get('/library/sections/:n', (req, res) => {
    const s = sectionByKey(req.profile, req.params.n);
    if (!s) return notFound(res);
    send(req, res, {
      allowSync: false,
      art: `/library/sections/${s.key}/art/${s.ts || 1}`,
      content: 'secondary',
      identifier: LIB_ID,
      librarySectionID: s.key,
      mediaTagPrefix: '/system/bundle/media/flags/',
      title1: s.title,
      viewGroup: 'secondary',
      Directory: [
        { key: 'all', title: s.type === 'show' ? 'All Shows' : 'All Movies' },
        { key: 'unwatched', title: 'Unplayed' },
        { key: 'newest', title: 'Recently Released' },
        { key: 'recentlyAdded', title: 'Recently Added' },
        { key: 'collection', title: 'By Collection', secondary: true },
        { key: 'genre', title: 'By Genre', secondary: true }
      ]
    });
  });

  app.get(['/library/sections/:n/all', '/library/sections/:n/unwatched', '/library/sections/:n/newest', '/library/sections/:n/recentlyAdded'], wrap(async (req, res) => {
    const s = sectionByKey(req.profile, req.params.n);
    if (!s) return notFound(res);
    if (s.recordings) return require('./dvr').listAll(req, res, s);
    // Filtre par personne (acteur, realisateur, scenariste) : sa filmographie, de ce type.
    const who = qp(req, 'actor') || qp(req, 'director') || qp(req, 'writer');
    if (who) return personList(req, res, who, s.type === 'show' ? 'Series' : 'Movie', s);
    // Filtre par collection : ses titres.
    const col = qp(req, 'collection');
    if (col) return collectionList(req, res, col, s);
    const sub = req.path.split('/').pop();
    if (sub === 'unwatched') req.query.unwatched = '1';
    if (sub === 'newest' || sub === 'recentlyAdded') req.query.sort = req.query.sort || 'originallyAvailableAt:desc';
    await sectionItems(req, res, s);
  }));

  // Personnes : fiche et filmographie (onglet "Distribution et equipe" des apps).
  app.get(['/library/people/:n', '/library/people/:n/media'], wrap(async (req, res) => {
    const uuid = keys.uuidOf(req.params.n);
    const e = uuid && ids.get(uuid);
    if (!e || e.kind !== 'person') return notFound(res);
    if (req.path.endsWith('/media')) return personList(req, res, req.params.n, null, null);
    const { person } = await require('../tmdb').personCredits(e.data.name).catch(() => ({}));
    send(req, res, {
      identifier: LIB_ID,
      Directory: [{ id: Number(req.params.n), key: `/library/people/${req.params.n}/media`, type: 'person', tag: e.data.name, title: e.data.name, thumb: e.data.photo || person?.photo, summary: person?.bio }]
    });
  }));

  app.get('/library/sections/:n/genre', (req, res) => {
    const s = sectionByKey(req.profile, req.params.n);
    if (!s) return notFound(res);
    send(req, res, {
      allowSync: false,
      content: 'secondary',
      identifier: LIB_ID,
      librarySectionID: s.key,
      title1: s.title,
      title2: 'By Genre',
      viewGroup: 'secondary',
      Directory: (s.view.genres || []).map((g) => ({ fastKey: `/library/sections/${s.key}/all?genre=${genreKey(g)}`, key: String(genreKey(g)), title: g, type: 'genre' }))
    });
  });

  app.get('/library/sections/:n/sorts', (req, res) =>
    send(req, res, {
      Directory: [
        { default: 'asc', defaultDirection: 'asc', descKey: 'titleSort:desc', firstCharacterKey: '', key: 'titleSort', title: 'Title' },
        { defaultDirection: 'desc', descKey: 'originallyAvailableAt:desc', key: 'originallyAvailableAt', title: 'Release Date' },
        { defaultDirection: 'desc', descKey: 'audienceRating:desc', key: 'audienceRating', title: 'Audience Rating' }
      ]
    })
  );
  // Collections d'une bibliotheque (onglet Collections) : dossiers, puis sagas pour Films.
  app.get('/library/sections/:n/collections', wrap(async (req, res) => {
    const s = sectionByKey(req.profile, req.params.n);
    if (!s) return notFound(res);
    const { start, limit } = paging(req);
    const { items, total } = s.recordings ? { items: [], total: 0 } : await libraries.collectionsOf(req.profile, s.lib, { start, limit: limit || DEFAULT_PAGE });
    send(req, res, { allowSync: false, identifier: LIB_ID, librarySectionID: s.key, librarySectionTitle: s.title, librarySectionUUID: s.uuid, title1: s.title, title2: 'Collections', viewGroup: 'collection', offset: start, totalSize: total, Metadata: items.map((c, i) => collectionMeta(c, s, start + i)) });
  }));
  // "Par collection" : la liste des collections, chacune filtrant la bibliotheque.
  app.get('/library/sections/:n/collection', wrap(async (req, res) => {
    const s = sectionByKey(req.profile, req.params.n);
    if (!s) return notFound(res);
    const { items } = s.recordings ? { items: [] } : await libraries.collectionsOf(req.profile, s.lib, { start: 0, limit: 300 });
    send(req, res, {
      allowSync: false,
      content: 'secondary',
      identifier: LIB_ID,
      librarySectionID: s.key,
      title1: s.title,
      title2: 'By Collection',
      viewGroup: 'secondary',
      Directory: items.map((c) => ({ fastKey: `/library/sections/${s.key}/all?collection=${keys.keyOf(c.uuid)}`, key: String(keys.keyOf(c.uuid)), title: c.name, type: 'collection' }))
    });
  }));
  app.get('/library/sections/:n/filters', (req, res) => {
    const s = sectionByKey(req.profile, req.params.n);
    if (!s) return notFound(res);
    const list = [{ filter: 'collection', filterType: 'string', key: `/library/sections/${s.key}/collection`, title: 'Collection', type: 'filter' }];
    if (s.view.genres?.length) list.unshift({ filter: 'genre', filterType: 'string', key: `/library/sections/${s.key}/genre`, title: 'Genre', type: 'filter' });
    send(req, res, { Directory: list });
  });
  app.get(['/library/sections/:n/firstCharacter', '/library/sections/:n/categories'], (req, res) => send(req, res, { Directory: [] }));

  // Fiche d'une collection.
  app.get('/library/collections/:n', wrap(async (req, res) => {
    const uuid = keys.uuidOf(req.params.n);
    const found = uuid && collectionOf(req.profile, ids.get(uuid));
    if (!found) return notFound(res);
    send(req, res, { allowSync: false, identifier: LIB_ID, librarySectionID: found.section?.key, librarySectionTitle: found.section?.title, Metadata: [collectionMeta(found.c, found.section, 0)] });
  }));
  app.get('/library/sections/:n/prefs', (req, res) => send(req, res, { Setting: [] }));

  // Images d'une bibliotheque : celle de la vue Stremfin (tuile "Mes medias").
  app.get('/library/sections/:n/:img/:ts', wrap(async (req, res, next) => {
    if (!['art', 'thumb', 'composite'].includes(req.params.img)) return next();
    const uuid = keys.uuidOf(req.params.n);
    const url = uuid && (await jlib.imageUrl(uuid, 'primary'));
    if (!url) return notFound(res);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.redirect(302, url);
  }));

  // Fiche d'un element.
  app.get('/library/metadata/:n', wrap(async (req, res) => {
    // Les apps Plex (Android TV) abandonnent une fiche au bout de 10 s ("Quelque chose s'est mal
    // passe") : les etapes lentes (sources des addons, pistes du fichier) s'arretent a temps et
    // continuent en arriere-plan pour la fiche suivante.
    const deadline = Date.now() + FICHE_BUDGET;
    const left = (keep = 0) => Math.max(0, deadline - Date.now() - keep);
    const uuid = keys.uuidOf(req.params.n);
    const p = req.profile;
    // Collection (rangee, dossier, saga) : sa fiche de collection.
    const col = uuid && collectionOf(p, ids.get(uuid));
    if (col) return send(req, res, { allowSync: false, identifier: LIB_ID, librarySectionID: col.section?.key, librarySectionTitle: col.section?.title, Metadata: [collectionMeta(col.c, col.section, 0)] });
    const d = uuid && (await jlib.itemDto(p, uuid));
    if (!d) return notFound(res);
    require('../trailers').ahead(p.id, d); // en meme temps que les versions, plus longues a venir
    const entry = ids.get(uuid);
    if (d.Type === 'Series') await jlib.withSeriesCounts(p, [d]);
    const playable = d.Type === 'Movie' || d.Type === 'Episode';
    const sources = playable ? await playback.versionSources(p, d.Id, left(2500)) : undefined;
    // Ordre des versions retenu : l'app designe ensuite la sienne par son rang (mediaIndex).
    if (sources) require('./playback').rememberVersions(p, d.Id, sources);
    const m = toMeta(d, { full: true, section: sectionOf(p, entry), sources });
    await require('./trailer').attach(m, d);
    // Film d'une saga TMDB : balise Collection (lien vers la saga, collection de Films).
    if (d.Type === 'Movie' && entry?.data?.sid) {
      const full = await jlib.metaFor(p, 'movie', entry.data.sid).catch(() => null);
      const c = full?.collection;
      if (c?.id) {
        const [saga] = jlib.registerMetas([{ id: `tmdbcol:${c.id}`, type: 'collection', name: c.name, poster: c.poster, background: c.background }]);
        const films = sectionsFor(p).find((x) => x.lib.main && x.type === 'movie');
        if (saga) m.Collection = [{ id: keys.keyOf(saga.uuid), tag: c.name, key: `/library/collections/${keys.keyOf(saga.uuid)}/children`, filter: films ? `collection=${keys.keyOf(saga.uuid)}` : undefined }];
      }
    }
    if (playable) {
      const pb = require('./playback');
      const [markers] = await Promise.all([pb.markersOf(d.Id, Math.min(1500, left(500))).catch(() => []), m.Media?.length ? pb.fillStreams(p, d, m.Media, sources, left(500)).catch(() => {}) : null]);
      if (markers.length) m.Marker = markers;
      // Chapitres du fichier (apres fillStreams, qui lit les pistes de la version par defaut).
      const chapters = await pb.chaptersOf(p, d.Id, Math.round((d.RunTimeTicks || 0) / 1e4));
      if (chapters.length) m.Chapter = chapters;
    }
    send(req, res, { allowSync: false, identifier: LIB_ID, mediaTagPrefix: '/system/bundle/media/flags/', mediaTagVersion: 1700000000, librarySectionID: m.librarySectionID, librarySectionTitle: m.librarySectionTitle, Metadata: [m] });
  }));

  // Enfants : serie -> saisons, saison -> episodes, collection -> titres.
  const childrenRoute = wrap(async (req, res) => {
    const uuid = keys.uuidOf(req.params.n);
    const p = req.profile;
    const entry = uuid && ids.get(uuid);
    if (!entry) return notFound(res);
    const { start, limit } = paging(req, 0);
    const { items, total } = await jlib.children(p, uuid, { start, limit: limit || undefined });
    await jlib.withSeriesCounts(p, items);
    const col = collectionOf(p, entry);
    const parent = col ? null : await jlib.itemDto(p, uuid);
    const pm = col ? collectionMeta(col.c, col.section, 0) : parent ? toMeta(parent, {}) : {};
    const mc = {
      allowSync: false,
      art: pm.art,
      identifier: LIB_ID,
      key: req.params.n,
      mediaTagPrefix: '/system/bundle/media/flags/',
      title1: pm.title,
      title2: pm.title,
      thumb: pm.thumb,
      totalSize: total ?? items.length,
      offset: start,
      viewGroup: entry.kind === 'series' ? 'season' : entry.kind === 'season' ? 'episode' : col?.section?.type || 'movie',
      Metadata: toMetas(p, items, { section: col ? col.section : sectionOf(p, entry) })
    };
    if (entry.kind === 'series') {
      Object.assign(mc, { parentTitle: pm.title, parentYear: pm.year, summary: pm.summary, title2: pm.title, leafCount: pm.leafCount, viewedLeafCount: pm.viewedLeafCount });
    }
    if (entry.kind === 'season') {
      Object.assign(mc, { parentIndex: pm.index, parentTitle: pm.parentTitle, parentRatingKey: pm.parentRatingKey, grandparentRatingKey: pm.parentRatingKey, grandparentTitle: pm.parentTitle, grandparentThumb: pm.parentThumb, title1: pm.parentTitle, title2: pm.title });
    }
    send(req, res, mc);
  });
  app.get(['/library/metadata/:n/children', '/library/collections/:n/children', '/library/collections/:n/items'], childrenRoute);

  // Tous les episodes d'une serie.
  app.get('/library/metadata/:n/allLeaves', wrap(async (req, res) => {
    const uuid = keys.uuidOf(req.params.n);
    const p = req.profile;
    const entry = uuid && ids.get(uuid);
    if (!entry) return notFound(res);
    const all = entry.kind === 'series' ? await jlib.episodesOf(p, uuid) : entry.kind === 'season' ? await jlib.episodesOf(p, entry.data.seriesUuid, { seasonId: uuid }) : [];
    const { start, limit } = paging(req, 0);
    const pageItems = limit ? all.slice(start, start + limit) : all.slice(start);
    send(req, res, { allowSync: false, identifier: LIB_ID, key: req.params.n, title1: entry.data.name, title2: t().episodes, viewGroup: 'episode', totalSize: all.length, offset: start, Metadata: toMetas(p, pageItems) });
  }));

  app.get(['/library/metadata/:n/related', '/hubs/metadata/:n/related', '/library/metadata/:n/similar'], wrap(async (req, res) => {
    const uuid = keys.uuidOf(req.params.n);
    const p = req.profile;
    const items = uuid ? await jlib.similar(p, uuid, int(qp(req, 'count'), 12)).catch(() => []) : [];
    const metas = toMetas(p, items);
    if (req.path.endsWith('/similar')) return send(req, res, { Metadata: metas });
    send(req, res, { Hub: metas.length ? [hub({ key: `/library/metadata/${req.params.n}/similar`, title: t().similar, type: 'mixed', id: 'similar', items: metas, more: false })] : [] });
  }));
  app.get(['/library/metadata/:n/extras', '/library/metadata/:n/onDeck', '/hubs/metadata/:n/postplay', '/library/metadata/:n/users/top'], (req, res) => send(req, res, { Metadata: [] }));

  // Images : affiche (thumb), fond (art), logo -> adresse de l'image (TMDB, addon...).
  app.get(['/library/metadata/:n/:img', '/library/metadata/:n/:img/:ts'], wrap(async (req, res, next) => {
    const TYPE = { thumb: 'primary', poster: 'primary', art: 'backdrop', background: 'backdrop', banner: 'backdrop', clearLogo: 'logo', logo: 'logo' };
    const type = TYPE[req.params.img];
    if (!type) return next();
    // Image du guide TV ou logo de chaine (src/plex/livetv.js) : redirection vers l'image.
    const live = req.params.ts && require('./livetv').imageOfMark?.(req.params.ts);
    if (live) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.redirect(302, live);
    }
    const uuid = keys.uuidOf(req.params.n);
    const url = uuid && (await jlib.imageUrl(uuid, type));
    if (!url) return notFound(res);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    // Rangee Top 10 : jaquette numerotee (fabriquee une fois), sinon la jaquette normale.
    const rank = Number(req.query.ranked);
    if (type === 'primary' && rank >= 1 && rank <= 10 && /^https?:\/\//i.test(url)) {
      try {
        return res.type('image/jpeg').sendFile(await require('../rankImages').file(url, rank));
      } catch (e) {
        console.debug(`[plex] jaquette numérotée ${rank} impossible (${e.message}) : jaquette normale`);
      }
    }
    res.redirect(302, url);
  }));

  // Redimensionnement d'image des apps : on renvoie l'image d'origine (url = chemin du serveur ou adresse).
  app.get('/photo/:/transcode', (req, res) => {
    let url = String(qp(req, 'url') || '');
    if (!url) return notFound(res);
    // Adresse de ce serveur vu de lui-meme (http://127.0.0.1:32400/library/...) : son chemin.
    const own = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/.*)$/i.exec(url);
    if (own) url = own[3];
    if (/^https?:\/\//i.test(url)) return res.redirect(302, url);
    const clean = url.split('?')[0];
    if (!/^\/library\//.test(clean)) return notFound(res);
    // Seuls le rang (jaquette numerotee du Top 10) et le jeton sont gardes.
    const q = new URLSearchParams();
    const rank = new URLSearchParams(url.split('?')[1] || '').get('ranked');
    if (/^(10|[1-9])$/.test(rank || '')) q.set('ranked', rank);
    if (req.query['X-Plex-Token']) q.set('X-Plex-Token', String(req.query['X-Plex-Token']));
    res.redirect(302, clean + (q.size ? `?${q}` : ''));
  });

  // Accueil.
  app.get(['/hubs', '/hubs/promoted'], wrap(async (req, res) => {
    const count = Math.min(int(qp(req, 'count'), 12), 50);
    send(req, res, { allowSync: false, identifier: LIB_ID, Hub: await homeHubs(req, count) });
  }));
  // "Tout voir" d'une rangee de l'accueil (src/home.js), pagine.
  app.get(['/hubs/stremfin/:id', '/hubs/stremfin/:id/items'], wrap(async (req, res) => {
    const p = req.profile;
    const h = (await home.hubsFor(p)).find((x) => x.id === req.params.id && x.load);
    if (!h) return notFound(res);
    const { start, limit } = paging(req, 50);
    const r = await h.load(start, limit || 50).catch(() => ({ items: [] }));
    await jlib.withSeriesCounts(p, r.items);
    const section = h.lib ? sectionsFor(p).find((s) => s.lib.key === h.lib.key) : undefined;
    const metas = toMetas(p, r.items, { section });
    if (h.row?.type === 'top10') rankMetas(metas, start);
    send(req, res, { identifier: LIB_ID, title1: h.title, offset: start, totalSize: r.total ?? start + r.items.length, Metadata: metas });
  }));
  const continueRoute = wrap(async (req, res) => {
    const { start, limit } = paging(req, 20);
    const items = await continueItems(req.profile, start + (limit || 20));
    const metas = toMetas(req.profile, items.slice(start));
    if (req.path.endsWith('/items') || req.path.startsWith('/library')) return send(req, res, { identifier: LIB_ID, Metadata: metas });
    send(req, res, { Hub: [hub({ key: '/hubs/home/continueWatching', title: t().continue, type: 'mixed', id: 'home.continue', items: metas, more: false })] });
  });
  app.get(['/hubs/home/continueWatching', '/hubs/continueWatching', '/hubs/continueWatching/items', '/hubs/home/onDeck', '/library/onDeck'], continueRoute);
  app.get('/hubs/home/recentlyAdded', wrap(async (req, res) => {
    const type = qp(req, 'type') === '2' ? 'show' : 'movie';
    const s = sectionsFor(req.profile).find((x) => x.type === type);
    if (!s) return send(req, res, { Metadata: [] });
    const { items } = await jlib.viewItems(req.profile, s.view, { start: 0, limit: Math.min(int(qp(req, 'count'), 20), 50) });
    send(req, res, { Metadata: toMetas(req.profile, items, { section: s }) });
  }));
  app.get('/library/recentlyAdded', wrap(async (req, res) => {
    const out = [];
    for (const s of sectionsFor(req.profile).slice(0, 4)) {
      const { items } = await jlib.viewItems(req.profile, s.view, { start: 0, limit: 10 }).catch(() => ({ items: [] }));
      out.push(...toMetas(req.profile, items, { section: s }));
    }
    send(req, res, { Metadata: out });
  }));
  app.get(['/hubs/sections/:n', '/hubs/sections/:n/promoted'], wrap(async (req, res) => {
    const s = sectionByKey(req.profile, req.params.n);
    if (!s) return notFound(res);
    send(req, res, { allowSync: false, identifier: LIB_ID, librarySectionID: s.key, librarySectionTitle: s.title, librarySectionUUID: s.uuid, Hub: await sectionHubs(req, s, Math.min(int(qp(req, 'count'), 12), 50)) });
  }));
  // Apps TV qui demandent les rangees d'une bibliotheque par son seul numero (/4?libraryHubsOnly=1).
  app.get(/^\/(\d+)$/, wrap(async (req, res) => {
    const s = sectionByKey(req.profile, req.params[0]);
    if (!s) return notFound(res);
    send(req, res, { allowSync: false, identifier: LIB_ID, librarySectionID: s.key, librarySectionTitle: s.title, Hub: await sectionHubs(req, s, Math.min(int(qp(req, 'count'), 12), 50)) });
  }));
  app.get('/hubs/sections/:n/continueWatching/items', wrap(async (req, res) => {
    const s = sectionByKey(req.profile, req.params.n);
    const items = (await continueItems(req.profile, 30)).filter((d) => (s?.type === 'show' ? d.Type === 'Episode' : d.Type === 'Movie'));
    send(req, res, { Metadata: toMetas(req.profile, items) });
  }));

  // Recherche.
  app.get(['/hubs/search', '/hubs/search/voice'], wrap(async (req, res) => send(req, res, { identifier: LIB_ID, Hub: await searchHubs(req) })));
  app.get(['/library/search', '/search'], wrap(async (req, res) => {
    const hubs = await searchHubs(req);
    const items = hubs.flatMap((h) => h.Metadata);
    if (req.path === '/library/search') return send(req, res, { identifier: LIB_ID, SearchResult: items.map((m) => ({ score: 1, [m._el === 'Video' ? 'Video' : 'Directory']: m })) });
    send(req, res, { Metadata: items });
  }));

  // Vu / pas vu.
  app.all(['/:/scrobble', '/:/unscrobble'], wrap(async (req, res) => {
    const uuid = keys.uuidOf(qp(req, 'key') || qp(req, 'ratingKey'));
    if (!uuid) return notFound(res);
    await playback.setPlayed(req.profile, uuid, req.path === '/:/scrobble');
    res.status(200).end();
  }));
  app.all('/:/rate', (req, res) => res.status(200).end());
  app.put('/actions/removeFromContinueWatching', (req, res) => {
    const uuid = keys.uuidOf(qp(req, 'ratingKey') || qp(req, 'key'));
    if (uuid) playback.updateUserData(req.profile, uuid, { PlaybackPositionTicks: 0 });
    res.status(200).end();
  });
}

module.exports = { routes, label, allSections, sectionByKey, toMeta, toMetas, mediaOf, qp, paging, LIB_ID };
