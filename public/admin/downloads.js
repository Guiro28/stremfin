'use strict';
// Telechargements : page "Telechargements" de l'admin (fichier APK envoye sur le serveur ou lien,
// code Downloader, profils qui les voient, ordre) et onglet Telechargements de la page d'un profil
// (bouton Telecharger et code Downloader).
// esc, $, $$, api, busy, toast, icon, modal, confirmDialog, head, handleBtn, sortable, t, state,
// PAGES, render, fmtSize, serverAddress : app.js.

async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const i = document.createElement('textarea');
    i.value = text;
    document.body.appendChild(i);
    i.select();
    document.execCommand('copy');
    i.remove();
  }
  toast(msg);
}

/** Adresse complete d'un chemin du serveur (fichier envoye). */
const absUrl = (p) => (/^https?:/.test(p) ? p : `${serverAddress()}${p}`);

/** Adresse du bouton Telecharger : fichier envoye, sinon lien, sinon aftv.news/<code>. */
const dlHref = (d) => (d.file ? absUrl(d.file.url) : d.url || (d.code ? `https://aftv.news/${d.code}` : ''));

const shortUrl = (u) => {
  try {
    const x = new URL(u);
    const path = x.pathname.length > 40 ? `${x.pathname.slice(0, 18)}…${x.pathname.slice(-18)}` : x.pathname;
    return x.host + path;
  } catch {
    return u;
  }
};

/** Envoi du fichier avec la progression (fetch ne la donne pas). */
function uploadDownloadFile(id, file, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `/stremfin/api/downloads/${encodeURIComponent(id)}/file?name=${encodeURIComponent(file.name)}`);
    x.setRequestHeader('X-Stremfin', '1');
    x.setRequestHeader('Content-Type', 'application/octet-stream');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => {
      let data = null;
      try {
        data = JSON.parse(x.responseText);
      } catch {}
      if (x.status >= 200 && x.status < 300) resolve(data);
      else reject(new Error(data?.error ? t(data.error) : t('Erreur {n}', { n: x.status })));
    };
    x.onerror = () => reject(new Error(t('Envoi interrompu')));
    x.send(file);
  });
}

/** Fenetre d'ajout / de modification d'une ressource. */
async function downloadDialog(d, profiles) {
  const cur = d || { name: '', note: '', url: '', code: '', file: null, all: true, profiles: [] };
  const chips = profiles.map((p) => `<button type="button" class="chip ${cur.profiles.includes(p.id) ? 'on' : ''}" data-p="${esc(p.id)}" aria-pressed="${cur.profiles.includes(p.id)}">${esc(p.name)}</button>`).join('');
  const done = modal({
    title: d ? t('Modifier « {name} »', { name: d.name }) : t('Nouvelle ressource'),
    okLabel: d ? t('Enregistrer') : t('Ajouter'),
    body: `<div class="stack">
      <div class="field"><label>${t('Nom')}</label><input name="name" type="text" maxlength="80" value="${esc(cur.name)}" placeholder="${esc(t('Wholphin pour Android TV'))}" required></div>
      <div class="field"><label>${t('Icône Android TV')}</label>
        <div class="row" style="gap:12px;align-items:flex-start">
          <div class="dl-banner" id="dlBannerPreview">${cur.banner ? `<img src="${esc(cur.banner)}" alt="">` : icon('camera')}</div>
          <div class="grow stack" style="gap:6px">
            <input name="banner" type="file" accept="image/png,image/jpeg,image/webp,image/gif">
            ${cur.banner ? `<label class="row small" style="gap:6px;cursor:pointer"><input type="checkbox" name="removeBanner"> ${t('Retirer l’icône')}</label>` : ''}
            <span class="help">${t('Bannière 16:9, comme sur le Play Store pour Android TV : 1280 × 720 px (PNG, JPEG ou WebP, 3 Mo max.).')}</span>
            <span class="help" id="dlBannerWarn" style="color:var(--warn)"></span>
          </div>
        </div></div>
      <div class="field"><label>${t('Fichier')}</label>
        ${cur.file ? `<div class="row dl-current" style="gap:8px;margin-bottom:6px">${icon('download')}<b class="grow" style="word-break:break-all">${esc(cur.file.name)}</b><span class="small muted">${fmtSize(cur.file.size)}</span><label class="row small" style="gap:6px;cursor:pointer"><input type="checkbox" name="removeFile"> ${t('Retirer')}</label></div>` : ''}
        <input name="file" type="file" accept=".apk,.apks,.xapk,.zip,.7z,.rar,.exe,.msi,.dmg,.ipa,application/octet-stream,*/*">
        <span class="help">${cur.file ? t('Choisis un fichier pour remplacer celui-ci.') : t('APK ou autre fichier, envoyé sur le serveur (4 Go max.).')}</span>
        <div class="progress" id="dlProgress" style="display:none"><span style="width:0"></span></div></div>
      <div class="field"><label>${t('Ou lien (facultatif)')}</label><input name="url" type="url" value="${esc(cur.url)}" placeholder="https://…/app.apk"><span class="help">${t('Adresse du fichier ailleurs. Le bouton Télécharger prend le fichier envoyé s’il y en a un, sinon ce lien.')}</span></div>
      <div class="field"><label>${t('Code Downloader (facultatif)')}</label><input name="code" type="text" inputmode="numeric" maxlength="12" value="${esc(cur.code)}" placeholder="12345" style="font-family:var(--mono)"><span class="help">${t('Le code à taper dans l’app Downloader (AFTVnews) sur la TV. Tu le crées sur aftv.news avec l’adresse du fichier (copie-la depuis la liste après l’envoi).')}</span></div>
      <div class="field"><label>${t('Note (facultatif)')}</label><textarea name="note" rows="2" maxlength="300" placeholder="${esc(t('Version, conseils d’installation…'))}">${esc(cur.note)}</textarea></div>
      <div class="field"><label class="row" style="gap:8px;cursor:pointer"><input type="checkbox" name="all" ${cur.all ? 'checked' : ''}> ${t('Tous les profils (y compris ceux créés plus tard)')}</label>
        <div class="chips" id="dlProfiles" style="margin-top:8px">${chips || `<span class="small muted">${t('Aucun profil.')}</span>`}</div></div>
    </div>`,
    onOk: async (f) => {
      const file = f.file.files[0] || null;
      const body = {
        name: f.name.value,
        note: f.note.value,
        url: f.url.value,
        code: f.code.value,
        all: f.all.checked,
        profiles: $$('#dlProfiles .chip.on', f).map((x) => x.dataset.p),
        withFile: !!file,
        removeFile: !!(f.removeFile?.checked && !file)
      };
      if (!body.all && !body.profiles.length) {
        toast(t('Choisis au moins un profil, ou « Tous les profils »'), true);
        return false;
      }
      const banner = f.banner.files[0] || null;
      body.removeBanner = !!(f.removeBanner?.checked && !banner);
      let saved = d ? await api('PUT', `/downloads/${d.id}`, body) : await api('POST', '/downloads', body);
      if (!d) d = saved;
      if (banner) saved = await api('PUT', `/downloads/${saved.id}/banner`, banner);
      if (file) {
        // Ressource enregistree avant l'envoi : en cas d'echec, on la modifie au lieu d'en recreer une.
        if (!d) d = saved;
        const bar = $('#dlProgress', f);
        bar.style.display = '';
        try {
          saved = await uploadDownloadFile(saved.id, file, (r) => ($('span', bar).style.width = `${Math.round(r * 100)}%`));
        } catch (e) {
          bar.style.display = 'none';
          throw e;
        }
      }
      return saved;
    }
  });
  const form = $('form', $$('.backdrop').pop());
  const sync = () => ($('#dlProfiles', form).style.display = form.all.checked ? 'none' : '');
  $('#dlProfiles', form).addEventListener('click', (e) => {
    const c = e.target.closest('.chip');
    if (!c) return;
    c.classList.toggle('on');
    c.setAttribute('aria-pressed', c.classList.contains('on'));
  });
  form.all.addEventListener('change', sync);
  // Apercu de l'icone choisie ; avertit si elle n'est pas en 16:9 ou trop petite (envoyee quand meme).
  form.banner.addEventListener('change', () => {
    const img = form.banner.files[0];
    const warn = $('#dlBannerWarn', form);
    warn.textContent = '';
    if (!img) return;
    const url = URL.createObjectURL(img);
    const el = new Image();
    el.onload = () => {
      const ratio = el.naturalWidth / el.naturalHeight;
      if (Math.abs(ratio - 16 / 9) > 0.03) warn.textContent = t('Cette image fait {w} × {h} px : elle n’est pas en 16:9 et sera recadrée.', { w: el.naturalWidth, h: el.naturalHeight });
      else if (el.naturalWidth < 1280) warn.textContent = t('Cette image fait {w} × {h} px : 1280 × 720 px donne un rendu plus net.', { w: el.naturalWidth, h: el.naturalHeight });
    };
    el.src = url;
    $('#dlBannerPreview', form).innerHTML = `<img src="${url}" alt="">`;
  });
  // Nom pris du fichier choisi quand il est encore vide.
  form.file.addEventListener('change', () => {
    const file = form.file.files[0];
    if (file && !form.name.value.trim()) form.name.value = file.name.replace(/\.[a-z0-9]{2,5}$/i, '');
  });
  sync();
  return done;
}

/** Destination d'un code Downloader, telle que lue sur aftv.news. */
function codeTargetLine(d) {
  if (!d.code) return '';
  return d.codeTarget
    ? `<span>${t('Le code {code} renvoie vers {target}', { code: esc(d.code), target: `<a href="${esc(d.codeTarget)}" target="_blank" rel="noopener noreferrer" title="${esc(d.codeTarget)}">${esc(shortUrl(d.codeTarget))}</a>` })}</span>`
    : `<span class="faint">${t('Destination du code {code} inconnue (code inexistant ou AFTVnews injoignable)', { code: esc(d.code) })}</span>`;
}

/** Encadre du code Downloader : consigne a cote du code (carte d'un profil et page de gestion). */
function codeBox(d, { target = '', buttons = '' } = {}) {
  return `<div class="dl-code">
          <div class="dl-code-txt"><b>${t('Code Downloader')}</b><span>${t('Sur la TV : ouvre l’app Downloader et tape ce code.')}</span>${target}</div>
          <div class="dl-code-val"><span>${esc(d.code)}</span><button type="button" class="btn ghost icon-only sm" data-copy="${esc(d.code)}" data-msg="code" title="${esc(t('Copier le code'))}" aria-label="${esc(t('Copier le code'))}">${icon('copy')}</button>${buttons}</div>
        </div>`;
}

PAGES.downloads = async (main) => {
  const [list, profiles] = await Promise.all([api('GET', '/downloads'), api('GET', '/profiles')]);
  const names = new Map(profiles.map((p) => [p.id, p.name]));
  const forWho = (d) => (d.all ? t('Tous les profils') : d.profiles.map((id) => esc(names.get(id) || '?')).join(', ') || t('Aucun profil'));
  const item = (d) => `<div class="item dl-card dl-manage" data-key="${esc(d.id)}">
      <div class="dl-top">
        ${handleBtn(list.length < 2)}
        <div class="dl-banner">${d.banner ? `<img src="${esc(d.banner)}" alt="" loading="lazy">` : icon('download')}</div>
        <div class="dl-info">
          <div class="dl-name">${esc(d.name)}</div>
          <div class="dl-file">
            ${d.file ? `<div>${esc(d.file.name)} · ${fmtSize(d.file.size)}</div>` : ''}
            ${d.url ? `<div><a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer" title="${esc(d.url)}">${esc(d.urlFile || shortUrl(d.url))}</a></div>` : ''}
            <div>${t('Pour : {who}', { who: forWho(d) })}</div>
          </div>
          ${d.note ? `<div class="dl-note">${esc(d.note)}</div>` : ''}
        </div>
      </div>
      <div class="dl-get">
        ${d.code ? codeBox(d, { target: codeTargetLine(d), buttons: `<button type="button" class="btn ghost icon-only sm" data-refresh="${esc(d.id)}" title="${esc(t('Relire la destination du code'))}" aria-label="${esc(t('Relire la destination du code'))}">${icon('refresh')}</button>` }) : ''}
        <div class="dl-btns">
          ${d.file ? `<button type="button" class="btn ghost sm" data-copy="${esc(absUrl(d.file.url))}">${icon('copy')}${t('Copier l’adresse')}</button>` : ''}
          <button type="button" class="btn sm" data-edit="${esc(d.id)}">${icon('settings')}${t('Modifier')}</button>
          <button type="button" class="btn ghost icon-only" data-rm="${esc(d.id)}" title="${esc(t('Retirer'))}" aria-label="${esc(t('Retirer'))}">${icon('trash')}</button>
        </div>
      </div>
    </div>`;

  main.innerHTML = `${head(
    t('Téléchargements'),
    t('Applications et fichiers à proposer aux profils : envoie l’APK sur le serveur (ou donne un lien) et ajoute son code Downloader (AFTVnews) à taper sur la TV. Chaque profil les retrouve dans l’onglet Téléchargements de sa page, avec un bouton Télécharger et le code.'),
    `<button class="btn primary" id="dlAdd">${icon('plus')}${t('Ajouter une ressource')}</button>`
  )}
    <div class="card">
      ${list.length ? `<div class="list" id="dlList">${list.map(item).join('')}</div>` : `<div class="empty">${icon('download')}<p>${t('Aucune ressource pour l’instant.')}</p></div>`}
    </div>`;

  $('#dlAdd').onclick = async () => {
    if (await downloadDialog(null, profiles)) {
      toast(t('Ressource ajoutée'));
      render();
    }
  };
  const box = $('#dlList');
  if (!box) return;
  sortable(box, (ids) => busy(null, () => api('PUT', '/downloads/order', { ids }), t('Ordre enregistré')));
  box.addEventListener('click', async (e) => {
    const cp = e.target.closest('[data-copy]');
    if (cp) return copyText(cp.dataset.copy, cp.dataset.msg === 'code' ? t('Code copié') : t('Adresse copiée'));
    const b = e.target.closest('[data-edit],[data-rm],[data-refresh]');
    if (!b) return;
    const d = list.find((x) => x.id === (b.dataset.edit || b.dataset.rm || b.dataset.refresh));
    if (b.dataset.edit) {
      if (await downloadDialog(d, profiles)) {
        toast(t('Ressource enregistrée'));
        render();
      }
    } else if (b.dataset.refresh) {
      const r = await busy(b, () => api('POST', `/downloads/${d.id}/refresh`));
      if (r) {
        toast(r.codeTarget ? t('Destination du code lue') : t('Destination du code inconnue'), !r.codeTarget);
        render();
      }
    } else if (await confirmDialog(t('Retirer « {name} » ?', { name: d.name }), t('Elle disparaît de l’onglet Téléchargements des profils, et son fichier est supprimé du serveur.'), t('Retirer'), true)) {
      if (await busy(null, () => api('DELETE', `/downloads/${d.id}`), t('Ressource retirée'))) render();
    }
  });
};

/** Onglet Telechargements de la page d'un profil (admin ou utilisateur). */
async function tabDownloads(el, p) {
  el.innerHTML = `<div class="row between" style="margin-bottom:16px"><div><h2>${t('Téléchargements')}</h2><p class="muted" style="margin:4px 0 0">${p.self ? t('Applications et fichiers proposés par l’administrateur.') : t('Ressources proposées à ce profil (page Téléchargements).')}</p></div>
      ${state.role === 'admin' ? `<a class="btn sm" href="#/downloads">${icon('settings')}${t('Gérer les téléchargements')}</a>` : ''}</div>
    <div id="dlShow"></div>`;
  await downloadShowcase($('#dlShow', el), p, p.self ? '#/me/login' : `#/profiles/${p.id}/login`);
}

/**
 * Telechargements d'un profil en cartes (vignette, code Downloader, bouton), et comment installer un
 * APK : onglet Telechargements et derniere page de la configuration guidee. back : page qui explique
 * comment se connecter.
 */
async function downloadShowcase(el, p, back) {
  const list = (await api('GET', `/profiles/${p.id}/downloads`)) || [];
  if (!el.isConnected) return;
  // Fichier exact, comme dans l'onglet Telechargements : la personne voit ce qu'elle installe.
  const kind = (d) => (d.file ? `${esc(d.file.name)} · ${fmtSize(d.file.size)}` : d.url ? esc(d.urlFile || shortUrl(d.url)) : '');
  const card = (d) => {
    const href = dlHref(d);
    const meta = kind(d);
    return `<article class="app-card">
      <header><div class="app-cover">${d.banner ? `<img src="${esc(d.banner)}" alt="" loading="lazy">` : `<span>${esc(d.name.slice(0, 1).toUpperCase())}</span>`}</div>
        <div><h3>${esc(d.name)}</h3>${meta ? `<div class="app-meta">${meta}</div>` : ''}</div></header>
      ${d.note ? `<p>${esc(d.note)}</p>` : ''}
      ${d.code ? `<div class="app-code"><span class="small muted">${t('Code Downloader')}</span><b>${esc(d.code)}</b>
          <button type="button" class="btn ghost icon-only sm" data-copy="${esc(d.code)}" data-msg="code" title="${esc(t('Copier le code'))}" aria-label="${esc(t('Copier le code'))}">${icon('copy')}</button></div>` : ''}
      ${href ? `<div class="app-actions"><a class="btn primary" href="${esc(href)}" ${d.file ? 'download' : 'target="_blank" rel="noopener noreferrer"'}>${icon('download')}${t('Télécharger')}</a>
          <button type="button" class="btn icon-only" data-copy="${esc(href)}" data-msg="link" title="${esc(t('Copier le lien'))}" aria-label="${esc(t('Copier le lien'))}">${icon('link')}</button></div>` : ''}
    </article>`;
  };
  // Mini-tuto des deux facons d'installer un APK : code tape sur la TV, ou bouton Telecharger.
  const coded = list.filter((d) => d.code);
  const apk = coded.length || list.some((d) => /\.(apk|apks|xapk)$/i.test(d.file?.name || d.urlFile || ''));
  const methods = [
    coded.length && [
      'tv', t('Sur la TV, avec un code'), t('Le plus simple pour une Android TV ou un Fire TV.'),
      [
        t('Sur la TV, installe <b>Downloader</b> (AFTVnews) depuis le Play Store ou l’Appstore.'),
        t('Ouvre Downloader et tape le code de l’application : {code}, puis valide.', { code: coded.map((d) => `<code>${esc(d.code)}</code> (${esc(d.name)})`).join(', ') }),
        t('Si la TV le demande, autorise Downloader à installer des applications inconnues, puis reviens en arrière.'),
        t('À la fin du téléchargement, choisis <b>Installer</b>.')
      ], ''
    ],
    apk && [
      'download', t('Avec le bouton Télécharger'), t('Pour un téléphone ou une tablette Android.'),
      [
        t('Ouvre cette page sur l’appareil et appuie sur <b>Télécharger</b>.'),
        t('Ouvre le fichier reçu, depuis la notification ou l’app Fichiers.'),
        t('Si Android le demande, autorise ton navigateur à installer des applications inconnues, puis reviens en arrière.'),
        t('Appuie sur <b>Installer</b>.')
      ],
      t('Pour une TV sans code : télécharge le fichier sur un ordinateur, copie-le sur une clé USB, puis ouvre-le sur la TV avec un gestionnaire de fichiers.')
    ]
  ].filter(Boolean);
  const method = ([name, title, lead, steps, note], n) => `<section class="app-method">
      <header><span>${icon(name)}</span><div><small>${t('Méthode {n}', { n: n + 1 })}</small><h3>${title}</h3><p>${lead}</p></div></header>
      <ol>${steps.map((x) => `<li><span>${x}</span></li>`).join('')}</ol>
      ${note ? `<p class="app-note">${note}</p>` : ''}
    </section>`;
  el.innerHTML = list.length
    ? `<div class="app-grid">${list.map(card).join('')}</div>
      ${methods.length ? `<div class="app-howto"><h2>${t('Comment installer un APK')}</h2>
        <p class="muted">${t('Un APK est le fichier d’installation d’une application Android.')}</p>
        <div class="app-methods">${methods.map(method).join('')}</div></div>` : ''}
      <p class="app-next">${icon('key')}<span>${t('Une fois installée, ouvre l’application et connecte-toi : {link}.', { link: `<a href="${back}">${t('voir comment faire')}</a>` })}</span></p>`
    : `<div class="card"><div class="empty">${icon('download')}<p>${t('Aucun téléchargement proposé.')}</p></div></div>`;
  el.onclick = (e) => {
    const b = e.target.closest('[data-copy]');
    if (b) copyText(b.dataset.copy, b.dataset.msg === 'code' ? t('Code copié') : t('Lien copié'));
  };
}
