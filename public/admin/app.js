'use strict';
// Interface d'administration de Stremfin (application d'une page, sans dependance).
// Textes : t('texte francais') (voir prefs.js) ; le francais sert de cle de traduction.

// ---- Utilitaires ------------------------------------------------------------------------

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n || 0).toLocaleString(UI.locale);

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17.5 14.5c2 .4 3.5 2 4 4.5"/>',
  devices: '<rect x="2" y="4" width="15" height="11" rx="1.5"/><path d="M6 19h7"/><rect x="18" y="8" width="4" height="12" rx="1"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5 3.5-5 3.5z"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  tv: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M8 2l4 4 4-4"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 5.2 5.2L21 13l-8 8-3-3 8-8-1.3-1.3a4 4 0 0 0-5.2-5.2l2.8 2.8-2 2-2.8-2.8"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  puzzle: '<path d="M9 3h4v3a2 2 0 1 0 4 0V3h4v6h-3a2 2 0 1 0 0 4h3v8h-6v-3a2 2 0 1 0-4 0v3H3v-8h3a2 2 0 1 0 0-4H3V3z"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  restore: '<path d="M4 12a8 8 0 1 0 2.3-5.7"/><path d="M4 4v5h5"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>',
  chart: '<path d="M4 20V11M10 20V5M16 20v-8M21 20H3"/>'
};

/** Taille lisible : "12,3 Mo". */
function fmtSize(bytes) {
  if (bytes >= 1e9) return t('{n} Go', { n: (bytes / 1e9).toLocaleString(UI.locale, { maximumFractionDigits: 1 }) });
  if (bytes >= 1e6) return t('{n} Mo', { n: (bytes / 1e6).toLocaleString(UI.locale, { maximumFractionDigits: 1 }) });
  return t('{n} Ko', { n: Math.max(1, Math.round(bytes / 1e3)) });
}

/** Date et heure dans la langue de l'interface. */
const fmtDate = (ts) => new Date(ts).toLocaleString(UI.locale, { dateStyle: 'medium', timeStyle: 'short' });

function icon(name, extra = '') {
  return `<svg class="icon ${extra}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

// Icone de Stremfin (public/admin/icon.svg) : les flux des addons arrivent dans le bouton lecture.
const LOGO = `<img src="${UI.brand.logo}" alt="">`;

// Liens du projet en bas de la barre laterale (comme Nuvio Manager) : Discord et GitHub.
const SOCIAL = [
  { name: 'Discord', url: 'https://discordapp.com/invite/ZhWvKVmTuh', svg: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M20.317 4.3698a19.7913 19.7913 0 0 0-4.8851-1.5152.0741.0741 0 0 0-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 0 0-.0785-.037 19.7363 19.7363 0 0 0-4.8852 1.515.0699.0699 0 0 0-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 0 0 .0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 0 0 .0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 0 0-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 0 1-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 0 1 .0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 0 1 .0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 0 1-.0066.1276 12.2986 12.2986 0 0 1-1.873.8914.0766.0766 0 0 0-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 0 0 .0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 0 0 .0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 0 0-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>' },
  { name: 'GitHub', url: 'https://github.com/Guiro28/stremfin', svg: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg>' }
];
const socialLinks = () =>
  `<div class="side-social">${SOCIAL.map(({ name, url, svg }) => `<a class="social-btn" href="${url}" target="_blank" rel="noopener noreferrer" aria-label="${name}" title="${name}">${svg}</a>`).join('')}</div>`;

function ago(ts) {
  if (!ts) return t('jamais');
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return t("à l'instant");
  if (s < 3600) return t('il y a {n} min', { n: Math.floor(s / 60) });
  if (s < 86400) return t('il y a {n} h', { n: Math.floor(s / 3600) });
  if (s < 30 * 86400) return t('il y a {n} j', { n: Math.floor(s / 86400) });
  return new Date(ts).toLocaleDateString(UI.locale);
}

function duration(ms) {
  const h = Math.floor(ms / 3600e3);
  if (h >= 24) return t('{d} j {h} h', { d: Math.floor(h / 24), h: h % 24 });
  return t('{h} h {m} min', { h, m: Math.floor((ms % 3600e3) / 60e3) });
}

function hue(name) {
  let h = 0;
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

function avatar(p, size = 'm') {
  if (p.avatarUrl) return `<div class="avatar ${size}"><img src="${esc(p.avatarUrl)}" alt=""></div>`;
  const initials = String(p.name || '?').trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return `<div class="avatar ${size}" style="background:hsl(${hue(p.name)} 55% 42%)">${esc(initials)}</div>`;
}

function toast(msg, error = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (error ? ' error' : '');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), error ? 5000 : 2600);
}

async function api(method, path, body) {
  const init = { method, headers: { 'X-Stremfin': '1' }, credentials: 'same-origin' };
  if (body instanceof Blob) {
    init.body = body;
    init.headers['Content-Type'] = body.type || 'application/octet-stream';
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers['Content-Type'] = 'application/json';
  }
  const r = await fetch('/stremfin/api' + path, init);
  let data = null;
  try { data = await r.json(); } catch {}
  // Messages du serveur (en francais) traduits ici : ils servent de cle.
  if (r.status === 401 && !path.startsWith('/auth/')) {
    state.authed = false;
    render();
    throw new Error(t(data?.error || 'Session expirée'));
  }
  if (!r.ok) throw new Error(data?.error ? t(data.error) : t('Erreur {n}', { n: r.status }));
  return data;
}

/** Execute une action asynchrone en desactivant le bouton et en affichant les erreurs. */
async function busy(btn, fn, okMsg) {
  const label = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>' + label;
  }
  try {
    const r = await fn();
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) {
    toast(e.message, true);
    return undefined;
  } finally {
    if (btn && btn.isConnected) {
      btn.disabled = false;
      btn.innerHTML = label;
    }
  }
}

// ---- Fenetres modales -----------------------------------------------------------------------

function modal({ title, lead = '', body = '', okLabel = t('Valider'), okClass = 'primary', cancelLabel = t('Annuler'), onOk, wide = false, sticky = false }) {
  return new Promise((resolve) => {
    const bd = document.createElement('div');
    bd.className = 'backdrop';
    bd.innerHTML = `<form class="modal" style="${wide ? 'width:min(720px,100%)' : ''}" novalidate>
      <h2>${esc(title)}</h2>${lead ? `<p class="lead">${lead}</p>` : ''}
      <div class="modal-body">${body}</div>
      <div class="foot">${cancelLabel ? `<button type="button" class="btn ghost" data-close>${esc(cancelLabel)}</button>` : ''}
        ${okLabel ? `<button type="submit" class="btn ${okClass}">${esc(okLabel)}</button>` : ''}</div>
    </form>`;
    const close = (v) => {
      bd.remove();
      document.removeEventListener('keydown', onKey);
      resolve(v);
    };
    // sticky : une saisie longue ne se perd pas sur un clic a cote ou Echap.
    const onKey = (e) => e.key === 'Escape' && !sticky && close(null);
    document.addEventListener('keydown', onKey);
    bd.addEventListener('mousedown', (e) => e.target === bd && !sticky && close(null));
    $('[data-close]', bd)?.addEventListener('click', () => close(null));
    const form = $('form', bd);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit]', form);
      if (!onOk) return close(true);
      const r = await busy(btn, () => onOk(form));
      if (r !== undefined && r !== false) close(r);
    });
    document.body.appendChild(bd);
    ($('input:not([type=hidden]), select', form) || $('button[type=submit]', form))?.focus();
  });
}

function confirmDialog(title, lead, okLabel = t('Confirmer'), danger = false) {
  return modal({ title, lead, okLabel, okClass: danger ? 'danger solid' : 'primary' });
}

// ---- Listes reordonnables (souris, tactile et clavier) ----------------------------------------

function sortable(list, onChange) {
  const keys = () => $$('.item', list).map((i) => i.dataset.key);
  list.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.handle');
    if (!handle || !list.contains(handle) || handle.disabled) return;
    const item = handle.closest('.item');
    e.preventDefault();
    const before = keys().join('|');
    item.classList.add('dragging');
    // Suivi sur toute la fenetre : le pointeur peut quitter la poignee pendant le glisser.
    const move = (ev) => {
      const others = $$('.item:not(.dragging)', list).filter((o) => o.offsetParent !== null);
      const next = others.find((o) => {
        const r = o.getBoundingClientRect();
        return ev.clientY < r.top + r.height / 2;
      });
      if (next) list.insertBefore(item, next);
      else list.appendChild(item);
    };
    const up = () => {
      item.classList.remove('dragging');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (keys().join('|') !== before) onChange(keys());
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
  list.addEventListener('keydown', (e) => {
    const handle = e.target.closest('.handle');
    if (!handle || handle.disabled || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const item = handle.closest('.item');
    if (e.key === 'ArrowUp' && item.previousElementSibling) list.insertBefore(item, item.previousElementSibling);
    else if (e.key === 'ArrowDown' && item.nextElementSibling) list.insertBefore(item.nextElementSibling, item);
    else return;
    handle.focus();
    onChange(keys());
  });
}

const handleBtn = (disabled = false) =>
  `<button type="button" class="handle" title="${esc(t('Glisser pour réordonner (ou flèches haut/bas)'))}" aria-label="${esc(t('Déplacer'))}" ${disabled ? 'disabled style="visibility:hidden"' : ''}>${icon('grip')}</button>`;

const toggle = (attrs, checked, disabled = false) =>
  `<label class="switch"><input type="checkbox" ${attrs} ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span></span></label>`;

/** Bouton clair / sombre (theme garde dans le navigateur). */
const themeBtn = (id) => {
  const light = UI.theme() === 'light';
  return `<button type="button" class="btn ghost icon-only" id="${id}" title="${esc(light ? t('Passer en mode sombre') : t('Passer en mode clair'))}" aria-label="${esc(light ? t('Passer en mode sombre') : t('Passer en mode clair'))}">${icon(light ? 'moon' : 'sun')}</button>`;
};
function bindTheme(id) {
  const b = $('#' + id);
  if (!b) return;
  b.onclick = () => {
    UI.toggleTheme();
    b.outerHTML = themeBtn(id);
    bindTheme(id);
  };
}

// ---- Etat et navigation ------------------------------------------------------------------------

const state = { authed: false, setup: false, role: null, username: '', profileId: null, info: null, settings: null, profiles: [], profile: null };

// Libelles en francais (cles de traduction), traduits a l'affichage.
const NAV_ADMIN = [
  { group: null, items: [{ id: 'dashboard', label: 'Tableau de bord', icon: 'dashboard' }, { id: 'stats', label: 'Statistiques', icon: 'chart' }] },
  { group: 'Utilisateurs', items: [{ id: 'profiles', label: 'Profils', icon: 'users' }, { id: 'devices', label: 'Appareils', icon: 'devices' }, { id: 'downloads', label: 'Téléchargements', icon: 'download' }] },
  { group: 'Bibliothèque', items: [{ id: 'libraries', label: 'Bibliothèques', icon: 'layers' }, { id: 'home', label: 'Accueil', icon: 'dashboard' }, { id: 'library', label: 'Addons', icon: 'puzzle' }, { id: 'collections', label: 'Collections', icon: 'layers' }, { id: 'iptv', label: 'TV en direct', icon: 'tv' }, { id: 'recordings', label: 'Enregistrements', icon: 'film' }] },
  {
    group: 'Réglages',
    items: [
      { id: 'settings/server', label: 'Serveur', icon: 'server' },
      { id: 'settings/playback', label: 'Lecture et réseau', icon: 'play' },
      { id: 'settings/metadata', label: 'Métadonnées', icon: 'film' },
      { id: 'settings/tracking', label: 'Suivi', icon: 'refresh' },
      { id: 'settings/web', label: 'Client web', icon: 'globe' },
      { id: 'plex', label: 'Apps Plex', icon: 'devices' }
    ]
  },
  { group: 'Système', items: [{ id: 'backups', label: 'Sauvegardes', icon: 'archive' }, { id: 'maintenance', label: 'Maintenance', icon: 'wrench' }, { id: 'logs', label: 'Journal', icon: 'terminal' }, { id: 'security', label: 'Sécurité', icon: 'shield' }] }
];

/** Un utilisateur ne voit que les onglets de son propre profil. */
function navFor() {
  if (state.role === 'admin') return NAV_ADMIN;
  return [{ group: 'Mon compte', items: [...PROFILE_TABS.map((x) => ({ id: `me/${x.id}`, label: x.label, icon: x.icon })), { id: 'stats', label: 'Statistiques', icon: 'chart' }] }];
}

function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'setup') return { page: 'setup', parts };
  if (state.role !== 'admin') return parts[0] === 'stats' ? { page: 'stats', parts } : { page: 'me', parts: parts[0] === 'me' ? ['me', (parts[1] || 'login').split('?')[0], ...parts.slice(2)] : ['me', 'login'] };
  if (!parts.length) return { page: 'dashboard', parts: [] };
  if (parts[0] === 'settings') return { page: `settings/${parts[1] || 'server'}`, parts };
  return { page: parts[0], parts };
}

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

window.addEventListener('hashchange', () => render());

async function boot() {
  await UI.ready;
  try {
    const s = await api('GET', '/auth/status');
    state.setup = s.setup;
    state.authed = s.authenticated;
    state.username = s.username || '';
    state.role = s.role;
    state.profileId = s.profileId;
    state.web = s.web;
  } catch (e) {
    $('#app').innerHTML = `<div class="auth"><div class="card"><p>${esc(e.message)}</p></div></div>`;
    return;
  }
  render();
}

async function render() {
  if (!state.authed) return renderAuth();
  if (!$('.shell')) renderShell();
  const r = route();
  const here = r.page === 'me' ? `me/${r.parts[1]}` : r.page === 'setup' ? 'profiles' : r.page;
  // Configuration guidee d'un utilisateur : sans la barre laterale.
  $('.shell').classList.toggle('focus', r.page === 'setup' && state.role !== 'admin');
  $$('.nav-item[data-nav]').forEach((a) => a.classList.toggle('active', here === a.dataset.nav || here.startsWith(a.dataset.nav + '/')));
  $('.shell').classList.remove('menu-open');
  updateCrumb();
  const main = $('#main');
  try {
    if (!state.info) state.info = await api('GET', '/server-info');
    if (state.role === 'admin' && !state.settings) state.settings = await api('GET', '/settings');
    const page = PAGES[r.page] || (state.role === 'admin' ? PAGES.dashboard : PAGES.me);
    await page(main, r.parts);
  } catch (e) {
    if (state.authed) main.innerHTML = `<div class="card empty">${icon('alert')}<p>${esc(e.message)}</p></div>`;
  }
  window.scrollTo(0, 0);
}

function renderShell() {
  document.title = state.role === 'admin' ? t('Stremfin · Administration') : t('Stremfin · Mon espace');
  $('#app').innerHTML = `<div class="shell">
    <aside class="sidebar">
      <div class="brand"><div class="brand-logo">${LOGO}</div><div><div class="brand-name">${t('Stremfin')}</div><div class="brand-sub">${state.role === 'admin' ? t('Administration') : t('Mon espace')}</div></div></div>
      ${navFor().map((g) => `${g.group ? `<div class="nav-group">${esc(t(g.group))}</div>` : ''}${g.items
        .map((i) => `<a class="nav-item" data-nav="${i.id}" href="#/${i.id}">${icon(i.icon)}<span>${esc(t(i.label))}</span></a>`)
        .join('')}`).join('')}
      ${state.web ? `<a class="nav-item" href="/web/" target="_blank" rel="noopener">${icon('play')}<span>${t('Regarder')}</span></a>` : ''}
      <div class="side-foot">${socialLinks()}<a id="appVersion" class="app-version" href="https://github.com/Guiro28/stremfin" target="_blank" rel="noopener noreferrer">dev</a></div>
    </aside>
    <div class="main-col">
      <header class="app-header">
        <div class="row" style="gap:10px;min-width:0"><button class="btn ghost icon-only menu-btn" id="menu" aria-label="${esc(t('Menu'))}">${icon('menu')}</button>
          <div class="breadcrumb"><span>${state.role === 'admin' ? t('Administration') : t('Mon espace')}</span> <span>/</span> <span id="crumb"></span></div></div>
        <div class="header-actions">${langMenu()}${themeToggle()}<button class="btn" id="logout" title="${esc(t('Connecté : {name}', { name: state.username }))}">${t('Déconnexion')}</button></div>
      </header>
      <main class="main" id="main"></main>
    </div>
  </div>`;
  $('#logout').onclick = async () => {
    await api('POST', '/auth/logout').catch(() => {});
    Object.assign(state, { authed: false, role: null, profileId: null, info: null, settings: null });
    render();
  };
  $('#menu').onclick = () => $('.shell').classList.toggle('menu-open');
  bindLangMenu($('#langMenu'));
  bindThemeToggle($('#themeToggle'));
  versionBadge($('#appVersion'));
}

// ---- Barre du haut (comme Nuvio Manager) : langue, theme, deconnexion -------------------------

// Drapeaux du menu des langues (viewBox 0 0 640 480), repris de Nuvio Manager.
const LANG_FLAGS = {
  fr: '<svg viewBox="0 0 640 480" aria-hidden="true"><path fill="#fff" d="M0 0h640v480H0z"/><path fill="#000091" d="M0 0h213.3v480H0z"/><path fill="#e1000f" d="M426.7 0H640v480H426.7z"/></svg>',
  en: '<svg viewBox="0 0 640 480" aria-hidden="true"><path fill="#012169" d="M0 0h640v480H0z"/><path fill="#fff" d="m75 0 244 181L562 0h78v62L400 241l240 178v61h-80L320 301 81 480H0v-60l239-178L0 64V0z"/><path fill="#c8102e" d="m424 281 216 159v40L369 281zm-184 20 6 35L54 480H0zM640 0v3L391 191l2-44L590 0zM0 0l239 176h-60L0 42z"/><path fill="#fff" d="M241 0v480h160V0zM0 160v160h640V160z"/><path fill="#c8102e" d="M0 193v96h640v-96zM273 0v480h96V0z"/></svg>',
  es: '<svg viewBox="0 0 640 480" aria-hidden="true"><path fill="#c60b1e" d="M0 0h640v480H0z"/><path fill="#ffc400" d="M0 120h640v240H0z"/></svg>',
  de: '<svg viewBox="0 0 640 480" aria-hidden="true"><path fill="#fc0" d="M0 320h640v160H0z"/><path fill="#000" d="M0 0h640v160H0z"/><path fill="red" d="M0 160h640v160H0z"/></svg>',
  it: '<svg viewBox="0 0 640 480" aria-hidden="true"><path fill="#fff" d="M0 0h640v480H0z"/><path fill="#009246" d="M0 0h213.3v480H0z"/><path fill="#ce2b37" d="M426.7 0H640v480H426.7z"/></svg>'
};

/** Menu des langues : drapeau et nom de la langue, liste deroulante. */
function langMenu() {
  const current = UI.languages.find((l) => l.code === UI.lang) || UI.languages[0];
  return `<details class="lang-menu" id="langMenu"><summary aria-label="${esc(t('Langue'))}"><span class="lang-flag">${LANG_FLAGS[current.code] || ''}</span><span class="lang-current-name">${esc(current.name)}</span><span class="lang-caret" aria-hidden="true">⌄</span></summary>
    <div class="lang-list" role="listbox">${UI.languages.map((l) => `<button type="button" role="option" data-lang="${l.code}" class="lang-option" aria-selected="${l.code === UI.lang}"><span class="lang-flag">${LANG_FLAGS[l.code] || ''}</span><span>${esc(l.name)}</span></button>`).join('')}</div></details>`;
}

let langOutside = null;
function bindLangMenu(menu) {
  if (!menu) return;
  menu.querySelectorAll('[data-lang]').forEach((b) => (b.onclick = () => UI.setLang(b.dataset.lang)));
  // Fermeture au clic en dehors (un seul gestionnaire, remplace a chaque rendu).
  if (langOutside) document.removeEventListener('pointerdown', langOutside);
  langOutside = (e) => {
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  };
  document.addEventListener('pointerdown', langOutside);
}

/** Bouton clair / sombre avec son libelle, comme Nuvio Manager. */
const themeToggle = () => {
  const light = UI.theme() === 'light';
  return `<button type="button" class="btn" id="themeToggle" aria-label="${esc(light ? t('Passer en mode sombre') : t('Passer en mode clair'))}">${light ? t('☾ Mode sombre') : t('☀ Mode clair')}</button>`;
};
function bindThemeToggle(b) {
  if (!b) return;
  b.onclick = () => {
    UI.toggleTheme();
    b.outerHTML = themeToggle();
    bindThemeToggle($('#themeToggle'));
  };
}

/** Titre de la page dans le fil d'Ariane : l'entree du menu qui correspond a l'adresse. */
function updateCrumb() {
  const el = $('#crumb');
  if (!el) return;
  const path = location.hash.replace(/^#\/?/, '') || (state.role === 'admin' ? 'dashboard' : 'me/login');
  const items = navFor().flatMap((g) => g.items);
  const hit = items.filter((i) => path === i.id || path.startsWith(i.id + '/')).sort((a, b) => b.id.length - a.id.length)[0];
  el.textContent = path.startsWith('setup') ? t('Configuration guidée') : hit ? t(hit.label) : '';
}

// Version en bas de la barre laterale, avec le lien vers le commit (comme Nuvio Manager).
let versionInfo = null;
async function versionBadge(el) {
  if (!el) return;
  try {
    versionInfo = versionInfo || (await (await fetch('/stremfin/api/version')).json());
  } catch {
    return;
  }
  const v = versionInfo;
  if (v.version) el.textContent = 'v' + v.version;
  if (v.sha) {
    el.href = `${v.repoUrl}/commit/${v.sha}`;
    el.title = `commit ${v.sha.slice(0, 7)}${v.date ? ' · ' + v.date.slice(0, 10) : ''}`;
  } else if (v.repoUrl) {
    el.href = v.repoUrl;
  }
}

// ---- Connexion / premier lancement -----------------------------------------------------------------

function renderAuth() {
  const setup = state.setup;
  document.title = t('Stremfin');
  $('#app').innerHTML = `<div class="auth"><form class="card stack" id="authForm" novalidate>
    <div class="brand"><div class="brand-logo">${LOGO}</div><div class="brand-name">${t('Stremfin')}</div></div>
    <h1>${setup ? t('Bienvenue') : t('Connexion')}</h1>
    <p class="lead">${setup ? t('Crée le compte administrateur. Il protège cette interface.') : t('Administrateur ou utilisateur : connecte-toi avec ton compte Stremfin.')}</p>
    <div class="field"><label for="u">${t("Nom d'utilisateur")}</label><input id="u" type="text" autocomplete="username" required></div>
    <div class="field"><label for="p">${t('Mot de passe')}</label><input id="p" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required>
      ${setup ? `<span class="help">${t('8 caractères minimum.')}</span>` : ''}</div>
    ${setup ? `<div class="field"><label for="p2">${t('Confirmer le mot de passe')}</label><input id="p2" type="password" autocomplete="new-password" required></div>` : ''}
    <div class="error" id="authError"></div>
    <button class="btn primary" type="submit">${setup ? t('Créer le compte') : t('Se connecter')}</button>
    ${setup ? '' : `<p class="small muted" style="text-align:center">${t('Connecter une app avec Quick Connect : <a href="/pin">page /pin</a>')}</p>
      ${state.web ? `<a class="btn ghost" href="/web/">${icon('play')}${t('Regarder dans le navigateur')}</a>` : ''}`}
    <div class="auth-tools">${UI.langSelect('authLang')}${themeBtn('authTheme')}</div>
  </form></div>`;
  $('#u').focus();
  UI.bindLang($('#authLang'));
  bindTheme('authTheme');
  $('#authForm').onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#authError');
    err.textContent = '';
    const username = $('#u').value.trim();
    const password = $('#p').value;
    if (setup && password !== $('#p2').value) return (err.textContent = t('Les mots de passe ne correspondent pas'));
    const r = await busy($('#authForm button[type=submit]'), async () => {
      try {
        return await api('POST', setup ? '/auth/setup' : '/auth/login', { username, password });
      } catch (ex) {
        err.textContent = ex.message;
        return false;
      }
    });
    if (r) {
      Object.assign(state, { authed: true, setup: false, username, role: r.role || 'admin', profileId: r.profileId || null, info: null, settings: null });
      if (location.hash && state.role !== 'admin') location.hash = '';
      render();
    }
  };
}

// ---- Pages -----------------------------------------------------------------------------------------

const PAGES = {};

function head(title, sub = '', actions = '') {
  return `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div><div class="row">${actions}</div></div>`;
}

function serverAddress() {
  return (state.info?.publicUrl || location.origin).replace(/\/+$/, '');
}

// Tableau de bord
PAGES.dashboard = async (main) => {
  const o = await api('GET', '/overview');
  main.innerHTML = `${head(t('Tableau de bord'), t('{name} · version {version} · en ligne depuis {uptime}', { name: esc(o.serverName), version: esc(o.version), uptime: duration(o.uptime) }))}
    <div class="grid grid-4">
      <div class="stat"><div class="label">${icon('users')} ${t('Profils')}</div><div class="value">${o.profiles}</div></div>
      <div class="stat"><div class="label">${icon('devices')} ${t('Appareils actifs')}</div><div class="value">${o.activeDevices}</div><div class="hint">${t('sur {n} connecté(s) · 24 h', { n: o.devices })}</div></div>
      <div class="stat"><div class="label">${icon('layers')} ${t('Titres indexés')}</div><div class="value">${num(o.indexedItems)}</div></div>
      <div class="stat"><div class="label">${icon('refresh')} ${t('Entrées en cache')}</div><div class="value">${num(o.cacheEntries)}</div></div>
    </div>
    <div class="grid grid-2" style="margin-top:16px">
      <div class="card">
        <div class="card-head"><div><h2>${t('Activité récente')}</h2><p>${t('Derniers titres lancés, tous profils confondus.')}</p></div></div>
        ${o.recent.length ? o.recent.map((r) => `<div class="recent">
            ${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy">` : '<div class="ph"></div>'}
            <div class="grow"><b>${esc(r.title)}</b><div class="small muted">${esc(r.profile)} · ${ago(r.at)}${r.played ? ` · ${t('vu')}` : ''}</div></div>
          </div>`).join('') : `<div class="empty">${icon('clock')}<p>${t("Rien de lancé pour l'instant.")}</p></div>`}
      </div>
      <div class="stack">
        <div class="card">
          <div class="card-head"><div><h2>${t('État')}</h2></div></div>
          <div class="setting"><div class="text"><b>TMDB</b><span>${t('Fiches traduites, Mes médias, sagas, collections.')}</span></div>
            <div class="control">${o.tmdb ? `<span class="badge ok">${t('Actif')}</span>` : `<a class="btn sm" href="#/settings/metadata">${t('Configurer')}</a>`}</div></div>
          <div class="setting"><div class="text"><b>${t("Passer l'intro")}</b><span>${t('Timestamps de TheIntroDB.')}</span></div>
            <div class="control">${o.introSkip ? `<span class="badge ok">${t('Actif')}</span>` : `<span class="badge">${t('Désactivé')}</span>`}</div></div>
          <div class="setting"><div class="text"><b>${t('Proxy interne')}</b><span id="proxyInternalInfo">${t('Vérification…')}</span></div>
            <div class="control" id="proxyInternal"><span class="spinner"></span></div></div>
          <div class="setting"><div class="text"><b>${t('Proxy externe')}</b><span id="proxyExternalInfo">${t('Vérification…')}</span></div>
            <div class="control" id="proxyExternal"><span class="spinner"></span></div></div>
          <div class="setting"><div class="text"><b>${t('Addons')}</b><span>${o.brokenAddons.length ? t('{n} addon(s) injoignable(s)', { n: o.brokenAddons.length }) : t('Tous les manifests répondent.')}</span></div>
            <div class="control">${o.brokenAddons.length ? `<a class="btn sm" href="#/maintenance">${t('Voir')}</a>` : `<span class="badge ok">${t('OK')}</span>`}</div></div>
        </div>
        <div class="howto">
          <h3>${t('Connecter une app Jellyfin')}</h3>
          <ol>
            <li>${t("Dans l'app : <b>Ajouter un serveur</b>, adresse {address}", { address: `<code>${esc(serverAddress())}</code>` })}</li>
            <li>${t("Nom d'utilisateur et mot de passe du profil")}</li>
            <li>${t('Ou <b>Quick Connect</b> : code à saisir sur {link}', { link: `<a href="/pin" target="_blank">${esc(serverAddress())}/pin</a>` })}</li>
          </ol>
        </div>
      </div>
    </div>`;
  proxyStatus();
};

/**
 * Statut des proxys (carte "Etat") : proxy interne = sortie par l'IP du serveur, proxy externe =
 * sortie par le proxy des Reglages. Teste via Cloudflare, resultat garde 5 min.
 */
async function proxyStatus() {
  let r;
  try {
    r = await api('GET', '/overview/proxies');
  } catch {
    return;
  }
  const set = (id, badge, info) => {
    if (!$('#' + id)) return;
    $('#' + id).innerHTML = badge;
    $('#' + id + 'Info').textContent = info;
  };
  const uses = (n) => t('{n} addon(s) de profil dans ce mode.', { n });
  set('proxyInternal', r.internal.ok ? `<span class="badge ok">${t('Actif')}</span>` : `<span class="badge bad">${t('Injoignable')}</span>`,
    `${t("La vidéo passe par le serveur, avec son IP.")} ${uses(r.internal.addons)}`);
  const ext = r.external;
  set('proxyExternal',
    !ext.configured ? `<a class="btn sm" href="#/settings/playback">${t('Configurer')}</a>`
      : !ext.ok ? `<span class="badge bad">${t('Injoignable')}</span>`
      : `<span class="badge ok">${t('Actif')}</span>`,
    ext.configured ? `${t('La vidéo passe par le serveur et le proxy externe.')} ${uses(ext.addons)}` : t('Aucun proxy externe configuré (Réglages → Lecture et réseau).'));
}

// Liste des profils
PAGES.profiles = async (main, parts) => {
  state.subparts = [];
  if (parts[1]) return profilePage(main, parts[1], (parts[2] || 'login').split('?')[0], false);
  state.profiles = await api('GET', '/profiles');
  main.innerHTML = `${head(t('Profils'), t('Chaque profil a ses identifiants, ses addons, ses bibliothèques, son accueil et sa progression.'), `<button class="btn primary" id="newProfile">${icon('plus')}${t('Nouveau profil')}</button>`)}
    <div class="profile-grid">
      ${state.profiles.map((p) => `<a class="card profile-card ${p.disabled ? 'disabled' : ''}" href="#/profiles/${p.id}">
        <div class="top">${avatar(p)}<div class="grow"><div class="name">${esc(p.name)}</div>
          <div class="row" style="gap:5px;margin-top:4px">
            ${p.disabled ? `<span class="badge bad">${t('Désactivé')}</span>` : ''}
            ${p.hasPassword ? '' : `<span class="badge warn">${t('Sans mot de passe')}</span>`}
            ${p.showOnLogin ? `<span class="badge accent">${t('Visible')}</span>` : ''}
          </div></div></div>
        <div class="stats">
          <div><b>${p.addonsCount}</b><span>${t('addons')}</span></div>
          <div><b>${p.librariesCount}</b><span>${t('biblio.')}</span></div>
          <div><b>${p.devicesCount}</b><span>${t('appareils')}</span></div>
          <div><b>${p.watchedCount}</b><span>${t('vus')}</span></div>
        </div>
        <div class="small muted">${t('Dernière activité : {when}', { when: ago(p.lastSeen) })}</div>
      </a>`).join('')}
      <button class="card profile-card new" id="newProfile2">${icon('plus')}<span>${t('Ajouter un profil')}</span></button>
    </div>
    <div id="invitesWrap" style="margin-top:16px"></div>`;
  $('#newProfile').onclick = $('#newProfile2').onclick = () => go('#/setup/new');
  drawInvites();
};

// ---- Liens d'invitation (page Profils) ---------------------------------------------------------
// La personne cree elle-meme son profil Stremfin (apps Jellyfin, Emby et Plex), puis suit la
// configuration guidee (wizard.js) avec ce que l'admin lui propose.

const INVITE_STATES = { pending: ['', 'En attente'], used: ['ok', 'Utilisé'], expired: ['warn', 'Expiré'] };

function inviteWhen(ts) {
  return ts ? new Date(ts).toLocaleString(UI.locale, { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

function invitesCard(list, fresh) {
  const rows = (list || [])
    .map((i) => {
      const [cls, label] = INVITE_STATES[i.state] || ['', i.state];
      const detail =
        i.state === 'used'
          ? t('Profil créé : {name}', { name: esc(i.profile || '?') })
          : i.state === 'pending'
            ? t('Valable jusqu’au {date}', { date: inviteWhen(i.expiresAt) })
            : t('Expiré le {date}', { date: inviteWhen(i.expiresAt) });
      const tpl = i.template ? ' · ' + t('Copie de {name}', { name: esc(i.template) }) : '';
      return `<div class="setting"><div class="text"><b>${esc(i.note || t('Invitation'))} <span class="badge ${cls}">${t(label)}</span></b><span>${detail}${tpl}${i.maxStreams === null ? '' : ` · ${t('Lectures simultanées : {n}', { n: streamsLabel(i.maxStreams) })}`}</span></div>
        <div class="control">${i.state === 'pending' ? `<button class="btn sm danger" type="button" data-invite-revoke="${esc(i.id)}">${t('Révoquer')}</button>` : `<button class="btn sm ghost" type="button" data-invite-revoke="${esc(i.id)}">${t('Retirer')}</button>`}</div></div>`;
    })
    .join('');
  const freshBox = fresh
    ? `<div class="setting"><div class="text"><b>${t('Lien créé')}</b><span>${t('Copie-le maintenant : il ne sera plus affiché ensuite.')}</span>
        <input type="text" readonly id="inviteFresh" value="${esc(`${serverAddress()}/invite/${fresh}`)}" style="margin-top:6px;font-family:var(--mono)"></div>
        <div class="control"><button class="btn primary" type="button" id="inviteCopy">${t('Copier')}</button></div></div>`
    : '';
  return `<div class="card" id="invites">
    <div class="card-head"><div><h2>${t('Invitations')}</h2><p>${t('Un lien à usage unique : la personne crée elle-même son profil Stremfin, pour les apps Jellyfin, Emby et Plex, puis le règle étape par étape : avatar, langues, addons, collections, TV en direct et comptes liés (dont Plex, qui rejoint ton foyer Plex).')}</p></div>
      <button class="btn primary" type="button" id="inviteNew">${icon('plus')}${t('Créer un lien')}</button></div>
    ${freshBox}
    ${rows || `<p class="small muted">${t('Aucune invitation.')}</p>`}
  </div>`;
}

/** Listes a proposer dans une invitation : addons, collections et sources du serveur. */
const OFFERS = [
  ['addons', 'Addons', 'Addons du serveur, avec leur compte (debrid…). Leur adresse n’est pas montrée dans son espace.'],
  ['collections', 'Collections', ''],
  ['iptv', 'TV en direct', 'Les connexions simultanées du compte sont partagées.']
];

async function inviteDialog() {
  const profiles = (state.profiles || []).filter((p) => !p.disabled);
  const [lib, cols, tv] = await Promise.all([api('GET', '/library'), api('GET', '/collections'), api('GET', '/iptv')]);
  const items = {
    addons: lib.addons.map((a) => [a.id, a.name]),
    collections: cols.filter((c) => !c.owner).map((c) => [c.id, c.title]),
    iptv: tv.sources.filter((s) => !s.private).map((s) => [s.id, s.name])
  };
  // Collections proposees d'office ; addons et TV engagent un compte : a choisir.
  const offers = OFFERS.filter(([k]) => items[k].length)
    .map(([k, label, help]) => `<div class="field"><label>${t(label)}</label><div class="chips" data-offer="${k}">${items[k].map(([id, name]) => `<button type="button" class="chip ${k === 'collections' ? 'on' : ''}" data-id="${esc(id)}" aria-pressed="${k === 'collections'}">${esc(name)}</button>`).join('')}</div>${help ? `<span class="help">${t(help)}</span>` : ''}</div>`)
    .join('');
  const done = modal({
    title: t('Nouveau lien d’invitation'),
    body: `<div class="stack"><div class="field"><label>${t('Profil modèle')}</label>
        <select name="template"><option value="">${t('Profil par défaut (Mes médias TMDB, sagas)')}</option>${profiles.map((p) => `<option value="${esc(p.id)}">${t('Copie de {name} (addons, bibliothèques, accueil, préférences)', { name: esc(p.name) })}</option>`).join('')}</select></div>
      <div class="field"><label>${t('Validité')}</label>
        <select name="days"><option value="1">${t('1 jour')}</option><option value="7" selected>${t('7 jours')}</option><option value="30">${t('30 jours')}</option></select></div>
      <div class="field"><label>${t('Lectures simultanées')}</label>${streamsSelect('name="maxStreams"', null, t('Par défaut, ou celles du profil modèle'))}<span class="help">${t('Un appareil compte pour une lecture.')}</span></div>
      <div class="field"><label>${t('Note (facultatif)')}</label><input name="note" type="text" maxlength="60" placeholder="${esc(t('Pour Julie'))}"></div>
      ${offers ? `<div class="divider" style="margin:4px 0"></div><div><b>${t('Proposés pendant sa configuration')}</b><p class="small muted">${t('Après avoir choisi son mot de passe, la personne règle son profil étape par étape. Elle coche ce qu’elle veut parmi ces éléments, et peut ajouter les siens. Ce que contient le profil modèle est déjà coché.')}</p></div>${offers}` : ''}</div>`,
    wide: true,
    okLabel: t('Créer'),
    onOk: (f) =>
      api('POST', '/invites', {
        template: f.template.value || null,
        days: Number(f.days.value),
        note: f.note.value,
        maxStreams: streamsValue(f.maxStreams),
        offers: Object.fromEntries($$('[data-offer]', f).map((box) => [box.dataset.offer, $$('.chip.on', box).map((x) => x.dataset.id)]))
      })
  });
  for (const box of $$('.backdrop [data-offer]'))
    box.onclick = (e) => {
      const chip = e.target.closest('.chip');
      if (chip) chip.setAttribute('aria-pressed', chip.classList.toggle('on'));
    };
  return done;
}

async function drawInvites(list, fresh) {
  const wrap = $('#invitesWrap');
  if (!wrap) return;
  if (!list) list = await api('GET', '/invites').catch(() => []);
  wrap.innerHTML = invitesCard(list, fresh);
  $('#inviteNew').onclick = async () => {
    const r = await inviteDialog();
    if (r) drawInvites(r.invites, r.token);
  };
  const copy = $('#inviteCopy');
  if (copy)
    copy.onclick = async () => {
      const input = $('#inviteFresh');
      try {
        await navigator.clipboard.writeText(input.value);
      } catch {
        input.select();
        document.execCommand('copy');
      }
      toast(t('Lien copié'));
    };
  for (const b of $$('[data-invite-revoke]', wrap)) {
    b.onclick = async () => {
      const pending = b.classList.contains('danger');
      if (pending && !(await confirmDialog(t('Révoquer ce lien ?'), t('Il ne permettra plus de créer un profil.'), t('Révoquer'), true))) return;
      const r = await busy(b, () => api('DELETE', `/invites/${b.dataset.inviteRevoke}`), pending ? t('Lien révoqué') : null);
      if (r) drawInvites(r);
    };
  }
}

// Fiche d'un profil (admin) ou "Mon compte" (utilisateur)
const PROFILE_TABS = [
  { id: 'login', label: 'Connexion', icon: 'key' },
  { id: 'prefs', label: 'Préférences', icon: 'sliders' },
  { id: 'home', label: 'Accueil', icon: 'dashboard' },
  { id: 'addons', label: 'Addons', icon: 'puzzle' },
  { id: 'collections', label: 'Collections', icon: 'layers' },
  { id: 'libraries', label: 'Bibliothèques', icon: 'layers' },
  { id: 'iptv', label: 'TV en direct', icon: 'tv' },
  { id: 'tracking', label: 'Source de suivi', icon: 'refresh' },
  { id: 'downloads', label: 'Téléchargements', icon: 'download' },
  { id: 'devices', label: 'Appareils', icon: 'devices' }
];

PAGES.me = (main, parts) => {
  // Sous-pages d'un onglet (ex. #/me/iptv/<source>/channels).
  state.subparts = parts.slice(2);
  return profilePage(main, state.profileId, parts[1] || 'login', true);
};

async function profilePage(main, id, tab, self) {
  const p = (state.profile = await api('GET', `/profiles/${id}`));
  p.self = self;
  const base = self ? '#/me/' : `#/profiles/${p.id}/`;
  const counts = { addons: p.addons.length, collections: p.collectionsCount, libraries: p.librariesCount, iptv: (p.iptv || []).length, downloads: p.downloadsCount, devices: p.devices.length };
  main.innerHTML = `${self ? '' : `<div class="row" style="margin-bottom:14px"><a class="btn ghost sm" href="#/profiles">${t('← Profils')}</a></div>`}
    <div class="profile-hero">
      <button class="avatar-edit" id="avatarBtn" title="${esc(t("Changer l'avatar"))}" aria-label="${esc(t("Changer l'avatar"))}">${avatar(p, 'l')}<span class="overlay">${icon('camera')}</span></button>
      <input type="file" id="avatarFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
      <div class="info"><h1>${esc(p.name)}
        ${p.disabled ? `<span class="badge bad">${t('Désactivé')}</span>` : `<span class="badge ok">${t('Actif')}</span>`}
        ${p.hasPassword ? '' : `<span class="badge warn">${t('Sans mot de passe')}</span>`}</h1>
        <p class="muted" style="margin-top:4px">${t('Créé {created} · dernière activité {last} · {n} titre(s) en cours ou vus', { created: ago(p.createdAt), last: ago(p.lastSeen), n: p.watchedCount })}</p></div>
      <div class="row">
        ${p.avatarUrl ? `<button class="btn sm" id="avatarDel">${icon('trash')}${t("Retirer l'avatar")}</button>` : ''}
        ${self && p.setup ? '' : `<a class="btn sm" href="#/setup/${self ? 'me' : p.id}/avatar">${icon('sliders')}${t('Configuration guidée')}</a>`}
        ${self ? '' : `<button class="btn sm" id="dupProfile">${icon('copy')}${t('Dupliquer')}</button><button class="btn sm danger" id="delProfile">${icon('trash')}${t('Supprimer')}</button>`}
      </div>
    </div>
    ${p.setup ? `<div class="card wiz-warn">${icon('sliders')}<div><b>${t('Configuration à terminer')}</b><p class="small">${self ? t('Choisis tes addons, tes collections et tes chaînes, étape par étape.') : t('Cette personne n’a pas encore terminé sa configuration.')}</p></div>${self ? `<a class="btn sm primary" href="#/setup/me/avatar">${t('Continuer')}</a>` : ''}</div>` : ''}
    <nav class="tabs">${PROFILE_TABS.map((x) => `<a class="tab ${x.id === tab ? 'active' : ''}" href="${base}${x.id}">${icon(x.icon)}${esc(t(x.label))}${counts[x.id] !== undefined ? `<span class="count">${counts[x.id]}</span>` : ''}</a>`).join('')}</nav>
    <div id="tab"></div>`;

  $('#avatarBtn').onclick = () => avatarDialog(p);
  $('#avatarFile').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $('.avatar-dialog [data-close]')?.click();
    if (file.size > 3 * 1024 * 1024) return toast(t('Image trop lourde (3 Mo max.)'), true);
    if (await busy(null, () => api('PUT', `/profiles/${p.id}/avatar`, file), t('Avatar mis à jour'))) render();
  };
  if ($('#avatarDel')) $('#avatarDel').onclick = async () => (await busy(null, () => api('DELETE', `/profiles/${p.id}/avatar`), t('Avatar retiré'))) && render();
  if (!self) {
    $('#dupProfile').onclick = async () => {
      const copy = await modal({
        title: t('Dupliquer « {name} »', { name: p.name }),
        lead: t("Le nouveau profil reprend les addons, les bibliothèques, l'accueil et les préférences, sans progression."),
        okLabel: t('Dupliquer'),
        body: `<div class="stack"><div class="field"><label>${t('Nom du nouveau profil')}</label><input name="name" type="text" maxlength="40" value="${esc(t('{name} (copie)', { name: p.name }))}" required></div>
          <div class="field"><label>${t('Mot de passe')}</label><input name="password" type="password" autocomplete="new-password" required><span class="help">${t('8 caractères minimum.')}</span></div></div>`,
        onOk: (f) => api('POST', `/profiles/${p.id}/duplicate`, { name: f.name.value, password: f.password.value })
      });
      if (copy) {
        toast(t('Profil dupliqué'));
        go(`#/profiles/${copy.id}`);
      }
    };
    $('#delProfile').onclick = async () => {
      const ok = await confirmDialog(t('Supprimer « {name} » ?', { name: p.name }), t('Ses appareils seront déconnectés et sa progression (reprise, vus, favoris) effacée. Action irréversible.'), t('Supprimer'), true);
      if (ok && (await busy(null, () => api('DELETE', `/profiles/${p.id}`), t('Profil supprimé')))) go('#/profiles');
    };
  }
  const tabIptv = (el, prof) => window.StremfinIptv.profileTab(el, prof, state.subparts || []);
  const tabs = { login: tabLogin, prefs: tabPrefs, home: tabHome, addons: tabAddons, collections: window.StremfinWizard.collectionsTab, libraries: tabLibraries, iptv: tabIptv, tracking: tabTracking, downloads: tabDownloads, devices: tabDevices };
  (tabs[tab] || tabLogin)($('#tab'), p);
}

/** Galerie des avatars Xperience : fenetre d'avatar et configuration guidee. */
const avatarGalleryHtml = () => `<div class="xperience-avatar-heading">
        <h3>${t('Avatars personnalisés Xperience')}</h3>
        <p class="avatar-source-note">${t('Source des images : {link}. Les fichiers restent hébergés par Xperience.', { link: `<a href="https://xperience-app.com/avatars" target="_blank" rel="noopener noreferrer">${esc(t('galerie Xperience ↗'))}</a>` })}</p>
      </div>
      <div class="xperience-avatar-tools">
        <div class="field"><label>${t('Catégorie')}</label><select id="xpCategory" disabled><option>${t('Chargement…')}</option></select></div>
        <div class="field"><label>${t('Rechercher')}</label><input id="xpSearch" type="search" placeholder="${esc(t('Nom d’un avatar…'))}" disabled></div>
      </div>
      <p id="xpCount" class="small muted">${t('Chargement du catalogue Xperience…')}</p>
      <div id="xpGallery" class="avatar-gallery xperience-avatar-gallery"></div>`;

/** after(profil) : appele quand un avatar est choisi. */
function bindAvatarGallery(root, p, after) {
  const category = $('#xpCategory', root);
  const search = $('#xpSearch', root);
  const gallery = $('#xpGallery', root);
  const count = $('#xpCount', root);
  let list = [];
  const avatarName = (a) => a.name.replace(/[-_]+/g, ' ').replace(/\bprofile avatar\b/gi, '').replace(/\s+/g, ' ').trim() || a.name;
  const show = () => {
    const cat = category.value;
    const query = search.value.trim().toLocaleLowerCase(UI.locale);
    const matching = list.filter((a) => (cat === '__all__' || a.category === cat) && (!query || `${a.name} ${a.category}`.toLocaleLowerCase(UI.locale).includes(query)));
    count.textContent = t('{n} avatars', { n: matching.length });
    gallery.innerHTML = matching.map((a) => {
      const name = avatarName(a);
      return `<button type="button" data-xp="${esc(a.url)}" class="avatar-choice" title="${esc(name)}" aria-label="${esc(t('Choisir {name}', { name }))}"><img src="${esc(a.url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></button>`;
    }).join('') || `<p class="small muted">${t('Aucun avatar dans cette sélection.')}</p>`;
  };
  gallery.onclick = async (e) => {
    const b = e.target.closest('[data-xp]');
    if (!b || gallery.classList.contains('saving')) return;
    gallery.classList.add('saving');
    b.classList.add('selected');
    const r = await busy(null, () => api('POST', `/profiles/${p.id}/avatar/xperience`, { url: b.dataset.xp }), t('Avatar mis à jour'));
    gallery.classList.remove('saving');
    b.classList.remove('selected');
    if (r) after(r);
  };
  api('GET', '/xperience-avatars')
    .then((r) => {
      if (!root.isConnected) return;
      list = r.avatars || [];
      const cats = r.categories || [];
      category.innerHTML = `<option value="__all__">${t('Toutes les catégories')}</option>${cats.map((c) => `<option value="${esc(c)}">${esc(c)} (${list.filter((a) => a.category === c).length})</option>`).join('')}`;
      category.value = cats[0] || '__all__';
      category.disabled = search.disabled = false;
      category.onchange = show;
      search.oninput = show;
      // Entree dans la recherche : pas d'envoi du formulaire (qui fermerait la fenetre).
      search.onkeydown = (e) => e.key === 'Enter' && e.preventDefault();
      show();
    })
    .catch((err) => {
      if (root.isConnected) count.textContent = t('Catalogue Xperience indisponible : {error}', { error: err.message });
    });
}

/**
 * Fenetre d'avatar (reprise de Nuvio Manager) : galerie des avatars Xperience par categorie, avec
 * recherche, ou image envoyee depuis l'appareil.
 */
function avatarDialog(p) {
  const done = modal({
    title: t("Changer l'avatar"),
    wide: true,
    okLabel: '',
    cancelLabel: t('Fermer'),
    body: `<div class="avatar-dialog">
      <div class="avatar-upload">${avatar(p, 'l')}<div class="grow"><b>${esc(p.name)}</b><p class="small muted">${t("Choisis un avatar Xperience ou envoie ta propre image (PNG, JPEG, WebP ou GIF, 3 Mo max.).")}</p></div>
        <div class="row"><button type="button" class="btn sm" id="avatarUpload">${icon('upload')}${t('Envoyer une image')}</button>${p.avatarUrl ? `<button type="button" class="btn sm danger" id="avatarRemove">${icon('trash')}${t("Retirer l'avatar")}</button>` : ''}</div></div>
      ${avatarGalleryHtml()}
    </div>`
  });
  const root = [...document.querySelectorAll('.backdrop')].pop();
  $('#avatarUpload', root).onclick = () => $('#avatarFile').click();
  if ($('#avatarRemove', root)) $('#avatarRemove', root).onclick = async () => {
    $('[data-close]', root).click();
    if (await busy(null, () => api('DELETE', `/profiles/${p.id}/avatar`), t('Avatar retiré'))) render();
  };
  bindAvatarGallery(root, p, () => {
    $('[data-close]', root).click();
    render();
  });
  return done;
}

async function patchProfile(p, body, msg = t('Enregistré')) {
  const r = await busy(null, () => api('PATCH', `/profiles/${p.id}`, body), msg);
  if (r) {
    r.self = p.self;
    state.profile = r;
  }
  return r;
}

/** Choix du nombre de lectures en meme temps. def : libelle du choix "par defaut" (vide = pas de ce choix). */
function streamsSelect(attrs, value, def = '') {
  const label = (n) => (n ? String(n) : t('Illimité'));
  return `<select ${attrs}>${def ? `<option value="" ${value === null || value === undefined ? 'selected' : ''}>${esc(def)}</option>` : ''}${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<option value="${n}" ${value === n ? 'selected' : ''}>${label(n)}</option>`).join('')}</select>`;
}
/** Taille maximale d'un fichier par qualite, en Go : quatre cases (vide = sans limite). */
const SIZE_QUALITIES = [['2160', '4K'], ['1080', '1080p'], ['720', '720p'], ['480', 'SD']];
function sizesInput(value) {
  return `<div class="sizes" data-sizes>${SIZE_QUALITIES.map(([k, label]) => `<label><span>${label}</span><span class="sizes-field"><input type="number" min="0" max="1000" step="0.1" inputmode="decimal" data-size="${k}" value="${value?.[k] || ''}" placeholder="∞" aria-label="${esc(t('Taille maximum en {quality}, en Go', { quality: label }))}"><i>${t('Go')}</i></span></label>`).join('')}</div>`;
}
const sizesValue = (root) => Object.fromEntries([...root.querySelectorAll('[data-size]')].map((i) => [i.dataset.size, Number(i.value) || 0]));
const sameSizes = (a, b) => SIZE_QUALITIES.every(([k]) => (a?.[k] || 0) === (b?.[k] || 0));

/** Reglage "taille maximum" d'un profil (onglet Preferences et configuration guidee). */
const sizesDiffer = (p) => Object.keys(p.sizeDefault || {}).length > 0 && !sameSizes(p.maxSizes, p.sizeDefault);
function profileSizes(p) {
  return `<div class="setting" data-sizes-of><div class="text"><b>${t('Taille maximum par qualité')}</b><span>${t('Les fichiers plus lourds ne sont pas proposés. Vide : sans limite. Si tous dépassent, le plus petit reste proposé.')}</span></div>
    <div class="control sizes-control">${sizesInput(p.maxSizes)}<button type="button" class="btn ghost sm ${sizesDiffer(p) ? '' : 'hidden'}" data-sizes-reset>${t('Reprendre les valeurs par défaut')}</button></div></div>`;
}
/** Enregistre a chaque case, sans redessiner la page : on passe de l'une a l'autre au clavier. */
function bindProfileSizes(el, p) {
  const box = el.querySelector('[data-sizes-of]');
  const reset = box.querySelector('[data-sizes-reset]');
  const save = async (maxSizes) => {
    const r = await patchProfile(p, { maxSizes });
    if (r) p.maxSizes = r.maxSizes;
    reset.classList.toggle('hidden', !sizesDiffer(p));
    return r;
  };
  box.querySelector('[data-sizes]').onchange = () => save(sizesValue(box));
  reset.onclick = async () => {
    if (await save(p.sizeDefault)) for (const i of box.querySelectorAll('[data-size]')) i.value = p.maxSizes[i.dataset.size] || '';
  };
}
const streamsLabel = (n) => (n ? String(n) : t('illimité'));
const streamsValue = (select) => (select.value === '' ? null : Number(select.value));

function passwordDialog(p) {
  return modal({
    title: p.hasPassword ? t('Changer le mot de passe') : t('Définir un mot de passe'),
    lead: t('Les apps connectées à ce profil devront se reconnecter.'),
    okLabel: t('Enregistrer'),
    body: `<div class="stack">
      ${p.self ? `<div class="field"><label>${t('Mot de passe actuel')}</label><input name="cur" type="password" autocomplete="current-password" required></div>` : ''}
      <div class="field"><label>${t('Nouveau mot de passe')}</label><input name="pw" type="password" autocomplete="new-password" required><span class="help">${t('8 caractères minimum.')}</span></div>
      <div class="field"><label>${t('Confirmer')}</label><input name="pw2" type="password" autocomplete="new-password" required></div></div>`,
    onOk: async (f) => {
      if (f.pw.value !== f.pw2.value) throw new Error(t('Les mots de passe ne correspondent pas'));
      return api('PATCH', `/profiles/${p.id}`, { password: f.pw.value, currentPassword: f.cur?.value });
    }
  });
}

function tabLogin(el, p) {
  el.innerHTML = `<div class="grid grid-2">
    <div class="stack">
      <div class="card">
        <div class="card-head"><div><h2>${t('Identifiants')}</h2><p>${p.self ? t('Pour les apps Jellyfin et pour cet espace.') : t("Pour les apps Jellyfin et pour l'espace utilisateur du profil.")}</p></div></div>
        ${p.self
          ? `<div class="field"><label>${t("Nom d'utilisateur")}</label><input type="text" value="${esc(p.name)}" disabled><span class="help">${t("Modifiable par l'administrateur.")}</span></div>`
          : `<form class="field" id="nameForm"><label>${t("Nom d'utilisateur")}</label>
              <div class="row"><input class="grow" name="name" type="text" maxlength="40" value="${esc(p.name)}" required style="width:auto"><button class="btn" type="submit">${t('Renommer')}</button></div></form>`}
        <div class="divider"></div>
        <div class="row between"><div><b>${t('Mot de passe')}</b><div class="small ${p.hasPassword ? 'muted' : ''}" style="${p.hasPassword ? '' : 'color:var(--warn)'}">${p.hasPassword ? t('Défini.') : t('Aucun : ce profil ne peut pas se connecter.')}</div></div>
          <button class="btn sm ${p.hasPassword ? '' : 'primary'}" id="pwSet">${p.hasPassword ? t('Changer') : t('Définir')}</button></div>
        ${p.self && p.streamLimit ? `<div class="divider"></div><div class="row between"><div><b>${t('Lectures simultanées')}</b><div class="small muted">${t('Un appareil compte pour une lecture. Modifiable par l’administrateur.')}</div></div><span class="badge">${p.streamLimit}</span></div>` : ''}
      </div>
      ${plexAccountCard(p)}
      ${p.self ? '' : `<div class="card">
        <div class="card-head"><div><h2>${t('Accès')}</h2></div></div>
        <div class="setting"><div class="text"><b>${t('Visible à la connexion')}</b><span>${t("Le profil apparaît sur l'écran « Qui regarde ? » de tous les appareils (sinon, seulement sur ceux déjà connectés).")}</span></div>
          <div class="control">${toggle('id="showOnLogin"', p.showOnLogin)}</div></div>
        <div class="setting"><div class="text"><b>${t('Lectures simultanées')}</b><span>${t('Films, séries, TV en direct, replays et enregistrements, dans toutes les apps. Un appareil compte pour une lecture.')}</span></div>
          <div class="control">${streamsSelect('id="maxStreams"', p.maxStreams, t('Par défaut ({n})', { n: streamsLabel(p.streamDefault) }))}</div></div>
        <div class="setting"><div class="text"><b>${t('Profil désactivé')}</b><span>${t("Plus aucune connexion possible ; les appareils et l'espace utilisateur sont déconnectés.")}</span></div>
          <div class="control">${toggle('id="disabled"', p.disabled)}</div></div>
      </div>`}
    </div>
    <div class="howto">
      <h3>${t('Se connecter depuis une app')}</h3>
      <ol><li>${t('Adresse du serveur : {address}', { address: `<code>${esc(serverAddress())}</code>` })}</li>
        <li>${t('Nom {name} + son mot de passe', { name: `<b>${esc(p.name)}</b>` })}</li>
        <li>${t("Ou <b>Quick Connect</b> : l'app affiche un code à 6 chiffres, à saisir sur {link} ou ici :", { link: `<a href="/pin" target="_blank">${esc(serverAddress())}/pin</a>` })}</li></ol>
      <form class="row" id="qcForm" style="margin-top:12px"><input class="grow" name="code" type="text" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="000000" style="width:auto;font-family:var(--mono);letter-spacing:.2em">
        <button class="btn primary" type="submit">${t('Approuver')}</button></form>
    </div>
  </div>`;

  if ($('#nameForm')) $('#nameForm').onsubmit = async (e) => {
    e.preventDefault();
    if (await patchProfile(p, { name: e.target.name.value }, t('Profil renommé'))) render();
  };
  $('#pwSet').onclick = async () => (await passwordDialog(p)) && (toast(t('Mot de passe enregistré')), render());
  if ($('#showOnLogin')) $('#showOnLogin').onchange = async (e) => {
    if (!(await patchProfile(p, { showOnLogin: e.target.checked }))) e.target.checked = !e.target.checked;
  };
  if ($('#maxStreams')) $('#maxStreams').onchange = async (e) => {
    if (!(await patchProfile(p, { maxStreams: streamsValue(e.target) }, t('Enregistré')))) render();
  };
  if ($('#disabled')) $('#disabled').onchange = async (e) => {
    if (e.target.checked && !(await confirmDialog(t('Désactiver « {name} » ?', { name: p.name }), t('Ses appareils seront déconnectés et il ne pourra plus se connecter.'), t('Désactiver'), true))) {
      e.target.checked = false;
      return;
    }
    if (await patchProfile(p, { disabled: e.target.checked }, e.target.checked ? t('Profil désactivé') : t('Profil réactivé'))) render();
  };
  $('#qcForm').onsubmit = async (e) => {
    e.preventDefault();
    const code = e.target.code.value.trim();
    if (!/^\d{6}$/.test(code)) return toast(t('Le code fait 6 chiffres'), true);
    if (await busy($('#qcForm button'), () => api('POST', '/quickconnect', { code, profileId: p.id }), t('Appareil approuvé'))) e.target.reset();
  };
  bindPlexAccount(el, p, () => tabLogin(el, p));
}

// ---- Compte Plex d'un profil (onglet Connexion) ------------------------------------------------
// La personne se connecte elle-meme a plex.tv (code PIN) ; son compte rejoint le foyer Plex du
// serveur et regarde avec ce profil dans les apps Plex.

let plexAccountTimer = null;

const PLEX_LINK_WARNINGS = {
  invite: "Compte lié. L'invitation dans le foyer Plex n'a pas pu être acceptée : elle reste à accepter depuis Plex.",
  refused: 'Compte lié, mais plex.tv a refusé l’ajout au foyer Plex : ajoute-le depuis Plex (Paramètres › Plex Home).'
};

function plexAccountCard(p, linking = null) {
  if (!p.plexAccounts) return '';
  const admin = state.role === 'admin';
  const rows = p.plexAccounts
    .map((a) => {
      const badge = a.owner
        ? `<span class="badge">${t('Propriétaire')}</span>`
        : a.home
          ? `<span class="badge ok">${t('Foyer Plex')}</span>`
          : `<span class="badge warn">${t('Pas encore dans le foyer')}</span>`;
      const canUnlink = admin || !a.owner;
      return `<div class="setting"><div class="text"><b class="row" style="gap:8px">${a.thumb ? `<img src="${esc(a.thumb)}" alt="" width="24" height="24" style="border-radius:50%">` : ''}${esc(a.name)} ${badge}</b></div>
        <div class="control">${canUnlink ? `<button class="btn sm danger" type="button" data-plex-unlink="${a.id}" data-owner="${a.owner ? 1 : ''}" data-home="${a.home ? 1 : ''}">${t('Délier')}</button>` : ''}</div></div>`;
    })
    .join('');
  const wait = linking
    ? `<div class="setting"><div class="text"><b>${t('En attente de validation')}</b><span>${t('Connecte-toi au compte Plex sur la page plex.tv qui vient de s’ouvrir, puis valide.')}</span></div>
        <div class="control"><a class="btn" href="${esc(linking.url)}" target="_blank" rel="noopener">${t('Ouvrir plex.tv')}</a></div></div>`
    : '';
  const ownerHere = p.plexAccounts.some((a) => a.owner);
  return `<div class="card" id="plexAccount">
    <div class="card-head"><div><h2>${t('Compte Plex')}</h2><p>${p.self ? t('Lie ton compte Plex : Stremfin apparaîtra dans tes apps Plex, avec ce profil.') : t('Le compte Plex qui regarde avec ce profil dans les apps Plex. Il rejoint ton foyer Plex.')}</p></div></div>
    ${rows || `<p class="small muted">${t('Aucun compte Plex lié.')}</p>`}
    ${wait}
    <div class="row end" style="margin-top:8px;gap:8px;flex-wrap:wrap">
      ${admin && !ownerHere ? `<button class="btn" type="button" id="plexOwnerBtn">${t('Associer mon compte Plex (propriétaire)')}</button>` : ''}
      <button class="btn primary" type="button" id="plexAccLink">${t('Lier un compte Plex')}</button></div>
  </div>`;
}

function bindPlexAccount(el, p, redraw) {
  const card = $('#plexAccount', el);
  if (!card) return;
  const base = `/profiles/${p.id}/plex`;
  const update = (accounts) => {
    p.plexAccounts = accounts;
    redraw();
  };
  const stop = () => {
    clearInterval(plexAccountTimer);
    plexAccountTimer = null;
  };
  const poll = () => {
    stop();
    plexAccountTimer = setInterval(async () => {
      if (!document.body.contains($('#plexAccount'))) return stop();
      let r;
      try {
        r = await api('GET', `${base}/link`);
      } catch (e) {
        stop();
        toast(e.message, true);
        return redraw();
      }
      if (r.state === 'waiting') return;
      stop();
      if (r.state === 'linked') {
        toast(r.warning ? t(PLEX_LINK_WARNINGS[r.warning]) : t('Compte Plex lié'), !!r.warning);
        update(r.accounts);
      } else if (r.state === 'error') {
        toast(t(r.error), true);
        redraw();
      } else {
        toast(t('Le code a expiré, recommence'), true);
        redraw();
      }
    }, 2000);
  };
  $('#plexAccLink', card).onclick = async (e) => {
    // Fenetre ouverte tout de suite (sinon bloquee par le navigateur), adresse donnee ensuite.
    const w = window.open('about:blank', '_blank');
    const r = await busy(e.currentTarget, () => api('POST', `${base}/link`));
    if (!r) return w?.close();
    if (w) w.location.href = r.url;
    card.outerHTML = plexAccountCard(p, r);
    bindPlexAccount(el, p, redraw);
    poll();
  };
  const ownerBtn = $('#plexOwnerBtn', card);
  if (ownerBtn)
    ownerBtn.onclick = async () => {
      const r = await busy(ownerBtn, () => api('POST', `${base}/owner`), t('Ton compte Plex regarde avec ce profil'));
      if (r) update(r.accounts);
    };
  for (const b of $$('[data-plex-unlink]', card)) {
    b.onclick = async () => {
      const owner = !!b.dataset.owner;
      const canRemove = state.role === 'admin' && !owner && !!b.dataset.home;
      const ok = await modal({
        title: t('Délier ce compte Plex ?'),
        lead: owner ? t('Ton compte Plex reviendra au profil par défaut.') : t('Il ne pourra plus regarder avec ce profil dans les apps Plex.'),
        body: canRemove ? `<label class="row" style="gap:8px"><input type="checkbox" name="home"> ${t('Retirer aussi de mon foyer Plex')}</label>` : '',
        okLabel: t('Délier'),
        okClass: 'danger solid',
        onOk: (f) => ({ home: !!f.home?.checked })
      });
      if (!ok) return;
      const r = await busy(b, () => api('DELETE', `${base}/accounts/${b.dataset.plexUnlink}${ok.home ? '?home=1' : ''}`), t('Compte Plex délié'));
      if (r) update(r.accounts);
    };
  }
}

// Langues audio (libelles traduits a l'affichage).
const LANGS = [
  ['fr', 'Français'], ['en', 'Anglais'], ['es', 'Espagnol'], ['de', 'Allemand'], ['it', 'Italien']
];

// Modes des sous-titres au lancement (memes que Jellyfin / Emby) : valeur, libelle, explication.
const SUB_MODES = [
  ['Default', 'Par défaut', 'Pistes « forcées » ou marquées « par défaut » dans le fichier (dialogues étrangers).'],
  ['Smart', 'Intelligent', "Sous-titres complets si l'audio n'est pas dans la langue des sous-titres, sinon seulement les forcés."],
  ['Always', 'Toujours', 'Sous-titres complets dans la langue choisie, à chaque lecture.'],
  ['OnlyForced', 'Seulement les forcés', 'Uniquement les sous-titres « forcés » (passages en langue étrangère).'],
  ['None', 'Aucun', 'Jamais de sous-titres au lancement (ils restent disponibles dans le lecteur).']
];
const playbackLangOptions = (value, none) =>
  `<option value="">${esc(none)}</option>${LANGS.map(([v, l]) => `<option value="${v}" ${value === v ? 'selected' : ''}>${t(l)}</option>`).join('')}${value && !LANGS.some(([v]) => v === value) ? `<option value="${esc(value)}" selected>${esc(value)}</option>` : ''}`;

function tabPrefs(el, p) {
  const tmdbOn = !!state.info?.tmdb;
  el.innerHTML = `<div class="card">
    <div class="setting"><div class="text"><b>${t('Langues audio prioritaires')}</b><span>${t("Les sources dans ces langues passent en premier, avant la qualité (dans l'ordre de sélection).")}</span></div>
      <div class="control"><div class="chips" id="langs">${LANGS.map(([v, l]) => `<button type="button" class="chip ${p.preferredLanguages.includes(v) ? 'on' : ''}" data-lang="${v}">${t(l)}${p.preferredLanguages.includes(v) ? ` <span class="faint">${p.preferredLanguages.indexOf(v) + 1}</span>` : ''}</button>`).join('')}</div></div></div>
    <div class="setting"><div class="text"><b>${t('Piste audio au lancement')}</b><span>${t("Langue de l'audio choisie au lancement, si le fichier la propose. Aussi réglable dans les paramètres des apps Jellyfin et Emby.")}</span></div>
      <div class="control"><select id="pbAudio" style="width:auto">${playbackLangOptions(p.playback.audioLanguage, t('Langues prioritaires'))}</select></div></div>
    <div class="setting"><div class="text"><b>${t('Langue des sous-titres')}</b><span>${t('Sans choix : la première langue prioritaire.')}</span></div>
      <div class="control"><select id="pbSubLang" style="width:auto">${playbackLangOptions(p.playback.subtitleLanguage, t('Première langue prioritaire'))}</select></div></div>
    <div class="setting"><div class="text"><b>${t('Sous-titres au lancement')}</b><span>${t(SUB_MODES.find(([v]) => v === p.playback.subtitleMode)?.[2] || '')}</span></div>
      <div class="control"><select id="pbSubMode" style="width:auto">${SUB_MODES.map(([v, l]) => `<option value="${v}" ${p.playback.subtitleMode === v ? 'selected' : ''}>${t(l)}</option>`).join('')}</select></div></div>
    <div class="setting"><div class="text"><b>${t('Qualité par défaut')}</b><span>${t('Lancée sans choix explicite ; à défaut, la plus proche disponible.')}</span></div>
      <div class="control"><div class="segmented" id="quality">${[['2160', '4K'], ['1080', '1080p'], ['720', '720p'], ['480', 'SD']].map(([v, l]) => `<button type="button" data-q="${v}" class="${p.defaultQuality === v ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
    <div class="setting"><div class="text"><b>${t('Versions proposées')}</b><span>${t("Sur la fiche d'un film ou d'un épisode : les qualités trouvées par les addons (4K, 1080p, 720p, SD), ou les 5 meilleures releases de chaque qualité.")}</span></div>
      <div class="control"><div class="segmented" id="versionMode">${[['quality', 'Par qualité'], ['releases', 'Par release']].map(([v, l]) => `<button type="button" data-v="${v}" class="${p.versionMode === v ? 'on' : ''}">${t(l)}</button>`).join('')}</div></div></div>
    ${profileSizes(p)}
    <div class="setting"><div class="text"><b>${t('Masquer les films déjà vus')}</b><span>${t('Ils disparaissent des bibliothèques une fois terminés.')}</span></div>
      <div class="control">${toggle('id="hideWatched"', p.hideWatched)}</div></div>
    <div class="setting"><div class="text"><b>${t("Lire automatiquement l'épisode suivant")}</b><span>${t("À la fin d'un épisode, les apps lancent le suivant. Aussi réglable dans les paramètres de lecture des apps.")}</span></div>
      <div class="control">${toggle('id="pbNextEp"', p.playback.nextEpisodeAutoPlay !== false)}</div></div>
    <div class="setting"><div class="text"><b>${t('Afficher les épisodes à venir')}</b><span>${t("Les épisodes pas encore diffusés apparaissent grisés dans les saisons. Aussi réglable dans les apps (« Afficher les épisodes manquants »).")}</span></div>
      <div class="control">${toggle('id="displayMissingEpisodes"', p.displayMissingEpisodes && !p.onlyReleased, p.onlyReleased)}</div></div>
    <div class="setting"><div class="text"><b>${t('Masquer les titres vus des ajouts récents')}</b><span>${t("Les rangées des bibliothèques sur l'accueil ne montrent que ce qui reste à voir. Aussi réglable dans les apps (Paramètres → Accueil).")}</span></div>
      <div class="control">${toggle('id="hidePlayedInLatest"', p.hidePlayedInLatest)}</div></div>
    <div class="setting"><div class="text"><b>${t('Seulement ce qui est sorti')}</b><span>${t('Pour tout le profil : films, séries et épisodes pas encore disponibles (VOD, DVD ou TV) sont masqués partout — bibliothèques, collections, listes, recherche et accueil.')}${tmdbOn ? '' : ` ${t('Nécessite une clé TMDB.')}`}</span></div>
      <div class="control">${toggle('id="onlyReleased"', p.onlyReleased, !tmdbOn)}</div></div>
  </div>
  <div class="card" style="margin-top:16px">
    <div class="card-head"><div><h2>${t('CSS du client web')}</h2><p>${t("Personnalise l'apparence de Jellyfin web pour ce profil : navigateur, Jellyfin Media Player, app Android pour téléphone. Les apps natives (Android TV, Wholphin…) ne l'utilisent pas.")}</p></div></div>
    <textarea id="customCss" rows="12" spellcheck="false" placeholder="/* ${esc(t('Exemple'))} */&#10;.skinHeader { background: #101820; }" style="width:100%;font-family:var(--mono);font-size:13px;resize:vertical">${esc(p.customCss)}</textarea>
    <div class="row" style="margin-top:10px;justify-content:space-between"><span class="small faint">${t("S'applique au prochain chargement de la page dans Jellyfin web.")}</span><button class="btn primary" id="cssSave">${t('Enregistrer le CSS')}</button></div>
  </div>`;
  // Preferences de lecture : enregistrees a chaque changement.
  const savePlayback = async (patch) => {
    const r = await busy(null, () => api('PATCH', `/profiles/${p.id}`, { playback: patch }), t('Enregistré'));
    if (!r) return tabPrefs(el, p);
    r.self = p.self;
    state.profile = r;
    tabPrefs(el, r);
  };
  bindProfileSizes(el, p);
  $('#pbAudio').onchange = (e) => savePlayback({ audioLanguage: e.target.value });
  $('#pbSubLang').onchange = (e) => savePlayback({ subtitleLanguage: e.target.value });
  $('#pbSubMode').onchange = (e) => savePlayback({ subtitleMode: e.target.value });
  $('#pbNextEp').onchange = (e) => savePlayback({ nextEpisodeAutoPlay: e.target.checked });
  $('#cssSave').onclick = async (e) => {
    const r = await busy(e.currentTarget, () => api('PATCH', `/profiles/${p.id}`, { customCss: $('#customCss').value }), t('CSS enregistré'));
    if (r) {
      r.self = p.self;
      state.profile = r;
    }
  };
  $('#langs').onclick = async (e) => {
    const chip = e.target.closest('[data-lang]');
    if (!chip) return;
    const v = chip.dataset.lang;
    const langs = p.preferredLanguages.includes(v) ? p.preferredLanguages.filter((x) => x !== v) : [...p.preferredLanguages, v];
    if (await patchProfile(p, { preferredLanguages: langs })) tabPrefs(el, state.profile);
  };
  $('#quality').onclick = async (e) => {
    const b = e.target.closest('[data-q]');
    if (b && (await patchProfile(p, { defaultQuality: b.dataset.q }))) tabPrefs(el, state.profile);
  };
  $('#versionMode').onclick = async (e) => {
    const b = e.target.closest('[data-v]');
    if (b && (await patchProfile(p, { versionMode: b.dataset.v }))) tabPrefs(el, state.profile);
  };
  for (const k of ['hideWatched', 'onlyReleased', 'displayMissingEpisodes', 'hidePlayedInLatest']) {
    $('#' + k).onchange = async (e) => {
      if (!(await patchProfile(p, { [k]: e.target.checked }))) e.target.checked = !e.target.checked;
      // "Seulement ce qui est sorti" masque aussi les episodes a venir : l'autre reglage suit.
      else if (k === 'onlyReleased') tabPrefs(el, state.profile);
    };
  }
}

function tabHome(host, p) {
  // Accueil des apps Jellyfin/Emby puis des apps Plex (libs.js), chacun dans son bloc.
  host.innerHTML = `<div id="jfHomeBox"></div><div id="plexHomeBox" style="margin-top:16px"></div>
    <div class="card" style="margin-top:16px"><div class="card-head"><div><h2>${t('Bibliothèques et rangées')}</h2><p>${t("Ordre des bibliothèques, rangées de l'accueil, images et rangées de chaque bibliothèque : onglet Bibliothèques.")}</p></div></div>
      <a class="btn" href="${p.self ? '#/me/libraries' : `#/profiles/${p.id}/libraries`}">${icon('layers')}${t('Régler les bibliothèques')}</a></div>`;
  jfHomeEditor(host.querySelector('#jfHomeBox'), p.id);
  plexHomeEditor(host.querySelector('#plexHomeBox'), p.id);
}

function tabAddons(el, p) {
  el.innerHTML = `<div class="card">
    <div class="card-head"><div><h2>${t('Addons Stremio')}</h2><p>${t("L'ordre compte : pour une fiche, le premier addon capable de la fournir est utilisé (après TMDB).")} ${p.self ? '' : t('Un addon ajouté ici rejoint aussi la bibliothèque du serveur (page Addons).')}</p></div>
      <div class="row">${p.self ? '' : `<button class="btn sm" id="pickAddons">${icon('puzzle')}${t('Depuis la bibliothèque')}</button><button class="btn sm" id="copyAddons">${icon('copy')}${t('Copier depuis…')}</button>`}<button class="btn sm" id="refreshAddons">${icon('refresh')}${t('Recharger')}</button></div></div>
    <form class="row" id="addAddon" style="margin-bottom:16px"><input class="grow" name="url" type="url" placeholder="${esc(t('https://…/manifest.json ou stremio://…'))}" style="width:auto" required>
      <button class="btn primary" type="submit">${icon('plus')}${t('Ajouter')}</button></form>
    ${p.addons.length ? `<div class="list" id="addonList">${p.addons.map((a) => `<div class="item ${a.enabled ? '' : 'off'}" data-key="${esc(a.url)}">
        ${handleBtn(p.addons.length < 2)}
        <div class="logo">${a.logo ? `<img src="${esc(a.logo)}" alt="" loading="lazy" onerror="this.remove()">` : icon('puzzle')}</div>
        <div class="body"><div class="title">${esc(a.name)} ${a.version ? `<span class="faint small">v${esc(a.version)}</span>` : ''} ${a.ok ? '' : `<span class="badge bad">${t('Injoignable')}</span>`}</div>
          <div class="meta">${a.resources.map((r) => `<span class="badge">${esc(r)}</span>`).join('')}${a.description ? `<span class="small">${esc(a.description.slice(0, 120))}</span>` : ''}</div></div>
        <div class="actions">
          ${a.catalogCount ? `<button class="btn sm ${a.catalogsHidden ? '' : 'ghost'}" data-cats="${a.index}" title="${esc(a.catalogsHidden ? t('Ses catalogues ne sont pas proposés comme bibliothèques') : t('Ses catalogues sont proposés dans Bibliothèques'))}">${icon('layers')}${a.catalogsHidden ? t('Catalogues masqués') : t('{n} catalogue(s)', { n: a.catalogCount })}</button>` : ''}
          ${a.configureUrl ? `<a class="btn ghost icon-only" href="${esc(a.configureUrl)}" target="_blank" rel="noopener noreferrer" title="${esc(t("Configurer l'addon"))}">${icon('settings')}</a>` : ''}
          ${toggle(`data-enable="${a.index}" aria-label="${esc(t('Activer'))}"`, a.enabled)}
          <button class="btn ghost icon-only" data-del="${a.index}" title="${esc(t('Retirer'))}">${icon('trash')}</button>
        </div></div>`).join('')}</div>
      <p class="small faint" style="margin-top:10px">${t("« Catalogues » : cliquer pour garder l'addon seulement pour ses sources et ses fiches, sans proposer ses catalogues.")}</p>`
      : `<div class="empty">${icon('puzzle')}<p>${t('Aucun addon. Ajoute au moins un addon de sources pour pouvoir lire.')}</p></div>`}
  </div>`;

  const refresh = (r) => {
    if (!r) return;
    r.self = p.self;
    state.profile = r;
    tabAddons(el, r);
  };
  $('#addAddon').onsubmit = async (e) => {
    e.preventDefault();
    refresh(await busy($('#addAddon button'), () => api('POST', `/profiles/${p.id}/addons`, { url: e.target.url.value }), t('Addon ajouté')));
  };
  if ($('#pickAddons')) $('#pickAddons').onclick = async () => refresh(await window.StremfinLibrary.pickForProfile(p));
  $('#refreshAddons').onclick = async (e) => refresh(await busy(e.currentTarget, () => api('POST', `/profiles/${p.id}/addons/refresh`), t('Manifests rechargés')));
  if ($('#copyAddons')) $('#copyAddons').onclick = async () => {
    const others = (await api('GET', '/profiles')).filter((o) => o.id !== p.id);
    if (!others.length) return toast(t("Il n'y a pas d'autre profil"), true);
    const r = await modal({
      title: t('Copier des addons'),
      okLabel: t('Copier'),
      body: `<div class="stack"><div class="field"><label>${t('Depuis le profil')}</label><select name="from">${others.map((o) => `<option value="${o.id}">${t('{name} ({n} addons)', { name: esc(o.name), n: o.addonsCount })}</option>`).join('')}</select></div>
        <div class="field"><label>${t('Mode')}</label><select name="mode"><option value="merge">${t('Ajouter ceux qui manquent')}</option><option value="replace">${t('Remplacer tous les addons de ce profil')}</option></select></div></div>`,
      onOk: (f) => api('POST', `/profiles/${p.id}/addons/copy`, { from: f.from.value, mode: f.mode.value })
    });
    if (r) {
      toast(t('Addons copiés'));
      refresh(r);
    }
  };
  const list = $('#addonList');
  if (!list) return;
  const addonUrl = (idx) => `/profiles/${p.id}/addons/${idx}?url=${encodeURIComponent(p.addons[Number(idx)].url)}`;
  sortable(list, async (urls) => refresh(await busy(null, () => api('PUT', `/profiles/${p.id}/addons/order`, { urls }), t('Ordre enregistré'))));
  list.addEventListener('change', async (e) => {
    const idx = e.target.dataset.enable;
    if (idx === undefined) return;
    const r = await busy(null, () => api('PATCH', addonUrl(idx), { enabled: e.target.checked }), e.target.checked ? t('Addon activé') : t('Addon désactivé'));
    if (r) refresh(r);
    else e.target.checked = !e.target.checked;
  });
  list.addEventListener('click', async (e) => {
    const cats = e.target.closest('[data-cats]');
    if (cats) {
      const a = p.addons[Number(cats.dataset.cats)];
      refresh(await busy(cats, () => api('PATCH', addonUrl(cats.dataset.cats), { catalogsHidden: !a.catalogsHidden }), a.catalogsHidden ? t('Catalogues proposés') : t('Catalogues masqués')));
      return;
    }
    const del = e.target.closest('[data-del]');
    if (!del) return;
    const a = p.addons[Number(del.dataset.del)];
    if (await confirmDialog(t('Retirer « {name} » ?', { name: a.name }), t('Ses catalogues disparaîtront des bibliothèques de ce profil.'), t('Retirer'), true)) {
      refresh(await busy(null, () => api('DELETE', addonUrl(del.dataset.del)), t('Addon retiré')));
    }
  });
}

const TYPE_LABEL = { movie: 'Films', series: 'Séries', collection: 'Sagas', nuviocol: 'Collection' };
const typeLabel = (type) => (TYPE_LABEL[type] ? t(TYPE_LABEL[type]) : type);

// Onglet Bibliotheques : l'editeur de la page Bibliotheques (libs.js), pour ce profil.
function tabLibraries(el, p) {
  return librariesEditor(el, p.id);
}

function deviceRows(devices, withProfile) {
  return `<div class="table-wrap"><table class="table"><thead><tr>
      <th>${t('Appareil')}</th><th>${t('Application')}</th>${withProfile ? `<th>${t('Profil')}</th>` : ''}<th>${t('Dernière activité')}</th><th></th></tr></thead><tbody>
      ${devices.map((d) => `<tr><td><b>${esc(d.device || t('Inconnu'))}</b><div class="small faint">${t('connecté {when}', { when: ago(d.created) })}</div></td>
        <td>${esc(d.client || '?')} <span class="faint small">${esc(d.version || '')}</span></td>
        ${withProfile ? `<td><a href="#/profiles/${d.profileId}">${esc(d.profileName)}</a></td>` : ''}
        <td>${ago(d.lastSeen)}</td>
        <td class="actions"><button class="btn sm danger" data-revoke="${d.id}">${t('Déconnecter')}</button></td></tr>`).join('')}
    </tbody></table></div>`;
}

function bindRevoke(root, after) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-revoke]');
    if (!b) return;
    if (await busy(b, () => api('DELETE', `/devices/${b.dataset.revoke}`), t('Appareil déconnecté'))) after();
  });
}

// ---- Suivi (Trakt, Simkl, Scrob, historique Nuvio) ---------------------------------------------

const TRACKERS = { trakt: 'Trakt', simkl: 'Simkl', scrob: 'Scrob' };
// Logos des services de suivi (memes images que Nuvio Manager ; Scrob : icone de son projet).
const TRACKER_LOGO = { trakt: '/stremfin/ui/trakt.png', simkl: '/stremfin/ui/simkl.webp', scrob: '/stremfin/ui/scrob.png', nuvio: '/stremfin/ui/nuvio.png' };
const EXPORT_TEXT = {
  trakt: () => t('Lectures en cours, titres vus et « pas vus » envoyés à Trakt.'),
  simkl: () => t('Titres vus et « pas vus » envoyés à Simkl.'),
  scrob: () => t('Lectures en cours et titres vus envoyés à Scrob (films « pas vus » aussi).')
};

function tabTracking(el, p) {
  const tr = p.tracking;
  const admin = state.role === 'admin';
  const last = (x) => {
    if (x.lastError) return `<p class="small" style="color:var(--bad);margin-top:10px">${esc(x.lastError)}</p>`;
    if (!x.lastSync) return '';
    const r = x.lastResult || {};
    return `<p class="small faint" style="margin-top:10px">${t('Dernier import {ago} : {w} vu(s), {p} reprise(s).', { ago: ago(x.lastSync), w: r.watched || 0, p: r.progress || 0 })}</p>`;
  };
  const toggles = (service, x, exp = true) => `
    <div class="setting"><div class="text"><b>${t('Importer')}</b><span>${t('Les titres vus là-bas sont marqués vus ici (toutes les 6 h).')}</span></div><div class="control">${toggle(`data-opt="${service}.import"`, x.import)}</div></div>
    ${exp ? `<div class="setting"><div class="text"><b>${t('Envoyer')}</b><span>${EXPORT_TEXT[service]()}</span></div><div class="control">${toggle(`data-opt="${service}.export"`, x.export)}</div></div>` : ''}`;
  // Etat du compte, comme les cartes de Nuvio Manager : "● Associé" en vert, sinon "Pas associé".
  const linkedLine = (x) => (x.linked ? `<p class="connection-ok">● ${t('Associé : {user}.', { user: esc(x.user || '—') })}</p>` : `<p>${t('Pas associé.')}</p>`);
  const tracker = (service) => {
    const x = tr[service];
    const name = TRACKERS[service];
    return `<article class="card connection-card"><img class="connection-logo" src="${TRACKER_LOGO[service]}" alt="${esc(t('Logo {name}', { name }))}"><div>
      <div class="card-head"><div><h2>${name}</h2>${linkedLine(x)}</div>
        <div class="row">${x.linked ? `<button class="btn danger sm" data-unlink="${service}">${t('Dissocier')}</button>` : `<button class="btn primary sm" data-pair="${service}" ${x.ready ? '' : 'disabled'}>${icon('link')}${t('Associer')}</button>`}</div></div>
      ${x.ready ? '' : `<p class="small faint">${admin ? (service === 'scrob' ? t("Renseigne d'abord l'adresse du serveur Scrob dans Réglages → Suivi.") : t("Renseigne d'abord l'application {name} dans Réglages → Suivi.", { name })) : t("L'administrateur doit d'abord configurer {name}.", { name })}</p>`}
      ${x.linked ? toggles(service, x) : ''}${last(x)}</div></article>`;
  };
  const n = tr.nuvio;
  // Nuvio : compte propre au profil (lecture seule), puis profil Nuvio dont on recupere l'historique.
  const nuvioCard = `<article class="card connection-card"><img class="connection-logo contain" src="${TRACKER_LOGO.nuvio}" alt="${esc(t('Logo {name}', { name: 'Nuvio' }))}"><div>
      <div class="card-head"><div><h2>Nuvio</h2>${linkedLine(n)}</div>
        <div class="row">${n.linked ? `<button class="btn danger sm" id="nuvioUnlink">${t('Dissocier')}</button>` : `<button class="btn primary sm" id="nuvioLink">${icon('link')}${t('Associer')}</button>`}</div></div>
      <p class="small faint">${t('Historique (vus et reprises) d\'un profil de ton compte Nuvio, en lecture seule : rien n\'est jamais modifié chez Nuvio.')}</p>
      ${n.linked
        ? `<div class="setting"><div class="text"><b>${t('Profil Nuvio')}</b><span>${t("Profil dont l'historique est récupéré.")}</span></div><div class="control"><select id="nuvioProfile" style="width:auto"><option value="">${t('Aucun')}</option></select></div></div>
          ${n.profile != null ? toggles('nuvio', n, false) : ''}${last(n)}`
        : ''}</div></article>`;
  const any = tr.trakt.linked || tr.simkl.linked || tr.scrob.linked || (n.linked && n.profile != null);
  el.innerHTML = `<div class="card" style="margin-bottom:16px"><div class="setting" style="border:0;padding:0"><div class="text"><b>${t('Sources de suivi')}</b><span>${t("Associe Trakt, Simkl ou Scrob pour que ce profil retrouve ce que tu as vu ailleurs, et y envoie ce que tu regardes ici. Un titre vu là-bas n'écrase jamais une lecture plus récente ici.")}</span></div>
      <div class="control"><button class="btn" id="trackImport" ${any ? '' : 'disabled'}>${icon('refresh')}${t('Importer maintenant')}</button></div></div></div>
    <div class="grid grid-4 tracker-grid">${tracker('trakt')}${tracker('simkl')}${tracker('scrob')}${nuvioCard}</div>`;

  const apply = (r) => {
    Object.assign(p, r);
    tabTracking(el, p);
  };
  // Propriete (et non addEventListener) : un seul gestionnaire meme apres un nouveau rendu.
  el.onchange = async (e) => {
    const opt = e.target.dataset.opt;
    if (!opt) return;
    const [service, key] = opt.split('.');
    const r = await busy(null, () => api('PATCH', `/profiles/${p.id}/tracking`, { [service]: { [key]: e.target.checked } }), t('Enregistré'));
    if (r) apply(r);
    else e.target.checked = !e.target.checked;
  };
  el.querySelectorAll('[data-pair]').forEach((b) => (b.onclick = () => pairTracker(p, b.dataset.pair)));
  el.querySelectorAll('[data-unlink]').forEach((b) => (b.onclick = async () => {
    const name = TRACKERS[b.dataset.unlink];
    if (!(await confirmDialog(t('Dissocier {name} ?', { name }), t("Ce qui a déjà été importé reste. Plus rien n'est envoyé à {name}.", { name }), t('Dissocier'), true))) return;
    const r = await busy(null, () => api('DELETE', `/profiles/${p.id}/tracking/${b.dataset.unlink}`), t('Compte dissocié'));
    if (r) apply(r);
  }));
  $('#trackImport').onclick = async (e) => {
    const r = await busy(e.currentTarget, () => api('POST', `/profiles/${p.id}/tracking/import`));
    if (!r) return;
    const parts = Object.entries(r.results).map(([k, v]) => (v.error ? `${k} : ${v.error}` : t('{name} : {w} vu(s), {p} reprise(s)', { name: TRACKERS[k] || 'Nuvio', w: v.watched, p: v.progress })));
    toast(parts.join(' · ') || t('Rien à importer'), Object.values(r.results).some((v) => v.error));
    apply(r.profile);
  };
  if ($('#nuvioLink')) $('#nuvioLink').onclick = () => pairNuvio(`/profiles/${p.id}/tracking/nuvio/pair`);
  if ($('#nuvioUnlink')) $('#nuvioUnlink').onclick = async () => {
    if (!(await confirmDialog(t('Dissocier {name} ?', { name: 'Nuvio' }), t('Ce qui a déjà été importé reste. Rien ne sera plus récupéré de ce compte Nuvio.'), t('Dissocier'), true))) return;
    const r = await busy(null, () => api('DELETE', `/profiles/${p.id}/tracking/nuvio`), t('Compte dissocié'));
    if (r) apply(r);
  };
  const sel = $('#nuvioProfile');
  if (sel) {
    api('GET', `/profiles/${p.id}/tracking/nuvio/profiles`)
      .then((list) => {
        if (!sel.isConnected) return;
        sel.innerHTML += list.map((x) => `<option value="${x.index}" ${x.index === n.profile ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
      })
      .catch((err) => toast(err.message, true));
    sel.onchange = async () => {
      const r = await busy(null, () => api('PATCH', `/profiles/${p.id}/tracking`, { nuvio: { profile: sel.value === '' ? null : Number(sel.value) } }), t('Enregistré'));
      if (r) apply(r);
    };
  }
}

/** Association Trakt / Simkl / Scrob : code a saisir sur leur site ; la fenetre se ferme toute seule. */
async function pairTracker(p, service) {
  const name = TRACKERS[service];
  const pair = await busy(null, () => api('POST', `/profiles/${p.id}/tracking/${service}/pair`));
  if (!pair) return;
  let connected = false;
  const check = async () => {
    const r = await api('POST', `/profiles/${p.id}/tracking/pair/${encodeURIComponent(pair.id)}`);
    if (r.status === 'connected') connected = true;
    return connected;
  };
  const closed = modal({
    title: t('Associer {name}', { name }),
    lead: t('Ouvre la page {name}, connecte-toi et saisis ce code. Cette fenêtre se ferme toute seule.', { name }),
    okLabel: t("J'ai saisi le code"),
    body: `<div class="stack" style="text-align:center;align-items:center">
      <div class="pair-code big">${esc(pair.userCode)}</div>
      <a class="btn primary" href="${esc(pair.url)}" target="_blank" rel="noopener noreferrer">${icon('link')}${t('Ouvrir {name}', { name })}</a>
      <p class="small faint">${t('En attente de ta validation…')}</p></div>`,
    onOk: async () => {
      if (await check()) return true;
      throw new Error(t('Code pas encore validé'));
    }
  });
  const timer = setInterval(async () => {
    try {
      if (await check()) $('.modal [data-close]')?.click();
    } catch (e) {
      clearInterval(timer);
      toast(e.message, true);
    }
  }, 5000);
  await closed;
  clearInterval(timer);
  if (connected) {
    toast(t('{name} associé', { name }));
    render();
  }
}

function tabDevices(el, p) {
  el.innerHTML = `<div class="card">
    <div class="card-head"><div><h2>${t('Appareils connectés')}</h2><p>${t('Applications ayant une session ouverte sur ce profil.')}</p></div>
      ${p.devices.length ? `<button class="btn sm danger" id="revokeAll">${t('Tout déconnecter')}</button>` : ''}</div>
    ${p.devices.length ? deviceRows(p.devices, false) : `<div class="empty">${icon('devices')}<p>${t('Aucun appareil connecté.')}</p></div>`}
  </div>`;
  bindRevoke(el, () => render());
  if ($('#revokeAll')) $('#revokeAll').onclick = async () => {
    if (await confirmDialog(t('Déconnecter tous les appareils ?'), t('Il faudra se reconnecter sur chacun.'), t('Déconnecter'), true)) {
      if (await busy(null, () => api('DELETE', `/profiles/${p.id}/devices`), t('Appareils déconnectés'))) render();
    }
  };
}

// Tous les appareils
PAGES.devices = async (main) => {
  const devices = await api('GET', '/devices');
  main.innerHTML = `${head(t('Appareils'), t('Toutes les applications connectées, tous profils confondus.'))}
    <div class="card">${devices.length ? deviceRows(devices, true) : `<div class="empty">${icon('devices')}<p>${t('Aucun appareil connecté.')}</p></div>`}</div>`;
  bindRevoke(main, () => render());
};

// ---- Reglages ------------------------------------------------------------------------------------

/** Enregistre une partie des reglages et met a jour l'etat local. */
async function saveSettings(btn, patch) {
  const s = await busy(btn, () => api('PUT', '/settings', patch), t('Réglages enregistrés'));
  if (s) state.settings = s;
  return s;
}

/** Image choisie -> PNG de 512 px au plus (un SVG est dessine, jamais envoye tel quel). */
async function logoPng(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error(t('Image illisible')); });
    // Un SVG sans taille n'a pas de dimensions propres.
    const w = img.naturalWidth || 512;
    const h = img.naturalHeight || 512;
    const scale = file.type === 'image/svg+xml' ? 512 / Math.max(w, h) : Math.min(1, 512 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error(t('Image illisible')))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

PAGES['settings/server'] = async (main) => {
  const s = state.settings;
  main.innerHTML = `${head(t('Serveur'), t('Identité du serveur et adresse donnée aux apps.'))}
    <form class="card" id="f">
      <div class="setting"><div class="text"><b>${t('Nom du serveur')}</b><span>${t('Affiché dans les apps et la découverte réseau.')}</span></div>
        <div class="control wide"><input name="serverName" type="text" maxlength="60" value="${esc(s.serverName)}" required></div></div>
      <div class="setting"><div class="text"><b>${t('URL publique')}</b><span>${t('Adresse HTTPS si le serveur est derrière un reverse-proxy. Vide : déduite de chaque requête.')}</span></div>
        <div class="control wide"><input name="publicUrl" type="url" placeholder="https://jelly.mondomaine.com" value="${esc(s.publicUrl)}"></div></div>
      <div class="setting"><div class="text"><b>${t('Langue des libellés')}</b><span>${t('Noms générés par le serveur pour les apps (Saison, Films, Séries…).')}</span></div>
        <div class="control"><select name="language">${UI.languages.map((l) => `<option value="${l.code}" ${s.language === l.code ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div></div>
      <div class="setting"><div class="text"><b>${t('Tri des bibliothèques dans les apps Emby')}</b><span>${t("Les apps Emby demandent toujours un tri par nom. <b>Ordre du catalogue</b> : populaires, tendances… comme prévu par le catalogue, et ouverture plus rapide (déjà prêt en cache). Les autres tris choisis dans l'app (date, note) restent respectés.")}</span></div>
        <div class="control"><div class="segmented" id="embySort"><button type="button" data-v="catalog" class="${s.embySort !== 'name' ? 'on' : ''}">${t('Ordre du catalogue')}</button><button type="button" data-v="name" class="${s.embySort === 'name' ? 'on' : ''}">${t('Par nom')}</button></div></div></div>
      <div class="row end" style="margin-top:8px"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
    </form>
    <form class="card" id="fBrand" style="margin-top:16px">
      <div class="card-head"><div><h2>${t('Interface web')}</h2><p>${t('Nom et logo de cette interface : administration, espace utilisateur, connexion, invitations et onglet du navigateur. Le nom vu dans les apps est le nom du serveur, au-dessus.')}</p></div></div>
      <div class="setting"><div class="text"><b>${t('Nom de l’interface')}</b><span>${t('Vide : le nom d’origine.')}</span></div>
        <div class="control wide"><input name="uiName" type="text" maxlength="40" value="${esc(s.uiName || '')}" placeholder="Stremfin"></div></div>
      <div class="setting"><div class="text"><b>${t('Logo')}</b><span>${t('PNG, JPEG, WebP ou SVG, carré de préférence. Fond transparent conseillé.')}</span></div>
        <div class="control"><div class="row"><span class="brand-logo brand-preview">${LOGO}</span><button type="button" class="btn" id="logoPick">${t('Choisir une image')}</button>${s.uiLogo ? `<button type="button" class="btn ghost" id="logoRemove">${t('Retirer')}</button>` : ''}<input type="file" id="logoFile" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></div></div></div>
      <div class="row end" style="margin-top:8px"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
    </form>`;
  // Le nom et le logo sont poses sur la page par le serveur : elle est rechargee.
  $('#fBrand').onsubmit = async (e) => {
    e.preventDefault();
    if (await saveSettings($('button[type=submit]', e.target), { uiName: e.target.uiName.value })) location.reload();
  };
  $('#logoPick').onclick = () => $('#logoFile').click();
  $('#logoFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file && (await busy($('#logoPick'), async () => api('PUT', '/branding/logo', await logoPng(file)), t('Logo enregistré')))) location.reload();
  };
  if ($('#logoRemove')) $('#logoRemove').onclick = async () => {
    if (await busy($('#logoRemove'), () => api('DELETE', '/branding/logo'), t('Logo retiré'))) location.reload();
  };
  let embySort = s.embySort === 'name' ? 'name' : 'catalog';
  $('#embySort').onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    embySort = b.dataset.v;
    $$('#embySort button').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('#f').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    saveSettings($('button[type=submit]', f), { serverName: f.serverName.value, publicUrl: f.publicUrl.value, language: f.language.value, embySort });
  };
};

PAGES['settings/playback'] = async (main) => {
  const s = state.settings;
  main.innerHTML = `${head(t('Lecture et réseau'), t('Comment les vidéos et les addons sont joints.'))}
    <form class="card" id="f">
      <div class="setting"><div class="text"><b>${t('Mode de connexion par défaut')}</b><span>${t('Proposé pour les addons ajoutés à un profil ; chaque addon garde ensuite son mode, profil par profil (page Addons).')}</span></div>
        <div class="control"><div class="segmented" id="mode">${window.StremfinLibrary.MODES.map(([m, label]) => `<button type="button" data-v="${m}" class="${s.addonMode === m ? 'on' : ''}">${t(label)}</button>`).join('')}</div></div></div>
      <div class="setting"><div class="text"><b>${t('Proxy externe')}</b><span>${t('Pour les addons en mode « Proxy externe » (SOCKS5 ou HTTP), ainsi que pour les catalogues et les manifests.')}</span></div>
        <div class="control"><select name="upMode"><option value="direct">${t('Aucun')}</option><option value="socks">SOCKS5</option><option value="http">${t('Proxy HTTP')}</option></select></div></div>
      <div class="setting" id="upUrlRow"><div class="text"><b>${t('Adresse du proxy de sortie')}</b><span>${t('Ex. {a} ou {b}.', { a: '<code>socks5://127.0.0.1:40000</code>', b: '<code>http://user:pass@hote:port</code>' })}</span></div>
        <div class="control wide"><div class="row" style="flex-wrap:nowrap"><input name="upUrl" type="text" value="${esc(s.upstream.url)}" placeholder="socks5://127.0.0.1:40000" style="flex:1;min-width:0"><button class="btn" type="button" id="upTest">${t('Tester')}</button></div>
          <div class="small" id="upResult" style="margin-top:6px"></div></div></div>
      <div class="setting"><div class="text"><b>${t('Lectures simultanées par profil')}</b><span>${t('Pour les profils sans réglage propre (fiche du profil → Connexion). Tout compte : addons, TV en direct, replays et enregistrements, dans toutes les apps. Un appareil compte pour une lecture.')}</span></div>
        <div class="control">${streamsSelect('name="maxStreams"', s.maxStreams)}</div></div>
      <div class="setting"><div class="text"><b>${t('Versions proposées')}</b><span>${t('Sur la fiche d’un film ou d’un épisode : une version par qualité (4K, 1080p, 720p, SD), ou les 5 meilleures releases de chaque qualité. Donné à chaque nouveau compte, qui peut ensuite le changer (Préférences). Les comptes existants gardent le leur.')}</span></div>
        <div class="control"><div class="segmented" id="defVersion">${[['quality', 'Par qualité'], ['releases', 'Par release']].map(([v, l]) => `<button type="button" data-v="${v}" class="${s.versionMode === v ? 'on' : ''}">${t(l)}</button>`).join('')}</div></div></div>
      <div class="setting"><div class="text"><b>${t('Taille maximum par qualité')}</b><span>${t('Donnée à chaque nouveau compte, qui peut ensuite la changer (Préférences). Les comptes existants gardent la leur. Vide : sans limite.')}</span></div>
        <div class="control">${sizesInput(s.maxSizes)}</div></div>
      <div class="setting"><div class="text"><b>${t('Serveur de streaming Stremio')}</b><span>${t('Pour lire les sources torrent sans débrideur. Vide : torrents ignorés.')}</span></div>
        <div class="control wide"><input name="torrentServer" type="url" value="${esc(s.torrentServer)}" placeholder="http://stremio-server:11470"></div></div>
      <div class="setting"><div class="text"><b>${t('Attente max des addons de sources')}</b><span>${t('Au-delà, un addon trop lent est ignoré pour cette recherche.')}</span></div>
        <div class="control"><div class="row"><input name="timeout" type="number" min="3" max="60" step="1" value="${Math.round(s.streamTimeout / 1000)}" style="width:90px"><span class="muted">${t('secondes')}</span></div></div></div>
      <div class="row end" style="margin-top:8px"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
    </form>`;
  const f = $('#f');
  let mode = s.addonMode;
  f.upMode.value = s.upstream.mode;
  const syncUp = () => $('#upUrlRow').classList.toggle('hidden', f.upMode.value === 'direct');
  syncUp();
  f.upMode.onchange = () => {
    syncUp();
    $('#upResult').innerHTML = '';
  };
  f.upUrl.oninput = () => ($('#upResult').innerHTML = '');
  // Test de l'adresse saisie (enregistree ou non) : la sortie doit repondre par une autre IP.
  $('#upTest').onclick = async () => {
    const out = $('#upResult');
    out.innerHTML = '';
    const r = await busy($('#upTest'), () => api('POST', '/settings/upstream/test', { mode: f.upMode.value, url: f.upUrl.value }));
    if (!r) return;
    if (!r.ok) {
      out.innerHTML = `<span class="badge bad">${t('Échec')}</span> ${esc(t(r.error || 'erreur inconnue'))}`;
      return;
    }
    const where = [r.loc, r.colo].filter(Boolean).join(' · ');
    const parts = [t('IP de sortie {ip}', { ip: esc(r.ip) }), where ? esc(where) : null, `${r.ms} ms`].filter(Boolean);
    out.innerHTML = r.sameIp
      ? `<span class="badge warn">${t('Même IP que le serveur')}</span> ${parts.join(' · ')}<br><span class="muted">${t('Le proxy répond, mais la sortie ne change pas : les addons verront l’IP du serveur.')}</span>`
      : `<span class="badge ok">${t('Fonctionne')}</span> ${parts.join(' · ')}`;
  };
  $('#mode').onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    mode = b.dataset.v;
    $$('#mode button').forEach((x) => x.classList.toggle('on', x === b));
  };
  let versionMode = s.versionMode;
  $('#defVersion').onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    versionMode = b.dataset.v;
    $$('#defVersion button').forEach((x) => x.classList.toggle('on', x === b));
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    const secs = Number(f.timeout.value);
    if (!(secs >= 3 && secs <= 60)) return toast(t("L'attente doit être entre 3 et 60 secondes"), true);
    saveSettings($('button[type=submit]', f), {
      addonMode: mode,
      upstream: { mode: f.upMode.value, url: f.upMode.value === 'direct' ? '' : f.upUrl.value },
      torrentServer: f.torrentServer.value,
      maxStreams: streamsValue(f.maxStreams),
      maxSizes: sizesValue(f),
      versionMode,
      streamTimeout: secs * 1000
    });
  };
  main.insertAdjacentHTML('beforeend', '<div class="card" id="noSourceCard" style="margin-top:16px"></div><div class="card" id="transcodeCard" style="margin-top:16px"></div>');
  noSourceCard($('#noSourceCard'));
  transcodeCard($('#transcodeCard'));
};

// ---- Conversion video ----------------------------------------------------------------------------

const TRANSCODE_MODES = [
  ['full', 'Son et image'],
  ['audio', 'Son seulement'],
  ['off', 'Désactivée']
];
const TRANSCODE_HW = [
  ['auto', 'Automatique'],
  ['nvenc', 'NVIDIA (NVENC)'],
  ['qsv', 'Intel (QuickSync)'],
  ['vaapi', 'Intel / AMD (VA-API)'],
  ['videotoolbox', 'Apple (VideoToolbox)'],
  ['amf', 'AMD (AMF)'],
  ['software', 'Processeur (libx264)']
];

/** Carte de la conversion video : reglages, FFmpeg et encodeur detectes, conversions en cours. */
async function transcodeCard(el) {
  const info = await api('GET', '/transcode');
  if (!info) return;
  const s = state.settings;
  const f = info.ffmpeg;
  const used = f.tried.find((x) => x.id === f.encoder);
  el.innerHTML = `<div class="card-head"><div><h2>${t('Conversion vidéo')}</h2><p>${t("Pour les apps qui ne lisent pas une vidéo telle quelle (le client web dans un navigateur, souvent) : Stremfin la diffuse en HLS avec FFmpeg, en convertissant seulement ce que l'app ne lit pas (le son en AAC, l'image en H.264). Les apps TV lisent presque tout sans conversion.")}</p></div></div>
    <div class="setting"><div class="text"><b>${t('FFmpeg')}</b><span>${f.ok ? esc(t('{path} · version {v}', { path: f.path, v: f.version || '?' })) : esc(t(f.error || 'Détection en cours…'))}</span></div>
      <div class="control"><span class="badge ${f.ok ? 'ok' : 'bad'}">${f.ok ? esc(t(used?.label || f.encoder)) : t('Indisponible')}</span></div></div>
    ${f.tried.length ? `<p class="small muted" style="margin:0 0 10px">${f.tried.map((x) => `${esc(t(x.label))} : ${x.ok ? t('utilisable') : esc(x.error || t('non utilisable'))}`).join(' · ')}${f.ok && !f.zscale ? ` · ${t('pas de zscale : les vidéos HDR converties auront des couleurs ternes')}` : ''}</p>` : ''}
    <form id="tf">
      <div class="setting"><div class="text"><b>${t('Conversion')}</b><span>${t("« Son seulement » ne convertit que le son ; une image que l'app ne lit pas est alors servie telle quelle.")}</span></div>
        <div class="control"><div class="segmented" id="tMode">${TRANSCODE_MODES.map(([v, l]) => `<button type="button" data-v="${v}" class="${s.transcodeMode === v ? 'on' : ''}">${t(l)}</button>`).join('')}</div></div></div>
      <div class="setting"><div class="text"><b>${t('Encodeur vidéo')}</b><span>${t('Automatique : la carte graphique si elle marche (NVIDIA, Intel, AMD, Apple), sinon le processeur.')}</span></div>
        <div class="control"><select name="hw">${TRANSCODE_HW.map(([v, l]) => `<option value="${v}" ${s.transcodeHw === v ? 'selected' : ''}>${t(l)}</option>`).join('')}</select></div></div>
      <div class="setting"><div class="text"><b>${t('Conversions en même temps')}</b><span>${t('Au-delà, les vidéos sont servies telles quelles. Sans carte graphique, une conversion de l’image occupe beaucoup le processeur.')}</span></div>
        <div class="control"><input name="sessions" type="number" min="1" max="10" step="1" value="${s.transcodeMaxSessions}" style="width:90px"></div></div>
      <div class="setting"><div class="text"><b>${t('Débit maximal de l’image convertie')}</b><span>${t('L’image convertie est en 1080p au plus.')}</span></div>
        <div class="control"><div class="row"><input name="bitrate" type="number" min="1" max="100" step="1" value="${s.transcodeMaxBitrate}" style="width:90px"><span class="muted">Mbit/s</span></div></div></div>
      <div class="setting"><div class="text"><b>${t('Chemin de FFmpeg')}</b><span>${t('Vide : FFMPEG_PATH, puis le dossier ffmpeg/bin de Stremfin, puis le PATH (FFmpeg est inclus dans l’image Docker).')}</span></div>
        <div class="control wide"><input name="path" type="text" value="${esc(s.ffmpegPath || '')}" placeholder="/usr/bin/ffmpeg"></div></div>
      <div class="row end" style="margin-top:8px"><button type="button" class="btn ghost" id="tDetect">${icon('refresh')}${t('Détecter à nouveau')}</button><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
    </form>
    ${info.sessions.length ? `<p class="small muted" style="margin-top:12px">${t('En cours')} : ${info.sessions.map((x) => `${esc(x.name)} (${[x.copyVideo ? t('image copiée') : t('image convertie'), x.copyAudio ? t('son copié') : t('son converti')].join(', ')})`).join(' · ')}</p>` : ''}`;
  let mode = s.transcodeMode;
  $('#tMode', el).onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    mode = b.dataset.v;
    $$('#tMode button', el).forEach((x) => x.classList.toggle('on', x === b));
  };
  $('#tDetect', el).onclick = async (e) => {
    if (await busy(e.currentTarget, () => api('POST', '/transcode/detect'), t('Détection terminée'))) transcodeCard(el);
  };
  $('#tf', el).onsubmit = async (e) => {
    e.preventDefault();
    const tf = e.target;
    const r = await busy($('button[type=submit]', tf), () => api('PUT', '/settings', { transcodeMode: mode, transcodeHw: tf.hw.value, transcodeMaxSessions: Number(tf.sessions.value), transcodeMaxBitrate: Number(tf.bitrate.value), ffmpegPath: tf.path.value.trim() }), t('Enregistré'));
    if (r) {
      state.settings = r;
      transcodeCard(el);
    }
  };
}

// ---- Clip "aucune source disponible" -------------------------------------------------------------

/** Carte du clip lance quand aucun addon ne fournit la video : apercu, envoi, creation. */
async function noSourceCard(el) {
  const info = await api('GET', '/no-source');
  const secs = Math.round((info.durationMs || 0) / 1000);
  el.innerHTML = `<div class="card-head"><div><h2>${t('Quand aucune source n’est disponible')}</h2><p>${t('Au lieu d’une erreur, la lecture lance ce clip. Il ne compte jamais comme une lecture (statistiques, suivi, vus).')}</p></div>
      <div class="control">${toggle('id="nsOn" aria-label="' + esc(t('Lancer le clip')) + '"', info.enabled)}</div></div>
    <div class="setting"><div class="text"><b>${t('Chercher dans l’IPTV quand les addons ne trouvent rien')}</b><span>${t('Un film ou un épisode sans source dans les addons est cherché dans les films et séries des sources IPTV du profil (TV en direct). Le clip n’est lancé que si l’IPTV ne trouve rien non plus.')}</span></div>
      <div class="control">${toggle('id="iptvFb"', state.settings.iptvFallback !== false)}</div></div>
    <div class="ns-body">
      <video class="ns-preview" src="/stremfin/api/no-source/video?v=${info.updatedAt || 0}" controls muted loop playsinline preload="metadata"></video>
      <div class="stack">
        <p class="small muted">${info.custom ? t('Clip personnalisé · {format} · {secs} s · {size}', { format: info.container.toUpperCase(), secs, size: fmtSize(info.size) }) : t('Clip fourni avec Stremfin · {secs} s', { secs })}</p>
        <div class="row">
          <button class="btn sm primary" id="nsMake">${icon('camera')}${t('Créer depuis une image')}</button>
          <button class="btn sm" id="nsUpload">${icon('upload')}${t('Envoyer une vidéo')}</button>
          ${info.custom ? `<button class="btn sm ghost" id="nsReset">${icon('restore')}${t('Revenir au clip par défaut')}</button>` : ''}
        </div>
        <p class="small faint">${t('Vidéo : MP4, WebM ou MKV, 50 Mo max. Image : la vidéo est fabriquée par ton navigateur (image, message, durée), puis envoyée au serveur.')}</p>
      </div>
      <input type="file" id="nsFile" accept="video/mp4,video/webm,video/x-matroska,.mkv" hidden>
    </div>`;
  const reload = () => noSourceCard(el);
  $('#iptvFb', el).onchange = async (e) => {
    const r = await busy(null, () => api('PUT', '/settings', { iptvFallback: e.target.checked }), t('Enregistré'));
    if (r) state.settings = r;
    else e.target.checked = !e.target.checked;
  };
  $('#nsOn', el).onchange = async (e) => {
    const r = await busy(null, () => api('PUT', '/settings', { noSourceVideo: e.target.checked }), e.target.checked ? t('Clip activé') : t('Clip désactivé'));
    if (r) state.settings = r;
    else e.target.checked = !e.target.checked;
  };
  $('#nsUpload', el).onclick = () => $('#nsFile', el).click();
  $('#nsFile', el).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) return toast(t('Vidéo trop lourde (50 Mo max.)'), true);
    if (await busy($('#nsUpload', el), () => api('PUT', '/no-source', file), t('Clip enregistré'))) reload();
  };
  if ($('#nsReset', el)) $('#nsReset', el).onclick = async () => (await busy(null, () => api('DELETE', '/no-source'), t('Clip par défaut rétabli'))) && reload();
  $('#nsMake', el).onclick = async () => {
    const made = await modal({
      title: t('Créer le clip depuis une image'),
      lead: esc(t('Ton navigateur fabrique la vidéo (1280×720, sans son) pendant sa durée, puis l’envoie au serveur.')),
      okLabel: t('Créer et envoyer'),
      wide: true,
      body: `<div class="stack">
        <div class="field"><label>${t('Image de fond (facultatif)')}</label><input type="file" name="image" accept="image/*"></div>
        <div class="field"><label>${t('Message')}</label><input type="text" name="title" maxlength="60" value="${esc(t('😕 Aucune source disponible'))}"></div>
        <div class="field"><label>${t('Sous-titre')}</label><input type="text" name="subtitle" maxlength="90" value="${esc(t('Aucun addon ne propose ce titre pour le moment. Réessaie un peu plus tard.'))}"></div>
        <div class="field"><label>${t('Durée')}</label><select name="secs">${[5, 8, 10, 15, 20, 30].map((n) => `<option value="${n}" ${n === 10 ? 'selected' : ''}>${t('{n} secondes', { n })}</option>`).join('')}</select></div>
        <canvas class="ns-canvas" width="1280" height="720"></canvas>
        <p class="small faint" id="nsProgress"></p></div>`,
      onOk: async (f) => {
        const canvas = $('.ns-canvas', f);
        const image = f.image.files[0] ? await loadImage(f.image.files[0]) : null;
        const clip = await recordClip(canvas, { image, title: f.title.value, subtitle: f.subtitle.value, seconds: Number(f.secs.value) }, (p) => ($('#nsProgress', f).textContent = t('Enregistrement… {p} %', { p })));
        $('#nsProgress', f).textContent = t('Envoi…');
        const r = await fetch('/stremfin/api/no-source', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'X-Stremfin': '1', 'Content-Type': clip.blob.type || 'video/webm', 'X-Duration': String(clip.durationMs), 'X-Codec': clip.codec, 'X-Width': '1280', 'X-Height': '720' },
          body: clip.blob
        });
        const j = await r.json().catch(() => null);
        if (!r.ok) throw new Error(t(j?.error || 'Erreur {n}', { n: r.status }));
        return j;
      }
    });
    if (made) {
      toast(t('Clip enregistré'));
      reload();
    }
  };
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(t('Image illisible')));
    img.src = URL.createObjectURL(file);
  });
}

/** Une image du clip : fond (image recadree et assombrie, ou degrade Stremfin), message centre. */
function drawClipFrame(ctx, { image, title, subtitle }, progress) {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  if (image) {
    const scale = Math.max(W / image.width, H / image.height) * (1.04 - 0.04 * progress); // leger zoom arriere
    const w = image.width * scale;
    const h = image.height * scale;
    ctx.drawImage(image, (W - w) / 2, (H - h) / 2, w, h);
    ctx.fillStyle = 'rgba(6,9,20,.62)';
    ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#0b1020');
    g.addColorStop(1, '#1d1340');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const r = ctx.createRadialGradient(W * 0.5, H * 0.45, 10, W * 0.5, H * 0.45, W * 0.55);
    r.addColorStop(0, `rgba(132,101,255,${0.28 + 0.08 * Math.sin(progress * Math.PI * 4)})`);
    r.addColorStop(1, 'rgba(132,101,255,0)');
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, W, H);
  }
  // Apparition en fondu sur la premiere demi-seconde.
  ctx.globalAlpha = Math.min(1, progress * 12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,.5)';
  ctx.shadowBlur = 18;
  ctx.font = '700 64px system-ui, "Segoe UI", Roboto, "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
  ctx.fillText(title || '', W / 2, H * 0.44, W * 0.9);
  ctx.font = '400 32px system-ui, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = 'rgba(230,234,250,.92)';
  ctx.fillText(subtitle || '', W / 2, H * 0.58, W * 0.9);
  ctx.font = '600 24px system-ui, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = 'rgba(184,169,255,.9)';
  ctx.fillText('Stremfin', W / 2, H * 0.9);
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
}

/** Enregistre le canevas anime en video WebM (VP8, lisible par les apps Android et le web). */
function recordClip(canvas, opts, onProgress) {
  return new Promise((resolve, reject) => {
    const type = ['video/webm;codecs=vp8', 'video/webm'].find((x) => window.MediaRecorder?.isTypeSupported?.(x));
    if (!type) return reject(new Error(t('Ce navigateur ne sait pas enregistrer de vidéo.')));
    const ctx = canvas.getContext('2d');
    const ms = opts.seconds * 1000;
    const stream = canvas.captureStream(25);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 3e6 });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onerror = (e) => reject(e.error || new Error('MediaRecorder'));
    rec.onstop = () => resolve({ blob: new Blob(chunks, { type: 'video/webm' }), durationMs: ms, codec: 'vp8' });
    const t0 = performance.now();
    drawClipFrame(ctx, opts, 0);
    rec.start(1000);
    // Minuterie (et non requestAnimationFrame) : l'enregistrement continue si l'onglet passe en arriere-plan.
    const timer = setInterval(() => {
      const elapsed = performance.now() - t0;
      const p = Math.min(1, elapsed / ms);
      drawClipFrame(ctx, opts, p);
      onProgress?.(Math.round(p * 100));
      if (p >= 1) {
        clearInterval(timer);
        rec.stop();
        stream.getTracks().forEach((x) => x.stop());
      }
    }, 40);
  });
}

PAGES['settings/metadata'] = async (main) => {
  const s = state.settings;
  const LANG_OPTS = [['fr-FR', 'Français (France)'], ['fr-CA', 'Français (Canada)'], ['en-US', 'English (US)'], ['es-ES', 'Español'], ['de-DE', 'Deutsch'], ['it-IT', 'Italiano']];
  main.innerHTML = `${head(t('Métadonnées'), t("Fiches, langue, épisodes et saut d'intro."))}
    <form class="card" id="f">
      <div class="setting"><div class="text"><b>${t('Clé API TMDB')}</b><span>${t('Fiches traduites pour tous les titres, tendances, sagas, collections, « Similaires ». Clé v3 gratuite sur {link}. Vérifiée avant l\'enregistrement.', { link: '<a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener noreferrer">themoviedb.org</a>' })}</span></div>
        <div class="control wide"><input name="key" type="text" autocomplete="off" spellcheck="false" value="${esc(s.tmdbApiKey)}" placeholder="${esc(t('Clé v3 (32 caractères)'))}"></div></div>
      <div class="setting"><div class="text"><b>${t('Langue des fiches')}</b><span>${t('Titres, résumés, genres. Le pays sert aussi aux dates de sortie et aux classifications.')}</span></div>
        <div class="control"><select name="lang">${LANG_OPTS.map(([v, l]) => `<option value="${v}" ${s.metadataLanguage === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
      <div class="setting"><div class="text"><b>${t('Masquer les épisodes pas encore sortis')}</b><span>${t("Les épisodes annoncés mais pas encore diffusés n'apparaissent pas.")}</span></div>
        <div class="control">${toggle('name="hideUnreleased"', s.hideUnreleased)}</div></div>
      <div class="setting"><div class="text"><b>${t('Titres gardés par catalogue')}</b><span>${t("Le préchauffage charge chaque catalogue jusqu'à ce nombre de titres et les garde en base ; ceux affichés plus loin ou trouvés par une recherche s'y ajoutent. Les listes s'ouvrent tout de suite, même après un redémarrage, et se mettent à jour en arrière-plan. Rien n'est retiré de la base.")}</span></div>
        <div class="control"><input name="maxItems" type="number" min="100" max="10000" step="100" value="${s.catalogMaxItems}" style="width:100px"></div></div>
      <div class="setting"><div class="text"><b>${t("Passer l'intro et le générique")}</b><span>${t("Boutons « Passer l'intro » et « Passer le générique » dans les apps Jellyfin, Emby et Plex, d'après la base communautaire TheIntroDB.")}</span></div>
        <div class="control">${toggle('name="introSkip"', s.introSkip)}</div></div>
      <div class="row end" style="margin-top:8px">${s.tmdbApiKey ? `<button class="btn danger" type="button" id="keyDel">${t('Retirer la clé')}</button>` : ''}<button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
    </form>`;
  const f = $('#f');
  f.onsubmit = (e) => {
    e.preventDefault();
    saveSettings($('button[type=submit]', f), {
      tmdbApiKey: f.key.value.trim(),
      metadataLanguage: f.lang.value,
      hideUnreleased: f.hideUnreleased.checked,
      catalogMaxItems: Number(f.maxItems.value),
      introSkip: f.introSkip.checked
    }).then((r) => r && render());
  };
  if ($('#keyDel')) $('#keyDel').onclick = async () => {
    if (await confirmDialog(t('Retirer la clé TMDB ?'), t('Les fiches reviendront aux addons (souvent en anglais) et les catalogues TMDB intégrés disparaîtront.'), t('Retirer'), true)) {
      if (await saveSettings(null, { tmdbApiKey: '' })) render();
    }
  };
};

PAGES['settings/tracking'] = async (main) => {
  const s = state.settings;
  const link = (url, label) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  main.innerHTML = `${head(t('Suivi'), t("Applications Trakt et Simkl et serveur Scrob : ils servent à associer les profils (onglet Source de suivi de chaque profil) et à lire les listes Trakt des collections."))}
    <div class="stack">
    <form class="card connection-card" id="fTrakt"><img class="connection-logo" src="${TRACKER_LOGO.trakt}" alt="${esc(t('Logo {name}', { name: 'Trakt' }))}"><div>
      <div class="card-head"><div><h2>Trakt</h2>${s.traktClientId && s.traktClientSecret ? `<p class="connection-ok">● ${t('Configuré')}</p>` : `<p>${t('Pas configuré.')}</p>`}</div></div>
      <div class="setting"><div class="text"><b>${t('Client ID')}</b><span>${t("Crée une application sur {link}, avec l'adresse de redirection {uri}, puis copie son Client ID et son Client Secret.", { link: link('https://trakt.tv/oauth/applications/new', 'trakt.tv'), uri: '<code>urn:ietf:wg:oauth:2.0:oob</code>' })}</span></div>
        <div class="control wide"><input name="traktId" type="text" autocomplete="off" spellcheck="false" value="${esc(s.traktClientId || '')}"></div></div>
      <div class="setting"><div class="text"><b>${t('Client Secret')}</b><span>${t('Gardé sur le serveur, jamais réaffiché en entier.')}</span></div>
        <div class="control wide"><input name="traktSecret" type="text" autocomplete="off" spellcheck="false" value="${esc(s.traktClientSecret || '')}"></div></div>
      <div class="row end" style="margin-top:8px"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
    </div></form>
    <form class="card connection-card" id="fSimkl"><img class="connection-logo" src="${TRACKER_LOGO.simkl}" alt="${esc(t('Logo {name}', { name: 'Simkl' }))}"><div>
      <div class="card-head"><div><h2>Simkl</h2>${s.simklClientId ? `<p class="connection-ok">● ${t('Configuré')}</p>` : `<p>${t('Pas configuré.')}</p>`}</div></div>
      <div class="setting"><div class="text"><b>${t('Client ID')}</b><span>${t("Crée une application AUTH V2 sur {link}, de type {type} (connexion par code, sans secret), puis copie son Client ID.", { link: link('https://simkl.com/settings/developer/new/', 'simkl.com'), type: '<b>TV, devices &amp; command line</b>' })}</span></div>
        <div class="control wide"><input name="simklId" type="text" autocomplete="off" spellcheck="false" value="${esc(s.simklClientId || '')}"></div></div>
      <div class="row end" style="margin-top:8px"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
    </div></form>
    <form class="card connection-card" id="fScrob"><img class="connection-logo" src="${TRACKER_LOGO.scrob}" alt="${esc(t('Logo {name}', { name: 'Scrob' }))}"><div>
      <div class="card-head"><div><h2>Scrob</h2>${s.scrobUrl ? `<p class="connection-ok">● ${t('Configuré')}</p>` : `<p>${t('Pas configuré.')}</p>`}</div></div>
      <div class="setting"><div class="text"><b>${t('Adresse du serveur')}</b><span>${t("Ton serveur {link} (suivi auto-hébergé), tel que tu l'ouvres dans le navigateur. Chaque profil y associe ensuite son compte par code.", { link: link('https://github.com/ellite/scrob', 'Scrob') })}</span></div>
        <div class="control wide"><input name="scrobUrl" type="url" autocomplete="off" spellcheck="false" placeholder="https://scrob.exemple.fr" value="${esc(s.scrobUrl || '')}"></div></div>
      <div class="row end" style="margin-top:8px"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
    </div></form>
    </div>`;
  // Chaque service s'enregistre a part ; la page est redessinee pour mettre a jour son etat.
  const saveService = (f, patch) => async (e) => {
    e.preventDefault();
    await saveSettings($('button[type=submit]', f), patch(f));
    if (location.hash === '#/settings/tracking') render();
  };
  const ft = $('#fTrakt');
  const fs = $('#fSimkl');
  ft.onsubmit = saveService(ft, (f) => ({ traktClientId: f.traktId.value.trim(), traktClientSecret: f.traktSecret.value.trim() }));
  fs.onsubmit = saveService(fs, (f) => ({ simklClientId: f.simklId.value.trim() }));
  const fc = $('#fScrob');
  fc.onsubmit = saveService(fc, (f) => ({ scrobUrl: f.scrobUrl.value.trim() }));
};

PAGES['settings/web'] = async (main) => {
  const s = state.settings;
  let theme = s.webTheme === 'none' || s.webTheme === 'elegantfin' ? s.webTheme : 'abyss';
  let source = s.webSpotlightSource === 'resume' ? 'resume' : 'trending';
  main.innerHTML = `${head(t('Client web'), t('Apparence de Jellyfin web servi par Stremfin (navigateur, Jellyfin Media Player, app Android pour téléphone).'))}
    <form class="card" id="f">
      <div class="setting"><div class="text"><b>${t('Thème')}</b><span>${t('<b>Abyss</b> : thème sombre minimaliste, surfaces en verre dépoli, police Google Sans ({link}, licence MIT). Polices et fichiers servis par Stremfin, sans appel externe.', { link: '<a href="https://github.com/AumGupta/abyss-jellyfin" target="_blank" rel="noopener noreferrer">AumGupta/abyss-jellyfin</a>' })}<br>${t('<b>ElegantFin</b> : thème sombre élégant inspiré de Jellyseerr, nombreuses retouches de l’interface ({link}, licence GPL-2.0). Fichiers et polices servis par Stremfin, sans appel externe.', { link: '<a href="https://github.com/lscambo13/ElegantFin" target="_blank" rel="noopener noreferrer">lscambo13/ElegantFin</a>' })}</span></div>
        <div class="control"><div class="segmented" id="theme"><button type="button" data-v="abyss" class="${theme === 'abyss' ? 'on' : ''}">Abyss</button><button type="button" data-v="elegantfin" class="${theme === 'elegantfin' ? 'on' : ''}">ElegantFin</button><button type="button" data-v="none" class="${theme === 'none' ? 'on' : ''}">${t("Jellyfin d'origine")}</button></div></div></div>
      <div class="setting spotlight-opt"><div class="text"><b>${t('Bannière Spotlight')}</b><span>${t("Grande bannière en haut de l'accueil, qui défile toute seule. Avec le thème Abyss seulement.")}</span></div>
        <div class="control">${toggle('name="spotlight"', s.webSpotlight !== false)}</div></div>
      <div class="setting spotlight-opt"><div class="text"><b>${t('Contenu de Spotlight')}</b><span>${t('<b>Films tendance</b> : tendances du jour sur TMDB, même hors de tes bibliothèques, avec année et note. <b>Mes reprises</b> : reprises en cours, épisodes à suivre, puis derniers ajouts.')}${state.info?.tmdb ? '' : ` ${t('Les films tendance nécessitent une clé TMDB.')}`}</span></div>
        <div class="control"><div class="segmented" id="source"><button type="button" data-v="trending" class="${source === 'trending' ? 'on' : ''}">${t('Films tendance')}</button><button type="button" data-v="resume" class="${source === 'resume' ? 'on' : ''}">${t('Mes reprises')}</button></div></div></div>
      <p class="small faint">${t("Chaque profil peut ajouter son propre CSS (onglet Préférences du profil) : il s'applique après le thème. Les changements s'appliquent au prochain chargement de Jellyfin web.")}</p>
      <div class="row end" style="margin-top:8px">${state.web ? `<a class="btn ghost" href="/web/" target="_blank" rel="noopener">${icon('play')}${t('Ouvrir Jellyfin web')}</a>` : ''}<button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
    </form>`;
  const f = $('#f');
  // Reglages de Spotlight : seulement avec le theme Abyss (la banniere lui est propre).
  const syncSpotlight = () => $$('.spotlight-opt', f).forEach((x) => x.classList.toggle('hidden', theme !== 'abyss'));
  syncSpotlight();
  $('#theme').onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    theme = b.dataset.v;
    $$('#theme button').forEach((x) => x.classList.toggle('on', x === b));
    syncSpotlight();
  };
  $('#source').onclick = (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    source = b.dataset.v;
    $$('#source button').forEach((x) => x.classList.toggle('on', x === b));
  };
  f.onsubmit = (e) => {
    e.preventDefault();
    saveSettings($('button[type=submit]', f), { webTheme: theme, webSpotlight: f.spotlight.checked, webSpotlightSource: source });
  };
};

// ---- Collections (Nuvio, lecture seule) ----------------------------------------------------------

const SHAPE_LABEL = { POSTER: 'Affiche', LANDSCAPE: 'Paysage', SQUARE: 'Carré' };
const SOURCE_LABEL = { addon: 'Addon', tmdb: 'TMDB', trakt: 'Trakt' };

PAGES.collections = async (main) => {
  const [list, profiles] = await Promise.all([api('GET', '/collections'), api('GET', '/profiles')]);
  // Origine d'une collection : fournie avec Stremfin, creee dans l'admin, ou .json (avec le site s'il est relu a une adresse).
  const origin = (o) => (o.kind === 'stremfin' ? t('Collection Stremfin') : o.kind === 'manual' ? t('Collection perso') : `${t('Collection Stremio')}${o.kind === 'url' ? ` · ${esc(o.host)}` : ''}`);
  const chips = (on, attrs = '') =>
    profiles.map((p) => `<button type="button" class="chip ${on(p) ? 'on' : ''}" data-p="${esc(p.id)}" aria-pressed="${on(p)}" ${attrs}>${esc(p.name)}</button>`).join('');
  // Dossier : image modifiable ; sous-dossiers (un par source) seulement s'il a plusieurs sources.
  // Miniature cliquable (image vue dans les apps) : un clic ouvre le choix de l'image.
  const thumb = (c, target, name) =>
    `<button type="button" class="col-mini" data-img="${esc(target)}" data-col="${esc(c.id)}" title="${esc(t('Changer l\'image'))}" aria-label="${esc(`${t('Changer l\'image')} : ${name}`)}">${icon('camera')}<img src="/stremfin/api/collections/${encodeURIComponent(c.id)}/thumb?target=${encodeURIComponent(target)}&v=${esc(c.rev)}-${state.thumbs || 0}" alt="" loading="lazy"></button>`;
  const sourceRow = (src) => `<li><span class="badge ${src.broken || src.needsKey ? 'warn' : ''}">${esc(SOURCE_LABEL[src.provider] || src.provider)}</span><span>${esc(src.label)}</span>${src.type ? `<span class="small faint">${esc(typeLabel(src.type))}</span>` : ''}${src.needsKey ? `<span class="small faint">${src.provider === 'tmdb' ? t('clé TMDB à ajouter (Réglages → Métadonnées)') : t("application Trakt à configurer (Réglages → Suivi)")}</span>` : ''}${src.broken ? `<span class="small faint">${t('addon introuvable')}</span>` : ''}</li>`;
  const folderBlock = (c, f) => `<div class="col-folder"><div class="row">${thumb(c, f.id, f.title)}<b>${esc(f.title)}</b><span class="badge">${t(SHAPE_LABEL[f.shape] || f.shape)}</span>${f.image ? `<span class="badge accent">${t('image perso')}</span>` : ''}</div>
    <ul>${f.sources.map((src) => sourceRow(src)).join('') || `<li class="faint">${t('Aucune source')}</li>`}</ul></div>`;
  const item = (c) => {
    const sources = c.folders.reduce((n, f) => n + f.sources.length, 0);
    return `<div class="item col-item" data-id="${esc(c.id)}">
      <div class="col-thumb">${c.backdrop ? `<img src="${esc(c.backdrop)}" alt="" loading="lazy">` : c.origin.kind === 'manual' ? `${icon('layers')}<img src="/stremfin/api/collections/${encodeURIComponent(c.id)}/thumb?target=&v=${esc(c.rev)}" alt="" loading="lazy">` : icon('layers')}</div>
      <div class="body">
        <div class="title">${esc(c.title)}${c.pinned ? `<span class="badge accent">${t('Épinglée')}</span>` : ''}${c.missing ? `<span class="badge warn">${t('Absente du .json')}</span>` : ''}${c.owner ? `<span class="badge accent">${esc(t('Privée · {name}', { name: c.ownerName }))}</span>` : ''}</div>
        <div class="meta"><span>${origin(c.origin)}</span><span>·</span><span>${t('{n} dossier(s)', { n: c.folders.length })}</span><span>·</span><span>${t('{n} source(s)', { n: sources })}</span><span>·</span><span>${t('mise à jour {ago}', { ago: ago(c.updatedAt) })}</span></div>
        ${c.owner ? '' : `<div class="row col-for"><span class="small faint">${t('Visible pour :')}</span><div class="chips" data-for="${esc(c.id)}">${chips((p) => c.profiles.includes(p.id))}</div></div>`}
        <details class="col-detail"><summary>${t('Dossiers et sources')}</summary>${c.folders.map((f) => folderBlock(c, f)).join('')}</details>
      </div>
      <div class="actions">${c.origin.kind === 'manual' ? `<button class="btn ghost icon-only" data-edit="${esc(c.id)}" title="${esc(t('Modifier'))}" aria-label="${esc(t('Modifier'))}">${icon('pencil')}</button>` : ''}<button class="btn ghost icon-only" data-img="" data-col="${esc(c.id)}" title="${esc(t('Image de la tuile'))}" aria-label="${esc(t('Image de la tuile'))}">${icon('camera')}</button><button class="btn ghost icon-only" data-rm="${esc(c.id)}" title="${esc(t('Retirer'))}" aria-label="${esc(t('Retirer'))}">${icon('trash')}</button></div>
    </div>`;
  };

  main.innerHTML = `${head(
    t('Collections'),
    t('Collections fournies par Stremfin, créées ici avec des listes TMDB, ou venues d’un fichier .json (Nuvio, Xperience). Chacune donne une ou deux bibliothèques à thème dans les apps (films, séries), et ses dossiers des collections. Ajoute-les une fois ici, puis choisis les profils qui les voient.'),
    `${list.some((c) => c.origin.kind === 'url') ? `<button class="btn" id="cRefresh">${icon('refresh')}${t('Mettre à jour')}</button>` : ''}<button class="btn" id="cBuiltin">${icon('layers')}${t('Collections Stremfin')}</button><button class="btn" id="cAdd">${icon('upload')}${t('Ajouter un fichier .json')}</button><button class="btn primary" id="cNew">${icon('plus')}${t('Créer une collection')}</button>`
  )}
    <div class="card">
      <div class="card-head"><div><h2>${t('Bibliothèque de collections')}</h2><p>${t("Celles ajoutées par une adresse sont relues toutes les 6 h ; pour un fichier, renvoie-le pour les mettre à jour. Nom, ordre et rangées de leurs bibliothèques se règlent ensuite dans la page Bibliothèques.")}</p></div></div>
      ${list.length ? `<div class="list" id="colList">${list.map(item).join('')}</div>` : `<div class="empty">${icon('layers')}<p>${t("Aucune collection pour l'instant : ajoute celles de Stremfin, crée la tienne avec des listes TMDB, ou envoie un fichier .json.")}</p></div>`}
    </div>`;

  $('#cRefresh') && ($('#cRefresh').onclick = async (e) => {
    const r = await busy(e.currentTarget, () => api('POST', '/collections/refresh'));
    if (!r) return;
    if (r.errors?.length) toast(r.errors.join(' · '), true);
    else toast(r.missing ? t('{n} collection(s) absente(s) du .json', { n: r.missing }) : t('Collections à jour'), !!r.missing);
    render();
  });
  $('#cAdd') && ($('#cAdd').onclick = () => addCollections(profiles));
  $('#cNew').onclick = () => editCollection(profiles);
  $('#cBuiltin').onclick = (e) => addBuiltinCollections(profiles, e.currentTarget);

  // Sans image (liste vide, TMDB injoignable) : l'icone reste a la place.
  $('#colList')?.addEventListener('error', (e) => e.target.tagName === 'IMG' && e.target.closest('.col-mini, .col-thumb') && e.target.remove(), true);
  $('#colList')?.addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) return editCollection(profiles, list.find((x) => x.id === ed.dataset.edit));
    const chip = e.target.closest('.chip');
    if (chip) {
      const box = chip.closest('[data-for]');
      chip.classList.toggle('on');
      chip.setAttribute('aria-pressed', chip.classList.contains('on'));
      const chosen = $$('.chip.on', box).map((x) => x.dataset.p);
      const ok = await busy(null, () => api('PUT', `/collections/${encodeURIComponent(box.dataset.for)}/profiles`, { profiles: chosen }), t('Profils mis à jour'));
      if (!ok) chip.classList.toggle('on');
      return;
    }
    const img = e.target.closest('[data-img]');
    if (img) return collectionImage(list.find((x) => x.id === img.dataset.col), img.dataset.img);
    const rm = e.target.closest('[data-rm]');
    if (!rm) return;
    const c = list.find((x) => x.id === rm.dataset.rm);
    if (await confirmDialog(t('Retirer « {name} » ?', { name: c.title }), c.origin.kind === 'manual' ? t("Elle disparaît des profils qui l'utilisent, avec ses dossiers et leurs images. Il faudra la recréer pour la retrouver.") : t("Elle disparaît des profils qui l'utilisent. Rien n'est supprimé chez Nuvio."), t('Retirer'), true)) {
      if (await busy(null, () => api('DELETE', `/collections/${encodeURIComponent(c.id)}`), t('Collection retirée'))) render();
    }
  });
};

/** Appairage par code : on valide le code sur le site Nuvio, la page le detecte toute seule. */
/**
 * Image de la tuile d'une collection (target vide), d'un dossier ("dossier") ou d'un sous-dossier
 * ("dossier:n") : fichier, adresse, ou retour a l'image d'origine (Nuvio ou premier titre).
 */
async function collectionImage(c, target) {
  const refreshImages = () => {
    state.thumbs = Date.now();
    render();
  };
  const h = c.folders.find((f) => f.id === target) || c;
  const name = h.title;
  const custom = h.image;
  const preview = custom || h.nuvioImage || h.autoImage;
  const url = `/collections/${encodeURIComponent(c.id)}/image?target=${encodeURIComponent(target)}`;
  const done = modal({
    title: t('Image de « {name} »', { name }),
    lead: target ? t('Image du dossier dans les apps, pour tous les profils. Format conseillé : paysage 16:9. PNG, JPEG, WebP ou GIF, 3 Mo max.') : t('Tuile de la collection dans « Mes médias », pour tous les profils (un profil peut toujours choisir la sienne). Format conseillé : paysage 16:9. PNG, JPEG, WebP ou GIF, 3 Mo max.'),
    okLabel: t("Enregistrer l'adresse"),
    body: `<div class="stack">
      ${preview ? `<img src="${esc(preview)}" alt="" style="width:100%;aspect-ratio:16/9;border-radius:10px;object-fit:cover;background:var(--input)">` : ''}
      <p class="small muted" style="margin:0">${t("Sans image (choisie ou venue de Nuvio), Stremfin la génère avec les jaquettes et le nom.")}</p>
      <div class="row"><button type="button" class="btn primary" id="cImgGen">${icon('refresh')}${t("Générer l'image")}</button>
        <button type="button" class="btn" id="cImgUpload">${icon('camera')}${t('Envoyer une image')}</button>
        ${custom ? `<button type="button" class="btn ghost" id="cImgAuto">${t("Revenir à l'image d'origine")}</button>` : ''}</div>
      <input type="file" id="cImgFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
      <div class="field"><label>${t("Ou adresse d'une image")}</label><input name="url" type="url" placeholder="https://…/image.jpg" value="${esc(custom && /^https?:/.test(custom) ? custom : '')}"></div>
    </div>`,
    onOk: async (f) => {
      if (!f.url.value.trim()) throw new Error(t('Indique une adresse, ou envoie une image'));
      return api('PUT', url, { url: f.url.value.trim() });
    }
  });
  const close = () => $('.backdrop [data-close]')?.click();
  $('#cImgGen').onclick = async (e) => {
    const gen = `/collections/${encodeURIComponent(c.id)}/image/generate?target=${encodeURIComponent(target)}`;
    if (await busy(e.currentTarget, () => api('POST', gen), t('Image générée'))) {
      close();
      refreshImages();
    }
  };
  $('#cImgUpload').onclick = () => $('#cImgFile').click();
  $('#cImgFile').onchange = async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return toast(t('Image trop lourde (3 Mo max.)'), true);
    if (await busy($('#cImgUpload'), () => api('PUT', url, file), t('Image enregistrée'))) {
      close();
      refreshImages();
    }
  };
  if ($('#cImgAuto')) $('#cImgAuto').onclick = async () => {
    if (await busy($('#cImgAuto'), () => api('DELETE', url), t("Image d'origine"))) {
      close();
      refreshImages();
    }
  };
  if (await done) {
    toast(t('Image enregistrée'));
    refreshImages();
  }
}

/** Appairage d'un compte Nuvio par code (base : route de l'appairage, ex. compte d'un profil). */
async function pairNuvio(base) {
  const p = await busy(null, () => api('POST', base));
  if (!p) return;
  let connected = false;
  const check = async () => {
    const r = await api('POST', `${base}/${encodeURIComponent(p.id)}`);
    if (r.status === 'connected') connected = true;
    return connected;
  };
  const closed = modal({
    title: t('Associer un compte Nuvio'),
    lead: t("Ouvre le site Nuvio, connecte-toi et valide l'association. Cette fenêtre se ferme toute seule."),
    okLabel: t("J'ai validé le code"),
    body: `<div class="stack" style="text-align:center;align-items:center">
      <a class="btn primary" href="${esc(p.webUrl)}" target="_blank" rel="noopener noreferrer">${icon('link')}${t('Ouvrir le site Nuvio')}</a>
      <div class="small faint">${t('Code de connexion')}<div class="pair-code">${esc(p.code)}</div></div>
      <p class="small faint">${t('En attente de ta validation…')}</p></div>`,
    onOk: async () => {
      if (await check()) return true;
      throw new Error(t('Code pas encore validé sur Nuvio'));
    }
  });
  const timer = setInterval(async () => {
    try {
      if (await check()) $('.modal [data-close]')?.click();
    } catch (e) {
      clearInterval(timer);
      toast(e.message, true);
    }
  }, 3000);
  await closed;
  clearInterval(timer);
  if (connected) {
    toast(t('Compte Nuvio associé'));
    render();
  }
}

/** Ajout de collections : un .json (fichier ou adresse) et les addons qu'il cite, puis les profils. */
// Nature d'un simple numero TMDB (une adresse la donne deja).
const TMDB_KINDS = { LIST: 'Liste', COLLECTION: 'Saga', COMPANY: 'Studio', NETWORK: 'Chaîne ou plateforme', KEYWORD: 'Mot-clé', GENRE: 'Genre', PERSON: 'Personne' };

/**
 * Creation (c absent) ou modification d'une collection faite de listes TMDB. base : route des
 * collections d'un profil (voir wizard.js) ; la reponse est alors renvoyee, sans choix des profils.
 */
async function editCollection(profiles, c = null, base = '') {
  const model = {
    title: c?.title || '',
    folders: (c?.folders || []).map((f) => ({ id: f.id, title: f.title, lists: f.sources.map((s) => ({ from: `${f.id}:${s.index}`, title: s.title || s.label, type: s.type })) }))
  };
  if (!model.folders.length) model.folders.push({ title: '', lists: [] });
  const listRow = (f, l, j) => `<div class="item col-list" data-key="${j}">${handleBtn(f.lists.length < 2)}
      <input class="grow" data-list="${j}" value="${esc(l.title)}" maxlength="120" aria-label="${esc(t('Nom de la liste'))}">
      <span class="small faint">${esc(typeLabel(l.type))}${l.total ? ` · ${esc(t('{n} titres', { n: Number(l.total).toLocaleString() }))}` : ''}</span>
      <button type="button" class="btn ghost icon-only sm" data-act="rmList" data-j="${j}" title="${esc(t('Retirer'))}" aria-label="${esc(t('Retirer'))}">${icon('x')}</button></div>`;
  const folder = (f, i) => `<div class="col-folder col-edit" data-i="${i}">
      <div class="row"><input class="grow" data-folder value="${esc(f.title)}" maxlength="80" placeholder="${esc(t('Nom du dossier (Marvel, Studio Ghibli…)'))}" aria-label="${esc(t('Nom du dossier'))}">
        <button type="button" class="btn ghost icon-only sm" data-act="up" title="${esc(t('Monter'))}" aria-label="${esc(t('Monter'))}" ${i ? '' : 'disabled'}>${icon('up')}</button>
        <button type="button" class="btn ghost icon-only sm" data-act="down" title="${esc(t('Descendre'))}" aria-label="${esc(t('Descendre'))}" ${i < model.folders.length - 1 ? '' : 'disabled'}>${icon('down')}</button>
        <button type="button" class="btn ghost icon-only sm" data-act="rmFolder" title="${esc(t('Retirer le dossier'))}" aria-label="${esc(t('Retirer le dossier'))}" ${model.folders.length > 1 ? '' : 'disabled'}>${icon('trash')}</button></div>
      <div class="list col-lists">${f.lists.map((l, j) => listRow(f, l, j)).join('')}</div>
      <div class="row col-add"><input class="grow" data-link placeholder="${esc(t('Adresse TMDB ou numéro'))}" aria-label="${esc(t('Adresse TMDB ou numéro'))}" spellcheck="false" autocomplete="off">
        <select data-kind hidden aria-label="${esc(t('Ce numéro est'))}">${Object.entries(TMDB_KINDS).map(([k, v]) => `<option value="${k}">${esc(t(v))}</option>`).join('')}</select>
        <button type="button" class="btn sm" data-act="add">${icon('plus')}${t('Ajouter')}</button></div></div>`;
  const done = modal({
    title: c ? t('Modifier « {name} »', { name: c.title }) : t('Créer une collection'),
    lead: t('Une collection contient des dossiers, et chaque dossier une ou plusieurs listes TMDB. Colle l’adresse d’une page de themoviedb.org : liste, saga, studio, chaîne, mot-clé, genre, personne, ou recherche avec ses filtres. Un numéro seul marche aussi.'),
    okLabel: c ? t('Enregistrer') : t('Créer'),
    wide: true,
    sticky: true,
    body: `<div class="stack">
      <div class="field"><label>${t('Nom de la collection')}</label><input name="title" value="${esc(model.title)}" maxlength="80" placeholder="${esc(t('Mes univers'))}"></div>
      <div class="field"><label>${t('Dossiers')}</label><div id="edFolders"></div></div>
      <div class="row"><button type="button" class="btn" id="edAdd">${icon('plus')}${t('Ajouter un dossier')}</button></div>
      ${c || base ? '' : `<div class="field"><label>${t('Visibles pour')}</label><div class="chips" id="colFor">${profiles.map((p) => `<button type="button" class="chip on" data-p="${esc(p.id)}" aria-pressed="true">${esc(p.name)}</button>`).join('')}</div></div>`}
    </div>`,
    onOk: async (form) => {
      model.title = form.title.value.trim();
      if (!model.title) throw new Error(t('Donne un nom à la collection'));
      if (model.folders.some((f) => !f.title.trim())) throw new Error(t('Donne un nom à chaque dossier'));
      if ($$('[data-link]', form).some((x) => x.value.trim())) throw new Error(t('Une adresse n’est pas encore ajoutée : clique sur « Ajouter », ou efface-la'));
      const body = { title: model.title, folders: model.folders.map((f) => ({ id: f.id, title: f.title, lists: f.lists.map((l) => ({ from: l.from, source: l.source, title: l.title })) })) };
      if (c) return api('PUT', `${base || '/collections'}/${encodeURIComponent(c.id)}`, body);
      if (base) return api('POST', base, body);
      return api('POST', '/collections', { ...body, profiles: $$('#colFor .chip.on', form).map((x) => x.dataset.p) });
    }
  });
  const box = $('#edFolders');
  const draw = () => {
    // Adresses en cours de saisie gardees quand la fenetre est redessinee.
    const typed = new Map($$('.col-edit', box).map((el) => [el.folder, [$('[data-link]', el).value, $('[data-kind]', el).value]]));
    box.innerHTML = model.folders.map(folder).join('');
    $$('.col-edit', box).forEach((el, i) => {
      el.folder = model.folders[i];
      const [link, kind] = typed.get(el.folder) || [];
      if (link) $('[data-link]', el).value = link;
      if (kind) $('[data-kind]', el).value = kind;
      $('[data-kind]', el).hidden = !/^\s*\d+\s*$/.test(link || '');
      sortable($('.col-lists', el), (keys) => {
        el.folder.lists = keys.map((k) => el.folder.lists[Number(k)]);
        draw();
      });
    });
  };
  const add = async (el) => {
    const f = el.folder;
    const link = $('[data-link]', el);
    const r = await busy($('[data-act=add]', el), () => api('POST', '/collections/tmdb', { input: link.value, kind: $('[data-kind]', el).value }));
    if (!r || !box.isConnected) return;
    for (const x of r.items) f.lists.push({ source: x.source, title: x.source.title, type: x.type, total: x.total });
    if (!f.title.trim() && r.name) f.title = r.name;
    link.value = '';
    draw();
    $$('[data-link]', box)[model.folders.indexOf(f)]?.focus();
  };
  box.addEventListener('input', (e) => {
    const el = e.target.closest('.col-edit');
    if (e.target.matches('[data-folder]')) el.folder.title = e.target.value;
    else if (e.target.matches('[data-list]')) el.folder.lists[Number(e.target.dataset.list)].title = e.target.value;
    else if (e.target.matches('[data-link]')) $('[data-kind]', el).hidden = !/^\s*\d+\s*$/.test(e.target.value);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
    e.preventDefault();
    if (e.target.matches('[data-link]') && e.target.value.trim()) add(e.target.closest('.col-edit'));
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const el = b.closest('.col-edit');
    const i = model.folders.indexOf(el.folder);
    const act = b.dataset.act;
    if (act === 'add') return add(el);
    if (act === 'rmList') el.folder.lists.splice(Number(b.dataset.j), 1);
    if (act === 'rmFolder') model.folders.splice(i, 1);
    if (act === 'up' || act === 'down') {
      const to = i + (act === 'up' ? -1 : 1);
      model.folders.splice(i, 1);
      model.folders.splice(to, 0, el.folder);
    }
    draw();
  });
  box.addEventListener('error', (e) => e.target.tagName === 'IMG' && e.target.remove(), true);
  $('#edAdd').onclick = () => {
    model.folders.push({ title: '', lists: [] });
    draw();
    $$('[data-folder]', box).at(-1).focus();
  };
  if ($('#colFor')) $('#colFor').onclick = (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    chip.classList.toggle('on');
    chip.setAttribute('aria-pressed', chip.classList.contains('on'));
  };
  draw();
  const saved = await done;
  if (saved) {
    toast(c ? t('Collection modifiée') : t('Collection créée'));
    if (!base) render();
  }
  return saved;
}

/** Collections fournies avec Stremfin (listes TMDB) : choix des collections et des profils. */
async function addBuiltinCollections(profiles, button) {
  const r = await busy(button, () => api('POST', '/collections/preview', { builtin: true }));
  if (!r) return;
  const done = modal({
    title: t('Collections Stremfin'),
    lead: t('Collections toutes prêtes, remplies par TMDB : aucun addon à installer. Les plateformes suivent le catalogue des États-Unis. Si tu as déjà la même collection venue d’Xperience, elle est remplacée sur place : images choisies, profils et ordre sont gardés.'),
    okLabel: t('Ajouter'),
    wide: true,
    body: `<div class="stack">
      <div class="list col-pick" id="colPick">${r.collections
        .map((c) => `<label class="item"><input type="checkbox" value="${esc(c.rawId)}" ${c.builtin ? '' : 'checked'}>
          <div class="col-thumb">${c.backdrop ? `<img src="${esc(c.backdrop)}" alt="" loading="lazy">` : icon('layers')}</div>
          <div class="body"><div class="title">${esc(c.title)}${c.builtin ? `<span class="badge ok">${t('Déjà ajoutée')}</span>` : c.imported ? `<span class="badge warn">${t('Sera remplacée')}</span>` : ''}</div>
          <div class="meta">${t('{n} dossier(s)', { n: c.folders })} · ${t('{n} source(s)', { n: c.sources })}</div></div></label>`)
        .join('')}</div>
      <div class="field"><label>${t('Visibles pour')}</label><div class="chips" id="colFor">${profiles.map((p) => `<button type="button" class="chip on" data-p="${esc(p.id)}" aria-pressed="true">${esc(p.name)}</button>`).join('')}</div>
        <span class="help">${t('Profils Stremfin qui voient ces collections (modifiable ensuite).')}</span></div>
    </div>`,
    onOk: async (form) => {
      const ids = $$('#colPick input:checked', form).map((x) => x.value);
      if (!ids.length) throw new Error(t('Choisis au moins une collection'));
      return api('POST', '/collections/import', { builtin: true, ids, profiles: $$('#colFor .chip.on', form).map((x) => x.dataset.p) });
    }
  });
  $('#colFor').onclick = (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    chip.classList.toggle('on');
    chip.setAttribute('aria-pressed', chip.classList.contains('on'));
  };
  const res = await done;
  if (res) {
    toast(t('{n} collection(s) ajoutée(s)', { n: res.added }));
    render();
  }
}

async function addCollections(profiles) {
  let mode = 'file';
  let json = null; // contenu du fichier choisi
  const input = (form) => (mode === 'url' ? { jsonUrl: form.jsonUrl.value.trim(), addonUrls: form.addons.value } : { json, addonUrls: form.addons.value });
  const done = modal({
    title: t('Ajouter des collections'),
    lead: t('Un fichier .json de collections Nuvio (exporté de Nuvio ou d’Xperience, même format) et l’adresse des addons qu’il utilise. Une collection déjà ajoutée est simplement mise à jour.'),
    okLabel: t('Ajouter'),
    wide: true,
    body: `<div class="stack">
      <div class="field"><label>${t('Adresses des addons')}</label><textarea name="addons" rows="2" spellcheck="false" placeholder="https://…/manifest.json"></textarea>
        <span class="help">${t('Une par ligne. Les addons déjà connus (collections déjà ajoutées, addons des profils) sont retrouvés tout seuls.')}</span></div>
      <div class="field"><label>${t('Fichier .json de collections Nuvio')}</label>
        <div class="segmented" id="jsonMode"><button type="button" data-m="file" class="on">${t('Fichier')}</button><button type="button" data-m="url">${t('Adresse')}</button></div>
        <div class="row" id="jsonFileBox" style="margin-top:8px"><button type="button" class="btn" id="jsonPick">${icon('upload')}${t('Choisir un fichier')}</button><span class="small faint" id="jsonName">${t('Aucun fichier')}</span>
          <input type="file" id="jsonFile" accept=".json,application/json" hidden></div>
        <div id="jsonUrlBox" style="margin-top:8px" hidden><input name="jsonUrl" type="url" placeholder="https://…/collections.json"><span class="help">${t('Relue toutes les 6 h : les collections suivent les changements du fichier.')}</span></div></div>
      <div class="row"><button type="button" class="btn" id="jsonRead">${icon('eye')}${t('Lire les collections')}</button></div>
      <div id="colWarn"></div>
      <div class="list col-pick" id="colPick"></div>
      <div class="field"><label>${t('Visibles pour')}</label><div class="chips" id="colFor">${profiles.map((p) => `<button type="button" class="chip on" data-p="${esc(p.id)}" aria-pressed="true">${esc(p.name)}</button>`).join('')}</div>
        <span class="help">${t('Profils Stremfin qui voient ces collections (modifiable ensuite).')}</span></div>
    </div>`,
    onOk: async (form) => {
      const ids = $$('#colPick input:checked', form).map((x) => x.value);
      if (!ids.length) throw new Error(t('Lis le fichier, puis choisis des collections'));
      return api('POST', '/collections/import', { ...input(form), ids, profiles: $$('#colFor .chip.on', form).map((x) => x.dataset.p) });
    }
  });
  const form = $('.modal');
  $('#colFor').onclick = (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    chip.classList.toggle('on');
    chip.setAttribute('aria-pressed', chip.classList.contains('on'));
  };
  $('#jsonMode').onclick = (e) => {
    const b = e.target.closest('[data-m]');
    if (!b) return;
    mode = b.dataset.m;
    $$('#jsonMode button').forEach((x) => x.classList.toggle('on', x === b));
    $('#jsonFileBox').hidden = mode !== 'file';
    $('#jsonUrlBox').hidden = mode !== 'url';
  };
  // Apercu : collections du fichier (cochees), addons trouves ou manquants.
  const read = async () => {
    const r = await busy($('#jsonRead'), () => api('POST', '/collections/preview', input(form)));
    if (!r || !form.isConnected) return;
    const warn = [];
    if (r.addons.length) warn.push(`<p class="small faint">${t('Addons trouvés : {names}.', { names: esc(r.addons.join(', ')) })}</p>`);
    if (r.missing.length) warn.push(`<p class="small" style="color:var(--warn)">${t('Addon introuvable : {ids}. Ajoute son adresse ci-dessus, sinon ses catalogues resteront vides.', { ids: esc(r.missing.join(', ')) })}</p>`);
    for (const e of r.errors) warn.push(`<p class="small" style="color:var(--bad)">${esc(t(e))}</p>`);
    $('#colWarn').innerHTML = warn.join('');
    $('#colPick').innerHTML = r.collections
      .map((c) => `<label class="item"><input type="checkbox" value="${esc(c.rawId)}" checked>
        <div class="col-thumb">${c.backdrop ? `<img src="${esc(c.backdrop)}" alt="" loading="lazy">` : icon('layers')}</div>
        <div class="body"><div class="title">${esc(c.title)}${c.imported ? `<span class="badge ok">${t('Déjà ajoutée')}</span>` : ''}</div>
        <div class="meta">${t('{n} dossier(s)', { n: c.folders })} · ${t('{n} source(s)', { n: c.sources })}</div></div></label>`)
      .join('');
  };
  $('#jsonRead').onclick = read;
  $('#jsonPick').onclick = () => $('#jsonFile').click();
  $('#jsonFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return toast(t('Fichier trop lourd (8 Mo max.)'), true);
    json = await file.text();
    $('#jsonName').textContent = file.name;
    read();
  };
  const r = await done;
  if (r) {
    toast(t('{n} collection(s) ajoutée(s)', { n: r.added }));
    render();
  }
}

// ---- Maintenance -----------------------------------------------------------------------------------

PAGES.maintenance = async (main) => {
  const o = await api('GET', '/overview');
  main.innerHTML = `${head(t('Maintenance'), t('Actions sans risque pour les données des profils.'))}
    <div class="grid grid-3">
      <div class="card stack"><h2>${t('Vider le cache')}</h2><p class="muted">${t('{n} entrées (catalogues, fiches, sources, TMDB, intros). Elles seront rechargées au besoin. La progression et les réglages ne sont pas touchés.', { n: num(o.cacheEntries) })}</p>
        <div class="row end"><button class="btn" id="mClear">${icon('trash')}${t('Vider')}</button></div></div>
      <div class="card stack"><h2>${t('Recharger les addons')}</h2><p class="muted">${t('Relit le manifest de chaque addon de chaque profil (nouveaux catalogues, nouvelle version).')}</p>
        <div class="row end"><button class="btn" id="mAddons">${icon('refresh')}${t('Recharger')}</button></div></div>
      <div class="card stack"><h2>${t('Réindexer TMDB')}</h2><p class="muted">${t('Recharge les genres et reconstruit la liste des sagas.')}</p>
        <div class="row end"><button class="btn" id="mTmdb" ${o.tmdb ? '' : 'disabled'}>${icon('refresh')}${t('Réindexer')}</button></div></div>
    </div>
    ${o.brokenAddons.length ? `<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>${t('Addons injoignables')}</h2><p>${t('Leur manifest ne répond pas.')}</p></div></div>
      ${o.brokenAddons.map((b) => `<div class="recent"><span class="badge bad">${esc(b.profile)}</span><code class="grow" style="overflow:hidden;text-overflow:ellipsis">${esc(b.url.replace(/^(https?:\/\/[^/]+).*/, '$1/…'))}</code></div>`).join('')}</div>` : ''}`;
  $('#mClear').onclick = async (e) => (await busy(e.currentTarget, () => api('POST', '/maintenance/clear-cache'), t('Cache vidé'))) && render();
  $('#mAddons').onclick = async (e) => {
    const r = await busy(e.currentTarget, () => api('POST', '/maintenance/refresh-addons'));
    if (r) {
      toast(r.broken ? t('{n} addon(s) injoignable(s)', { n: r.broken }) : t('Tous les addons ont répondu'), !!r.broken);
      render();
    }
  };
  $('#mTmdb').onclick = (e) => busy(e.currentTarget, () => api('POST', '/maintenance/reindex-tmdb'), t('Réindexation lancée'));
};

// ---- Sauvegardes ------------------------------------------------------------------------------------

const BACKUP_KIND = { auto: 'Automatique', manual: 'Manuelle', upload: 'Envoyée' };

PAGES.backups = async (main) => {
  const data = await api('GET', '/backups');
  const s = data.settings;
  main.innerHTML = `${head(t('Sauvegardes'), t("Base de données, réglages, avatars et images des tuiles. Le cache n'est pas sauvegardé : il se reconstruit tout seul."),
    `<button class="btn" id="bUpload">${icon('upload')}${t('Envoyer une sauvegarde')}</button><button class="btn primary" id="bNow">${icon('archive')}${t('Sauvegarder maintenant')}</button>`)}
    <input type="file" id="bFile" accept=".gz,.tar.gz,application/gzip" hidden>
    <div class="grid backups-grid">
      <form class="card" id="bSet">
        <div class="card-head"><div><h2>${t('Sauvegarde automatique')}</h2><p>${t('Une par jour, gardée le nombre de jours choisi. Les sauvegardes manuelles et envoyées sont gardées jusqu\'à leur suppression.')}</p></div></div>
        <div class="setting"><div class="text"><b>${t('Activée')}</b></div><div class="control">${toggle('name="enabled"', s.backupEnabled)}</div></div>
        <div class="setting"><div class="text"><b>${t('Heure')}</b><span>${t('Heure du serveur.')}</span></div>
          <div class="control"><select name="hour" style="width:auto">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === s.backupHour ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}</select></div></div>
        <div class="setting"><div class="text"><b>${t('Garder')}</b></div>
          <div class="control"><div class="row"><input name="keep" type="number" min="1" max="365" value="${s.backupRetention}" style="width:80px"><span class="muted">${t('jours')}</span></div></div></div>
        <div class="row end" style="margin-top:8px"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
      </form>
      <div class="card">
        <div class="card-head"><div><h2>${t('Sauvegardes disponibles')}</h2><p>${t('Dans le dossier data/backups du serveur.')}</p></div></div>
        ${data.backups.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>${t('Date')}</th><th>${t('Type')}</th><th>${t('Taille')}</th><th></th></tr></thead><tbody>
          ${data.backups.map((b) => `<tr><td class="nowrap"><b>${esc(fmtDate(b.createdAt))}</b><div class="small faint">${ago(b.createdAt)}</div></td>
            <td><span class="badge ${b.kind === 'auto' ? '' : 'accent'}">${t(BACKUP_KIND[b.kind] || b.kind)}</span></td>
            <td class="nowrap">${fmtSize(b.size)}</td>
            <td class="actions"><a class="btn ghost icon-only" href="/stremfin/api/backups/${encodeURIComponent(b.name)}/download" download title="${esc(t('Télécharger'))}" aria-label="${esc(t('Télécharger'))}">${icon('download')}</a>
              <button class="btn sm" data-restore="${esc(b.name)}">${icon('restore')}${t('Restaurer')}</button>
              <button class="btn ghost icon-only" data-del="${esc(b.name)}" title="${esc(t('Supprimer'))}" aria-label="${esc(t('Supprimer'))}">${icon('trash')}</button></td></tr>`).join('')}
          </tbody></table></div>`
          : `<div class="empty">${icon('archive')}<p>${t('Aucune sauvegarde pour l\'instant.')}</p></div>`}
      </div>
    </div>`;

  $('#bNow').onclick = async (e) => (await busy(e.currentTarget, () => api('POST', '/backups'), t('Sauvegarde créée'))) && render();
  $('#bUpload').onclick = () => $('#bFile').click();
  $('#bFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (await busy($('#bUpload'), () => api('PUT', '/backups/upload', file), t('Sauvegarde ajoutée à la liste'))) render();
  };
  $('#bSet').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const keep = Number(f.keep.value);
    if (!(keep >= 1 && keep <= 365)) return toast(t('Entre 1 et 365 jours'), true);
    if (await saveSettings($('button[type=submit]', f), { backupEnabled: f.enabled.checked, backupHour: Number(f.hour.value), backupRetention: keep })) render();
  };
  main.querySelector('.table')?.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    if (del) {
      const b = data.backups.find((x) => x.name === del.dataset.del);
      if (await confirmDialog(t('Supprimer cette sauvegarde ?'), esc(fmtDate(b.createdAt)), t('Supprimer'), true)) {
        if (await busy(null, () => api('DELETE', `/backups/${encodeURIComponent(b.name)}`), t('Sauvegarde supprimée'))) render();
      }
      return;
    }
    const rest = e.target.closest('[data-restore]');
    if (!rest) return;
    const b = data.backups.find((x) => x.name === rest.dataset.restore);
    const ok = await confirmDialog(
      t('Restaurer la sauvegarde du {date} ?', { date: fmtDate(b.createdAt) }),
      t('Profils, réglages, progression, avatars et images reviennent à cette date. Les données actuelles sont gardées dans data/backups. Le serveur redémarre : sous Docker, il revient seul en quelques secondes. Reconnecte-toi ensuite.'),
      t('Restaurer'),
      true
    );
    if (!ok || !(await busy(rest, () => api('POST', `/backups/${encodeURIComponent(b.name)}/restore`)))) return;
    restartWait();
  });
};

/** Attend le redemarrage du serveur apres une restauration, puis recharge la page. */
function restartWait() {
  const bd = document.createElement('div');
  bd.className = 'backdrop';
  bd.innerHTML = `<div class="modal" style="text-align:center"><h2>${t('Redémarrage du serveur…')}</h2><p class="lead">${t('La page se rechargera dès que le serveur répondra.')}</p><span class="spinner" style="display:inline-block;width:28px;height:28px;border:3px solid var(--accent);border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite"></span></div>`;
  document.body.appendChild(bd);
  const started = Date.now();
  const poll = async () => {
    try {
      // Le serveur redemarre : on attend qu'il ait coupe (2 s) puis qu'il reponde.
      if (Date.now() - started > 2000 && (await fetch('/System/Info/Public', { cache: 'no-store' })).ok) return location.reload();
    } catch {}
    setTimeout(poll, 1500);
  };
  setTimeout(poll, 1500);
}

// ---- Securite ---------------------------------------------------------------------------------------

PAGES.security = async (main) => {
  const sessions = await api('GET', '/auth/sessions');
  main.innerHTML = `${head(t('Sécurité'), t('Compte administrateur et sessions ouvertes sur cette interface.'))}
    <div class="grid grid-2">
      <form class="card stack" id="acc">
        <h2>${t('Compte administrateur')}</h2>
        <div class="field"><label>${t("Nom d'utilisateur")}</label><input name="username" type="text" autocomplete="username" value="${esc(state.username)}" required></div>
        <div class="field"><label>${t('Nouveau mot de passe')} <span class="faint">${t('(laisser vide pour ne pas changer)')}</span></label><input name="pw" type="password" autocomplete="new-password"></div>
        <div class="field"><label>${t('Confirmer le nouveau mot de passe')}</label><input name="pw2" type="password" autocomplete="new-password"></div>
        <div class="field"><label>${t('Mot de passe actuel')}</label><input name="current" type="password" autocomplete="current-password" required><span class="help">${t('Obligatoire pour toute modification. Un nouveau mot de passe ferme les autres sessions.')}</span></div>
        <div class="row end"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
      </form>
      <div class="card">
        <div class="card-head"><div><h2>${t('Sessions admin')}</h2><p>${t('Navigateurs connectés à cette interface.')}</p></div>
          ${sessions.length > 1 ? `<button class="btn sm danger" id="killOthers">${t('Fermer les autres')}</button>` : ''}</div>
        ${sessions.map((s) => `<div class="recent"><div class="grow"><b>${esc((s.userAgent || t('Navigateur')).replace(/^Mozilla\/5\.0 \(([^)]*)\).*$/, '$1').slice(0, 70))}</b>
          <div class="small muted">${esc(s.ip || '?')} · ${t('ouverte {when}', { when: ago(s.created) })}</div></div>${s.current ? `<span class="badge ok">${t('Cette session')}</span>` : ''}</div>`).join('')}
      </div>
    </div>`;
  $('#acc').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.pw.value !== f.pw2.value) return toast(t('Les nouveaux mots de passe ne correspondent pas'), true);
    const r = await busy($('button[type=submit]', f), () => api('PUT', '/auth/account', { username: f.username.value.trim(), currentPassword: f.current.value, newPassword: f.pw.value || undefined }), t('Compte mis à jour'));
    if (r) {
      state.username = r.username;
      $('.sidebar-foot .who b').textContent = r.username;
      render();
    }
  };
  if ($('#killOthers')) $('#killOthers').onclick = async (e) => (await busy(e.currentTarget, () => api('DELETE', '/auth/sessions/others'), t('Autres sessions fermées'))) && render();
};

boot();
