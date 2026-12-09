// Les apps Plex attendent des numeros (ratingKey, numero de bibliotheque) : chaque id de la
// table ids (32 caracteres hex) recoit un numero stable, garde en base.
const crypto = require('crypto');
const { db } = require('../db');
const config = require('../config');
const ids = require('../ids');

const getN = db.prepare('SELECT n FROM plex_keys WHERE uuid = ?');
const getU = db.prepare('SELECT uuid FROM plex_keys WHERE n = ?');
const put = db.prepare('INSERT OR IGNORE INTO plex_keys (uuid) VALUES (?)');

const byUuid = new Map();
const byN = new Map();
const MAX = 50000;

function remember(uuid, n) {
  if (byUuid.size > MAX) {
    byUuid.clear();
    byN.clear();
  }
  byUuid.set(uuid, n);
  byN.set(n, uuid);
}

/** Numero Plex d'un id Stremfin (cree au besoin). */
function keyOf(id) {
  const uuid = ids.norm(id);
  if (!uuid) return null;
  let n = byUuid.get(uuid);
  if (n) return n;
  let row = getN.get(uuid);
  if (!row) {
    put.run(uuid);
    row = getN.get(uuid);
  }
  n = Number(row.n);
  remember(uuid, n);
  return n;
}

/** Id Stremfin d'un numero Plex (null s'il est inconnu). */
function uuidOf(n) {
  const k = parseInt(n, 10);
  if (!Number.isFinite(k) || k <= 0) return null;
  let uuid = byN.get(k);
  if (uuid) return uuid;
  const row = getU.get(k);
  if (!row) return null;
  remember(row.uuid, k);
  return row.uuid;
}

/** Signature d'une adresse de flux (version) : nombre de 52 bits, impossible a deviner sans la cle. */
function partSig(uuid) {
  const h = crypto.createHmac('sha256', config.get().plex.partSecret).update(String(uuid)).digest('hex');
  return String(parseInt(h.slice(0, 13), 16));
}

function partSigOk(uuid, sig) {
  const a = Buffer.from(partSig(uuid));
  const b = Buffer.from(String(sig || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { keyOf, uuidOf, partSig, partSigOk };
