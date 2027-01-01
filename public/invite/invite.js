'use strict';
// Page /invite/<jeton> : la personne invitee choisit son nom et son mot de passe, puis continue dans
// la configuration guidee de son espace (/#/setup/me, voir public/admin/wizard.js).
// Textes : t('texte francais') (voir /stremfin/ui/prefs.js).

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const token = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');

async function api(method, path, body) {
  const r = await fetch('/stremfin/api' + path, {
    method,
    credentials: 'same-origin',
    headers: { 'X-Stremfin': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await r.json(); } catch {}
  if (!r.ok) throw Object.assign(new Error(data?.error ? t(data.error) : t('Erreur {n}', { n: r.status })), { status: r.status });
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

let info = null;
const HOME_DELAY = 10; // secondes avant le retour automatique a l'accueil

/**
 * Invitation inutilisable : message et bouton de retour. Lien expire, deja utilise ou revoque (410) :
 * retour automatique a l'accueil. Autre erreur (reseau, trop d'essais) : la page reste, pour reessayer.
 */
function deadView(e) {
  const gone = e.status === 410;
  $('#view').innerHTML = `<div class="stack"><h1>${t('Invitation')}</h1><p class="lead">${esc(e.message)}</p>
    ${gone ? `<p class="small muted" style="text-align:center">${t('Demande un nouveau lien à la personne qui t’a invité.')}</p>` : ''}
    <a class="btn primary" href="/" id="home">${t('Retour à l’accueil')}</a>
    ${gone ? `<div class="countdown"><p id="count"></p><div class="countdown-bar" aria-hidden="true"><span id="countBar"></span></div></div>` : ''}</div>`;
  const home = () => location.replace('/'); // sans garder la page du lien mort dans l'historique
  $('#home').onclick = (ev) => {
    ev.preventDefault();
    home();
  };
  if (!gone) return;
  const end = Date.now() + HOME_DELAY * 1000;
  const tick = () => {
    const left = end - Date.now();
    const n = Math.ceil(left / 1000);
    if (n <= 0) {
      clearInterval(timer);
      return home();
    }
    $('#count').innerHTML = t('Retour automatique dans {n} s', { n: `<b>${n}</b>` });
    $('#countBar').style.width = `${left / HOME_DELAY / 10}%`;
  };
  const timer = setInterval(tick, 250);
  tick();
}

async function start() {
  await UI.ready;
  document.title = t('Stremfin · Invitation');
  tools();
  try {
    info = await api('GET', `/auth/invite/${encodeURIComponent(token)}`);
  } catch (e) {
    return deadView(e);
  }
  profileView();
}

function profileView() {
  $('#view').innerHTML = `<form class="stack" id="f" novalidate>
    <h1>${t('Bienvenue sur {name}', { name: esc(info.serverName) })}</h1>
    <p class="lead">${t('Tu as été invité. Choisis ton nom d’utilisateur et ton mot de passe : ils servent dans les apps Jellyfin et Emby, et pour ton espace Stremfin.')}</p>
    <p class="small muted">${t('Tu règles ensuite ton profil étape par étape : avatar, langues, addons, bibliothèques, chaînes TV…')}</p>
    <div class="field"><label for="u">${t("Nom d'utilisateur")}</label><input id="u" type="text" autocomplete="username" maxlength="40" required></div>
    <div class="field"><label for="p">${t('Mot de passe')}</label><input id="p" type="password" autocomplete="new-password" required><span class="help">${t('8 caractères minimum.')}</span></div>
    <div class="field"><label for="p2">${t('Confirme le mot de passe')}</label><input id="p2" type="password" autocomplete="new-password" required></div>
    <div class="error" id="err"></div>
    <button class="btn primary" type="submit">${t('Créer mon profil et continuer')}</button>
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
      await api('POST', `/auth/invite/${encodeURIComponent(token)}`, { username: $('#u').value.trim(), password: $('#p').value });
      location.replace('/#/setup/me/avatar');
    } catch (ex) {
      if (ex.status === 410) return deadView(ex); // expire ou utilise entre-temps
      $('#err').textContent = ex.message;
      setBusy(btn, false);
    }
  };
}

start();
