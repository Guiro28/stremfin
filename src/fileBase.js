// Base des fichiers deja lus : ce que le serveur apprend en servant les fiches de tous les profils.
//   file_tracks   : pistes et chapitres d'un fichier, lus une fois pour toutes. Complete le catalogue
//                   Alkodiques, qui ne connait pas les pistes de tous ses fichiers.
//   file_versions : fichiers d'un addon montres sur la fiche d'un titre. Elle les propose tout de suite
//                   la fois suivante, pendant que l'addon redonne ses liens.
// Aucun lien ni en-tete n'est garde : ils expirent et appartiennent au compte de chacun. Un fichier
// d'addon n'est propose qu'aux profils qui ont ce meme addon ; ses pistes servent a tous.
const crypto = require('crypto');
const { db } = require('./db');

db.exec(`
  CREATE TABLE IF NOT EXISTS file_tracks (
    file     TEXT PRIMARY KEY,
    tracks   TEXT NOT NULL,
    chapters TEXT NOT NULL,
    at       INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS file_versions (
    uuid  TEXT NOT NULL,
    addon TEXT NOT NULL,
    file  TEXT NOT NULL,
    data  TEXT NOT NULL,
    at    INTEGER NOT NULL,
    PRIMARY KEY (uuid, addon, file)
  );
`);

const DAY = 864e5;
// Version pas revue chez son addon depuis ce delai : plus proposee.
const KEEP = 30 * DAY;
const MAX_FILES = 50000;

const q = {
  get: db.prepare('SELECT tracks, chapters FROM file_tracks WHERE file = ?'),
  put: db.prepare('INSERT INTO file_tracks (file, tracks, chapters, at) VALUES (?, ?, ?, ?) ON CONFLICT(file) DO UPDATE SET tracks = excluded.tracks, chapters = excluded.chapters, at = excluded.at'),
  versions: db.prepare('SELECT addon, file, data FROM file_versions WHERE uuid = ? AND at > ?'),
  has: db.prepare('SELECT at FROM file_versions WHERE uuid = ? AND addon = ? AND file = ?'),
  add: db.prepare('INSERT INTO file_versions (uuid, addon, file, data, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(uuid, addon, file) DO UPDATE SET data = excluded.data, at = excluded.at'),
  of: db.prepare('SELECT file, at FROM file_versions WHERE uuid = ? AND addon = ?'),
  seen: db.prepare('UPDATE file_versions SET at = ? WHERE uuid = ? AND addon = ? AND file = ?'),
  drop: db.prepare('DELETE FROM file_versions WHERE uuid = ? AND addon = ? AND file = ?'),
  countAlko: db.prepare("SELECT COUNT(*) AS n FROM file_tracks WHERE file >= 'alko:' AND file < 'alko;'"),
  countVersions: db.prepare('SELECT COUNT(DISTINCT file) AS n FROM file_versions')
};

const hash = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 32);

/** Addon d'un profil : celui de la bibliotheque du serveur (commun), ou l'adresse personnelle (hachee). */
const addonKey = (a) => hash(a.lib || a.url);

/**
 * Identite d'un fichier donne par un addon, meme quand son lien change : hash du torrent et nom (un
 * torrent contient parfois toute une saison), sinon nom et taille exacte. null : pas reconnaissable.
 * Le titre en fait partie : deux episodes d'un pack annonces pareil ne se melangent pas.
 */
function fileKey(uuid, stream) {
  const b = stream.behaviorHints || {};
  const name = String(b.filename || '').trim().toLowerCase();
  const torrent = /^[0-9a-f]{40}$/i.test(stream.infoHash || '') ? stream.infoHash.toLowerCase() : null;
  const inside = name || (Number.isInteger(stream.fileIdx) ? `#${stream.fileIdx}` : '');
  if (torrent && inside) return hash(`${uuid}|h|${torrent}|${inside}`);
  const size = Number(b.videoSize);
  return name && size > 0 ? hash(`${uuid}|f|${name}|${size}`) : null;
}

/**
 * Identite d'un fichier Alkodiques (ligne du catalogue) : titre, nom et taille. Pas son numero, qui
 * peut changer quand StreamFusion recree son catalogue, ou designer un autre fichier ensuite.
 */
const alkoKey = (r) => `alko:${hash([r.kind, r.tmdb, r.season ?? '', r.episode ?? '', String(r.name || '').toLowerCase(), r.size || `#${r.id}`].join('|'))}`;

/** { tracks, chapters } d'un fichier deja lu, ou null. */
function get(file) {
  const row = file && q.get.get(file);
  return row ? { tracks: JSON.parse(row.tracks), chapters: JSON.parse(row.chapters) } : null;
}

/** Garde les pistes d'un fichier (une image et un son au moins : sinon la lecture a echoue). */
function put(file, tracks, chapters) {
  if (!file || !tracks?.some((t) => t.type === 'video') || !tracks.some((t) => t.type === 'audio')) return false;
  q.put.run(file, JSON.stringify(tracks), JSON.stringify(chapters || []), Date.now());
  return true;
}

/** Retient une version d'addon montree sur une fiche. src : source de jellyfin/playback.js. */
function addVersion(src) {
  if (!src.file || !src.from || src.found) return;
  const seen = q.has.get(src.uuid, src.from, src.file);
  if (seen && Date.now() - seen.at < DAY) return;
  const { name, release, text, container, size, bucket, order } = src;
  q.add.run(src.uuid, src.from, src.file, JSON.stringify({ name, release, text, container, size, bucket, order }), Date.now());
}

/** Versions connues d'un titre : [{ addon, file, data }]. */
function versions(uuid) {
  return q.versions.all(uuid, Date.now() - KEEP).map((r) => ({ addon: r.addon, file: r.file, data: JSON.parse(r.data) }));
}

/** L'addon vient de repondre (files : Set des fichiers proposes) : ce qu'il ne propose plus est oublie. */
function confirm(uuid, addon, files) {
  const now = Date.now();
  for (const r of q.of.all(uuid, addon)) {
    if (!files.has(r.file)) q.drop.run(uuid, addon, r.file);
    else if (now - r.at > DAY) q.seen.run(now, uuid, addon, r.file);
  }
}

const counts = () => ({ alko: q.countAlko.get().n, addons: q.countVersions.get().n });

/** Menage au demarrage : versions trop anciennes, et les fichiers les plus vieux au-dela du maximum. */
function prune() {
  db.prepare('DELETE FROM file_versions WHERE at < ?').run(Date.now() - KEEP);
  db.prepare('DELETE FROM file_tracks WHERE file IN (SELECT file FROM file_tracks ORDER BY at DESC LIMIT -1 OFFSET ?)').run(MAX_FILES);
}

module.exports = { addonKey, fileKey, alkoKey, get, put, addVersion, versions, confirm, counts, prune };
