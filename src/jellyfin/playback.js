// Lecture : sources Stremio -> MediaSources Jellyfin, flux video, sous-titres, progression.
const crypto = require('crypto');
const ids = require('../ids');
const activity = require('../activity');
const cache = require('../cache');
const config = require('../config');
const stremio = require('../stremio');
const tmdb = require('../tmdb');
const introdb = require('../introdb');
const { request, readAll } = require('../http');
const { st } = require('../db');
const dto = require('./dto');
const languages = require('../languages');
const noSourceClip = require('../noSource');
const transcode = require('../transcode/decide');
const hls = require('../transcode/hls');
const alko = require('../alko');
const fileBase = require('../fileBase');

const SRC_TTL = 24 * 3600e3;

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

function hash(s) {
  return crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 32);
}

const LANG = {
  fr: /\b(french|truefrench|vff|vfq|vfi|vf2|vf|multi)\b|🇫🇷/i,
  en: /\b(english|eng)\b|🇬🇧|🇺🇸/i,
  es: /\b(spanish|castellano|latino|esp)\b|🇪🇸|🇲🇽/i,
  de: /\b(german|deutsch|ger)\b|🇩🇪/i,
  it: /\b(italian|ita)\b|🇮🇹/i
};
// Codes ISO 639-2 utilises par les addons de sous-titres.
const SUB_LANG = { fr: ['fre', 'fra', 'fr'], en: ['eng', 'en'], es: ['spa', 'es'], de: ['ger', 'deu', 'de'], it: ['ita', 'it'] };

/**
 * Ce que l'app doit lire pour un element : type Stremio + ids equivalents, par preference
 * (tt d'abord : c'est l'id que comprennent presque tous les addons de sources).
 */
async function target(entry) {
  if (!entry) return null;
  // Film ou episode d'une bibliotheque IPTV : lu par sa source IPTV seulement (meme si sa fiche
  // vient de TMDB et porte des ids IMDb / TMDB, que les addons connaissent).
  const own = String(entry.kind === 'episode' ? entry.data.vid || '' : entry.data.sid || '');
  if (/^iptv:/.test(own)) return { type: entry.kind === 'episode' ? 'series' : 'movie', ids: [own] };
  if (entry.kind === 'movie') {
    let d = entry.data;
    if (!d.imdb && tmdb.enabled()) {
      // Film venu d'un catalogue TMDB, jamais ouvert : on recupere son id IMDb.
      const m = await tmdb.previewMeta('movie', d.sid).catch(() => null);
      if (m?.imdb_id) d = ids.get(ids.register(entry.key, entry.kind, { imdb: m.imdb_id, tmdb: m.moviedb_id })).data;
    }
    return { type: d.type || 'movie', ids: [d.imdb, d.tmdb && `tmdb:${d.tmdb}`, d.sid] };
  }
  if (entry.kind === 'episode') return { type: entry.data.type || 'series', ids: [entry.data.vid, entry.data.tmdbVid] };
  return null;
}

function runtimeOf(entry) {
  if (!entry) return undefined;
  if (entry.kind === 'episode') return dto.runtimeTicks(entry.data.runtime || ids.get(entry.data.seriesUuid)?.data.runtime);
  return dto.runtimeTicks(entry.data.runtime);
}

function playable(s, iptv) {
  const settings = config.get().settings;
  // Film ou episode d'un portail Stalker : adresse interne, le lien est demande a la lecture.
  if (iptv && /^stalker:\/\//.test(s.url || '')) return { url: s.url, headers: null };
  if (s.url && /^https?:\/\//i.test(s.url)) {
    return { url: s.url, headers: s.behaviorHints?.proxyHeaders?.request || null };
  }
  // Torrents : lisibles seulement via un serveur de streaming Stremio.
  if (s.infoHash && settings.torrentServer) {
    // Serveur de streaming souvent interne (reseau Docker) : toujours relaye par ce serveur.
    return { url: `${settings.torrentServer}/${String(s.infoHash).toLowerCase()}/${s.fileIdx ?? 0}`, headers: null, relay: true };
  }
  return null;
}

// Faux flux de certains addons quand ils ne trouvent rien (StreamFusion : "Aucun résultat trouvé
// pour ce titre.", avec l'adresse d'une video d'erreur) : un message, pas une source. Sans taille
// ni nom de fichier ni torrent, il est ignore et le clip "aucune source" de Stremfin prend le relais.
const NOTICE = /aucun(e)?\s+(r[ée]sultat|source|flux|lien|stream)|no\s+(results?|streams?|sources?|links?)\s+(were\s+)?(found|available)|nothing\s+found|keine\s+(ergebnisse|quellen|streams?)|ning[uú]n\s+(resultado|enlace|stream)|nessun\s+(risultato|flusso|link)/i;
function isNotice(s) {
  if (s.infoHash || Number(s.behaviorHints?.videoSize) > 0 || s.behaviorHints?.filename) return false;
  return NOTICE.test([s.name, s.title, s.description].filter(Boolean).join(' '));
}

function textOf(s) {
  return [s.name, s.title, s.description, s.behaviorHints?.filename].filter(Boolean).join(' ');
}

function sizeOf(s) {
  if (Number(s.behaviorHints?.videoSize) > 0) return Number(s.behaviorHints.videoSize);
  // "12.5 GB" ou, chez les addons francais, "59,0 Go".
  const m = textOf(s).match(/(\d+(?:[.,]\d+)?)\s*(TB|GB|MB|To|Go|Mo)\b/i);
  if (!m) return undefined;
  const n = parseFloat(m[1].replace(',', '.'));
  const unit = m[2].toUpperCase().replace('O', 'B');
  return Math.round(n * { TB: 1e12, GB: 1e9, MB: 1e6 }[unit]);
}

/** Taille lisible a la francaise : "10,2 Go", "850 Mo". */
function sizeLabel(bytes) {
  if (!bytes) return '';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1).replace('.', ',')} Go`;
  return `${Math.round(bytes / 1e6)} Mo`;
}

/**
 * Nom de la release : le nom du fichier donne par l'addon (sans extension), sinon une ligne
 * de la description qui ressemble a un nom de release (mots separes par des points).
 */
function releaseName(s) {
  const file = String(s.behaviorHints?.filename || '').trim();
  if (file) return file.replace(/\.(mkv|mp4|m4v|avi|ts|webm|mov)$/i, '');
  const lines = [s.title, s.description].filter(Boolean).join('\n').split('\n').map((l) => l.trim());
  return lines.find((l) => /^[\w-]+(\.[\w-]+){3,}$/.test(l)) || null;
}

/** Libelle d'une version : qualite · addon · taille · nom de la release (ou description de l'addon). */
function versionLabel(quality, src) {
  // Sans nom de release, le nom affiche est souvent celui de l'addon : pas deux fois.
  const release = src.release || (src.name !== src.addon ? src.name : null);
  return [quality, src.addon, sizeLabel(src.size), release].filter(Boolean).join(' · ');
}

function containerOf(s, url) {
  const name = s.behaviorHints?.filename || '';
  let path = '';
  try { path = new URL(url).pathname; } catch {}
  const ext = (name.match(/\.(\w{2,4})$/) || path.match(/\.(\w{2,4})$/) || [])[1]?.toLowerCase();
  if (ext === 'mp4' || ext === 'm4v' || ext === 'mov') return 'mp4';
  if (ext === 'webm') return 'webm';
  if (ext === 'avi') return 'avi';
  if (ext === 'ts') return 'ts';
  return 'mkv';
}

/** Deduit qualite / codecs du nom de la source (les addons ne donnent rien de plus). */
function guessStreams(text) {
  const t = text.toLowerCase();
  const height = /2160p|\b4k\b|\buhd\b/.test(t) ? 2160 : /1440p/.test(t) ? 1440 : /1080p/.test(t) ? 1080 : /720p/.test(t) ? 720 : /480p/.test(t) ? 480 : undefined;
  const vcodec = /\b(hevc|x265|h\.?265)\b/.test(t) ? 'hevc' : /\bav1\b/.test(t) ? 'av1' : 'h264';
  const range = /\b(dv|dovi)\b|dolby ?vision/.test(t) ? 'DOVI' : /hdr10\+|hdr10plus/.test(t) ? 'HDR10Plus' : /\bhdr(10)?\b/.test(t) ? 'HDR10' : 'SDR';
  const acodec = /truehd|atmos/.test(t) ? 'truehd' : /\bddp|\be-?ac-?3|dd\+/.test(t) ? 'eac3' : /\bdts/.test(t) ? 'dts' : /\bac-?3|\bdd5|\bdd\b/.test(t) ? 'ac3' : 'aac';
  const channels = /7\.1/.test(t) ? 8 : /5\.1/.test(t) ? 6 : 2;
  const video = {
    Codec: vcodec,
    Type: 'Video',
    Index: 0,
    IsDefault: true,
    IsForced: false,
    IsHearingImpaired: false,
    IsInterlaced: false,
    IsExternal: false,
    IsTextSubtitleStream: false,
    SupportsExternalStream: false,
    IsAVC: vcodec === 'h264',
    VideoRange: range === 'SDR' ? 'SDR' : 'HDR',
    VideoRangeType: range,
    Level: 0,
    DisplayTitle: [height ? (height === 2160 ? '4K' : `${height}p`) : null, vcodec.toUpperCase(), range !== 'SDR' ? range : null].filter(Boolean).join(' ')
  };
  if (height) {
    video.Height = height;
    video.Width = Math.round((height * 16) / 9);
  }
  const audio = {
    Codec: acodec,
    Type: 'Audio',
    Index: 1,
    Channels: channels,
    ChannelLayout: channels === 8 ? '7.1' : channels === 6 ? '5.1' : 'stereo',
    IsDefault: true,
    IsForced: false,
    IsHearingImpaired: false,
    IsInterlaced: false,
    IsExternal: false,
    IsTextSubtitleStream: false,
    SupportsExternalStream: false,
    Level: 0,
    DisplayTitle: `${acodec.toUpperCase()} ${channels === 8 ? '7.1' : channels === 6 ? '5.1' : '2.0'}`
  };
  return [video, audio];
}

function displayName(addon, s) {
  const first = (x) => String(x || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const name = first(s.name).join(' ') || addon;
  const detail = first(s.title || s.description).join(' · ');
  const out = detail ? `${name} · ${detail}` : name;
  return out.length > 140 ? out.slice(0, 137) + '…' : out;
}

// Recherches de sources en cours ou recentes, par profil, element et addons actifs : la fiche,
// son prechargement et la lecture partagent une seule recherche aupres des addons. Activer,
// couper ou changer un addon change la cle : la recherche suivante repart de zero.
const SOURCES_MEMO = 2 * 60e3;
// Aucune source : resultat garde peu de temps (addon lent ou en panne a ce moment-la).
const EMPTY_MEMO = 20e3;
const searches = new Map();

function searchKey(profile, uuid) {
  const addons = stremio.enabledAddons(profile).map((a) => `${a.lib || a.url}:${a.mode || ''}`).join(',');
  // Tailles maximales aussi : un reglage change s'applique a la recherche suivante.
  return `${profile.id}|${uuid}|${hash(addons + alko.stamp() + config.get().settings.sourceOrder + require('../iptv/vod').searchStamp(profile) + JSON.stringify(profile.maxSizes || {}))}`;
}
const fresh = (r) => r.pending || Date.now() - r.at < (r.count ? SOURCES_MEMO : EMPTY_MEMO);

/**
 * Sources lisibles pour un film/episode, triees (langues preferees d'abord).
 * Chaque source recoit un id stable, memorise pour la route /stream.
 */
function sourcesFor(profile, uuid) {
  const key = searchKey(profile, uuid);
  const known = searches.get(key);
  if (known && fresh(known)) return known.promise;
  const rec = { pending: true, at: 0, count: null };
  rec.promise = findSources(profile, uuid, rec);
  searches.set(key, rec);
  rec.promise.then(
    (list) => Object.assign(rec, { pending: false, at: Date.now(), count: list.length, list }),
    () => searches.delete(key)
  );
  for (const [k, r] of searches) if (!fresh(r)) searches.delete(k);
  return rec.promise;
}

/** Toutes les sources, y compris celles qui repondent apres les premieres (voir findSources). */
async function allSourcesFor(profile, uuid) {
  const list = await sourcesFor(profile, uuid);
  const more = searches.get(searchKey(profile, uuid))?.more;
  return more ? more.catch(() => list) : list;
}

/** Sources de la derniere recherche si elle est terminee et encore fraiche, sinon null. */
function knownSources(profile, uuid) {
  const r = searches.get(searchKey(profile, uuid));
  return r && !r.pending && fresh(r) ? r.list || null : null;
}

/** Une recherche recente (avec les addons actuels) n'a trouve aucune source pour cet element ? */
function knownEmpty(profile, uuid) {
  const r = searches.get(searchKey(profile, uuid));
  return !!r && !r.pending && r.count === 0 && fresh(r);
}

// Une origine a la version voulue : les suivantes deja en cache ont ce delai pour completer la liste.
const OTHERS_CACHED = 150;
// La fiche d'une serie IPTV est demandee au fournisseur : jamais plus longtemps que ca.
const IPTV_WAIT = 6000;

/**
 * Sources d'un titre : Alkodiques, addons et IPTV, cherches en meme temps et classes dans l'ordre du
 * reglage sourceOrder (a langue egale). Des qu'une origine a une version dans la langue du profil, la
 * fiche n'attend pas celles qui la suivent : leurs versions s'ajoutent quand elles ont repondu (rec :
 * recherche gardee, mise a jour a ce moment-la). Les addons sont representes d'ici la par leurs versions
 * deja montrees (base du serveur) : une fiche deja vue s'affiche complete sans les attendre.
 */
async function findSources(profile, uuid, rec = {}) {
  const entry = ids.get(uuid);
  const tg = await target(entry);
  if (!tg) return [];
  // Titre d'une bibliotheque IPTV : sa version vient de sa source, rien d'autre a chercher.
  if (String(tg.ids[0]).startsWith('iptv:')) return addonSources(profile, entry, tg);
  const order = config.get().settings.sourceOrder;
  const jobs = {
    alko: alkoSources(profile, entry, tg).catch(() => []),
    addons: addonSources(profile, entry, tg),
    iptv: within(iptvSources(profile, entry, tg), IPTV_WAIT, [])
  };
  const got = {};
  const kept = order.includes('addons') ? keptSources(profile, entry) : [];
  const of = (o) => got[o] || (o === 'addons' ? kept : []);
  const done = order.map((o, rank) => jobs[o].then((list) => (got[o] = list.map((s) => Object.assign(s, { rank })))));
  const sorted = () => withinSize(profile, order.flatMap(of)).sort(bySource);
  const merged = Promise.all(done).then(sorted);
  merged.then((list) => list.length && keepShown(profile, list)).catch(() => {});
  for (let i = 0; i < done.length; i++) {
    const early = order[i] === 'addons' && kept.some((s) => s.score === 0);
    if (i === done.length - 1 && !early) break;
    await (early ? within(done[i], OTHERS_CACHED, null) : done[i]);
    const good = order.slice(0, i + 1).flatMap(of).filter((s) => s.score === 0);
    // Pistes inconnues chez Alkodiques : les addons encore attendus peuvent faire mieux, pas l'IPTV.
    if (!good.some((s) => !s.alko || s.tracks || !order.includes('addons', i + 1))) continue;
    const all = await within(merged, early && !got.addons ? 0 : OTHERS_CACHED, null);
    if (all) return all;
    rec.more = merged;
    merged.then((x) => Object.assign(rec, { pending: false, at: Date.now(), count: x.length, list: x, promise: Promise.resolve(x) })).catch(() => {});
    return sorted();
  }
  return merged;
}

const bySource = (a, b) => a.score - b.score || a.rank - b.rank || a.order - b.order;

/** Id TMDB (et numeros de l'episode) d'un element, pour Alkodiques. */
async function alkoTitle(entry, tg) {
  const vid = tg.ids.map((x) => /^tmdb:(\d+)(?::(\d+):(\d+))?$/.exec(String(x || ''))).find((m) => m && !!m[2] === (entry.kind === 'episode'));
  if (vid) return vid.slice(1).filter((n) => n !== undefined).map(Number);
  const series = entry.kind === 'episode' ? ids.get(entry.data.seriesUuid)?.data || {} : null;
  const d = series || entry.data;
  const sid = [d.imdb, d.sid, entry.data.seriesSid].find((x) => /^tt\d+$/.test(String(x || '')));
  const known = Number(d.tmdb) || Number((/^tmdb:(\d+)$/.exec(d.sid || '') || [])[1]) || null;
  const id = known || (sid && tmdb.enabled() ? (await tmdb.resolve(series ? 'series' : 'movie', sid))?.id : null);
  return id ? [id, ...(series ? [Number(entry.data.season), Number(entry.data.episode)] : [])] : null;
}

/** Versions Alkodiques d'un film ou d'un episode (copie locale du catalogue : aucun appel reseau). */
async function alkoSources(profile, entry, tg) {
  if (!alko.active() || String(tg.ids[0]).startsWith('iptv:')) return [];
  const title = await alkoTitle(entry, tg).catch(() => null);
  if (!title) return [];
  const mode = alko.mode();
  const langs = profile.preferredLanguages || [];
  return alko.files(entry.kind, ...title).map((f, i) => {
    const audio = (f.tracks || []).filter((t) => t.type === 'audio' && t.language !== 'und').map((t) => t.language.toLowerCase());
    // Langue des pistes si elle est connue ; sinon celle du nom, et a defaut le francais : les
    // fichiers d'Alkodiques sont des versions francaises.
    const speaks = (l) => (audio.length ? audio.some((a) => languages.variants(l).includes(a)) : l === 'fr' || !!LANG[l]?.test(f.name));
    const rank = langs.findIndex(speaks);
    const url = `alko:${f.id}`;
    const height = f.tracks?.find((t) => t.type === 'video');
    const named = bucketOf(f.name);
    const src = {
      id: hash(`${entry.uuid}|${url}`),
      uuid: entry.uuid,
      url,
      alko: f.id,
      file: f.file,
      headers: null,
      name: f.name || 'Alkodiques',
      addon: 'Alkodiques',
      addonLogo: null,
      mode,
      relay: false,
      container: containerOf({ behaviorHints: { filename: f.name } }, url),
      size: f.size,
      release: releaseName({ behaviorHints: { filename: f.name } }),
      text: f.name,
      order: i - 1e6,
      score: rank === -1 ? langs.length : rank,
      bucket: named === 'unknown' && height ? bucketOfSize(height) : named,
      iptv: false,
      serverProxy: false,
      tracks: f.tracks
    };
    cache.put('src|' + src.id, src, SRC_TTL);
    return src;
  });
}

/** Versions des addons du profil. */
async function addonSources(profile, entry, tg) {
  const list = toSources(profile, entry, await stremio.streams(profile, tg.type, tg.ids));
  // Base des fichiers : seulement les addons qui ont repondu, un addon en panne n'efface rien.
  for (const from of new Set(list.map((s) => s.from).filter(Boolean))) {
    fileBase.confirm(entry.uuid, from, new Set(list.filter((s) => s.from === from).map((s) => s.file)));
  }
  return list;
}

/**
 * Recherche terminee : les versions d'addons que la fiche montre entrent dans la base du serveur. Si
 * l'une d'elles n'est pas reconnaissable, aucune : la fiche suivante serait incomplete.
 */
function keepShown(profile, list) {
  const shown = profile.versionMode === 'releases' ? topReleases(profile, list).map((x) => x.src) : foundQualities(profile, list).map((q) => pickSource(list, q.key));
  const addons = shown.filter((s) => s?.from);
  if (addons.every((s) => s.file)) for (const s of addons) fileBase.addVersion(s);
}

/** Rang de langue d'une version d'apres son texte (0 : langue preferee du profil). */
function scorer(profile) {
  const langs = (profile.preferredLanguages || []).map((l) => LANG[l]).filter(Boolean);
  return (text) => {
    const i = langs.findIndex((re) => re.test(text));
    return i === -1 ? langs.length : i;
  };
}

/** Id d'une version d'addon reconnue : le meme quand son lien change. Par profil : chacun a ses liens. */
const versionId = (profile, uuid, from, file) => hash(`${uuid}|${profile.id}|${from}|${file}`);

/**
 * Versions des addons du profil deja montrees par le serveur (fileBase), sans interroger personne. Elles
 * n'ont pas de lien (found) : l'addon, interroge en meme temps, le redonne avant la lecture.
 */
function keptSources(profile, entry) {
  const addons = new Map(stremio.enabledAddons(profile).map((a) => [fileBase.addonKey(a), a]));
  const score = scorer(profile);
  return fileBase.versions(entry.uuid).filter((v) => addons.has(v.addon)).map((v) => {
    const a = addons.get(v.addon);
    return {
      ...v.data,
      id: versionId(profile, entry.uuid, v.addon, v.file),
      uuid: entry.uuid,
      url: `found:${v.file}`,
      headers: null,
      found: true,
      file: v.file,
      from: v.addon,
      addon: stremio.nameOf(a),
      addonLogo: a.manifest.logo || null,
      mode: a.mode,
      relay: false,
      score: score(v.data.text || ''),
      rank: config.get().settings.sourceOrder.indexOf('addons'),
      iptv: false,
      serverProxy: false
    };
  });
}

/** Versions des sources IPTV du profil. Dans d'autres langues : seulement s'il n'y a rien de mieux. */
async function iptvSources(profile, entry, tg) {
  const vod = require('../iptv/vod');
  const title = await alkoTitle(entry, tg).catch(() => null);
  const list = toSources(profile, entry, await vod.search(profile, entry, title?.[0]));
  const best = Math.min(...list.map((s) => s.score));
  return list.filter((s) => s.score === best);
}

/** Versions au format de stremio.streams -> sources de Stremfin, memorisees pour la route /stream. */
function toSources(profile, entry, raw) {
  const uuid = entry.uuid;
  const score = scorer(profile);
  const list = [];
  const seen = new Set();
  const named = new Set();
  raw.forEach(({ from, addon, addonLogo, mode, stream, iptv, vodSource, serverProxy }, order) => {
    const p = !isNotice(stream) && playable(stream, iptv);
    if (!p || seen.has(p.url)) return;
    seen.add(p.url);
    // IPTV : une source par profil, chacun tient sa propre connexion chez le fournisseur.
    // Fichier d'addon reconnaissable : id stable, meme quand l'addon change de lien.
    const file = from && !p.relay ? fileBase.fileKey(uuid, stream) : null;
    const stable = file && versionId(profile, uuid, from, file);
    const id = stable && !named.has(stable) ? stable : hash(`${uuid}|${p.url}${iptv ? `|${profile.id}` : ''}`);
    named.add(id);
    const text = textOf(stream);
    // Fichier IPTV deja lu : sa vraie taille d'image (les noms la donnent rarement).
    const read = iptv ? cache.peek(iptvProbeKey(p.url))?.v?.streams.find((s) => s.Type === 'Video') : null;
    const src = {
      id,
      uuid: entry.uuid,
      url: p.url,
      file,
      from,
      headers: p.headers,
      name: displayName(addon, stream),
      // Addon d'origine (panneau "Lecture en cours").
      addon,
      addonLogo,
      // Mode de connexion de l'addon sur ce profil (lecture a la source, IP du serveur ou proxy externe).
      mode,
      relay: !!p.relay,
      container: containerOf(stream, p.url),
      size: sizeOf(stream),
      release: releaseName(stream),
      text,
      order,
      score: score(text),
      bucket: read ? bucketOfSize({ width: read.Width, height: read.Height }) : bucketOf(text),
      // Film ou episode d'une source IPTV (bibliotheque VOD ou recherche).
      iptv: !!iptv,
      vodSource: vodSource || undefined,
      vodProfile: iptv ? profile.id : undefined,
      // Source IPTV qui refuse l'IP du serveur : ce que le serveur lit passe par le proxy.
      serverProxy: !!serverProxy
    };
    cache.put('src|' + id, src, SRC_TTL);
    list.push(src);
  });
  return list;
}

/**
 * Sources qui respectent la taille maximale de leur qualite (reglage du profil, en Go). Taille ou
 * qualite inconnue : gardee. Si toutes depassent, la plus petite reste proposee : le titre se lit.
 */
function withinSize(profile, list) {
  const max = profile.maxSizes || {};
  // Au dixieme de Go, comme la taille affichee : "40,0 Go" passe avec un maximum de 40.
  const kept = list.filter((s) => !(max[s.bucket] && s.size && Math.round(s.size / 1e8) / 10 > max[s.bucket]));
  if (kept.length || !list.length) return kept;
  return [list.reduce((a, b) => (b.size < a.size ? b : a))];
}

async function subtitlesFor(profile, uuid) {
  const tg = await target(ids.get(uuid));
  if (!tg) return [];
  // Langues prioritaires, anglais, et la langue de sous-titres choisie (reglages de l'app).
  const chosen = profile.playback?.subtitleLanguage;
  const wanted = new Set((profile.preferredLanguages || []).concat('en', chosen ? [chosen] : []).flatMap((l) => languages.variants(l)));
  const subs = await stremio.subtitles(profile, tg.type, tg.ids);
  // Langues du profil d'abord, dans son ordre de preference.
  const rank = (lang) => {
    const i = (profile.preferredLanguages || []).findIndex((l) => (SUB_LANG[l] || [l]).includes(String(lang || '').toLowerCase()));
    return i === -1 ? 99 : i;
  };
  return subs
    .filter(({ sub }) => sub?.url && (!sub.lang || wanted.has(String(sub.lang).toLowerCase())))
    .sort((a, b) => rank(a.sub.lang) - rank(b.sub.lang))
    .slice(0, 30);
}

// ---- Qualites -----------------------------------------------------------------
// Mode "qualites" : l'app propose une "version" par qualite trouvee par les addons (4K, 1080p,
// 720p, SD), chacune lance la meilleure source de cette qualite.
// Mode "releases" : jusqu'a 5 releases par qualite, chacune etant une "version" a part.

const QUALITIES = [
  { key: '2160', name: '4K' },
  { key: '1080', name: '1080p' },
  { key: '720', name: '720p' },
  { key: '480', name: 'SD' }
];
const QUALITY_NAME = { 2160: '4K', 1080: '1080p', 720: '720p', 480: 'SD', unknown: '?' };
const FALLBACK = {
  2160: ['2160', '1080', '720', '480', 'unknown'],
  1080: ['1080', '720', '2160', '480', 'unknown'],
  720: ['720', '1080', '480', '2160', 'unknown'],
  480: ['480', '720', '1080', '2160', 'unknown']
};

/** Qualite d'apres la taille de l'image (film large : 1920x800 reste du 1080p). */
const bucketOfSize = ({ width = 0, height = 0 }) => (width > 2000 || height > 1200 ? '2160' : width > 1300 || height > 800 ? '1080' : width > 900 || height > 600 ? '720' : width || height ? '480' : 'unknown');

function bucketOf(text) {
  const h = guessStreams(text)[0].Height;
  if (!h) return 'unknown';
  if (h >= 1440) return '2160';
  if (h >= 1080) return '1080';
  if (h >= 720) return '720';
  return '480';
}

/**
 * Id d'une "version". Il est enregistre comme un element a part entiere : le client web
 * demande /Items/{id de la version} avant de lancer la lecture.
 */
function qualityId(itemUuid, q) {
  return ids.register(`quality|${itemUuid}|${q}`, 'quality', { itemUuid, q });
}

/** Id d'une release precise (mode "releases") : meme principe, avec la source visee. */
function releaseId(itemUuid, q, src) {
  return ids.register(`quality|${itemUuid}|${q}|${src.id}`, 'quality', { itemUuid, q, src: src.id });
}

/** Source visee par une "version" de type release, ou null. */
function releaseOf(itemUuid, mediaSourceId) {
  const e = ids.get(mediaSourceId);
  return e?.kind === 'quality' && e.data.itemUuid === itemUuid ? e.data.src || null : null;
}

/** Qualite demandee par l'app via l'id de "version", ou null. */
function qualityOf(itemUuid, mediaSourceId) {
  const e = ids.get(mediaSourceId);
  return e?.kind === 'quality' && e.data.itemUuid === itemUuid ? e.data.q : null;
}

/** Une "version" designe son film/episode : on remonte a celui-ci. */
function unwrap(id) {
  const e = ids.get(id);
  return e?.kind === 'quality' ? { entry: ids.get(e.data.itemUuid), q: e.data.q } : { entry: e, q: null };
}

/**
 * Meilleure source pour une qualite. Les langues preferees passent avant la qualite :
 * une VF en 1080p est preferee a une VO en 4K.
 */
/**
 * Source d'une qualite : la mieux classee, en descendant puis en montant de qualite. prefer
 * (facultatif) : parmi les sources a egalite, celles que l'app lit telles quelles d'abord.
 */
function pickSource(sources, q, prefer) {
  if (!sources.length) return null;
  const best = Math.min(...sources.map((s) => s.score));
  const pool = sources.filter((s) => s.score === best);
  // Version IPTV sans qualite dans son nom (de la HD d'habitude, la 4K est toujours indiquee) : prise
  // quand l'IPTV passe avant toutes les autres origines, sauf si une vraie 4K est demandee et existe.
  const top = pool.find((s) => s.iptv && s.bucket === 'unknown' && (q !== '2160' || !pool.some((o) => o.bucket === '2160')) && !pool.some((o) => !o.iptv && o.rank <= s.rank));
  if (top && !pool.some((s) => s.iptv && s.bucket === String(q))) return top;
  for (const b of FALLBACK[q] || FALLBACK[1080]) {
    const inBucket = pool.filter((s) => s.bucket === b);
    const hit = (prefer && inBucket.find(prefer)) || inBucket[0];
    if (hit) return hit;
  }
  return pool[0];
}

function defaultQuality(profile) {
  return FALLBACK[profile.defaultQuality] ? profile.defaultQuality : '1080';
}

const RELEASES_PER_QUALITY = 5;
// Une fiche n'attend pas les addons plus longtemps : au-dela, elle affiche les qualites
// (la recherche continue et sert a la prochaine ouverture, les reponses etant en cache).
const RELEASES_WAIT = 8000;

/** Qualites dans l'ordre d'affichage (qualite par defaut du profil en premier). */
function orderedQualities(profile) {
  const def = defaultQuality(profile);
  return [...QUALITIES].sort((a, b) => (a.key === def ? -1 : b.key === def ? 1 : 0));
}

// Une fiche en mode "qualites" attend les addons au plus 4 s pour savoir lesquelles proposer.
const QUALITY_WAIT = 4000;

// Selecteur de version quand aucun addon ne fournit la video (langue des libelles du serveur).
// Deux lignes : les apps n'affichent le selecteur qu'a partir de deux versions.
const NO_SOURCE = {
  fr: ['😕 Aucune source disponible', '🔄 Réessaie un peu plus tard'],
  en: ['😕 No source available', '🔄 Try again a bit later'],
  es: ['😕 Ninguna fuente disponible', '🔄 Vuelve a intentarlo más tarde'],
  de: ['😕 Keine Quelle verfügbar', '🔄 Versuche es etwas später erneut'],
  it: ['😕 Nessuna fonte disponibile', '🔄 Riprova un po’ più tardi']
};
function noSource(itemUuid, profile) {
  const lines = NO_SOURCE[config.get().settings.language] || NO_SOURCE.fr;
  // Ids de l'element : si des sources apparaissent entre-temps, la lecture les trouve.
  return lines.map((name, i) => ({ ...placeholderSource(itemUuid), Id: i ? qualityId(itemUuid, defaultQuality(profile)) : itemUuid, Name: name }));
}

/** Film ou episode d'une bibliotheque IPTV (id iptv:...) : une seule version, pas de 4K/1080p/720p. */
function isIptvItem(itemUuid) {
  const e = ids.get(itemUuid);
  return /^iptv:/.test(String(e?.data?.sid || e?.data?.seriesSid || ''));
}
function iptvSource(itemUuid, src) {
  return { ...placeholderSource(itemUuid), Id: src ? src.id : itemUuid, Name: src ? `IPTV · ${src.addon}` : 'IPTV', Container: src?.container || 'mkv' };
}

/**
 * Qualites a proposer d'apres les sources trouvees (qualite par defaut du profil en premier).
 * Sources pas encore connues : toutes. Sources sans qualite reconnue : une seule version "Auto".
 */
function foundQualities(profile, sources) {
  const all = orderedQualities(profile);
  if (!sources) return all;
  const buckets = new Set(sources.map((s) => s.bucket));
  const found = all.filter((q) => buckets.has(q.key));
  // Seulement de la 4K, et une version IPTV sans qualite connue : proposee aussi.
  if (found.length === 1 && found[0].key === '2160' && sources.some((s) => s.iptv && s.bucket === 'unknown')) found.push({ key: '1080', name: 'Auto' });
  return found.length ? found : [{ key: defaultQuality(profile), name: 'Auto' }];
}

/**
 * Versions affichees sur la fiche : une par qualite trouvee par les addons. sources : liste
 * deja obtenue, sinon celle de la derniere recherche si elle est encore fraiche.
 */
function qualitySources(profile, itemUuid, sources) {
  if (isIptvItem(itemUuid)) return [iptvSource(itemUuid)];
  if (knownEmpty(profile, itemUuid)) return noSource(itemUuid, profile);
  const list = sources || knownSources(profile, itemUuid);
  return foundQualities(profile, list).map((q) => ({ ...placeholderSource(itemUuid), Id: qualityId(itemUuid, q.key), Name: q.name }));
}

/**
 * Les 5 meilleures releases de chaque qualite (langues preferees, puis ordre des addons).
 * Un meme fichier propose par plusieurs addons n'apparait qu'une fois.
 */
function topReleases(profile, sources) {
  const seen = new Set();
  const unique = sources.filter((s) => {
    if (!s.release) return true;
    const key = `${s.release.toLowerCase()}|${sizeLabel(s.size)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // Versions IPTV sans qualite connue : avec la qualite par defaut (hors 4K, toujours indiquee).
  const def = defaultQuality(profile);
  const usual = def === '2160' ? '1080' : def;
  return orderedQualities(profile).flatMap((q) => {
    const list = unique.filter((s) => s.bucket === q.key || (s.iptv && s.bucket === 'unknown' && q.key === usual));
    // Deux versions IPTV au moins gardent leur place, meme quand l'IPTV est cherchee en dernier.
    const kept = new Set(list.slice(0, RELEASES_PER_QUALITY).concat(list.filter((s) => s.iptv).slice(0, 2)));
    return list.filter((s) => kept.has(s)).map((src) => ({ q: q.key, src }));
  });
}

/**
 * Versions d'une fiche selon le profil : les qualites trouvees, ou les releases trouvees par les
 * addons (mode "releases"). Sans release a temps, on revient aux qualites.
 */
async function versionSources(profile, itemUuid, maxWait = Infinity) {
  const releases = profile.versionMode === 'releases';
  // null = addons trop lents (la recherche continue en arriere-plan). maxWait : temps qui reste a
  // l'appelant (fiche Plex, que les apps abandonnent au bout de 10 s).
  const wait = Math.max(0, Math.min(releases ? RELEASES_WAIT : QUALITY_WAIT, maxWait));
  const timeout = new Promise((r) => setTimeout(() => r(null), wait));
  const sources = await Promise.race([sourcesFor(profile, itemUuid).catch(() => null), timeout]);
  if (sources && !sources.length) return noSource(itemUuid, profile);
  // Seulement des versions IPTV : elles-memes, sans palier de qualite (rarement annoncee), dans
  // l'ordre de qualite du profil. Qualite inconnue : HD d'habitude, la 4K est toujours indiquee.
  // Ids : l'element lui-meme pour une seule version, sinon une "release" enregistree (le client
  // web ouvre chaque version comme un element : un id inconnu = 404 et lecture impossible).
  if (sources && sources.every((s) => s.iptv)) {
    if (sources.length === 1) return [{ ...iptvSource(itemUuid, sources[0]), Id: itemUuid }];
    const order = orderedQualities(profile).map((q) => q.key);
    const place = (s) => order.indexOf(s.bucket === 'unknown' ? '1080' : s.bucket) + 1 || 9;
    const name = (s) => versionLabel(s.bucket === 'unknown' ? null : QUALITY_NAME[s.bucket], s);
    return [...sources]
      .sort((a, b) => a.score - b.score || place(a) - place(b))
      .map((s) => ({ ...iptvSource(itemUuid, s), Id: releaseId(itemUuid, s.bucket, s), Name: name(s) }));
  }
  if (!releases) return qualitySources(profile, itemUuid, sources);
  const top = sources ? topReleases(profile, sources) : [];
  if (!top.length) return qualitySources(profile, itemUuid, sources);
  return top.map(({ q, src }) => ({
    ...placeholderSource(itemUuid),
    Id: releaseId(itemUuid, q, src),
    Name: versionLabel(src.iptv && src.bucket === 'unknown' ? null : QUALITY_NAME[q], src),
    Container: src.container,
    Size: src.size
  }));
}

// ---- Pistes reelles du fichier -------------------------------------------------
// Les apps ne proposent que les pistes annoncees par le serveur : on lit l'en-tete du fichier
// (Matroska) pour annoncer toutes ses pistes audio et ses sous-titres integres.

// Codes de langue ISO 639-2 "bibliographiques" (Matroska) -> code a 2 lettres.
const LANG2 = { fre: 'fr', fra: 'fr', eng: 'en', spa: 'es', ger: 'de', deu: 'de', ita: 'it', por: 'pt', dut: 'nl', nld: 'nl', jpn: 'ja', chi: 'zh', zho: 'zh', kor: 'ko', rus: 'ru', ara: 'ar', pol: 'pl', swe: 'sv', dan: 'da', nor: 'no', fin: 'fi', tur: 'tr', gre: 'el', ell: 'el', heb: 'he', hin: 'hi', cze: 'cs', ces: 'cs', hun: 'hu', rum: 'ro', ron: 'ro', ukr: 'uk', tha: 'th', vie: 'vi', ind: 'id', may: 'ms', msa: 'ms', per: 'fa', fas: 'fa', cat: 'ca', bul: 'bg', hrv: 'hr', srp: 'sr', slo: 'sk', slk: 'sk', slv: 'sl', ice: 'is', isl: 'is', est: 'et', lav: 'lv', lit: 'lt', baq: 'eu', eus: 'eu', glg: 'gl', wel: 'cy', cym: 'cy' };
const CODEC = {
  'V_MPEGH/ISO/HEVC': 'hevc', 'V_MPEG4/ISO/AVC': 'h264', V_AV1: 'av1', V_VP9: 'vp9', V_VP8: 'vp8', 'V_MPEG2': 'mpeg2video',
  A_AAC: 'aac', A_AC3: 'ac3', A_EAC3: 'eac3', A_DTS: 'dts', A_TRUEHD: 'truehd', A_OPUS: 'opus', A_FLAC: 'flac', A_VORBIS: 'vorbis', 'A_MPEG/L3': 'mp3', 'A_PCM/INT/LIT': 'pcm_s16le',
  'S_TEXT/UTF8': 'subrip', 'S_TEXT/ASS': 'ass', 'S_TEXT/SSA': 'ssa', 'S_TEXT/WEBVTT': 'webvtt', 'S_HDMV/PGS': 'PGSSUB', S_VOBSUB: 'dvdsub', 'S_DVBSUB': 'dvbsub'
};
const TEXT_SUBS = new Set(['subrip', 'ass', 'ssa', 'webvtt']);

function codecOf(codecId) {
  const id = String(codecId || '');
  return CODEC[id] || CODEC[Object.keys(CODEC).find((k) => id.startsWith(k + '/'))] || id.replace(/^[VAS]_/, '').toLowerCase();
}

/** Nom de la langue dans la langue des libelles du serveur ("Français", "Anglais"...). */
function langName(code) {
  const c = String(code || '').toLowerCase();
  if (!c || c === 'und' || c === 'zxx') return null;
  const two = LANG2[c] || c.split('-')[0];
  try {
    const name = new Intl.DisplayNames([config.get().settings.language || 'fr'], { type: 'language' }).of(two);
    return name && name !== two ? name[0].toUpperCase() + name.slice(1) : c;
  } catch {
    return c;
  }
}

/**
 * Pistes et chapitres d'un fichier deja lu ({ tracks, chapters }), ou null : base du serveur, sinon
 * cache (fichier sans identite, ou lu avant que la base existe : il y entre alors).
 */
function infoOf(src) {
  const known = fileBase.get(src.file);
  if (known) return known;
  if (src.found) return null;
  const old = cache.peek('probe|' + hash(src.url))?.v;
  if (!old?.tracks) return null;
  if (src.file) fileBase.put(src.file, old.tracks, old.chapters);
  return old;
}

/** Pistes du fichier d'une source (gardees, avec ses chapitres), ou null si illisibles. */
async function tracksOf(src) {
  // Alkodiques : pistes du catalogue, sans ouvrir le fichier. Absentes : lues dans le fichier.
  if (src.tracks) return src.tracks;
  // IPTV : lues par iptvProbe, au lancement seulement (les connexions du compte sont comptees).
  if (src.iptv) return null;
  if (!['mkv', 'webm'].includes(src.container) || src.relay) return null;
  // Des pistes lues restent valables ; un echec, seulement jusqu'a son expiration (peek l'ignore).
  const known = infoOf(src);
  if (known) return known.tracks;
  const key = 'probe|' + hash(src.url);
  if (src.found || cache.peek(key)?.exp > Date.now()) return null;
  const settings = config.get().settings;
  const mode = src.mode || settings.addonMode;
  let tracks = null;
  let chapters = [];
  const t0 = Date.now();
  const opts = { headers: src.headers || undefined, upstream: mode === 'proxy' || src.serverProxy ? settings.upstream : undefined, lang: settings.language || 'fr' };
  // Un lien de debrideur peut repondre 404 / 5xx le temps de preparer le fichier : 2e essai 2 s apres.
  for (let attempt = 1; attempt <= 2 && !tracks; attempt++) {
    try {
      ({ tracks, chapters } = await require('../probe').mkvInfo(await realUrl(src), opts));
      linkOk(src.url);
    } catch (e) {
      const retry = attempt === 1 && /reponse (404|5\d\d)/.test(e.message);
      log(`[probe] ${hostOf(src.url)} : ${e.message}${retry ? ', nouvel essai' : ''}`);
      if (!retry) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (tracks) log(`[probe] ${tracks.filter((t) => t.type === 'audio').length} audio, ${tracks.filter((t) => t.type === 'subtitle').length} sous-titre(s)${chapters.length ? `, ${chapters.length} chapitre(s)` : ''} en ${Date.now() - t0} ms`);
  else log(`[probe] ${hostOf(src.url)} : pistes non trouvees (${Date.now() - t0} ms)`);
  // Echec (lien pas encore pret...) : nouvel essai a la lecture suivante.
  if (!fileBase.put(src.file, tracks, chapters)) cache.put(key, { tracks, chapters: chapters || [] }, tracks ? 24 * 3600e3 : 60e3);
  return tracks;
}

const TRIED_TTL = 7 * 864e5;

/**
 * Travail de fond : lit les pistes qui manquent au catalogue Alkodiques pour les versions que la fiche
 * d'un titre proposerait. Seulement Alkodiques : ses fichiers sont prets chez AllDebrid, alors qu'un
 * lien d'addon peut y lancer un telechargement. next() : attente et permission avant chaque fichier.
 */
async function completeAlko(profile, uuid, next) {
  const entry = ids.get(uuid);
  const tg = await target(entry);
  if (!tg || String(tg.ids[0]).startsWith('iptv:')) return;
  const title = await alkoTitle(entry, tg).catch(() => null);
  if (!title || !alko.files(entry.kind, ...title).some((f) => !f.tracks)) return;
  const list = withinSize(profile, await alkoSources(profile, entry, tg)).sort((a, b) => a.score - b.score || a.order - b.order);
  const shown = new Set(foundQualities(profile, list).map((q) => pickSource(list, q.key)).filter(Boolean));
  for (const src of shown) {
    const tried = 'tried|' + src.file;
    if (src.tracks || infoOf(src) || cache.peek(tried)?.exp > Date.now()) continue;
    if (!(await next())) return;
    // Illisible (pas un MKV, fichier retire) : pas avant une semaine. AllDebrid en panne : plus tard.
    const tracks = await tracksOf(src);
    if (!tracks && alko.calm()) cache.put(tried, 1, TRIED_TTL);
    next.done(!!tracks);
  }
}

// Au lancement : liens qui refusent leur fichier (404, 5xx : addon ou debrideur en panne) et liens
// verifies recemment. Avec "lu a la source", l'app est redirigee vers le lien : Stremfin ne verrait
// pas l'echec.
const deadLinks = new Map();
const goodLinks = new Map();
const DEAD_TTL = 5 * 60e3;
const GOOD_TTL = 10 * 60e3;
const LINK_TRIES = 4;
const isDead = (src) => (src.alko && alko.down()) || Date.now() - (deadLinks.get(src.url) || 0) < DEAD_TTL;

/** Adresse a ouvrir : celle de la source, ou le lien AllDebrid d'un fichier Alkodiques. */
const realUrl = async (src) => (src.alko ? alko.link(src.alko) : src.url);

function linkOk(url) {
  deadLinks.delete(url);
  goodLinks.delete(url);
  goodLinks.set(url, Date.now());
  for (const m of [goodLinks, deadLinks]) if (m.size > 2000) m.delete(m.keys().next().value);
}

/** Le lien donne-t-il toujours son fichier ? (un octet demande ; faux seulement s'il est refuse) */
async function linkAlive(src) {
  if (src.relay || src.iptv || src.iptvKey || Date.now() - (goodLinks.get(src.url) || 0) < GOOD_TTL) return true;
  const settings = config.get().settings;
  const mode = src.mode || settings.addonMode;
  let url;
  try {
    url = await realUrl(src);
  } catch {
    // Alkodiques : pas de lien (fichier retire, AllDebrid ou StreamFusion en panne).
    deadLinks.set(src.url, Date.now());
    return false;
  }
  try {
    const { res } = await request(url, {
      upstream: mode === 'proxy' || src.serverProxy ? settings.upstream : undefined,
      timeout: 8000,
      headers: { ...(src.headers || {}), range: 'bytes=0-0', 'user-agent': src.headers?.['user-agent'] || 'Mozilla/5.0', accept: '*/*' }
    });
    res.on('error', () => {});
    res.destroy();
    if (res.statusCode === 404 || res.statusCode === 410 || res.statusCode >= 500) {
      if (src.alko) alko.forget(src.alko);
      deadLinks.set(src.url, Date.now());
      log(`[play] ${hostOf(src.url)} : lien refusé (réponse ${res.statusCode})`);
      return false;
    }
    linkOk(src.url);
  } catch {
    // Pas de reponse claire : l'app essaiera elle-meme.
  }
  return true;
}

/**
 * Lancement : la source choisie ou, si son lien est refuse, la suivante de la meme qualite (un autre
 * addon d'abord : c'est souvent tout l'addon qui est en panne). prefer : ce que l'appareil lit tel
 * quel d'abord. IPTV : jamais d'autre fichier (une seule connexion permise en general).
 * Alkodiques en panne : les addons prennent le relais, meme s'ils n'avaient pas encore repondu (more).
 */
async function aliveOf(src, sources, prefer, more) {
  if (src.iptv) return src;
  const spares = sources.filter((s) => s !== src && !s.iptv && !s.found && s.bucket === src.bucket && s.score <= src.score);
  const left = [src, ...(prefer ? [...spares.filter(prefer), ...spares.filter((s) => !prefer(s))] : spares)];
  let failed = null;
  for (let i = 0; i < LINK_TRIES; i++) {
    const next = left.find((s) => !isDead(s) && s.addon !== failed) || left.find((s) => !isDead(s));
    if (!next) break;
    if (await linkAlive(next)) {
      if (next !== src) log(`[play] ${srcLabel(src)} ne répond pas : ${srcLabel(next)} à la place`);
      return next;
    }
    failed = next.addon;
  }
  if (more) {
    const others = (await more().catch(() => [])).filter((s) => !(src.alko && s.alko) && !s.iptv && !isDead(s));
    const next = pickSource(others, src.bucket, prefer);
    if (next) {
      log(`[play] ${srcLabel(src)} ne répond pas : ${srcLabel(next)} à la place`);
      return aliveOf(next, others, prefer);
    }
    const tv = (await more().catch(() => [])).find((s) => s.iptv && s.score <= src.score);
    if (tv) {
      log(`[play] ${srcLabel(src)} ne répond pas : ${srcLabel(tv)} à la place`);
      return tv;
    }
  }
  return src;
}

// ---- Chapitres du fichier ------------------------------------------------------
// Lus avec les pistes (en-tete Matroska). Ils dependent du fichier : un film ou un episode garde
// ceux de la derniere version lue (7 jours), sinon ceux de la version par defaut si son fichier a
// deja ete lu. Aucun fichier n'est lu exprès pour les chapitres (un lien de debrideur peut lancer
// un telechargement chez le debrideur) : ils apparaissent apres la premiere lecture.

const CHAP_TTL = 7 * 864e5;

function chaptersOfSource(src) {
  return src ? infoOf(src)?.chapters || null : null;
}

/**
 * Alkodiques : pistes connues par le catalogue, mais pas les chapitres. Lus dans l'en-tete du fichier
 * une fois la lecture lancee, sans la faire attendre.
 */
function readChapters(uuid, src) {
  if (!src.alko || !src.tracks || !['mkv', 'webm'].includes(src.container) || infoOf(src) || cache.peek('probe|' + hash(src.url))) return;
  tracksOf({ ...src, tracks: null })
    .then(() => keepChapters(uuid, src))
    .catch(() => {});
}

/** Retient les chapitres du fichier lu pour l'element (apres tracksOf). */
function keepChapters(uuid, src) {
  const ch = chaptersOfSource(src);
  if (ch) cache.put('chap|' + uuid, ch, CHAP_TTL);
}

/**
 * Chapitres connus d'un film ou episode : [{ start, end, name }] en secondes ([] si aucun).
 * Sans attendre les addons plus de maxWait (sources deja en cache en general).
 */
async function fileChapters(profile, itemId, maxWait = 300) {
  const uuid = unwrap(itemId).entry?.uuid || ids.norm(itemId);
  const hit = cache.peek('chap|' + uuid);
  if (hit) return hit.v;
  if (!profile) return [];
  const timeout = maxWait && new Promise((r) => setTimeout(() => r(null), maxWait));
  const sources = maxWait ? await Promise.race([sourcesFor(profile, uuid).catch(() => null), timeout]) : knownSources(profile, uuid);
  const src = sources && pickSource(sources.filter((s) => !s.iptv), defaultQuality(profile));
  return chaptersOfSource(src) || [];
}

/** Noms des chapitres sans titre : "Chapitre 3" (langue des libelles du serveur). */
const CHAPTER = { fr: 'Chapitre', en: 'Chapter', es: 'Capítulo', de: 'Kapitel', it: 'Capitolo' };
function chapterName(c, i) {
  return c.name || `${CHAPTER[config.get().settings.language] || CHAPTER.en} ${i + 1}`;
}

/** Chapitres au format Jellyfin (ChapterInfo, sans image). */
async function jellyfinChapters(profile, itemId, maxWait) {
  const ch = await fileChapters(profile, itemId, maxWait);
  return ch.map((c, i) => ({ StartPositionTicks: Math.round(c.start * 1e7), Name: chapterName(c, i), ImageDateModified: '0001-01-01T00:00:00.0000000Z' }));
}

// ---- Films, episodes et replay IPTV : analyse ffprobe ------------------------------------------------
// Leurs fichiers sont souvent du MPEG-TS, du MP4 ou un MKV avec du son AC3 / MP2 : sans les vraies
// pistes, le client web tente de les lire tels quels et echoue. ffprobe lit le flux de Stremfin
// (memes en-tetes et meme proxy que la lecture) ; resultat garde 7 jours.

const FORMAT_CONTAINER = [
  [/matroska|webm/, 'mkv'],
  [/mp4|mov/, 'mp4'],
  [/mpegts/, 'ts'],
  [/avi/, 'avi'],
  [/flv/, 'flv']
];

const iptvProbeKey = (url) => 'iptvprobe2|' + hash(url);

/** known : seulement si le fichier a deja ete lu. undefined : pas lu ; null : illisible. */
async function iptvProbe(itemUuid, src, msid, token, known) {
  const key = iptvProbeKey(src.url);
  const hit = cache.peek(key);
  if (hit && (hit.v || hit.exp > Date.now())) return hit.v;
  if (known) return undefined;
  const st = require('../transcode/ffmpeg').status();
  if (!st.probe) return undefined;
  const livetv = require('./livetv');
  const input = `http://127.0.0.1:${Number(process.env.PORT) || 8096}/Videos/${itemUuid}/stream?static=true&mediaSourceId=${encodeURIComponent(msid)}&api_key=${encodeURIComponent(token)}&relay=1`;
  const t0 = Date.now();
  const out = await livetv.run(st.probe, ['-v', 'error', '-analyzeduration', '5000000', '-probesize', '5000000', '-show_streams', '-show_format', '-of', 'json', input], 25000);
  let parsed = null;
  try {
    parsed = out && JSON.parse(out);
  } catch {}
  const streams = src.iptvKey ? livetv.streamsOf(parsed) : vodStreams(parsed, src);
  if (!streams.length) {
    log(`[probe] IPTV ${hostOf(src.url)} : analyse impossible (${Date.now() - t0} ms)`);
    cache.put(key, null, 60e3);
    return null;
  }
  const format = String(parsed.format?.format_name || '');
  const v = {
    streams,
    container: (FORMAT_CONTAINER.find(([re]) => re.test(format)) || [])[1] || src.container,
    duration: Number(parsed.format?.duration) || 0
  };
  log(`[probe] IPTV ${v.container} : ${streams.map((s) => (s.Type === 'Video' ? `${s.Codec} ${s.Width}x${s.Height}` : `${s.Codec} ${s.Channels}ch`)).join(', ')} (${Date.now() - t0} ms)`);
  cache.put(key, v, 7 * 864e5);
  return v;
}

/** Pistes d'un film ou episode IPTV : comme celles des autres fichiers (langues, sous-titres), avec le HDR reel. */
function vodStreams(parsed, src) {
  const tracks = alko.tracksOf(parsed);
  if (!tracks) return require('./livetv').streamsOf(parsed);
  const real = (parsed.streams || []).find((s) => s.codec_type === 'video' && s.color_transfer);
  const range = real?.color_transfer === 'smpte2084' ? 'HDR10' : real?.color_transfer === 'arib-std-b67' ? 'HLG' : null;
  return fileStreams(tracks, src.text).map((s) => (s.Type === 'Video' && range && s.VideoRange === 'SDR' ? { ...s, VideoRange: 'HDR', VideoRangeType: range } : s));
}

/** Source IPTV avec son vrai conteneur et ses vraies pistes (opts de mediaSource). */
async function withIptvProbe(itemUuid, src, msid, token, opts) {
  if (!src.iptv && !src.iptvKey) return { src, opts };
  const p = await iptvProbe(itemUuid, src, msid, token, opts.known).catch(() => undefined);
  if (!p) return { src, opts, dead: p === null };
  return { src: { ...src, container: p.container }, opts: { ...opts, streams: p.streams, duration: p.duration } };
}

/** Pistes du fichier au format Jellyfin (Index = ordre dans le fichier, comme ffprobe). */
function fileStreams(tracks, text) {
  const guess = guessStreams(text);
  return tracks.map((t, i) => {
    const index = t.index ?? i;
    const codec = codecOf(t.codecId);
    const lang = t.language && t.language !== 'und' ? t.language : undefined;
    const name = langName(t.languageIetf || t.language);
    const common = {
      Codec: codec,
      Language: lang,
      Title: t.name || undefined,
      Index: index,
      IsDefault: !!t.default,
      IsForced: !!t.forced,
      IsHearingImpaired: !!t.hearingImpaired,
      IsInterlaced: false,
      IsExternal: false,
      Level: 0
    };
    if (t.type === 'video') {
      // Plage dynamique (HDR, Dolby Vision) : deduite du nom de la release.
      return { ...guess[0], ...common, Type: 'Video', Width: t.width || guess[0].Width, Height: t.height || guess[0].Height, IsAVC: codec === 'h264' };
    }
    if (t.type === 'audio') {
      const ch = t.channels || 2;
      const layout = ch >= 8 ? '7.1' : ch >= 6 ? '5.1' : ch === 1 ? 'mono' : 'stereo';
      const detail = t.name || `${codec.toUpperCase()} ${layout}`;
      return { ...common, Type: 'Audio', Channels: ch, ChannelLayout: layout, IsTextSubtitleStream: false, SupportsExternalStream: false, DisplayTitle: name ? `${name} · ${detail}` : detail };
    }
    const forced = t.forced ? ' (forcé)' : '';
    const detail = t.name || codec.toUpperCase();
    return {
      ...common,
      Type: 'Subtitle',
      IsTextSubtitleStream: TEXT_SUBS.has(codec),
      SupportsExternalStream: false,
      DeliveryMethod: 'Embed',
      DisplayTitle: `${name || '?'}${forced} · ${detail}`
    };
  });
}

const playbackPrefs = (profile) => ({ ...config.PLAYBACK, ...(profile?.playback || {}) });
const sameLang = (stream, code) => !!code && languages.variants(code).includes(String(stream.Language || '').toLowerCase());

/**
 * Piste audio par defaut : celle marquee "par defaut" dans le fichier si le profil le demande,
 * sinon la langue audio choisie (reglages de l'app ou de Stremfin), puis les langues prioritaires.
 */
function defaultAudio(streams, profile) {
  const audio = streams.filter((s) => s.Type === 'Audio');
  const pb = playbackPrefs(profile);
  if (pb.playDefaultAudioTrack) return audio.find((s) => s.IsDefault) || audio[0];
  for (const l of [pb.audioLanguage, ...(profile?.preferredLanguages || [])].filter(Boolean)) {
    const hit = audio.find((s) => sameLang(s, l));
    if (hit) return hit;
  }
  return audio.find((s) => s.IsDefault) || audio[0];
}

/**
 * Sous-titres actives au lancement, selon le mode choisi (memes regles que Jellyfin) :
 * Default = pistes "forcees" ou "par defaut" du fichier ; Always = toujours dans la langue choisie ;
 * OnlyForced = seulement les "forcees" ; Smart = si l'audio n'est pas dans la langue choisie ;
 * None = jamais. Langue des sous-titres : celle choisie, sinon la premiere langue prioritaire.
 */
function defaultSubtitle(streams, profile, audio) {
  const pb = playbackPrefs(profile);
  if (pb.subtitleMode === 'None') return null;
  const subs = streams.filter((s) => s.Type === 'Subtitle');
  const lang = pb.subtitleLanguage || (profile?.preferredLanguages || [])[0] || '';
  const inLang = subs.filter((s) => sameLang(s, lang));
  const full = inLang.find((s) => !s.IsForced) || inLang[0];
  const forced = subs.find((s) => s.IsForced && (sameLang(s, lang) || (audio?.Language && s.Language === audio.Language)));
  switch (pb.subtitleMode) {
    case 'Always':
      return full || null;
    case 'OnlyForced':
      return forced || null;
    case 'Smart':
      return audio?.Language && !sameLang(audio, lang) ? full || null : forced || null;
    default:
      return forced || subs.find((s) => s.IsDefault && !s.IsExternal && (!lang || sameLang(s, lang))) || null;
  }
}

// ---- Version plus legere plutot qu'un transcodage ----------------------------------------------
// Un palier de qualite (ou un codec que l'app ne lit pas) demanderait de convertir l'image : une autre
// version du titre qui tient dans la limite la remplace. Elle passe par le canal HLS des conversions,
// image copiee : pour l'app rien ne change (meme version, memes pistes), et « Original » y revient.

const CUTS = /\b(extended|version[ ._-]?longue|director'?s?[ ._-]?cut|uncut|unrated|theatrical|remastered[ ._-]?cut|final[ ._-]?cut)\b/gi;
const cutOf = (text) => [...new Set((String(text || '').match(CUTS) || []).map((x) => x.toLowerCase().replace(/[^a-z]/g, '')))].sort().join();
const QUEBEC = /\bvfq\b|qu[eé]b|canad/i;
const COMMENTARY = /comment|descri|malvoyant|\bad\b/i;
// Lien pas encore pret chez le debrideur : l'ouvrir lancerait un telechargement.
const NOT_READY = /⏳|⬇|uncached|download/i;
const LIGHTER_WAIT = 5000;
const REFUSED_TTL = 10 * 60e3;
const offered = new Map();

/** Pistes deja connues d'une source (catalogue Alkodiques ou fichier deja lu), sans rien ouvrir. */
const knownTracks = (src) => src.tracks || infoOf(src)?.tracks || null;

const within = (p, ms, fallback) => Promise.race([p.catch(() => fallback), new Promise((r) => setTimeout(() => r(fallback), ms))]);

/** L'app redemande tout de suite la version qu'elle vient de recevoir : elle ne la lit pas. */
function refusedBy(key) {
  const now = Date.now();
  for (const [k, o] of offered) if (now - Math.max(o.at, o.refused || 0) > REFUSED_TTL) offered.delete(k);
  const o = offered.get(key);
  if (!o) return false;
  if (!o.refused && now - o.at > 3000 && now - o.at < 20e3) o.refused = now;
  return !!o.refused;
}

/** Piste de meme langue que ref dans une autre version (forced : sous-titre force ou non). */
function sameTrack(streams, ref, text) {
  const list = streams.filter((s) => s.Type === ref.Type && !s.IsExternal && ref.Language && sameLang(s, String(ref.Language).toLowerCase()));
  if (ref.Type === 'Subtitle') return list.find((s) => s.IsTextSubtitleStream && !!s.IsForced === !!ref.IsForced) || null;
  const quebec = (s, t) => QUEBEC.test(s.Title || '') || (/\bvfq\b/i.test(t || '') && !/\bvff\b/i.test(t || ''));
  return list.find((s) => !COMMENTARY.test(s.Title || '') && quebec(s, text) === quebec(ref, ref.text)) || null;
}

/**
 * Autre version du titre a lire au lieu de convertir l'image de src : la plus grosse qui tient dans
 * le debit demande, meme langue audio, meme montage, sous-titre du fichier garde s'il est affiche.
 * null : rien a remplacer, ou rien qui convienne (la conversion a alors lieu).
 */
async function lighter({ profile, entry, src, tracks, sources, more, request }) {
  if (!request?.DeviceProfile || src.iptv || src.iptvKey || !src.size) return null;
  if (config.get().settings.transcodeMode === 'off' || !hls.available({ copyOnly: true })) return null;
  const runtime = (runtimeOf(entry) || 0) / 1e7;
  if (!runtime) return null;
  const rate = (s) => Math.round((s.size * 8) / runtime);
  const streams = tracks?.length ? fileStreams(tracks, src.text) : guessStreams(src.text);
  const audio = (Number.isInteger(request.AudioStreamIndex) && streams.find((s) => s.Type === 'Audio' && s.Index === request.AudioStreamIndex)) || defaultAudio(streams, profile);
  const d = transcode.decide({ streams, container: src.container, bitrate: rate(src), audioIndex: audio?.Index, request });
  if (d.directPlay || !d.transcoding || d.copyVideo || !audio?.Language) return null;
  const limit = Math.min(d.transcoding.maxBitrate || Infinity, rate(src));
  // L'app a deja refuse ce fichier, debit compris dans sa limite : seul un vrai changement aidera.
  if (!d.reasons.some((r) => r !== 'DirectPlayError' && r !== 'ContainerNotSupported')) return null;

  const sub = Number.isInteger(request.SubtitleStreamIndex) ? streams.find((s) => s.Type === 'Subtitle' && s.Index === request.SubtitleStreamIndex) : defaultSubtitle(streams, profile, audio);
  const keepSub = request.KeepSubtitle && sub?.IsTextSubtitleStream && !sub.IsExternal ? sub : null;
  const device = activity.viewer()?.device || '';
  const keyOf = (s) => [profile.id, device, s.id, d.transcoding.maxBitrate, audio.Index, sub?.Index ?? -1].join('|');
  const usable = (s) =>
    s.id !== src.id && s.url !== src.url && !s.iptv && !s.found && !s.relay && s.size && rate(s) <= limit && s.score <= src.score && !NOT_READY.test(s.text || '') && cutOf(s.text) === cutOf(src.text) && !isDead(s) && !refusedBy(keyOf(s));

  const fits = (s, t) => {
    if (!t?.length) return null;
    const list = fileStreams(t, s.text);
    const track = sameTrack(list, { ...audio, text: src.text }, s.text);
    if (!track) return null;
    const subtitle = keepSub && sameTrack(list, keepSub);
    // Sous-titre complet affiche : il doit suivre. Force (quelques lignes) : prefere, pas exige.
    if (keepSub && !keepSub.IsForced && !subtitle) return null;
    const decision = transcode.decide({
      streams: list,
      container: s.container,
      bitrate: rate(s),
      audioIndex: track.Index,
      request: { ...request, EnableDirectPlay: false, EnableDirectStream: false, AllowVideoStreamCopy: true }
    });
    if (!decision.copyVideo || !decision.transcoding) return null;
    const textSubs = (index) => {
      const ref = streams.find((x) => x.Type === 'Subtitle' && x.Index === index);
      return (ref && sameTrack(list, ref)?.Index) ?? null;
    };
    return { src: s, streams: list, audio: track, bitrate: rate(s), decision: { ...decision, reasons: d.reasons }, subtitleOf: textSubs, full: !keepSub || !!subtitle };
  };
  const best = (list) => list.filter(Boolean).sort((a, b) => b.full - a.full || b.bitrate - a.bitrate);
  const near = (x) => x && x.bitrate >= limit * 0.4;

  let found = best(sources.filter(usable).map((s) => fits(s, knownTracks(s))));
  if (!near(found[0])) {
    // Rien d'assez proche parmi les fichiers connus : versions des addons, trois fichiers lus au plus.
    const until = Date.now() + LIGHTER_WAIT;
    const all = (await within(more(), LIGHTER_WAIT, sources)).filter(usable).sort((a, b) => b.size - a.size);
    const probes = all.filter((s) => !knownTracks(s) && !cache.peek('probe|' + hash(s.url)) && ['mkv', 'webm'].includes(s.container)).slice(0, 3);
    await Promise.all(probes.map((s) => within(tracksOf(s), Math.max(0, until - Date.now()), null)));
    found = best([...found.filter((x) => !all.includes(x.src)), ...all.map((s) => fits(s, knownTracks(s)))]);
  }
  for (const x of found.slice(0, 3)) {
    if (!(await linkAlive(x.src))) continue;
    const key = keyOf(x.src);
    if (!offered.has(key) || Date.now() - offered.get(key).at > 3000) offered.set(key, { at: Date.now() });
    log(`[play] ${titleOf(entry)} : ${srcLabel(x.src)} à ${(x.bitrate / 1e6).toFixed(1)} Mb/s à la place d'un transcodage`);
    return x;
  }
  return null;
}

/**
 * Lecture d'une version pour l'app qui la demande (voir transcode/decide.js) : telle quelle, ou
 * diffusee en HLS avec ce qu'elle ne lit pas converti. Rien a changer (objet vide) pour une
 * lecture directe, une app sans profil, ou quand la conversion n'est pas possible (reglage,
 * FFmpeg absent, trop de conversions en cours) : la version est alors servie telle quelle.
 * Replay IPTV (MPEG-TS, illisible dans un navigateur) : reconditionne en HLS meme quand la
 * conversion est desactivee, comme la TV en direct, si l'image et le son sont copies.
 */
function conversion(itemUuid, src, token, streams, audio, ticks, msid, opts) {
  const request = opts.request;
  if (!request?.DeviceProfile) return {};
  const runtime = ticks ? ticks / 1e7 : 0;
  const bitrate = src.size && runtime ? Math.round((src.size * 8) / runtime) : 0;
  const wanted = Number.isInteger(request.AudioStreamIndex) ? streams.find((s) => s.Type === 'Audio' && s.Index === request.AudioStreamIndex) : null;
  const chosen = wanted || audio;
  const d = transcode.decide({ streams, container: src.container, bitrate, audioIndex: chosen?.Index, request });
  if (d.directPlay || !d.transcoding) return {};
  const mode = config.get().settings.transcodeMode;
  const name = ids.get(itemUuid)?.data?.name || 'vidéo';
  // Version plus legere trouvee (voir lighter) : son fichier, image copiee, sous l'id de la version demandee.
  const light = opts.light;
  if (light) {
    const id = releaseId(itemUuid, light.src.bucket, light.src);
    cache.put('src|' + id, light.src, SRC_TTL);
    const url = hls.prepare({ itemUuid, msid: id, token, container: light.src.container, runtime, decision: light.decision, audio: light.audio, video: light.streams.find((s) => s.Type === 'Video'), bitrate: light.bitrate, profileId: opts.profile?.id, name, light: light.src, subtitleOf: light.subtitleOf });
    return hlsAnswer(url, token, light.decision, chosen);
  }
  const remux = !!src.iptvKey && d.copyVideo && d.copyAudio;
  if ((mode === 'off' && !remux) || (mode === 'audio' && !d.copyVideo) || !hls.available({ copyOnly: remux })) {
    log(`[play] ${name} : pas lisible telle quelle par l'app (${d.reasons.join(', ')}), conversion ${mode === 'off' ? 'désactivée' : mode === 'audio' ? "limitée au son" : 'indisponible'} : servie telle quelle`);
    return {};
  }
  const url = hls.prepare({ itemUuid, msid, token, container: src.container, runtime, decision: d, audio: chosen, video: streams.find((s) => s.Type === 'Video'), bitrate, profileId: opts.profile?.id, name, replay: !!src.iptvKey });
  return hlsAnswer(url, token, d, chosen);
}

function hlsAnswer(url, token, d, audio) {
  return {
    SupportsDirectPlay: false,
    SupportsDirectStream: false,
    SupportsTranscoding: true,
    TranscodingUrl: `${url}?api_key=${token}&TranscodeReasons=${d.reasons.join(',')}`,
    TranscodingSubProtocol: 'hls',
    TranscodingContainer: d.transcoding.container,
    DefaultAudioStreamIndex: audio ? audio.Index : 1
  };
}

function mediaSource(itemUuid, src, token, subs, opts = {}) {
  const ticks = runtimeOf(ids.get(itemUuid)) || (opts.duration ? Math.round(opts.duration * 1e7) : undefined);
  const streams = opts.streams ? opts.streams.map((s) => ({ ...s })) : opts.tracks?.length ? fileStreams(opts.tracks, src.text) : guessStreams(src.text);
  const msid = opts.id || src.id;
  const audio = defaultAudio(streams, opts.profile);
  const first = streams.reduce((n, s) => Math.max(n, s.Index + 1), 0);
  subs.forEach(({ addon, sub }, i) => {
    const index = first + i;
    cache.put(`sub|${msid}|${index}`, { url: sub.url }, SRC_TTL);
    streams.push({
      Codec: 'srt',
      Language: sub.lang,
      DisplayTitle: `${langName(sub.lang) || '?'} · ${addon}`,
      Title: addon,
      Type: 'Subtitle',
      Index: index,
      IsDefault: false,
      IsForced: false,
      IsHearingImpaired: false,
      IsInterlaced: false,
      IsExternal: true,
      IsTextSubtitleStream: true,
      SupportsExternalStream: true,
      DeliveryMethod: 'External',
      DeliveryUrl: `/Videos/${itemUuid}/${msid}/Subtitles/${index}/0/Stream.srt?api_key=${token}`,
      Level: 0
    });
  });
  const subtitle = defaultSubtitle(streams, opts.profile, audio);
  const delivery = conversion(itemUuid, src, token, streams, audio, ticks, msid, opts);
  return {
    Protocol: 'File',
    Id: msid,
    Path: `${msid}.${src.container}`,
    Type: 'Default',
    Container: src.container,
    Size: src.size,
    Name: opts.name || src.name,
    IsRemote: false,
    ETag: msid,
    RunTimeTicks: ticks,
    ReadAtNativeFramerate: false,
    IgnoreDts: false,
    IgnoreIndex: false,
    GenPtsInput: false,
    SupportsTranscoding: false,
    SupportsDirectStream: true,
    SupportsDirectPlay: true,
    IsInfiniteStream: false,
    UseMostCompatibleTranscodingProfile: false,
    RequiresOpening: false,
    RequiresClosing: false,
    RequiresLooping: false,
    SupportsProbing: false,
    VideoType: 'VideoFile',
    MediaStreams: streams,
    MediaAttachments: [],
    Formats: [],
    RequiredHttpHeaders: {},
    TranscodingSubProtocol: 'http',
    DefaultAudioStreamIndex: audio ? audio.Index : 1,
    DefaultSubtitleStreamIndex: subtitle ? subtitle.Index : -1,
    // Indispensable pour que les apps demandent /MediaSegments (boutons "Passer l'intro").
    HasSegments: !!config.get().settings.introSkip,
    DirectStreamUrl: `/Videos/${itemUuid}/stream.${src.container}?static=true&mediaSourceId=${msid}&api_key=${token}`,
    ...delivery
  };
}

/** Source factice pour les listes (Fields=MediaSources) : les vraies arrivent via PlaybackInfo. */
function placeholderSource(itemUuid) {
  return {
    Protocol: 'File',
    Id: itemUuid,
    Type: 'Default',
    Container: 'mkv',
    Name: 'Auto',
    IsRemote: false,
    SupportsTranscoding: false,
    SupportsDirectStream: true,
    SupportsDirectPlay: true,
    IsInfiniteStream: false,
    RequiresOpening: false,
    RequiresClosing: false,
    RequiresLooping: false,
    SupportsProbing: false,
    ReadAtNativeFramerate: false,
    IgnoreDts: false,
    IgnoreIndex: false,
    GenPtsInput: false,
    UseMostCompatibleTranscodingProfile: false,
    MediaStreams: [],
    MediaAttachments: [],
    Formats: [],
    RequiredHttpHeaders: {},
    TranscodingSubProtocol: 'http',
    HasSegments: !!config.get().settings.introSkip
  };
}

// Derniere source servie (PlaybackInfo) par profil et titre, pour les statistiques : release,
// qualite, taille et addon d'origine, meme quand l'app ne renvoie pas l'id de la source.
const served = {
  map: new Map(),
  remember(profile, uuid, src) {
    const k = `${profile.id}|${uuid}`;
    this.map.delete(k);
    this.map.set(k, { src, at: Date.now() });
    if (this.map.size > 500) this.map.delete(this.map.keys().next().value);
  },
  get(profile, uuid) {
    const hit = this.map.get(`${profile.id}|${uuid}`);
    return hit && Date.now() - hit.at < 12 * 3600e3 ? hit.src : null;
  }
};

// opts.analyse : simple analyse des pistes (fiche Plex), pas une lecture : la source n'est pas
// retenue comme "lue" pour les statistiques.
async function playbackInfo(profile, token, itemId, mediaSourceId, request = {}, opts = {}) {
  const remember = (p, u, src) => {
    if (!opts.analyse) served.remember(p, u, src);
  };
  // Chapitres de la version lue (pas d'une simple analyse des versions d'une fiche Plex).
  const keep = (u, src) => {
    if (opts.analyse) return;
    keepChapters(u, src);
    readChapters(u, src);
  };
  const { entry, q: fromItem } = unwrap(itemId);
  if (!entry) {
    log(`[play] PlaybackInfo pour un element inconnu : ${itemId}`);
    return { MediaSources: [], PlaySessionId: '', ErrorCode: 'NoCompatibleStream' };
  }
  if (fromItem && !mediaSourceId) mediaSourceId = qualityId(entry.uuid, fromItem);
  const t0 = Date.now();
  const more = () => allSourcesFor(profile, entry.uuid).then((list) => list.filter((s) => !s.found));
  let [sources, subs] = await Promise.all([
    sourcesFor(profile, entry.uuid),
    subtitlesFor(profile, entry.uuid).catch(() => [])
  ]);
  const res = { MediaSources: [], PlaySessionId: crypto.randomBytes(16).toString('hex') };
  // Pistes lues dans le fichier (false : devinees d'apres son nom). Non envoye aux apps.
  let tracked = false;
  Object.defineProperty(res, 'tracked', { get: () => tracked, enumerable: false });
  const read = async (s) => {
    const tracks = await tracksOf(s);
    tracked = !!tracks;
    return tracks;
  };

  // Reponse pour un fichier : ses pistes, et une version plus legere s'il fallait convertir l'image.
  const answer = async (src, id, name) => {
    // IPTV : connexion du compte deja prise, ou fichier refuse par le fournisseur : autre origine.
    const swap = async (why) => {
      const others = (await more().catch(() => sources)).filter((s) => !(s.iptv && s.vodSource === src.vodSource) && !isDead(s));
      const next = pickSource(others, src.bucket === 'unknown' ? defaultQuality(profile) : src.bucket);
      if (!next) return null;
      const other = await aliveOf(next, others);
      log(`[play] ${titleOf(entry)} : ${srcLabel(src)} ${why}, ${srcLabel(other)} à la place`);
      remember(profile, entry.uuid, other);
      if (!name) return answer(other, other.id);
      cache.put('src|' + id, other, SRC_TTL);
      return answer(other, id, versionLabel(QUALITY_NAME[other.bucket], other));
    };
    const provider = src.vodSource && !opts.analyse && require('../iptvSources').byId(src.vodSource);
    if (provider && src.mode !== 'none' && !require('../iptv/relay').canHold(provider, profile.id, vodKey(src, profile.id), '')) {
      const other = await swap('attend une connexion libre');
      if (other) return other;
    }
    const tracks = await read(src);
    const light = opts.analyse ? null : await lighter({ profile, entry, src, tracks, sources, more, request }).catch((e) => (log(`[play] version plus légère : ${e.message}`), null));
    const x = await withIptvProbe(entry.uuid, src, id, token, { ...(name && { id, name }), profile, request, tracks, light, known: opts.analyse });
    if (provider && x.dead) {
      const other = await swap('ne répond pas');
      if (other) return other;
    }
    if (src.iptv && x.opts.streams) tracked = true;
    keep(entry.uuid, src);
    return mediaSource(entry.uuid, x.src, token, subs, x.opts);
  };

  // Une source precise (deja connue) : on la rejoue telle quelle.
  const wanted = releaseOf(entry.uuid, mediaSourceId);
  // Version d'un addon affichee sur la fiche, alors que seul Alkodiques a repondu pour l'instant.
  const asked = qualityOf(entry.uuid, mediaSourceId);
  if (wanted ? !sources.some((s) => s.id === wanted) : asked && !sources.some((s) => s.bucket === asked)) sources = await more().catch(() => sources);
  // App qui dit ce qu'elle lit (client web...) : une release qu'elle lit telle quelle d'abord.
  const prefer = request.DeviceProfile ? (s) => transcode.playsDirect(guessStreams(s.text), s.container, request) : null;
  const q = asked || defaultQuality(profile);
  const find = () => {
    const exact = sources.find((s) => s.id === ids.norm(mediaSourceId));
    // Une release choisie dans la liste (mode "releases"), si l'addon la propose toujours.
    const chosen = wanted && sources.find((s) => s.id === wanted);
    return { exact, chosen, pick: exact || chosen || pickSource(sources, q, prefer) };
  };
  let { exact, chosen, pick } = find();
  // Fichier de la base du serveur : son addon donne d'abord un lien, sinon une autre version est prise.
  // Pour une analyse (fiche Plex), seulement si ses pistes n'ont pas encore ete lues.
  if (pick?.found && (!opts.analyse || !infoOf(pick))) {
    sources = await more().catch(() => sources.filter((s) => !s.found));
    ({ exact, chosen, pick } = find());
  }
  if (exact) {
    remember(profile, entry.uuid, exact);
    res.MediaSources = [await answer(exact, exact.id)];
  } else if (chosen) {
    const release = opts.analyse ? chosen : await aliveOf(chosen, sources, null, more);
    remember(profile, entry.uuid, release);
    const id = ids.norm(mediaSourceId);
    if (!release.found) cache.put('src|' + id, release, SRC_TTL);
    res.MediaSources = [await answer(release, id, versionLabel(QUALITY_NAME[release.bucket], release))];
    log(`[play] ${titleOf(entry)} : release choisie, ${srcLabel(release)} (${Date.now() - t0} ms)`);
  } else {
    // Sinon : la version choisie (4K/1080p/720p) ou la qualite par defaut du profil.
    const best = pick;
    if (best) {
      const src = opts.analyse ? best : await aliveOf(best, sources, prefer, more);
      remember(profile, entry.uuid, src);
      const id = qualityId(entry.uuid, q);
      if (!src.found) cache.put('src|' + id, src, SRC_TTL);
      // Qualite inconnue (nom sans resolution, VOD IPTV) : pas de "4K -> ?" trompeur.
      const label = src.bucket === q ? QUALITY_NAME[q] : src.bucket === 'unknown' ? 'Auto' : `${QUALITY_NAME[q]} → ${QUALITY_NAME[src.bucket]}`;
      res.MediaSources = [await answer(src, id, versionLabel(label, src))];
      log(`[play] ${titleOf(entry)} : ${sources.length} source(s) trouvée(s), version ${label} choisie${src.addon ? ` chez ${src.addon}` : ''} (${Date.now() - t0} ms)`);
    }
  }
  if (!res.MediaSources.length && noSourceClip.enabled()) {
    // Aucune source : le clip "aucune source disponible" (Reglages -> Lecture et reseau).
    const lines = NO_SOURCE[config.get().settings.language] || NO_SOURCE.fr;
    res.MediaSources = [noSourceClip.mediaSource(entry.uuid, token, lines[0])];
    clipSessions.set(res.PlaySessionId, Date.now());
    log(`[play] ${titleOf(entry)} : aucune source lisible, clip « aucune source » lancé`);
  } else if (!res.MediaSources.length) {
    res.ErrorCode = 'NoCompatibleStream';
    log(`[play] ${titleOf(entry)} : aucune source lisible`);
  }
  return res;
}

// ---- Intro / generique -------------------------------------------------------------

/** Segments Jellyfin (MediaSegmentDto) d'un film ou episode, d'apres TheIntroDB. */
async function mediaSegments(itemId, types) {
  const { entry } = unwrap(itemId);
  if (!entry || !config.get().settings.introSkip) return [];
  let q;
  if (entry.kind === 'movie') {
    const d = entry.data;
    q = { tmdb: d.tmdb, imdb: d.imdb || (/^tt\d+$/.test(d.sid) ? d.sid : undefined) };
  } else if (entry.kind === 'episode') {
    const s = ids.get(entry.data.seriesUuid)?.data || {};
    q = { tmdb: s.tmdb, imdb: s.imdb || (/^tt\d+$/.test(s.sid) ? s.sid : undefined), season: entry.data.season, episode: entry.data.episode };
  } else {
    return [];
  }
  let segs = [];
  try {
    segs = await introdb.segments(q);
  } catch (e) {
    log(`[introdb] ${entry.data.name || entry.data.vid}: ${e.message}`);
  }
  const runtime = runtimeOf(entry);
  return segs
    .filter((s) => !types || types.includes(s.type))
    .map((s, i) => {
      const start = s.startMs * 1e4;
      // Generique "jusqu'a la fin" : on s'arrete a la duree connue (sinon +10 min).
      const end = s.endMs !== null ? s.endMs * 1e4 : runtime > start ? runtime : start + 600 * 1e7;
      return { Id: hash(`${entry.uuid}|seg|${s.type}|${i}`), ItemId: entry.uuid, Type: s.type, StartTicks: start, EndTicks: end };
    });
}

/**
 * Apps Emby : pas de media segments, mais des marqueurs dans les chapitres de l'element
 * (IntroStart / IntroEnd / CreditsStart). On ne fait pas attendre la fiche plus de 2 s.
 */
async function embyChapters(itemId, maxWait = 2000, profile = null, fileWait) {
  const timeout = new Promise((r) => setTimeout(() => r([]), maxWait));
  const [segs, file] = await Promise.all([Promise.race([mediaSegments(itemId).catch(() => []), timeout]), fileChapters(profile, itemId, fileWait).catch(() => [])]);
  // Vrais chapitres du fichier, puis les marqueurs d'intro et de generique.
  const marks = file.map((c, i) => ({ StartPositionTicks: Math.round(c.start * 1e7), Name: chapterName(c, i), MarkerType: 'Chapter' }));
  for (const s of segs) {
    if (s.Type === 'Intro') {
      marks.push({ StartPositionTicks: s.StartTicks, Name: 'Intro', MarkerType: 'IntroStart' });
      marks.push({ StartPositionTicks: s.EndTicks, Name: 'Fin de l\'intro', MarkerType: 'IntroEnd' });
    } else if (s.Type === 'Outro') {
      marks.push({ StartPositionTicks: s.StartTicks, Name: 'Générique de fin', MarkerType: 'CreditsStart' });
    }
  }
  if (!marks.length) return [];
  if (!file.length && !marks.some((m) => m.StartPositionTicks === 0)) marks.push({ StartPositionTicks: 0, Name: 'Début', MarkerType: 'Chapter' });
  return marks.sort((a, b) => a.StartPositionTicks - b.StartPositionTicks).map((m, i) => ({ ...m, ChapterIndex: i }));
}

// ---- Flux video ---------------------------------------------------------------

// Lectures du clip "aucune source" (PlaySessionId) : jamais comptees (progression, stats, suivi).
const clipSessions = new Map();
const isClipReport = (body) => noSourceClip.isClip(body?.MediaSourceId) || clipSessions.has(body?.PlaySessionId);
setInterval(() => {
  for (const [k, at] of clipSessions) if (Date.now() - at > 6 * 3600e3) clipSessions.delete(k);
}, 3600e3).unref();

async function resolveSource(req, itemId, mediaSourceId) {
  if (noSourceClip.isClip(mediaSourceId)) return { clip: true, ...noSourceClip.playClip() };
  const hit = mediaSourceId && cache.peek('src|' + ids.norm(mediaSourceId));
  if (hit) return hit.v;
  // Version demandee sans passer par PlaybackInfo (certaines apps) : on choisit ici.
  if (!req.profile) return null;
  const { entry } = unwrap(itemId);
  if (!entry) return null;
  const wanted = releaseOf(entry.uuid, mediaSourceId);
  const pick = (sources) => (wanted && sources.find((s) => s.id === wanted)) || pickSource(sources, qualityOf(entry.uuid, mediaSourceId) || defaultQuality(req.profile));
  let src = pick(await sourcesFor(req.profile, entry.uuid));
  // Fichier de la base du serveur : le lien vient de son addon.
  if (src?.found) src = pick((await allSourcesFor(req.profile, entry.uuid)).filter((s) => !s.found));
  // Aucune source (lecture demandee sans PlaybackInfo) : le clip, s'il est active.
  return src || (noSourceClip.enabled() ? { clip: true, ...noSourceClip.playClip() } : null);
}

/**
 * Replay IPTV : ouvre l'archive avec le compte reserve (gardee tant qu'elle est lue), sinon avec un
 * abonnement de secours libre. Portail Stalker : le lien est demande au moment de lire.
 */
async function openReplay(req, src, source, opts) {
  const relay = require('../iptv/relay');
  const accounts = require('../iptv/accounts');
  const backed = accounts.hasBackups(source);
  const channel = src.iptvChannel || '';
  const range = req.headers.range ? { range: req.headers.range } : {};
  const tried = new Set();
  const failures = [];
  let acc = relay.hold(source, src.iptvProfile, src.iptvKey, channel);
  for (;;) {
    try {
      await relay.replace(src.iptvKey);
      const { res } = src.url.startsWith('stalker:')
        ? await require('../iptv/stalker').open(src.url, { ...opts, source: acc, headers: range, reuse: true })
        : await request(accounts.urlFor(acc, src.url), opts);
      if (backed && res.statusCode >= 400 && res.statusCode !== 416) {
        res.destroy();
        throw Object.assign(new Error(`le fournisseur répond ${res.statusCode}`), { status: res.statusCode });
      }
      for (const x of failures) accounts.blame(x.acc, channel, x.e);
      relay.attach(src.iptvKey, res);
      return res;
    } catch (e) {
      tried.add(acc.id);
      failures.push({ acc, e });
      const next = relay.holdNext(source, src.iptvProfile, src.iptvKey, channel, tried);
      if (!next) throw e;
      log(`${src.name} : échec avec l'abonnement ${accounts.labelOf(acc)} (${e.message}), essai avec ${accounts.labelOf(next)}`);
      acc = next;
    }
  }
}

/** Reservation d'un film ou episode IPTV chez son fournisseur (voir iptv/relay.js). */
const vodKey = (src, profileId) => `${src.vodSource}|vod|${src.uuid}|${profileId || src.vodProfile}`;

/** Flux lu par FFmpeg ou ffprobe du serveur (adresse locale marquee relay=1), pas par une app. */
function isInternal(req) {
  return req.query?.relay === '1' && /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(req.socket?.remoteAddress || '');
}

async function pipe(req, res, src) {
  // Clip "aucune source" : fichier local (requetes partielles gerees par sendFile). Avant les
  // enregistrements, qui ont aussi un fichier (sinon le clip partait en "video/mp2t").
  if (src.clip) {
    res.type(src.container === 'mp4' ? 'video/mp4' : src.container === 'webm' ? 'video/webm' : 'video/x-matroska');
    return res.sendFile(src.file, { headers: { 'Cache-Control': 'no-store' } });
  }
  // Enregistrement IPTV : fichier du serveur (requetes partielles gerees par sendFile). Pour les
  // autres sources, file n'est pas un chemin mais l'empreinte du fichier (fileBase).
  if (src.file && require('path').isAbsolute(src.file)) {
    res.type('video/mp2t');
    return res.sendFile(src.file, { headers: { 'Cache-Control': 'no-store' } });
  }
  const settings = config.get().settings;
  // Alkodiques : reglage actuel du chemin de la video (proxy externe compris), et lien du moment.
  const mode = src.alko ? alko.mode() : src.mode || settings.addonMode;
  if (src.alko) {
    try {
      src = { ...src, url: await alko.link(src.alko) };
    } catch (e) {
      return res.status(502).send(e.message);
    }
  }
  // Lecture par FFmpeg / ffprobe du serveur (adresse locale marquee relay=1) d'une source qui refuse
  // l'IP du serveur : relayee par le proxy au lieu d'etre redirigee vers le fournisseur.
  const internal = isInternal(req);
  if (mode === 'none' && !src.headers && !src.relay && !(src.serverProxy && internal)) {
    const now = Date.now();
    if ((redirected.get(src.url) || 0) < now - 10 * 60e3) {
      log(`[play] flux envoyé directement à l'app depuis ${hostOf(src.url)}${src.addon ? ` (${srcLabel(src)})` : ''}`);
      if (redirected.size > 500) redirected.clear();
    } else console.debug(`[play] flux relu depuis ${hostOf(src.url)}`);
    redirected.set(src.url, now);
    return res.redirect(302, src.url);
  }
  const headers = { ...(src.headers || {}) };
  if (req.headers.range) headers.range = req.headers.range;
  if (!headers['user-agent']) headers['user-agent'] = req.headers['user-agent'] || 'Mozilla/5.0';
  if (!headers.accept) headers.accept = '*/*';

  const opts = { upstream: mode === 'proxy' || src.serverProxy ? settings.upstream : undefined, headers, method: req.method === 'HEAD' ? 'HEAD' : 'GET', timeout: 30000, keepAlive: true };
  const iptvSource = src.iptvKey && require('../iptvSources').byId(src.iptvSource);
  // Film ou episode IPTV relaye : tient une connexion du compte, comme une chaine ou un replay.
  const vodSource = src.vodSource && require('../iptvSources').byId(src.vodSource);
  const held = vodSource && { ...src, iptvKey: vodKey(src, req.profile?.id), iptvProfile: req.profile?.id || src.vodProfile };
  if (vodSource?.userAgent) headers['user-agent'] = vodSource.userAgent;
  let origin = iptvSource ? await openReplay(req, src, iptvSource, opts) : held ? await openReplay(req, held, vodSource, opts) : (await request(src.url, opts)).res;
  if (held && origin.statusCode >= 400 && origin.statusCode !== 416 && require('../iptv/relay').justClosed(held.iptvKey)) {
    origin.on('error', () => {});
    origin.destroy();
    await new Promise((r) => setTimeout(r, 1500));
    origin = await openReplay(req, held, vodSource, opts);
  }
  // Lien AllDebrid expire en cours de lecture : redemande une fois.
  if (src.alko && [401, 403, 404, 410].includes(origin.statusCode)) {
    origin.on('error', () => {});
    origin.destroy();
    alko.forget(src.alko);
    try {
      origin = (await request(await alko.link(src.alko), opts)).res;
    } catch (e) {
      return res.status(502).send(e.alldebrid ? e.message : '');
    }
  }
  log(`[play] ${req.method} ${hostOf(src.url)} range=${req.headers.range || '-'} -> ${origin.statusCode}`);

  res.status(origin.statusCode || 502);
  const pass = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag'];
  for (const h of pass) if (origin.headers[h]) res.setHeader(h, origin.headers[h]);
  if (!origin.headers['accept-ranges']) res.setHeader('Accept-Ranges', 'bytes');
  const ct = String(origin.headers['content-type'] || '');
  if (!ct || ct.startsWith('application/octet-stream') || ct.startsWith('binary/')) {
    res.setHeader('Content-Type', src.container === 'mp4' ? 'video/mp4' : src.container === 'webm' ? 'video/webm' : 'video/x-matroska');
  }
  let left = false;
  origin.on('error', (e) => {
    if (!left && !origin.replaced && iptvSource) require('../iptv/relay').replayCut(iptvSource, src.iptvKey, e.message);
    res.destroy();
  });
  req.on('close', () => {
    left = true;
    origin.destroy();
  });
  // Debit et volume transferes, pour le panneau "Lecture en cours" des statistiques.
  const stats = require('../stats');
  origin.on('data', (chunk) => stats.addBytes(src.uuid, req.profile?.id, chunk.length));
  origin.pipe(res);
}

/** Titre lisible pour le journal : "Zootopie 2", "Dark S1E3 · Secrets". */
function titleOf(entry) {
  const d = entry?.data || {};
  if (entry?.kind === 'episode') {
    const series = d.seriesUuid ? ids.get(d.seriesUuid)?.data?.name : '';
    const code = `S${d.season}E${d.episode}`;
    return [series ? `${series} ${code}` : code, d.name && !/^(episode|épisode) \d+$/i.test(d.name) ? d.name : ''].filter(Boolean).join(' · ');
  }
  return d.name || d.vid || entry?.uuid || '?';
}

/** Duree lisible : 1 h 05, 42 min. */
function hm(ticks) {
  const min = Math.round(ticks / TICKS_PER_MIN);
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`;
}
const TICKS_PER_MIN = 60 * 1000 * 10000;

/** Source pour le journal : "1080p · Lumio AD". */
function srcLabel(src) {
  return src ? [QUALITY_NAME[src.bucket] && src.bucket !== 'unknown' ? QUALITY_NAME[src.bucket] : '', src.addon].filter(Boolean).join(' · ') : '';
}

// Redirection vers le fournisseur : une ligne par source (l'app relit le flux par morceaux).
const redirected = new Map();

function hostOf(url) {
  try { return new URL(url).host; } catch { return '?'; }
}

async function subtitle(req, res) {
  const { msid, index, ext } = req.params;
  const hit = cache.peek(`sub|${ids.norm(msid)}|${index}`);
  if (!hit) return res.status(404).end();
  try {
    const { res: r } = await request(hit.v.url, { upstream: config.get().settings.upstream, timeout: 15000 });
    let text = (await readAll(r)).toString('utf8').replace(/^\uFEFF/, '');
    if (String(ext).toLowerCase() === 'vtt' && !text.startsWith('WEBVTT')) {
      text = 'WEBVTT\n\n' + text.replace(/\r/g, '').replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, '$1.$2');
      res.type('text/vtt');
    } else {
      res.type('text/plain');
    }
    res.send(text);
  } catch (e) {
    res.status(502).send(e.message);
  }
}

// ---- Progression ------------------------------------------------------------

function saveUd(profile, uuid, row) {
  st.udPut.run(profile.id, uuid, Math.max(0, Math.round(row.position || 0)), row.played ? 1 : 0, row.favorite ? 1 : 0,
    row.likes === undefined ? null : row.likes, row.play_count || 0, row.last_played || null);
  // Apps connectees prevenues : "Reprendre", vu / pas vu et favoris se mettent a jour tout de suite.
  notifyUserData(profile, uuid);
  // Meme progression et meme "vu" sur l'autre version du titre (tt... / tmdb:...).
  require('./versions').mirror(profile, uuid).catch(() => {});
}

/** Annonce aux apps du profil (WebSocket) les donnees de lecture d'un element. */
function notifyUserData(profile, uuid) {
  const library = require('./library');
  const socket = require('./socket');
  // Episodes vus du profil (coche et pastille des series) : a relire.
  library.forgetPlayed(profile.id);
  const row = st.udGet.get(profile.id, uuid);
  if (row) socket.userDataChanged(profile.id, uuid, dto.userData(uuid, row, runtimeOf(ids.get(uuid))));
  // Episode : sa saison et sa serie aussi (comme Polyfin), pour que la pastille "episodes restants"
  // et la coche changent tout de suite. Calculees a l'envoi : une fois pour plusieurs episodes.
  const entry = ids.get(uuid);
  if (entry?.kind !== 'episode') return;
  const { seriesUuid, seasonUuid, season } = entry.data;
  const ud = (id) => ({ UserData: dto.userData(id, st.udGet.get(profile.id, id), 0) });
  if (seasonUuid) {
    socket.userDataChanged(profile.id, seasonUuid, () => {
      const d = library.seasonUserData(profile, ids.get(seriesUuid), season, ud(seasonUuid));
      return d.UserData.UnplayedItemCount === undefined ? null : d.UserData;
    });
  }
  if (seriesUuid) {
    socket.userDataChanged(profile.id, seriesUuid, () => {
      const d = library.seriesUserData(profile, ids.get(seriesUuid), ud(seriesUuid));
      return d.UserData.UnplayedItemCount === undefined ? null : d.UserData;
    });
  }
}

function current(profile, uuid) {
  return st.udGet.get(profile.id, uuid) || { position: 0, played: 0, favorite: 0, likes: null, play_count: 0, last_played: null };
}

/** Rapport de lecture (debut / progression / arret) envoye par l'app (req : appareil, pour les statistiques). */
// Lectures en cours (une ligne "lecture lancee" par lecture, meme si l'app renvoie "start").
const played = new Set();

function report(profile, body, stage, req) {
  // Le clip "aucune source" ne compte pas : ni progression, ni statistiques, ni suivi.
  if (isClipReport(body)) return;
  const { entry } = unwrap(body?.ItemId);
  const watcher = req?.viewer || activity.viewer();
  const uuid = entry && (entry.kind === 'channel' ? require('../iptv/store').channel(entry.uuid)?.uuid || entry.uuid : entry.uuid);
  if (entry && stage === 'stopped') activity.stop(watcher, uuid);
  else if (entry) {
    const at = body.PositionTicks === undefined ? NaN : Number(body.PositionTicks) / 1e4;
    activity.touch(watcher, uuid, { report: true, paused: body.IsPaused === true, position: at, duration: runtimeOf(entry) / 1e4 });
  }
  // Chaine en direct : rien a suivre (ni progression ni vu), la conversion s'arrete avec la lecture.
  if (entry?.kind === 'channel') {
    if (stage === 'stopped') hls.stopFor({ itemUuid: entry.uuid, profileId: profile.id, device: require('../activity').viewer()?.device });
    return;
  }
  if (!entry || !['movie', 'episode', 'replayprog', 'recording'].includes(entry.kind)) return;
  const row = { ...current(profile, entry.uuid) };
  const wasStarted = row.position > 0;
  const pos = Number(body.PositionTicks);
  const ticks = runtimeOf(entry);
  if (Number.isFinite(pos)) row.position = pos;
  const position = row.position;
  row.last_played = Date.now();
  // Memes regles que Jellyfin : vu au-dela de 90 %, pas de reprise sous 5 %. Un titre deja vu que
  // l'on revoit reste vu : seule sa position de reprise est gardee (revisionnage arrete en cours).
  let completed = false;
  if (ticks && row.position > ticks * 0.9) {
    // Chaque visionnage complet compte, revisionnage compris (une seule fois par lecture).
    completed = !row.played || wasStarted;
    if (completed) row.play_count = (row.play_count || 0) + 1;
    row.played = 1;
    row.position = 0;
  } else if (stage === 'stopped' && ticks && row.position < ticks * 0.05) {
    row.position = 0;
  }
  saveUd(profile, entry.uuid, row);
  // Programme du replay : reprise et "vu" seulement (ni statistiques ni suivi Trakt / Simkl).
  if (entry.kind === 'replayprog' || entry.kind === 'recording') {
    if (stage === 'stopped') hls.stopFor({ itemUuid: entry.uuid, profileId: profile.id, device: require('../activity').viewer()?.device });
    return;
  }
  // Statistiques : lecture en cours et temps regarde, avec la release lue et l'appareil.
  // Source lue : celle que l'app renvoie, sinon la derniere servie a ce profil pour ce titre (des
  // apps n'envoient pas MediaSourceId dans leurs rapports).
  const device = req?.tok?.device_id || req?.authInfo?.deviceid;
  const src = hls.lightOf(profile.id, device, entry.uuid) || (body.MediaSourceId ? cache.peek('src|' + ids.norm(body.MediaSourceId))?.v : null) || served.get(profile, entry.uuid);
  const tok = req?.tok || {};
  if (stage === 'start' && !played.has(`${profile.id}|${entry.uuid}`)) {
    played.add(`${profile.id}|${entry.uuid}`);
    log(`[play] lecture lancée : ${titleOf(entry)}${src ? ` (${srcLabel(src)})` : ''}${position > 0 && ticks ? `, reprise à ${hm(position)}` : ''}`);
  } else if (stage === 'stopped') {
    played.delete(`${profile.id}|${entry.uuid}`);
    log(`[play] lecture arrêtée : ${titleOf(entry)}${ticks && Number.isFinite(pos) ? ` à ${hm(pos)} sur ${hm(ticks)} (${Math.min(100, Math.round((pos / ticks) * 100))} %)` : ''}`);
  }
  if (completed) log(`[play] ${titleOf(entry)} marqué comme vu`);
  require('../stats').onReport(profile, entry, stage, {
    position,
    ticks,
    paused: body.IsPaused === true,
    // Famille de l'app : le nom qu'elle donne ne suffit pas (l'app Emby de la TV s'appelle "AndroidTv").
    app: req?.app === 'Plex' ? 'Plex' : require('./clientContext').isEmbyClient() ? 'Emby' : 'Jellyfin',
    client: tok.client || req?.authInfo?.client,
    device: tok.device || req?.authInfo?.device,
    deviceId: tok.device_id || req?.authInfo?.deviceid,
    source: src ? { release: src.release || src.name, quality: QUALITY_NAME[src.bucket], size: src.size, addonName: src.addon || null, addonLogo: src.addonLogo || null } : null
  });
  // Trakt (lecture en direct) et Simkl (vu), si le profil les a associes.
  require('../tracking').onReport(profile, entry, stage, { position, ticks, paused: body.IsPaused === true, watched: completed });
  if (stage === 'stopped') hls.stopFor({ itemUuid: entry.uuid, profileId: profile.id, device: require('../activity').viewer()?.device });
}

async function setPlayed(profile, id, played) {
  const entry = ids.get(id);
  if (!entry) return null;
  let targets = [entry];
  if (entry.kind === 'series' || entry.kind === 'season') {
    const library = require('./library');
    const series = entry.kind === 'series' ? entry : ids.get(entry.data.seriesUuid);
    const tree = await library.seriesTree(profile, series);
    targets = tree.seasons.filter((s) => entry.kind === 'series' || s.n === entry.data.season).flatMap((s) => s.episodes);
  }
  const now = Date.now();
  for (const e of targets) {
    const row = { ...current(profile, e.uuid) };
    if (played && !row.played) row.play_count = (row.play_count || 0) + 1;
    row.played = played ? 1 : 0;
    row.position = 0;
    row.last_played = played ? now : row.last_played;
    saveUd(profile, e.uuid, row);
  }
  require('../tracking').onPlayed(profile, targets, played);
  return dto.userData(entry.uuid, current(profile, entry.uuid), runtimeOf(entry));
}

function setFlag(profile, id, patch) {
  const entry = ids.get(id);
  if (!entry) return null;
  const row = { ...current(profile, entry.uuid), ...patch };
  saveUd(profile, entry.uuid, row);
  return dto.userData(entry.uuid, row, runtimeOf(entry));
}

/** POST UserData : l'app envoie un UserItemDataDto partiel. */
function updateUserData(profile, id, body) {
  const entry = ids.get(id);
  if (!entry) return null;
  const row = { ...current(profile, entry.uuid) };
  if (typeof body.IsFavorite === 'boolean') row.favorite = body.IsFavorite ? 1 : 0;
  if (typeof body.Played === 'boolean') row.played = body.Played ? 1 : 0;
  if (Number.isFinite(Number(body.PlaybackPositionTicks)) && body.PlaybackPositionTicks !== null) row.position = Number(body.PlaybackPositionTicks);
  if (typeof body.Likes === 'boolean') row.likes = body.Likes ? 1 : 0;
  if (body.LastPlayedDate) row.last_played = Date.parse(body.LastPlayedDate) || row.last_played;
  saveUd(profile, entry.uuid, row);
  return dto.userData(entry.uuid, row, runtimeOf(entry));
}

module.exports = { isInternal, unwrap,
  mediaSource,
  withIptvProbe,
  notifyUserData,
  sourcesFor,
  playbackInfo,
  placeholderSource,
  qualitySources,
  versionSources,
  completeAlko,
  mediaSegments,
  embyChapters,
  jellyfinChapters,
  fileChapters,
  keepChapters,
  chapterName,
  resolveSource,
  pipe,
  subtitle,
  report,
  setPlayed,
  setFlag,
  updateUserData
};
