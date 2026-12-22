'use strict';
// Onglet "Suggestions" de la bibliotheque Films (GET /Movies/Recommendations) : "Parce que vous
// avez regarde / aime ...", "Realise par ...", "Avec ...", d'apres les films vus et les favoris du
// profil. Titres de TMDB, pas encore vus, sans doublon d'une rangee a l'autre.
const crypto = require('crypto');
const ids = require('../ids');
const tmdb = require('../tmdb');
const library = require('./library');
const { db, st } = require('../db');

const TTL = 15 * 60e3;
const MAX_ROWS = 10;
// Titres gardes par rangee (l'app en demande 8 a 20 ; ceux vus entre-temps sont retires).
const POOL = 40;
// Moins que ca, la rangee n'est pas montree.
const MIN_ITEMS = 4;

const seenStmt = db.prepare(`SELECT u.uuid FROM userdata u JOIN ids i ON i.uuid = u.uuid
  WHERE u.profile = ? AND i.kind = 'movie' AND u.played = 1 AND u.last_played IS NOT NULL ORDER BY u.last_played DESC LIMIT 40`);

/** Films de depart, sans les deux versions d'un meme titre (tt... et tmdb:...). */
function seeds(uuids, max, seen = new Set()) {
  const out = [];
  for (const uuid of uuids) {
    if (out.length >= max) break;
    const e = ids.get(uuid);
    if (e?.kind !== 'movie') continue;
    const key = `${String(e.data.name || '').toLowerCase()}|${String(e.data.year || e.data.releaseInfo || '').slice(0, 4)}`;
    if (!e.data.name || seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

/** Rangees "avec cette personne" : films ou elle joue ou qu'elle a realises, les plus connus d'abord. */
async function personRow(profile, type, name) {
  const { metas } = await tmdb.personCredits(name).catch(() => ({ metas: [] }));
  const movies = await library.keepReleased(profile, metas.filter((m) => m.type === 'movie').slice(0, POOL));
  return { type, name, uuids: library.metasToDtos(profile, movies).map((d) => d.Id) };
}

async function build(profile) {
  const recent = seeds(seenStmt.all(profile.id).map((r) => r.uuid), 5);
  const liked = seeds(st.udFavorites.all(profile.id).map((r) => r.uuid), 2, new Set(recent.map((e) => `${String(e.data.name).toLowerCase()}|${String(e.data.year || e.data.releaseInfo || '').slice(0, 4)}`)));
  const similar = (type) => async (e) => ({ type, name: e.data.name, uuids: (await library.similar(profile, e.uuid, POOL).catch(() => [])).map((d) => d.Id) });
  const details = await Promise.all(recent.slice(0, 3).map((e) => tmdb.previewMeta('movie', e.data.sid).catch(() => null)));
  const uniq = (list) => [...new Set(list.filter(Boolean))].slice(0, 2);
  const directors = uniq(details.map((m) => m?.links?.find((l) => l.category === 'Directors')?.name));
  const actors = uniq(details.map((m) => m?.app_extras?.cast?.[0]?.name));
  const groups = await Promise.all([
    Promise.all(recent.map(similar('SimilarToRecentlyPlayed'))),
    Promise.all(liked.map(similar('SimilarToLikedItem'))),
    Promise.all(directors.map((n) => personRow(profile, 'HasDirectorFromRecentlyPlayed', n))),
    Promise.all(actors.map((n) => personRow(profile, 'HasActorFromRecentlyPlayed', n)))
  ]);
  // Une rangee de chaque sorte a tour de role, comme Jellyfin.
  const out = [];
  for (let i = 0; out.length < MAX_ROWS && groups.some((g) => i < g.length); i++) out.push(...groups.map((g) => g[i]).filter(Boolean));
  return out;
}

const memo = new Map();
/** Rangees preparees du profil, gardees 15 min (une seule preparation a la fois). */
function rowsOf(profile) {
  const m = memo.get(profile.id);
  if (m && m.exp > Date.now()) return m.rows;
  const rows = build(profile);
  memo.set(profile.id, { exp: Date.now() + TTL, rows });
  rows.catch(() => memo.delete(profile.id));
  return rows;
}

/** Reponse de l'app : [{ Items, RecommendationType, BaselineItemName, CategoryId }]. */
async function movies(profile, { categories = 5, perRow = 8 } = {}) {
  if (!tmdb.enabled()) return [];
  const shown = new Set();
  const out = [];
  for (const r of await rowsOf(profile)) {
    if (out.length >= categories) break;
    // Etat "vu" et favori relu a chaque demande.
    const items = r.uuids.filter((u) => !shown.has(u)).map((u) => library.lightDto(profile, ids.get(u))).filter((d) => d && !d.UserData?.Played).slice(0, perRow);
    if (items.length < Math.min(MIN_ITEMS, perRow)) continue;
    items.forEach((d) => shown.add(d.Id));
    out.push({ Items: items, RecommendationType: r.type, BaselineItemName: r.name, CategoryId: crypto.createHash('md5').update(`${r.type}|${r.name}`).digest('hex') });
  }
  return out;
}

module.exports = { movies };
