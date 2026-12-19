'use strict';
// Page /invite/<jeton> : la personne invitee cree son profil Stremfin (apps Jellyfin, Emby et Plex),
// puis lie son compte Plex si les apps Plex sont actives (code PIN valide sur plex.tv : son compte
// rejoint le foyer Plex du serveur).
// Textes : t('texte francais') (voir /stremfin/ui/prefs.js).

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const token = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');
const CHECK = '<div class="check"><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></div>';

async function api(method, path, body) {
  const r = await fetch('/stremfin/api' + path, {
    method,
    credentials: 'same-origin',
    headers: { 'X-Stremfin': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await r.json(); } catch {}
  if (!r.ok) throw new Error(data?.error ? t(data.error) : t('Erreur {n}', { n: r.status }));
  return data;
}

function setBusy(btn, on) {
  btn.disabled = on;
  btn.dataset.label = btn.dataset.label || btn.textContent;
  btn.innerHTML = on ? '<span class="spinner"></span>' + esc(btn.dataset.label) : esc(btn.dataset.label);
}

function tools() {
  const light = UI.theme() === 'light';
  const label = light ? t('Passer en mode sombre') : t('Passer en mode clair');
  $('#tools').innerHTML = `${UI.langSelect('lang')}<button type="button" class="btn ghost sm" id="theme" title="${esc(label)}" aria-label="${esc(label)}">${light ? '☾' : '☀'}</button>`;
  UI.bindLang($('#lang'));
  $('#theme').onclick = () => {
    UI.toggleTheme();
    tools();
  };
}

const steps = (n, total) => `<div class="steps">${Array.from({ length: total }, (_, i) => `<span class="${i < n ? 'on' : ''}"></span>`).join('')}</div>`;

let info = null;

async function start() {
  await UI.ready;
  document.title = t('Stremfin · Invitation');
  tools();
  try {
    info = await api('GET', `/auth/invite/${encodeURIComponent(token)}`);
  } catch (e) {
    $('#view').innerHTML = `<div class="stack"><h1>${t('Invitation')}</h1><p class="lead">${esc(e.message)}</p>
      <p class="small muted">${t('Demande un nouveau lien à la personne qui t’a invité.')}</p></div>`;
    return;
  }
  profileView();
}

function profileView() {
  const total = info.plex ? 3 : 2;
  $('#view').innerHTML = `<form class="stack" id="f" novalidate>
    ${steps(1, total)}
    <h1>${t('Bienvenue sur {name}', { name: esc(info.serverName) })}</h1>
    <p class="lead">${t('Tu as été invité. Choisis ton nom d’utilisateur et ton mot de passe : ils servent dans les apps Jellyfin et Emby, et pour ton espace Stremfin.')}</p>
    <div class="field"><label for="u">${t("Nom d'utilisateur")}</label><input id="u" type="text" autocomplete="username" maxlength="40" required></div>
    <div class="field"><label for="p">${t('Mot de passe')}</label><input id="p" type="password" autocomplete="new-password" required></div>
    <div class="field"><label for="p2">${t('Confirme le mot de passe')}</label><input id="p2" type="password" autocomplete="new-password" required></div>
    <div class="error" id="err"></div>
    <button class="btn primary" type="submit">${t('Créer mon profil')}</button>
  </form>`;
  $('#u').focus();
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    $('#err').textContent = '';
    if (!$('#u').value.trim()) return ($('#err').textContent = t('Choisis un nom d’utilisateur'));
    if ($('#p').value !== $('#p2').value) return ($('#err').textContent = t('Les deux mots de passe ne correspondent pas'));
    const btn = $('#f button[type=submit]');
    setBusy(btn, true);
    try {
      const r = await api('POST', `/auth/invite/${encodeURIComponent(token)}`, { username: $('#u').value.trim(), password: $('#p').value });
      if (info.plex) plexView(r);
      else doneView(r, false);
    } catch (ex) {
      $('#err').textContent = ex.message;
      setBusy(btn, false);
    }
  };
}

let timer = null;

function plexView(me, linking = null, error = '') {
  clearInterval(timer);
  $('#view').innerHTML = `<div class="stack">
    ${steps(2, 3)}
    <h1>${t('Lie ton compte Plex')}</h1>
    <p class="lead">${t('Connecte-toi à ton compte Plex (gratuit) : ton compte rejoint le foyer Plex du serveur et Stremfin apparaît dans tes apps Plex.')}</p>
    ${linking ? `<p class="small muted">${t('Valide sur la page plex.tv qui vient de s’ouvrir. Cette page continue toute seule.')}</p>
      <a class="btn" href="${esc(linking.url)}" target="_blank" rel="noopener">${t('Ouvrir plex.tv')}</a>` : ''}
    <div class="error" id="err">${esc(error)}</div>
    <button class="btn primary" type="button" id="link">${linking ? t('Recommencer') : t('Lier mon compte Plex')}</button>
    <button class="btn ghost" type="button" id="skip">${t('Plus tard')}</button>
  </div>`;
  $('#skip').onclick = () => doneView(me, false);
  $('#link').onclick = async () => {
    const w = window.open('about:blank', '_blank');
    const btn = $('#link');
    setBusy(btn, true);
    try {
      const r = await api('POST', `/profiles/${me.profileId}/plex/link`);
      if (w) w.location.href = r.url;
      plexView(me, r);
      poll(me);
    } catch (ex) {
      w?.close();
      $('#err').textContent = ex.message;
      setBusy(btn, false);
    }
  };
}

function poll(me) {
  clearInterval(timer);
  timer = setInterval(async () => {
    let r;
    try {
      r = await api('GET', `/profiles/${me.profileId}/plex/link`);
    } catch (e) {
      clearInterval(timer);
      return plexView(me, null, e.message);
    }
    if (r.state === 'waiting') return;
    clearInterval(timer);
    if (r.state === 'linked') return doneView(me, true, r.warning);
    plexView(me, null, r.state === 'error' ? t(r.error) : t('Le code a expiré, recommence'));
  }, 2000);
}

function doneView(me, plex, warning) {
  const total = info.plex ? 3 : 2;
  const address = esc((info.address || location.origin).replace(/\/+$/, ''));
  const jelly = t('Apps Jellyfin et Emby : ajoute le serveur {address}, puis connecte-toi avec ton nom et ton mot de passe.', { address: `<code>${address}</code>` });
  const plexMsg = plex
    ? warning
      ? t('Apps Plex : ton compte Plex est lié. Accepte encore l’invitation au foyer Plex reçue par e-mail ou dans l’app Plex.')
      : t('Apps Plex : connecte-toi avec ton compte Plex, Stremfin apparaît dans tes serveurs.')
    : info.plex
      ? t('Apps Plex : tu pourras lier ton compte Plex plus tard, dans ton espace Stremfin (onglet Connexion).')
      : '';
  const msg = `<p class="lead">${jelly}</p>${plexMsg ? `<p class="lead">${plexMsg}</p>` : ''}`;
  $('#view').innerHTML = `<div class="done stack">
    ${steps(total, total)}
    ${CHECK}
    <h1>${t('C’est prêt, {name} !', { name: esc(me.name) })}</h1>
    ${msg}
    <a class="btn primary" href="/stremfin/">${t('Ouvrir mon espace Stremfin')}</a>
  </div>`;
}

start();
