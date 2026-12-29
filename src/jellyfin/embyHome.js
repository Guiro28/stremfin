// Accueil des apps Emby decrit par le serveur (Emby 4.10 et plus) : c'est ainsi qu'elles affichent
// une rangee en banniere (ViewType "spotlight"). Reglage embySpotlight. Coupe, Stremfin annonce
// Emby 4.9 et les apps composent elles-memes leur accueil, comme avant.
//   GET /Users/{u}/HomeSections            -> tableau nu de rangees (pas de { Items })
//   GET /Users/{u}/Sections/{id}/Items     -> contenu d'une rangee
// Les rangees suivent la page Accueil de l'admin (src/jfHome.js), la banniere en premier.
const config = require('../config');
const ids = require('../ids');
const jfHome = require('../jfHome');
const libraries = require('../libraries');
const dto = require('./dto');
const library = require('./library');
const layout = require('../layout');
const livetv = require('./livetv');
const dvr = require('../iptv/dvr');
const tmdb = require('../tmdb');

const LEGACY_VERSION = '4.9.1.80';
// Premiere version ou les apps demandent l'accueil au serveur.
const HOME_VERSION = '4.10.0.4';
// Sans accueil regle dans l'admin : l'ordre par defaut d'Emby.
const DEFAULT_SECTIONS = ['smalllibrarytiles', 'resume', 'latestmedia', 'nextup'];
const SPOTLIGHT = 'spotlight';
const LATEST = 'latest_';

// Titres des rangees, dans la langue des fiches.
const NAMES = {
  fr: { spotlight: 'À la une', media: 'Mes médias', resume: 'Reprendre', nextup: 'À suivre', onnow: 'En ce moment', recordings: 'Enregistrements en cours' },
  en: { spotlight: 'Featured', media: 'My media', resume: 'Continue watching', nextup: 'Next up', onnow: 'On now', recordings: 'Active recordings' },
  es: { spotlight: 'Destacados', media: 'Mis medios', resume: 'Continuar viendo', nextup: 'A continuación', onnow: 'Ahora', recordings: 'Grabaciones en curso' },
  de: { spotlight: 'Im Rampenlicht', media: 'Meine Medien', resume: 'Weiterschauen', nextup: 'Als Nächstes', onnow: 'Jetzt im TV', recordings: 'Laufende Aufnahmen' },
  it: { spotlight: 'In evidenza', media: 'I miei media', resume: 'Continua a guardare', nextup: 'Prossimi episodi', onnow: 'In onda ora', recordings: 'Registrazioni in corso' }
};
const names = () => NAMES[String(config.get().settings.language || 'fr').slice(0, 2).toLowerCase()] || NAMES.en;

const enabled = () => !!config.get().settings.embySpotlight;
const version = () => (enabled() ? HOME_VERSION : LEGACY_VERSION);

/** Bibliotheques du profil qui ont une rangee d'ajouts recents. */
function latestLibraries(profile) {
  const off = new Set((layout.of(profile).latestExcludes || []).map(String));
  return libraries.appOrder(profile).filter((x) => x.lib && !x.hidden && !off.has(x.key));
}

function sections(profile) {
  const out = [];
  const n = names();
  const add = (Id, SectionType, Name, more = {}) => out.push({ Id, SectionType, Name, Monitor: [], ...more });
  // Type de rangee sans importance ici : c'est Stremfin qui en choisit le contenu. Sans type de
  // bibliotheque quand elle peut contenir des series.
  const onlyMovies = source() === 'movies' || chosenLibrary(profile)?.type === 'movie';
  add(SPOTLIGHT, 'latestmoviereleases', n.spotlight, { CollectionType: onlyMovies ? 'movies' : undefined, ViewType: 'spotlight', Monitor: ['markplayed'] });
  for (const s of jfHome.sectionsOf(profile) || DEFAULT_SECTIONS) {
    if (s === 'smalllibrarytiles') add('userviews', 'userviews', n.media, { CardSizeOffset: -1 });
    else if (s === 'librarybuttons') add('userviews', 'userviews', n.media, { ViewType: 'buttons' });
    else if (s === 'resume') add('resume', 'resume', n.resume, { Monitor: ['videoplayback', 'markplayed'] });
    else if (s === 'nextup') add('nextup', 'nextup', n.nextup, { CollectionType: 'tvshows', Monitor: ['videoplayback', 'markplayed'] });
    else if (s === 'livetv' && livetv.hasChannels(profile)) add('onnow', 'onnow', n.onnow, { CollectionType: 'livetv', RefreshInterval: 300000 });
    else if (s === 'activerecordings') add('activerecordings', 'activerecordings', n.recordings, { Monitor: ['RecordingStarted', 'RecordingEnded'] });
    else if (s === 'latestmedia') {
      for (const x of latestLibraries(profile)) {
        const view = library.lightDto(profile, ids.get(libraries.uuidOf(profile, x.lib)));
        if (view) add(LATEST + view.Id, 'latestmedia', view.Name, { ParentItem: view, CollectionType: view.CollectionType, Monitor: ['videoplayback', 'markplayed'] });
      }
    }
  }
  return out;
}

const source = () => config.get().settings.embySpotlightSource || 'movies';
const TRENDING = { movies: 'movie', series: 'series', mixed: 'all' };
const MAX = 10;

/** Bibliotheque choisie pour la banniere, si le profil l'a (null sinon). */
function chosenLibrary(profile) {
  const key = source();
  return key.startsWith('lib:') ? libraries.appOrder(profile).find((x) => x.lib && x.key === key)?.lib || null : null;
}

/** Attend ces demandes, mais pas plus de `ms` : la banniere s'affiche avec ce qui est arrive. */
const within = (ms, jobs) => Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, ms))]);

/** Fiche TMDB (gardee en cache) d'un film ou d'une serie ; null si TMDB ne le connait pas. */
async function tmdbCard(entry) {
  const sid = entry?.data.sid;
  if (!['movie', 'series'].includes(entry?.kind) || !tmdb.enabled() || !/^(tt\d+|tmdb:\d+)$/.test(sid)) return null;
  return tmdb.previewMeta(entry.data.type || entry.kind, sid).catch(() => null);
}

/**
 * Fiche complete d'un titre de bibliotheque : les listes n'ont pas toujours le logo, la duree ou
 * l'age conseille. Sans reponse de TMDB, le titre s'affiche avec ce qu'on a.
 */
async function complete(entry) {
  const d = entry.data;
  if (d.logo && d.runtime) return;
  const m = await tmdbCard(entry);
  if (m) ids.register(entry.key, entry.kind, dto.preview({ ...m, id: d.sid, type: m.type }));
}

async function fromLibrary(profile, lib) {
  const { items } = await library.viewItems(profile, libraries.libraryView(profile, lib), { limit: MAX * 3 });
  // Sans image de fond, rien a montrer en grand.
  const uuids = items.filter((i) => i.BackdropImageTags?.length).slice(0, MAX).map((i) => i.Id);
  await within(3000, uuids.map((u) => complete(ids.get(u))));
  return uuids.map((u) => library.lightDto(profile, ids.get(u))).filter(Boolean);
}

/**
 * Texte sous le logo : le slogan (qui tient en entier), sinon le debut du resume (toujours lui pour
 * un episode). L'app n'y affiche que Taglines, sur deux lignes qu'elle coupe elle-meme, jamais
 * Overview. Copie des elements : les fiches gardent leur vrai slogan.
 */
async function withText(items) {
  const slogans = new Map();
  await within(2000, items.map(async (i) => slogans.set(i.Id, (await tmdbCard(ids.get(i.Id)))?.tagline)));
  return items.map((i) => {
    const text = String(slogans.get(i.Id) || i.Overview || '').replace(/\s+/g, ' ').trim();
    return text ? { ...i, Taglines: [text] } : i;
  });
}

/** Contenu de la banniere. Reprises ou bibliotheque absentes ou vides : films tendance. */
async function spotlight(profile, limit) {
  const kind = source();
  let list = [];
  if (kind === 'resume') list = library.resume(profile, MAX);
  const lib = chosenLibrary(profile);
  if (lib) list = await fromLibrary(profile, lib).catch(() => []);
  if (!list.length) {
    const metas = await library.keepReleased(profile, await tmdb.spotlight(MAX, TRENDING[kind] || 'movie'));
    list = library.registerMetas(metas).map((e) => library.lightDto(profile, e)).filter(Boolean);
  }
  return withText(list.slice(0, limit));
}

/** Bibliotheques proposees dans l'admin : [{ key, name }]. */
const choices = (profile) => libraries.forAdmin(profile).map((l) => ({ key: l.key, name: l.name }));

/** TV en direct : programmes en cours. */
const onNow = (profile, limit) => livetv.programsList(profile, { limit }, { recommended: true }).items;

/** Enregistrements en cours du profil. */
const recordings = (profile, limit) =>
  dvr.timersOf(profile).filter((t) => t.file && t.status === 'recording').slice(0, limit).map((t) => livetv.recordingDto(profile, t));

module.exports = { choices, onNow, recordings, enabled, version, sections, spotlight, SPOTLIGHT, LATEST };
