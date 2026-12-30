'use strict';
// Page Bibliotheques : tout ce que montrent les apps (Plex, Jellyfin, Emby), regle au meme endroit.
// Une carte par bibliotheque : Films, Series, celles a theme (« Streaming · Films »), TV en direct et
// Replay. Une bibliotheque est faite de groupes, une rangee dans Plex et une collection dans les
// trois apps ; un groupe, de listes (themes.js).
// Page de l'admin (organisation par defaut), et onglet Bibliotheques d'un profil : la, tout changement
// ne concerne que ce profil, qui recoit sa version de ce qu'il modifie.
// esc, $, $$, api, busy, toast, icon, toggle, handleBtn, sortable, modal, head, t, typeLabel,
// state, PAGES : app.js.

/** Editeur des bibliotheques d'un profil (ou de l'organisation par defaut) dans `el`. */
async function librariesEditor(el, profileId) {
  let data = await api('GET', `/profiles/${profileId}/libraries`);
  if (!data) return null;
  const isDefault = profileId === 'default';
  const profiles = isDefault ? (await api('GET', '/profiles')) || [] : [];
  // Copie de travail : l'organisation part avec "Enregistrer" ; images et contenu, tout de suite.
  let work;
  let original;
  let selected;

  // ---- Cartes et groupes ------------------------------------------------------------------------

  const nameOf = (x) => x.name || x.defaultName;
  const rowsJson = (rows) => JSON.stringify(rows.map((r) => [r.id, r.name, !!r.hidden]));

  /** Groupes d'un theme : dans l'ordre des apps, puis ceux qui n'y sont pas (aucune liste utilisable). */
  const themeGroups = (theme, lib) => {
    const rows = lib?.rows || [];
    const at = (f) => {
      const i = rows.findIndex((r) => r.id === f.id);
      return i < 0 ? rows.length : i;
    };
    return [...theme.folders]
      .sort((x, y) => at(x) - at(y))
      .map((f) => {
        const own = rows.find((r) => r.id === f.id);
        return { id: f.id, folderId: f.id, name: own?.name || '', defaultName: f.title, hidden: !!own?.hidden, lists: f.sources.length, broken: f.sources.some((x) => x.broken) };
      });
  };

  /** Carte d'un theme : la meme pour celui du serveur et pour la version qu'en a ce profil. */
  const cardId = (theme) => `theme:${theme.from || theme.id}`;

  /** Une carte par bibliotheque. lib : ce que voient les apps (null : theme vide, ou donne a personne). */
  const cardsOf = (d) => {
    const cards = d.libraries.map((l) => {
      const lib = { key: l.key, name: l.name, defaultName: l.defaultName, hidden: l.hidden, latest: l.latest, image: l.image, preview: l.preview, active: l.active, rows: l.rows };
      if (l.kind !== 'theme') return { id: l.key, kind: l.kind, type: l.type, lib, sagas: l.sagas ? { ...l.sagas } : null, groups: l.rows.map((r) => ({ ...r })) };
      const theme = d.themes.find((x) => x.id === l.colId);
      return { id: cardId(theme), kind: 'theme', type: l.type, theme, lib, groups: themeGroups(theme, lib) };
    });
    for (const x of d.themes) if (!cards.some((c) => c.id === cardId(x))) cards.push({ id: cardId(x), kind: 'theme', type: x.type, theme: x, lib: null, groups: themeGroups(x, null) });
    for (const c of cards) c.before = rowsJson(c.groups);
    return cards;
  };

  const snapshot = () => JSON.stringify({ cards: work.cards.map((c) => [c.id, c.lib && [c.lib.name, c.lib.hidden, c.lib.latest], c.sagas?.enabled, rowsJson(c.groups)]), search: work.search.map((s) => s.enabled) });
  const reset = (d) => {
    data = d;
    work = { cards: cardsOf(d), search: d.search.map((s) => ({ ...s })) };
    work.order = work.cards.map((c) => c.id).join();
    original = snapshot();
    if (!work.cards.some((c) => c.id === selected)) selected = work.cards[0]?.id;
  };
  reset(data);
  const dirty = () => snapshot() !== original;
  const cardOf = (id) => work.cards.find((c) => c.id === id);
  const titleOf = (c) => (c.lib ? nameOf(c.lib) : c.theme.title);
  const shownGroups = (c) => c.groups.filter((g) => !g.hidden).length;

  /** Relit le serveur (image ou contenu change) sans perdre ce qui n'est pas encore enregistre. */
  const reload = async (pick = null) => {
    const fresh = await api('GET', `/profiles/${profileId}/libraries`);
    if (!fresh || !el.isConnected) return;
    const old = dirty() ? work : null;
    reset(fresh);
    if (old) {
      const at = (list, id) => {
        const i = list.findIndex((x) => x.id === id);
        return i < 0 ? list.length : i;
      };
      work.cards.sort((a, b) => at(old.cards, a.id) - at(old.cards, b.id));
      for (const c of work.cards) {
        const o = old.cards.find((x) => x.id === c.id);
        if (!o) continue;
        if (c.lib && o.lib) Object.assign(c.lib, { name: o.lib.name, hidden: o.lib.hidden, latest: o.lib.latest });
        if (c.sagas && o.sagas) c.sagas.enabled = o.sagas.enabled;
        c.groups.sort((a, b) => at(o.groups, a.id) - at(o.groups, b.id));
        for (const g of c.groups) {
          const x = o.groups.find((y) => y.id === g.id);
          if (x) Object.assign(g, { name: x.name, hidden: x.hidden });
        }
      }
      for (const s of work.search) s.enabled = old.search.find((x) => x.id === s.id)?.enabled ?? s.enabled;
    }
    if (pick && cardOf(pick)) selected = pick;
    draw();
  };

  // ---- Contenu ---------------------------------------------------------------------------------------

  /** Routes du contenu : pour tous les profils (page de l'admin), ou pour ce profil seulement. */
  const base = isDefault ? '/collections' : `/profiles/${profileId}/collections`;
  /** Theme d'un groupe fait de listes : celui de la carte, ou celui, reserve, de Films et Series. */
  const themeFor = (c) => (c.kind === 'theme' ? c.theme : data.main);
  const urlOf = (theme) => `${base}/${encodeURIComponent(theme.id)}`;
  const canEditCard = (c) => c.kind !== 'live';
  /** Contenu encore commun aux profils : le changer ici donne sa version a celui-ci. */
  const isShared = (c) => !isDefault && canEditCard(c) && !themeFor(c).own;
  const lists = (c, only) => themeDialog({ theme: themeFor(c), only, type: c.type, base, scope: profileId, tmdb: data.tmdb });

  // ---- Affichage ------------------------------------------------------------------------------------

  const thumbOf = (c) => (c.lib ? c.lib.preview : themeThumb(c.theme));
  const badges = (c) => {
    if (c.kind === 'live') {
      const off = c.lib.active === false;
      return `<span class="badge accent">IPTV</span>${off ? `<span class="badge warn">${c.type === 'replay' ? t('Aucune chaîne avec replay') : t('Aucune chaîne')}</span>` : ''}`;
    }
    const n = shownGroups(c);
    return `<span class="badge">${esc(typeLabel(c.type))}</span><span class="badge ${n ? '' : 'warn'}">${esc(n ? t('{n} groupe(s)', { n }) : t('Aucun groupe'))}</span>
      ${c.theme?.owner && !c.theme.own ? `<span class="badge accent">${esc(t('Privée · {name}', { name: c.theme.ownerName }))}</span>` : c.theme?.own ? `<span class="badge accent">${c.theme.copy ? t('Modifiée') : t('Privée')}</span>` : ''}
      ${isDefault && c.theme && !c.theme.owner && !c.theme.profiles.length && !c.theme.versions.length ? `<span class="badge warn">${t('Visible pour personne')}</span>` : ''}${c.sagas?.enabled ? `<span class="badge">${t('Sagas')}</span>` : ''}`;
  };
  const cardItem = (c) => {
    const on = !!c.lib && !c.lib.hidden;
    const img = thumbOf(c);
    return `<div class="item ${c.lib && !on ? 'off' : ''} ${c.id === selected ? 'selected' : ''}" data-key="${esc(c.id)}">
      ${handleBtn(work.cards.length < 2)}
      <button type="button" class="lib-thumb" data-pick="${esc(c.id)}" aria-label="${esc(titleOf(c))}">${icon('layers')}${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}</button>
      <div class="body" data-pick="${esc(c.id)}" style="cursor:pointer"><div class="title">${esc(titleOf(c))}</div><div class="meta">${badges(c)}</div></div>
      <div class="actions">${c.lib ? `<label class="row small muted" style="gap:6px" title="${esc(t('Bibliothèque visible dans les apps'))}">${t('Apps')} ${toggle(`data-shown="${esc(c.id)}" aria-label="${esc(t('Visible dans les apps'))}"`, on)}</label>` : ''}</div></div>`;
  };

  /** La bibliotheque telle que la voient les apps : image, nom, visible, rangee d'accueil. */
  const appItem = (c) => `<div class="item lib-half ${c.lib.hidden ? 'off' : ''}">
      <button type="button" class="col-mini" id="libImage" title="${esc(t("Changer l'image"))}" aria-label="${esc(t("Changer l'image"))}">${icon('camera')}${c.lib.preview ? `<img src="${esc(c.lib.preview)}" alt="" loading="lazy">` : ''}</button>
      <div class="body"><input class="inline-name" id="libName" value="${esc(c.lib.name)}" placeholder="${esc(c.lib.defaultName)}" maxlength="60" aria-label="${esc(t('Nom dans les apps'))}"></div>
      <div class="actions"><label class="row small muted" style="gap:6px" title="${esc(t('Bibliothèque visible dans les apps'))}">${t('Apps')} ${toggle(`id="libShown" aria-label="${esc(t('Visible dans les apps'))}"`, !c.lib.hidden)}</label>
        ${c.kind === 'live' ? '' : `<label class="row small muted" style="gap:6px" title="${esc(t("Rangée de la bibliothèque sur l'accueil des apps"))}">${t('Accueil')} ${toggle(`id="libLatest" aria-label="${esc(t("Rangée sur l'accueil"))}"`, c.lib.latest)}</label>`}</div></div>`;

  const iconBtn = (attr, id, ic, label) => `<button type="button" class="btn ghost icon-only sm" ${attr}="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(ic)}</button>`;
  // Ordre des titres des groupes faits de listes : enregistre tout de suite.
  const sortOptions = (mixed, value) => [
    ['', mixed ? 'Listes mélangées' : 'Ordre de la liste'], ['popular', 'Populaires'], ['recent', 'Nouveautés'], ['rating', 'Mieux notés'], ['oldest', 'Plus anciens'], ['name', 'De A à Z']
  ].map(([v, label]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${esc(t(label))}</option>`).join('');
  const sortMenu = (g, folder) => `<select class="lib-sort" data-gsort="${esc(g.id)}" title="${esc(t('Ordre des titres'))}" aria-label="${esc(`${t('Ordre des titres')} : ${nameOf(g)}`)}">${sortOptions(folder.sources.length > 1, folder.sort)}</select>`;
  /** Groupes de la carte dont l'ordre se choisit, et leur ordre commun (null : ils different). */
  const sortables = (c) => c.groups.map((g) => g.folderId && themeFor(c).folders.find((f) => f.id === g.folderId)).filter((f) => f?.sortable);
  const commonSort = (list) => (list.every((f) => f.sort === list[0].sort) ? list[0].sort : null);
  /** Meme ordre pour tous les groupes de la bibliotheque ; "Personnalise" s'ils different. */
  const allSortMenu = (c) => {
    const list = canEditCard(c) ? sortables(c) : [];
    if (list.length < 2) return '';
    const value = commonSort(list);
    return `<div class="setting"><div class="text"><b>${t('Ordre des titres')}</b><span>${t('Le même pour tous les groupes. Chaque groupe peut aussi avoir le sien.')}</span></div>
      <div class="control"><select id="libSort" aria-label="${esc(t('Ordre des titres'))}">${value === null ? `<option value="custom" selected disabled>${esc(t('Personnalisé'))}</option>` : ''}${sortOptions(list.some((f) => f.sources.length > 1), value)}</select></div></div>`;
  };
  const groupItem = (c, g) => {
    const edit = canEditCard(c) && !!g.folderId;
    const folder = edit && themeFor(c).folders.find((f) => f.id === g.folderId);
    // Image : choisie avec le theme pour un groupe fait de listes, dans l'organisation pour un catalogue.
    const img = g.folderId ? themeThumb(themeFor(c), g.folderId) : g.preview;
    const meta = c.kind === 'theme' ? (g.lists ? `<span class="small faint">${esc(t('{n} liste(s)', { n: g.lists }))}</span>` : `<span class="badge warn">${t('Aucune liste')}</span>`) : `<span class="badge ${g.source === 'TMDB' ? 'accent' : ''}">${esc(g.source || t('Groupe ajouté'))}</span>`;
    return `<div class="item lib-group ${g.hidden ? 'off' : ''}" data-key="${esc(g.id)}">
      ${handleBtn(c.groups.length < 2)}
      ${toggle(`data-row="${esc(g.id)}" aria-label="${esc(t('Afficher le groupe'))}"`, !g.hidden)}
      ${edit || !g.folderId ? `<button type="button" class="col-mini" data-gimg="${esc(g.id)}" title="${esc(t("Changer l'image"))}" aria-label="${esc(`${t("Changer l'image")} : ${nameOf(g)}`)}">${icon('camera')}${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}</button>` : `<span class="col-mini">${icon('layers')}<img src="${esc(img)}" alt="" loading="lazy"></span>`}
      <div class="body"><input class="inline-name" data-rowname="${esc(g.id)}" value="${esc(g.name)}" placeholder="${esc(g.defaultName)}" maxlength="60" aria-label="${esc(t('Nom du groupe'))}">
        <div class="meta">${meta}${folder?.sortable ? sortMenu(g, folder) : ''}${g.broken ? `<span class="badge warn">${t('Addon introuvable')}</span>` : ''}</div></div>
      ${edit ? `<div class="actions">${iconBtn('data-glists', g.id, 'pencil', t('Listes du groupe'))}${iconBtn('data-gmove', g.id, 'copy', t('Copier ou déplacer'))}${iconBtn('data-grm', g.id, 'trash', t('Supprimer le groupe'))}</div>` : ''}</div>`;
  };

  const detail = (c) => {
    if (!c) return `<div class="card empty">${icon('layers')}<p>${t('Aucune bibliothèque.')}</p></div>`;
    const x = c.theme;
    const edit = canEditCard(c);
    const lead =
      c.kind === 'live'
        ? c.type === 'replay' ? t('Un dossier par chaîne qui a du replay (archive des programmes passés).') : t('Les chaînes des sources IPTV du profil, avec le guide des programmes.')
        : c.kind === 'main'
          ? t('Un groupe par catalogue. Masquer un catalogue le désactive aussi pour la recherche.')
          : c.type === 'series' ? t('Bibliothèque de séries, faite de groupes de listes.') : t('Bibliothèque de films, faite de groupes de listes.');
    // Retour a la version de Stremfin (page de l'admin), ou a celle du serveur (version d'un profil).
    const restore = isDefault ? x?.restorable && t('Version de Stremfin') : (x ? x.from : edit && data.main.own) && t('Version du serveur');
    const buttons = `${restore ? `<button type="button" class="btn sm" id="thRestore">${icon('refresh')}${restore}</button>` : ''}${x ? `<button type="button" class="btn sm danger" id="thDelete">${icon(isDefault || x.own ? 'trash' : 'x')}${isDefault || x.own ? t('Supprimer') : t('Retirer')}</button>` : ''}`;
    const head = buttons ? `<div class="row">${buttons}</div>` : '';
    const note = isDefault || !edit ? '' : isShared(c) ? t('Change ce que tu veux : le contenu modifié ici ne vaut que pour ce profil, les autres gardent l’original.') : themeFor(c).copy || c.kind === 'main' ? t('Version propre à ce profil : elle ne suit plus celle du serveur.') : '';
    const shared = note ? `<p class="small lib-note" style="margin-top:12px">${note}</p>` : '';
    const live = c.kind === 'live' ? `<p class="small faint" style="margin-top:12px">${t('Les chaînes et leurs groupes se règlent dans la page TV en direct.')}</p>` : '';
    return `<div class="card" id="libDetail">
      <div class="card-head"><div><h2>${esc(titleOf(c))}</h2><p>${esc(lead)}</p></div></div>${head}${shared}
      ${c.lib ? `<h3 class="lib-sub">${t('Dans les apps')}</h3><div class="list">${appItem(c)}</div>` : c.groups.length ? '' : `<p class="small muted">${t('Ajoute un premier groupe : la bibliothèque apparaîtra alors dans les apps.')}</p>`}
      ${isDefault && x && !x.owner ? `<h3 class="lib-sub">${t('Visible pour')}</h3><div class="chips" id="thFor">${profileChips(profiles, (p) => x.profiles.includes(p.id), (p) => x.versions.includes(p.id))}</div>` : ''}
      ${c.sagas ? `<div class="setting"><div class="text"><b>${t('Sagas')}</b><span>${t('Ajoute les sagas TMDB (Star Wars, Dune…) aux collections de cette bibliothèque, après ses groupes.')}</span></div><div class="control">${toggle('id="libSagas"', c.sagas.enabled)}</div></div>` : ''}
      ${live || `<div class="row lib-sub-row"><h3 class="lib-sub">${t('Groupes')}</h3>${edit ? `<button type="button" class="btn sm" id="grNew">${icon('plus')}${t('Nouveau groupe')}</button>` : ''}</div>
      <p class="small faint" style="margin:-2px 0 10px">${t('Une rangée dans Plex, une collection dans Plex, Emby et Jellyfin. Glisse les poignées pour changer l’ordre, clique sur un nom pour le changer.')}</p>
      ${allSortMenu(c)}
      ${c.groups.length ? `<div class="list" id="rowList">${c.groups.map((g) => groupItem(c, g)).join('')}</div>` : `<div class="empty">${icon('layers')}<p>${t('Aucun groupe.')}</p></div>`}`}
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
        <div class="card-head"><div><h2>${t('Bibliothèques')}</h2><p>${t('Ce que voient les apps, dans cet ordre. Clique sur une bibliothèque pour régler ses groupes.')}</p></div></div>
        <div class="row" style="margin-bottom:12px"><button type="button" class="btn primary" id="libNew">${icon('plus')}${t('Nouvelle bibliothèque')}</button>
          <button type="button" class="btn" id="libBuiltin">${icon('layers')}${isDefault ? t('Bibliothèques de Stremfin') : t('Ajouter une bibliothèque')}</button></div>
        <div class="list" id="libsList">${work.cards.map(cardItem).join('')}</div>
        <p class="small faint" style="margin-top:10px">${t('« Apps » : bibliothèque visible dans les apps. TV en direct et Replay : apps Jellyfin et Emby.')}</p>
      </div>
      <div>${detail(cardOf(selected))}${searchCard()}</div>
    </div>
    <div class="savebar ${dirty() ? '' : 'hidden'}" id="libsSave"><span>${t('Modifications non enregistrées')}</span><div class="row"><button class="btn ghost" id="libsCancel">${t('Annuler')}</button><button class="btn primary" id="libsDo">${t('Enregistrer')}</button></div></div>`;
    bind();
  };

  const refreshBar = () => $('#libsSave').classList.toggle('hidden', !dirty());

  // ---- Actions --------------------------------------------------------------------------------------

  const bindList = () => {
    const list = $('#libsList');
    sortable(list, (keys) => {
      work.cards.sort((a, b) => keys.indexOf(a.id) - keys.indexOf(b.id));
      draw();
    });
    list.addEventListener('change', (e) => {
      const c = cardOf(e.target.dataset.shown);
      if (!c) return;
      c.lib.hidden = !e.target.checked;
      draw();
    });
    list.addEventListener('click', (e) => {
      const pick = e.target.closest('[data-pick]');
      if (!pick || pick.dataset.pick === selected) return;
      selected = pick.dataset.pick;
      draw();
      // Sur un petit ecran, le detail est sous la liste.
      if (window.innerWidth <= 1100) $('#libDetail')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('#libNew').onclick = async () => {
      const r = await themeDialog({ base, scope: profileId, tmdb: data.tmdb, profiles: isDefault ? profiles : null });
      if (!r) return;
      toast(t('Bibliothèque créée'));
      const before = new Set(data.themes.map((x) => x.id));
      await reload();
      const added = data.themes.find((x) => !before.has(x.id));
      if (added) {
        selected = cardId(added);
        draw();
      }
    };
    $('#libBuiltin').onclick = async (e) => {
      if (await (isDefault ? builtinDialog(profiles, e.currentTarget) : addDialog(profileId, e.currentTarget))) reload();
    };
  };

  const bindTheme = (c) => {
    const x = c.theme;
    bindChips($('#thFor'), async (chip) => {
      const ok = await busy(null, () => api('PUT', `/collections/${encodeURIComponent(x.id)}/profiles`, { profiles: chosenChips($('#thFor')) }), t('Profils mis à jour'));
      if (ok) reload();
      else chip.classList.toggle('on');
    });
    $('#thDelete').onclick = async () => {
      const gone = isDefault || x.own;
      const text = isDefault
        ? t('Elle disparaît des apps de tous les profils qui l’ont, avec ses groupes et leurs images.')
        : !x.own
          ? t('Elle disparaît des apps de ce profil seulement. Tu peux la remettre avec « Ajouter une bibliothèque ».')
          : x.from
            ? t('La version de ce profil est supprimée. Celle du serveur pourra être remise avec « Ajouter une bibliothèque ».')
            : t('Elle disparaît des apps, avec ses groupes et leurs images.');
      if (!(await confirmDialog(gone ? t('Supprimer « {name} » ?', { name: x.title }) : t('Retirer « {name} » ?', { name: x.title }), text, gone ? t('Supprimer') : t('Retirer'), true))) return;
      if (await busy(null, () => api('DELETE', urlOf(x)), gone ? t('Bibliothèque supprimée') : t('Bibliothèque retirée'))) reload();
    };
  };

  const bindRestore = (c) => {
    const x = themeFor(c);
    if ($('#thRestore')) $('#thRestore').onclick = async () => {
      const [title, text] = isDefault
        ? [t('Revenir à la version de Stremfin ?'), t('Les groupes et les listes de « {name} » redeviennent ceux de Stremfin : tes changements de contenu sont perdus.', { name: x.title })]
        : [t('Revenir à la version du serveur ?'), c.kind === 'main'
          ? t('Les groupes ajoutés à Films et à Séries redeviennent ceux du serveur : les changements faits pour ce profil sont perdus.')
          : t('Les groupes et les listes de « {name} » redeviennent ceux du serveur : les changements faits pour ce profil sont perdus.', { name: x.title })];
      if (!(await confirmDialog(title, text, t('Revenir'), true))) return;
      const ok = isDefault
        ? await busy(null, () => api('POST', '/collections/builtin', { ids: [x.rawId] }), t('Version de Stremfin rétablie'))
        : await busy(null, () => api('POST', `${urlOf(x)}/restore`), t('Version du serveur rétablie'));
      if (ok) reload();
    };
  };

  /** Image d'une bibliotheque (une moitie) ou d'un catalogue : propre a cette organisation. */
  const layoutPicture = async (key, name, { preview, custom, gen, note }) => {
    const q = `key=${encodeURIComponent(key)}`;
    const route = `/profiles/${profileId}/library-image`;
    if (await pictureDialog({ name, lead: t(PICTURE_FORMAT), note, preview, custom, url: `${route}?${q}`, gen: gen ? `${route}/generate?${q}` : null, resetLabel: t("Revenir à l'image automatique") })) reload();
  };

  const bindDetail = (c) => {
    const box = $('#libDetail');
    const groupOf = (id) => c.groups.find((g) => g.id === id);
    box.addEventListener('error', (e) => e.target.tagName === 'IMG' && e.target.remove(), true);
    box.addEventListener('change', async (e) => {
      const { row, gsort } = e.target.dataset;
      if (gsort || e.target.id === 'libSort') {
        const theme = themeFor(c);
        const folders = gsort ? [theme.folders.find((f) => f.id === groupOf(gsort).folderId)] : sortables(c);
        const sort = e.target.value;
        const ok = await busy(null, () => api('PUT', `${urlOf(theme)}/sort`, { groups: folders.map((f) => f.id), sort }), t('Ordre enregistré'));
        // Le profil vient peut-etre de recevoir sa version : on relit.
        if (ok && isShared(c)) return reload();
        if (ok) folders.forEach((f) => (f.sort = sort));
        if (box.isConnected) draw();
        return;
      }
      if (e.target.id === 'libShown') c.lib.hidden = !e.target.checked;
      else if (e.target.id === 'libLatest') c.lib.latest = e.target.checked;
      else if (row) groupOf(row).hidden = !e.target.checked;
      else if (e.target.id === 'libSagas') c.sagas.enabled = e.target.checked;
      else return;
      draw();
    });
    box.addEventListener('input', (e) => {
      const { rowname } = e.target.dataset;
      const x = e.target.id === 'libName' ? c.lib : rowname ? groupOf(rowname) : null;
      if (!x) return;
      x.name = e.target.value.trim() === x.defaultName ? '' : e.target.value;
      if (x === c.lib) {
        $('h2', box).textContent = nameOf(x);
        $(`#libsList .item[data-key="${CSS.escape(c.id)}"] .title`).textContent = nameOf(x);
      }
      refreshBar();
    });
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('#libImage, [data-gimg], [data-glists], [data-gmove], [data-grm]');
      if (!b) return;
      const { gimg, glists, gmove, grm } = b.dataset;
      if (b.id === 'libImage') {
        const h = c.lib;
        const provided = c.kind === 'theme' && /^\/stremfin\/collections\//.test(c.theme.ownImage || '');
        const note = provided ? t('Sans image choisie : celle fournie avec Stremfin.') : c.kind === 'live' ? t('Sans image choisie, Stremfin la génère avec les logos des chaînes et le nom.') : c.kind === 'theme' ? t('Sans image choisie, Stremfin la génère avec les jaquettes et le nom.') : t('Sans image choisie : celle du premier groupe.');
        return layoutPicture(h.key, nameOf(h), { preview: h.preview, custom: h.image || ((isDefault || c.theme?.own) && c.theme?.image), gen: h.active !== false && !h.hidden, note });
      }
      const g = groupOf(gimg || glists || gmove || grm);
      const theme = themeFor(c);
      const folder = theme.folders.find((f) => f.id === g.folderId);
      if (gimg && !g.folderId) return layoutPicture(g.id, nameOf(g), { preview: g.preview, custom: g.image, gen: !g.hidden, note: t('Sans image choisie, Stremfin la génère avec les jaquettes et le nom.') });
      if (gimg) return (await themePicture(theme, g.folderId, urlOf(theme), isDefault)) && reload();
      if (glists) {
        if (await lists(c, g.folderId)) {
          toast(t('Groupe enregistré'));
          reload();
        }
        return;
      }
      if (gmove) {
        const others = data.themes.filter((x) => x !== theme && x.type === c.type).map((x) => ({ id: x.id, title: x.title }));
        const targets = [...(c.kind === 'theme' ? [{ id: MAIN_THEME, title: typeLabel(c.type) }] : []), ...others];
        if (!targets.length) return toast(t('Aucune autre bibliothèque où le mettre'), true);
        if (await transferDialog(folder, targets, urlOf(theme))) reload();
        return;
      }
      if (!(await confirmDialog(t('Supprimer le groupe « {name} » ?', { name: nameOf(g) }), t('Il disparaît des apps, avec son image et ses listes.'), t('Supprimer'), true))) return;
      const body = themeBody(theme, theme.folders.filter((f) => f !== folder));
      if (await busy(null, () => api('PUT', urlOf(theme), body), t('Groupe supprimé'))) reload();
    });
    if ($('#rowList')) sortable($('#rowList'), (keys) => {
      c.groups.sort((a, b) => keys.indexOf(a.id) - keys.indexOf(b.id));
      draw();
    });
    if ($('#grNew')) $('#grNew').onclick = async () => {
      if (!(await lists(c, 'new'))) return;
      toast(t('Groupe ajouté'));
      reload();
    };
    if (c.kind === 'theme') bindTheme(c);
    bindRestore(c);
  };

  const save = async (button) => {
    const libraries = {};
    for (const c of work.cards) {
      // Groupes envoyes seulement s'ils ont change.
      const changed = rowsJson(c.groups) !== c.before;
      if (!c.lib) continue;
      const mine = new Set(c.lib.rows.map((r) => r.id));
      libraries[c.lib.key] = {
        name: c.lib.name,
        hidden: c.lib.hidden,
        latest: c.lib.latest,
        sagas: c.sagas ? c.sagas.enabled : undefined,
        rows: changed ? c.groups.filter((g) => mine.has(g.id)).map((g) => ({ id: g.id, name: g.name, hidden: g.hidden })) : undefined
      };
    }
    const moved = work.cards.map((c) => c.id).join() !== work.order;
    const body = { order: moved ? work.cards.flatMap((c) => (c.lib ? [c.lib.key] : [])) : undefined, libraries, search: Object.fromEntries(work.search.map((s) => [s.id, s.enabled])) };
    const r = await busy(button, () => api('PUT', `/profiles/${profileId}/libraries`, body), t('Bibliothèques enregistrées'));
    if (!r) return;
    reset(r);
    draw();
  };

  const bind = () => {
    if ($('#libsReset')) $('#libsReset').onclick = async (e) => {
      if (!(await confirmDialog(t("Revenir à l'organisation par défaut ?"), t('Les bibliothèques de ce profil reprennent l’ordre, les noms, les images et les groupes par défaut. Ses propres réglages sont gardés mais ne servent plus.'), t('Revenir au défaut')))) return;
      const r = await busy(e.currentTarget, () => api('POST', `/profiles/${profileId}/libraries/reset`), t('Organisation par défaut'));
      if (r) {
        reset(r);
        draw();
      }
    };
    bindList();
    $('#libsList').addEventListener('error', (e) => e.target.tagName === 'IMG' && e.target.remove(), true);
    if (cardOf(selected)) bindDetail(cardOf(selected));
    $('#libsCancel').onclick = () => {
      reset(data);
      draw();
    };
    $('#libsDo').onclick = (e) => save(e.currentTarget);
  };

  el.addEventListener('change', (e) => {
    const id = e.target.dataset?.search;
    if (!id) return;
    work.search.find((s) => s.id === id).enabled = e.target.checked;
    e.target.closest('.item').classList.toggle('off', !e.target.checked);
    refreshBar();
  });
  draw();
  return { reload };
}

// Page "Bibliotheques" (admin) : organisation par defaut, suivie par tous les profils qui ne l'ont
// pas personnalisee, puis la liste des profils qui ont la leur.
PAGES.libraries = async (main) => {
  main.innerHTML = `${head(t('Bibliothèques'), t('Les bibliothèques, leurs groupes et leurs listes, pour toutes les apps. Chaque profil suit cette organisation, ou la personnalise depuis son espace.'))}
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
        if (!(await confirmDialog(t('« {name} » revient à l’organisation par défaut ?', { name: b.dataset.name }), t('Les bibliothèques de ce profil reprennent l’ordre, les noms, les images et les groupes par défaut. Ses propres réglages sont gardés mais ne servent plus.'), t('Revenir au défaut')))) return;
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

/** Contenus possibles de la banniere des apps Emby : tendances, reprises ou une bibliotheque. */
function spotlightOptions(libs) {
  const now = state.settings.embySpotlightSource || 'movies';
  const opt = (v, label) => `<option value="${esc(v)}" ${v === now ? 'selected' : ''}>${esc(label)}</option>`;
  const lost = now.startsWith('lib:') && !libs.some((l) => l.key === now);
  return `${opt('movies', t('Films tendance'))}${opt('series', t('Séries tendance'))}${opt('mixed', t('Films et séries tendance'))}${opt('resume', t('Mes reprises'))}${lost ? opt(now, t('Bibliothèque introuvable')) : ''}
    ${libs.length ? `<optgroup label="${esc(t('Bibliothèques'))}">${libs.map((l) => opt(l.key, l.name)).join('')}</optgroup>` : ''}`;
}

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
      ${profileId === 'default' ? `<div class="setting" style="margin-top:14px"><div class="text"><b>${t('Bannière dans les apps Emby')}</b><span>${t("Grande bannière en haut de l'accueil des apps Emby récentes. L'accueil d'Emby se règle alors ici, plus dans l'app. Ferme et rouvre l'app pour voir le changement.")}</span></div>
        <div class="control">${toggle('id="embySpotlight"', !!state.settings.embySpotlight)}</div></div>
        <div class="setting ${state.settings.embySpotlight ? '' : 'hidden'}" id="embySpotlightContent"><div class="text"><b>${t('Contenu de la bannière')}</b><span>${t('Reprises vides ou bibliothèque absente du profil : films tendance. Les tendances nécessitent une clé TMDB.')}</span></div>
        <div class="control"><select id="embySpotlightSource" aria-label="${esc(t('Contenu de la bannière'))}">${spotlightOptions(data.spotlightLibraries || [])}</select></div></div>` : ''}
      <p class="small faint" style="margin-top:12px">${t("Les apps appliquent la disposition au prochain chargement de l'accueil. Si l'utilisateur la change dans l'app, elle est reprise ici.")}</p>
    </div>
    <div class="savebar ${dirty() ? '' : 'hidden'}" id="jfHomeSave"><span>${t('Accueil Jellyfin et Emby non enregistré')}</span><div class="row"><button class="btn ghost" id="jfHomeCancel">${t('Annuler')}</button><button class="btn primary" id="jfHomeDo">${t('Enregistrer')}</button></div></div>`;
    bind();
  };

  const bind = () => {
    const q = (s) => el.querySelector(s);
    // Banniere d'Emby : reglages du serveur, enregistres tout de suite (la disposition en cours reste telle quelle).
    const saveBanner = async (patch) => {
      const r = await api('PUT', '/settings', patch).catch(() => null);
      if (!r) return false;
      state.settings = r;
      toast(t('Réglages enregistrés'));
      return true;
    };
    if (q('#embySpotlight')) {
      q('#embySpotlight').onchange = async (e) => {
        const box = e.currentTarget;
        if (!(await saveBanner({ embySpotlight: box.checked }))) box.checked = !box.checked;
        q('#embySpotlightContent').classList.toggle('hidden', !box.checked);
      };
      q('#embySpotlightSource').onchange = async (e) => {
        const list = e.currentTarget;
        if (!(await saveBanner({ embySpotlightSource: list.value }))) list.value = state.settings.embySpotlightSource;
      };
    }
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
    <div id="jfHomeEditor"></div>
    <div id="plexHomeEditor" style="margin-top:16px"></div><div id="homeProfiles"></div>`;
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
