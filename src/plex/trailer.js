// Bande-annonce d'un titre, envoyee comme un extra Plex : un clip a son propre numero, rattache au
// film ou a la serie. La video (voir trailers.js) est preparee quand la personne la lance ; seule son
// adresse est cherchee pendant que la fiche est ouverte. L'app ne la compte pas comme une lecture du titre.
const { send } = require('./encode');
const keys = require('./keys');
const trailers = require('../trailers');
const jlib = require('../jellyfin/library');

const BASE = 900000000; // numero du clip = BASE + numero du titre (reste sous 2^31, limite des apps)
const DURATION = 150000; // duree annoncee tant que la video n'est pas prete
const DECISION_WAIT = 8000; // les apps abandonnent une decision vers 10 s
const LIB = { allowSync: false, identifier: 'com.plexapp.plugins.library' };

const parentOf = (n) => (n > BASE && n < 2 * BASE ? n - BASE : null);
const clipIn = (v) => {
  let s = String(v || '');
  try {
    s = decodeURIComponent(s);
  } catch {
    /* deja decode */
  }
  return parentOf(Number(/\/library\/metadata\/(\d+)/.exec(s)?.[1]));
};

/**
 * Clip Plex. m : fiche Plex du titre ; info : video prete ({ duration, height }), si elle l'est.
 * Les types comptent : une app refuse toute la fiche pour un 1 a la place de true.
 */
function clipOf(m, info) {
  const n = BASE + Number(m.ratingKey);
  const duration = info?.duration || DURATION;
  const height = info?.height || 1080;
  const width = Math.round((height * 16) / 9);
  return {
    _el: 'Video',
    ratingKey: String(n),
    key: `/library/metadata/${n}`,
    guid: `com.plexapp.agents.none://trailer-${n}`,
    type: 'clip',
    subtype: 'trailer',
    extraType: 1,
    title: require('./library').label('trailer'),
    year: m.year,
    duration,
    parentRatingKey: m.ratingKey,
    parentKey: `/library/metadata/${m.ratingKey}`,
    parentTitle: m.title,
    thumb: m.art || m.thumb,
    art: m.art,
    addedAt: m.addedAt,
    librarySectionID: m.librarySectionID,
    librarySectionKey: m.librarySectionKey,
    librarySectionTitle: m.librarySectionTitle,
    Media: [{
      id: n, duration, bitrate: 4000, width, height, aspectRatio: 1.78, audioChannels: 2, audioCodec: 'aac', videoCodec: 'h264', videoResolution: String(height), container: 'mp4', videoFrameRate: '24p', optimizedForStreaming: true,
      Part: [{
        id: n, key: `/trailers/${n}/file.mp4`, duration, file: `/trailers/${n}.mp4`, container: 'mp4', accessible: true, exists: true, optimizedForStreaming: true,
        Stream: [
          { id: n + 1e8, streamType: 1, default: true, selected: true, codec: 'h264', index: 0, bitrate: 3800, width, height, frameRate: 24, displayTitle: `${height}p (H.264)` },
          { id: n + 2e8, streamType: 2, default: true, selected: true, codec: 'aac', index: 1, channels: 2, bitrate: 128, displayTitle: 'AAC Stereo' }
        ]
      }]
    }]
  };
}

/** Ajoute la bande-annonce a la fiche Plex m du titre d (film ou serie), s'il y en a une. */
async function attach(m, d) {
  if ((d.Type !== 'Movie' && d.Type !== 'Series') || !(await trailers.available(d).catch(() => false))) return;
  const clip = clipOf(m, trailers.known(d));
  m.primaryExtraKey = clip.key;
  m.Extras = { size: 1, Metadata: [clip] };
}

/** Titre (fiche Jellyfin d, fiche Plex m) du numero n, vu par le profil de la demande. */
async function titleOf(req, n) {
  const uuid = n && keys.uuidOf(n);
  const d = uuid && (await jlib.itemDto(req.profile, uuid));
  return d && (d.Type === 'Movie' || d.Type === 'Series') ? { d, m: require('./library').toMeta(d) } : null;
}

const within = (job, ms) => Promise.race([job, new Promise((r) => setTimeout(r, ms, null).unref())]);

function routes(app) {
  // Demande sur un clip : fn(req, res, titre) ; les autres passent aux routes habituelles.
  const on = (numberOf, fn) => async (req, res, next) => {
    const n = numberOf(req);
    if (!n) return next();
    try {
      const x = await titleOf(req, n);
      if (!x) return res.status(404).end();
      await fn(req, res, x);
    } catch (e) {
      console.warn(new Date().toISOString(), '[bande-annonce]', e.message);
      if (!res.headersSent) res.status(404).end();
    }
  };
  const queue = (req, res, { d, m }) => {
    const c = clipOf(m, trailers.known(d));
    const id = Number(c.ratingKey);
    send(req, res, { ...LIB, size: 1, playQueueID: id, playQueueSelectedItemID: id, playQueueSelectedItemOffset: 0, playQueueSelectedMetadataItemID: c.ratingKey, playQueueShuffled: false, playQueueSourceURI: `library://x/item/${encodeURIComponent(c.key)}`, playQueueTotalCount: 1, playQueueVersion: 1, Metadata: [{ ...c, playQueueItemID: id }] });
  };

  app.get('/library/metadata/:n', on((req) => parentOf(Number(req.params.n)), (req, res, { d, m }) => send(req, res, { ...LIB, Metadata: [clipOf(m, trailers.known(d))] })));
  app.get('/library/metadata/:n/extras', on((req) => (/^\d+$/.test(req.params.n) && Number(req.params.n) < BASE ? Number(req.params.n) : null), async (req, res, { d, m }) => {
    await attach(m, d);
    send(req, res, { ...LIB, Metadata: m.Extras?.Metadata || [] });
  }));

  app.post('/playQueues', on((req) => clipIn(req.query.uri) || clipIn(req.query.key), (req, res, x) => {
    trailers.prepare(x.d).catch(() => {}); // de l'avance sur la decision, qui suit
    queue(req, res, x);
  }));
  app.get('/playQueues/:id', on((req) => parentOf(Number(req.params.id)), queue));

  app.get('/video/:/transcode/universal/decision', on((req) => clipIn(req.query.path) || clipIn(req.query.key), async (req, res, { d, m }) => {
    // Prete a temps : vraies duree et definition. Sinon l'app l'attend en ouvrant la video.
    let why = '';
    const info = await within(trailers.prepare(d), DECISION_WAIT).catch(() => ((why = require('./library').label('trailerFailed')), null));
    const c = clipOf(m, info);
    const codes = why
      ? { generalDecisionCode: 2000, generalDecisionText: why, directPlayDecisionCode: 3000, directPlayDecisionText: why, transcodeDecisionCode: 4000, transcodeDecisionText: why }
      : { generalDecisionCode: 1000, generalDecisionText: 'Direct play OK.', directPlayDecisionCode: 1000, directPlayDecisionText: 'Direct play OK.' };
    const [media] = c.Media;
    send(req, res, { ...LIB, ...codes, Metadata: [{ ...c, Media: [{ ...media, selected: true, Part: [{ ...media.Part[0], decision: 'directplay', selected: true }] }] }] });
  }));

  app.get('/trailers/:n/file.mp4', on((req) => parentOf(Number(req.params.n)), async (req, res, { d }) => {
    const v = await trailers.prepare(d);
    if (req.destroyed) return;
    res.type('video/mp4').sendFile(v.file, { dotfiles: 'allow', cacheControl: false }, () => {});
  }));
}

module.exports = { attach, routes };
