// Diffusion HLS des versions qu'une app ne lit pas telles quelles (voir decide.js), sur le modele
// de Polyfin et de Jellyfin : FFmpeg lit la source par le flux de Stremfin (memes routes : proxy,
// proxy, en-tetes), copie la video et le son quand l'app les lit, convertit le reste (son en AAC,
// image en H.264 sur la carte graphique si possible), et ecrit des segments de 6 s.
// La liste des segments couvre toute la duree des le depart (lecture "VOD") ; un segment demande
// loin de ce qu'ecrit FFmpeg (avance rapide, reprise) relance FFmpeg a partir de lui.
// Une session sans demande depuis 2 minutes, ou dont la lecture s'arrete, est fermee.
// Chaines en direct (IPTV, opts.live) : pas de duree ni d'avance rapide ; FFmpeg ecrit une fenetre
// glissante de segments de 2 s (les plus vieux effaces) et la liste servie est la sienne. La
// session se ferme apres une minute sans demande.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const config = require('../config');
const ffmpeg = require('./ffmpeg');

const SEGMENT = 6;
// Image copiee : FFmpeg ne coupe qu'aux images cles du fichier, espacees de 10 s au plus d'habitude.
// Des segments plus courts prendraient du retard sur la liste (sauts et fin du film fausses).
const COPY_SEGMENT = 12;
const lengthOf = (s) => (s.decision.copyVideo ? COPY_SEGMENT : SEGMENT);
const LIVE_SEGMENT = 2; // court : l'app attend 2 segments avant la premiere image
const IDLE = 120e3;
const LIVE_IDLE = 60e3;
const FRESH = 10e3;
// Un segment demande au-dela de ce nombre devant FFmpeg (ou avant son depart) le relance.
const AHEAD = 2; // saut plus loin : FFmpeg repart a cet endroit (attendre serait plus long, et les apps abandonnent vers 8 s)
const DIR = path.join(config.DATA_DIR, 'transcodes');
const PORT = Number(process.env.PORT) || 8096;

function log(...args) {
  console.log(new Date().toISOString(), '[hls]', ...args);
}

const activity = () => require('../activity');
const sessions = new Map();

// Dossier de travail vide au demarrage (restes d'une session coupee).
try {
  fs.rmSync(DIR, { recursive: true, force: true });
} catch {}

/** Nombre de conversions en cours (FFmpeg lances). Image et son copies : presque sans cout, pas comptes. */
function running() {
  return [...sessions.values()].filter((s) => s.proc && !(s.decision.copyVideo && s.decision.copyAudio)).length;
}

/** Une nouvelle conversion peut-elle demarrer ? (FFmpeg pret, limite de sessions) */
function available({ copyOnly = false } = {}) {
  const s = config.get().settings;
  // Conversion desactivee : seul le reconditionnement en HLS (image et son copies, sans rien
  // convertir) reste permis, pour les apps qui exigent du HLS (TV en direct des apps Emby).
  return (s.transcodeMode !== 'off' || copyOnly) && ffmpeg.status().ok && (copyOnly || running() < Math.max(1, Number(s.transcodeMaxSessions) || 2));
}

/** Une session peut-elle demarrer FFmpeg ? (reconditionnement seul permis sans conversion) */
function allowed(s) {
  return available({ copyOnly: !!(s.decision.copyVideo && s.decision.copyAudio) });
}

/**
 * Prepare une session et renvoie son adresse (TranscodingUrl). opts : itemUuid, msid, token,
 * container (de la source), runtime (s, d'apres la fiche), decision (decide.js), audio (piste
 * MediaStream choisie), video (piste video), profileId, name (pour le journal).
 */
function prepare(opts) {
  const id = crypto.randomBytes(16).toString('hex');
  const t = opts.decision.transcoding;
  const session = {
    id,
    viewer: activity().viewer(),
    ...opts,
    fmp4: t.container === 'mp4',
    dir: path.join(DIR, id),
    duration: 0,
    durationReady: null,
    proc: null,
    start: 0,
    written: -1,
    createdAt: Date.now(),
    lastRequest: Date.now(),
    lastSegment: 0,
    live: !!opts.live
  };
  sessions.set(id, session);
  const what = [opts.decision.copyVideo ? 'image copiée' : 'image convertie', opts.decision.copyAudio ? 'son copié' : 'son converti'].join(', ');
  log(`${opts.name} : ${opts.light ? 'version plus légère' : 'conversion'} préparée (${what} ; ${opts.decision.reasons.join(', ')})`);
  return `/Videos/${opts.itemUuid}/hls/${id}/master.m3u8`;
}

/** Session par son id. res : reponse envoyee a l'app (la lecture est alors comptee en cours). */
function get(id, res) {
  const s = sessions.get(String(id || ''));
  if (s) s.lastRequest = Date.now();
  if (s && res) activity().touch(s.viewer, s.itemUuid, { res });
  return s || null;
}

/** Adresse du flux de Stremfin que FFmpeg lit (memes routes que les apps). */
function inputUrl(s) {
  if (s.input) return s.input;
  return `http://127.0.0.1:${PORT}/Videos/${s.itemUuid}/stream?static=true&mediaSourceId=${encodeURIComponent(s.msid)}&api_key=${encodeURIComponent(s.token)}&relay=1`;
}

/** Duree de la source : ffprobe, sinon la duree de la fiche. */
function durationOf(s) {
  if (s.live) return Promise.resolve(0);
  if (!s.durationReady) {
    s.durationReady = ffmpeg
      .measure(inputUrl(s))
      .catch(() => ({ duration: 0, fps: 0 }))
      .then(async ({ duration: d, fps }) => {
        s.fps = fps;
        s.duration = d || s.runtime || 7200;
        if (s.replay && s.runtime) await byPosition(s, d);
        return s.duration;
      });
  }
  return s.durationReady;
}

/**
 * Replay IPTV : recherche par position dans le fichier (le debit de ces archives est regulier).
 * Chercher par heure demande a FFmpeg des centaines de petites lectures chez le fournisseur, et
 * tombe n'importe ou quand l'horloge du flux repart de zero en plein programme (encodeur relance).
 * La duree mesuree est alors absurde (22 h pour 65 min) : on la garde si le debit qu'elle donne est
 * celui d'une video, sinon c'est la duree du guide.
 */
async function byPosition(s, measured) {
  let size = 0;
  try {
    const { res } = await require('../http').request(inputUrl(s), { headers: { range: 'bytes=0-0' }, timeout: 15000 });
    size = Number(String(res.headers['content-range'] || '').split('/')[1]) || 0;
    res.destroy();
  } catch {}
  if (!size) return;
  s.byteSize = size;
  const rate = measured ? (size * 8) / measured : 0;
  const longer = measured > s.runtime * 1.25 + 300 && rate < 500e3;
  const shorter = measured < s.runtime * 0.5 && rate > 15e6;
  if (!longer && !shorter) return;
  s.duration = s.runtime;
  log(`${s.name} : horloge du flux coupée, durée du guide (${Math.round(s.runtime / 60)} min)`);
}

function segments(s) {
  return Math.max(1, Math.ceil(s.duration / lengthOf(s)));
}

/** Liste principale (une seule variante). La cadence permet a la TV de s'y caler (24 im/s sans a-coups). */
async function master(s) {
  await durationOf(s);
  const { width, height } = sizeFor(s);
  const bandwidth = s.decision.copyVideo ? Math.max(2e6, Number(s.bitrate) || 8e6) : targetBitrate(s) + 400000;
  return ['#EXTM3U', `#EXT-X-STREAM-INF:BANDWIDTH=${Math.round(bandwidth)},RESOLUTION=${width || 1920}x${height || 1080}${s.fps ? `,FRAME-RATE=${s.fps.toFixed(3)}` : ''}`, `main.m3u8`, ''].join('\n');
}

/** Direct : lance FFmpeg sans attendre que l'app demande la liste. false si la conversion est refusee. */
function warm(s) {
  if (s.proc || s.everStarted) return true;
  if (!allowed(s)) return false;
  s.everStarted = true;
  startAt(s, 0);
  return true;
}

/**
 * Direct : liste de FFmpeg (fenetre glissante), servie quand elle a 2 segments (FFmpeg lance a la
 * premiere demande), ou null si FFmpeg n'en ecrit pas dans les 25 s.
 */
async function livePlaylist(s) {
  if (!warm(s)) return null;
  const file = path.join(s.dir, 'ffmpeg.m3u8');
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {}
    if ((text.match(/#EXTINF/g) || []).length >= 2) return text;
    if (!s.proc) return text || null;
    await sleep(50);
  }
  return null;
}

/** Liste des segments (toute la duree). */
async function playlist(s) {
  if (s.live) return livePlaylist(s);
  await durationOf(s);
  const n = segments(s);
  const ext = s.fmp4 ? 'mp4' : 'ts';
  const length = lengthOf(s);
  const lines = ['#EXTM3U', `#EXT-X-VERSION:${s.fmp4 ? 7 : 3}`, `#EXT-X-TARGETDURATION:${length + (s.decision.copyVideo ? 10 : 4)}`, '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:VOD'];
  if (s.fmp4) lines.push('#EXT-X-MAP:URI="init.mp4"');
  for (let i = 0; i < n; i++) {
    const d = i === n - 1 ? s.duration - length * (n - 1) : length;
    lines.push(`#EXTINF:${Math.max(0.1, d).toFixed(6)},`, `${i}.${ext}`);
  }
  lines.push('#EXT-X-ENDLIST', '');
  return lines.join('\n');
}

/** Debit video vise (bit/s) : le reglage, sans depasser ce que l'app accepte. */
function targetBitrate(s) {
  const settings = config.get().settings;
  const cap = (Number(settings.transcodeMaxBitrate) || 10) * 1e6;
  const app = Number(s.decision.transcoding.maxBitrate) || 0;
  return Math.max(1e6, Math.min(cap, app ? app - 400000 : cap));
}

/**
 * Taille d'image envoyee : celle du fichier si l'image est copiee, sinon reduite d'apres le debit,
 * comme les paliers des apps (4 Mb/s = 720p). Sans taille connue, null (reduction selon l'image).
 */
function sizeFor(s) {
  const { Width: w, Height: h } = s.video || {};
  if (s.decision.copyVideo) return { width: w, height: h };
  const b = targetBitrate(s);
  const [maxW, maxH] = b < 1.5e6 ? [854, 480] : b <= 4.2e6 ? [1280, 720] : [1920, 1080];
  if (!w || !h) return { width: null, height: null, maxW, maxH };
  const ratio = Math.min(1, maxW / w, maxH / h);
  const even = (x) => Math.max(2, Math.round((x * ratio) / 2) * 2);
  return { width: even(w), height: even(h), reduced: ratio < 1, maxW, maxH };
}

/** Ce que la session envoie a l'app (codecs, taille d'image, debit en bit/s), sans la demarrer. */
function output(id) {
  const s = sessions.get(String(id || ''));
  if (!s) return null;
  const { copyVideo, copyAudio, transcoding } = s.decision;
  const { width, height } = sizeFor(s);
  const channels = s.audio?.Channels || 2;
  return {
    copyVideo,
    copyAudio,
    lighter: !!s.light,
    videoCodec: copyVideo ? s.video?.Codec : 'h264',
    audioCodec: copyAudio ? s.audio?.Codec : 'aac',
    audioChannels: copyAudio ? channels : Math.min(channels, transcoding.maxAudioChannels || 2) > 2 ? 6 : 2,
    height: height || undefined,
    width: width || undefined,
    container: s.fmp4 ? 'mp4' : 'mpegts',
    bitrate: copyVideo ? Number(s.bitrate) || 0 : Math.round(targetBitrate(s))
  };
}

/** Arguments FFmpeg pour ecrire a partir du segment n. */
function args(s, n) {
  const enc = ffmpeg.encoder();
  const offset = n * lengthOf(s);
  const d = s.decision;
  const out = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-fflags', s.live ? '+genpts+discardcorrupt' : '+genpts'];
  const encInput = !d.copyVideo && enc ? enc.input() || [] : [];
  out.push(...encInput);
  // Image convertie : decodage par la carte graphique quand elle sait (repli automatique sur le
  // processeur sinon) ; un 4K HEVC ou AV1 decode par le processeur suit a peine le temps reel.
  // NVIDIA : l'image est aussi reduite sur la carte ; seule la petite image passe au processeur.
  const size = sizeFor(s);
  s.gpu = !d.copyVideo && !s.live && !s.noGpu && !!size.reduced && enc?.id === 'nvenc' && ffmpeg.status().cuda;
  if (s.gpu) out.push('-hwaccel', 'cuda', '-hwaccel_output_format', 'cuda');
  else if (!d.copyVideo && enc && enc.id !== 'software') out.push('-hwaccel', 'auto');
  if (offset && s.byteSize) out.push('-seekable', '0', '-offset', String(Math.floor((s.byteSize * offset) / s.duration)));
  else if (offset && !s.live) out.push('-ss', String(offset));
  // Lecture a 2 fois la vitesse de la video au plus, apres 60 s d'avance : FFmpeg ne telecharge pas
  // tout le film d'un coup (debit du debrideur, disque). Une chaine arrive deja au rythme du direct.
  if (!s.live) out.push('-readrate', '2', '-readrate_initial_burst', '60');
  else out.push('-analyzeduration', '3000000', '-probesize', '5000000');
  out.push('-i', inputUrl(s), '-map', '0:v:0?');
  if (s.audio) out.push('-map', s.live ? '0:a:0?' : `0:${s.audio.Index}`);
  out.push('-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1');
  // Image.
  if (d.copyVideo) {
    out.push('-c:v', 'copy');
    if (s.video?.Codec === 'hevc') out.push('-tag:v', 'hvc1');
  } else {
    const bitrate = Math.round(targetBitrate(s));
    const filters = [];
    // Chaine entrelacee (1080i, 576i) : desentrelacee, les navigateurs ne lisent pas l'entrelace.
    if (s.live && s.video?.IsInterlaced) filters.push('yadif');
    const hdr = s.video?.VideoRange === 'HDR' || /HDR|DOVI|HLG/.test(String(s.video?.VideoRangeType || ''));
    // Reduite avant la correction des couleurs : elle porte alors sur quatre fois moins de points.
    if (s.gpu) filters.push(`scale_cuda=${size.width}:${size.height}:format=p010le`, 'hwdownload', 'format=p010le');
    else if (size.reduced) filters.push(`scale=${size.width}:${size.height}`);
    else if (!size.width) filters.push(`scale='min(${size.maxW},iw)':-2`);
    if (hdr && ffmpeg.status().zscale) {
      // HDR vers SDR : correction des couleurs (sinon image terne et delavee).
      filters.push('zscale=t=linear:npl=100:p=bt709', 'format=gbrpf32le', 'tonemap=tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv');
    }
    filters.push('format=yuv420p');
    if (enc?.upload) filters.push(enc.upload);
    out.push('-vf', filters.join(','), '-c:v', enc ? enc.name : 'libx264', ...(enc ? enc.options(bitrate) : ['-preset', 'veryfast', '-crf', '21']).map(String));
    // Une image cle au debut de chaque segment : les segments durent exactement 6 s (2 s en direct).
    out.push('-force_key_frames', `expr:gte(t,n_forced*${s.live ? LIVE_SEGMENT : SEGMENT})`);
  }
  // Son.
  if (s.audio) {
    if (d.copyAudio) {
      out.push('-c:a', 'copy');
      // AAC d'un flux MPEG-TS (ADTS) dans des segments fMP4 : sans ce filtre, FFmpeg refuse le son
      // et n'ecrit que des segments vides.
      if (s.fmp4 && s.audio.Codec === 'aac' && (s.live || s.container === 'ts')) out.push('-bsf:a', 'aac_adtstoasc');
    } else {
      const channels = Math.min(s.audio.Channels || 2, d.transcoding.maxAudioChannels || 2) > 2 ? 6 : 2;
      out.push('-c:a', 'aac', '-ac', String(channels), '-b:a', channels > 2 ? '384k' : '192k');
    }
  }
  // Segments, numerotes a partir de n, horodates a leur place dans la video.
  const ext = s.fmp4 ? 'mp4' : 'ts';
  if (s.live) {
    // Direct : fenetre glissante de 16 segments de 2 s, les plus vieux effaces.
    out.push('-max_muxing_queue_size', '2048', '-f', 'hls', '-hls_time', String(LIVE_SEGMENT), '-hls_list_size', '16', '-start_number', '0');
    out.push('-hls_flags', 'delete_segments+temp_file+independent_segments+omit_endlist', '-hls_delete_threshold', '8');
    out.push('-hls_segment_type', s.fmp4 ? 'fmp4' : 'mpegts');
    if (s.fmp4) out.push('-hls_fmp4_init_filename', 'init.mp4');
    out.push('-hls_segment_filename', `%d.${ext}`, 'ffmpeg.m3u8');
    return out;
  }
  out.push('-max_muxing_queue_size', '2048', '-output_ts_offset', String(offset));
  out.push('-f', 'hls', '-hls_time', String(lengthOf(s)), '-hls_list_size', '0', '-start_number', String(n), '-hls_flags', 'temp_file+independent_segments');
  out.push('-hls_segment_type', s.fmp4 ? 'fmp4' : 'mpegts');
  if (s.fmp4) out.push('-hls_fmp4_init_filename', 'init.mp4');
  // Noms relatifs : FFmpeg tourne dans le dossier de la session (il y ecrit aussi init.mp4).
  out.push('-hls_segment_filename', `%d.${ext}`, 'ffmpeg.m3u8');
  // Sous-titre texte choisi (apps Plex) : ecrit a cote, dans la meme lecture du fichier, a l'heure du film.
  if (Number.isInteger(s.subtitle)) out.push('-map', `0:${s.subtitle}?`, '-c:s', 'srt', '-flush_packets', '1', '-output_ts_offset', String(offset), '-f', 'srt', subtitleFile(s));
  return out;
}

/** Sous-titre ecrit par le FFmpeg en cours (un fichier par lancement). */
function subtitleFile(s) {
  return `subs-${s.run}.srt`;
}

/** Sous-titre texte (index de la piste dans le fichier) a sortir avec la conversion d'une session. */
function withSubtitle(id, index) {
  const s = sessions.get(String(id || ''));
  if (!s || s.live) return;
  // Version plus legere : le meme sous-titre porte un autre numero dans son fichier.
  s.subtitle = s.subtitleOf ? s.subtitleOf(index) : index;
}

/**
 * Envoie le sous-titre d'une session au fil de la conversion, jusqu'a la fin du film ou de la
 * session. Un saut dans le film relance FFmpeg : la suite vient alors du nouveau fichier.
 */
async function sendSubtitle(s, res) {
  res.status(200).type('application/x-subrip; charset=utf-8').setHeader('Cache-Control', 'no-store');
  res.flushHeaders();
  let run = null;
  let pos = 0;
  while (!res.destroyed && sessions.has(s.id)) {
    if (run !== s.run) {
      run = s.run;
      pos = 0;
    }
    const done = !s.proc && s.ended;
    const data = run ? await fs.promises.readFile(path.join(s.dir, `subs-${run}.srt`)).catch(() => null) : null;
    if (data && data.length > pos) {
      res.write(data.subarray(pos));
      pos = data.length;
    }
    if (done && run === s.run) break;
    await sleep(400);
  }
  res.end();
}

function stopProcess(s) {
  if (!s.proc) return;
  const p = s.proc;
  s.proc = null;
  try {
    p.kill('SIGKILL');
  } catch {}
}

/** (Re)lance FFmpeg a partir du segment n. */
function startAt(s, n) {
  stopProcess(s);
  fs.mkdirSync(s.dir, { recursive: true });
  s.start = n;
  s.written = n - 1;
  s.run = (s.run || 0) + 1;
  s.ended = false;
  const a = args(s, n);
  const proc = spawn(ffmpeg.status().path, a, { cwd: s.dir, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  s.proc = proc;
  let err = '';
  proc.stderr.on('data', (c) => (err = (err + c).slice(-2000)));
  proc.on('exit', (code) => {
    if (s.proc !== proc) return;
    s.proc = null;
    s.ended = code === 0;
    // Fichier que la carte ne sait pas decoder : meme conversion, par le processeur.
    if (code !== 0 && s.gpu && highestWritten(s) < n) {
      s.noGpu = true;
      log(`${s.name} : la carte graphique ne sait pas réduire ce fichier, passage par le processeur`);
      return startAt(s, n);
    }
    if (code !== 0) log(`${s.name} : FFmpeg arrêté (code ${code}) ${err.trim().split('\n').pop() || ''}`);
  });
  log(s.live ? `${s.name} : FFmpeg démarre (direct)` : `${s.name} : FFmpeg démarre au segment ${n} (${n * lengthOf(s)} s)`);
}

/** Fichier d'un segment ecrit (FFmpeg l'ecrit sous un nom temporaire puis le renomme). */
function segmentFile(s, n) {
  return path.join(s.dir, `${n}.${s.fmp4 ? 'mp4' : 'ts'}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Plus haut segment fini dans le dossier (a partir du depart de FFmpeg). */
function highestWritten(s) {
  while (fs.existsSync(segmentFile(s, s.written + 1))) s.written++;
  return s.written;
}

/**
 * Chemin du segment n une fois ecrit (en relancant FFmpeg s'il est loin), ou null si la
 * conversion echoue ou tarde plus de 40 s.
 */
async function segment(s, n) {
  if (s.live) {
    // Direct : le segment est ecrit par le FFmpeg en cours (jamais relance a un autre endroit).
    s.lastSegment = Math.max(s.lastSegment, n);
    const file = segmentFile(s, n);
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (fs.existsSync(file)) return file;
      if (!s.proc) return null;
      await sleep(150);
    }
    return null;
  }
  await durationOf(s);
  if (n < 0 || n >= segments(s)) return null;
  s.lastSegment = n;
  const file = segmentFile(s, n);
  if (fs.existsSync(file)) return file;
  const written = s.proc ? highestWritten(s) : -1;
  if (!s.proc || n < s.start || n > written + AHEAD) {
    if (!s.proc && !allowed(s) && !s.everStarted) return null;
    s.everStarted = true;
    startAt(s, n);
  }
  const deadline = Date.now() + 40000;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) return file;
    if (!s.proc) {
      // FFmpeg fini ou arrete : le segment existe peut-etre, sinon c'est la fin.
      return fs.existsSync(file) ? file : null;
    }
    await sleep(150);
  }
  return null;
}

/** Taille d'un fichier, 0 s'il n'existe pas. */
function sizeOf(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

/**
 * Segment d'initialisation (fMP4). FFmpeg cree init.mp4 vide des son depart et ne l'ecrit qu'avec
 * le premier segment : on attend qu'il soit rempli (un init vide rend tous les segments illisibles).
 */
async function init(s) {
  const file = path.join(s.dir, 'init.mp4');
  if (!s.proc && !sizeOf(file)) {
    s.everStarted = true;
    startAt(s, s.lastSegment || 0);
  }
  const deadline = Date.now() + 40000;
  while (Date.now() < deadline) {
    if (sizeOf(file) > 0) return file;
    if (!s.proc) return null;
    await sleep(150);
  }
  return null;
}

function close(s, why) {
  stopProcess(s);
  sessions.delete(s.id);
  setTimeout(() => {
    try {
      fs.rmSync(s.dir, { recursive: true, force: true });
    } catch {}
  }, 1000);
  if (s.everStarted) log(`${s.name} : conversion terminée (${why})`);
}

/**
 * Ferme les sessions d'une lecture arretee. device : seulement celles de cet appareil (un autre peut
 * lire le meme titre). Une session a peine preparee et pas encore lue est gardee : en changeant de
 * qualite, l'app demande la nouvelle conversion avant d'annoncer l'arret de l'ancienne lecture.
 */
function stopFor({ itemUuid, profileId, sessionId, device } = {}) {
  const now = Date.now();
  for (const s of sessions.values()) {
    if (sessionId && s.id === sessionId) {
      close(s, 'lecture arrêtée');
      continue;
    }
    if (!itemUuid || s.itemUuid !== itemUuid || (profileId && s.profileId !== profileId)) continue;
    if (device && s.viewer?.device && s.viewer.device !== device) continue;
    if (!s.everStarted && !s.proc && now - s.createdAt < FRESH) continue;
    close(s, 'lecture arrêtée');
  }
}

// Menage : sessions inactives, et segments deja lus (on garde les 10 derniers).
setInterval(() => {
  const now = Date.now();
  for (const s of sessions.values()) {
    if (now - s.lastRequest > (s.live ? LIVE_IDLE : IDLE)) {
      close(s, 'inactive');
      continue;
    }
    try {
      if (s.live) continue;
      for (const f of fs.readdirSync(s.dir)) {
        const n = parseInt(f, 10);
        if (Number.isFinite(n) && n < s.lastSegment - 10) fs.unlinkSync(path.join(s.dir, f));
      }
    } catch {}
  }
}, 30000).unref();

// Stremfin s'arrete : ses FFmpeg aussi (sous Windows, un processus enfant survit a son parent).
for (const sig of ['exit', 'SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    for (const s of sessions.values()) stopProcess(s);
    if (sig !== 'exit') process.exit(0);
  });
}

/** Conversion qu'un appareil est en train de lire pour un titre. Une session seulement preparee ne compte pas. */
function lastOf(profileId, device, uuid) {
  const mine = [...sessions.values()].filter(
    (s) => (s.everStarted || s.proc) && s.profileId === profileId && (!s.viewer || !device || s.viewer.device === device) && activity().same(s.itemUuid, uuid)
  );
  return mine.length ? mine.reduce((a, b) => (b.lastRequest > a.lastRequest ? b : a)) : null;
}

/** Version plus legere lue a la place d'un transcodage (source), ou null. */
const lightOf = (profileId, device, uuid) => lastOf(profileId, device, uuid)?.light || null;

/**
 * Comment un appareil lit un titre, pour "Lecture en cours" : conversion que l'app est en train de
 * lire, ou null (fichier envoye tel quel).
 */
function methodOf(profileId, device, uuid) {
  const s = lastOf(profileId, device, uuid);
  if (!s) return null;
  const { copyVideo, copyAudio, transcoding, reasons } = s.decision;
  const change = (from, to) => ({ from: String(from || '').toLowerCase() || null, to });
  return {
    video: copyVideo ? null : change(s.video?.Codec, transcoding.videoCodec),
    audio: copyAudio ? null : change(s.audio?.Codec, transcoding.audioCodec),
    reasons: reasons || [],
    lighter: !!s.light
  };
}

/** Sessions en cours (pour l'admin). */
function list() {
  return [...sessions.values()].map((s) => ({ name: s.name, converting: !!s.proc, copyVideo: s.decision.copyVideo, copyAudio: s.decision.copyAudio, reasons: s.decision.reasons, segment: s.lastSegment }));
}

module.exports = { warm, prepare, get, master, playlist, segment, init, stopFor, available, running, list, withSubtitle, sendSubtitle, output, methodOf, lightOf, SEGMENT };
