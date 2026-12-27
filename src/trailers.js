// Bandes-annonces des fiches Plex (voir plex/trailer.js), dans l'ordre :
// La langue des fiches passe d'abord, puis, a langue egale :
// 1. Plex, si le compte rattache a la fonction "trailers" (donnee par plex.tv avec le Plex Pass) ;
// 2. YouTube par yt-dlp, si l'admin l'a active et installe (jamais fourni avec Stremfin).
// L'adresse de la video est cherchee quand la fiche reste ouverte, la video est preparee au lancement, puis gardee dans un petit cache (data/cache/trailers).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const config = require('./config');

const DIR = path.resolve(config.DATA_DIR, 'cache', 'trailers');
const TOOLS = path.resolve(config.DATA_DIR, 'tools');
const EXE = path.join(TOOLS, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
const INFO = path.join(TOOLS, 'yt-dlp.json');
const RELEASES = 'https://github.com/yt-dlp/yt-dlp/releases';

const maxCache = () => (config.get().settings.trailersCacheMb || 512) * 1e6; // cache entier (reglage)
const MAX_VIDEO = 200 * 1024 * 1024; // une bande-annonce
const MAX_EXE = 120 * 1024 * 1024;
const FILL_TIMEOUT = 90000;
const RETRY = 10 * 60000; // apres un echec, pas de nouvel essai avant
const PLEX_TTL = 24 * 3600000;

const log = (...a) => console.log(new Date().toISOString(), '[bande-annonce]', ...a);
const warn = (...a) => console.warn(new Date().toISOString(), '[bande-annonce]', ...a);

// ---- yt-dlp : installation par l'admin ------------------------------------------------------

/** Fichier officiel pour cette machine, ou null (systeme non pris en charge). */
function asset() {
  const arm = process.arch === 'arm64';
  if (process.arch !== 'x64' && !arm) return null;
  if (process.platform === 'win32') return arm ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  if (process.platform !== 'linux') return null;
  // Alpine (image Docker) : bibliotheque C musl.
  const base = fs.existsSync('/etc/alpine-release') ? 'yt-dlp_musllinux' : 'yt-dlp_linux';
  return arm ? `${base}_aarch64` : base;
}

function installed() {
  try {
    return fs.existsSync(EXE) ? JSON.parse(fs.readFileSync(INFO, 'utf8')) : null;
  } catch {
    return null;
  }
}

function run(file, args, timeout) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) =>
      resolve({ ok: !error, killed: !!error?.killed, out: String(stdout || ''), err: String(stderr || error?.message || '') })
    );
  });
}

async function get(url, options = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000), ...options });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}

/** Ecrit une reponse HTTP dans un fichier (taille limitee) ; renvoie son empreinte SHA-256. */
async function saveTo(res, file, max) {
  const hash = crypto.createHash('sha256');
  let size = 0;
  await pipeline(
    Readable.fromWeb(res.body),
    async function* (chunks) {
      for await (const c of chunks) {
        size += c.length;
        if (size > max) throw new Error('fichier trop gros');
        hash.update(c);
        yield c;
      }
    },
    fs.createWriteStream(file)
  );
  return hash.digest('hex');
}

let installing = null;

/** Installe (ou met a jour) la derniere version officielle, apres controle de son empreinte. */
function install() {
  installing ||= doInstall().finally(() => (installing = null));
  return installing;
}

/** Numero de la derniere version officielle. */
async function latestTag() {
  const r = await fetch(`${RELEASES}/latest`, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
  const tag = /\/tag\/([\w.-]+)$/.exec(r.headers.get('location') || '')?.[1];
  if (!tag) throw new Error('dernière version introuvable sur GitHub');
  return tag;
}

const CHECK_EVERY = 24 * 3600000;
let checkedAt = 0;

/** Mise a jour automatique (si l'admin l'a choisie) : une verification par jour, jamais pendant une preparation. */
async function autoUpdate(now = false) {
  if (!config.get().settings.trailersYtdlpAuto || !installed() || installing || fills.size) return;
  if (!now && Date.now() - checkedAt < CHECK_EVERY) return;
  checkedAt = Date.now();
  try {
    const [tag, current] = [await latestTag(), installed()?.version];
    if (!current || tag === current) return;
    log(`nouvelle version de yt-dlp : ${tag} (installée : ${current})`);
    await install();
  } catch (e) {
    checkedAt = Date.now() - CHECK_EVERY + 3600000; // nouvel essai dans une heure
    if (!/^Installation impossible/.test(e.message)) warn('vérification de yt-dlp impossible :', e.message);
  }
}
setTimeout(autoUpdate, 2 * 60000).unref();
setInterval(autoUpdate, 15 * 60000).unref();

async function doInstall() {
  const name = asset();
  if (!name) throw new Error('yt-dlp n’existe pas pour ce système');
  fs.mkdirSync(TOOLS, { recursive: true });
  const tmp = path.join(TOOLS, `install-${process.pid}${path.extname(EXE)}`);
  try {
    const tag = await latestTag();
    const sums = await (await get(`${RELEASES}/download/${tag}/SHA2-256SUMS`)).text();
    const line = sums.split('\n').map((l) => l.trim().split(/\s+\*?/)).find(([, f]) => f === name);
    if (!/^[0-9a-f]{64}$/i.test(line?.[0] || '')) throw new Error('empreinte officielle introuvable');
    const res = await get(`${RELEASES}/download/${tag}/${name}`, { signal: AbortSignal.timeout(5 * 60000) });
    const sha = await saveTo(res, tmp, MAX_EXE);
    if (sha !== line[0].toLowerCase()) throw new Error('le fichier téléchargé ne correspond pas à l’empreinte officielle');
    fs.chmodSync(tmp, 0o755);
    const v = await run(tmp, ['--ignore-config', '--version'], 60000);
    if (!v.ok) throw new Error(`le programme ne démarre pas : ${v.err.split('\n')[0].slice(0, 160)}`);
    fs.renameSync(tmp, EXE);
    fs.writeFileSync(INFO, JSON.stringify({ version: v.out.trim() || tag, sha256: sha, at: Date.now() }));
    failed.clear();
    found.clear();
    log(`yt-dlp ${v.out.trim()} installé (${name})`);
  } catch (e) {
    warn('installation de yt-dlp impossible :', e.message);
    throw new Error(`Installation impossible : ${e.message}`);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

const ytdlpReady = () => !!config.get().settings.trailersYtdlp && !!installed();

// ---- Cache -----------------------------------------------------------------------------------

const fills = new Map(); // cle -> promesse de la video en preparation
const failed = new Map(); // cle -> heure de l'echec
const fileOf = (key) => path.join(DIR, `${key}.mp4`);
const infoOf = (key) => path.join(DIR, `${key}.json`);

/** Video prete : { file, duration (ms), height }, ou null. */
function cached(key) {
  try {
    const info = JSON.parse(fs.readFileSync(infoOf(key), 'utf8'));
    const now = new Date();
    fs.utimesSync(fileOf(key), now, now); // date du dernier usage, pour le menage
    return { ...info, file: fileOf(key) };
  } catch {
    return null;
  }
}

/** Retire les videos les moins recentes au-dela de la taille du cache. */
function trim(keep) {
  if (!fs.existsSync(DIR)) return;
  const max = maxCache();
  const list = fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.mp4') && !f.startsWith('tmp-'))
    .map((f) => ({ key: f.slice(0, -4), ...(({ size, mtimeMs }) => ({ size, mtimeMs }))(fs.statSync(path.join(DIR, f))) }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  let total = 0;
  for (const v of list) {
    total += v.size;
    if (total <= max || v.key === keep) continue;
    try {
      fs.rmSync(fileOf(v.key));
      fs.rmSync(infoOf(v.key), { force: true });
    } catch {
      /* en cours de lecture : au prochain menage */
    }
  }
}

/** Videos gardees : { count, bytes }. */
function cacheSize() {
  try {
    const list = fs.readdirSync(DIR).filter((f) => f.endsWith('.mp4') && !f.startsWith('tmp-'));
    return { count: list.length, bytes: list.reduce((n, f) => n + fs.statSync(path.join(DIR, f)).size, 0) };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

/** Vide le cache (bouton de l'admin). Une video en preparation n'est pas touchee. */
function clearCache() {
  let left = 0;
  for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR) : []) {
    if (!/^(yt|plex)-.+\.(mp4|json)$/.test(f)) continue;
    try {
      fs.rmSync(path.join(DIR, f), { force: true });
    } catch {
      left++; // en cours de lecture (Windows)
    }
  }
  failed.clear();
  log(`cache vidé${left ? ` (${left} fichier(s) en cours de lecture gardés)` : ''}`);
}

/** Prepare la video `key` une seule fois a la fois ; make(tmp) l'ecrit et renvoie ses infos. */
function fill(key, make) {
  const ready = cached(key);
  if (ready) return Promise.resolve(ready);
  if (fills.has(key)) return fills.get(key);
  if (Date.now() - (failed.get(key) || 0) < RETRY) return Promise.reject(new Error('échec récent'));
  const job = (async () => {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = path.join(DIR, `tmp-${key}-${crypto.randomBytes(4).toString('hex')}.mp4`);
    const t = Date.now();
    try {
      const info = await make(tmp);
      fs.renameSync(tmp, fileOf(key));
      fs.writeFileSync(infoOf(key), JSON.stringify(info));
      log(`vidéo prête en ${((Date.now() - t) / 1000).toFixed(1)} s (${(fs.statSync(fileOf(key)).size / 1e6).toFixed(0)} Mo, ${info.source}${info.height ? `, ${info.height}p` : ''})`);
      trim(key);
      return { ...info, file: fileOf(key) };
    } catch (e) {
      failed.set(key, Date.now());
      throw e;
    } finally {
      for (const f of fs.readdirSync(DIR)) if (f.startsWith(path.basename(tmp, '.mp4'))) fs.rmSync(path.join(DIR, f), { force: true });
      fills.delete(key);
    }
  })();
  fills.set(key, job);
  return job;
}

// ---- YouTube, par yt-dlp ----------------------------------------------------------------------

/** Identifiants YouTube d'un titre (bandes-annonces de TMDB, dans la langue des fiches d'abord). */
function youtubeIds(d) {
  return (d.RemoteTrailers || []).map((t) => /[?&]v=([\w-]{11})(?:&|$)/.exec(t.Url || '')?.[1]).filter(Boolean).slice(0, 3);
}

/** Options communes de yt-dlp. */
function ytArgs() {
  const ff = require('./transcode/ffmpeg').status();
  // H.264 et AAC, lus partout. Au-dela de 360p, image et son sont separes : FFmpeg les reunit.
  const format = ff.path ? 'bv*[vcodec^=avc1][height<=1080]+ba[ext=m4a]/b[ext=mp4]' : 'b[ext=mp4]';
  const args = ['--ignore-config', '--no-playlist', '--no-progress', '--no-warnings', '--socket-timeout', '15', '--cache-dir', path.join(TOOLS, 'cache'), '--js-runtimes', `node:${process.execPath}`, '-f', format];
  if (ff.path && ff.path !== 'ffmpeg') args.push('--ffmpeg-location', ff.path);
  return args;
}

const reason = (r) => (r.killed ? 'trop long' : (r.err.split('\n').find((l) => /^ERROR/.test(l)) || r.err.split('\n')[0] || 'aucune vidéo').replace(/^ERROR:\s*/, '').slice(0, 200));
const watch = (id) => `https://www.youtube.com/watch?v=${id}`;

const FOUND_TTL = 3 * 3600000; // les adresses de YouTube valent environ 6 h
const found = new Map(); // id -> { at, job, info } : adresses de la video, trouvees d'avance

/** Adresses et infos d'une video YouTube, sans la telecharger (environ 4 s). Gardees en memoire. */
function lookup(id) {
  const hit = found.get(id);
  if (hit && Date.now() - hit.at < (hit.dead ? RETRY : FOUND_TTL)) return hit.job;
  found.delete(id);
  if (found.size >= 30) found.delete(found.keys().next().value);
  const entry = { at: Date.now() };
  entry.job = run(EXE, [...ytArgs(), '-J', '--', watch(id)], 40000).then((r) => {
    try {
      if (!r.ok) throw new Error(reason(r));
      const x = JSON.parse(r.out);
      entry.info = { duration: Math.round(x.duration * 1000) || undefined, height: x.height || undefined };
      return r.out;
    } catch (e) {
      entry.dead = true;
      throw new Error(`YouTube : ${e.message}`);
    }
  });
  entry.job.catch(() => {});
  found.set(id, entry);
  return entry.job;
}

function fromYoutube(id) {
  return fill(`yt-${id}`, async (tmp) => {
    const json = await lookup(id);
    const list = tmp.replace(/\.mp4$/, '.info');
    const get = (from) => run(EXE, [...ytArgs(), '--max-filesize', String(MAX_VIDEO), '--merge-output-format', 'mp4', '--ppa', 'Merger+ffmpeg_o:-movflags +faststart', '--print', 'after_move:%(duration)s %(height)s', '-o', tmp, ...from], FILL_TIMEOUT);
    fs.writeFileSync(list, json);
    let r = await get(['--load-info-json', list]);
    // Adresses refusees (expirees, autre adresse IP) : tout est redemande, une fois.
    if (!fs.existsSync(tmp) && !r.killed) r = await get(['--', watch(id)]);
    found.delete(id);
    if (!fs.existsSync(tmp)) throw new Error(`YouTube : ${reason(r)}`);
    const [duration, height] = r.out.trim().split(/\s+/).map(Number);
    return { source: 'YouTube', duration: Math.round(duration * 1000) || undefined, height: height || undefined };
  });
}

// Recherche YouTube quand TMDB n'a pas de version dans la langue des fiches (titres recents surtout).
const SEARCH = { fr: 'bande-annonce VF', es: 'tráiler castellano', de: 'Trailer Deutsch', it: 'trailer italiano' };
const searches = new Map(); // titre -> { at, job, id }

const plain = (s) => ` ${String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** La video trouvee est-elle bien la bande-annonce doublee de ce titre ? Dans le doute, non. */
function matches(d, v) {
  const title = plain(d.Name);
  if (!require('./tmdb').isDubbed(v.title) || !(v.duration >= 40 && v.duration <= 300)) return false;
  if (!/trailer|tr[áa]iler|bande[ -]?annonce|teaser/i.test(v.title) || /react|r[ée]action|analyse|parod|fan[ -]?made|concept/i.test(v.title)) return false;
  // Le titre ouvre le nom de la video (« DUNE » n'est pas « Les enfants de Dune »).
  if (title.length < 4 || !plain(v.title).startsWith(title)) return false;
  // Une suite (« Dune 2 », « Dune : Deuxième partie ») n'est pas le premier film.
  if (/^([2-9]|ii|iii|iv|vi|part|partie|chapitre|deuxieme|troisieme|teil|parte)\b/.test(plain(v.title).slice(title.length))) return false;
  // L'annee doit correspondre ; sans annee, seuls les titres assez longs sont surs. Celle d'une serie
  // est celle de son debut : une saison plus recente convient.
  const rest = v.title.slice(Math.min(v.title.length, d.Name.length));
  const year = Number(/\b((?:19|20)\d\d)\b/.exec(rest)?.[1]);
  if (!year || !d.ProductionYear) return title.trim().split(' ').length >= 3;
  return d.Type === 'Series' ? year >= d.ProductionYear - 1 : Math.abs(year - d.ProductionYear) <= 1;
}

/** Id YouTube d'une bande-annonce doublee, ou null. Garde un jour en memoire. */
function searchDubbed(d) {
  const words = SEARCH[require('./tmdb').iso()];
  if (!words || !d.Name) return Promise.resolve(null);
  const hit = searches.get(d.Id);
  if (hit && Date.now() - hit.at < (hit.failed ? RETRY : PLEX_TTL)) return hit.job;
  if (searches.size >= 500) searches.clear();
  const entry = { at: Date.now(), id: null };
  const args = ['--ignore-config', '--no-warnings', '--socket-timeout', '10', '--cache-dir', path.join(TOOLS, 'cache'), '--flat-playlist', '-J', '--', `ytsearch8:${d.Name} ${d.ProductionYear || ''} ${words}`];
  entry.job = run(EXE, args, 15000).then((r) => {
    try {
      const list = r.ok ? JSON.parse(r.out).entries || [] : null;
      if (!list) throw new Error(reason(r));
      // Une vraie bande-annonce avant un teaser.
      const ok = list.filter((v) => /^[\w-]{11}$/.test(v.id) && v.title && matches(d, v));
      entry.id = (ok.find((v) => !/teaser/i.test(v.title)) || ok[0])?.id || null;
    } catch (e) {
      entry.failed = true;
      warn('recherche YouTube :', e.message);
    }
    return entry.id;
  });
  searches.set(d.Id, entry);
  return entry.job;
}

/** Cette video YouTube est-elle dans la langue des fiches ? */
const inLanguage = (d, id) => searches.get(d.Id)?.id === id || (d.RemoteTrailers || []).some((t) => t.dubbed && t.Url.endsWith(`=${id}`));

const hasDubbed = (d) => (d.RemoteTrailers || []).some((t) => t.dubbed);

/** Videos a essayer, dans l'ordre : langue des fiches (TMDB, sinon recherche), puis le reste. */
async function candidates(d) {
  if (youtubeIds(d).length && !hasDubbed(d)) await searchDubbed(d);
  return knownIds(d);
}

/** Pareil, avec ce qui est deja connu. */
function knownIds(d) {
  const extra = !hasDubbed(d) && searches.get(d.Id)?.id;
  return extra ? [...new Set([extra, ...youtubeIds(d)])] : youtubeIds(d);
}

const LINGER = 1200; // une fiche quittee avant n'est pas cherchee
const latest = new Map(); // personne -> derniere fiche ouverte
let queue = Promise.resolve();

/**
 * Fiche ouverte : trouve d'avance les adresses de sa bande-annonce YouTube, pour un lancement plus
 * rapide. Aucune video n'est telechargee ; une recherche a la fois, et seulement pour la fiche restee ouverte.
 */
function ahead(who, d) {
  if (!ytdlpReady()) return;
  latest.set(who, d.Id);
  if (!youtubeIds(d).length) return;
  setTimeout(() => {
    queue = queue.then(async () => {
      if (latest.get(who) !== d.Id) return;
      const x = await plexTrailer(d);
      if (x?.inLanguage) return; // celle de Plex sera lue
      for (const id of await candidates(d)) {
        if (x && !inLanguage(d, id)) return;
        if (latest.get(who) !== d.Id || fills.has(`yt-${id}`) || cached(`yt-${id}`)) return;
        if (await lookup(id).then(() => true, () => false)) return;
      }
    });
  }, LINGER).unref();
}

// ---- Plex, si le compte y a droit ----------------------------------------------------------------

const PROVIDER = 'https://metadata.provider.plex.tv';

/** Le compte rattache a-t-il les bandes-annonces de Plex ? (liste de plex.tv, jamais supposee) */
function plexAllowed() {
  return !!config.get().plex.serverToken && require('./plex/auth').ownerFeatures().includes('trailers');
}

/** Source Plex utilisable et activee dans l'admin. */
const plexReady = () => plexAllowed() && config.get().settings.trailersPlex !== false;

function provider(url, redirect = 'follow') {
  const p = config.get().plex;
  return fetch(new URL(url, PROVIDER), { redirect, headers: { Accept: 'application/json', 'X-Plex-Token': p.serverToken, 'X-Plex-Client-Identifier': p.machineId, 'X-Plex-Language': require('./tmdb').iso() }, signal: AbortSignal.timeout(8000) });
}

const plexMemo = new Map();

/** Bande-annonce de Plex pour un titre : { id, media }, ou null. Gardee un jour en memoire. */
function plexTrailer(d) {
  const tmdb = d.ProviderIds?.Tmdb;
  if (!tmdb || !plexReady()) return Promise.resolve(null);
  const type = d.Type === 'Series' ? 'show' : 'movie';
  const key = `${require('./tmdb').iso()}:${type}:${tmdb}`;
  const hit = plexMemo.get(key);
  if (hit && Date.now() - hit.at < PLEX_TTL) return hit.job;
  if (plexMemo.size > 2000) plexMemo.clear();
  const job = (async () => {
    const list = async (url) => {
      const r = await provider(url);
      if (r.status === 404) return [];
      if (!r.ok) throw new Error(`Plex répond ${r.status}`);
      return (await r.json()).MediaContainer?.Metadata || [];
    };
    const found = (await list(`/library/metadata/matches?type=${type === 'show' ? 2 : 1}&guid=${encodeURIComponent(`tmdb://${tmdb}`)}`)).find((m) => m.type === type);
    const id = /^plex:\/\/\w+\/([0-9a-f]{24})$/.exec(found?.guid || '')?.[1];
    if (!id) return null;
    const all = (await list(`/library/metadata/${id}/extras`)).filter((x) => x.subtype === 'trailer' && bestMedia(x));
    const own = all.filter(spoken);
    const extra = own.find((x) => !/teaser/i.test(x.title || '')) || own[0] || all[0];
    return extra ? { id: `${id}-${crypto.createHash('sha1').update(String(extra.ratingKey || extra.key)).digest('hex').slice(0, 10)}`, media: bestMedia(extra), duration: extra.duration, inLanguage: own.length > 0 } : null;
  })().catch((e) => {
    plexMemo.delete(key);
    warn('bande-annonce de Plex illisible :', e.message);
    return null;
  });
  plexMemo.set(key, { at: Date.now(), job });
  return job;
}

/** Bande-annonce de Plex parlee dans la langue des fiches : piste audio d'abord, sinon le nom (« French Trailer »). */
function spoken(x) {
  const { iso, isDubbed } = require('./tmdb');
  const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(iso()).toLowerCase();
  const audio = (x.Media || []).flatMap((m) => (m.Part || []).flatMap((p) => (p.Stream || []).filter((s) => s.streamType === 2)));
  const known = audio.filter((s) => s.languageTag || s.language);
  if (known.length) return known.some((s) => String(s.languageTag || '').toLowerCase().split('-')[0] === iso() || String(s.language || '').toLowerCase().startsWith(name));
  return iso() === 'en' || isDubbed(x.title) || String(x.title || '').toLowerCase().includes(`(${name} `);
}

/** Meilleure version MP4 lisible partout, 1080p au plus. */
function bestMedia(x) {
  const ok = (x.Media || []).filter((m) => (m.container || 'mp4') === 'mp4' && (m.videoCodec || 'h264') === 'h264' && (m.height || 0) <= 1088 && (m.Part?.[0]?.key || m.url));
  return ok.sort((a, b) => (b.height || 0) - (a.height || 0) || (b.bitrate || 0) - (a.bitrate || 0))[0];
}

function fromPlex(x) {
  return fill(`plex-${x.id}`, async (tmp) => {
    let url = x.media.url;
    const part = x.media.Part?.[0]?.key;
    if (part) {
      // Le jeton ne va qu'a Plex : la redirection vers la video est suivie sans lui.
      const r = /^https:/.test(part) ? null : await provider(part, 'manual');
      url = r ? r.headers.get('location') || url : part;
    }
    if (!/^https:\/\//.test(url || '')) throw new Error('Plex : vidéo indisponible');
    const res = await get(url, { signal: AbortSignal.timeout(FILL_TIMEOUT) });
    if (!/^(video|application\/octet)/.test(res.headers.get('content-type') || '')) throw new Error('Plex : ce n’est pas une vidéo');
    await saveTo(res, tmp, MAX_VIDEO);
    return { source: 'Plex', duration: x.duration || x.media.duration, height: x.media.height };
  });
}

// ---- Pour les fiches ---------------------------------------------------------------------------------

/** Le titre a-t-il une bande-annonce lisible ? Reponse rapide : la fiche n'attend pas Plex longtemps. */
async function available(d) {
  if (ytdlpReady() && youtubeIds(d).length) return true;
  if (!plexReady()) return false;
  return !!(await Promise.race([plexTrailer(d), new Promise((r) => setTimeout(r, 1200, null).unref())]));
}

/**
 * Prepare la bande-annonce d'un titre : { file, duration, height, source }. La langue des fiches passe
 * avant tout (Plex, puis YouTube), ensuite les autres langues dans le meme ordre.
 */
async function prepare(d) {
  let last = new Error('aucune bande-annonce');
  const x = await plexTrailer(d);
  const plex = x ? [() => fromPlex(x)] : [];
  const ids = ytdlpReady() && !x?.inLanguage ? await candidates(d) : ytdlpReady() ? knownIds(d) : [];
  const yt = (ok) => ids.filter((id) => inLanguage(d, id) === ok).map((id) => () => fromYoutube(id));
  const tries = x?.inLanguage ? [...plex, ...yt(true), ...yt(false)] : [...yt(true), ...plex, ...yt(false)];
  for (const go of tries) {
    try {
      return await go();
    } catch (e) {
      last = e;
      if (e.message !== 'échec récent') warn(e.message);
    }
  }
  throw last;
}

/** Infos deja connues de la bande-annonce (duree, definition), sans rien lancer. */
function known(d) {
  for (const id of knownIds(d)) {
    const c = cached(`yt-${id}`) || found.get(id)?.info;
    if (c) return c;
  }
  return null;
}

/** Etat pour l'admin. */
function view() {
  const i = installed();
  return { enabled: !!config.get().settings.trailersYtdlp, supported: !!asset(), installed: !!i, version: i?.version || '', installedAt: i?.at || null, installing: !!installing, ffmpeg: !!require('./transcode/ffmpeg').status().path, plex: plexAllowed() ? 'on' : config.get().plex.serverToken && !require('./plex/auth').featuresKnown() ? 'checking' : 'off', auto: !!config.get().settings.trailersYtdlpAuto, plexEnabled: config.get().settings.trailersPlex !== false, cache: { ...cacheSize(), max: maxCache() } };
}

module.exports = { autoUpdate, clearCache, trim, install, view, available, prepare, known, ahead };
