// Relais des chaines IPTV, sur le modele de Polyfin (docs/live-tv.md, "How a channel plays") :
//   - flux MPEG-TS : une seule connexion au fournisseur par chaine, quel que soit le nombre de
//     lecteurs (apps, FFmpeg, analyse). Elle garde les 6 derniers Mo recus ; un nouveau lecteur
//     commence par la fin de ce tampon (sur un debut de paquet TS), un lecteur trop lent est
//     lache plutot que de retenir les autres. Elle reste ouverte 20 s apres le depart du dernier
//     lecteur, pour qu'un retour rapide sur la chaine demarre tout de suite ;
//   - flux HLS : listes du fournisseur relayees, leurs adresses (segments, sous-listes, cles)
//     remplacees par des adresses de Stremfin, impossibles a deviner ;
//   - limite de connexions d'un compte Xtream (max_connections) : pour ouvrir une chaine, on ferme
//     d'abord une chaine que plus personne ne regarde, puis la plus ancienne du meme profil ;
//     sinon, refus (les chaines des autres profils prennent toutes les connexions) ;
//   - chaine regroupee (src/iptv/merge.js, TF1 4K / FHD / HD / SD...) : les variantes sont essayees
//     dans l'ordre (7 s chacune pour repondre et envoyer les premieres images, 20 s en tout, l'essai
//     rate ferme avant le suivant : limite du compte). En cours de lecture, une coupure, la fin du
//     flux ou 8 s sans rien recu font passer a la variante suivante sans couper les lecteurs. Une
//     variante en echec est mise de cote 10 min. Une boucle "chaine indisponible" ou une image
//     figee envoyees par le fournisseur ne se detectent pas (la video arrive normalement) ;
//   - portail Stalker (src/iptv/stalker.js) : le lien de la chaine est demande au portail a chaque
//     ouverture ; en cours de lecture, une coupure fait demander un nouveau lien ;
//   - abonnements de secours (src/iptv/accounts.js) : chaque connexion prend le premier compte libre.
//     Un compte qui ne donne pas la chaine, ou qui coupe deux fois en 5 min, laisse la place au
//     suivant sans couper les lecteurs.
const crypto = require('crypto');
const config = require('../config');
const { request } = require('../http');
const fetchIptv = require('./fetch');
const stalker = require('./stalker');
const accounts = require('./accounts');

function log(...args) {
  console.log(new Date().toISOString(), '[live]', ...args);
}

const BUFFER = 6 * 1024 * 1024;
const GRACE = 20e3;
const SLOW = 16 * 1024 * 1024;
const HLS_ACTIVE = 20e3;
const TRY_TIMEOUT = 7000;
const START_BUDGET = 20e3;
const STALL = 8000;
const MAX_SWITCHES = 6; // par 5 min
const MAX_RELINKS = 3; // par 5 min (portail Stalker : nouveau lien de la meme chaine)

const merge = () => require('./merge');

class LimitError extends Error {}

// ---- Sessions de lecture : jeton -> chaine, profil, mode ------------------------------

const sessions = new Map();
/** Cree une session de lecture (jeton des adresses de flux), gardee 12 h. */
function newSession({ channel, source, profileId, mode, name }) {
  const id = crypto.randomBytes(16).toString('hex');
  sessions.set(id, { id, channel, source, profileId, mode, name, at: Date.now(), viewer: require('../activity').viewer() });
  return id;
}
function session(id) {
  const s = sessions.get(String(id || ''));
  if (s) s.at = Date.now();
  return s || null;
}
setInterval(() => {
  for (const [k, s] of sessions) if (Date.now() - s.at > 12 * 3600e3) sessions.delete(k);
  for (const [k, r] of rewritten) if (Date.now() - r.at > 10 * 60e3) rewritten.delete(k);
}, 60e3).unref();

/**
 * Proxy des requetes du serveur vers le fournisseur : mode du profil "proxy externe", ou source
 * reglee pour passer par le proxy (fournisseur qui refuse l'IP du serveur). Ne concerne que ce que
 * le serveur relaie ; en mode "lu a la source", l'app lit toujours la chaine elle-meme.
 */
function upstreamFor(mode, source) {
  return mode === 'proxy' || source?.network === 'proxy' ? config.get().settings.upstream : undefined;
}

const isStalker = (url) => String(url || '').startsWith('stalker:');

/** En-tetes d'une requete au fournisseur (url : pour un portail Stalker, selon l'hote). */
function headersFor(channel, source, url) {
  if (source?.kind === 'stalker' && url && !isStalker(url)) return stalker.streamHeaders(source, url);
  return { 'user-agent': channel.headers?.['user-agent'] || source?.userAgent || fetchIptv.BROWSER_UA, accept: '*/*', ...(channel.headers || {}) };
}

// ---- Variantes d'une chaine regroupee -----------------------------------------------------

/** Variantes a essayer, dans l'ordre, celles en panne recente a la fin (chaine simple : elle-meme). */
function tries(channel, sourceId) {
  if (!channel.variants || channel.variants.length < 2) return [channel];
  const list = channel.variants.map((v) => ({ ...channel, url: v.url, headers: v.headers, vkey: v.key, quality: v.quality, label: v.label }));
  const m = merge();
  return [...list.filter((v) => !m.failedWhy(sourceId, v.vkey)), ...list.filter((v) => m.failedWhy(sourceId, v.vkey))];
}

function failed(channel, sourceId, v, why, next) {
  merge().markFailed(sourceId, v.vkey, why);
  log(`${channel.name} : ${v.label} en échec (${why})${next ? `, essai en ${next.label}` : ''}`);
}

/**
 * Ouvre une variante : reponse du fournisseur (et premieres donnees si firstData) en `timeout` ms.
 * Renvoie { res, first } ; res est en pause si first est donne.
 */
async function openVariant(v, source, mode, { timeout, firstData }) {
  let timer;
  let lost = false;
  // Essai abandonne : connexion fermee aussitot (sinon elle compte encore dans la limite du compte).
  const abort = new AbortController();
  const opts = { upstream: upstreamFor(mode, source), timeout, signal: abort.signal };
  const pending = isStalker(v.url) ? stalker.open(v.url, { ...opts, source }) : request(accounts.urlFor(source, v.url), { ...opts, headers: headersFor(v, source, v.url), keepAlive: true });
  pending.then(({ res }) => lost && res.destroy(), () => {});
  let res;
  try {
    res = await Promise.race([pending.then((x) => x.res), new Promise((_, rej) => (timer = setTimeout(() => rej(new Error('pas de réponse')), timeout)))]);
  } catch (e) {
    lost = true;
    abort.abort();
    throw e.name === 'AbortError' ? new Error('pas de réponse') : e;
  } finally {
    clearTimeout(timer);
  }
  const code = res.statusCode || 0;
  const type = String(res.headers['content-type'] || '').toLowerCase();
  if (code >= 400 || /text\/html|application\/json/.test(type)) {
    res.destroy(); // pas de connexion gardee ouverte (limite du compte)
    throw Object.assign(new Error(code >= 400 ? `le fournisseur répond ${code}` : "le fournisseur n'envoie pas de vidéo"), { status: code });
  }
  if (!firstData) return { res, first: null };
  const first = await new Promise((resolve, reject) => {
    const t = setTimeout(() => done(new Error('aucune image reçue')), timeout);
    const done = (err, chunk) => {
      clearTimeout(t);
      res.removeListener('data', onData);
      res.removeListener('end', onEnd);
      res.removeListener('error', onErr);
      if (err) {
        res.destroy();
        reject(err);
      } else resolve(chunk);
    };
    const onData = (c) => {
      res.pause();
      done(null, c);
    };
    const onEnd = () => done(new Error('flux vide'));
    const onErr = (e) => done(e);
    res.on('data', onData);
    res.once('end', onEnd);
    res.once('error', onErr);
  });
  return { res, first };
}

/**
 * Mode "lu a la source" d'une chaine regroupee : premiere variante qui repond (verifiee par une
 * courte connexion, fermee aussitot), sinon la premiere. urlOf : adresse a verifier (HLS...).
 */
async function pickWorking(channel, source, mode, urlOf = (v) => v.url) {
  const list = tries(channel, source.id);
  if (list.length < 2) return list[0];
  // Variante qui vient de repondre (analyse du flux juste avant) : pas de nouvelle connexion.
  if (merge().recentlyOk(source.id, list[0].vkey)) return list[0];
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    try {
      const url = urlOf(v);
      const { res } = await openVariant({ ...v, url }, source, mode, { timeout: 5000, firstData: !/\.m3u8(\?|$)/i.test(url) });
      res.destroy();
      merge().clearFailed(source.id, v.vkey);
      return v;
    } catch (e) {
      failed(channel, source.id, v, e.message, list[i + 1]);
    }
  }
  return list[0];
}

/**
 * Mode "lu a la source" : adresse que l'app ouvre elle-meme chez le fournisseur.
 * Portail Stalker (une lecture par adresse MAC) : la connexion de Stremfin (analyse des pistes) est
 * rendue avant de donner le lien. Renvoie null si la chaine est deja relayee a quelqu'un d'autre :
 * elle est alors partagee, au lieu d'ouvrir une deuxieme connexion.
 */
async function sourceUrl(sess, channel, source, urlOf = (v) => v.url) {
  // Abonnements de secours : toujours relaye (sinon, impossible de savoir lequel est libre).
  if (accounts.hasBackups(source)) return null;
  if (source.kind !== 'stalker') return urlOf(await pickWorking(channel, source, sess.mode, urlOf));
  const key = `${source.id}|${channel.key}`;
  const h = hlsActive.get(key);
  let f = feeds.get(key);
  if (f?.readers.size || f?.recorders || h?.rec || (h && h.profileId !== sess.profileId && Date.now() - h.at < HLS_ACTIVE)) return null;
  const v = await pickWorking(channel, source, sess.mode, urlOf);
  const busy = connectionsOf(source.id);
  f = feeds.get(key);
  f?.close("chaîne lue à la source par l'app");
  hlsActive.delete(key);
  pick(source, sess.profileId, key, keysOf(channel));
  // Le temps que le portail voie la fermeture.
  if (busy) await new Promise((r) => setTimeout(r, 700));
  const url = await stalker.appLink(urlOf(v), source, upstreamFor(sess.mode, source));
  log(`${channel.name} : lien du portail donné à l'app`);
  return url;
}

// ---- Connexions ouvertes par source (limite du compte) --------------------------------

const feeds = new Map(); // "source|cle" -> Feed
const hlsActive = new Map(); // "source|cle" -> { at, profileId, account, rec, conns (replay) }

const freed = new Map(); // id du compte -> derniere connexion fermee par Stremfin

function limitOf(source) {
  // Portail Stalker : reglage de la source (une lecture par adresse MAC, sauf avis contraire).
  if (source?.kind === 'stalker') return Number(source.maxConnections) || 1;
  // Xtream : nombre choisi dans l'admin, sinon celui annonce par le fournisseur.
  return Number(source?.maxConnections) || Number(source?.account?.maxConnections) || 0;
}

/** Connexions d'un compte ouvertes en ce moment (id : la source, ou un abonnement de secours). */
function connectionsOf(id) {
  const now = Date.now();
  let n = 0;
  for (const f of feeds.values()) if (f.account.id === id && !f.closed) n++;
  for (const [k, h] of hlsActive) {
    if (now - h.at > HLS_ACTIVE && !h.conns?.size) hlsActive.delete(k);
    else if (h.account.id === id && !feeds.has(k)) n++;
  }
  return n;
}

/** Chaine HLS ou replay en cours de lecture (null si plus rien n'est lu depuis 20 s). */
function activeOf(key) {
  const h = hlsActive.get(key);
  if (h && Date.now() - h.at > HLS_ACTIVE && !h.conns?.size) hlsActive.delete(key);
  return hlsActive.get(key) || null;
}

/** Arrete une lecture HLS ou un replay, pour rendre sa connexion. */
function evict(key, h) {
  hlsActive.delete(key);
  freed.set(h.account.id, Date.now());
  for (const c of h.conns || []) c.destroy();
  // Replay reconditionne par FFmpeg : arrete, sinon il reprendrait la connexion du compte.
  const [, kind, uuid] = key.split('|');
  if (kind === 'replay' || kind === 'vod') require('../transcode/hls').stopFor({ itemUuid: uuid, profileId: h.profileId });
}

const isFree = (acc) => !limitOf(acc) || connectionsOf(acc.id) < limitOf(acc);
const keysOf = (channel) => (channel.variants?.length ? channel.variants.map((v) => v.key) : [channel.key]);

/**
 * Compte a utiliser pour une chaine (cles de ses variantes) : le premier libre, dans l'ordre de la
 * source (les comptes mis de cote en dernier). Tous pris : on ferme une chaine que plus personne ne
 * regarde, puis la plus ancienne du meme profil ; jamais celle d'un autre profil ni un
 * enregistrement. room = false : seulement un compte libre (null sinon). Leve LimitError.
 */
function pick(source, profileId, key, keys, { exclude, room = true } = {}) {
  const { list } = accounts.usable(source, keys, exclude);
  const on = (f) => f.key !== key && !f.closed && list.some((a) => a.id === f.account.id);
  // Personne ne regarde plus (20 s de grace). Une chaine qui s'ouvre n'a pas encore de lecteur.
  const idle = (f) => on(f) && f.served && !f.readers.size && !f.recorders;
  if (room && list.length > 1) {
    // Le profil change de chaine : il rend sa connexion au lieu de prendre un secours.
    for (const f of [...feeds.values()]) if (idle(f) && f.profileId === profileId && !isFree(f.account)) f.close('place libérée pour une autre chaîne');
  }
  const free = list.find(isFree);
  if (free) return free;
  if (!room) return null;
  const all = [...feeds.values()].sort((a, b) => a.openedAt - b.openedAt);
  const quiet = all.find(idle);
  const mine = quiet || all.find((f) => on(f) && f.profileId === profileId && !f.recorders);
  if (mine) {
    mine.close(quiet ? 'place libérée pour une autre chaîne' : 'remplacée par une autre chaîne du même profil');
    return list.find((a) => a.id === mine.account.id);
  }
  for (const [k, h] of hlsActive) {
    if (k === key || h.profileId !== profileId || h.rec || !list.some((a) => a.id === h.account.id)) continue;
    evict(k, h);
    return list.find((a) => a.id === h.account.id);
  }
  throw new LimitError(list.length > 1 ? `Tous les abonnements sont utilisés (${list.length})` : `Toutes les connexions du compte sont utilisées (${limitOf(list[0] || source)})`);
}

class Feed {
  constructor(key, channel, source, mode, profileId, account) {
    this.key = key;
    this.channel = channel;
    this.source = source;
    this.account = account;
    this.served = false; // un lecteur est deja venu
    this.mode = mode;
    this.profileId = profileId;
    this.readers = new Set();
    this.recorders = 0;
    this.chunks = [];
    this.size = 0;
    this.closed = false;
    this.openedAt = Date.now();
    this.graceTimer = null;
    this.ready = this.start();
  }

  /** Ouvre la chaine : variantes dans l'ordre et, si le compte ne la donne pas, compte suivant. */
  async start() {
    const list = tries(this.channel, this.source.id);
    this.multi = list.length > 1;
    this.backed = accounts.hasBackups(this.source);
    const deadline = Date.now() + START_BUDGET;
    const tried = new Set();
    const failures = [];
    for (;;) {
      const acc = this.account;
      const marks = [];
      const flush = () => marks.forEach(({ v, why, next }) => failed(this.channel, this.source.id, v, why, next));
      try {
        await this.open(acc, list, deadline, marks);
        flush();
        // Un autre compte donne la chaine : ceux d'avant etaient en cause.
        for (const x of failures) accounts.blame(x.acc, this.channel.key, x.e);
        return this;
      } catch (e) {
        failures.push({ acc, e });
        tried.add(acc.id);
        const next = this.backed && !this.closed && !e.format && deadline - Date.now() > 1500 && pick(this.source, this.profileId, this.key, keysOf(this.channel), { exclude: tried, room: false });
        if (!next) {
          flush();
          // La chaine ne marche nulle part : seuls les comptes refuses par le fournisseur sont en cause.
          if (this.backed) for (const x of failures) if (x.e.refused) accounts.setAside(x.acc, x.e.message);
          throw e;
        }
        log(`${this.channel.name} : échec avec l'abonnement ${accounts.labelOf(acc)} (${e.message}), essai avec ${accounts.labelOf(next)}`);
        this.account = next;
      }
    }
  }

  /** Premiere variante qui repond avec ce compte (marks : celles qui ont echoue). */
  async open(acc, all, deadline, marks) {
    const list = all.filter((v) => accounts.has(acc, v.vkey || this.channel.key));
    let err = new Error("chaîne absente de l'abonnement");
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (this.closed) throw new Error('connexion fermée');
      const left = deadline - Date.now();
      if ((this.multi || this.backed) && left < 1500) break;
      try {
        const quick = this.multi || this.backed;
        const opts = { timeout: quick ? Math.min(isStalker(v.url) ? TRY_TIMEOUT + 3000 : TRY_TIMEOUT, left) : 20000, firstData: quick };
        const { res, first } = await openVariant(v, acc, this.mode, opts).catch(async (e) => {
          // Connexion precedente a peine fermee, pas encore liberee chez le fournisseur : 2e essai.
          if (!this.backed || isStalker(v.url) || !accounts.isBusy(e) || Date.now() - (freed.get(acc.id) || 0) > 5000) throw e;
          await new Promise((r) => setTimeout(r, 1500));
          return openVariant(v, acc, this.mode, opts);
        });
        if (this.closed) {
          res.destroy();
          throw new Error('connexion fermée');
        }
        this.attach(res, v, first);
        if (this.multi) merge().clearFailed(this.source.id, v.vkey);
        return;
      } catch (e) {
        err = e;
        if (this.multi && !this.closed) marks.push({ v, why: e.message, next: list[i + 1] });
        if (e.refused) break;
      }
    }
    throw err;
  }

  attach(res, v, first) {
    // Bascule : le tampon repart de la nouvelle variante (un nouveau lecteur commence par elle).
    if (this.origin === null && this.switching) {
      this.chunks = [];
      this.size = 0;
    }
    this.origin = res;
    this.current = v;
    this.lastData = Date.now();
    if (first) this.push(first);
    res.on('data', (c) => {
      this.lastData = Date.now();
      this.push(c);
    });
    res.on('end', () => this.lost(res, 'fin du flux'));
    res.on('error', (e) => this.lost(res, /aborted|ECONNRESET/i.test(e.message) ? 'coupure du fournisseur' : e.message));
    if (first) res.resume();
    if ((this.multi || this.backed) && !this.watch) {
      this.watch = setInterval(() => {
        if (!this.switching && this.origin && Date.now() - this.lastData > STALL) this.lost(this.origin, `plus rien reçu depuis ${STALL / 1000} s`);
      }, 2000);
      this.watch.unref?.();
    }
  }

  /**
   * Flux du fournisseur perdu, sans couper les lecteurs : nouveau lien (portail) ou nouvelle
   * connexion, puis autre abonnement a la 2e coupure en 5 min, ou variante suivante (chaine
   * regroupee). Sinon, fermeture.
   */
  lost(res, why) {
    if (this.closed || res !== this.origin || this.switching) return;
    const portal = isStalker(this.channel.url);
    if ((!this.multi && !portal && !this.backed) || (!this.readers.size && !this.recorders)) return this.close(why);
    const now = Date.now();
    this.switches = (this.switches || []).filter((t) => now - t < 5 * 60e3);
    const relink = this.backed ? !this.multi || this.switches.length < 3 : !this.multi;
    if (this.switches.length >= (relink ? MAX_RELINKS + (this.backed ? 2 : 0) : MAX_SWITCHES)) return this.close(relink ? `${why}, trop de coupures` : `${why}, trop de changements de qualité`);
    this.switches.push(now);
    const from = this.current;
    const old = this.account;
    if (this.backed) {
      const n = accounts.noteCut(old);
      this.cutBy = (this.cutBy || []).filter((x) => now - x.at < 5 * 60e3 && x.id !== old.id).concat({ id: old.id, at: now });
      if (this.cutBy.length > 1) {
        // Coupee aussi avec un autre abonnement : c'est la chaine qui est en cause.
        for (const x of this.cutBy) accounts.clear(x.id);
      } else if (n >= 2) {
        accounts.setAside(old, 'coupures répétées');
        this.account = pick(this.source, this.profileId, this.key, keysOf(this.channel), { exclude: new Set([old.id]), room: false }) || old;
      }
    }
    if (!relink) merge().markFailed(this.source.id, from.vkey, why);
    this.switching = true;
    this.origin = null;
    try {
      res.destroy();
    } catch {}
    this.start().then(
      () => {
        this.switching = false;
        const how = this.account.id !== old.id ? `passage à l'abonnement ${accounts.labelOf(this.account)}` : relink ? `relancée avec ${portal ? 'un nouveau lien' : 'une nouvelle connexion'}` : `passage en ${this.current.label}`;
        log(`${this.channel.name} : coupée (${why}), ${how}`);
      },
      (e) => {
        this.switching = false;
        this.close(`${why} ; ${e.message}`);
      }
    );
  }

  push(chunk) {
    this.chunks.push(chunk);
    this.size += chunk.length;
    while (this.size > BUFFER && this.chunks.length > 1) this.size -= this.chunks.shift().length;
    require('../stats').addBytes?.(this.channel.uuid, this.profileId, chunk.length);
    for (const r of this.readers) {
      if (r.writableLength > SLOW) {
        r.destroy();
        this.readers.delete(r);
        continue;
      }
      r.write(chunk);
    }
  }

  /**
   * Fin du tampon a partir d'un debut de paquet TS. Tout le tampon pour FFmpeg (all) ou une chaine
   * qui vient d'ouvrir : le fournisseur envoie d'un coup quelques secondes d'avance, et l'app a besoin
   * d'elles pour demarrer sans attendre le direct. Sinon 2 Mo.
   */
  tail(all) {
    const buf = Buffer.concat(this.chunks);
    let start = all || Date.now() - this.openedAt < 15e3 ? 0 : Math.max(0, buf.length - 2 * 1024 * 1024);
    while (start < buf.length - 188 * 3 && !(buf[start] === 0x47 && buf[start + 188] === 0x47 && buf[start + 376] === 0x47)) start++;
    return start < buf.length - 188 * 3 ? buf.subarray(start) : Buffer.alloc(0);
  }

  addReader(res, all) {
    clearTimeout(this.graceTimer);
    const t = this.tail(all);
    if (t.length) res.write(t);
    this.readers.add(res);
    this.served = true;
    res.on('close', () => {
      this.readers.delete(res);
      if (!this.readers.size && !this.closed) {
        clearTimeout(this.graceTimer);
        this.graceTimer = setTimeout(() => this.close('plus de spectateur'), this.mode === 'none' ? 1000 : GRACE);
        this.graceTimer.unref?.();
      }
    });
  }

  close(why) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.graceTimer);
    clearInterval(this.watch);
    try {
      this.origin?.destroy();
    } catch {}
    for (const r of this.readers) r.end();
    this.readers.clear();
    if (feeds.get(this.key) === this) feeds.delete(this.key);
    freed.set(this.account.id, Date.now());
    log(`${this.channel.name} : connexion fermée (${why})`);
  }
}

/** Ouvre (ou rejoint) la connexion d'une chaine MPEG-TS. */
async function feedFor(sess, channel, source) {
  const key = `${source.id}|${channel.key}`;
  let f = feeds.get(key);
  if (f && !f.closed) {
    await f.ready;
    return f;
  }
  const account = pick(source, sess.profileId, key, keysOf(channel));
  f = new Feed(key, channel, source, sess.mode, sess.profileId, account);
  feeds.set(key, f);
  try {
    await f.ready;
  } catch (e) {
    f.close(e.message);
    throw e;
  }
  log(`${channel.name} : connexion ouverte (${f.multi ? `${f.current.label}, ` : ''}${fetchIptv.redact(source.kind === 'stalker' ? source.server : f.current?.url || channel.url)}${f.backed ? `, abonnement ${accounts.labelOf(f.account)}` : ''}${limitOf(f.account) ? `, ${connectionsOf(f.account.id)}/${limitOf(f.account)} connexions` : ''})`);
  return f;
}

/** Sert le flux MPEG-TS d'une chaine a un lecteur. */
async function serveTs(req, res, sess, channel, source) {
  const f = await feedFor(sess, channel, source);
  // Lecteur d'un enregistrement : la chaine est protegee tant qu'il lit.
  if (req.query?.rec === '1') {
    f.recorders++;
    res.on('close', () => (f.recorders = Math.max(0, f.recorders - 1)));
  }
  res.status(200);
  res.setHeader('Content-Type', 'video/mp2t');
  res.setHeader('Cache-Control', 'no-store');
  res.flushHeaders?.();
  f.addReader(res, req.query?.relay === '1' && req.query?.rec !== '1');
}

// ---- HLS du fournisseur relaye ----------------------------------------------------------

const rewritten = new Map(); // id -> { url, at }
function hide(url) {
  const id = crypto.randomBytes(12).toString('hex');
  rewritten.set(id, { url, at: Date.now() });
  return id;
}

/** Lit une liste HLS avec un compte : { body, finalUrl }. */
async function readList(sess, channel, acc, url, own) {
  const opts = { upstream: upstreamFor(sess.mode, acc), timeout: channel.vkey || accounts.hasBackups(acc) || acc.parent ? 8000 : 20000 };
  const target = own ? accounts.urlFor(acc, url) : url;
  const { res: r, finalUrl } = isStalker(url)
    ? await stalker.open(url, { ...opts, source: acc, reuse: true })
    : await request(target, { ...opts, headers: headersFor(channel, acc, target), sameHostHeaders: acc.kind === 'stalker' });
  const body = (await fetchIptv.readLimited(r, 10e6)).toString('utf8').replace(/^﻿/, '');
  if ((r.statusCode || 0) >= 400 || !body.trimStart().startsWith('#EXTM3U')) {
    if (isStalker(url)) stalker.dropLink(acc, url);
    throw Object.assign(new Error(`liste HLS illisible (${r.statusCode})`), { status: r.statusCode });
  }
  return { body, finalUrl };
}

/** Liste HLS du fournisseur, ses adresses remplacees par des adresses de Stremfin. */
async function servePlaylist(req, res, sess, channel, source, url, base, own = true) {
  const key = `${source.id}|${channel.key}`;
  // own : adresse de la chaine (celle du compte principal) ; sinon, adresse deja donnee par un compte.
  const keys = [channel.vkey || channel.key];
  const tried = new Set();
  const failures = [];
  let body;
  let finalUrl;
  for (;;) {
    const h = activeOf(key);
    const acc = h?.account || feeds.get(key)?.account || pick(source, sess.profileId, key, keys);
    hlsActive.set(key, { at: Date.now(), profileId: sess.profileId, rec: req.query?.rec === '1' || h?.rec, account: acc });
    try {
      ({ body, finalUrl } = await readList(sess, channel, acc, url, own));
      for (const x of failures) accounts.blame(x.acc, keys[0], x.e);
      break;
    } catch (e) {
      tried.add(acc.id);
      failures.push({ acc, e });
      const next = own && !e.format && accounts.hasBackups(source) && pick(source, sess.profileId, key, keys, { exclude: tried, room: false });
      if (!next) {
        for (const x of failures) if (x.e.refused && failures.length > 1) accounts.setAside(x.acc, x.e.message);
        throw e;
      }
      log(`${channel.name} : échec avec l'abonnement ${accounts.labelOf(acc)} (${e.message}), essai avec ${accounts.labelOf(next)}`);
      hlsActive.set(key, { ...hlsActive.get(key), account: next });
    }
  }
  const abs = (u) => new URL(u, finalUrl).toString();
  const link = (u) => {
    const target = abs(u);
    const isList = /\.m3u8(\?|$)/i.test(new URL(target).pathname);
    const ext = isList ? 'm3u8' : (new URL(target).pathname.match(/\.(ts|aac|mp4|m4s|vtt|key)$/i)?.[1] || 'ts').toLowerCase();
    return `${base}/${isList ? 'p' : 'f'}/${hide(target)}.${ext}?ls=${sess.id}`;
  };
  const out = body
    .split(/\r?\n/)
    .map((line) => {
      if (!line) return line;
      if (line.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${link(u)}"`);
      return link(line.trim());
    })
    .join('\n');
  res.type('application/vnd.apple.mpegurl').setHeader('Cache-Control', 'no-store');
  res.send(out);
}

/**
 * Liste HLS principale d'une chaine : chaine regroupee, variantes essayees dans l'ordre tant que
 * rien n'est envoye a l'app. urlOf(variante) : adresse de la liste (HLS du fournisseur...).
 */
async function serveChannelPlaylist(req, res, sess, channel, source, base, urlOf = (v) => v.url) {
  const list = tries(channel, source.id);
  let err;
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    try {
      await servePlaylist(req, res, sess, v, source, urlOf(v), base);
      if (list.length > 1) merge().clearFailed(source.id, v.vkey);
      return;
    } catch (e) {
      if (e instanceof LimitError || res.headersSent || list.length < 2) throw e;
      err = e;
      failed(channel, source.id, v, e.message, list[i + 1]);
    }
  }
  throw err;
}

/** Variante en cours de lecture d'une chaine regroupee (connexion MPEG-TS ouverte), ou null. */
function currentVariant(sourceId, channelKey) {
  const f = feeds.get(`${sourceId}|${channelKey}`);
  return f && !f.closed ? f.current?.vkey || null : null;
}

/** Sous-liste HLS (variante d'une liste principale) relayee. */
async function servePlaylistById(req, res, sess, channel, source, id, base) {
  const hit = rewritten.get(String(id));
  if (!hit) return res.status(404).end();
  hit.at = Date.now();
  return servePlaylist(req, res, sess, channel, source, hit.url, base, false);
}

/** Fichier relaye (segment, cle) d'une liste HLS. */
async function serveHidden(req, res, sess, channel, source, id) {
  const hit = rewritten.get(String(id));
  if (!hit) return res.status(404).end();
  const key = `${source.id}|${channel.key}`;
  const acc = activeOf(key)?.account || pick(source, sess.profileId, key, keysOf(channel));
  hlsActive.set(key, { ...hlsActive.get(key), at: Date.now(), profileId: sess.profileId, account: acc });
  const { res: r } = await request(hit.url, { upstream: upstreamFor(sess.mode, source), headers: headersFor(channel, acc, hit.url), timeout: 20000, keepAlive: true, sameHostHeaders: source.kind === 'stalker' });
  res.status(r.statusCode || 502);
  // Segment deguise en image par certains fournisseurs : on l'annonce comme video.
  const type = String(r.headers['content-type'] || '');
  res.setHeader('Content-Type', /image\/|octet|text\/plain/.test(type) || !type ? 'video/mp2t' : type);
  if (r.headers['content-length']) res.setHeader('Content-Length', r.headers['content-length']);
  res.setHeader('Cache-Control', 'no-store');
  req.on('close', () => r.destroy());
  r.on('data', (c) => require('../stats').addBytes?.(channel.uuid, sess.profileId, c.length));
  r.pipe(res);
}

/**
 * Replay : reserve une connexion du compte pour un programme (refus si toutes sont prises par
 * d'autres profils), et renvoie son compte. Il reste pris tant que le programme est lu (attach).
 */
function hold(source, profileId, key, channelKey) {
  const h = activeOf(key);
  const account = h?.account || pick(source, profileId, key, [channelKey]);
  hlsActive.set(key, { ...h, at: Date.now(), profileId, account });
  return account;
}

/** hold reussirait-il ? Sans rien fermer ni reserver (memes regles que pick). */
function canHold(source, profileId, key, channelKey) {
  if (activeOf(key)) return true;
  const { list } = accounts.usable(source, [channelKey]);
  if (!list.length || list.some(isFree)) return true;
  const mine = (id) => list.some((a) => a.id === id);
  for (const f of feeds.values()) if (!f.closed && !f.recorders && mine(f.account.id) && (f.profileId === profileId || (f.served && !f.readers.size))) return true;
  for (const h of hlsActive.values()) if (!h.rec && h.profileId === profileId && mine(h.account.id)) return true;
  return false;
}

/** Replay : compte suivant (libre) apres un echec, ou null. tried : comptes deja essayes. */
function holdNext(source, profileId, key, channelKey, tried) {
  const account = accounts.hasBackups(source) && pick(source, profileId, key, [channelKey], { exclude: tried, room: false });
  if (!account) return null;
  hlsActive.set(key, { ...hlsActive.get(key), at: Date.now(), profileId, account });
  return account;
}

/**
 * Replay : avance dans le programme. L'app ouvre souvent la nouvelle connexion avant de fermer
 * l'ancienne ; sur un compte limite, l'ancienne est fermee d'abord.
 */
async function replace(key) {
  const h = hlsActive.get(key);
  const max = h && limitOf(h.account);
  if (!max || !h.conns?.size) return;
  const others = connectionsOf(h.account.id) - 1;
  let closed = false;
  for (const c of [...h.conns]) {
    if (h.conns.size + others < max) break;
    h.conns.delete(c);
    c.replaced = true;
    c.destroy();
    closed = true;
  }
  if (closed) await new Promise((r) => setTimeout(r, 200));
}

/** Replay : connexion ouverte chez le fournisseur ; le compte reste pris jusqu'a sa fermeture. */
function attach(key, conn) {
  const h = hlsActive.get(key);
  if (!h) return;
  h.conns ??= new Set();
  h.conns.add(conn);
  conn.on('close', () => {
    h.conns.delete(conn);
    h.at = h.closedAt = Date.now();
  });
}

/** Connexion fermee a l'instant : le fournisseur peut encore la compter, un refus n'est pas definitif. */
const justClosed = (key) => Date.now() - (hlsActive.get(key)?.closedAt || 0) < 8000;

/** Replay coupe par le fournisseur : a la 2e coupure en 5 min, la suite passe par un autre compte. */
function replayCut(source, key, why) {
  const h = hlsActive.get(key);
  if (!h || !accounts.hasBackups(source) || accounts.noteCut(h.account) < 2) return;
  accounts.setAside(h.account, 'coupures répétées');
  log(`replay coupé (${why}) : abonnement ${accounts.labelOf(h.account)} mis de côté`);
  hlsActive.delete(key);
}

/** Lectures par compte (pour l'admin) : id du compte -> noms des chaines. */
function usage() {
  const out = {};
  for (const f of feeds.values()) if (!f.closed) (out[f.account.id] ??= []).push(f.channel.name);
  for (const [k, h] of hlsActive) {
    if (feeds.has(k) || !activeOf(k)) continue;
    const [source, kind] = k.split('|');
    const ch = kind === 'replay' || kind === 'vod' ? null : require('./store').channelByKey?.(source, k.slice(source.length + 1));
    (out[h.account.id] ??= []).push(ch?.name || (kind === 'replay' ? 'Replay' : kind === 'vod' ? 'Film ou série' : 'HLS'));
  }
  return out;
}

/** Lectures possibles en meme temps avec tous les abonnements d'une source (0 : pas de limite). */
function totalLimit(source) {
  const list = accounts.accountsOf(source).map(limitOf);
  return list.some((n) => !n) ? 0 : list.reduce((a, b) => a + b, 0);
}

/** Ferme les connexions d'un abonnement de secours (retire, desactive ou modifie). */
function closeAccount(id) {
  for (const [k, h] of [...hlsActive]) if (h.account.id === id) evict(k, h);
  for (const f of [...feeds.values()]) if (f.account.id === id) f.close('abonnement de secours modifié');
}

/** Ferme les connexions d'une source (source retiree ou modifiee). */
function closeSource(sourceId) {
  for (const [k, h] of [...hlsActive]) if (k.startsWith(sourceId + '|')) evict(k, h);
  for (const f of [...feeds.values()]) if (f.source.id === sourceId) f.close('source modifiée');
}

/** Chaines ouvertes (pour l'admin). */
function list() {
  return [...feeds.values()].map((f) => ({ channel: f.multi && f.current ? `${f.channel.name} (${f.current.label})` : f.channel.name, source: f.source.name, readers: f.readers.size, since: f.openedAt, profileId: f.profileId }));
}

module.exports = { upstreamFor, headersFor, hold, canHold, justClosed, holdNext, replace, attach, replayCut, usage, totalLimit, closeAccount, newSession, session, serveTs, servePlaylist, serveChannelPlaylist, sourceUrl, currentVariant, servePlaylistById, serveHidden, closeSource, list, connectionsOf, limitOf, LimitError };
