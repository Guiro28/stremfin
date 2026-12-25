'use strict';
// Configuration guidee d'un profil, etape par etape : a sa creation par l'admin (#/setup/new, puis
// #/setup/<id>/<etape>) ou apres un lien d'invitation (#/setup/me/<etape>). Chaque choix est
// enregistre tout de suite : on peut passer une etape, revenir en arriere, ou finir plus tard.
// esc, $, $$, api, busy, modal, toast, icon, toggle, head, t, state, go, render, PAGES, avatar,
// tabTracking... : app.js ; themeDialog, builtinDialog, themeThumb : themes.js.
(() => {
const STEPS = [
  { id: 'login', label: 'Identifiants', icon: 'key' },
  { id: 'avatar', label: 'Avatar', icon: 'camera' },
  { id: 'prefs', label: 'Langues et lecture', icon: 'sliders' },
  { id: 'addons', label: 'Addons', icon: 'puzzle' },
  { id: 'collections', label: 'Bibliothèques', icon: 'layers' },
  { id: 'iptv', label: 'TV en direct', icon: 'tv' },
  { id: 'accounts', label: 'Comptes liés', icon: 'link' },
  { id: 'done', label: 'Récapitulatif', icon: 'check' }
];
const isAdmin = () => state.role === 'admin';

PAGES.setup = async (main, parts) => {
  if (isAdmin() && (!parts[1] || parts[1] === 'new')) return createStep(main);
  const key = isAdmin() ? parts[1] : 'me';
  const p = (state.profile = await api('GET', `/profiles/${isAdmin() ? key : state.profileId}`));
  p.self = !isAdmin();
  const i = Math.max(1, STEPS.findIndex((s) => s.id === (parts[2] || '').split('?')[0]));
  const el = frame(main, i, { p, base: `#/setup/${key}/` });
  await BODY[STEPS[i].id](el, p, `#/setup/${key}/`);
};

/** Cadre commun : avancement, titre, contenu de l'etape, boutons. Renvoie la zone de contenu. */
function frame(main, i, { p = null, base = '' }) {
  const [title, lead] = TITLES[STEPS[i].id](p);
  const last = i === STEPS.length - 1;
  main.innerHTML = `<div class="wizard">
    <ol class="wiz-steps" aria-label="${esc(t('Étapes'))}">${STEPS.map((s, n) => {
      const inner = `<span class="wiz-dot">${n < i ? icon('check') : icon(s.icon)}</span><span class="wiz-label">${esc(t(s.label))}</span>`;
      const cls = n === i ? 'current' : n < i ? 'past' : '';
      // Identifiants : crees une fois ; ils se changent ensuite dans la fiche du profil.
      return `<li class="${cls}" ${n === i ? 'aria-current="step"' : ''}>${p && n > 0 && n !== i ? `<a href="${base}${s.id}">${inner}</a>` : `<span>${inner}</span>`}</li>`;
    }).join('')}</ol>
    <div class="wiz-count small muted">${t('Étape {n} sur {total}', { n: i + 1, total: STEPS.length })}</div>
    <div class="wiz-head"><h1>${title}</h1><p class="muted">${lead}</p></div>
    <div id="wizBody"></div>
    ${p ? `<div class="wiz-foot">
      ${i > 1 ? `<a class="btn ghost" href="${base}${STEPS[i - 1].id}">${t('Précédent')}</a>` : ''}
      <span class="grow"></span>
      ${last ? `<button type="button" class="btn primary" id="wizEnd">${icon('check')}${t('Terminer')}</button>`
        : `<button type="button" class="btn ghost" id="wizLater">${t('Finir plus tard')}</button><a class="btn primary" href="${base}${STEPS[i + 1].id}">${t('Continuer')}</a>`}
    </div>` : ''}
  </div>`;
  const out = p && (isAdmin() ? `#/profiles/${p.id}` : '#/me/login');
  if ($('#wizLater')) $('#wizLater').onclick = () => go(out);
  if ($('#wizEnd')) $('#wizEnd').onclick = async (e) => {
    if (!(await busy(e.currentTarget, () => api('POST', `/profiles/${p.id}/setup/done`)))) return;
    toast(t('Configuration terminée'));
    go(out);
  };
  return $('#wizBody');
}

const TITLES = {
  login: () => [t('Nouveau profil'), t("L'utilisateur se connectera aux apps et à son espace avec ce nom et ce mot de passe.")],
  avatar: (p) => [t('Choisis un avatar'), p.self ? t('Il te représente dans les apps et dans ton espace.') : t('Il représente {name} dans les apps et dans son espace.', { name: esc(p.name) })],
  prefs: () => [t('Langues et lecture'), t('Ce qui est lancé par défaut. Les autres réglages sont dans l’onglet Préférences.')],
  addons: () => [t('Addons'), t('Les addons Stremio trouvent les vidéos à lire. Il en faut au moins un qui fournit des sources.')],
  collections: () => [t('Bibliothèques'), t('En plus de Films et Séries : des bibliothèques à thème, faites de groupes de films et de séries.')],
  iptv: () => [t('TV en direct'), t('Facultatif : un compte Xtream, une liste M3U ou un portail Stalker pour regarder les chaînes dans les apps.')],
  accounts: (p) => [t('Comptes liés'), p.self ? t('Facultatif : retrouve ce que tu as déjà vu ailleurs, et ouvre Stremfin dans tes apps Plex.') : t('Facultatif : ces comptes sont ceux de la personne. Elle peut aussi les lier plus tard depuis son espace.')],
  done: (p) => [p.self ? t('C’est prêt, {name} !', { name: esc(p.name) }) : t('Le profil de {name} est prêt', { name: esc(p.name) }), t('Vérifie tes choix, puis connecte une première app.')]
};

// ---- 1. Identifiants (admin : le profil est cree ici) ------------------------------------------

async function createStep(main) {
  const others = await api('GET', '/profiles');
  const el = frame(main, 0, {});
  el.innerHTML = `<form class="card stack" id="wizNew" novalidate>
    <div class="field"><label for="wzName">${t("Nom d'utilisateur")}</label><input id="wzName" name="name" type="text" maxlength="40" autocomplete="off" required></div>
    <div class="grid grid-2"><div class="field"><label for="wzPw">${t('Mot de passe')}</label><input id="wzPw" name="password" type="password" autocomplete="new-password" required><span class="help">${t('8 caractères minimum.')}</span></div>
      <div class="field"><label for="wzPw2">${t('Confirmer')}</label><input id="wzPw2" name="password2" type="password" autocomplete="new-password" required></div></div>
    <div class="field"><label for="wzFrom">${t('Partir de')}</label><select id="wzFrom" name="from"><option value="">${t('Profil par défaut (Mes médias TMDB, sagas)')}</option>
      ${others.map((o) => `<option value="${esc(o.id)}">${t('Copie de {name} (addons, bibliothèques, accueil, préférences)', { name: esc(o.name) })}</option>`).join('')}</select>
      <span class="help">${t('Une copie arrive déjà remplie : tu ajustes aux étapes suivantes.')}</span></div>
    <div class="setting"><div class="text"><b>${t('Visible à la connexion')}</b><span>${t("Le profil apparaît sur l'écran « Qui regarde ? » de tous les appareils (sinon, seulement sur ceux déjà connectés).")}</span></div>
      <div class="control">${toggle('name="show"', false)}</div></div>
    <div class="setting"><div class="text"><b>${t('Lectures simultanées')}</b><span>${t('Films, séries, TV en direct, replays et enregistrements, dans toutes les apps. Un appareil compte pour une lecture.')}</span></div>
      <div class="control">${streamsSelect('name="maxStreams"', null, t('Par défaut, ou celles du profil copié'))}</div></div>
    <div class="row end"><a class="btn ghost" href="#/profiles">${t('Annuler')}</a><button class="btn primary" type="submit">${t('Créer et continuer')}</button></div>
  </form>`;
  const form = $('#wizNew');
  $('#wzName').focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = form.elements;
    if (!f.name.value.trim()) return toast(t('Choisis un nom d’utilisateur'), true);
    if (f.password.value !== f.password2.value) return toast(t('Les mots de passe ne correspondent pas'), true);
    const body = { name: f.name.value.trim(), password: f.password.value };
    const p = await busy($('button[type=submit]', form), () => (f.from.value ? api('POST', `/profiles/${f.from.value}/duplicate`, body) : api('POST', '/profiles', body)));
    if (!p) return;
    const extra = { ...(f.show.checked ? { showOnLogin: true } : {}), ...(f.maxStreams.value === '' ? {} : { maxStreams: streamsValue(f.maxStreams) }) };
    if (Object.keys(extra).length) await busy(null, () => api('PATCH', `/profiles/${p.id}`, extra));
    toast(t('Profil « {name} » créé', { name: p.name }));
    // Remplace l'adresse : "precedent" du navigateur ne ramene pas au formulaire deja envoye.
    location.replace(`#/setup/${p.id}/avatar`);
  };
}

// ---- 2. Avatar ------------------------------------------------------------------------------------

async function avatarStep(el, p) {
  el.innerHTML = `<div class="card avatar-dialog">
    <div class="avatar-upload"><span id="wzAvatar"></span><div class="grow"><b>${esc(p.name)}</b><p class="small muted">${t("Choisis un avatar Xperience ou envoie ta propre image (PNG, JPEG, WebP ou GIF, 3 Mo max.).")}</p></div>
      <div class="row"><button type="button" class="btn sm" id="wzUpload">${icon('upload')}${t('Envoyer une image')}</button><button type="button" class="btn sm danger" id="wzRemove">${icon('trash')}${t("Retirer l'avatar")}</button></div></div>
    <input type="file" id="wzFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
    ${avatarGalleryHtml()}
  </div>`;
  const update = (r) => {
    if (r) p.avatarUrl = r.avatarUrl;
    $('#wzAvatar', el).innerHTML = avatar(p, 'l');
    $('#wzRemove', el).style.display = p.avatarUrl ? '' : 'none';
  };
  update();
  $('#wzUpload', el).onclick = () => $('#wzFile', el).click();
  $('#wzFile', el).onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return toast(t('Image trop lourde (3 Mo max.)'), true);
    update(await busy($('#wzUpload', el), () => api('PUT', `/profiles/${p.id}/avatar`, file), t('Avatar mis à jour')));
  };
  $('#wzRemove', el).onclick = async () => update(await busy(null, () => api('DELETE', `/profiles/${p.id}/avatar`), t('Avatar retiré')));
  bindAvatarGallery(el, p, update);
}

// ---- 3. Langues et lecture ------------------------------------------------------------------------

async function prefsStep(el, p) {
  const tmdbOn = !!state.info?.tmdb;
  const pb = p.playback;
  el.innerHTML = `<div class="card">
    <div class="setting"><div class="text"><b>${t('Langues audio prioritaires')}</b><span>${t("Les sources dans ces langues passent en premier, avant la qualité (dans l'ordre de sélection).")}</span></div>
      <div class="control"><div class="chips" id="wzLangs">${LANGS.map(([v, l]) => {
        const n = p.preferredLanguages.indexOf(v);
        return `<button type="button" class="chip ${n >= 0 ? 'on' : ''}" data-lang="${v}" aria-pressed="${n >= 0}">${t(l)}${n >= 0 ? ` <span class="faint">${n + 1}</span>` : ''}</button>`;
      }).join('')}</div></div></div>
    <div class="setting"><div class="text"><b>${t('Langue des sous-titres')}</b><span>${t('Sans choix : la première langue prioritaire.')}</span></div>
      <div class="control"><select id="wzSubLang" style="width:auto">${playbackLangOptions(pb.subtitleLanguage, t('Première langue prioritaire'))}</select></div></div>
    <div class="setting"><div class="text"><b>${t('Sous-titres au lancement')}</b><span>${t(SUB_MODES.find(([v]) => v === pb.subtitleMode)?.[2] || '')}</span></div>
      <div class="control"><select id="wzSubMode" style="width:auto">${SUB_MODES.map(([v, l]) => `<option value="${v}" ${pb.subtitleMode === v ? 'selected' : ''}>${t(l)}</option>`).join('')}</select></div></div>
    <div class="setting"><div class="text"><b>${t('Qualité par défaut')}</b><span>${t('Lancée sans choix explicite ; à défaut, la plus proche disponible.')}</span></div>
      <div class="control"><div class="segmented" id="wzQuality">${[['2160', '4K'], ['1080', '1080p'], ['720', '720p'], ['480', 'SD']].map(([v, l]) => `<button type="button" data-q="${v}" class="${p.defaultQuality === v ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
    ${profileSizes(p)}
    <div class="setting"><div class="text"><b>${t("Lire automatiquement l'épisode suivant")}</b><span>${t("À la fin d'un épisode, les apps lancent le suivant. Aussi réglable dans les paramètres de lecture des apps.")}</span></div>
      <div class="control">${toggle('id="wzNext"', pb.nextEpisodeAutoPlay !== false)}</div></div>
    <div class="setting"><div class="text"><b>${t('Seulement ce qui est sorti')}</b><span>${t('Pour tout le profil : films, séries et épisodes pas encore disponibles (VOD, DVD ou TV) sont masqués partout — bibliothèques, collections, listes, recherche et accueil.')}${tmdbOn ? '' : ` ${t('Nécessite une clé TMDB.')}`}</span></div>
      <div class="control">${toggle('id="wzReleased"', p.onlyReleased, !tmdbOn)}</div></div>
  </div>`;
  const save = async (body) => {
    const r = await patchProfile(p, body);
    if (el.isConnected) prefsStep(el, r || p);
  };
  $('#wzLangs', el).onclick = (e) => {
    const v = e.target.closest('[data-lang]')?.dataset.lang;
    if (v) save({ preferredLanguages: p.preferredLanguages.includes(v) ? p.preferredLanguages.filter((x) => x !== v) : [...p.preferredLanguages, v] });
  };
  $('#wzQuality', el).onclick = (e) => {
    const b = e.target.closest('[data-q]');
    if (b) save({ defaultQuality: b.dataset.q });
  };
  bindProfileSizes(el, p);
  $('#wzSubLang', el).onchange = (e) => save({ playback: { subtitleLanguage: e.target.value } });
  $('#wzSubMode', el).onchange = (e) => save({ playback: { subtitleMode: e.target.value } });
  $('#wzNext', el).onchange = (e) => save({ playback: { nextEpisodeAutoPlay: e.target.checked } });
  $('#wzReleased', el).onchange = (e) => save({ onlyReleased: e.target.checked });
}

// ---- 4 a 6. Choix dans ce que propose le serveur, et ajouts -----------------------------------------

/** Interrupteur d'un choix (fige si seul l'admin peut le changer) ; ce qui est a l'utilisateur se supprime. */
const pickControl = (kind, x, name) =>
  x.own ? '' : x.can ? toggle(`data-pick="${esc(x.id)}" data-kind-pick="${kind}" aria-label="${esc(name)}"`, x.on) : `<span class="badge">${t('Donnée par l’administrateur')}</span>`;

/** Changements des interrupteurs de la zone : redraw(choix a jour). */
function bindPicks(el, p, redraw) {
  el.onchange = async (e) => {
    const { pick, kindPick } = e.target.dataset;
    if (!pick) return;
    const r = await busy(null, () => api('PUT', `/profiles/${p.id}/setup`, { kind: kindPick, id: pick, on: e.target.checked }));
    if (r) redraw(r);
    else e.target.checked = !e.target.checked;
  };
}

const choices = (p) => api('GET', `/profiles/${p.id}/setup`);

async function addonsStep(el, p, base, view = null) {
  view ||= await choices(p);
  if (!el.isConnected) return;
  const row = (a) => `<div class="item ${a.on ? '' : 'off'}">
    <div class="logo">${a.logo ? `<img src="${esc(a.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : icon('puzzle')}</div>
    <div class="body"><div class="title">${esc(a.name)} ${a.resources.includes('stream') ? `<span class="badge ok">${t('Sources')}</span>` : ''} ${a.ok ? '' : `<span class="badge bad">${t('Injoignable')}</span>`}</div>
      ${a.description ? `<div class="meta"><span class="small">${esc(a.description.slice(0, 140))}</span></div>` : ''}</div>
    <div class="actions">${pickControl('addons', a, a.name)}</div></div>`;
  el.innerHTML = `<div class="card">
    ${view.addons.length ? `<div class="list">${view.addons.map(row).join('')}</div>` : `<div class="empty">${icon('puzzle')}<p>${t('Aucun addon pour l’instant : ajoute le premier avec son adresse.')}</p></div>`}
    <form class="row" id="wzAddon" style="margin-top:16px" novalidate><input class="grow" name="url" type="url" placeholder="${esc(t('https://…/manifest.json ou stremio://…'))}" aria-label="${esc(t("Adresse de l'addon"))}" style="width:auto">
      <button class="btn" type="submit">${icon('plus')}${t('Ajouter')}</button></form>
    <p class="small faint" style="margin-top:10px">${t("L'ordre des addons et leurs catalogues se règlent ensuite dans l'onglet Addons.")}</p>
  </div>`;
  const redraw = (v) => addonsStep(el, p, base, v);
  bindPicks(el, p, redraw);
  $('#wzAddon', el).onsubmit = async (e) => {
    e.preventDefault();
    const url = e.target.elements.url.value.trim();
    if (!url) return toast(t("Colle l'adresse de l'addon"), true);
    if (await busy($('#wzAddon button', el), () => api('POST', `/profiles/${p.id}/addons`, { url }), t('Addon ajouté'))) redraw();
  };
}

/** Une bibliotheque a theme : miniature, nom, premiers groupes, et ses boutons. */
const themeRow = (c, actions) => {
  const names = c.folders.map((f) => f.title).filter(Boolean);
  return `<div class="item ${c.on ? '' : 'off'}">
      <div class="col-thumb">${icon('layers')}<img src="${themeThumb(c)}" alt="" loading="lazy" onerror="this.remove()"></div>
      <div class="body"><div class="title">${esc(c.title)}${c.own ? ` <span class="badge accent">${t('Privée')}</span>` : ''}</div>
        <div class="meta"><span class="small">${t('{n} groupe(s)', { n: names.length })} · ${esc(names.slice(0, 5).join(', '))}${names.length > 5 ? '…' : ''}</span></div></div>
      <div class="actions">${actions}${pickControl('collections', c, c.title)}</div></div>`;
};

/** Bibliotheques a theme d'un profil : etape du formulaire. */
async function themesStep(el, p, base, view = null) {
  view ||= await choices(p);
  if (!el.isConnected) return;
  const admin = isAdmin();
  const row = (c) =>
    themeRow(c, `${c.own || admin ? `<button type="button" class="btn ghost icon-only" data-edit="${esc(c.id)}" title="${esc(t('Modifier'))}" aria-label="${esc(t('Modifier'))}">${icon('pencil')}</button>` : ''}${c.own ? `<button type="button" class="btn ghost icon-only" data-rm="${esc(c.id)}" title="${esc(t('Supprimer'))}" aria-label="${esc(t('Supprimer'))}">${icon('trash')}</button>` : ''}`);
  el.innerHTML = `<div class="card">
    <div class="row" style="margin-bottom:14px"><button type="button" class="btn primary" id="wzColNew">${icon('plus')}${t('Nouvelle bibliothèque')}</button>
      ${admin ? `<button type="button" class="btn" id="wzColBuiltin">${icon('layers')}${t('Bibliothèques de Stremfin')}</button>` : ''}</div>
    ${view.collections.length ? `<div class="list">${view.collections.map(row).join('')}</div>` : `<div class="empty">${icon('layers')}<p>${t('Aucune bibliothèque à thème pour l’instant. Crée la tienne, ou passe cette étape : Films et Séries sont toujours là.')}</p></div>`}
    <p class="small faint" style="margin-top:10px">${admin ? t('Une bibliothèque créée ici est gardée sur le serveur : tu pourras la donner à d’autres profils.') : t('Une bibliothèque que tu crées est privée : seul ton profil la voit.')}</p>
  </div>`;
  const redraw = (v) => themesStep(el, p, base, v);
  const edit = async (c) => {
    const r = await themeDialog({ theme: c, base: `/profiles/${p.id}/collections`, scope: p.id, tmdb: view.tmdb });
    if (r) redraw(r);
  };
  bindPicks(el, p, redraw);
  $('#wzColNew', el).onclick = () => edit(null);
  if (admin) $('#wzColBuiltin', el).onclick = async (e) => (await builtinDialog([p], e.currentTarget)) && redraw();
  for (const b of $$('[data-edit]', el)) b.onclick = () => edit(view.collections.find((c) => c.id === b.dataset.edit));
  for (const b of $$('[data-rm]', el))
    b.onclick = async () => {
      const c = view.collections.find((x) => x.id === b.dataset.rm);
      if (!(await confirmDialog(t('Supprimer « {name} » ?', { name: c.title }), t('Elle disparaît des apps, avec ses groupes et leurs images.'), t('Supprimer'), true))) return;
      const r = await busy(b, () => api('DELETE', `/profiles/${p.id}/collections/${encodeURIComponent(c.id)}`), t('Bibliothèque supprimée'));
      if (r) redraw(r);
    };
}

/** Onglet Bibliotheques d'un profil : bibliotheques du serveur a lui donner ou a lui retirer. */
async function themePicks(el, p, onChange) {
  const draw = (view) => {
    if (!el?.isConnected) return;
    const list = view.collections.filter((c) => !c.own && c.can);
    el.innerHTML = list.length
      ? `<div class="card" style="margin-top:16px"><div class="card-head"><div><h2>${t('Bibliothèques du serveur')}</h2><p>${t('Celles que ce profil peut avoir en plus de Films et Séries.')}</p></div></div><div class="list">${list.map((c) => themeRow(c, '')).join('')}</div></div>`
      : '';
  };
  bindPicks(el, p, (view) => {
    draw(view);
    onChange();
  });
  const view = await choices(p);
  if (view) draw(view);
}

async function iptvStep(el, p, base, view = null) {
  view ||= await choices(p);
  if (!el.isConnected) return;
  const { addSourceDialog, kindLabel } = window.StremfinIptv;
  const row = (s) => `<div class="item ${s.on ? '' : 'off'}">
    <div class="logo">${icon('tv')}</div>
    <div class="body"><div class="title">${esc(s.name)} <span class="badge neutral">${esc(kindLabel(s.kind))}</span>${s.own ? ` <span class="badge accent">${t('Privée')}</span>` : ''}</div>
      <div class="meta"><span class="small muted">${t('{n} chaîne(s)', { n: Number(s.channels).toLocaleString(UI.locale) })}</span></div></div>
    <div class="actions">${s.own ? `<button type="button" class="btn ghost icon-only" data-rm="${esc(s.id)}" title="${esc(t('Supprimer la source'))}" aria-label="${esc(t('Supprimer la source'))}">${icon('trash')}</button>` : ''}${pickControl('iptv', s, s.name)}</div></div>`;
  el.innerHTML = `<div class="card">
    ${view.iptv.length ? `<div class="list">${view.iptv.map(row).join('')}</div>` : `<div class="empty">${icon('tv')}<p>${t('Aucune source TV. Ajoute un compte Xtream, une liste M3U ou un portail Stalker, ou passe cette étape.')}</p></div>`}
    <div class="row" style="margin-top:16px"><button type="button" class="btn" id="wzIptv">${icon('plus')}${t('Ajouter une source')}</button></div>
    <p class="small faint" style="margin-top:10px">${isAdmin() ? t('Une source ajoutée ici rejoint le serveur : tu pourras l’attribuer à d’autres profils. Attention au nombre de connexions simultanées du compte.') : t('Une source que tu ajoutes est privée : seul ton profil l’utilise.')}</p>
  </div>`;
  const redraw = (v) => iptvStep(el, p, base, v);
  bindPicks(el, p, redraw);
  $('#wzIptv', el).onclick = async () => {
    const r = await addSourceDialog(null, isAdmin() ? t('La source rejoint le serveur et arrive sur ce profil.') : '');
    if (!r) return;
    // Admin : la source est celle du serveur, posee ensuite sur ce profil.
    if (isAdmin() && !(await busy(null, () => api('PUT', `/profiles/${p.id}/setup`, { kind: 'iptv', id: r.added, on: true })))) return redraw();
    toast(t('Source ajoutée'));
    redraw();
  };
  for (const b of $$('[data-rm]', el))
    b.onclick = async () => {
      const s = view.iptv.find((x) => x.id === b.dataset.rm);
      if (!(await confirmDialog(t('Supprimer « {name} » ?', { name: s.name }), t('Ses chaînes, groupes et modifications sont supprimés.'), t('Supprimer'), true))) return;
      if (await busy(b, () => api('DELETE', `/iptv/${s.id}`), t('Source supprimée'))) redraw();
    };
}

// ---- 7. Comptes lies (Plex, Trakt, Simkl, Scrob, Nuvio) ------------------------------------------------

async function accountsStep(el, p, base) {
  el.innerHTML = `${p.plexAccounts ? `<div id="wzPlex" style="margin-bottom:16px">${plexAccountCard(p)}</div>` : ''}<div id="wzTrack"></div>`;
  if (p.plexAccounts) bindPlexAccount(el, p, () => accountsStep(el, p, base));
  tabTracking($('#wzTrack', el), p);
}

// ---- 8. Recapitulatif ------------------------------------------------------------------------------------

async function doneStep(el, p, base) {
  const view = await choices(p);
  if (!el.isConnected) return;
  const on = (list) => list.filter((x) => x.on);
  const names = (list, key) => on(list).map((x) => x[key]).join(', ');
  const tr = p.tracking;
  const linked = [...(p.plexAccounts || []).map(() => 'Plex'), ...Object.keys(TRACKERS).filter((k) => tr[k]?.linked).map((k) => TRACKERS[k]), ...(tr.nuvio?.linked ? ['Nuvio'] : [])];
  const none = `<span class="faint">${t('Aucun choix')}</span>`;
  const line = (step, value) => {
    const s = STEPS.find((x) => x.id === step);
    return `<div class="setting"><div class="text"><b>${esc(t(s.label))}</b><span>${value || none}</span></div><div class="control"><a class="btn sm ghost" href="${base}${step}">${t('Modifier')}</a></div></div>`;
  };
  const playable = on(view.addons).some((a) => a.resources.includes('stream'));
  el.innerHTML = `${playable ? '' : `<div class="card wiz-warn">${icon('alert')}<div><b>${t('Aucun addon de sources')}</b><p class="small">${t('Les films et séries s’affichent, mais ne pourront pas être lus. Ajoute un addon qui fournit des sources.')}</p></div><a class="btn sm" href="${base}addons">${t('Ajouter un addon')}</a></div>`}
  <div class="grid grid-2">
    <div class="card">
      <div class="row" style="gap:12px;margin-bottom:12px">${avatar(p)}<div><b>${esc(p.name)}</b><div class="small muted">${t('Mot de passe défini')}</div></div><span class="grow"></span><a class="btn sm ghost" href="${base}avatar">${t("Changer l'avatar")}</a></div>
      ${line('prefs', esc(p.preferredLanguages.map((v) => t(LANGS.find(([x]) => x === v)?.[1] || v)).join(', ')))}
      ${line('addons', esc(names(view.addons, 'name')))}
      ${line('collections', esc(names(view.collections, 'title')))}
      ${line('iptv', esc(names(view.iptv, 'name')))}
      ${line('accounts', esc([...new Set(linked)].join(', ')))}
    </div>
    <div class="howto">
      <h3>${t('Se connecter depuis une app')}</h3>
      <ol><li>${t('Adresse du serveur : {address}', { address: `<code>${esc(serverAddress())}</code>` })}</li>
        <li>${t('Nom {name} + son mot de passe', { name: `<b>${esc(p.name)}</b>` })}</li>
        <li>${t("Ou <b>Quick Connect</b> : l'app affiche un code à 6 chiffres, à saisir ici :")}</li></ol>
      <form class="row" id="wzQc" style="margin-top:12px" novalidate><input class="grow" name="code" type="text" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="000000" aria-label="${esc(t('Code Quick Connect'))}" style="width:auto;font-family:var(--mono);letter-spacing:.2em">
        <button class="btn" type="submit">${t('Approuver')}</button></form>
      ${(p.plexAccounts || []).length ? `<p class="small" style="margin-top:12px">${t('Apps Plex : connecte-toi avec le compte Plex lié, Stremfin apparaît dans les serveurs.')}</p>` : ''}
      ${p.downloadsCount ? `<p class="small" style="margin-top:12px"><a href="${p.self ? '#/me/downloads' : `#/profiles/${p.id}/downloads`}">${t('Télécharger les apps proposées')}</a></p>` : ''}
    </div>
  </div>`;
  $('#wzQc', el).onsubmit = async (e) => {
    e.preventDefault();
    const code = e.target.elements.code.value.trim();
    if (!/^\d{6}$/.test(code)) return toast(t('Le code fait 6 chiffres'), true);
    if (await busy($('#wzQc button', el), () => api('POST', '/quickconnect', { code, profileId: p.id }), t('Appareil approuvé'))) e.target.reset();
  };
}

const BODY = { avatar: avatarStep, prefs: prefsStep, addons: addonsStep, collections: themesStep, iptv: iptvStep, accounts: accountsStep, done: doneStep };

window.StremfinWizard = { themePicks };
})();
