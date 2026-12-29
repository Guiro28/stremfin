// Telechargements : ressources que l'admin propose aux profils (apps a installer, fichiers...).
// Chacune peut avoir, ensemble ou non : un lien, un code de l'app Downloader (AFTVnews,
// aftv.news/<code>) et un fichier envoye sur le serveur (data/downloads/<id>/).
// Gardees dans config.downloads ; chacune est attribuee a tous les profils ou a certains.
// Un fichier envoye se telecharge sans connexion (l'app Downloader de la TV n'a pas de session),
// a une adresse publique avec un jeton aleatoire : /stremfin/dl/<jeton>/<nom>.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Transform, pipeline } = require('stream');
const config = require('./config');

const DIR = path.join(config.DATA_DIR, 'downloads');
const CODE_RE = /^\d{4,10}$/;
const ID_RE = /^[0-9a-f]{12}$/;
const MAX_FILE = 4 * 1024 ** 3; // 4 Go

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

/** Liste gardee ; les ressources de la premiere version (lien OU code, champ kind) sont converties. */
function list() {
  const items = config.get().downloads || [];
  for (const d of items) {
    if (!d.kind) continue;
    if (d.kind === 'downloader') {
      d.codeTarget = d.url || '';
      d.url = '';
    }
    delete d.kind;
  }
  return items;
}

function save(items) {
  config.get().downloads = items;
  config.save();
}

function cleanUrl(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  let u;
  try {
    u = new URL(s);
  } catch {
    throw bad('Adresse invalide');
  }
  if (!/^https?:$/.test(u.protocol)) throw bad('Adresse invalide : http ou https seulement');
  return u.href;
}

/** Nom de fichier sur : sans dossier ni caracteres interdits sous Windows. */
function cleanFileName(name) {
  const base = String(name || '').split(/[\\/]/).pop();
  const s = base.replace(/[\x00-\x1f<>:"|?*]/g, '').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 150);
  return s || 'fichier';
}

/** Nom du fichier au bout d'une adresse (ex. app.apk), ou ''. */
function fileName(url) {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    return /\.[a-z0-9]{2,5}$/i.test(last) ? last.slice(0, 120) : '';
  } catch {
    return '';
  }
}

/**
 * Adresse affichee par la page de redirection d'AFTVnews ("Redirecting in 6 seconds to: <lien>"),
 * ou '' : pour un code inconnu, la page n'a pas ce bloc.
 */
function targetOfPage(html) {
  const href = html.match(/class=["'][^"']*\bredirect-message\b[^"']*["'][^>]*>[\s\S]*?<a\b[^>]*\bhref=["']([^"']+)["']/i)?.[1];
  if (!href) return '';
  try {
    const u = new URL(href.replace(/&#0*39;|&#x27;/gi, "'").replace(/&quot;/gi, '"').replace(/&amp;/gi, '&'));
    return /^https?:$/.test(u.protocol) ? u.href : '';
  } catch {
    return '';
  }
}

/**
 * Adresse vers laquelle renvoie un code Downloader, ou '' si le code est inconnu ou le site
 * injoignable. aftv.news/<code> -> go.aftvnews.com/<code> -> page qui affiche la destination
 * (autrefois une redirection directe, toujours acceptee). Le fichier n'est pas telecharge.
 */
async function resolveCode(code) {
  if (!CODE_RE.test(String(code))) return '';
  const aftv = (u) => /(^|\.)aftv(news)?\.(news|com)$/i.test(u.hostname);
  let url = new URL(`https://aftv.news/${code}`);
  try {
    for (let hop = 0; hop < 5; hop++) {
      const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'Stremfin' } });
      const loc = r.headers.get('location');
      if (!(r.status >= 300 && r.status < 400 && loc)) return r.ok ? targetOfPage(await r.text()) : '';
      url = new URL(loc, url);
      if (!aftv(url)) return /^https?:$/.test(url.protocol) ? url.href : '';
    }
  } catch {}
  return '';
}

function dirOf(id) {
  if (!ID_RE.test(id)) throw bad('Ressource introuvable', 404);
  return path.join(DIR, id);
}

function dropFile(d) {
  if (!d.file) return;
  try {
    fs.rmSync(path.join(dirOf(d.id), d.file.name), { force: true });
  } catch {}
  delete d.file;
}

/**
 * Champs envoyes par l'admin. withFile : un fichier va etre envoye juste apres (la ressource peut
 * alors n'avoir ni lien ni code) ; removeFile : retirer le fichier deja envoye.
 */
async function normalize(body, prev = {}) {
  const b = body || {};
  const name = String(b.name ?? prev.name ?? '').trim().slice(0, 80);
  if (!name) throw bad('Donne un nom à la ressource');
  const code = String(b.code ?? prev.code ?? '').replace(/\s+/g, '');
  if (code && !CODE_RE.test(code)) throw bad('Code Downloader invalide (4 à 10 chiffres)');
  const out = {
    ...prev,
    id: prev.id || crypto.randomBytes(6).toString('hex'),
    name,
    note: String(b.note ?? prev.note ?? '').trim().slice(0, 300),
    url: cleanUrl(b.url ?? prev.url),
    code,
    all: b.all !== undefined ? !!b.all : prev.all !== undefined ? prev.all : true,
    profiles: Array.isArray(b.profiles) ? [...new Set(b.profiles.map(String))].filter((id) => config.getProfile(id)) : prev.profiles || [],
    createdAt: prev.createdAt || Date.now(),
    updatedAt: Date.now()
  };
  if (b.removeFile) dropFile(out);
  if (b.removeBanner) dropBanner(out);
  if (!out.url && !out.code && !out.file && !b.withFile) throw bad('Donne un lien, un code Downloader ou un fichier');
  // Destination du code : relue si le code change (ou n'avait pas pu etre lue).
  out.codeTarget = !code ? '' : code === prev.code && prev.codeTarget ? prev.codeTarget : await resolveCode(code);
  return out;
}

const fileUrl = (f) => `/stremfin/dl/${f.token}/${encodeURIComponent(f.name)}`;

function view(d) {
  return {
    id: d.id,
    name: d.name,
    note: d.note || '',
    url: d.url || '',
    urlFile: fileName(d.url || ''),
    code: d.code || '',
    codeTarget: d.codeTarget || '',
    file: d.file ? { name: d.file.name, size: d.file.size, url: fileUrl(d.file), uploadedAt: d.file.uploadedAt } : null,
    banner: d.banner ? `/stremfin/dl-icon/${d.id}?v=${d.banner.at}` : null,
    all: !!d.all,
    profiles: (d.profiles || []).filter((id) => config.getProfile(id)),
    createdAt: d.createdAt,
    updatedAt: d.updatedAt
  };
}

/** Liste complete pour l'admin, dans l'ordre choisi. */
function adminView() {
  return list().map(view);
}

/** Ressources visibles par un profil. */
function forProfile(profileId) {
  return list()
    .filter((d) => d.all || (d.profiles || []).includes(profileId))
    .map((d) => {
      const v = view(d);
      delete v.profiles;
      delete v.all;
      return v;
    });
}

async function create(body) {
  const d = await normalize(body);
  save([...list(), d]);
  return view(d);
}

async function update(id, body) {
  const items = list();
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return null;
  items[i] = await normalize(body, items[i]);
  save(items);
  return view(items[i]);
}

function remove(id) {
  const before = list();
  const after = before.filter((x) => x.id !== id);
  if (after.length === before.length) return false;
  try {
    fs.rmSync(dirOf(id), { recursive: true, force: true });
  } catch {}
  save(after);
  return true;
}

/** Nouvel ordre (liste d'ids) ; les ids absents gardent leur place a la fin. */
function reorder(ids) {
  const items = list();
  const pos = new Map((Array.isArray(ids) ? ids : []).map((id, n) => [String(id), n]));
  items.sort((a, b) => (pos.has(a.id) ? pos.get(a.id) : 1e9) - (pos.has(b.id) ? pos.get(b.id) : 1e9));
  save(items);
}

/** Relit l'adresse de destination du code Downloader. */
async function refresh(id) {
  const items = list();
  const d = items.find((x) => x.id === id);
  if (!d) return null;
  if (d.code) {
    d.codeTarget = await resolveCode(d.code);
    d.updatedAt = Date.now();
    save(items);
  }
  return view(d);
}

/**
 * Fichier envoye par l'admin (corps de la requete lu en flux, sans tout garder en memoire).
 * Remplace le fichier precedent ; nouveau jeton, donc nouvelle adresse.
 */
async function saveFile(id, name, req) {
  const d = list().find((x) => x.id === id);
  if (!d) return null;
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_FILE) throw bad('Fichier trop lourd (4 Go max.)', 413);
  const dir = dirOf(id);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.envoi-${crypto.randomBytes(4).toString('hex')}`);
  let size = 0;
  const counter = new Transform({
    transform(chunk, enc, cb) {
      size += chunk.length;
      cb(size > MAX_FILE ? bad('Fichier trop lourd (4 Go max.)', 413) : null, chunk);
    }
  });
  try {
    await new Promise((resolve, reject) => pipeline(req, counter, fs.createWriteStream(tmp), (e) => (e ? reject(e.status ? e : bad('Envoi interrompu')) : resolve())));
    if (!size) throw bad('Fichier vide');
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  // Relue apres l'envoi (la config a pu changer pendant ce temps).
  const items = list();
  const cur = items.find((x) => x.id === id);
  if (!cur) {
    fs.rmSync(tmp, { force: true });
    return null;
  }
  dropFile(cur);
  const safe = cleanFileName(name);
  fs.renameSync(tmp, path.join(dir, safe));
  cur.file = { name: safe, size, token: crypto.randomBytes(12).toString('base64url'), uploadedAt: Date.now() };
  cur.updatedAt = Date.now();
  save(items);
  return view(cur);
}

function removeFile(id) {
  const items = list();
  const d = items.find((x) => x.id === id);
  if (!d) return null;
  dropFile(d);
  d.updatedAt = Date.now();
  save(items);
  return view(d);
}

/**
 * Icone de la ressource au format Android TV (banniere 16:9, 1280 x 720 comme sur le Play Store) :
 * image envoyee par l'admin, gardee dans data/downloads/<id>/banniere.<ext>.
 */
function saveBanner(id, buf) {
  const avatars = require('./avatars');
  const items = list();
  const d = items.find((x) => x.id === id);
  if (!d) return null;
  if (!Buffer.isBuffer(buf) || !buf.length) throw bad('Image vide');
  if (buf.length > avatars.MAX_BYTES) throw bad('Image trop lourde (3 Mo max.)');
  const ext = avatars.sniff(buf);
  if (!ext) throw bad('Format non pris en charge (PNG, JPEG, WebP ou GIF)');
  const dir = dirOf(id);
  fs.mkdirSync(dir, { recursive: true });
  dropBanner(d);
  fs.writeFileSync(path.join(dir, `banniere.${ext}`), buf);
  d.banner = { ext, at: Date.now() };
  d.updatedAt = Date.now();
  save(items);
  return view(d);
}

function dropBanner(d) {
  if (!d.banner) return;
  try {
    fs.rmSync(path.join(dirOf(d.id), `banniere.${d.banner.ext}`), { force: true });
  } catch {}
  delete d.banner;
}

function removeBanner(id) {
  const items = list();
  const d = items.find((x) => x.id === id);
  if (!d) return null;
  dropBanner(d);
  d.updatedAt = Date.now();
  save(items);
  return view(d);
}

/** { file, type } de l'icone d'une ressource, ou null. */
function bannerFile(id) {
  if (!ID_RE.test(String(id || ''))) return null;
  const d = list().find((x) => x.id === id);
  if (!d?.banner) return null;
  const file = path.join(dirOf(id), `banniere.${d.banner.ext}`);
  return fs.existsSync(file) ? { file, type: require('./avatars').TYPES[d.banner.ext] || 'application/octet-stream' } : null;
}

/** Fichier a servir pour un jeton (adresse publique), ou null. */
function publicFile(token) {
  if (!/^[A-Za-z0-9_-]{16}$/.test(String(token || ''))) return null;
  const d = list().find((x) => x.file && x.file.token === token);
  if (!d) return null;
  const file = path.join(dirOf(d.id), d.file.name);
  return fs.existsSync(file) ? { file, name: d.file.name } : null;
}

module.exports = { adminView, forProfile, create, update, remove, reorder, refresh, saveFile, removeFile, publicFile, saveBanner, removeBanner, bannerFile, resolveCode };
