// Journal du serveur : niveaux (debug, info, warn, error), categorie de chaque ligne, jetons
// masques, dernieres lignes en memoire (console de l'admin, en direct) et fichier tournant
// (<data>/logs/stremfin.log, 5 Mo, l'ancien garde en stremfin.1.log).
//
// Les modules ecrivent toujours avec console.log / console.warn / console.error : install()
// les fait passer par ici. Une ligne "2026-... [tmdb] message" donne la categorie "tmdb" ; son
// niveau vient de la fonction appelee, ou des mots du message (KO, impossible, refuse...) pour
// console.log. Le niveau choisi (Reglages, page Journal) filtre la sortie Docker, la console et
// le fichier.

const fs = require('fs');
const path = require('path');
const util = require('util');
const { AsyncLocalStorage } = require('async_hooks');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const MAX_LINES = 3000;
const FILE_MAX = 5 * 1024 * 1024;

const lines = [];
const subscribers = new Set();
let seq = 0;
let original = null;

// Requete en cours (pour dire qui a lance quoi) : posee par run() au debut de chaque requete.
const current = new AsyncLocalStorage();

/** Execute la suite de la requete avec elle en contexte (middleware Express). */
function run(req, next) {
  current.run(req, next);
}

const short = (v, n = 32) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Qui fait la requete en cours : "Guiro · Plex pour Android TV (SHIELD)", "admin", ou "". */
function who() {
  const req = current.getStore();
  if (!req) return '';
  let name = req.profile?.name || '';
  if (!name && req.adminSession) {
    name = req.role === 'admin' ? 'admin' : (() => {
      try {
        return require('./config').getProfile(req.sessionProfileId)?.name || '';
      } catch {
        return '';
      }
    })();
  }
  let app = '';
  let device = '';
  if (req.plex) {
    app = req.plex.product || 'Plex';
    device = req.plex.deviceName || req.plex.device || req.plex.platform;
  } else if (req.authInfo || req.tok) {
    app = req.tok?.client || req.authInfo?.client;
    device = req.tok?.device || req.authInfo?.device;
  } else if (req.adminSession) {
    app = 'admin web';
  }
  if (!app && !name) return '';
  const where = app ? `${short(app)}${device && device !== app ? ` (${short(device, 28)})` : ''}` : '';
  return [short(name, 24), where].filter(Boolean).join(' · ');
}

// Categories bavardes : seulement en mode debug.
const DEBUG_TAGS = new Set(['http', 'plex-http', 'probe']);
// Messages d'echec ecrits avec console.log : avertissements.
const WARN_RE = /\b(KO|erreur|error|impossible|échec|echec|échoué|refus(é|e|ée)?|illisible|introuvable|injoignable|failed|timeout|expir(é|e)|invalide|non (generee|gardee|disponible))\b|HTTP [45]\d\d/i;
const ERROR_RE = /^\[erreur\]|\b(plantage|crash|uncaught|TypeError|ReferenceError|SyntaxError)\b/;

function settings() {
  try {
    return require('./config').get()?.settings || {};
  } catch {
    return {};
  }
}

/** Niveau choisi (Reglages), "info" par defaut. */
function level() {
  const l = settings().logLevel;
  return LEVELS[l] ? l : 'info';
}

function enabled(l) {
  return LEVELS[l] >= LEVELS[level()];
}

/** Requetes HTTP journalisees : niveau debug et reglage "Requetes HTTP" (ou LOG_REQUESTS=1). */
function requestsEnabled() {
  return process.env.LOG_REQUESTS === '1' || (enabled('debug') && !!settings().logRequests);
}

// ---- Masquage des secrets --------------------------------------------------------------------

const SECRET_PARAMS = /((?:^|[?&;\s,(])(?:api_?key|apikey|x-plex-token|x-emby-token|token|access_token|auth_token|refresh_token|password|passwd|pass|pwd|secret|client_secret|key|sig|signature))=[^&\s"'<>]+/gi;

/** Jetons, mots de passe et identifiants retires d'un texte (adresses comprises). */
function redact(text) {
  return String(text)
    .replace(SECRET_PARAMS, '$1=…')
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1***@')
    .replace(/(\b(?:Bearer|Basic)\s+)[A-Za-z0-9._~+/=-]{8,}/g, '$1…')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g, '…')
    // Comptes Xtream dans les adresses de flux : /live/<identifiant>/<mot de passe>/...
    .replace(/\/(live|movie|series|timeshift|streaming)\/[^/\s]+\/[^/\s]+\//gi, '/$1/…/…/')
    .replace(/([?&](?:username|user|login|email))=[^&\s"'<>]+/gi, '$1=…')
    // Adresses d'addons et de debrideurs : longs segments (configuration, jeton) masques.
    .replace(/\bhttps?:\/\/[^\s"'<>]+/gi, (u) => u.replace(/([/=])[A-Za-z0-9_\-%+.~]{24,}/g, '$1…'));
}

// ---- Ecriture --------------------------------------------------------------------------------

function format(args) {
  return args
    .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.stack || a.message : util.inspect(a, { depth: 3, breakLength: 160 })))
    .join(' ');
}

/** Categorie ("[tmdb] ...") et horodatage de tete retires du texte. */
function parse(text) {
  let msg = text.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s+/, '');
  let tag = '';
  const m = /^\[([^\]\s]{1,24})\]\s*/.exec(msg);
  if (m) {
    tag = m[1].toLowerCase();
    msg = msg.slice(m[0].length);
  }
  return { tag, msg };
}

let stream = null;
let streamSize = 0;
function logDir() {
  try {
    return path.join(require('./config').DATA_DIR, 'logs');
  } catch {
    return null;
  }
}

function toFile(line) {
  const dir = logDir();
  if (!dir) return;
  try {
    if (!stream) {
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'stremfin.log');
      streamSize = fs.existsSync(file) ? fs.statSync(file).size : 0;
      stream = fs.createWriteStream(file, { flags: 'a' });
      stream.on('error', () => {
        stream = null;
      });
    }
    if (streamSize > FILE_MAX) {
      stream.end();
      stream = null;
      fs.renameSync(path.join(dir, 'stremfin.log'), path.join(dir, 'stremfin.1.log'));
      return toFile(line);
    }
    stream.write(line + '\n');
    streamSize += Buffer.byteLength(line) + 1;
  } catch {
    stream = null;
  }
}

const errors = []; // heures des dernieres erreurs

/** Erreurs notees depuis `ms` (depuis le demarrage au plus). */
const recentErrors = (ms) => errors.filter((at) => at > Date.now() - ms).length;

/** Ecrit une ligne au niveau donne (si le niveau choisi la laisse passer). */
function write(lvl, tag, msg) {
  if (!LEVELS[lvl]) lvl = 'info';
  // LOG_REQUESTS=1 : requetes HTTP notees quel que soit le niveau choisi.
  if (!enabled(lvl) && !(process.env.LOG_REQUESTS === '1' && (tag === 'http' || tag === 'plex-http'))) return;
  const entry = { id: ++seq, at: Date.now(), level: lvl, tag: tag || 'serveur', who: who(), msg: redact(msg) };
  lines.push(entry);
  if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
  if (lvl === 'error') errors.push(entry.at);
  if (errors.length > 500) errors.shift();
  const line = `${new Date(entry.at).toISOString()} ${lvl.toUpperCase().padEnd(5)} [${entry.tag}]${entry.who ? ` <${entry.who}>` : ''} ${entry.msg}`;
  const out = original || console;
  (lvl === 'error' ? out.error : lvl === 'warn' ? out.warn : out.log).call(console, line);
  toFile(line);
  for (const fn of subscribers) {
    try {
      fn(entry);
    } catch {}
  }
}

/** Ligne venue de console.* : categorie et niveau deduits du texte. */
function fromConsole(base, args) {
  const { tag, msg } = parse(format(args));
  let lvl = base;
  if (base === 'info') {
    if (ERROR_RE.test(msg) || tag === 'erreur') lvl = 'error';
    else if (DEBUG_TAGS.has(tag)) lvl = 'debug';
    else if (WARN_RE.test(msg)) lvl = 'warn';
  }
  write(lvl, tag === 'erreur' ? 'serveur' : tag, msg);
}

/** console.log / info / warn / error / debug passent par le journal (une seule fois). */
function install() {
  if (original) return;
  original = { log: console.log, warn: console.warn, error: console.error };
  console.log = (...a) => fromConsole('info', a);
  console.info = (...a) => fromConsole('info', a);
  console.warn = (...a) => fromConsole('warn', a);
  console.error = (...a) => fromConsole('error', a);
  console.debug = (...a) => fromConsole('debug', a);
}

/** Journal d'un module : log.info('message'), log.debug(...), log.warn(...), log.error(...). */
function child(tag) {
  const at = (lvl) => (...a) => write(lvl, tag, format(a));
  return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error'), enabled };
}

// ---- Lecture (console de l'admin) ------------------------------------------------------------

/** Lignes en memoire apres l'id donne (les plus recentes, limit au plus). */
function since(after = 0, limit = MAX_LINES) {
  const out = lines.filter((l) => l.id > after);
  return out.slice(-limit);
}

function subscribe(fn) {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

/** Fichiers du journal (ancien puis courant), pour le telechargement. */
function files() {
  const dir = logDir();
  if (!dir) return [];
  return ['stremfin.1.log', 'stremfin.log'].map((f) => path.join(dir, f)).filter((f) => fs.existsSync(f));
}

/** Requete en cours (contexte pose par run()), sinon null. */
const request = () => current.getStore() || null;

module.exports = { LEVELS, install, run, who, request, child, write, level, enabled, requestsEnabled, redact, recentErrors, since, subscribe, files, _test: { parse, fromConsole } };
