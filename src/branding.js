// Nom et logo de l'interface web de Stremfin (admin, espace utilisateur, connexion, invitation, /pin),
// choisis par l'admin. Le nom affiche dans les apps reste le "nom du serveur" (settings.serverName).
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const config = require('./config');
const avatars = require('./avatars');

const DIR = path.join(config.DATA_DIR, 'branding');
const ICON = path.join(__dirname, '..', 'public', 'admin', 'icon-192.png');
const DEFAULT_NAME = 'Stremfin';

const name = () => config.get().settings.uiName || DEFAULT_NAME;

/** { file, type, url } du logo choisi, ou null (logo de Stremfin). */
function logo() {
  const f = config.get().settings.uiLogo;
  if (!f) return null;
  const file = path.join(DIR, path.basename(f));
  if (!fs.existsSync(file)) return null;
  return { file, type: avatars.TYPES[path.extname(file).slice(1)] || 'application/octet-stream', url: `/stremfin/brand-logo/${path.basename(f)}` };
}

function dropFile() {
  const f = config.get().settings.uiLogo;
  if (f) try { fs.unlinkSync(path.join(DIR, path.basename(f))); } catch {}
}

function saveLogo(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw new Error('Image vide');
  if (buf.length > avatars.MAX_BYTES) throw new Error('Image trop lourde (3 Mo max.)');
  const ext = avatars.sniff(buf);
  if (!ext) throw new Error('Format non pris en charge (PNG, JPEG, WebP ou GIF)');
  fs.mkdirSync(DIR, { recursive: true });
  // Date dans le nom : une nouvelle image a une nouvelle adresse (caches des navigateurs).
  const file = `logo-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(DIR, file), buf);
  dropFile();
  config.get().settings.uiLogo = file;
  config.save();
}

function removeLogo() {
  dropFile();
  config.get().settings.uiLogo = '';
  config.save();
}

const attr = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Empreinte des fichiers de public/, ajoutee a l'adresse des scripts et des styles (?v=...). Un proxy
// qui garde ces fichiers (Nginx Proxy Manager, « Cache Assets ») servait sinon les anciens apres une
// mise a jour. Calculee a chaque page : public/ est relu sans redemarrer.
const PUBLIC = path.join(__dirname, '..', 'public');
const STAMPED = ['.', 'admin', 'admin/i18n', 'pin', 'invite'];

function stamp() {
  const hash = crypto.createHash('sha1');
  for (const dir of STAMPED) {
    for (const f of fs.readdirSync(path.join(PUBLIC, dir)).sort()) {
      if (!/\.(js|css)$/.test(f)) continue;
      const s = fs.statSync(path.join(PUBLIC, dir, f));
      hash.update(`${dir}/${f}:${s.size}:${Math.round(s.mtimeMs)};`);
    }
  }
  return hash.digest('hex').slice(0, 10);
}

/** Ajoute l'empreinte aux scripts et aux styles d'une page. */
function versioned(html) {
  const v = stamp();
  return html.replace(/((?:src|href)="[^"?:]+\.(?:js|css))"/g, (m, url) => `${url}?v=${v}"`);
}

/** Page HTML de l'interface avec le nom et le logo choisis (lus ensuite par public/admin/prefs.js). */
function page(file) {
  const html = versioned(fs.readFileSync(file, 'utf8'));
  const n = attr(name());
  const l = logo();
  let out = html;
  if (n !== DEFAULT_NAME) out = out.replace(/\bStremfin\b/g, () => n).replace('<html ', () => `<html data-app-name="${n}" `);
  if (l) {
    out = out
      .replace(/<link rel="icon"[^>]*>\s*<link rel="icon"[^>]*>/, () => `<link rel="icon" type="${l.type}" href="${l.url}">`)
      .replace(/(<link rel="apple-touch-icon" href=")[^"]*/, (m, a) => a + l.url)
      .replace(/(<div class="brand-logo"><img src=")[^"]*/, (m, a) => a + l.url)
      .replace('<html ', () => `<html data-app-logo="${l.url}" `);
  }
  return out;
}

const send = (res, file) => res.type('html').send(page(file));

/** Logo public (page de connexion comprise), et icone du navigateur. */
function routes(app) {
  app.get('/stremfin/brand-logo/:file', (req, res) => {
    const l = logo();
    if (!l || path.basename(l.file) !== req.params.file) return res.status(404).end();
    res.setHeader('Cache-Control', 'public, max-age=2592000');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(l.type).sendFile(l.file);
  });
  app.get('/favicon.ico', (req, res) => {
    const l = logo();
    if (l) return res.type(l.type).sendFile(l.file, { maxAge: '1h' });
    res.type('png').sendFile(ICON, { maxAge: '1h' });
  });
}

module.exports = { name, logo, saveLogo, removeLogo, versioned, send, routes };
