'use strict';
// Alkodiques : option du serveur, connexion a StreamFusion Reborn et a AllDebrid, etat du catalogue.
// esc, $, api, busy, icon, toggle, head, ago, num, t, PAGES, confirmDialog : app.js.
(() => {
const AD_KEYS = 'https://alldebrid.com/apikeys';
const MODES = [
  ['', 'Automatique (proxy externe s’il est réglé)'],
  ['proxy', 'Proxy externe'],
  ['direct', 'Proxy interne (IP du serveur)'],
  ['none', 'Sans proxy (lu à la source par l’app)']
];

let timer = null;
const link = (url, label) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
const modeName = (m) => t((MODES.find(([v]) => v === m) || MODES[0])[1]);

function statusHtml(v) {
  const s = v.sync;
  const badge = !v.enabled
    ? `<span class="badge">${t('Désactivé')}</span>`
    : v.active
      ? `<span class="badge ok">${t('Actif')}</span>`
      : `<span class="badge warn">${t('En préparation')}</span>`;
  const lines = [];
  if (!v.enabled) lines.push(t('Stremfin s’en passe : tes autres sources suffisent.'));
  else if (v.active) lines.push(t('Utilisé à sa place dans l’ordre de recherche (Réglages → Lecture et réseau).'));
  else lines.push(t('Tes addons servent encore, le temps de lire le catalogue.'));
  if (v.counts) lines.push(t('{films} films, {episodes} épisodes de {series} séries ({files} fichiers).', { films: num(v.counts.movies), episodes: num(v.counts.episodes), series: num(v.counts.series), files: num(v.counts.files) }));
  if (v.found?.alko) lines.push(t('Pistes complétées par Stremfin : {n} fichiers.', { n: num(v.found.alko) }));
  if (v.found?.addons) lines.push(t('Fichiers trouvés par les addons et gardés : {n}.', { n: num(v.found.addons) }));
  if (v.enabled && s.running && s.full) lines.push(t('Lecture du catalogue en cours : {n} fichiers.', { n: num(s.done) }));
  else if (v.enabled && v.syncAt) lines.push(t('Dernière mise à jour : {when}.', { when: ago(v.syncAt) }));
  if (v.enabled && s.error) lines.push(`<span style="color:var(--bad)">${esc(t(s.error))}</span>`);
  return `<div class="text"><b>${t('État')}</b><span>${lines.join('<br>')}</span></div>
    <div class="control"><div class="row">${badge}${v.enabled ? `<button class="btn" type="button" id="alkoSync" ${s.running ? 'disabled' : ''}>${t('Mettre à jour')}</button>` : ''}</div></div>`;
}

function connection(v) {
  return `<form class="card" id="alkoForm">
    <h2>${t('Connexion')}</h2>
    <div class="setting" id="alkoStatus">${statusHtml(v)}</div>
    <div class="setting"><div class="text"><b>${t('Activer Alkodiques')}</b><span>${t('Pour tous les profils. Désactivé, rien ne change : les addons restent la base de Stremfin. Activé, Alkodiques est utilisé à sa place dans l’ordre de recherche (en premier par défaut).')}</span></div>
      <div class="control">${toggle('name="enabled"', v.enabled)}</div></div>
    <div class="setting"><div class="text"><b>${t('Adresse de StreamFusion')}</b><span>${t('Même réseau Docker que Stremfin : {internal}. Sinon, son adresse publique en https.', { internal: '<code>http://stream-fusion:8080</code>' })}</span></div>
      <div class="control wide"><input name="url" type="url" autocomplete="off" spellcheck="false" value="${esc(v.url)}" placeholder="http://stream-fusion:8080"></div></div>
    <div class="setting"><div class="text"><b>${t('Clé de lecture Alkodiques')}</b><span>${t('Dans StreamFusion, page Clés API. Ce n’est ni la clé de ton addon, ni la clé d’administration.')}</span></div>
      <div class="control wide"><input name="key" type="text" autocomplete="off" spellcheck="false" value="${esc(v.key)}"></div></div>
    <div class="setting"><div class="text"><b>${t('Clé API AllDebrid')}</b><span>${t('Elle fournit le lien de la vidéo au lancement. À créer sur {link}.', { link: link(AD_KEYS, 'alldebrid.com/apikeys') })}</span></div>
      <div class="control wide"><input name="debridKey" type="text" autocomplete="off" spellcheck="false" value="${esc(v.debridKey)}"></div></div>
    <div class="setting"><div class="text"><b>${t('Chemin de la vidéo')}</b><span>${t('Avec le proxy externe, la demande de lien à AllDebrid et la vidéo passent toutes les deux par lui.')} <span id="alkoMode"></span></span></div>
      <div class="control"><select name="mode">${MODES.map(([m, l]) => `<option value="${m}" ${v.mode === m ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select></div></div>
    <div id="alkoResult" class="stack" style="gap:6px;margin-top:10px" aria-live="polite"></div>
    <div class="row end" style="margin-top:8px">
      ${v.url || v.key || v.debridKey ? `<button class="btn danger" type="button" id="alkoReset">${t('Retirer la connexion')}</button>` : ''}
      <button class="btn" type="button" id="alkoTest">${t('Tester')}</button>
      <button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
  </form>`;
}

PAGES.alkodiques = async (main) => {
  clearInterval(timer);
  let v = await api('GET', '/alko');

  const poll = () => {
    clearInterval(timer);
    timer = setInterval(async () => {
      if (!document.body.contains($('#alkoStatus'))) return clearInterval(timer);
      const next = await api('GET', '/alko').catch(() => null);
      if (!next || !$('#alkoStatus')) return;
      v = next;
      $('#alkoStatus').innerHTML = statusHtml(v);
      bindSync();
      if (!v.sync.running) clearInterval(timer);
    }, 2000);
  };

  function bindSync() {
    const b = $('#alkoSync');
    if (b) b.onclick = async () => {
      if (await busy(b, () => api('POST', '/alko/sync'))) {
        b.disabled = true;
        poll();
      }
    };
  }

  function draw() {
    main.innerHTML = `${head('Alkodiques', t('Des fichiers AllDebrid déjà vérifiés, fournis par ton StreamFusion Reborn : fiches plus rapides, avec leurs pistes audio et sous-titres.'))}
      <div class="stack" style="gap:16px">${connection(v)}</div>`;
    const f = $('#alkoForm');
    const values = () => ({ enabled: f.enabled.checked, url: f.url.value.trim(), key: f.key.value.trim(), debridKey: f.debridKey.value.trim(), mode: f.mode.value });
    const showMode = () => {
      const chosen = f.mode.value;
      const missing = chosen === 'proxy' && !v.proxyReady;
      $('#alkoMode').innerHTML = missing
        ? `<b style="color:var(--warn)">${t('Aucun proxy externe configuré (Réglages → Lecture et réseau).')}</b>`
        : chosen === '' ? `<b>${t('Actuellement : {mode}.', { mode: esc(modeName(v.autoMode)) })}</b>` : '';
    };
    f.mode.onchange = showMode;
    showMode();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const r = await busy($('button[type=submit]', f), () => api('PUT', '/alko', values()), t('Enregistré'));
      if (!r) return;
      v = r;
      draw();
      if (v.enabled) poll();
    };
    $('#alkoTest').onclick = async () => {
      const out = $('#alkoResult');
      out.innerHTML = '';
      const r = await busy($('#alkoTest'), () => api('POST', '/alko/test', values()));
      if (!r) return;
      out.innerHTML = [['StreamFusion', r.streamfusion], ['AllDebrid', r.debrid]]
        .map(([name, x]) => `<div class="row" style="flex-wrap:nowrap;align-items:flex-start"><span class="badge ${x.ok ? 'ok' : 'bad'}">${icon(x.ok ? 'check' : 'x')}${name}</span><span>${esc(t(x.message))}</span></div>`)
        .join('');
    };
    const reset = $('#alkoReset');
    if (reset) reset.onclick = async () => {
      if (!(await confirmDialog(t('Retirer la connexion ?'), t('L’adresse, les deux clés et la copie du catalogue sont effacées de Stremfin. Rien ne change dans StreamFusion ni chez AllDebrid.'), t('Retirer'), true))) return;
      const r = await busy(reset, () => api('DELETE', '/alko'), t('Connexion retirée'));
      if (!r) return;
      v = r;
      draw();
    };
    bindSync();
  }

  draw();
  if (v.enabled && (v.sync.running || !v.ready)) poll();
};
})();
