'use strict';
// Bibliotheques d'un profil, telles que les voient les apps (Jellyfin, Emby, Plex) : Films, Series,
// puis une bibliotheque a theme par collection et par type. Ordre, nom, visibilite, rangee sur
// l'accueil, image, et rangees de chaque bibliotheque (ordre, nom, masquees).
// Page "Bibliotheques" (admin, avec choix du profil) et onglet Bibliotheques du profil.
// esc, $, $$, api, busy, toast, icon, toggle, handleBtn, sortable, modal, head, t, typeLabel,
// state, PAGES : app.js.

/** Editeur des bibliotheques d'un profil dans `el`. */
async function librariesEditor(el, profileId) {
  let data = await api('GET', `/profiles/${profileId}/libraries`);
  if (!data) return;
  // Copie de travail : rien n'est envoye avant "Enregistrer" (sauf les images).
  let work;
  let original;
  let selected;
  const snapshot = () => JSON.stringify({ libs: work.libs, search: work.search });
  const reset = (d) => {
    data = d;
    work = { libs: d.libraries.map((l) => ({ ...l, rows: l.rows.map((r) => ({ ...r })), sagas: l.sagas ? { ...l.sagas } : null })), search: d.search.map((s) => ({ ...s })) };
    original = snapshot();
    if (!work.libs.some((l) => l.key === selected)) selected = work.libs[0]?.key;
  };
  reset(data);
  const dirty = () => snapshot() !== original;
  const libOf = (key) => work.libs.find((l) => l.key === key);
  const nameOf = (x) => x.name || x.defaultName;
  const shownRows = (l) => l.rows.filter((r) => !r.hidden).length;

  const libItem = (l) => `<div class="item ${l.hidden ? 'off' : ''} ${l.key === selected ? 'selected' : ''}" data-key="${esc(l.key)}">
      ${handleBtn(work.libs.length < 2)}
      <button type="button" class="lib-thumb" data-pick="${esc(l.key)}" title="${esc(t('Rangées et nom'))}">${l.preview ? `<img src="${esc(l.preview)}" alt="" loading="lazy">` : icon('layers')}</button>
      <div class="body" data-pick="${esc(l.key)}" style="cursor:pointer"><div class="title">${esc(nameOf(l))}</div>
        <div class="meta">${l.kind === 'live'
          ? `<span class="badge accent">IPTV</span>${l.image ? `<span class="badge accent">${t('image perso')}</span>` : ''}${l.active === false ? `<span class="badge warn">${l.type === 'replay' ? t('Aucune chaîne avec replay') : t('Aucune chaîne')}</span>` : ''}`
          : `<span class="badge ${l.kind === 'main' ? 'accent' : ''}">${esc(l.kind === 'main' ? t('Principale') : l.collection || t('Collection'))}</span><span class="badge">${esc(typeLabel(l.type))}</span>
          <span class="badge">${esc(t('{n} rangée(s)', { n: shownRows(l) }))}</span>${l.sagas?.enabled ? `<span class="badge">${t('Sagas')}</span>` : ''}${l.image ? `<span class="badge accent">${t('image perso')}</span>` : ''}${l.active === false ? `<span class="badge warn">${t('Aucune rangée')}</span>` : ''}`}</div></div>
      <div class="actions">
        <button class="btn ghost icon-only" data-img="${esc(l.key)}" title="${esc(t("Changer l'image"))}" aria-label="${esc(t("Changer l'image"))}">${icon('camera')}</button>
        <label class="row small muted" style="gap:6px" title="${esc(t('Bibliothèque visible dans les apps'))}">${t('Apps')} ${toggle(`data-shown="${esc(l.key)}" aria-label="${esc(t('Visible dans les apps'))}"`, !l.hidden)}</label>
        ${l.kind === 'live' ? '' : `<label class="row small muted" style="gap:6px" title="${esc(t("Rangée de la bibliothèque sur l'accueil des apps"))}">${t('Accueil')} ${toggle(`data-latest="${esc(l.key)}" aria-label="${esc(t("Rangée sur l'accueil"))}"`, l.latest)}</label>`}
      </div></div>`;

  const rowItem = (l, r) => `<div class="item ${r.hidden ? 'off' : ''}" data-key="${esc(r.id)}">
      ${handleBtn(l.rows.length < 2)}
      ${toggle(`data-row="${esc(r.id)}" aria-label="${esc(t('Afficher la rangée'))}"`, !r.hidden)}
      <div class="body"><input class="inline-name" data-rowname="${esc(r.id)}" value="${esc(r.name)}" placeholder="${esc(r.defaultName)}" maxlength="60" aria-label="${esc(t('Nom affiché'))}">
        <div class="meta">${r.source ? `<span class="badge ${r.source === 'TMDB' ? 'accent' : ''}">${esc(r.source)}</span>` : ''}</div></div>
    </div>`;

  const detail = (l) => {
    if (!l) return `<div class="card empty">${icon('layers')}<p>${t('Aucune bibliothèque.')}</p></div>`;
    if (l.kind === 'live') {
      return `<div class="card" id="libDetail">
        <div class="card-head"><div><h2>${esc(nameOf(l))}</h2><p>${esc(l.type === 'replay' ? t('Un dossier par chaîne qui a du replay (archive des programmes passés).') : t('Les chaînes des sources IPTV du profil, avec le guide des programmes.'))}</p></div></div>
        <div class="field"><label>${t('Nom dans les apps')}</label><input id="libName" value="${esc(l.name)}" placeholder="${esc(l.defaultName)}" maxlength="60"></div>
        <p class="small faint">${t('Image : bouton appareil photo dans la liste. Les chaînes et leurs groupes se règlent dans la page TV en direct.')}</p>
      </div>`;
    }
    return `<div class="card" id="libDetail">
      <div class="card-head"><div><h2>${esc(nameOf(l))}</h2><p>${esc(l.kind === 'main' ? t('Une rangée par catalogue. Masquer une rangée désactive aussi ce catalogue pour la recherche.') : t('Une rangée et une collection par dossier de « {name} », limitées aux {type}.', { name: l.collection || '', type: typeLabel(l.type).toLowerCase() }))}</p></div></div>
      <div class="field"><label>${t('Nom dans les apps')}</label><input id="libName" value="${esc(l.name)}" placeholder="${esc(l.defaultName)}" maxlength="60"></div>
      ${l.sagas ? `<div class="setting"><div class="text"><b>${t('Sagas')}</b><span>${t('Les sagas TMDB (Star Wars, Dune…) dans les collections de cette bibliothèque, films dans l\u2019ordre.')}</span></div><div class="control">${toggle('id="libSagas"', l.sagas.enabled)}</div></div>` : ''}
      <h3 style="margin:16px 0 8px">${t('Rangées')}</h3>
      <p class="small faint" style="margin:-2px 0 10px">${t("Glisse les poignées pour changer l'ordre. Clique sur un nom pour le renommer.")}</p>
      ${l.rows.length ? `<div class="list" id="rowList">${l.rows.map((r) => rowItem(l, r)).join('')}</div>` : `<div class="empty">${icon('layers')}<p>${t('Aucune rangée.')}</p></div>`}
    </div>`;
  };

  const searchCard = () =>
    work.search.length
      ? `<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>${t('Recherche seulement')}</h2><p>${t('Catalogues qui ne servent qu’à la recherche dans les apps.')}</p></div></div>
        <div class="list">${work.search.map((s) => `<div class="item ${s.enabled ? '' : 'off'}">${toggle(`data-search="${esc(s.id)}" aria-label="${esc(t('Activer'))}"`, s.enabled)}
          <div class="body"><div class="title">${esc(s.name)}</div><div class="meta"><span class="badge ${s.source === 'TMDB' ? 'accent' : ''}">${esc(s.source)}</span><span class="badge">${esc(typeLabel(s.type))}</span></div></div></div>`).join('')}</div></div>`
      : '';

  /** Organisation suivie par le profil : celle par defaut, ou la sienne (avec retour au defaut). */
  const banner = () => {
    if (data.layout === 'default') {
      return `<div class="card" style="margin-bottom:16px"><div class="row" style="gap:12px;flex-wrap:wrap"><span class="badge accent">${t('Organisation par défaut')}</span>
        <span class="small muted" style="flex:1;min-width:240px">${t("Ce profil suit l'organisation par défaut, réglée par l'administrateur. Dès que tu enregistres un changement ici, il passe à sa propre organisation.")}</span></div></div>`;
    }
    if (data.layout === 'custom') {
      return `<div class="card" style="margin-bottom:16px"><div class="row" style="gap:12px;flex-wrap:wrap"><span class="badge">${t('Personnalisée')}</span>
        <span class="small muted" style="flex:1;min-width:240px">${t("Ce profil a sa propre organisation : les changements de l'organisation par défaut ne s'appliquent pas à lui.")}</span>
        ${data.hasDefault ? `<button class="btn ghost sm" id="libsReset">${icon('refresh')}${t("Revenir à l'organisation par défaut")}</button>` : ''}</div></div>`;
    }
    return '';
  };

  const draw = () => {
    el.innerHTML = `${banner()}<div class="grid grid-2 libs-grid">
      <div class="card">
        <div class="card-head"><div><h2>${t('Bibliothèques')}</h2><p>${t('Ce que voient les apps Jellyfin, Emby et Plex, dans cet ordre (TV en direct et Replay : apps Jellyfin et Emby). Clique sur une bibliothèque pour régler son nom et ses rangées.')}</p></div></div>
        <div class="list" id="libsList">${work.libs.map(libItem).join('')}</div>
        <p class="small faint" style="margin-top:10px">${t('« Apps » : bibliothèque visible dans les apps. « Accueil » : sa rangée sur l’accueil. Une collection ajoutée (page Collections) donne une ou deux bibliothèques à thème.')}</p>
      </div>
      <div>${detail(libOf(selected))}${searchCard()}</div>
    </div>
    <input type="file" id="libsImgFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
    <div class="savebar ${dirty() ? '' : 'hidden'}" id="libsSave"><span>${t('Modifications non enregistrées')}</span><div class="row"><button class="btn ghost" id="libsCancel">${t('Annuler')}</button><button class="btn primary" id="libsDo">${t('Enregistrer')}</button></div></div>`;
    bind();
  };

  const refreshBar = () => $('#libsSave').classList.toggle('hidden', !dirty());

  const bind = () => {
    if ($('#libsReset')) $('#libsReset').onclick = async (e) => {
      if (!(await confirmDialog(t("Revenir à l'organisation par défaut ?"), t('Les bibliothèques de ce profil reprennent l’ordre, les noms, les images et les rangées par défaut. Ses propres réglages sont gardés mais ne servent plus.'), t('Revenir au défaut')))) return;
      const r = await busy(e.currentTarget, () => api('POST', `/profiles/${profileId}/libraries/reset`), t('Organisation par défaut'));
      if (r) {
        reset(r);
        draw();
      }
    };
    const list = $('#libsList');
    sortable(list, (keys) => {
      work.libs.sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key));
      draw();
    });
    list.addEventListener('change', (e) => {
      const shown = e.target.dataset.shown;
      const latest = e.target.dataset.latest;
      if (shown) libOf(shown).hidden = !e.target.checked;
      else if (latest) libOf(latest).latest = e.target.checked;
      else return;
      draw();
    });
    list.addEventListener('click', (e) => {
      const img = e.target.closest('[data-img]');
      if (img) return imageDialog(libOf(img.dataset.img));
      const pick = e.target.closest('[data-pick]');
      if (pick && pick.dataset.pick !== selected) {
        selected = pick.dataset.pick;
        draw();
      }
    });
    const l = libOf(selected);
    if (!l) return;
    $('#libName').addEventListener('input', (e) => {
      l.name = e.target.value.trim() === l.defaultName ? '' : e.target.value;
      $('#libDetail h2').textContent = nameOf(l);
      $(`#libsList .item[data-key="${CSS.escape(l.key)}"] .title`).textContent = nameOf(l);
      refreshBar();
    });
    if ($('#libSagas')) $('#libSagas').onchange = (e) => {
      l.sagas.enabled = e.target.checked;
      draw();
    };
    const rows = $('#rowList');
    if (rows) {
      sortable(rows, (keys) => {
        l.rows.sort((a, b) => keys.indexOf(a.id) - keys.indexOf(b.id));
        draw();
      });
      rows.addEventListener('change', (e) => {
        const id = e.target.dataset.row;
        if (!id) return;
        l.rows.find((r) => r.id === id).hidden = !e.target.checked;
        draw();
      });
      rows.addEventListener('input', (e) => {
        const id = e.target.dataset.rowname;
        if (!id) return;
        const r = l.rows.find((x) => x.id === id);
        r.name = e.target.value.trim() === r.defaultName ? '' : e.target.value;
        refreshBar();
      });
    }
    $('#libsCancel').onclick = () => {
      reset(data);
      draw();
    };
    $('#libsDo').onclick = async (e) => {
      const body = {
        order: work.libs.map((x) => x.key),
        libraries: Object.fromEntries(work.libs.map((x) => [x.key, { name: x.name, hidden: x.hidden, latest: x.latest, sagas: x.sagas ? x.sagas.enabled : undefined, rows: x.rows.map((r) => ({ id: r.id, name: r.name, hidden: r.hidden })) }])),
        search: Object.fromEntries(work.search.map((s) => [s.id, s.enabled]))
      };
      const r = await busy(e.currentTarget, () => api('PUT', `/profiles/${profileId}/libraries`, body), t('Bibliothèques enregistrées'));
      if (r) {
        reset(r);
        draw();
      }
    };
  };

  function onSearch(e) {
    const id = e.target.dataset?.search;
    if (!id) return;
    work.search.find((s) => s.id === id).enabled = e.target.checked;
    e.target.closest('.item').classList.toggle('off', !e.target.checked);
    refreshBar();
  }

  /** Les images s'enregistrent tout de suite : on relit les bibliotheques en gardant le reste. */
  const afterImage = async () => {
    const fresh = await api('GET', `/profiles/${profileId}/libraries`);
    if (!fresh) return;
    const pending = dirty() ? JSON.parse(snapshot()) : null;
    reset(fresh);
    if (pending) {
      // Modifications pas encore enregistrees : gardees, avec la nouvelle image.
      const imgs = new Map(fresh.libraries.map((l) => [l.key, { image: l.image, preview: l.preview }]));
      work.libs = pending.libs.map((l) => ({ ...l, ...(imgs.get(l.key) || {}) }));
      work.search = pending.search;
    }
    draw();
  };

  /** Image d'une bibliotheque : generee, fichier, adresse, ou retour a l'image automatique. */
  const imageDialog = async (lib) => {
    const enc = encodeURIComponent(lib.key);
    const done = modal({
      title: t('Image de « {name} »', { name: nameOf(lib) }),
      lead: t('Format conseillé : paysage 16:9 (par exemple 1280 × 720). PNG, JPEG, WebP ou GIF, 3 Mo max.'),
      okLabel: t("Enregistrer l'adresse"),
      body: `<div class="stack">
        ${lib.preview ? `<img src="${esc(lib.preview)}" alt="" style="width:100%;aspect-ratio:16/9;border-radius:10px;object-fit:cover;background:var(--input)">` : ''}
        <p class="small muted" style="margin:0">${lib.kind === 'live' ? t('Sans image choisie : celle de l’app.') : t('Sans image choisie : celle de la collection, sinon celle de la première rangée.')}</p>
        <div class="row">${lib.active !== false && !lib.hidden && lib.kind !== 'live' ? `<button type="button" class="btn primary" id="imgGen">${icon('refresh')}${t("Générer l'image")}</button>` : ''}
          <button type="button" class="btn" id="imgUpload">${icon('camera')}${t('Envoyer une image')}</button>
          ${lib.image ? `<button type="button" class="btn ghost" id="imgAuto">${t("Revenir à l'image automatique")}</button>` : ''}</div>
        <div class="field"><label>${t("Ou adresse d'une image")}</label><input name="url" type="url" placeholder="https://…/image.jpg" value="${esc(lib.image && /^https?:/.test(lib.image) ? lib.image : '')}"></div>
      </div>`,
      onOk: async (f) => {
        if (!f.url.value.trim()) throw new Error(t('Indique une adresse, ou envoie une image'));
        return api('PUT', `/profiles/${profileId}/library-image?key=${enc}`, { url: f.url.value.trim() });
      }
    });
    const close = () => $('.backdrop [data-close]')?.click();
    const after = async (r) => {
      if (!r) return;
      close();
      await afterImage();
    };
    if ($('#imgGen')) $('#imgGen').onclick = async (e) => after(await busy(e.currentTarget, () => api('POST', `/profiles/${profileId}/library-image/generate?key=${enc}`), t('Image générée')));
    $('#imgUpload').onclick = () => $('#libsImgFile').click();
    $('#libsImgFile').onchange = async (ev) => {
      const file = ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      if (file.size > 3 * 1024 * 1024) return toast(t('Image trop lourde (3 Mo max.)'), true);
      after(await busy($('#imgUpload'), () => api('PUT', `/profiles/${profileId}/library-image?key=${enc}`, file), t('Image enregistrée')));
    };
    if ($('#imgAuto')) $('#imgAuto').onclick = async () => after(await busy($('#imgAuto'), () => api('DELETE', `/profiles/${profileId}/library-image?key=${enc}`), t('Image automatique')));
    const r = await done;
    if (r && r !== true) {
      toast(t('Image enregistrée'));
      await afterImage();
    }
  };

  el.addEventListener('change', onSearch);
  draw();
}

// Page "Bibliotheques" (admin) : organisation par defaut, suivie par tous les profils qui ne l'ont
// pas personnalisee, puis la liste des profils qui ont la leur.
PAGES.libraries = async (main) => {
  main.innerHTML = `${head(t('Bibliothèques'), t('Organisation par défaut des bibliothèques, pour tous les profils. Chaque profil peut la personnaliser depuis son espace.'))}
    <div id="libsEditor"></div><div id="libsProfiles"></div>`;
  const drawProfiles = async () => {
    const r = await api('GET', '/library-layout');
    if (!r) return;
    const box = $('#libsProfiles');
    if (!box) return;
    box.innerHTML = `<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>${t('Profils')}</h2><p>${t('Les profils « Personnalisée » ont leur propre organisation et ne suivent plus celle-ci.')}</p></div></div>
      <div class="list">${r.profiles.map((p) => `<div class="item ${p.disabled ? 'off' : ''}"><div class="body"><div class="title">${esc(p.name)}</div>
        <div class="meta"><span class="badge ${p.custom ? '' : 'accent'}">${esc(p.custom ? t('Personnalisée') : t('Organisation par défaut'))}</span></div></div>
        <div class="actions"><a class="btn ghost sm" href="#/profiles/${esc(p.id)}/libraries">${t('Voir')}</a>
        ${p.custom ? `<button class="btn ghost sm" data-reset="${esc(p.id)}" data-name="${esc(p.name)}">${icon('refresh')}${t('Revenir au défaut')}</button>` : ''}</div></div>`).join('')}</div></div>`;
    box.querySelectorAll('[data-reset]').forEach((b) => {
      b.onclick = async () => {
        if (!(await confirmDialog(t('« {name} » revient à l’organisation par défaut ?', { name: b.dataset.name }), t('Les bibliothèques de ce profil reprennent l’ordre, les noms, les images et les rangées par défaut. Ses propres réglages sont gardés mais ne servent plus.'), t('Revenir au défaut')))) return;
        if (await busy(b, () => api('POST', `/profiles/${b.dataset.reset}/libraries/reset`), t('Organisation par défaut'))) drawProfiles();
      };
    });
  };
  await librariesEditor($('#libsEditor'), 'default');
  await drawProfiles();
};

// ---- Logos des apps (titres des reglages d'accueil) ---------------------------------------------

const APP_LOGO = { Jellyfin: ['logo-jellyfin.png', 1], Emby: ['logo-emby.png', 1], Plex: ['logo-plex.png', 1] };
/** Logo de Jellyfin, Emby ou Plex, a la hauteur donnee. */
function brandLogo(name, size = 32) {
  const [file, ratio] = APP_LOGO[name];
  return `<img src="/stremfin/ui/${file}" alt="${name}" title="${name}" width="${Math.round(size * ratio)}" height="${size}" class="app-logo">`;
}
const brandLogos = (...names) => `<span class="app-logos">${names.map((n) => brandLogo(n)).join('')}</span>`;

// ---- Accueil des apps Jellyfin et Emby (src/jfHome.js) -----------------------------------------

// Sections de l'accueil (homesection0..9 des reglages de l'app).
const JF_SECTIONS = [
  ['smalllibrarytiles', 'Mes médias (grandes vignettes)'],
  ['librarybuttons', 'Mes médias (boutons)'],
  ['resume', 'Continuer à regarder'],
  ['nextup', 'À suivre (épisodes)'],
  ['latestmedia', 'Rangées des bibliothèques (« ajouts récents »)'],
  ['livetv', 'TV en direct (programmes en cours)'],
  ['activerecordings', 'Enregistrements en cours']
];
const JF_RECOMMENDED = ['smalllibrarytiles', 'resume', 'latestmedia', 'nextup'];

/** Editeur de l'accueil Jellyfin/Emby : par defaut (profileId "default") ou d'un profil. */
async function jfHomeEditor(el, profileId) {
  let data = await api('GET', `/profiles/${profileId}/jf-home`);
  if (!data) return;
  let sections;
  let original;
  const reset = (d) => {
    data = d;
    sections = d.sections ? [...d.sections] : null;
    original = JSON.stringify(sections);
  };
  reset(data);
  const dirty = () => JSON.stringify(sections) !== original;
  const banner = () => {
    if (data.layout === 'default') {
      return `<div class="card" style="margin-bottom:16px"><div class="row" style="gap:12px;flex-wrap:wrap"><span class="badge accent">${t('Accueil par défaut')}</span>
        <span class="small muted" style="flex:1;min-width:240px">${t("Ce profil suit l'accueil Jellyfin et Emby par défaut, réglé par l'administrateur. Dès que tu enregistres un changement ici (ou dans l'app), il passe à son propre accueil.")}</span></div></div>`;
    }
    if (data.layout === 'custom') {
      return `<div class="card" style="margin-bottom:16px"><div class="row" style="gap:12px;flex-wrap:wrap"><span class="badge">${t('Personnalisé')}</span>
        <span class="small muted" style="flex:1;min-width:240px">${t("Ce profil a son propre accueil Jellyfin et Emby : les changements de l'accueil par défaut ne s'appliquent pas à lui.")}</span>
        <button class="btn ghost sm" id="jfHomeReset">${icon('refresh')}${t("Revenir à l'accueil par défaut")}</button></div></div>`;
    }
    return '';
  };

  const draw = () => {
    el.innerHTML = `${banner()}<div class="card">
      <div class="card-head"><div><h2>${brandLogos('Jellyfin', 'Emby')}${t('Accueil des apps Jellyfin et Emby')}</h2><p>${t("Ordre des blocs sur la page d'accueil des apps Jellyfin et Emby.")}</p></div></div>
      <div class="segmented" id="jfMode" style="margin-bottom:14px"><button type="button" data-m="app" class="${sections ? '' : 'on'}">${t("Laisser l'app décider")}</button><button type="button" data-m="custom" class="${sections ? 'on' : ''}">${t('Personnaliser')}</button></div>
      ${sections ? `<div class="list" id="secList">${sections.map((s, i) => `<div class="item" data-key="${i}">${handleBtn(sections.length < 2)}
          <div class="body"><select data-sec="${i}">${JF_SECTIONS.map(([v, l]) => `<option value="${v}" ${v === s ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select></div>
          <div class="actions"><button class="btn ghost icon-only" data-rmsec="${i}" title="${esc(t('Retirer'))}" aria-label="${esc(t('Retirer'))}">${icon('trash')}</button></div></div>`).join('')}</div>
        <div class="row" style="margin-top:10px">${sections.length < 10 ? `<button class="btn sm" id="addSec">${icon('plus')}${t('Ajouter une section')}</button>` : ''}<button class="btn sm ghost" id="preset">${t('Disposition recommandée')}</button></div>`
      : `<p class="muted">${t("Chaque app garde sa propre disposition (réglable dans l'app : Paramètres → Accueil).")}</p>`}
      <p class="small faint" style="margin-top:12px">${t("Les apps appliquent la disposition au prochain chargement de l'accueil. Si l'utilisateur la change dans l'app, elle est reprise ici.")}</p>
    </div>
    <div class="savebar ${dirty() ? '' : 'hidden'}" id="jfHomeSave"><span>${t('Accueil Jellyfin et Emby non enregistré')}</span><div class="row"><button class="btn ghost" id="jfHomeCancel">${t('Annuler')}</button><button class="btn primary" id="jfHomeDo">${t('Enregistrer')}</button></div></div>`;
    bind();
  };

  const bind = () => {
    const q = (s) => el.querySelector(s);
    if (q('#jfHomeReset')) q('#jfHomeReset').onclick = async (e) => {
      if (!(await confirmDialog(t("Revenir à l'accueil par défaut ?"), t('Ce profil reprend les sections de l’accueil Jellyfin et Emby par défaut.'), t('Revenir au défaut')))) return;
      const r = await busy(e.currentTarget, () => api('POST', `/profiles/${profileId}/jf-home/reset`), t('Accueil par défaut'));
      if (r) {
        reset(r);
        draw();
      }
    };
    q('#jfMode').onclick = (e) => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      sections = b.dataset.m === 'custom' ? sections || [...JF_RECOMMENDED] : null;
      draw();
    };
    const list = q('#secList');
    if (list) {
      sortable(list, (keys) => {
        sections = keys.map((k) => sections[Number(k)]);
        draw();
      });
      list.addEventListener('change', (e) => {
        const i = e.target.dataset.sec;
        if (i === undefined) return;
        sections[Number(i)] = e.target.value;
        draw();
      });
      list.addEventListener('click', (e) => {
        const b = e.target.closest('[data-rmsec]');
        if (!b) return;
        sections.splice(Number(b.dataset.rmsec), 1);
        draw();
      });
    }
    if (q('#addSec')) q('#addSec').onclick = () => {
      sections.push(JF_SECTIONS.find(([v]) => !sections.includes(v))?.[0] || 'latestmedia');
      draw();
    };
    if (q('#preset')) q('#preset').onclick = () => {
      sections = [...JF_RECOMMENDED];
      draw();
    };
    q('#jfHomeCancel').onclick = () => {
      reset(data);
      draw();
    };
    q('#jfHomeDo').onclick = async (e) => {
      const r = await busy(e.currentTarget, () => api('PUT', `/profiles/${profileId}/jf-home`, { sections }), t('Accueil enregistré'));
      if (r) {
        reset(r);
        draw();
      }
    };
  };
  draw();
}

// ---- Accueil des apps Plex (src/home.js) ------------------------------------------------------

const HOME_TYPES = [
  ['continue', 'Reprendre'],
  ['top10', 'Top 10'],
  ['tmdb', 'Liste TMDB'],
  ['stremfinTop', 'Les plus regardés sur Stremfin'],
  ['because', 'Parce que tu as regardé…'],
  ['short', 'Peu de temps ?'],
  ['newEpisodes', 'Nouveaux épisodes'],
  ['row', "Rangée d'une bibliothèque"],
  ['libraries', 'Bibliothèques (une rangée chacune)']
];
const HOME_OPTS = {
  hero: [['1', 'En grand'], ['0', 'Normale']],
  period: [['day', 'Du jour'], ['week', 'De la semaine']],
  media: [['all', 'Films et séries'], ['movie', 'Films'], ['series', 'Séries']],
  list: [['trending', 'Tendances de la semaine'], ['popular', 'Populaires'], ['toprated', 'Les mieux notés'], ['now', 'À l’affiche']],
  days: [['7', '7 jours'], ['30', '30 jours']],
  count: [['1', '1 rangée'], ['2', '2 rangées'], ['3', '3 rangées']]
};
const HOME_NEW = {
  continue: { hero: true },
  top10: { period: 'day', media: 'all' },
  tmdb: { list: 'trending', media: 'all' },
  stremfinTop: { days: 7 },
  because: { count: 2 }
};

/** Editeur de l'accueil Plex : par defaut (profileId "default") ou d'un profil. */
async function plexHomeEditor(el, profileId) {
  let data = await api('GET', `/profiles/${profileId}/plex-home`);
  if (!data) return;
  let rows;
  let original;
  const reset = (d) => {
    data = d;
    rows = d.rows.map((r) => ({ ...r, opts: r.opts ? { ...r.opts } : undefined }));
    original = JSON.stringify(rows);
  };
  reset(data);
  const dirty = () => JSON.stringify(rows) !== original;
  const typeLabelOf = (type) => t((HOME_TYPES.find(([v]) => v === type) || [type, type])[1]);
  const libOf = (key) => data.libraries.find((l) => l.lib === key);
  const select = (attr, options, value) => `<select ${attr} style="width:auto">${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select>`;
  const placeholder = (r) => {
    if (r.type === 'row') return libOf(r.opts?.lib)?.rows.find((x) => x.id === r.opts?.row)?.name || typeLabelOf(r.type);
    if (r.type === 'because') return t('Parce que tu as regardé');
    return r.defaultName || typeLabelOf(r.type);
  };
  const options = (r, i) => {
    const o = r.opts || {};
    switch (r.type) {
      case 'continue':
        return select(`data-opt="hero" data-i="${i}"`, HOME_OPTS.hero, o.hero === false ? '0' : '1');
      case 'top10':
        return select(`data-opt="period" data-i="${i}"`, HOME_OPTS.period, o.period) + select(`data-opt="media" data-i="${i}"`, HOME_OPTS.media, o.media);
      case 'tmdb':
        return select(`data-opt="list" data-i="${i}"`, HOME_OPTS.list, o.list) + select(`data-opt="media" data-i="${i}"`, HOME_OPTS.media, o.media);
      case 'stremfinTop':
        return select(`data-opt="days" data-i="${i}"`, HOME_OPTS.days, o.days);
      case 'because':
        return select(`data-opt="count" data-i="${i}"`, HOME_OPTS.count, o.count);
      case 'row': {
        const lib = libOf(o.lib);
        return select(`data-opt="lib" data-i="${i}"`, data.libraries.map((l) => [l.lib, l.name]), o.lib) + (lib ? select(`data-opt="row" data-i="${i}"`, lib.rows.map((x) => [x.id, x.name]), o.row) : '');
      }
      default:
        return '';
    }
  };
  const named = (r) => r.type !== 'libraries';
  const banner = () => {
    if (data.layout === 'default') {
      return `<div class="card" style="margin-bottom:16px"><div class="row" style="gap:12px;flex-wrap:wrap"><span class="badge accent">${t('Accueil par défaut')}</span>
        <span class="small muted" style="flex:1;min-width:240px">${t("Ce profil suit l'accueil Plex par défaut, réglé par l'administrateur. Dès que tu enregistres un changement ici, il passe à son propre accueil.")}</span></div></div>`;
    }
    if (data.layout === 'custom') {
      return `<div class="card" style="margin-bottom:16px"><div class="row" style="gap:12px;flex-wrap:wrap"><span class="badge">${t('Personnalisé')}</span>
        <span class="small muted" style="flex:1;min-width:240px">${t("Ce profil a son propre accueil Plex : les changements de l'accueil par défaut ne s'appliquent pas à lui.")}</span>
        <button class="btn ghost sm" id="homeReset">${icon('refresh')}${t("Revenir à l'accueil par défaut")}</button></div></div>`;
    }
    return '';
  };

  const draw = () => {
    el.innerHTML = `${banner()}<div class="card">
      <div class="card-head"><div><h2>${brandLogos('Plex')}${t('Accueil des apps Plex')}</h2><p>${t("Rangées de l'accueil, dans cet ordre. Glisse les poignées pour les déplacer ; un nom vide garde le nom automatique.")}</p></div></div>
      ${data.tmdb ? '' : `<p class="small warn" style="margin:0 0 10px">${t('Sans clé TMDB, les rangées Top 10, TMDB, « Parce que tu as regardé… » et « Peu de temps ? » restent vides.')}</p>`}
      <div class="list" id="homeRows">${rows
        .map((r, i) => `<div class="item ${r.hidden ? 'off' : ''}" data-key="${i}">
        ${handleBtn(rows.length < 2)}
        ${toggle(`data-show="${i}" aria-label="${esc(t('Afficher la rangée'))}"`, !r.hidden)}
        <div class="body">${named(r) ? `<input class="inline-name" data-name="${i}" value="${esc(r.name || '')}" placeholder="${esc(placeholder(r))}" maxlength="60" aria-label="${esc(t('Nom affiché'))}">` : `<div class="title">${esc(typeLabelOf(r.type))}</div>`}
          <div class="meta row" style="gap:6px;flex-wrap:wrap"><span class="badge accent">${esc(typeLabelOf(r.type))}</span>${options(r, i)}</div></div>
        <div class="actions"><button class="btn ghost icon-only" data-rm="${i}" title="${esc(t('Retirer'))}" aria-label="${esc(t('Retirer'))}">${icon('trash')}</button></div></div>`)
        .join('')}</div>
      <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">${select('id="homeAddType"', HOME_TYPES, 'top10')}<button class="btn sm" id="homeAdd">${icon('plus')}${t('Ajouter une rangée')}</button></div>
      <p class="small faint" style="margin-top:12px">${t("Les apps Plex affichent le nouvel accueil à leur prochain chargement. Une rangée sans titre (aucun épisode sorti cette semaine, par exemple) n'apparaît pas.")}</p>
    </div>
    <div class="savebar ${dirty() ? '' : 'hidden'}" id="plexHomeSave"><span>${t('Accueil Plex non enregistré')}</span><div class="row"><button class="btn ghost" id="plexHomeCancel">${t('Annuler')}</button><button class="btn primary" id="plexHomeDo">${t('Enregistrer')}</button></div></div>`;
    bind();
  };
  const refreshBar = () => el.querySelector('#plexHomeSave').classList.toggle('hidden', !dirty());

  const bind = () => {
    const q = (s) => el.querySelector(s);
    if (q('#homeReset')) q('#homeReset').onclick = async (e) => {
      if (!(await confirmDialog(t("Revenir à l'accueil par défaut ?"), t('Ce profil reprend les rangées de l’accueil Plex par défaut. Ses propres rangées sont oubliées.'), t('Revenir au défaut')))) return;
      const r = await busy(e.currentTarget, () => api('POST', `/profiles/${profileId}/plex-home/reset`), t('Accueil par défaut'));
      if (r) {
        reset(r);
        draw();
      }
    };
    const list = q('#homeRows');
    sortable(list, (keys) => {
      rows = keys.map((k) => rows[Number(k)]);
      draw();
    });
    list.addEventListener('change', (e) => {
      const d = e.target.dataset;
      if (d.show !== undefined) {
        const r = rows[Number(d.show)];
        if (e.target.checked) delete r.hidden;
        else r.hidden = true;
        return draw();
      }
      if (d.opt) {
        const r = rows[Number(d.i)];
        r.opts = r.opts || {};
        const v = e.target.value;
        if (d.opt === 'hero') r.opts.hero = v === '1';
        else if (d.opt === 'days' || d.opt === 'count') r.opts[d.opt] = Number(v);
        else if (d.opt === 'lib') {
          r.opts.lib = v;
          r.opts.row = libOf(v)?.rows[0]?.id || '';
        } else r.opts[d.opt] = v;
        // Nom grise : le titre automatique des nouvelles options (Top 10 du jour -> de la semaine).
        const key = r.type === 'top10' ? `top10|${r.opts.period}|${r.opts.media}` : r.type === 'tmdb' ? `tmdb|${r.opts.list}|${r.opts.media}` : '';
        if (key && data.titles?.[key]) r.defaultName = data.titles[key];
        draw();
      }
    });
    list.addEventListener('input', (e) => {
      const i = e.target.dataset.name;
      if (i === undefined) return;
      const v = e.target.value.trim();
      if (v) rows[Number(i)].name = e.target.value;
      else delete rows[Number(i)].name;
      refreshBar();
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('[data-rm]');
      if (!b) return;
      rows.splice(Number(b.dataset.rm), 1);
      draw();
    });
    q('#homeAdd').onclick = () => {
      const type = q('#homeAddType').value;
      const r = { id: Math.random().toString(36).slice(2, 10), type };
      if (HOME_NEW[type]) r.opts = { ...HOME_NEW[type] };
      if (type === 'row') {
        const l = data.libraries.find((x) => x.rows.length);
        if (!l) return toast(t('Aucune rangée de bibliothèque disponible'), true);
        r.opts = { lib: l.lib, row: l.rows[0].id };
      }
      rows.push(r);
      draw();
    };
    q('#plexHomeCancel').onclick = () => {
      reset(data);
      draw();
    };
    q('#plexHomeDo').onclick = async (e) => {
      const body = { rows: rows.map(({ defaultName, ...r }) => r) };
      const r = await busy(e.currentTarget, () => api('PUT', `/profiles/${profileId}/plex-home`, body), t('Accueil Plex enregistré'));
      if (r) {
        reset(r);
        draw();
      }
    };
  };
  draw();
}

// Page "Accueil" (admin) : accueils par defaut des apps Jellyfin/Emby et Plex, puis les profils.
PAGES.home = async (main) => {
  main.innerHTML = `${head(t('Accueil'), t("Accueil par défaut des apps Jellyfin, Emby et Plex, pour tous les profils. Chaque profil peut l'adapter depuis son espace (onglet Accueil)."))}
    <div id="jfHomeEditor"></div><div id="plexHomeEditor" style="margin-top:16px"></div><div id="homeProfiles"></div>`;
  const resetText = {
    jf: t('Ce profil reprend les sections de l’accueil Jellyfin et Emby par défaut.'),
    plex: t('Ce profil reprend les rangées de l’accueil Plex par défaut. Ses propres rangées sont oubliées.')
  };
  const drawProfiles = async () => {
    const r = await api('GET', '/home-profiles');
    const box = $('#homeProfiles');
    if (!r || !box) return;
    const badge = (label, custom, logos) => `<span class="badge ${custom ? '' : 'accent'}">${logos}${esc(label)} : ${esc(custom ? t('Personnalisé') : t('Par défaut'))}</span>`;
    box.innerHTML = `<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>${t('Profils')}</h2><p>${t('Un accueil « Personnalisé » appartient au profil et ne suit plus celui par défaut.')}</p></div></div>
      <div class="list">${r.profiles.map((p) => `<div class="item ${p.disabled ? 'off' : ''}"><div class="body"><div class="title">${esc(p.name)}</div>
        <div class="meta row" style="gap:6px;flex-wrap:wrap">${badge('Jellyfin/Emby', p.jf, `<span class="app-logos sm">${brandLogo('Jellyfin', 18)}${brandLogo('Emby', 18)}</span>`)}${badge('Plex', p.plex, `<span class="app-logos sm">${brandLogo('Plex', 18)}</span>`)}</div></div>
        <div class="actions"><a class="btn ghost sm" href="#/profiles/${esc(p.id)}/home">${t('Voir')}</a>
        ${p.jf ? `<button class="btn ghost sm" data-reset="jf" data-id="${esc(p.id)}" data-name="${esc(p.name)}">${icon('refresh')}${t('Jellyfin/Emby par défaut')}</button>` : ''}
        ${p.plex ? `<button class="btn ghost sm" data-reset="plex" data-id="${esc(p.id)}" data-name="${esc(p.name)}">${icon('refresh')}${t('Plex par défaut')}</button>` : ''}</div></div>`).join('')}</div></div>`;
    box.querySelectorAll('[data-reset]').forEach((b) => {
      b.onclick = async () => {
        const kind = b.dataset.reset;
        if (!(await confirmDialog(t('« {name} » revient à l’accueil par défaut ?', { name: b.dataset.name }), resetText[kind], t('Revenir au défaut')))) return;
        const path = kind === 'jf' ? 'jf-home' : 'plex-home';
        if (await busy(b, () => api('POST', `/profiles/${b.dataset.id}/${path}/reset`), t('Accueil par défaut'))) drawProfiles();
      };
    });
  };
  await Promise.all([jfHomeEditor($('#jfHomeEditor'), 'default'), plexHomeEditor($('#plexHomeEditor'), 'default')]);
  await drawProfiles();
};
// Ancienne adresse de la page.
PAGES.plexhome = PAGES.home;
