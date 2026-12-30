'use strict';
// Fenetres de la page Bibliotheques (libs.js) et de la creation guidee (wizard.js) : contenu d'une
// bibliotheque a theme (ses groupes et leurs listes), image, bibliotheques fournies avec Stremfin,
// copie ou deplacement d'un groupe. Dans l'API, un theme est une "collection" (src/collections.js).
// esc, $, $$, api, busy, toast, icon, handleBtn, sortable, modal, t, typeLabel, state : app.js.

// Nature d'un simple numero TMDB (une adresse la donne deja).
const TMDB_KINDS = { LIST: 'Liste', COLLECTION: 'Saga', COMPANY: 'Studio', NETWORK: 'Chaîne ou plateforme', KEYWORD: 'Mot-clé', GENRE: 'Genre', PERSON: 'Personne' };
const MAIN_THEME = 'main';

/** Adresse de la miniature d'un theme (target vide) ou d'un de ses groupes. */
const themeThumb = (c, target = '') => `/stremfin/api/collections/${encodeURIComponent(c.id)}/thumb?target=${encodeURIComponent(target)}&v=${esc(c.rev)}-${state.thumbs || 0}`;

/** Contenu d'un theme tel que l'enregistre l'API : ses listes sont designees par leur place. */
const themeBody = (c, folders = c.folders) => ({
  title: c.title,
  folders: folders.map((f) => ({ id: f.id, title: f.title, lists: f.lists || f.sources.map((s) => ({ from: `${f.id}:${s.index}`, title: s.title })) }))
});

/** version(p) : le profil a sa propre version de la bibliotheque, sa pastille ne se coche pas. */
const profileChips = (profiles, on = () => true, version = () => false) =>
  profiles
    .map((p) =>
      version(p)
        ? `<button type="button" class="chip" disabled title="${esc(t('Ce profil a sa propre version : elle se règle dans sa fiche.'))}">${esc(t('{name} · sa version', { name: p.name }))}</button>`
        : `<button type="button" class="chip ${on(p) ? 'on' : ''}" data-p="${esc(p.id)}" aria-pressed="${!!on(p)}">${esc(p.name)}</button>`
    )
    .join('');

/** Pastilles a cocher ; onChange (facultatif) est appele apres chaque clic, avec la pastille. */
function bindChips(box, onChange = null) {
  if (!box) return;
  box.onclick = (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    chip.classList.toggle('on');
    chip.setAttribute('aria-pressed', chip.classList.contains('on'));
    onChange?.(chip);
  };
}
const chosenChips = (box) => $$('.chip.on', box).map((x) => x.dataset.p);

/**
 * Creation ou modification du contenu d'une bibliotheque. Options :
 * - theme : bibliotheque modifiee (absent : creation) ; only : un seul groupe (son id, ou "new") ;
 * - type : "movie" ou "series", seulement les listes de ce type (absent a la creation : a choisir) ;
 * - base : route des bibliotheques ("/collections", ou celle d'un profil) ;
 * - scope : profil dont on propose les addons ("default" : tous) ; tmdb : cle TMDB presente ;
 * - profiles : profils a cocher a la creation.
 * Renvoie la reponse de l'API, ou null.
 */
async function themeDialog({ theme: c = null, only = '', type = '', base = '/collections', scope = 'default', tmdb = true, profiles = null }) {
  const addons = (await api('GET', `/profiles/${scope}/group-addons`)) || [];
  // Creation : films ou series, choisi dans la fenetre tant qu'aucune liste n'est ajoutee.
  const choose = !c && !type;
  type ||= c?.type || (choose ? 'movie' : '');
  const kindOk = (x) => !type || x.type === type;
  const model = {
    title: c?.title || '',
    folders: (c?.folders || []).map((f) => ({ id: f.id, title: f.title, lists: f.sources.map((s) => ({ from: `${f.id}:${s.index}`, title: s.title, type: s.type, origin: s.from, broken: s.broken })) }))
  };
  if (only === 'new' || !model.folders.length) model.folders.push({ title: '', lists: [], fresh: true });
  const one = only && (only === 'new' ? model.folders.at(-1) : model.folders.find((f) => f.id === only));
  const shown = () => (only ? [one] : model.folders);

  const listRow = (f, l, j) => `<div class="item col-list" data-key="${j}">${handleBtn(f.lists.length < 2)}
      <input class="grow" data-list="${j}" value="${esc(l.title)}" maxlength="120" aria-label="${esc(t('Nom de la liste'))}">
      <span class="small faint">${[l.origin, typeLabel(l.type), l.total ? t('{n} titres', { n: Number(l.total).toLocaleString() }) : ''].filter(Boolean).map(esc).join(' · ')}${l.broken ? ` <span class="badge warn">${t('introuvable')}</span>` : ''}</span>
      <button type="button" class="btn ghost icon-only sm" data-act="rmList" data-j="${j}" title="${esc(t('Retirer'))}" aria-label="${esc(t('Retirer'))}">${icon('x')}</button></div>`;
  const addTmdb = `<div class="row col-add"><input class="grow" data-link placeholder="${esc(t('Adresse TMDB ou numéro'))}" aria-label="${esc(t('Adresse TMDB ou numéro'))}" spellcheck="false" autocomplete="off">
        <select data-kind hidden aria-label="${esc(t('Ce numéro est'))}">${Object.entries(TMDB_KINDS).map(([k, v]) => `<option value="${k}">${esc(t(v))}</option>`).join('')}</select>
        <button type="button" class="btn sm" data-act="add">${icon('plus')}${t('Ajouter')}</button></div>`;
  const usableNow = () => addons.map((a) => ({ ...a, catalogs: a.catalogs.filter(kindOk) })).filter((a) => a.catalogs.length);
  let usable = usableNow();
  const addAddon = () => usable.length
    ? `<div class="row col-add"><select class="grow" data-addon aria-label="${esc(t('Catalogue d’un addon'))}"><option value="">${t('Catalogue d’un addon…')}</option>${usable
        .map((a, i) => `<optgroup label="${esc(a.name)}">${a.catalogs.map((k, j) => `<option value="${i}:${j}">${esc(k.name)} · ${esc(typeLabel(k.type))}</option>`).join('')}</optgroup>`)
        .join('')}</select><select data-genre hidden aria-label="${esc(t('Genre'))}"></select>
        <button type="button" class="btn sm" data-act="addAddon">${icon('plus')}${t('Ajouter')}</button></div>`
    : '';
  const block = (f, i) => `<div class="col-folder col-edit">
      ${only && !f.fresh ? '' : `<div class="row"><input class="grow" data-folder value="${esc(f.title)}" maxlength="80" placeholder="${esc(t('Nom du groupe (Marvel, Studio Ghibli…)'))}" aria-label="${esc(t('Nom du groupe'))}">
        ${only ? '' : `<button type="button" class="btn ghost icon-only sm" data-act="up" title="${esc(t('Monter'))}" aria-label="${esc(t('Monter'))}" ${i ? '' : 'disabled'}>${icon('up')}</button>
        <button type="button" class="btn ghost icon-only sm" data-act="down" title="${esc(t('Descendre'))}" aria-label="${esc(t('Descendre'))}" ${i < model.folders.length - 1 ? '' : 'disabled'}>${icon('down')}</button>
        <button type="button" class="btn ghost icon-only sm" data-act="rmFolder" title="${esc(t('Retirer le groupe'))}" aria-label="${esc(t('Retirer le groupe'))}">${icon('trash')}</button>`}</div>`}
      <div class="list col-lists">${f.lists.map((l, j) => listRow(f, l, j)).join('')}</div>
      ${tmdb ? addTmdb : ''}${addAddon()}
      ${tmdb || usable.length ? '' : `<p class="small muted">${t('Il faut une clé TMDB (Réglages → Métadonnées) ou un addon avec des catalogues pour ajouter une liste.')}</p>`}</div>`;

  const done = modal({
    title: only === 'new' ? t('Nouveau groupe') : only ? t('Listes de « {name} »', { name: one.title }) : c ? t('Modifier « {name} »', { name: c.title }) : t('Nouvelle bibliothèque'),
    lead: `${only ? '' : `${t('Une bibliothèque contient des groupes : une rangée dans Plex, une collection dans Emby et Jellyfin.')} `}${t('Un groupe réunit une ou plusieurs listes. TMDB : colle l’adresse d’une page de themoviedb.org (liste, saga, studio, chaîne, mot-clé, genre, personne, ou recherche avec ses filtres), ou un numéro.')}`,
    okLabel: c || only ? t('Enregistrer') : t('Créer'),
    wide: true,
    sticky: true,
    body: `<div class="stack">
      ${only ? '' : `<div class="field"><label>${t('Nom de la bibliothèque')}</label><input name="title" value="${esc(model.title)}" maxlength="80" placeholder="${esc(t('Mes univers'))}"></div>`}
      ${choose ? `<div class="field"><label>${t('Contenu')}</label><select id="edType"><option value="movie">${t('Films')}</option><option value="series">${t('Séries')}</option></select><span class="help">${t('Films et séries ont chacun leur bibliothèque. À choisir avant d’ajouter des listes.')}</span></div>` : ''}
      <div class="field">${only ? '' : `<label>${t('Groupes')}</label>`}<div id="edFolders"></div></div>
      ${only ? '' : `<div class="row"><button type="button" class="btn" id="edAdd">${icon('plus')}${t('Ajouter un groupe')}</button></div>`}
      ${!c && profiles?.length ? `<div class="field"><label>${t('Visible pour')}</label><div class="chips" id="colFor">${profileChips(profiles)}</div></div>` : ''}
    </div>`,
    onOk: async (form) => {
      if (!only) {
        model.title = form.title.value.trim();
        if (!model.title) throw new Error(t('Donne un nom à la bibliothèque'));
      }
      // Groupe propose vide a la creation, laisse vide : rien a enregistrer.
      const folders = model.folders.filter((f) => only || !f.fresh || f.title.trim() || f.lists.length);
      if (folders.some((f) => !f.title.trim())) throw new Error(t('Donne un nom à chaque groupe'));
      if ($$('[data-link]', form).some((x) => x.value.trim())) throw new Error(t('Une adresse n’est pas encore ajoutée : clique sur « Ajouter », ou efface-la'));
      const body = { title: model.title, folders: folders.map((f) => ({ id: f.id, title: f.title, lists: f.lists.map((l) => ({ from: l.from, source: l.source, title: l.title })) })) };
      if (c) return api('PUT', `${base}/${encodeURIComponent(c.id)}`, body);
      return api('POST', base, { ...body, type, ...($('#colFor', form) ? { profiles: chosenChips($('#colFor', form)) } : {}) });
    }
  });

  const box = $('#edFolders');
  const syncGenre = (el) => {
    const pick = $('[data-addon]', el);
    if (!pick) return;
    const [i, j] = pick.value.split(':').map(Number);
    const k = pick.value && usable[i].catalogs[j];
    const g = $('[data-genre]', el);
    g.hidden = !k || !k.genres.length;
    g.innerHTML = g.hidden ? '' : `${k.genreRequired ? '' : `<option value="">${t('Tous les genres')}</option>`}${k.genres.map((x) => `<option>${esc(x)}</option>`).join('')}`;
  };
  const draw = () => {
    if (choose) $('#edType').disabled = model.folders.some((f) => f.lists.length);
    // Adresses en cours de saisie gardees quand la fenetre est redessinee.
    const typed = new Map($$('.col-edit', box).map((el) => [el.folder, [$('[data-link]', el)?.value, $('[data-kind]', el)?.value]]));
    box.innerHTML = shown().map(block).join('');
    $$('.col-edit', box).forEach((el, i) => {
      el.folder = shown()[i];
      const [link, kind] = typed.get(el.folder) || [];
      if (tmdb) {
        if (link) $('[data-link]', el).value = link;
        if (kind) $('[data-kind]', el).value = kind;
        $('[data-kind]', el).hidden = !/^\s*\d+\s*$/.test(link || '');
      }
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
    const items = r.items.filter(kindOk);
    if (!items.length) return toast(type === 'series' ? t('Aucune série dans cette liste') : t('Aucun film dans cette liste'), true);
    for (const x of items) f.lists.push({ source: x.source, title: x.source.title, type: x.type, total: x.total, origin: 'TMDB' });
    if (!f.title.trim() && r.name) f.title = r.name;
    link.value = '';
    draw();
    $$('[data-link]', box)[shown().indexOf(f)]?.focus();
  };
  const addFromAddon = (el) => {
    const v = $('[data-addon]', el).value;
    if (!v) return toast(t('Choisis un catalogue'), true);
    const [i, j] = v.split(':').map(Number);
    const a = usable[i];
    const k = a.catalogs[j];
    const genre = $('[data-genre]', el).value;
    const title = genre ? `${k.name} · ${genre}` : k.name;
    el.folder.lists.push({ source: { provider: 'addon', lib: a.id, type: k.type, catalogId: k.id, genre: genre || undefined }, title, type: k.type, origin: a.name });
    if (!el.folder.title.trim()) el.folder.title = genre || k.name;
    draw();
  };
  box.addEventListener('input', (e) => {
    const el = e.target.closest('.col-edit');
    if (e.target.matches('[data-folder]')) el.folder.title = e.target.value;
    else if (e.target.matches('[data-list]')) el.folder.lists[Number(e.target.dataset.list)].title = e.target.value;
    else if (e.target.matches('[data-link]')) $('[data-kind]', el).hidden = !/^\s*\d+\s*$/.test(e.target.value);
    else if (e.target.matches('[data-addon]')) syncGenre(el);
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
    if (act === 'addAddon') return addFromAddon(el);
    if (act === 'rmList') el.folder.lists.splice(Number(b.dataset.j), 1);
    if (act === 'rmFolder') model.folders.splice(i, 1);
    if (act === 'up' || act === 'down') {
      model.folders.splice(i, 1);
      model.folders.splice(i + (act === 'up' ? -1 : 1), 0, el.folder);
    }
    draw();
  });
  if ($('#edAdd')) $('#edAdd').onclick = () => {
    model.folders.push({ title: '', lists: [], fresh: true });
    draw();
    $$('[data-folder]', box).at(-1).focus();
  };
  if (choose) $('#edType').onchange = (e) => {
    type = e.target.value;
    usable = usableNow();
    draw();
  };
  bindChips($('#colFor'));
  draw();
  return done;
}

/**
 * Choix d'une image : generee, fichier, adresse, ou retour a celle d'origine. url : route de l'image
 * (PUT, DELETE), gen : route qui la genere (absente : pas proposee). Renvoie true si elle a change.
 */
async function pictureDialog({ name, lead, note, preview, custom, url, gen, resetLabel }) {
  let changed = false;
  const done = modal({
    title: t('Image de « {name} »', { name }),
    lead,
    okLabel: t("Enregistrer l'adresse"),
    body: `<div class="stack">
      ${preview ? `<img src="${esc(preview)}" alt="" style="width:100%;aspect-ratio:16/9;border-radius:10px;object-fit:cover;background:var(--input)" onerror="this.remove()">` : ''}
      <p class="small muted" style="margin:0">${note}</p>
      <div class="row">${gen ? `<button type="button" class="btn primary" id="imgGen">${icon('refresh')}${t("Générer l'image")}</button>` : ''}
        <button type="button" class="btn" id="imgUpload">${icon('camera')}${t('Envoyer une image')}</button>
        ${custom ? `<button type="button" class="btn ghost" id="imgReset">${resetLabel}</button>` : ''}</div>
      <input type="file" id="imgFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
      <div class="field"><label>${t("Ou adresse d'une image")}</label><input name="url" type="url" placeholder="https://…/image.jpg" value="${esc(custom && /^https?:/.test(custom) ? custom : '')}"></div>
    </div>`,
    onOk: async (f) => {
      if (!f.url.value.trim()) throw new Error(t('Indique une adresse, ou envoie une image'));
      return api('PUT', url, { url: f.url.value.trim() });
    }
  });
  const run = async (btn, fn, message) => {
    if (!(await busy(btn, fn, message))) return;
    changed = true;
    $('.backdrop [data-close]')?.click();
  };
  if ($('#imgGen')) $('#imgGen').onclick = (e) => run(e.currentTarget, () => api('POST', gen), t('Image générée'));
  $('#imgUpload').onclick = () => $('#imgFile').click();
  $('#imgFile').onchange = (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return toast(t('Image trop lourde (3 Mo max.)'), true);
    run($('#imgUpload'), () => api('PUT', url, file), t('Image enregistrée'));
  };
  if ($('#imgReset')) $('#imgReset').onclick = (e) => run(e.currentTarget, () => api('DELETE', url), t("Image d'origine"));
  if (await done) {
    toast(t('Image enregistrée'));
    changed = true;
  }
  if (changed) state.thumbs = Date.now();
  return changed;
}

const PICTURE_FORMAT = 'Format conseillé : paysage 16:9 (par exemple 1280 × 720). PNG, JPEG, WebP ou GIF, 3 Mo max.';

/** Image d'un groupe. url : route de son theme ; everyone : pour tous les profils, sinon un seul. */
function themePicture(c, target, url, everyone) {
  const h = c.folders.find((f) => f.id === target);
  const q = `target=${encodeURIComponent(target)}`;
  const base = `${url}/image`;
  return pictureDialog({
    name: h.title,
    lead: t(PICTURE_FORMAT),
    note: everyone ? t('Image du groupe dans les apps, pour tous les profils. Sans image, Stremfin la génère avec les jaquettes et le nom.') : t('Image du groupe dans les apps, pour ce profil seulement. Sans image, Stremfin la génère avec les jaquettes et le nom.'),
    preview: themeThumb(c, target),
    custom: h.image,
    url: `${base}?${q}`,
    gen: `${base}/generate?${q}`,
    resetLabel: t("Revenir à l'image d'origine")
  });
}

/** Bibliotheques fournies avec Stremfin (listes TMDB) : ajout, ou retour a leur version. */
async function builtinDialog(profiles, button) {
  const list = await busy(button, () => api('GET', '/collections/builtin'));
  if (!list) return null;
  // Celles qu'on peut encore ajouter d'abord.
  list.sort((a, b) => (a.state === 'followed') - (b.state === 'followed'));
  const done = modal({
    title: t('Bibliothèques de Stremfin'),
    lead: t('Bibliothèques toutes prêtes, remplies par TMDB : aucun addon à installer. Streaming suit le catalogue des États-Unis, Plateformes françaises celui de la France.'),
    okLabel: t('Ajouter'),
    wide: true,
    body: `<div class="stack">
      <div class="list col-pick" id="colPick">${list
        .map((c) => `<label class="item"><input type="checkbox" value="${esc(c.rawId)}" ${c.state === 'followed' ? 'disabled' : ''}>
          <div class="col-thumb">${c.cover ? `<img src="${esc(c.cover)}" alt="" loading="lazy">` : icon('layers')}</div>
          <div class="body"><div class="title">${esc(c.title)}${c.state === 'followed' ? `<span class="badge ok">${t('Déjà ajoutée')}</span>` : c.state === 'modified' ? `<span class="badge warn">${t('Modifiée : tes changements seront perdus')}</span>` : ''}</div>
          <div class="meta"><span class="badge">${esc(typeLabel(c.type))}</span> ${t('{n} groupe(s)', { n: c.folders })}</div></div></label>`)
        .join('')}</div>
      ${profiles.length ? `<div class="field"><label>${t('Visible pour')}</label><div class="chips" id="colFor">${profileChips(profiles)}</div></div>` : ''}
    </div>`,
    onOk: async (form) => {
      const ids = $$('#colPick input:checked', form).map((x) => x.value);
      if (!ids.length) throw new Error(t('Choisis au moins une bibliothèque'));
      return api('POST', '/collections/builtin', { ids, profiles: chosenChips($('#colFor', form) || form) });
    }
  });
  bindChips($('#colFor'));
  const r = await done;
  if (r) toast(t('{n} bibliothèque(s) ajoutée(s)', { n: r.added }));
  return r;
}

/** Ajoute a un profil des bibliotheques du serveur, ou fournies avec Stremfin. */
async function addDialog(profileId, button) {
  const list = await busy(button, () => api('GET', `/profiles/${profileId}/collections`));
  if (!list) return null;
  if (!list.length) return toast(t('Ce profil a déjà toutes les bibliothèques disponibles')), null;
  const cover = (c) => (c.id ? themeThumb(c) : esc(c.cover || ''));
  const done = modal({
    title: t('Ajouter une bibliothèque'),
    lead: t('Elles s’ajoutent à ce profil seulement, et peuvent ensuite être modifiées ou retirées sans rien changer aux autres.'),
    okLabel: t('Ajouter'),
    wide: true,
    body: `<div class="list col-pick" id="colPick">${list
      .map((c, i) => `<label class="item"><input type="checkbox" value="${i}">
        <div class="col-thumb">${icon('layers')}${cover(c) ? `<img src="${cover(c)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div>
        <div class="body"><div class="title">${esc(c.title)}</div><div class="meta"><span class="badge">${esc(typeLabel(c.type))}</span> ${t('{n} groupe(s)', { n: c.folders })}</div></div></label>`)
      .join('')}</div>`,
    onOk: async (form) => {
      const picked = $$('#colPick input:checked', form).map((x) => list[Number(x.value)]);
      if (!picked.length) throw new Error(t('Choisis au moins une bibliothèque'));
      const r = await api('POST', `/profiles/${profileId}/collections/add`, { ids: picked.flatMap((c) => c.id || []), rawIds: picked.flatMap((c) => c.rawId || []) });
      toast(t('{n} bibliothèque(s) ajoutée(s)', { n: picked.length }));
      return r;
    }
  });
  return done;
}

/** Copie ou deplace un groupe vers une autre bibliotheque. targets : [{ id, title }] ; url : route de son theme. */
async function transferDialog(folder, targets, url) {
  const r = await modal({
    title: t('Copier ou déplacer « {name} »', { name: folder.title }),
    lead: t('Le groupe garde ses listes et son image.'),
    okLabel: t('Valider'),
    body: `<div class="stack"><div class="field"><label>${t('Vers')}</label><select name="to">${targets.map((x) => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join('')}</select></div>
      <label class="row"><input type="checkbox" name="move"> ${t('Le retirer de sa bibliothèque actuelle')}</label></div>`,
    onOk: (f) => api('POST', `${url}/groups/${encodeURIComponent(folder.id)}/transfer`, { to: f.to.value, move: f.move.checked })
  });
  if (r) toast(t('Groupe enregistré'));
  return r;
}
