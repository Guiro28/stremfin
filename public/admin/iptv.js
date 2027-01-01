'use strict';
// TV en direct (IPTV) : sources Xtream Codes, M3U et portails Stalker, leurs groupes et leurs chaines, sur le modele
// de Polyfin (docs/iptv.md). Admin : page "TV en direct" (sources du serveur, attribuees aux
// profils, et sources privees des utilisateurs). Utilisateur : onglet "TV en direct" de son compte
// (ses propres sources, privees). esc, $, $$, api, busy, modal, toast, icon, toggle, handleBtn,
// sortable, head, ago, num, t, state, go, render, PAGES : app.js.
(() => {
const MODE_LABELS = [
  ['direct', 'Via le serveur (IP du serveur)'],
  ['proxy', 'Via le proxy externe (SOCKS ou HTTP)'],
  ['none', "Lu à la source par l'app (identifiants visibles par l'app)"]
];
// Portail Stalker : a la source, Stremfin ne voit plus les lectures (une seule par adresse MAC, en general).
const STALKER_SOURCE = "Lu à la source par l'app (Stremfin ne contrôle plus le nombre de lectures)";
// relayed : source avec des abonnements de secours, jamais lue a la source.
const modeOptions = (selected, kind, relayed) => MODE_LABELS.filter(([m]) => !(relayed && m === 'none')).map(([m, l]) => [m, m === 'none' && kind === 'stalker' ? STALKER_SOURCE : l]).map(([m, l]) => `<option value="${m}" ${m === selected ? 'selected' : ''}>${esc(t(l))}</option>`).join('');
const kindLabel = (k) => (k === 'xtream' ? t('Compte Xtream') : k === 'stalker' ? t('Portail Stalker') : t('Liste M3U'));

/** Champs avances d'un portail Stalker (a : compte en clair a modifier, sinon ajout). */
function portalFields(a, maxConnections = 1) {
  const input = (name, label, value, attrs = '') =>
    `<div class="field grow"><label>${t(label)}</label><input name="${name}" value="${esc(value || '')}" autocomplete="off" spellcheck="false" ${attrs} placeholder="${esc(t('Optionnel'))}"></div>`;
  return `<p class="small muted">${t('À remplir si ton fournisseur te les a donnés, ou si tu utilises déjà cette adresse MAC dans une box ou une autre app : recopie alors les mêmes valeurs. Certains portails bloquent l’accès si elles changent.')}</p>
    ${input('sn', 'Numéro de série', a?.sn, 'maxlength="100"')}
    <div class="row" style="gap:12px">${input('deviceId', 'Device ID', a?.deviceId, 'maxlength="200"')}${input('deviceId2', 'Device ID 2', a?.deviceId2, 'maxlength="200"')}</div>
    <div class="row" style="gap:12px">${input('boxUser', 'Identifiant', a?.username)}${input('boxPassword', 'Mot de passe', a?.password)}</div>
    <div class="field"><label>${t('Lectures simultanées')}</label><input name="maxConnections" type="number" min="1" max="20" value="${maxConnections}"><span class="help">${t('Pour cet abonnement seulement ; chaque secours a son propre nombre. Presque tous les portails n’en acceptent qu’une par adresse MAC. Un enregistrement en utilise une aussi.')}</span></div>`;
}
/** Compte Xtream : nombre de lectures en meme temps (vide : celui annonce par le fournisseur). */
function connectionsField(chosen, announced) {
  return `<div class="field"><label>${t('Lectures simultanées')}</label><input name="maxConnections" type="number" min="1" max="100" value="${chosen || ''}" placeholder="${esc(announced ? t('Automatique ({n})', { n: announced }) : t('Automatique'))}"><span class="help">${t('Pour cet abonnement seulement ; chaque secours a son propre nombre. Laisse vide pour garder celui annoncé par le fournisseur. Un enregistrement en utilise une aussi.')}</span></div>`;
}
/** Valeurs de ces champs pour l'API. */
function portalValues(f) {
  const out = { maxConnections: Number(f.maxConnections.value) || 1 };
  for (const [name, key] of [['sn', 'sn'], ['deviceId', 'deviceId'], ['deviceId2', 'deviceId2'], ['boxUser', 'username'], ['boxPassword', 'password']]) out[key] = key === 'password' ? f[name].value : f[name].value.trim();
  return out;
}
/** Champs du compte qui ont change (a : compte affiche a l'ouverture). "-" : champ optionnel vide, efface. */
function changedFields(a, values, required) {
  const out = {};
  for (const [k, v] of Object.entries(values)) {
    if (k === 'maxConnections') out[k] = v;
    else if (v !== (a[k] || '')) {
      if (!v && required.includes(k)) throw new Error(t('L’adresse et les identifiants du compte ne peuvent pas être vides.'));
      out[k] = v || '-';
    }
  }
  return out;
}

/** Adresse de base d'une source dans l'interface : admin (#/iptv) ou utilisateur (#/me/iptv). */
const baseHash = () => (state.role === 'admin' ? '#/iptv' : '#/me/iptv');

function dateOnly(ts) {
  return ts ? new Date(ts).toLocaleDateString(UI.locale, { dateStyle: 'medium' }) : '';
}

function accountLine(s) {
  const a = s.account;
  if (!a) return '';
  const parts = [];
  if (a.expires) parts.push(t('expire le {date}', { date: dateOnly(a.expires) }));
  if (a.maxConnections) parts.push(t('{n} connexion(s) simultanée(s)', { n: a.maxConnections }));
  if (a.trial) parts.push(t("compte d'essai"));
  return parts.join(' · ');
}

/** Icone choisie pour une source, sinon une television. */
const sourceImg = (s) => (s.image ? `<img src="${esc(s.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '');
/** La meme, en bouton : un clic la change. */
const sourceLogo = (s, size = '') =>
  `<button type="button" class="addon-logo iptv-logo ${size}" data-icon="${esc(s.id)}" title="${esc(t('Changer l’icône'))}" aria-label="${esc(t('Changer l’icône'))}">${icon('tv')}${sourceImg(s)}<i class="iptv-logo-edit">${icon('camera')}</i></button>`;

/** Carte d'une source, avec la presentation de la page Addons (library.js, library.css). */
function sourceCard(s) {
  const account = [s.host, s.mac, s.username].filter(Boolean).join(' · ');
  const counts = `${t('{shown} chaîne(s) affichée(s) sur {total}', { shown: num(s.counts.shown), total: num(s.counts.channels) })}${s.counts.archive ? ' · ' + t('{n} avec replay', { n: num(s.counts.archive) }) : ''}`;
  return `<article class="addon library-addon"><div class="addon-top">
    <div class="library-addon-identity">${sourceLogo(s)}
      <div class="library-addon-copy">
        <div class="addon-name iptv-name">${esc(s.name)} <span class="faint small">${esc(kindLabel(s.kind))}</span>
          ${s.private ? `<span class="badge" title="${esc(t('Ajoutée par un utilisateur : seul son profil l’utilise'))}">${esc(s.ownerName ? t('Privée · {name}', { name: s.ownerName }) : t('Privée'))}</span>` : ''}
          ${s.refreshing ? `<span class="badge neutral">${esc(t('Téléchargement…'))}</span>` : ''}</div>
        <p class="url" title="${esc(account)}">${esc(account)}</p>
        <p class="iptv-info">${counts} · ${t('mise à jour {when}', { when: ago(s.lastRefresh) })}</p>
        ${accountLine(s) ? `<p class="iptv-info">${esc(accountLine(s))}</p>` : ''}
        ${s.error ? `<p class="iptv-info iptv-error">${icon('alert')}<span>${esc(t(s.error))}</span></p>` : ''}
      </div></div>
    <div class="lib-row-right">${s.private ? '' : window.StremfinLibrary.usageControl(s.id, s.users)}
      <div class="actions">
        <a class="btn sm primary" href="${baseHash()}/${s.id}">${esc(t('Gérer'))}</a>
        ${s.private ? '' : `<button class="btn sm" data-assign="${s.id}">${esc(t('Attribuer'))}</button>`}
        <button class="btn sm" data-refresh="${s.id}" title="${esc(t('Télécharger à nouveau la liste'))}" aria-label="${esc(t('Télécharger à nouveau la liste'))}">${icon('refresh')}</button>
        <button class="btn sm ghost" data-remove="${s.id}">${esc(t('Retirer'))}</button>
      </div></div>
  </div></article>`;
}

/** Fenetre d'ajout en deux etapes : le compte, puis ce qu'on importe et les groupes. */
async function addSourceDialog(view, lead = '') {
  const admin = state.role === 'admin';
  const step1 = await modal({
    title: t('Ajouter une source IPTV'),
    lead: lead || (admin ? t('La source rejoint le serveur ; attribue-la ensuite aux profils.') : t('La source est privée : seul ton profil l’utilise.')),
    okLabel: t('Continuer'),
    wide: true,
    body: `<div class="stack">
      <div class="field"><label>${t('Type de source')}</label><select name="kind"><option value="xtream">${t('Compte Xtream Codes')}</option><option value="m3u">${t('Liste M3U')}</option><option value="stalker">${t('Portail Stalker (adresse MAC)')}</option></select></div>
      <div class="field"><label>${t('Nom')}</label><input name="name" maxlength="80" required placeholder="${esc(t('Mon fournisseur'))}"></div>
      <div data-kind="xtream" class="stack">
        <div class="field"><label>${t('Adresse du serveur')}</label><input name="server" placeholder="http://exemple.com:8080"></div>
        <div class="row" style="gap:12px"><div class="field grow"><label>${t('Identifiant')}</label><input name="username" autocomplete="off"></div>
          <div class="field grow"><label>${t('Mot de passe')}</label><input name="password" type="password" autocomplete="new-password"></div></div>
      </div>
      <div data-kind="m3u" class="stack" hidden>
        <div class="field"><label>${t('Adresse de la liste M3U')}</label><input name="url" placeholder="https://…/liste.m3u"></div>
      </div>
      <div data-kind="stalker" class="stack" hidden>
        <div class="field"><label>${t('Adresse du portail')}</label><input name="portal" placeholder="http://exemple.com:8080/c/"><span class="help">${t('Celle donnée par ton fournisseur, souvent terminée par /c/.')}</span></div>
        <div class="field"><label>${t('Adresse MAC')}</label><input name="mac" autocomplete="off" placeholder="00:1A:79:12:34:56"><span class="help">${t('Celle enregistrée chez ton fournisseur. Ne l’utilise pas en même temps dans une autre box ou une autre app : elles se déconnecteraient l’une l’autre.')}</span></div>
      </div>
      <details><summary class="small">${t('Options avancées')}</summary><div class="stack" style="margin-top:10px">
        <div data-kind="stalker" class="stack" hidden>${portalFields()}</div>
        <div class="field"><label>${t('User agent (optionnel)')}</label><input name="userAgent" placeholder="VLC/3.0.20"><span class="help">${t('Certains fournisseurs n’acceptent que leur app ou VLC.')}</span></div>
        <div class="field"><label>${t('Requêtes du serveur vers le fournisseur')}</label><select name="network"><option value="direct">${t('Par l’IP du serveur')}</option><option value="proxy">${t('Par le proxy externe')}</option></select><span class="help">${t('Listes, guides, fiches, et flux que le serveur relaie ou convertit (client web, FFmpeg, Replay, enregistrements). Proxy externe : pour un fournisseur qui refuse l’IP du serveur. Les apps en « lu à la source » lisent toujours le flux elles-mêmes.')}</span></div>
      </div></details>
    </div>`,
    onOk: async (f) => {
      const kind = f.kind.value;
      const body = { kind, name: f.name.value.trim(), userAgent: f.userAgent.value.trim(), network: f.network.value };
      if (kind === 'xtream') Object.assign(body, { server: f.server.value.trim(), username: f.username.value.trim(), password: f.password.value });
      else if (kind === 'stalker') Object.assign(body, { server: f.portal.value.trim(), mac: f.mac.value.trim() }, portalValues(f));
      else body.url = f.url.value.trim();
      return { body, preview: await api('POST', '/iptv/preview', body) };
    }
  });
  if (!step1) return null;
  return importDialog(step1.body, step1.preview);
}

// Bascule des champs Xtream / M3U / Stalker dans la fenetre d'ajout.
document.addEventListener('change', (e) => {
  if (e.target.name !== 'kind' || !e.target.closest('.modal')) return;
  const form = e.target.closest('form');
  $$('[data-kind]', form).forEach((el) => (el.hidden = el.dataset.kind !== e.target.value));
});

/** Onglets Chaines TV / Films / Series (fenetre d'import et page Groupes). */
const KIND_TABS = [
  ['live', 'Chaînes TV', 'tv'],
  ['movie', 'Films', 'film'],
  ['series', 'Séries', 'layers']
];
const kindTabs = (current, counts, attr) =>
  `<div class="segmented iptv-kind-tabs">${KIND_TABS.map(([k, l]) => `<button type="button" ${attr}="${k}" class="${k === current ? 'on' : ''}">${esc(t(l))} <span class="iptv-tab-count">${num(counts[k] || 0)}</span></button>`).join('')}</div>`;

/** 2e etape : ce qu'on importe et les groupes a garder (decoches = masques), un onglet par type. */
async function importDialog(account, pv) {
  const groups = pv.groups;
  const vodGroups = { movie: pv.movieGroups || [], series: pv.seriesGroups || [] };
  const pick = (kind, value, name, count) =>
    `<label class="check-label iptv-group-pick" data-name="${esc(String(name || '').toLowerCase())}"><input type="checkbox" data-kind="${kind}" value="${esc(value)}" checked><span class="grow">${esc(name || (kind === 'live' ? t('Sans groupe') : t('Sans catégorie')))}</span>${count === null ? '' : `<span class="badge neutral">${num(count)}</span>`}</label>`;
  const list = (items, empty) => `<div class="iptv-group-list">${items.join('') || `<p class="muted">${empty}</p>`}</div>`;
  const acc = pv.account;
  const vodHelp = `<p class="small muted">${t('Une catégorie décochée n’apparaît nulle part, ni en bibliothèque ni dans les recherches.')}${pv.kind === 'stalker' ? ' ' + t('Un portail donne ses films et séries page par page : ils arrivent peu à peu après l’ajout.') : ''}</p>`;
  const r = await modal({
    title: t('Ce qu’on importe'),
    lead: `${esc(t('{n} chaîne(s) dans {g} groupe(s).', { n: num(pv.channels), g: num(groups.length) }))}${acc?.expires ? ' ' + esc(t('Compte valable jusqu’au {date}.', { date: dateOnly(acc.expires) })) : ''}${acc?.maxConnections ? ' ' + esc(t('{n} connexion(s) simultanée(s).', { n: acc.maxConnections })) : ''}`,
    okLabel: t('Ajouter la source'),
    wide: true,
    body: `<div class="stack">
      ${kindTabs('live', { live: groups.length, movie: vodGroups.movie.length, series: vodGroups.series.length }, 'data-imp-tab')}
      <div class="row" style="gap:8px"><input type="search" id="grpSearch" class="grow" placeholder="${esc(t('Rechercher un groupe…'))}" style="width:auto">
        <button type="button" class="btn sm ghost" id="grpAll">${t('Tout inclure')}</button><button type="button" class="btn sm ghost" id="grpNone">${t('Tout exclure')}</button></div>
      <div class="stack" data-pane="live">
        <label class="check-label"><input type="checkbox" name="live" checked> ${t('Chaînes en direct')} <span class="faint small">${num(pv.channels)}</span></label>
        ${list(groups.map((g, i) => pick('live', i, g.name, g.channels)), t('Aucun groupe'))}
      </div>
      <div class="stack" data-pane="movie" hidden>
        <label class="check-label"><input type="checkbox" name="movies"> ${t('Films (une bibliothèque)')} <span class="faint small">${num(pv.movies || 0)}</span></label>
        ${list(vodGroups.movie.map((g) => pick('movie', g.key, g.name, g.count)), t('Aucun film chez ce fournisseur.'))}
        ${vodHelp}
      </div>
      <div class="stack" data-pane="series" hidden>
        <label class="check-label"><input type="checkbox" name="series"> ${t('Séries (une bibliothèque)')} <span class="faint small">${num(pv.series || 0)}</span></label>
        ${list(vodGroups.series.map((g) => pick('series', g.key, g.name, g.count)), t('Aucune série chez ce fournisseur.'))}
        ${vodHelp}
      </div>
      <label class="check-label"><input type="checkbox" name="search" checked> ${t('Utiliser ses films et séries comme source de recherche, à côté d’Alkodiques et des addons')}</label>
      <label class="check-label"><input type="checkbox" name="newEnabled" checked> ${t('Activer les nouvelles chaînes et les nouveaux groupes trouvés aux prochaines mises à jour')}</label>
      ${state.role === 'admin' ? '' : `<div class="field"><label>${t('Lecture des chaînes')}</label><select name="mode">${modeOptions('direct', pv.kind)}</select></div>`}
    </div>`,
    onOk: (f) => {
      const off = (kind) => $$(`.iptv-group-pick input[data-kind="${kind}"]`, f).filter((b) => !b.checked).map((b) => b.value);
      const excluded = off('live').map((i) => groups[Number(i)].key);
      return api('POST', '/iptv', { token: pv.token, options: { live: f.live.checked, movies: f.movies.checked, series: f.series.checked, search: f.search.checked, newEnabled: f.newEnabled.checked, excluded, excludedMovies: off('movie'), excludedSeries: off('series') }, mode: f.mode?.value });
    }
  });
  return r;
}

// Fenetre d'import : onglets, recherche et "tout inclure / exclure" sur l'onglet affiche.
const visiblePane = (form) => $('[data-pane]:not([hidden])', form) || form;
document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-imp-tab]');
  if (!tab) return;
  const form = tab.closest('form');
  $$('[data-imp-tab]', form).forEach((b) => b.classList.toggle('on', b === tab));
  $$('[data-pane]', form).forEach((p) => (p.hidden = p.dataset.pane !== tab.dataset.impTab));
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'grpSearch') return;
  const q = e.target.value.trim().toLowerCase();
  $$('.iptv-group-pick', e.target.closest('form')).forEach((l) => (l.hidden = q && !l.dataset.name.includes(q)));
});
document.addEventListener('click', (e) => {
  const all = e.target.id === 'grpAll';
  if (!all && e.target.id !== 'grpNone') return;
  $$('.iptv-group-pick:not([hidden]) input', visiblePane(e.target.closest('form'))).forEach((b) => (b.checked = all));
});

// Lecture des chaines par profil : libelles courts des boutons (memes modes que MODE_LABELS).
const USAGE_MODES = [['none', 'À la source'], ['direct', 'Via le serveur'], ['proxy', 'Proxy externe']];

/** Attribution a des profils : fenetre de la page Addons. */
const assignDialog = (s, view) =>
  window.StremfinLibrary.assignToProfiles(s, view, {
    path: '/iptv',
    title: t('Attribuer « {name} »', { name: s.name }),
    modeLabel: t('Lecture des chaînes'),
    modeOptions: modeOptions(view.defaultMode === 'proxy' && view.external ? 'proxy' : 'direct', s.kind, s.hasBackups),
    help: t('Les profils qui ont déjà cette source prennent le mode choisi.')
  });

/** Profils d'une source (clic sur les avatars) : mode de lecture de chacun, ou retrait. */
const sourceUsage = (s, view) =>
  window.StremfinLibrary.usageDialog(s, view, {
    modes: USAGE_MODES.filter(([m]) => !(s.hasBackups && m === 'none')),
    help: t('Choisis comment chaque profil lit les chaînes, puis enregistre. « À la source » : l’app lit le flux elle-même et voit tes identifiants.'),
    save: async (changes) => {
      const results = [];
      for (const { profileId, mode } of changes) {
        try {
          await api('PATCH', `/profiles/${profileId}/iptv/${s.id}`, mode === 'remove' ? { remove: true } : { mode });
          results.push({ ok: true });
        } catch {
          results.push({ ok: false });
        }
      }
      return { ...(await api('GET', '/iptv')), results, applied: results.filter((r) => r.ok).length };
    }
  });

function bindSourceList(root, view, rerender) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-icon],[data-usage],[data-refresh],[data-assign],[data-remove]');
    if (!b) return;
    const s = view.sources.find((x) => x.id === (b.dataset.icon || b.dataset.usage || b.dataset.refresh || b.dataset.assign || b.dataset.remove));
    if (!s) return;
    if (b.dataset.icon) sourceIcon(s, rerender);
    else if (b.dataset.refresh) rerender(await busy(b, () => api('POST', `/iptv/${s.id}/refresh`), t('Liste téléchargée')));
    else if (b.dataset.usage) rerender(await sourceUsage(s, view));
    else if (b.dataset.assign) rerender(await assignDialog(s, view));
    else if (await confirmDialog(t('Retirer « {name} » ?', { name: s.name }), t('Ses chaînes, groupes et modifications disparaissent de tous les profils.'), t('Retirer'), true)) {
      rerender(await busy(null, () => api('DELETE', `/iptv/${s.id}`), t('Source retirée')));
    }
  });
}

// ---- Page "TV en direct" (admin) ----------------------------------------------------------

async function renderSources(main, view = null) {
  view = view || (await api('GET', '/iptv'));
  const rerender = (next) => next && renderSources(main, next.sources ? next : null);
  const server = view.sources.filter((s) => !s.private);
  const priv = view.sources.filter((s) => s.private);
  main.innerHTML = `${head(t('TV en direct'), t('Comptes Xtream Codes, listes M3U et portails Stalker : leurs chaînes deviennent la TV en direct des apps, et les films et séries des comptes Xtream et des listes M3U, des bibliothèques.'), `<button class="btn primary" id="iptvAdd">${icon('plus')}${t('Ajouter une source')}</button>`)}
    <div class="nm-lib" id="iptvList">
      ${server.length ? `<div class="list">${server.map(sourceCard).join('')}</div>` : `<div class="empty"><div class="empty-symbol">${icon('tv')}</div><h2>${t('Aucune source pour le moment.')}</h2><p class="muted">${t('Ajoute un compte Xtream, une liste M3U ou un portail Stalker, puis attribue-le aux profils.')}</p></div>`}
      ${priv.length ? `<div class="iptv-private"><h2>${t('Sources privées des utilisateurs')}</h2><p class="muted">${t('Ajoutées par les utilisateurs eux-mêmes : chacune ne sert qu’à son profil.')}</p></div><div class="list">${priv.map(sourceCard).join('')}</div>` : ''}
    </div>
    <div class="card iptv-hours"><div class="setting" style="border:0;padding:0"><div class="text"><b>${t('Mise à jour des listes et des guides')}</b><span>${t('Toutes les combien d’heures les listes, les guides et la VOD sont téléchargés à nouveau (1 à 168).')} ${t('Un abonnement à la fois, avec 5 minutes de pause entre deux. Les abonnements de secours sont vérifiés une fois par jour.')}</span></div>
      <div class="control"><div class="row"><input id="iptvHours" type="number" min="1" max="168" step="1" value="${view.refreshHours}" style="width:90px"><span class="muted">h</span></div></div></div></div>`;
  window.StremfinLibrary.dropBrokenImages(main);
  $('#iptvAdd').onclick = async () => {
    const r = await addSourceDialog(view);
    if (r) {
      toast(t('Source ajoutée'));
      go(`${baseHash()}/${r.added}`);
    }
  };
  bindSourceList($('#iptvList'), view, rerender);
  $('#iptvHours').onchange = async (e) => {
    const r = await busy(null, () => api('PUT', '/settings', { iptvRefreshHours: Number(e.target.value) }), t('Enregistré'));
    if (r) state.settings = r;
  };
}

// ---- Page d'une source ----------------------------------------------------------------------

const SECTIONS = [
  ['summary', 'Résumé'],
  ['groups', 'Groupes'],
  ['channels', 'Chaînes'],
  ['guides', 'Guides']
];

async function sourcePage(main, id, section = 'summary', back = '') {
  const view = await api('GET', '/iptv');
  const s = view.sources.find((x) => x.id === id);
  if (!s) {
    main.innerHTML = `<div class="card empty">${icon('alert')}<p>${t('Source introuvable')}</p></div>`;
    return;
  }
  const base = `${baseHash()}/${s.id}`;
  main.innerHTML = `<div class="row" style="margin-bottom:14px"><a class="btn ghost sm" href="${back || baseHash()}">${t('← TV en direct')}</a></div>
    ${head(`<span class="iptv-title"><span class="nm-lib">${sourceLogo(s, 'addon-logo-md')}</span><span>${esc(s.name)} <span class="badge neutral">${esc(kindLabel(s.kind))}</span></span></span>`, `${esc(s.host)}${s.mac ? ' · ' + esc(s.mac) : ''}${s.username ? ' · ' + esc(s.username) : ''}`, `<button class="btn" id="srcRefresh">${icon('refresh')}${t('Télécharger à nouveau')}</button><button class="btn" id="srcEdit">${t('Modifier le compte')}</button>`)}
    <nav class="tabs">${SECTIONS.map(([k, l]) => `<a class="tab ${k === section ? 'active' : ''}" href="${base}/${k}">${esc(t(l))}</a>`).join('')}</nav>
    <div id="srcBody"></div>`;
  $('#srcRefresh').onclick = async (e) => (await busy(e.currentTarget, () => api('POST', `/iptv/${s.id}/refresh`), t('Liste téléchargée'))) && render();
  $('[data-icon]', main).onclick = () => sourceIcon(s, () => render());
  $('#srcEdit').onclick = async () => (await editAccount(s)) && render();
  const body = $('#srcBody');
  if (section === 'groups') return groupsSection(body, s);
  if (section === 'channels') return merged(s) ? mergedChannelsSection(body, s) : channelsSection(body, s);
  if (section === 'guides') return guidesSection(body, s);
  return summarySection(body, s, view);
}

async function editAccount(s) {
  const a = await busy(null, () => api('GET', `/iptv/${s.id}/account`));
  if (!a) return null;
  return modal({
    title: t('Modifier le compte'),
    okLabel: t('Enregistrer'),
    body: `<div class="stack">
      <div class="field"><label>${t('Nom')}</label><input name="name" maxlength="80" value="${esc(s.name)}" required></div>
      ${s.kind === 'xtream'
        ? `<div class="field"><label>${t('Adresse du serveur')}</label><input name="server" value="${esc(a.server)}" autocomplete="off" spellcheck="false"></div>
          <div class="row" style="gap:12px"><div class="field grow"><label>${t('Identifiant')}</label><input name="username" value="${esc(a.username)}" autocomplete="off" spellcheck="false"></div>
          <div class="field grow"><label>${t('Mot de passe')}</label><input name="password" value="${esc(a.password)}" autocomplete="off" spellcheck="false"></div></div>
          ${connectionsField(s.maxConnections, s.account?.announced)}`
        : s.kind === 'stalker'
        ? `<div class="field"><label>${t('Adresse du portail')}</label><input name="portal" value="${esc(a.server)}" autocomplete="off" spellcheck="false"></div>
          <div class="field"><label>${t('Adresse MAC')}</label><input name="mac" value="${esc(a.mac)}" autocomplete="off" spellcheck="false"></div>
          ${portalFields(a, s.maxConnections)}`
        : `<div class="field"><label>${t('Adresse de la liste M3U')}</label><input name="url" value="${esc(a.url)}" autocomplete="off" spellcheck="false"></div>`}
      <div class="field"><label>${t('User agent (optionnel)')}</label><input name="userAgent" value="${esc(s.userAgent || '')}"></div>
      <div class="field"><label>${t('Requêtes du serveur vers le fournisseur')}</label><select name="network"><option value="direct" ${s.network !== 'proxy' ? 'selected' : ''}>${t('Par l’IP du serveur')}</option><option value="proxy" ${s.network === 'proxy' ? 'selected' : ''}>${t('Par le proxy externe')}</option></select><span class="help">${t('Listes, guides, fiches, et flux que le serveur relaie ou convertit (client web, FFmpeg, Replay, enregistrements). Proxy externe : pour un fournisseur qui refuse l’IP du serveur. Les apps en « lu à la source » lisent toujours le flux elles-mêmes.')}</span></div>
    </div>`,
    onOk: (f) => {
      const b = { name: f.name.value.trim(), userAgent: f.userAgent.value.trim(), network: f.network.value };
      if (s.kind === 'xtream') Object.assign(b, changedFields(a, { server: f.server.value.trim(), username: f.username.value.trim(), password: f.password.value, maxConnections: Number(f.maxConnections.value) || 0 }, ['server', 'username', 'password']));
      else if (s.kind === 'stalker') Object.assign(b, changedFields(a, { server: f.portal.value.trim(), mac: f.mac.value.trim(), ...portalValues(f) }, ['server', 'mac']));
      else Object.assign(b, changedFields(a, { url: f.url.value.trim() }, ['url']));
      return api('PATCH', `/iptv/${s.id}`, b);
    }
  });
}

// ---- Abonnements de secours (portail Stalker, Xtream) -------------------------------------------------

/** Etat d'un abonnement : badge et detail. */
function backupState(b) {
  if (b.enabled === false) return `<span class="badge neutral">${t('Désactivé')}</span>`;
  if (b.playing.length) return `<span class="badge accent">${t('En lecture')}</span>`;
  if (b.aside) return `<span class="badge warn">${t('Mis de côté')}</span>`;
  if (b.error) return `<span class="badge bad">${t('Refusé ou injoignable')}</span>`;
  return `<span class="badge ok">${t('Libre')}</span>`;
}

function backupItem(b, { main = false, only = false, index = 0, stalker = false } = {}) {
  const meta = [];
  if (b.playing.length) meta.push(esc(b.playing.join(', ')));
  if (b.aside && b.enabled !== false) meta.push(esc(t('{why}, réessayé vers {time}', { why: t(b.aside.why), time: new Date(b.aside.until).toLocaleTimeString(UI.locale, { hour: '2-digit', minute: '2-digit' }) })));
  if (b.error) meta.push(esc(t(b.error)));
  if (b.expires) meta.push(esc(t('expire le {date}', { date: dateOnly(b.expires) })));
  if (b.maxConnections) meta.push(esc(t('{n} lecture(s) simultanée(s)', { n: b.maxConnections })));
  if (b.missing) meta.push(esc(t('{n} chaîne(s) absente(s)', { n: num(b.missing) })));
  if (b.host) meta.push(esc(b.host));
  return `<div class="item ${b.enabled === false ? 'off' : ''}" ${main ? '' : `data-key="${esc(b.id)}"`}>
    ${main ? '' : handleBtn(only)}
    <div class="logo">${icon('tv')}</div>
    <div class="body"><div class="title">${esc(b.label || '')} <span class="badge neutral">${main ? t('Principal') : t('Secours {n}', { n: index + 1 })}</span> ${backupState(b)}</div>
      ${meta.length ? `<div class="meta"><span class="small muted">${meta.join(' · ')}</span></div>` : ''}</div>
    ${main ? '' : `<div class="actions">
      <button class="btn sm ghost" data-bk-test="${esc(b.id)}">${t('Vérifier')}</button>
      <button class="btn sm ghost" data-bk-edit="${esc(b.id)}">${t('Modifier')}</button>
      ${toggle(`data-bk-enable="${esc(b.id)}" aria-label="${esc(t('Activer'))}"`, b.enabled)}
      <button class="btn ghost icon-only" data-bk-del="${esc(b.id)}" title="${esc(t('Retirer'))}">${icon('trash')}</button></div>`}</div>`;
}

function backupsCard(s) {
  if (!s.backups) return '';
  const { main, list } = s.backups;
  return `<div class="card" id="bkCard">
    <div class="card-head"><div><h2>${t('Abonnements de secours')}</h2>
      <p>${t('Pour regarder à plusieurs, ou continuer si l’abonnement principal ne répond plus. À chaque lecture, Stremfin prend le premier abonnement libre, dans cet ordre. Si l’un est refusé ou coupe souvent, il passe au suivant sans arrêter la chaîne.')}</p></div>
      <div class="row"><button class="btn sm ${list.length ? '' : 'primary'}" id="bkAdd">${icon('plus')}${t('Ajouter')}</button></div></div>
    ${list.length ? `<div class="list">${backupItem(main, { main: true })}</div>
      <div class="list" id="bkList" style="margin-top:8px">${list.map((b, i) => backupItem(b, { index: i, only: list.length < 2 })).join('')}</div>
      ${s.backups.total ? `<p style="margin-top:10px">${t('En tout : {n} chaînes différentes en même temps. Plusieurs personnes sur la même chaîne ne comptent que pour une.', { n: `<b>${num(s.backups.total)}</b>` })}</p>` : ''}
      <p class="small muted" style="margin-top:10px">${t('« Lu à la source » n’est pas disponible avec des abonnements de secours : Stremfin doit relayer les chaînes pour savoir quel abonnement est libre.')}${s.kind === 'xtream' ? ' ' + t('Les films et séries passent toujours par l’abonnement principal.') : ''}</p>` : ''}
  </div>`;
}

/** Ajout : un abonnement par ligne. Les lignes refusees restent dans le champ, avec leur raison. */
async function addBackupsDialog(s) {
  const st = s.kind === 'stalker';
  let added = 0;
  await modal({
    title: t('Ajouter des abonnements de secours'),
    okLabel: t('Vérifier et ajouter'),
    body: `<div class="stack">
      <div class="field"><label>${st ? t('Adresses MAC, une par ligne') : t('Identifiant et mot de passe, un abonnement par ligne')}</label>
        <textarea name="text" rows="6" spellcheck="false" autocomplete="off" style="font-family:ui-monospace,monospace" placeholder="${st ? '00:1A:79:12:34:56&#10;00:1A:79:65:43:21' : `${esc(t('identifiant1 motdepasse1'))}&#10;${esc(t('identifiant2 motdepasse2'))}`}"></textarea>
        <span class="help">${st ? t('Même portail que l’abonnement principal. Si une adresse a besoin d’un numéro de série ou d’un Device ID, écris-les à la suite sur sa ligne, séparés par un espace.') : t('Même fournisseur que l’abonnement principal. Tu peux aussi coller l’adresse complète (http://…/get.php?username=…).')} ${t('Chaque abonnement est vérifié, compte quelques secondes chacun.')}</span></div>
      <div id="bkResults" class="stack"></div></div>`,
    onOk: async (f) => {
      const lines = f.text.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const r = await api('POST', `/iptv/${s.id}/backups`, { text: f.text.value });
      const bad = r.results.filter((x) => !x.ok);
      added += r.results.length - bad.length;
      if (!bad.length) {
        toast(t('{n} abonnement(s) ajouté(s)', { n: added }));
        return true;
      }
      f.text.value = bad.map((x) => lines[x.line - 1]).join('\n');
      $('#bkResults', f).innerHTML = `${added ? `<p class="small">${icon('check')} ${esc(t('{n} abonnement(s) ajouté(s)', { n: added }))}</p>` : ''}${bad.map((x, i) => `<p class="small" style="color:var(--bad)">${icon('alert')} ${esc(t('Ligne {n}', { n: i + 1 }))}${x.label ? ` (${esc(x.label)})` : ''} : ${esc(t(x.error))}</p>`).join('')}`;
      return false;
    }
  });
  return added > 0;
}

async function editBackup(s, b) {
  const st = s.kind === 'stalker';
  const a = (await busy(null, () => api('GET', `/iptv/${s.id}/account`)))?.backups[b.id];
  if (!a) return null;
  return modal({
    title: t('Modifier « {name} »', { name: b.label }),
    okLabel: t('Enregistrer'),
    body: `<div class="stack">${st
      ? `<div class="field"><label>${t('Adresse MAC')}</label><input name="mac" value="${esc(a.mac)}" autocomplete="off" spellcheck="false"></div>${portalFields(a, b.maxConnections)}`
      : `<div class="field"><label>${t('Adresse du serveur')}</label><input name="server" value="${esc(a.server)}" autocomplete="off" spellcheck="false"></div>
          <div class="row" style="gap:12px"><div class="field grow"><label>${t('Identifiant')}</label><input name="username" value="${esc(a.username)}" autocomplete="off" spellcheck="false"></div>
          <div class="field grow"><label>${t('Mot de passe')}</label><input name="password" value="${esc(a.password)}" autocomplete="off" spellcheck="false"></div></div>
          ${connectionsField(b.chosen, b.announced)}`}</div>`,
    onOk: (f) => {
      const v = st
        ? changedFields(a, { mac: f.mac.value.trim(), ...portalValues(f) }, ['mac'])
        : changedFields(a, { server: f.server.value.trim(), username: f.username.value.trim(), password: f.password.value, maxConnections: Number(f.maxConnections.value) || 0 }, ['server', 'username', 'password']);
      return api('PATCH', `/iptv/${s.id}/backups/${b.id}`, v);
    }
  });
}

function bindBackups(el, s) {
  const card = $('#bkCard', el);
  if (!card) return;
  const url = `/iptv/${s.id}/backups`;
  $('#bkAdd', card).onclick = async () => (await addBackupsDialog(s)) && render();
  const list = $('#bkList', card);
  if (!list) return;
  sortable(list, async (ids) => (await busy(null, () => api('PUT', `${url}/order`, { ids }), t('Ordre enregistré'))) && render());
  list.addEventListener('change', async (e) => {
    const id = e.target.dataset.bkEnable;
    if (!id) return;
    await busy(null, () => api('PATCH', `${url}/${id}`, { enabled: e.target.checked }), t('Enregistré'));
    render();
  });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-bk-test],[data-bk-edit],[data-bk-del]');
    if (!b) return;
    const id = b.dataset.bkTest || b.dataset.bkEdit || b.dataset.bkDel;
    const x = s.backups.list.find((y) => y.id === id);
    if (b.dataset.bkTest) {
      await busy(b, () => api('POST', `${url}/${id}/test`), t('L’abonnement fonctionne'));
      render();
    } else if (b.dataset.bkEdit) (await editBackup(s, x)) && render();
    else if (await confirmDialog(t('Retirer « {name} » ?', { name: x.label }), t('Une lecture en cours sur cet abonnement s’arrête.'), t('Retirer'), true)) (await busy(b, () => api('DELETE', `${url}/${id}`), t('Abonnement retiré'))) && render();
  });
}

/** Portail Stalker : avancement de la lecture des films et series, tant que la page est ouverte. */
function watchVod(s) {
  const p = $('#vodProgress');
  const draw = (x) => {
    p.hidden = !x.vodProgress;
    if (!x.vodProgress) return;
    const found = t('{m} film(s) et {n} série(s) trouvés', { m: num(x.vod?.movies || 0), n: num(x.vod?.series || 0) });
    p.textContent = x.vodProgress.waiting
      ? t('Lecture des films et séries du portail en pause pendant une lecture sur ce compte : {found}.', { found })
      : t('Lecture des films et séries du portail : {p} %, {found}. Tu peux fermer cette page.', { p: x.vodProgress.percent, found });
  };
  draw(s);
  const next = () =>
    setTimeout(async () => {
      if (!p.isConnected) return;
      const r = await api('GET', '/iptv').catch(() => null);
      const x = r?.sources?.find((y) => y.id === s.id);
      if (x && p.isConnected) draw(x);
      next();
    }, 8000);
  next();
}

function summarySection(el, s, view) {
  const a = s.account;
  el.innerHTML = `${s.error ? `<div class="card" style="border-color:var(--bad)"><p>${icon('alert')} ${esc(t('Dernier téléchargement impossible : {e}', { e: t(s.error) }))}</p><p class="small muted">${t('Les chaînes déjà connues restent.')}</p></div>` : ''}
    <div class="grid-2">
      <div class="card"><h2>${t('Chaînes')}</h2>
        <p class="big-number">${num(merged(s) && s.merged ? s.merged.shown : s.counts.shown)} <span class="muted small">/ ${num(merged(s) && s.merged ? s.merged.channels : s.counts.channels)}</span></p>
        <p class="small muted">${merged(s) ? t('chaînes regroupées affichées dans les apps') : t('affichées dans les apps (chaînes activées des groupes activés)')}</p>
        ${s.counts.archive ? `<p class="small">${t('{n} chaîne(s) gardent leurs programmes passés (replay).', { n: num(s.counts.archive) })}</p>` : ''}
        <p class="small"><a href="${baseHash()}/${s.id}/guides">${esc(t('{n} chaîne(s) associée(s) au guide sur {total}', { n: num(s.counts.mapped || 0), total: num(s.counts.channels) }))}</a></p>
        <p class="small muted">${t('Dernier téléchargement : {a} · prochain : {b}', { a: ago(s.lastRefresh), b: s.waiting ? t('en attente de son tour') : s.nextRefresh ? fmtDate(s.nextRefresh) : '—' })}</p></div>
      <div class="card"><h2>${t('Compte')}</h2>
        ${a ? `<p>${esc(t('État : {s}', { s: a.status }))}</p>
          ${a.expires ? `<p>${esc(t('Expire le {date}', { date: dateOnly(a.expires) }))}</p>` : `<p>${t('Sans date d’expiration')}</p>`}
          <p>${a.maxConnections ? esc(t('{n} connexion(s) simultanée(s) : Stremfin n’en ouvre jamais plus.', { n: a.maxConnections })) : t('Pas de limite de connexions annoncée')}</p>
          <p class="small muted">${esc(t('Formats : {f}', { f: (a.formats || []).join(', ') || '—' }))}</p>`
        : `<p class="muted">${t('Liste M3U : pas de compte à afficher.')}</p>`}</div>
    </div>
    ${backupsCard(s)}
    ${lineupCard(s)}
    <div class="card"><h2>${t('Options')}</h2>
      <div class="setting"><div class="text"><b>${t('Chaînes en direct')}</b><span>${t('Les chaînes de la source dans « TV en direct ».')}</span></div>
        <div class="control">${toggle('data-opt="live"', s.options.live !== false)}</div></div>
      <p class="small muted" id="vodProgress" hidden></p>
      <div class="setting"><div class="text"><b>${t('Source de recherche')}</b><span>${t('Ses films et séries sont proposés comme versions sur les fiches, à côté d’Alkodiques et des addons. L’ordre se choisit dans Réglages → Lecture et réseau.')}</span></div>
        <div class="control">${toggle('data-opt="search"', s.options.search !== false)}</div></div>
      <div class="setting"><div class="text"><b>${t('Bibliothèque de films')}</b><span>${esc(t('{n} film(s) chez le fournisseur.', { n: num(s.vod?.movies || 0) }))}</span></div>
        <div class="control">${toggle('data-opt="movies"', !!s.options.movies)}</div></div>
      <div class="setting"><div class="text"><b>${t('Bibliothèque de séries')}</b><span>${esc(t('{n} série(s) chez le fournisseur.', { n: num(s.vod?.series || 0) }))}</span></div>
        <div class="control">${toggle('data-opt="series"', !!s.options.series)}</div></div>
      <div class="setting"><div class="text"><b>${t('Nouvelles chaînes activées')}</b><span>${t('Les chaînes et groupes trouvés aux prochaines mises à jour arrivent activés. Sinon, ils arrivent masqués.')}</span></div>
        <div class="control">${toggle('id="optNew"', s.options.newEnabled !== false)}</div></div>
    </div>
    ${state.role === 'admin' && !s.private ? `<div class="card"><h2>${t('Profils')}</h2>${s.users.length ? `<div class="list">${s.users.map((u) => `<div class="item"><div class="body"><div class="title">${esc(u.name)}</div><div class="meta"><span class="badge neutral">${esc(t((MODE_LABELS.find((m) => m[0] === u.mode) || MODE_LABELS[0])[1]))}</span>${u.enabled ? '' : `<span class="badge warn">${t('Désactivée')}</span>`}</div></div><div class="actions"><a class="btn sm" href="#/profiles/${u.profileId}/iptv">${t('Ouvrir')}</a></div></div>`).join('')}</div>` : `<p class="muted">${t('Aucun profil.')}</p>`}
      <button class="btn sm" id="srcAssign" style="margin-top:10px">${t('Attribuer à des profils')}</button></div>` : ''}`;
  $$('[data-opt]', el).forEach(
    (b) =>
      (b.onchange = async (e) => (await busy(null, () => api('PATCH', `/iptv/${s.id}`, { options: { [b.dataset.opt]: e.target.checked } }), t('Enregistré'))) || (e.target.checked = !e.target.checked))
  );
  bindBackups(el, s);
  bindLineup(el, s);
  if (s.kind === 'stalker') watchVod(s);
  $('#optNew').onchange = async (e) => (await busy(null, () => api('PATCH', `/iptv/${s.id}`, { options: { newEnabled: e.target.checked } }), t('Enregistré'))) || (e.target.checked = !e.target.checked);
  if ($('#srcAssign')) $('#srcAssign').onclick = async () => (await assignDialog(s, view)) && render();
}

// ---- Guides ---------------------------------------------------------------------------------

async function guidesSection(el, s) {
  const g = await api('GET', `/iptv/${s.id}/guides`);
  el.innerHTML = `<div class="card">
    <div class="card-head"><div><h2>${t('Guides des programmes')}</h2><p>${t('Par ordre de priorité (glisse pour réordonner) : chaque chaîne prend ses programmes dans le premier guide qui la connaît et en a pour elle ; les guides suivants servent de secours. Association par identifiant (tvg-id), sinon par nom.')}</p></div>
      <div class="row"><button class="btn sm" id="guideRefresh">${icon('refresh')}${t('Télécharger les guides')}</button></div></div>
    <div class="setting"><div class="text"><b>${s.kind !== 'm3u' ? t('Guide du fournisseur') : t('Guides annoncés par la liste (url-tvg)')}</b><span>${t('Le guide que le fournisseur publie pour ce compte ou cette liste.')}</span></div>
      <div class="control">${toggle('id="guideProvider"', g.useProviderGuide)}</div></div>
    ${g.guides.length ? `<div class="list" id="guideList" style="margin-top:12px">${g.guides.map((x, i) => `<div class="item" data-key="${esc(x.id)}">
      ${handleBtn(g.guides.length < 2)}
      <div class="logo">${icon('clock')}</div>
      <div class="body"><div class="title">${esc(x.host)} ${i === 0 && g.guides.length > 1 ? `<span class="badge ok">${t('Par défaut')}</span>` : i > 0 ? `<span class="badge neutral">${t('Secours {n}', { n: i })}</span>` : ''} ${x.provider ? `<span class="badge neutral">${t('Fournisseur')}</span>` : `<span class="badge accent">${t('Ajouté')}</span>`} ${x.running ? `<span class="badge warn">${t('Téléchargement…')}</span>` : ''}</div>
        <div class="meta"><span class="small muted">${t('Utilisé pour {u} chaîne(s)', { u: num(x.used) })} · ${t('{c} chaîne(s), {p} programme(s) gardé(s) · {when}', { c: num(x.channels), p: num(x.programs), when: ago(x.at) })}</span>${x.error ? `<span class="badge bad">${esc(t(x.error))}</span>` : ''}</div></div>
      <div class="actions">${x.provider ? '' : `<button class="btn ghost icon-only" data-guide-del="${esc(x.id)}" title="${esc(t('Retirer'))}">${icon('trash')}</button>`}</div></div>`).join('')}</div>`
      : `<div class="empty">${icon('clock')}<p>${t('Aucun guide. Ajoute l’adresse d’un guide XMLTV.')}</p></div>`}
    <form class="row" id="guideAdd" style="margin-top:14px;gap:8px"><input class="grow" name="url" type="url" style="width:auto" placeholder="https://…/guide.xml.gz" required><button class="btn primary" type="submit">${icon('plus')}${t('Ajouter un guide')}</button></form>
  </div>
  <div class="card"><h2>${t('Association')}</h2>
    <p>${esc(t('{n} chaîne(s) associée(s) au guide sur {total}', { n: num(g.counts.mapped), total: num(g.counts.channels) }))}</p>
    <p class="small muted">${t('Pour associer une chaîne à la main : onglet Chaînes, « Modifier », puis cherche-la dans les guides.')}</p>
    <a class="btn sm" href="${baseHash()}/${s.id}/channels?epg=without">${t('Voir les chaînes sans guide')}</a></div>`;
  const again = () => guidesSection(el, s);
  $('#guideRefresh').onclick = async (e) => (await busy(e.currentTarget, () => api('POST', `/iptv/${s.id}/guides/refresh`), t('Guides téléchargés'))) && again();
  $('#guideProvider').onchange = async (e) => {
    if (await busy(null, () => api('PATCH', `/iptv/${s.id}`, { useProviderGuide: e.target.checked }), t('Enregistré'))) setTimeout(again, 1500);
    else e.target.checked = !e.target.checked;
  };
  $('#guideAdd').onsubmit = async (e) => {
    e.preventDefault();
    if (await busy($('#guideAdd button'), () => api('POST', `/iptv/${s.id}/guides`, { url: e.target.url.value.trim() }), t('Guide ajouté, téléchargement en cours'))) setTimeout(again, 1500);
  };
  if ($('#guideList')) sortable($('#guideList'), async (ids) => (await busy(null, () => api('PUT', `/iptv/${s.id}/guides/order`, { ids }), t('Priorité enregistrée, guides en cours de téléchargement'))) && again());
  el.onclick = async (e) => {
    const b = e.target.closest('[data-guide-del]');
    if (!b) return;
    if (await confirmDialog(t('Retirer ce guide ?'), t('Ses programmes ne seront plus affichés.'), t('Retirer'), true)) {
      if (await busy(null, () => api('POST', `/iptv/${s.id}/guides/remove`, { id: b.dataset.guideDel }), t('Guide retiré'))) again();
    }
  };
}

// ---- Groupes --------------------------------------------------------------------------------

// Filtre « Tous / Activés / Désactivés » des listes de groupes. Le choix reste d'une page a
// l'autre (memoire de l'onglet). Un groupe active ou desactive reste affiche jusqu'au prochain
// choix du filtre : il ne disparait pas sous le doigt.
let groupState = '';
function stateFilter(list) {
  if (!list) return;
  const bar = document.createElement('div');
  bar.className = 'segmented grp-state';
  bar.style.marginBottom = '10px';
  list.before(bar);
  const items = () => $$('.item', list);
  const apply = () => items().forEach((i) => i.classList.toggle('state-hide', (groupState === 'on' && i.classList.contains('off')) || (groupState === 'off' && !i.classList.contains('off'))));
  const draw = () => {
    const off = items().filter((i) => i.classList.contains('off')).length;
    const n = items().length;
    bar.innerHTML = [['', t('Tous ({n})', { n: num(n) })], ['on', t('Activés ({n})', { n: num(n - off) })], ['off', t('Désactivés ({n})', { n: num(off) })]]
      .map(([v, label]) => `<button type="button" data-state="${v}" class="${groupState === v ? 'on' : ''}">${label}</button>`)
      .join('');
  };
  bar.onclick = (e) => {
    const b = e.target.closest('[data-state]');
    if (!b) return;
    groupState = b.dataset.state;
    draw();
    apply();
  };
  // Compteurs a jour quand un interrupteur change l'etat d'un groupe (pas les boutons du filtre).
  new MutationObserver((muts) => muts.some((m) => m.target.classList?.contains('item')) && draw()).observe(list, { subtree: true, attributes: true, attributeFilter: ['class'] });
  draw();
  apply();
}

async function groupsSection(el, s) {
  const kind = new URLSearchParams(location.hash.split('?')[1] || '').get('kind') || 'live';
  const [{ groups }, vodGroups] = await Promise.all([api('GET', `/iptv/${s.id}/groups`), api('GET', `/iptv/${s.id}/vodgroups`)]);
  const tabs = kindTabs(kind, { live: groups.length, movie: vodGroups.movie.length, series: vodGroups.series.length }, 'data-grp-tab');
  const go = (k) => (location.hash = `${baseHash()}/${s.id}/groups${k === 'live' ? '' : `?kind=${k}`}`);
  if (kind !== 'live') {
    vodGroupsSection(el, s, kind, vodGroups[kind] || [], tabs);
    $$('[data-grp-tab]', el).forEach((b) => (b.onclick = () => go(b.dataset.grpTab)));
    return;
  }
  if (merged(s)) {
    await mergedGroupsSection(el, s, tabs);
    $$('[data-grp-tab]', el).forEach((b) => (b.onclick = () => go(b.dataset.grpTab)));
    return;
  }
  el.innerHTML = `${tabs}<div class="card" style="margin-top:14px">
    <div class="card-head"><div><h2>${t('Groupes')}</h2><p>${t('Glisse pour réordonner. Un groupe désactivé masque toutes ses chaînes dans les apps. Un nom vide reprend celui du fournisseur.')} ${t('Clique sur un nom pour le changer.')}</p></div>
      <div class="row"><button class="btn sm" id="grpOn">${t('Tout activer')}</button><button class="btn sm" id="grpOff">${t('Tout désactiver')}</button><button class="btn sm primary" id="grpAdd">${icon('plus')}${t('Nouveau groupe')}</button></div></div>
    ${groups.length ? `<div class="list" id="grpList">${groups.map((g) => `<div class="item ${g.enabled ? '' : 'off'}" data-key="${esc(g.key)}">
      ${handleBtn(groups.length < 2)}
      ${g.image ? `<div class="logo"><img src="${esc(g.image)}" alt="" loading="lazy" onerror="this.remove()"></div>` : ''}
      <div class="body"><div class="title">${nameEdit(g.name || t('Sans groupe'), g.customName ? g.providerName || t('Sans groupe') : '')} ${g.added ? `<span class="badge accent">${t('Ajouté')}</span>` : ''}</div>
        <div class="meta"><span class="small muted">${t('{on} / {n} chaîne(s) activée(s)', { on: num(g.enabledChannels), n: num(g.channels) })}</span></div></div>
      <div class="actions">
        <a class="btn sm ghost" href="${baseHash()}/${s.id}/channels?group=${encodeURIComponent(g.key)}">${t('Chaînes')}</a>
        <button class="btn sm ghost" data-image="${esc(g.key)}">${icon('camera')}${t('Image')}</button>
        ${g.added ? `<button class="btn ghost icon-only" data-del="${esc(g.key)}" title="${esc(t('Supprimer'))}">${icon('trash')}</button>` : ''}
        ${toggle(`data-enable="${esc(g.key)}" aria-label="${esc(t('Activer'))}"`, g.enabled)}
      </div></div>`).join('')}</div>` : `<div class="empty">${icon('layers')}<p>${t('Aucun groupe')}</p></div>`}
  </div>`;
  $$('[data-grp-tab]', el).forEach((b) => (b.onclick = () => go(b.dataset.grpTab)));
  const again = () => groupsSection(el, s);
  const list = $('#grpList');
  const all = async (enabled) => (await busy(null, () => api('PATCH', `/iptv/${s.id}/groups`, { keys: groups.map((g) => g.key), enabled }), t('Enregistré'))) && again();
  $('#grpOn').onclick = () => all(true);
  $('#grpOff').onclick = () => all(false);
  $('#grpAdd').onclick = async () => {
    const r = await modal({ title: t('Nouveau groupe'), lead: t('Tu pourras y déplacer des chaînes depuis l’onglet Chaînes. Il reste quand la liste change.'), okLabel: t('Créer'), body: `<div class="field"><label>${t('Nom')}</label><input name="name" maxlength="120" required></div>`, onOk: (f) => api('POST', `/iptv/${s.id}/groups`, { name: f.name.value }) });
    if (r) again();
  };
  if (!list) return;
  stateFilter(list);
  bindNames(list, 120, (k) => groups.find((x) => x.key === k), (g) => ({ name: g.name || t('Sans groupe'), custom: g.customName || '', original: g.providerName || '' }), (g, name) => api('PATCH', `/iptv/${s.id}/groups`, { key: g.key, name }), (g, name) => Object.assign(g, { customName: name, name: name || g.providerName }));
  sortable(list, async (keys) => (await busy(null, () => api('PUT', `/iptv/${s.id}/groups/order`, { keys }), t('Ordre enregistré'))) && again());
  list.addEventListener('change', async (e) => {
    const k = e.target.dataset.enable;
    if (k === undefined) return;
    if (await busy(null, () => api('PATCH', `/iptv/${s.id}/groups`, { key: k, enabled: e.target.checked }), e.target.checked ? t('Groupe activé') : t('Groupe désactivé'))) e.target.closest('.item').classList.toggle('off', !e.target.checked);
    else e.target.checked = !e.target.checked;
  });
  list.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    const img = e.target.closest('[data-image]');
    if (img) return groupImage(s, groups.find((x) => x.key === img.dataset.image), again);
    if (del && (await confirmDialog(t('Supprimer ce groupe ?'), t('Ses chaînes retournent dans leur groupe d’origine.'), t('Supprimer'), true))) {
      if (await busy(null, () => api('POST', `/iptv/${s.id}/groups/remove`, { key: del.dataset.del }), t('Groupe supprimé'))) again();
    }
  });
}

// ---- Noms modifiables dans la liste (groupes et chaines) ----------------------------------------
// Un clic sur le nom ouvre le champ sur place. Entree ou un clic ailleurs enregistre, Tab passe au nom
// suivant, Echap annule ; vide = le nom d'origine. La liste n'est pas rechargee : elle reste ou elle est.

/** Nom cliquable, suivi du nom d'origine s'il a ete change. */
function nameEdit(name, original) {
  return `<span class="name-edit" role="button" tabindex="0" title="${esc(t('Changer le nom'))}">${esc(name)}${icon('pencil')}</span><span class="faint small name-orig">${original ? `(${esc(original)})` : ''}</span>`;
}

/** find(cle) : l'element ; read(x) : { name, custom, original } ; send(x, nom) : requete ; apply(x, nom) : nouvel etat. */
function bindNames(list, max, find, read, send, apply) {
  const open = (span) => {
    const x = find(span.closest('.item').dataset.key);
    if (!x || span.hidden) return;
    const was = read(x);
    const inp = document.createElement('input');
    Object.assign(inp, { className: 'name-input', value: was.name, maxLength: max, placeholder: was.original, autocomplete: 'off' });
    inp.setAttribute('aria-label', t('Nom'));
    span.hidden = true;
    span.after(inp);
    inp.focus();
    inp.select();
    let done = false;
    const close = async (save, step = 0) => {
      if (done) return;
      done = true;
      const typed = inp.value.trim();
      const name = typed === was.original ? '' : typed;
      const shown = [...list.querySelectorAll('.name-edit')].filter((s) => s === span || s.offsetParent);
      const next = step && shown[shown.indexOf(span) + step];
      if (save && typed !== was.name && name !== was.custom) {
        inp.disabled = true;
        if (next) open(next);
        if (await busy(null, () => send(x, name), t('Enregistré'))) {
          apply(x, name);
          const now = read(x);
          span.firstChild.textContent = now.name;
          span.nextElementSibling.nextElementSibling.textContent = now.custom ? `(${now.original})` : '';
        }
      } else if (next) open(next);
      inp.remove();
      span.hidden = false;
      if (save === 'key' && !next) span.focus();
    };
    inp.onblur = () => close(true);
    inp.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        if (e.key === 'Escape') inp.value = was.name;
        close('key');
      } else if (e.key === 'Tab') {
        e.preventDefault();
        close('key', e.shiftKey ? -1 : 1);
      }
    };
  };
  list.addEventListener('click', (e) => {
    const span = e.target.closest('.name-edit');
    if (span) open(span);
  });
  list.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('name-edit')) {
      e.preventDefault();
      open(e.target);
    }
  });
}

/** Image d'un groupe : celle de son tag dans les apps Emby (onglet Tags de la TV en direct). */
const groupImage = (s, g, again, path = 'groups') =>
  imageDialog(g, `/iptv/${s.id}/${path}/image?key=${encodeURIComponent(g.key)}`, again, {
    title: t('Image de « {name} »', { name: g.name || t('Sans groupe') }),
    lead: t('Image du groupe dans les apps Emby (TV en direct, onglet Tags), pour tous les profils. PNG, JPEG, WebP ou GIF, 3 Mo max.')
  });

/** Icone d'une source : clic sur celle de sa carte ou de sa page. */
const sourceIcon = (s, again) =>
  imageDialog(s, `/iptv/${s.id}/image`, again, {
    title: t('Icône de « {name} »', { name: s.name }),
    lead: t('Affichée dans Stremfin à côté de la source. Une image carrée rend mieux. PNG, JPEG, WebP ou GIF, 3 Mo max.')
  });

/** Fenetre commune : envoyer une image, donner son adresse ou la retirer. again(reponse) apres un changement. */
function imageDialog(g, url, again, texts) {
  modal({
    ...texts,
    okLabel: t("Enregistrer l'adresse"),
    body: `<div class="stack">
      ${g.image ? `<img src="${esc(g.image)}" alt="" style="max-width:100%;max-height:220px;border-radius:10px;object-fit:contain;background:var(--input)">` : ''}
      <div class="row"><button type="button" class="btn" id="gImgUpload">${icon('camera')}${t('Envoyer une image')}</button>
        ${g.image ? `<button type="button" class="btn ghost" id="gImgDel">${t("Retirer l'image")}</button>` : ''}</div>
      <input type="file" id="gImgFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
      <div class="field"><label>${t("Ou adresse d'une image")}</label><input name="url" type="url" placeholder="https://…/image.png" value="${esc(/^https?:/.test(g.image || '') ? g.image : '')}"></div>
    </div>`,
    onOk: async (f) => {
      if (!f.url.value.trim()) throw new Error(t('Indique une adresse, ou envoie une image'));
      const r = await api('PUT', url, { url: f.url.value.trim() });
      if (r) again(r);
      return r;
    }
  });
  const close = () => $('.backdrop [data-close]')?.click();
  $('#gImgUpload').onclick = () => $('#gImgFile').click();
  $('#gImgFile').onchange = async (ev) => {
    const file = ev.target.files[0];
    ev.target.value = '';
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) return toast(t('Image trop lourde (3 Mo max.)'), true);
    const r = await busy($('#gImgUpload'), () => api('PUT', url, file), t('Image enregistrée'));
    if (r) {
      close();
      again(r);
    }
  };
  if ($('#gImgDel')) $('#gImgDel').onclick = async () => {
    const r = await busy($('#gImgDel'), () => api('DELETE', url), t('Image retirée'));
    if (r) {
      close();
      again(r);
    }
  };
}

// ---- Mode "chaines regroupees" ----------------------------------------------------------------
// Les qualites d'une meme chaine (TF1 4K, FHD, HD, SD...) n'en font qu'une, avec ses propres
// groupes et reglages ; la liste du fournisseur reste telle quelle (on revient en arriere sans rien
// perdre). Serveur : src/iptv/merge.js, routes /iptv/:id/merged/...

const merged = (s) => s.options?.lineup === 'merged';
const QUALITY_ORDERS = [
  ['fhd', 'FHD d’abord (FHD, HD, 4K, HDR, SD, H.265)'],
  ['best', 'Toujours la meilleure (4K, HDR, FHD, HD, SD, H.265)']
];

function lineupCard(s) {
  const on = merged(s);
  const m = s.merged;
  return `<div class="card"><h2>${t('Organisation des chaînes')}</h2>
    <div class="setting"><div class="text"><b>${t('Chaînes')}</b><span>${t('« Chaînes regroupées » réunit les qualités d’une même chaîne (TF1 4K, FHD, HD, SD…) en une seule, qui démarre dans la qualité choisie et passe d’elle-même à la suivante si le flux ne vient pas ou se coupe. Ce mode a ses propres groupes et réglages : la liste du fournisseur reste enregistrée, tu peux y revenir sans rien perdre.')}</span></div>
      <div class="control"><select id="optLineup" style="width:auto"><option value="provider" ${on ? '' : 'selected'}>${t('Liste du fournisseur')}</option><option value="merged" ${on ? 'selected' : ''}>${t('Chaînes regroupées')}</option></select></div></div>
    ${on ? `<div class="setting"><div class="text"><b>${t('Ordre des qualités')}</b><span>${t('La première qualité de la liste est lancée en premier, les suivantes servent de secours. La 4K et le HDR demandent un appareil compatible (HEVC, écran HDR).')}</span></div>
      <div class="control"><select id="optQuality" style="width:auto">${QUALITY_ORDERS.map(([k, l]) => `<option value="${k}" ${(s.options.qualityOrder || 'fhd') === k ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select></div></div>
    ${m ? `<p class="small">${esc(t('{shown} chaîne(s) affichée(s) · {multi} chaîne(s) à plusieurs qualités · {n} chaîne(s) en tout ({p} chez le fournisseur, {sep} séparateur(s) retiré(s))', { shown: num(m.shown), multi: num(m.multi), n: num(m.channels), p: num(s.counts.channels), sep: num(m.separators) }))}</p>` : ''}
    ${m?.lost ? `<p class="small" style="color:var(--warn)">${icon('alert')} ${esc(t('{n} association(s) faite(s) à la main perdue(s) : le fournisseur a retiré ou renuméroté ces chaînes.', { n: num(m.lost) }))} <a href="${baseHash()}/${s.id}/channels">${t('Voir')}</a></p>` : ''}
    ${(s.users || []).some((u) => u.mode === 'none') ? `<p class="small muted">${t('Profils en « lu à la source » : la meilleure qualité qui répond est choisie au lancement, mais Stremfin ne voit pas le flux et ne peut pas changer de qualité en cours de lecture.')}</p>` : ''}` : ''}
  </div>`;
}

function bindLineup(el, s) {
  const save = async (sel, options, msg) => {
    const old = [...sel.options].find((o) => o.defaultSelected)?.value;
    if (await busy(null, () => api('PATCH', `/iptv/${s.id}`, { options }), msg)) render();
    else sel.value = old;
  };
  const l = $('#optLineup', el);
  if (l) l.onchange = () => save(l, { lineup: l.value }, l.value === 'merged' ? t('Chaînes regroupées') : t('Liste du fournisseur'));
  const q = $('#optQuality', el);
  if (q) q.onchange = () => save(q, { qualityOrder: q.value }, t('Enregistré'));
}

async function mergedGroupsSection(el, s, tabs) {
  const { groups } = await api('GET', `/iptv/${s.id}/merged/groups`);
  el.innerHTML = `${tabs}<div class="card" style="margin-top:14px">
    <div class="card-head"><div><h2>${t('Groupes des chaînes regroupées')}</h2><p>${t('Tirés des groupes du fournisseur, sans pays ni qualité (« FR| FRANCE FHD HD » et « FR| FRANCE HEVC SD » donnent « FRANCE »). Glisse pour réordonner. Un groupe désactivé masque ses chaînes dans les apps. Un nom vide reprend le nom automatique.')} ${t('Clique sur un nom pour le changer.')}</p></div>
      <div class="row"><button class="btn sm" id="grpOn">${t('Tout activer')}</button><button class="btn sm" id="grpOff">${t('Tout désactiver')}</button><button class="btn sm primary" id="grpAdd">${icon('plus')}${t('Nouveau groupe')}</button></div></div>
    ${groups.length ? `<div class="list" id="grpList">${groups.map((g) => `<div class="item ${g.enabled ? '' : 'off'}" data-key="${esc(g.key)}">
      ${handleBtn(groups.length < 2)}
      ${g.image ? `<div class="logo"><img src="${esc(g.image)}" alt="" loading="lazy" onerror="this.remove()"></div>` : ''}
      <div class="body"><div class="title">${nameEdit(g.name || t('Sans groupe'), g.customName ? g.providerName || t('Sans groupe') : '')} ${g.added ? `<span class="badge accent">${t('Ajouté')}</span>` : ''}</div>
        <div class="meta"><span class="small muted">${t('{on} / {n} chaîne(s) activée(s)', { on: num(g.enabledChannels), n: num(g.channels) })}</span></div></div>
      <div class="actions">
        <a class="btn sm ghost" href="${baseHash()}/${s.id}/channels?group=${encodeURIComponent(g.key)}">${t('Chaînes')}</a>
        <button class="btn sm ghost" data-image="${esc(g.key)}">${icon('camera')}${t('Image')}</button>
        ${g.added ? `<button class="btn ghost icon-only" data-del="${esc(g.key)}" title="${esc(t('Supprimer'))}">${icon('trash')}</button>` : ''}
        ${toggle(`data-enable="${esc(g.key)}" aria-label="${esc(t('Activer'))}"`, g.enabled)}
      </div></div>`).join('')}</div>` : `<div class="empty">${icon('layers')}<p>${t('Aucun groupe')}</p></div>`}
  </div>`;
  const again = () => render();
  const base = `/iptv/${s.id}/merged/groups`;
  const all = async (enabled) => (await busy(null, () => api('PATCH', base, { keys: groups.map((g) => g.key), enabled }), t('Enregistré'))) && again();
  $('#grpOn').onclick = () => all(true);
  $('#grpOff').onclick = () => all(false);
  $('#grpAdd').onclick = async () => {
    const r = await modal({ title: t('Nouveau groupe'), lead: t('Tu pourras y déplacer des chaînes depuis l’onglet Chaînes. Il reste quand la liste change.'), okLabel: t('Créer'), body: `<div class="field"><label>${t('Nom')}</label><input name="name" maxlength="120" required></div>`, onOk: (f) => api('POST', base, { name: f.name.value }) });
    if (r) again();
  };
  const list = $('#grpList');
  if (!list) return;
  stateFilter(list);
  bindNames(list, 120, (k) => groups.find((x) => x.key === k), (g) => ({ name: g.name || t('Sans groupe'), custom: g.customName || '', original: g.providerName || '' }), (g, name) => api('PATCH', base, { key: g.key, name }), (g, name) => Object.assign(g, { customName: name, name: name || g.providerName }));
  sortable(list, async (keys) => (await busy(null, () => api('PUT', `${base}/order`, { keys }), t('Ordre enregistré'))) && again());
  list.addEventListener('change', async (e) => {
    const k = e.target.dataset.enable;
    if (k === undefined) return;
    if (await busy(null, () => api('PATCH', base, { key: k, enabled: e.target.checked }), e.target.checked ? t('Groupe activé') : t('Groupe désactivé'))) e.target.closest('.item').classList.toggle('off', !e.target.checked);
    else e.target.checked = !e.target.checked;
  });
  list.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]');
    const img = e.target.closest('[data-image]');
    if (img) return groupImage(s, groups.find((x) => x.key === img.dataset.image), again, 'merged/groups');
    if (del && (await confirmDialog(t('Supprimer ce groupe ?'), t('Ses chaînes retournent dans leur groupe automatique.'), t('Supprimer'), true))) {
      if (await busy(null, () => api('POST', `${base}/remove`, { key: del.dataset.del }), t('Groupe supprimé'))) again();
    }
  });
}

const qualityBadges = (c) => c.variants.map((v) => `<span class="badge ${v.failed ? 'warn' : 'neutral'} ${v.off ? 'mvar-off' : ''}" title="${esc(v.name)}${v.failed ? ' · ' + esc(t('en panne : {why}', { why: v.failed })) : ''}">${esc(v.label)}</span>`).join('');

function variantRows(c) {
  return `<div class="mvars">${c.variants.map((v, i) => `<div class="mvar ${v.off ? 'off' : ''}">
      <span class="badge ${v.failed ? 'warn' : 'neutral'}">${esc(v.label)}</span>
      <span class="grow">${esc(v.name)}${v.manual ? ` <span class="badge accent">${t('à la main')}</span>` : ''}${v.epg ? '' : ` <span class="faint small">· ${t('sans guide')}</span>`}${v.archive ? ` <span class="faint small">· ${t('replay')}</span>` : ''}${v.failed ? `<br><span class="small" style="color:var(--warn)">${esc(t('En panne depuis peu : {why}. Essayée en dernier pendant 10 min.', { why: v.failed }))}</span>` : ''}</span>
      <button type="button" class="btn ghost sm" data-vup="${i}" title="${esc(t('Monter'))}" ${i ? '' : 'disabled'}>↑</button>
      <button type="button" class="btn ghost sm" data-vdown="${i}" title="${esc(t('Descendre'))}" ${i < c.variants.length - 1 ? '' : 'disabled'}>↓</button>
      ${c.variants.length > 1 ? `<button type="button" class="btn ghost sm" data-vdetach="${esc(v.key)}" title="${esc(t('Cette qualité redevient une chaîne seule'))}">${t('Séparer')}</button>` : ''}
      ${toggle(`data-voff="${esc(v.key)}" aria-label="${esc(t('Utiliser cette qualité'))}"`, !v.off)}
    </div>`).join('')}
    ${c.variants.some((v) => v.manual) ? `<div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost sm" data-mreset="1">${t('Revenir au regroupement automatique')}</button></div>` : ''}
  </div>`;
}

async function mergedChannelsSection(el, s) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const f = { group: params.get('group') || '', state: params.get('state') || '', search: params.get('search') || '', kind: params.get('kind') || '', start: Number(params.get('start')) || 0 };
  const [{ groups }, page, sugg] = await Promise.all([
    api('GET', `/iptv/${s.id}/merged/groups`),
    api('GET', `/iptv/${s.id}/merged/channels?${new URLSearchParams({ group: f.group, state: f.state, search: f.search, kind: f.kind, start: f.start, limit: f.group && !f.search && !f.state && !f.kind ? 500 : PAGE })}`),
    api('GET', `/iptv/${s.id}/merged/suggestions`).catch(() => ({ items: [], lost: [] }))
  ]);
  const reorder = !!f.group && !f.search && !f.state && !f.kind && page.total <= 500;
  const open = new Set((sessionStorage.getItem('stremfin.mvarsOpen') || '').split('|').filter(Boolean));
  el.innerHTML = `${sugg.lost?.length ? `<div class="card" style="border-color:var(--warn)"><p>${icon('alert')} ${esc(t('Associations perdues : le fournisseur a retiré ou renuméroté ces chaînes. Associe à nouveau leurs remplaçantes si besoin.'))}</p>
      <p class="small muted">${sugg.lost.map((x) => esc(x.name)).join(' · ')}</p><button class="btn sm" id="mLostClear">${t('J’ai compris')}</button></div>` : ''}
    <div class="card">
    <form class="row iptv-filters" id="chFilters" style="gap:8px;flex-wrap:wrap">
      <input type="search" name="search" value="${esc(f.search)}" placeholder="${esc(t('Rechercher une chaîne…'))}" class="grow" style="width:auto;min-width:180px">
      <select name="group" style="width:auto"><option value="">${t('Tous les groupes')}</option>${groups.map((g) => `<option value="${esc(g.key)}" ${g.key === f.group ? 'selected' : ''}>${esc(g.name || t('Sans groupe'))} (${num(g.channels)})</option>`).join('')}</select>
      <select name="state" style="width:auto"><option value="">${t('Tous les états')}</option><option value="on" ${f.state === 'on' ? 'selected' : ''}>${t('Affichées')}</option><option value="off" ${f.state === 'off' ? 'selected' : ''}>${t('Désactivées')}</option><option value="hidden" ${f.state === 'hidden' ? 'selected' : ''}>${t('Masquées par leur groupe')}</option></select>
      <select name="kind" style="width:auto"><option value="">${t('Toutes')}</option><option value="multi" ${f.kind === 'multi' ? 'selected' : ''}>${t('Plusieurs qualités')}</option><option value="single" ${f.kind === 'single' ? 'selected' : ''}>${t('Une seule qualité')}</option></select>
      <button class="btn sm" type="submit">${t('Filtrer')}</button>
    </form>
    <div class="row iptv-bulk" style="gap:8px;margin:12px 0;flex-wrap:wrap">
      <label class="check-label"><input type="checkbox" id="chAll"> ${t('Tout cocher')}</label>
      <span class="small muted" id="chSel"></span>
      <button class="btn sm" data-bulk="on">${t('Activer')}</button><button class="btn sm" data-bulk="off">${t('Désactiver')}</button><button class="btn sm" data-bulk="move">${t('Déplacer vers…')}</button><button class="btn sm" data-bulk="associate" title="${esc(t('Réunir les chaînes cochées en une seule (même chaîne, noms différents)'))}">${t('Associer')}</button>
      <span class="grow"></span>${sugg.items.length ? `<button class="btn sm ghost" id="mSugg">${esc(t('Suggestions ({n})', { n: sugg.items.length }))}</button>` : ''}
    </div>
    <p class="small muted">${t('{n} chaîne(s)', { n: num(page.total) })} · ${t('clique sur un nom pour le changer')}${reorder ? ' · ' + t('glisse pour réordonner') : f.group ? '' : ' · ' + t('choisis un groupe pour réordonner ses chaînes')}</p>
    ${page.items.length ? `<div class="list" id="chList">${page.items.map((c) => `<div class="item mitem ${c.enabled && !c.hidden ? '' : 'off'}" data-key="${esc(c.mkey)}">
      ${reorder ? handleBtn(page.items.length < 2) : ''}
      <input type="checkbox" class="ch-pick" value="${esc(c.mkey)}" aria-label="${esc(t('Sélectionner'))}">
      <div class="logo">${c.logo ? `<img src="${esc(c.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : icon('tv')}</div>
      <div class="body"><div class="title">${c.number ? `<span class="faint">${esc(c.number)}</span> ` : ''}${nameEdit(c.name, c.customName ? c.autoName : '')}</div>
        <div class="meta"><span class="badge neutral">${esc(c.groupName || t('Sans groupe'))}</span>${c.hidden ? `<span class="badge warn">${t('Groupe masqué')}</span>` : ''}<span class="mq">${qualityBadges(c)}</span>${c.epg ? '' : `<span class="badge neutral">${t('Sans guide')}</span>`}</div></div>
      <div class="actions"><button class="btn sm ghost" data-vars="1">${c.variants.length > 1 ? esc(t('Qualités ({n})', { n: c.variants.length })) : t('Qualité')}</button><button class="btn sm ghost" data-edit="1">${t('Modifier')}</button>${toggle(`data-enable="${esc(c.mkey)}" aria-label="${esc(t('Activer'))}"`, c.enabled)}</div>
      ${open.has(c.mkey) ? variantRows(c) : ''}</div>`).join('')}</div>` : `<div class="empty">${icon('tv')}<p>${t('Aucune chaîne')}</p></div>`}
    ${!reorder && page.total > PAGE ? `<div class="row" style="justify-content:center;gap:8px;margin-top:12px">
      <button class="btn sm" id="chPrev" ${f.start ? '' : 'disabled'}>${t('← Précédentes')}</button><span class="small muted">${t('{a}–{b} sur {n}', { a: num(f.start + 1), b: num(Math.min(f.start + PAGE, page.total)), n: num(page.total) })}</span>
      <button class="btn sm" id="chNext" ${f.start + PAGE < page.total ? '' : 'disabled'}>${t('Suivantes →')}</button></div>` : ''}
  </div>`;
  const base = `${baseHash()}/${s.id}/channels`;
  const nav = (patch) => {
    const q = new URLSearchParams({ ...f, ...patch });
    for (const [k, v] of [...q]) if (!v || v === 'false' || (k === 'start' && v === '0')) q.delete(k);
    go(`${base}${q.toString() ? '?' + q : ''}`);
  };
  const again = () => mergedChannelsSection(el, s);
  $('#chFilters').onsubmit = (e) => {
    e.preventDefault();
    const x = e.target;
    nav({ search: x.search.value.trim(), group: x.group.value, state: x.state.value, kind: x.kind.value, start: 0 });
  };
  if ($('#chPrev')) $('#chPrev').onclick = () => nav({ start: Math.max(0, f.start - PAGE) });
  if ($('#chNext')) $('#chNext').onclick = () => nav({ start: f.start + PAGE });
  if ($('#mLostClear')) $('#mLostClear').onclick = async () => (await busy(null, () => api('POST', `/iptv/${s.id}/merged/lost/clear`))) && again();
  const picked = () => $$('.ch-pick', el).filter((b) => b.checked).map((b) => b.value);
  const showSel = () => ($('#chSel').textContent = picked().length ? t('{n} sélectionnée(s)', { n: picked().length }) : '');
  $('#chAll').onchange = (e) => {
    $$('.ch-pick', el).forEach((b) => (b.checked = e.target.checked));
    showSel();
  };
  const post = (path, body, msg) => busy(null, () => api('POST', `/iptv/${s.id}/merged/${path}`, body), msg);
  const update = (mkeys, patch, msg) => post('channels/update', { mkeys, patch }, msg);
  $$('[data-bulk]', el).forEach(
    (b) =>
      (b.onclick = async () => {
        const mkeys = picked();
        if (!mkeys.length) return toast(t('Coche au moins une chaîne.'), true);
        if (b.dataset.bulk === 'move') {
          const g = await pickGroup(groups);
          if (g && (await update(mkeys, { group: g }, t('{n} chaîne(s) déplacée(s)', { n: mkeys.length })))) again();
          return;
        }
        if (b.dataset.bulk === 'associate') {
          if (mkeys.length < 2) return toast(t('Coche au moins deux chaînes.'), true);
          const names = mkeys.map((k) => page.items.find((c) => c.mkey === k)?.name || k);
          if (await associateDialog(s, mkeys, names)) again();
          return;
        }
        if (await update(mkeys, { enabled: b.dataset.bulk === 'on' }, t('{n} chaîne(s) modifiée(s)', { n: mkeys.length }))) again();
      })
  );
  if ($('#mSugg')) $('#mSugg').onclick = async () => (await suggestionsDialog(s, sugg.items)) && again();
  const list = $('#chList');
  if (!list) return;
  if (reorder) sortable(list, async (mkeys) => (await busy(null, () => api('PUT', `/iptv/${s.id}/merged/channels/order`, { mkeys }), t('Ordre enregistré'))) && again());
  const itemOf = (mkey) => page.items.find((c) => c.mkey === mkey);
  bindNames(list, 200, itemOf, (c) => ({ name: c.name, custom: c.customName || '', original: c.autoName }), (c, name) => api('POST', `/iptv/${s.id}/merged/channels/update`, { mkeys: [c.mkey], patch: { name } }), (c, name) => Object.assign(c, { customName: name, name: name || c.autoName }));
  const redraw = (c) => {
    const i = page.items.findIndex((x) => x.mkey === c.mkey);
    if (i >= 0) page.items[i] = c;
    const row = $$('.mitem', list).find((r) => r.dataset.key === c.mkey);
    if (!row) return;
    $('.mq', row).innerHTML = qualityBadges(c);
    const box = $('.mvars', row);
    if (box) box.outerHTML = variantRows(c);
  };
  list.addEventListener('change', async (e) => {
    if (e.target.classList?.contains('ch-pick')) return showSel();
    const k = e.target.dataset.enable;
    const v = e.target.dataset.voff;
    if (k !== undefined) {
      if (await update([k], { enabled: e.target.checked }, e.target.checked ? t('Chaîne activée') : t('Chaîne désactivée'))) e.target.closest('.item').classList.toggle('off', !e.target.checked);
      else e.target.checked = !e.target.checked;
    } else if (v !== undefined) {
      const mkey = e.target.closest('.mitem').dataset.key;
      const r = await post('variants', { mkey, off: { [v]: !e.target.checked } }, e.target.checked ? t('Qualité utilisée') : t('Qualité jamais utilisée'));
      if (r?.channel) redraw(r.channel);
      else e.target.checked = !e.target.checked;
    }
  });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    const row = b?.closest('.mitem');
    if (!row) return;
    const mkey = row.dataset.key;
    if (b.dataset.vars !== undefined) {
      const box = $('.mvars', row);
      if (box) {
        box.remove();
        open.delete(mkey);
      } else {
        row.insertAdjacentHTML('beforeend', variantRows(itemOf(mkey)));
        open.add(mkey);
      }
      sessionStorage.setItem('stremfin.mvarsOpen', [...open].slice(-30).join('|'));
    } else if (b.dataset.edit !== undefined) {
      if (await editMerged(s, itemOf(mkey), groups)) again();
    } else if (b.dataset.vup !== undefined || b.dataset.vdown !== undefined) {
      const keys = itemOf(mkey).variants.map((v) => v.key);
      const i = Number(b.dataset.vup ?? b.dataset.vdown);
      const j = b.dataset.vup !== undefined ? i - 1 : i + 1;
      [keys[i], keys[j]] = [keys[j], keys[i]];
      const r = await post('variants', { mkey, order: keys }, t('Ordre enregistré'));
      if (r?.channel) redraw(r.channel);
    } else if (b.dataset.vdetach !== undefined) {
      if (await post('detach', { key: b.dataset.vdetach }, t('Qualité séparée : elle redevient une chaîne seule'))) again();
    } else if (b.dataset.mreset !== undefined) {
      if (await confirmDialog(t('Revenir au regroupement automatique ?'), t('Les associations et séparations faites à la main sur cette chaîne sont retirées.'), t('Revenir'))) {
        if (await post('reset', { mkey }, t('Regroupement automatique rétabli'))) again();
      }
    }
  });
}

/** Associer des chaines en une : nom garde au choix (ou un autre). */
function associateDialog(s, mkeys, names) {
  return modal({
    title: t('Associer {n} chaînes', { n: mkeys.length }),
    lead: t('Pour une même chaîne que le fournisseur nomme différemment (« NAT GEO WILD » et « NATIONAL GEO WILD »). Leurs qualités sont réunies et triées selon l’ordre choisi.'),
    okLabel: t('Associer'),
    body: `<div class="stack">
      <div class="field"><label>${t('Nom de la chaîne')}</label>${names.map((n, i) => `<label class="check-label"><input type="radio" name="pick" value="${esc(n)}" ${i ? '' : 'checked'}> ${esc(n)}</label>`).join('')}
        <label class="check-label"><input type="radio" name="pick" value=""> ${t('Autre :')} <input name="other" maxlength="200" style="width:auto" class="grow"></label></div>
    </div>`,
    onOk: (f) => {
      const name = f.pick.value || f.other.value.trim();
      if (!name) throw new Error(t('Indique le nom de la chaîne'));
      return api('POST', `/iptv/${s.id}/merged/associate`, { mkeys, name });
    }
  });
}

/** Suggestions d'association (memes noms, nom contenu dans l'autre) : associer ou ignorer. */
function suggestionsDialog(s, items) {
  let changed = false;
  const draw = (list) =>
    list.length
      ? `<div class="list">${list.map((x, i) => `<div class="item"><div class="body"><div class="title">${x.names.map(esc).join(' + ')}</div><div class="meta"><span class="small muted">${esc(t(x.why))}</span></div></div>
          <div class="actions"><button type="button" class="btn sm" data-sassoc="${i}">${t('Associer')}</button><button type="button" class="btn sm ghost" data-signore="${i}">${t('Ignorer')}</button></div></div>`).join('')}</div>`
      : `<p class="muted">${t('Plus aucune suggestion.')}</p>`;
  const p = modal({
    title: t('Suggestions d’association'),
    lead: t('Chaînes qui semblent être la même. Vérifie avant d’associer : « MY TF1 » n’est pas « TF1 ». « Ignorer » ne les propose plus.'),
    okLabel: t('Fermer'),
    cancelLabel: '',
    wide: true,
    body: `<div id="mSuggBox">${draw(items)}</div>`,
    onOk: () => true
  });
  const box = $('#mSuggBox');
  box.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-sassoc]');
    const ig = e.target.closest('[data-signore]');
    if (!a && !ig) return;
    const x = items[Number(a ? a.dataset.sassoc : ig.dataset.signore)];
    if (!x) return;
    // Nom garde : le plus court (« FRANCE 4 » plutot que « FREE SAS FRANCE 4 »).
    const name = [...x.names].sort((u, v) => u.length - v.length)[0];
    const ok = a ? await busy(a, () => api('POST', `/iptv/${s.id}/merged/associate`, { mkeys: x.mkeys, name }), t('Chaînes associées')) : await busy(ig, () => api('POST', `/iptv/${s.id}/merged/suggestions/ignore`, { mkeys: x.mkeys }));
    if (!ok) return;
    changed = true;
    items = items.filter((y) => y !== x && !y.mkeys.some((k) => x.mkeys.includes(k)));
    box.innerHTML = draw(items);
  });
  return p.then(() => changed);
}

/** Modifier une chaine regroupee : nom, numero, groupe, logo, guide (toutes ses qualites). */
function editMerged(s, c, groups) {
  setTimeout(() => {
    const form = [...document.querySelectorAll('.backdrop form')].pop();
    if (form) form.dataset.source = s.id;
  });
  const field = (name, label, value, auto, extra = '') =>
    `<div class="field"><label>${label}</label><input name="${name}" value="${esc(value)}" placeholder="${esc(auto || '')}" ${extra}><span class="help">${auto ? t('Vide : automatique ({v}).', { v: esc(auto) }) : t('Vide : automatique.')}</span></div>`;
  return modal({
    title: t('Modifier « {name} »', { name: c.name }),
    okLabel: t('Enregistrer'),
    wide: true,
    body: `<div class="stack">
      ${field('name', t('Nom'), c.customName, c.autoName, 'maxlength="200"')}
      <div class="row" style="gap:12px"><div class="grow">${field('number', t('Numéro'), c.number, '', 'inputmode="decimal"')}</div>
        <div class="grow"><div class="field"><label>${t('Groupe')}</label><select name="group"><option value="">${esc(t('Automatique'))}</option>${groups.map((g) => `<option value="${esc(g.key)}" ${g.key === c.customGroup ? 'selected' : ''}>${esc(g.name || t('Sans groupe'))}</option>`).join('')}</select></div></div></div>
      ${field('logo', t('Logo (adresse d’une image)'), c.customLogo, c.customLogo ? '' : c.logo)}
      <div class="field"><label>${t('Identifiant dans le guide (tvg-id)')}</label><input name="epg" placeholder="${esc(t('Inchangé'))}"><span class="help">${t('Appliqué à toutes ses qualités. Vide : inchangé.')}</span></div>
      <div class="row" style="gap:8px"><input type="search" id="epgFind" class="grow" style="width:auto" value="${esc(c.name)}" placeholder="${esc(t('Chercher une chaîne dans les guides…'))}"><button type="button" class="btn sm" id="epgFindBtn">${t('Chercher')}</button></div>
      <div class="iptv-group-list" id="epgResults" hidden></div>
      <p class="small muted">${c.epg ? t('Une de ses qualités est associée au guide.') : t('Aucune de ses qualités n’est associée au guide.')}</p>
    </div>`,
    onOk: (f) => {
      const patch = { name: f.name.value, number: f.number.value, group: f.group.value || null, logo: f.logo.value };
      if (f.epg.value.trim()) patch.epg = f.epg.value.trim();
      return api('POST', `/iptv/${s.id}/merged/channels/update`, { mkeys: [c.mkey], patch });
    }
  });
}

/** Onglet Films ou Series de la page Groupes : categories du fournisseur, activees ou masquees. */
function vodGroupsSection(el, s, kind, cats, tabs) {
  const lib = kind === 'movie' ? s.options?.movies : s.options?.series;
  const draw = () => {
    el.innerHTML = `${tabs}<div class="card" style="margin-top:14px">
      <div class="card-head"><div><h2>${kind === 'movie' ? t('Catégories de films') : t('Catégories de séries')}</h2><p>${t('Une catégorie désactivée disparaît de la bibliothèque et de la recherche de secours. Elle reste désactivée aux prochaines mises à jour.')}</p></div>
        <div class="row"><button class="btn sm" id="vgOn">${t('Tout activer')}</button><button class="btn sm" id="vgOff">${t('Tout désactiver')}</button></div></div>
      ${lib ? '' : `<p class="small muted" style="margin-top:0">${t('La bibliothèque n’est pas affichée dans les apps (onglet Résumé) : ces catégories servent seulement à la recherche de secours.')}</p>`}
      ${cats.length ? `<input type="search" id="vgSearch" placeholder="${esc(t('Rechercher un groupe…'))}" style="margin-bottom:10px">
      <div class="list" id="vgList">${cats.map((c) => `<div class="item ${c.enabled ? '' : 'off'}" data-name="${esc(c.name.toLowerCase())}">
        <div class="body"><div class="title">${esc(c.name || t('Sans catégorie'))}</div>
          <div class="meta"><span class="small muted">${esc(kind === 'movie' ? t('{n} film(s)', { n: num(c.count) }) : t('{n} série(s)', { n: num(c.count) }))}</span></div></div>
        <div class="actions">${toggle(`data-vg="${esc(c.key)}" aria-label="${esc(t('Activer'))}"`, c.enabled)}</div></div>`).join('')}</div>` : `<div class="empty">${icon('film')}<p>${kind === 'movie' ? t('Aucun film chez ce fournisseur.') : t('Aucune série chez ce fournisseur.')}</p></div>`}
    </div>`;
  };
  draw();
  const send = (keys, enabled) => busy(null, () => api('PATCH', `/iptv/${s.id}/vodgroups`, { kind, keys, enabled }), enabled ? t('Groupe activé') : t('Groupe désactivé'));
  const bind = () => {
    $$('[data-grp-tab]', el).forEach((b) => (b.onclick = () => (location.hash = `${baseHash()}/${s.id}/groups${b.dataset.grpTab === 'live' ? '' : `?kind=${b.dataset.grpTab}`}`)));
    const all = async (enabled) => {
      const r = await send(cats.map((c) => c.key), enabled);
      if (r) {
        cats = r[kind];
        draw();
        bind();
      }
    };
    $('#vgOn').onclick = () => all(true);
    $('#vgOff').onclick = () => all(false);
    const search = $('#vgSearch');
    if (search) search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      $$('#vgList .item').forEach((i) => (i.hidden = q && !i.dataset.name.includes(q)));
    };
    const list = $('#vgList');
    stateFilter(list);
    if (list) list.onchange = async (e) => {
      const k = e.target.dataset.vg;
      if (k === undefined) return;
      if (await send([k], e.target.checked)) {
        e.target.closest('.item').classList.toggle('off', !e.target.checked);
        const c = cats.find((x) => x.key === k);
        if (c) c.enabled = e.target.checked;
      } else e.target.checked = !e.target.checked;
    };
  };
  bind();
}

// ---- Chaines --------------------------------------------------------------------------------

const PAGE = 100;

async function channelsSection(el, s) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const f = { group: params.get('group') || '', state: params.get('state') || '', search: params.get('search') || '', epg: params.get('epg') || '', archive: params.get('archive') === 'true', start: Number(params.get('start')) || 0 };
  const [{ groups }, page] = await Promise.all([api('GET', `/iptv/${s.id}/groups`), api('GET', `/iptv/${s.id}/channels?${new URLSearchParams({ group: f.group, state: f.state, search: f.search, epg: f.epg, archive: f.archive, start: f.start, limit: f.group && !f.search && !f.state && !f.epg ? 500 : PAGE })}`)]);
  // Ordre a la main : dans un groupe, sans recherche ni filtre d'etat.
  const reorder = !!f.group && !f.search && !f.state && !f.epg && !f.archive && page.total <= 500;
  const groupName = (k) => groups.find((g) => g.key === k)?.name || t('Sans groupe');
  const quick = localStorage.getItem('stremfin.iptvQuick') === '1';
  el.innerHTML = `<div class="card">
    <form class="row iptv-filters" id="chFilters" style="gap:8px;flex-wrap:wrap">
      <input type="search" name="search" value="${esc(f.search)}" placeholder="${esc(t('Rechercher une chaîne…'))}" class="grow" style="width:auto;min-width:180px">
      <select name="group" style="width:auto"><option value="">${t('Tous les groupes')}</option>${groups.map((g) => `<option value="${esc(g.key)}" ${g.key === f.group ? 'selected' : ''}>${esc(g.name || t('Sans groupe'))} (${num(g.channels)})</option>`).join('')}</select>
      <select name="state" style="width:auto"><option value="">${t('Tous les états')}</option><option value="on" ${f.state === 'on' ? 'selected' : ''}>${t('Affichées')}</option><option value="off" ${f.state === 'off' ? 'selected' : ''}>${t('Désactivées')}</option><option value="hidden" ${f.state === 'hidden' ? 'selected' : ''}>${t('Masquées par leur groupe')}</option></select>
      <select name="epg" style="width:auto"><option value="">${t('Guide : toutes')}</option><option value="with" ${f.epg === 'with' ? 'selected' : ''}>${t('Avec guide')}</option><option value="without" ${f.epg === 'without' ? 'selected' : ''}>${t('Sans guide')}</option></select>
      <label class="check-label"><input type="checkbox" name="archive" ${f.archive ? 'checked' : ''}> ${t('Replay')}</label>
      <button class="btn sm" type="submit">${t('Filtrer')}</button>
    </form>
    <div class="row iptv-bulk" style="gap:8px;margin:12px 0;flex-wrap:wrap">
      <label class="check-label"><input type="checkbox" id="chAll"> ${t('Tout cocher')}</label>
      <span class="small muted" id="chSel"></span>
      <button class="btn sm" data-bulk="on">${t('Activer')}</button><button class="btn sm" data-bulk="off">${t('Désactiver')}</button><button class="btn sm" data-bulk="move">${t('Déplacer vers…')}</button>
      <span class="grow"></span><label class="check-label" title="${esc(t('Modifier le numéro, le nom et le tvg-id directement dans la liste'))}"><input type="checkbox" id="chQuick" ${quick ? 'checked' : ''}> ${t('Édition rapide')}</label><button class="btn sm ghost" id="chKeyword">${t('Modifier par mot-clé…')}</button>
    </div>
    <p class="small muted">${t('{n} chaîne(s)', { n: num(page.total) })} · ${t('clique sur un nom pour le changer')}${reorder ? ' · ' + t('glisse pour réordonner') : f.group ? '' : ' · ' + t('choisis un groupe pour réordonner ses chaînes')}</p>
    ${page.items.length ? `<div class="list" id="chList">${page.items.map((c) => `<div class="item ${c.enabled && c.groupEnabled ? '' : 'off'}" data-key="${esc(c.key)}">
      ${reorder ? handleBtn(page.items.length < 2) : ''}
      <input type="checkbox" class="ch-pick" value="${esc(c.key)}" aria-label="${esc(t('Sélectionner'))}">
      <div class="logo">${c.logo ? `<img src="${esc(c.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : icon('tv')}</div>
      <div class="body">${quick ? quickFields(c) : `<div class="title">${c.number ? `<span class="faint">${esc(c.number)}</span> ` : ''}${nameEdit(c.name, c.custom.name ? c.providerName : '')}</div>`}
        <div class="meta"><span class="badge neutral">${esc(groupName(c.group))}</span>${c.archiveDays ? `<span class="badge accent">${esc(t('Replay {n} j', { n: c.archiveDays }))}</span>` : ''}${c.groupEnabled ? '' : `<span class="badge warn">${t('Groupe masqué')}</span>`}<span class="ch-guide">${guideBadge(c.guide)}</span></div></div>
      <div class="actions"><button class="btn sm ghost" data-edit="${esc(c.key)}">${t('Modifier')}</button>${toggle(`data-enable="${esc(c.key)}" aria-label="${esc(t('Activer'))}"`, c.enabled)}</div></div>`).join('')}</div>` : `<div class="empty">${icon('tv')}<p>${t('Aucune chaîne')}</p></div>`}
    ${!reorder && page.total > PAGE ? `<div class="row" style="justify-content:center;gap:8px;margin-top:12px">
      <button class="btn sm" id="chPrev" ${f.start ? '' : 'disabled'}>${t('← Précédentes')}</button><span class="small muted">${t('{a}–{b} sur {n}', { a: num(f.start + 1), b: num(Math.min(f.start + PAGE, page.total)), n: num(page.total) })}</span>
      <button class="btn sm" id="chNext" ${f.start + PAGE < page.total ? '' : 'disabled'}>${t('Suivantes →')}</button></div>` : ''}
  </div>`;
  const base = `${baseHash()}/${s.id}/channels`;
  const nav = (patch) => {
    const q = new URLSearchParams({ ...f, ...patch });
    for (const [k, v] of [...q]) if (!v || v === 'false' || (k === 'start' && v === '0')) q.delete(k);
    go(`${base}${q.toString() ? '?' + q : ''}`);
  };
  $('#chFilters').onsubmit = (e) => {
    e.preventDefault();
    const x = e.target;
    nav({ search: x.search.value.trim(), group: x.group.value, state: x.state.value, epg: x.epg.value, archive: x.archive.checked, start: 0 });
  };
  if ($('#chPrev')) $('#chPrev').onclick = () => nav({ start: Math.max(0, f.start - PAGE) });
  if ($('#chNext')) $('#chNext').onclick = () => nav({ start: f.start + PAGE });
  const again = () => channelsSection(el, s);
  const picked = () => $$('.ch-pick', el).filter((b) => b.checked).map((b) => b.value);
  const showSel = () => ($('#chSel').textContent = picked().length ? t('{n} sélectionnée(s)', { n: picked().length }) : '');
  el.addEventListener('change', (e) => e.target.classList?.contains('ch-pick') && showSel());
  $('#chAll').onchange = (e) => {
    $$('.ch-pick', el).forEach((b) => (b.checked = e.target.checked));
    showSel();
  };
  const update = (keys, patch, msg) => busy(null, () => api('POST', `/iptv/${s.id}/channels/update`, { keys, patch }), msg);
  $$('[data-bulk]', el).forEach(
    (b) =>
      (b.onclick = async () => {
        const keys = picked();
        if (!keys.length) return toast(t('Coche au moins une chaîne.'), true);
        if (b.dataset.bulk === 'move') {
          const g = await pickGroup(groups);
          if (g && (await update(keys, { group: g }, t('{n} chaîne(s) déplacée(s)', { n: keys.length })))) again();
          return;
        }
        if (await update(keys, { enabled: b.dataset.bulk === 'on' }, t('{n} chaîne(s) modifiée(s)', { n: keys.length }))) again();
      })
  );
  $('#chKeyword').onclick = async () => (await keywordDialog(s, groups, f)) && again();
  $('#chQuick').onchange = (e) => {
    localStorage.setItem('stremfin.iptvQuick', e.target.checked ? '1' : '0');
    again();
  };
  const list = $('#chList');
  if (!list) return;
  if (reorder) sortable(list, async (keys) => (await busy(null, () => api('PUT', `/iptv/${s.id}/channels/order`, { keys }), t('Ordre enregistré'))) && again());
  if (quick) bindQuick(list, s, page.items);
  else
    bindNames(list, 200, (k) => page.items.find((c) => c.key === k), (c) => ({ name: c.name, custom: c.custom.name || '', original: c.provider.name || c.providerName }), (c, name) => api('POST', `/iptv/${s.id}/channels/update`, { keys: [c.key], patch: { name } }), (c, name) => {
      c.custom.name = name;
      c.name = name || c.provider.name || c.providerName;
    });
  list.addEventListener('change', async (e) => {
    const k = e.target.dataset.enable;
    if (k === undefined) return;
    if (await update([k], { enabled: e.target.checked }, e.target.checked ? t('Chaîne activée') : t('Chaîne désactivée'))) e.target.closest('.item').classList.toggle('off', !e.target.checked);
    else e.target.checked = !e.target.checked;
  });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-edit]');
    if (!b) return;
    const c = page.items.find((x) => x.key === b.dataset.edit);
    if (await editChannel(s, c, groups)) again();
  });
}

// ---- Edition rapide (onglet Chaines) ------------------------------------------------------
// Numero, nom et tvg-id modifiables dans la liste : enregistres en quittant le champ, avec Entree
// ou en choisissant une suggestion,
// vide = la valeur du fournisseur. Le tvg-id propose les chaines des guides en cours de frappe.

/** Chaine du guide associee (et ce qui passe), ou « Sans guide ». */
function guideBadge(g) {
  return g ? `<span class="small faint" title="${esc(t('Chaîne du guide'))}">${icon('clock')} ${esc(g.id)}${g.host ? ` <span class="faint">(${esc(g.host.replace(/^https?:\/\//, ''))})</span>` : ''}${g.now ? ' · ' + esc(g.now) : ''}</span>` : `<span class="badge neutral">${t('Sans guide')}</span>`;
}

function quickFields(c) {
  const f = (name, label, value, provider, attrs, cls = '') => `<label class="ch-f ${cls}"><span>${label}</span><input class="ch-q" data-field="${name}" value="${esc(value)}" placeholder="${esc(provider || '')}" data-saved="${esc(value)}" autocomplete="off" ${attrs}></label>`;
  return `<div class="ch-quick">
    ${f('number', t('Numéro'), c.custom.number, c.provider.number, 'inputmode="decimal"', 'num')}
    ${f('name', t('Nom'), c.custom.name, c.provider.name, `maxlength="200" title="${esc(t('Nom (vide : celui du fournisseur)'))}"`, 'grow')}
    ${f('epg', t('Guide (tvg-id)'), c.custom.epg, c.provider.epg, `title="${esc(t('Tape le nom de la chaîne : les correspondances des guides s’affichent, choisis-en une. Vide : celui du fournisseur.'))}"`, 'epg')}
  </div>`;
}

function bindQuick(list, s, items) {
  // Liste des correspondances des guides, sous le champ tvg-id en cours de frappe.
  const pop = document.createElement('div');
  pop.className = 'ch-epg-pop';
  pop.hidden = true;
  document.body.appendChild(pop);
  let target = null;
  let timer = null;
  let seq = 0;
  const close = () => {
    pop.hidden = true;
    target = null;
  };
  const place = () => {
    if (!target) return;
    const r = target.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 428))}px`;
    pop.style.top = `${r.bottom + 4}px`;
  };
  // La liste disparait avec la page (changement de page ou nouveau rendu).
  const gone = new MutationObserver(() => {
    if (!document.body.contains(list)) {
      pop.remove();
      gone.disconnect();
      window.removeEventListener('scroll', place, true);
    }
  });
  gone.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('scroll', place, true);

  const save = async (inp, value) => {
    if (value === inp.dataset.saved || inp.disabled) return;
    const item = inp.closest('.item');
    inp.disabled = true;
    const r = await busy(null, () => api('POST', `/iptv/${s.id}/channels/update`, { keys: [item.dataset.key], patch: { [inp.dataset.field]: value } }), t('Enregistré'));
    inp.disabled = false;
    if (!r) {
      inp.value = inp.dataset.saved;
      return;
    }
    inp.value = value;
    inp.dataset.saved = value;
    const c = items.find((x) => x.key === item.dataset.key);
    if (c) c.custom[inp.dataset.field] = value;
    if (r.channel) $('.ch-guide', item).innerHTML = guideBadge(r.channel.guide);
  };

  const search = (inp) => {
    clearTimeout(timer);
    const q = inp.value.trim();
    if (q.length < 2) return close();
    timer = setTimeout(async () => {
      const mine = ++seq;
      target = inp;
      place();
      pop.hidden = false;
      pop.innerHTML = `<div class="ch-epg-empty">${t('Recherche dans les guides…')}</div>`;
      const r = await api('GET', `/iptv/${s.id}/guides/search?q=${encodeURIComponent(q)}`).catch(() => null);
      if (mine !== seq || target !== inp) return;
      const found = r?.items || [];
      pop.innerHTML = found.length
        ? found.map((x) => `<button type="button" class="ch-epg-opt" data-id="${esc(x.id)}">
            <span class="ch-epg-logo">${x.icon ? `<img src="${esc(x.icon)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : icon('tv')}</span>
            ${epgResultText(x)}</button>`).join('')
        : `<div class="ch-epg-empty">${t('Aucune chaîne trouvée dans les guides.')}</div>`;
    }, 250);
  };

  list.addEventListener('input', (e) => {
    const inp = e.target.closest('.ch-q[data-field="epg"]');
    if (inp) search(inp);
  });
  list.addEventListener('focusin', (e) => {
    const inp = e.target.closest('.ch-q[data-field="epg"]');
    if (inp && inp !== target && !pop.hidden) close();
  });
  // Choix d'une correspondance : pointerdown, avant que le champ perde le focus.
  pop.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.ch-epg-opt');
    if (!b || !target) return;
    e.preventDefault();
    const inp = target;
    close();
    save(inp, b.dataset.id);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && e.target !== target) close();
  });
  list.addEventListener('keydown', (e) => {
    const inp = e.target.closest('.ch-q');
    if (!inp) return;
    const opts = [...pop.querySelectorAll('.ch-epg-opt')];
    const open = !pop.hidden && target === inp && opts.length;
    const cur = opts.findIndex((o) => o.classList.contains('active'));
    if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? Math.min(opts.length - 1, cur + 1) : Math.max(0, cur - 1);
      opts.forEach((o, i) => o.classList.toggle('active', i === next));
      opts[next].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && cur >= 0) {
        close();
        save(inp, opts[cur].dataset.id);
      } else {
        close();
        save(inp, inp.value.trim());
      }
    } else if (e.key === 'Escape') {
      if (!pop.hidden) close();
      else inp.value = inp.dataset.saved;
    }
  });
  // Quitter le champ enregistre ce qui est tape (sauf pendant le choix dans la liste).
  list.addEventListener('change', (e) => {
    const inp = e.target.closest('.ch-q');
    if (!inp || (inp === target && !pop.hidden)) return;
    save(inp, inp.value.trim());
  });
  list.addEventListener('focusout', (e) => {
    const inp = e.target.closest('.ch-q[data-field="epg"]');
    if (!inp) return;
    // Clic ailleurs que dans la liste : fermee, et ce qui est tape est enregistre.
    setTimeout(() => {
      if (target === inp && document.activeElement !== inp) {
        close();
        save(inp, inp.value.trim());
      }
    }, 150);
  });
}

function pickGroup(groups) {
  return modal({
    title: t('Déplacer vers un groupe'),
    okLabel: t('Déplacer'),
    body: `<div class="field"><label>${t('Groupe')}</label><select name="group">${groups.map((g) => `<option value="${esc(g.key)}">${esc(g.name || t('Sans groupe'))}</option>`).join('')}</select></div>`,
    onOk: (f) => f.group.value
  });
}

/**
 * Resultat d'une recherche dans les guides : nom, identifiant, ce qui passe, et les guides qui
 * proposent la chaine, dans l'ordre de priorite (celui qui sera utilise en evidence).
 */
function epgResultText(x) {
  const guides = x.guides || [{ host: x.guideHost, provider: false, rank: 1, programs: true, used: true }];
  const label = (g) => (g.provider ? t('Fournisseur IPTV') : g.host || '?');
  const tag = (g) =>
    `<span class="badge ${g.used ? (g.programs ? 'ok' : 'warn') : 'neutral'} ${g.programs || g.used ? '' : 'epg-empty'}" title="${esc(
      [t('Priorité {n}', { n: g.rank }), g.provider ? g.host : '', g.used ? (g.programs ? t('programmes pris dans ce guide') : t('aucun programme pour cette chaîne')) : g.programs ? t('secours') : t('aucun programme pour cette chaîne')].filter(Boolean).join(' · ')
    )}">${g.used ? icon('check') : ''}${esc(label(g))}</span>`;
  return `<span class="ch-epg-text"><b>${esc(x.names[0] || x.id)}</b><span class="small faint">${esc(x.id)}</span>
    <span class="ch-epg-guides">${guides.map(tag).join('')}</span>${x.now ? `<span class="small muted">${icon('clock')} ${esc(x.now)}</span>` : ''}</span>`;
}

// Recherche d'une chaine dans les guides (fenetre de modification d'une chaine).
document.addEventListener('click', async (e) => {
  if (e.target.id !== 'epgFindBtn') return;
  const form = e.target.closest('form');
  const box = $('#epgResults', form);
  const sid = form.dataset.source;
  const r = await busy(e.target, () => api('GET', `/iptv/${sid}/guides/search?q=${encodeURIComponent($('#epgFind', form).value.trim())}`));
  if (!r) return;
  box.hidden = false;
  box.innerHTML = r.items.length
    ? r.items.map((x) => `<button type="button" class="ch-epg-opt epg-pick" data-id="${esc(x.id)}">
        <span class="ch-epg-logo">${x.icon ? `<img src="${esc(x.icon)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : icon('tv')}</span>${epgResultText(x)}</button>`).join('')
    : `<p class="small muted">${t('Aucune chaîne trouvée dans les guides.')}</p>`;
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('.epg-pick');
  if (!b) return;
  const form = b.closest('form');
  form.epg.value = b.dataset.id;
  $('#epgResults', form).hidden = true;
});

function editChannel(s, c, groups) {
  setTimeout(() => {
    const form = [...document.querySelectorAll('.backdrop form')].pop();
    if (form) form.dataset.source = s.id;
  });
  const field = (name, label, value, provider, extra = '') =>
    `<div class="field"><label>${label}</label><input name="${name}" value="${esc(value)}" placeholder="${esc(provider || '')}" ${extra}><span class="help">${provider ? t('Vide : celui du fournisseur ({v}).', { v: esc(provider) }) : t('Vide : celui du fournisseur.')}</span></div>`;
  return modal({
    title: t('Modifier « {name} »', { name: c.name }),
    okLabel: t('Enregistrer'),
    wide: true,
    body: `<div class="stack">
      ${field('name', t('Nom'), c.custom.name, c.provider.name, 'maxlength="200"')}
      <div class="row" style="gap:12px"><div class="grow">${field('number', t('Numéro'), c.custom.number, c.provider.number, 'inputmode="decimal"')}</div>
        <div class="grow"><div class="field"><label>${t('Groupe')}</label><select name="group"><option value="">${esc(t('Celui du fournisseur ({g})', { g: groups.find((g) => g.key === c.provider.group)?.name || t('Sans groupe') }))}</option>${groups.map((g) => `<option value="${esc(g.key)}" ${g.key === c.custom.group ? 'selected' : ''}>${esc(g.name || t('Sans groupe'))}</option>`).join('')}</select></div></div></div>
      ${field('logo', t('Logo (adresse d’une image)'), c.custom.logo, c.provider.logo)}
      ${field('epg', t('Identifiant dans le guide (tvg-id)'), c.custom.epg, c.provider.epg)}
      <div class="row" style="gap:8px"><input type="search" id="epgFind" class="grow" style="width:auto" placeholder="${esc(t('Chercher une chaîne dans les guides…'))}"><button type="button" class="btn sm" id="epgFindBtn">${t('Chercher')}</button></div>
      <div class="iptv-group-list" id="epgResults" hidden></div>
      ${c.guide ? `<p class="small muted">${esc(t('Associée à {id}', { id: c.guide.id }))}${c.guide.now ? ' · ' + esc(t('en ce moment : {t}', { t: c.guide.now })) : ''}</p>` : `<p class="small muted">${t('Aucune chaîne du guide associée.')}</p>`}
    </div>`,
    onOk: (f) => api('POST', `/iptv/${s.id}/channels/update`, { keys: [c.key], patch: { name: f.name.value, number: f.number.value, group: f.group.value || null, logo: f.logo.value, epg: f.epg.value } })
  });
}

/** Modification en lot par mot-cle : le nombre de chaines touchees s'affiche avant. */
async function keywordDialog(s, groups, f) {
  return modal({
    title: t('Modifier par mot-clé'),
    lead: t('Toutes les chaînes dont le nom contient ce mot (dans le groupe choisi, ou partout).'),
    okLabel: t('Appliquer'),
    body: `<div class="stack">
      <div class="field"><label>${t('Mot-clé')}</label><input name="search" value="${esc(f.search)}" required></div>
      <div class="field"><label>${t('Groupe')}</label><select name="group"><option value="">${t('Tous les groupes')}</option>${groups.map((g) => `<option value="${esc(g.key)}" ${g.key === f.group ? 'selected' : ''}>${esc(g.name || t('Sans groupe'))}</option>`).join('')}</select></div>
      <div class="field"><label>${t('Action')}</label><select name="action"><option value="off">${t('Désactiver')}</option><option value="on">${t('Activer')}</option><option value="move">${t('Déplacer vers un groupe')}</option></select></div>
      <div class="field" data-move hidden><label>${t('Vers le groupe')}</label><select name="to">${groups.map((g) => `<option value="${esc(g.key)}">${esc(g.name || t('Sans groupe'))}</option>`).join('')}</select></div>
      <p class="small" id="kwCount"></p>
    </div>`,
    onOk: async (x) => {
      const match = { search: x.search.value.trim(), group: x.group.value || undefined };
      const patch = x.action.value === 'move' ? { group: x.to.value } : { enabled: x.action.value === 'on' };
      const { count } = await api('POST', `/iptv/${s.id}/channels/update`, { match, dryRun: true });
      if (!count) throw new Error(t('Aucune chaîne ne contient ce mot.'));
      const counter = $('#kwCount', x);
      if (counter.dataset.confirmed !== String(count) + JSON.stringify(match) + JSON.stringify(patch)) {
        counter.dataset.confirmed = String(count) + JSON.stringify(match) + JSON.stringify(patch);
        counter.textContent = t('{n} chaîne(s) seront modifiées. Valide à nouveau pour appliquer.', { n: num(count) });
        return false;
      }
      const r = await api('POST', `/iptv/${s.id}/channels/update`, { match, patch });
      toast(t('{n} chaîne(s) modifiée(s)', { n: num(r.count) }));
      return r;
    }
  });
}
document.addEventListener('change', (e) => {
  if (e.target.name !== 'action' || !e.target.closest('.modal')) return;
  const m = $('[data-move]', e.target.closest('form'));
  if (m) m.hidden = e.target.value !== 'move';
});

// ---- Onglet "TV en direct" d'un profil ----------------------------------------------------------

async function profileTab(el, p, sub = []) {
  // Page d'une source privee de l'utilisateur (#/me/iptv/<id>/<section>).
  if (p.self && sub[0]) return sourcePage(el, sub[0], (sub[1] || 'summary').split('?')[0], '#/me/iptv');
  const view = await api('GET', '/iptv');
  const fresh = await api('GET', `/profiles/${p.id}`);
  const mine = p.self ? view.sources.filter((s) => s.private && s.mine) : [];
  el.innerHTML = `<div class="card">
    <div class="card-head"><div><h2>${t('TV en direct')}</h2><p>${t('Les chaînes des sources actives apparaissent dans « TV en direct » des apps Jellyfin, dans cet ordre.')}</p></div>
      <div class="row">${p.self ? `<button class="btn sm primary" id="iptvAddMine">${icon('plus')}${t('Ajouter ma source')}</button>` : `<a class="btn sm" href="#/iptv">${t('Gérer les sources')}</a>`}</div></div>
    ${fresh.iptv.length ? `<div class="list" id="iptvProfileList">${fresh.iptv.map((a) => `<div class="item ${originClass(a.private)} ${a.enabled ? '' : 'off'}" data-key="${esc(a.id)}">
      ${handleBtn(fresh.iptv.length < 2)}
      <div class="logo">${a.image ? sourceImg(a) : icon('tv')}</div>
      <div class="body"><div class="title">${esc(a.name)} <span class="badge neutral">${esc(kindLabel(a.kind))}</span> ${originBadge(a.private, p.name, true)}</div>
        <div class="meta"><span class="small muted">${t('{n} chaîne(s)', { n: num(a.channels) })}</span></div></div>
      <div class="actions">
        <select data-mode="${esc(a.id)}" style="width:auto;max-width:100%" title="${esc(t('Lecture des chaînes'))}">${modeOptions(a.mode, a.kind, a.relayed)}</select>
        ${a.private && p.self ? `<a class="btn sm ghost" href="#/me/iptv/${a.id}">${t('Gérer')}</a>` : ''}
        ${toggle(`data-enable="${esc(a.id)}" aria-label="${esc(t('Activer'))}"`, a.enabled)}
        <button class="btn ghost icon-only" data-remove="${esc(a.id)}" title="${esc(a.private ? t('Supprimer la source') : t('Retirer du profil'))}">${icon('trash')}</button>
      </div></div>`).join('')}</div>`
      : `<div class="empty">${icon('tv')}<p>${p.self ? t('Aucune source. Ajoute ton compte Xtream, ta liste M3U ou ton portail Stalker.') : t('Aucune source sur ce profil. Attribue-en une depuis la page TV en direct.')}</p></div>`}
  </div>`;
  const again = () => profileTab(el, p, []);
  if ($('#iptvAddMine')) $('#iptvAddMine').onclick = async () => {
    const r = await addSourceDialog(view);
    if (r) {
      toast(t('Source ajoutée'));
      go(`#/me/iptv/${r.added}`);
    }
  };
  const list = $('#iptvProfileList');
  if (!list) return;
  sortable(list, async (ids) => (await busy(null, () => api('PUT', `/profiles/${p.id}/iptv/order`, { ids }), t('Ordre enregistré'))) && again());
  list.addEventListener('change', async (e) => {
    const en = e.target.dataset.enable;
    const md = e.target.dataset.mode;
    if (en) {
      if (await busy(null, () => api('PATCH', `/profiles/${p.id}/iptv/${en}`, { enabled: e.target.checked }), e.target.checked ? t('Source activée') : t('Source désactivée'))) e.target.closest('.item').classList.toggle('off', !e.target.checked);
      else e.target.checked = !e.target.checked;
    } else if (md) {
      await busy(null, () => api('PATCH', `/profiles/${p.id}/iptv/${md}`, { mode: e.target.value }), t('Enregistré'));
    }
  });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    const a = fresh.iptv.find((x) => x.id === b.dataset.remove);
    if (a.private && p.self) {
      if (await confirmDialog(t('Supprimer « {name} » ?', { name: a.name }), t('Ses chaînes, groupes et modifications sont supprimés.'), t('Supprimer'), true)) {
        if (await busy(null, () => api('DELETE', `/iptv/${a.id}`), t('Source supprimée'))) again();
      }
    } else if (await confirmDialog(t('Retirer « {name} » du profil ?', { name: a.name }), t('La source reste sur le serveur.'), t('Retirer'), true)) {
      if (await busy(null, () => api('PATCH', `/profiles/${p.id}/iptv/${a.id}`, { remove: true }), t('Source retirée du profil'))) again();
    }
  });
}

// ---- Page "Enregistrements" (admin) -----------------------------------------------------------

const REC_STATUS = { scheduled: ['Programmé', 'neutral'], recording: ['En cours', 'warn'], done: ['Terminé', 'ok'], failed: ['Échoué', 'bad'] };

async function renderRecordings(main) {
  const r = await api('GET', '/recordings');
  const s = r.settings;
  const active = (x) => x.status === 'scheduled' || x.status === 'recording';
  const row = (x) => `<div class="item" data-key="${esc(x.id)}">
    <div class="logo">${icon('film')}</div>
    <div class="body"><div class="title">${esc(x.name)}${x.episode ? ` <span class="faint small">${esc(x.episode)}</span>` : ''} <span class="badge ${REC_STATUS[x.status]?.[1] || 'neutral'}">${esc(t(REC_STATUS[x.status]?.[0] || x.status))}</span>${x.series ? ` <span class="badge accent">${t('Série')}</span>` : ''}</div>
      <div class="meta"><span class="small muted">${esc(x.channel)} · ${esc(fmtDate(x.start))} → ${esc(new Date(x.stop).toLocaleTimeString(UI.locale, { timeStyle: 'short' }))} · ${esc(x.profile)}${x.size ? ' · ' + esc(fmtSize(x.size)) : ''}</span>${x.error ? `<span class="badge bad">${esc(t(x.error))}</span>` : ''}</div></div>
    <div class="actions"><button class="btn ghost icon-only" data-del="${esc(x.id)}" data-active="${active(x) ? '1' : ''}" data-status="${x.status}" title="${esc(active(x) ? t('Annuler') : t('Supprimer'))}">${icon(active(x) ? 'x' : 'trash')}</button></div></div>`;
  const upcoming = r.timers.filter(active).sort((a, b) => a.start - b.start);
  const done = r.timers.filter((x) => !active(x));
  main.innerHTML = `<div id="recPage">${head(t('Enregistrements'), `${t('Programmés depuis le guide des apps Jellyfin (bouton Enregistrer). FFmpeg copie la chaîne sans la convertir.')} ${t('Le droit d’enregistrer se donne à chaque utilisateur, dans l’onglet Connexion de sa fiche.')}`)}
    <div class="card"><h2>${t('Réglages')}</h2><form id="recForm">
      <div class="setting"><div class="text"><b>${t('Dossier')}</b><span>${esc(t('Vide : {f}', { f: r.folder }))} · ${esc(t('{s} utilisés', { s: r.used ? fmtSize(r.used) : '0' }))}</span></div><div class="control wide"><input name="path" value="${esc(s.recordingsPath)}" placeholder="${esc(r.folder)}"></div></div>
      <div class="setting"><div class="text"><b>${t('Marges')}</b><span>${t('Minutes enregistrées avant le début et après la fin prévus.')}</span></div><div class="control"><div class="row"><input name="pre" type="number" min="0" max="60" value="${s.recordingPrePadding}" style="width:80px"><input name="post" type="number" min="0" max="120" value="${s.recordingPostPadding}" style="width:80px"><span class="muted">min</span></div></div></div>
      <div class="setting"><div class="text"><b>${t('Enregistrements simultanés')}</b><span>${t('Chacun prend une connexion du compte IPTV (sauf si quelqu’un regarde déjà la chaîne).')}</span></div><div class="control"><input name="max" type="number" min="1" max="10" value="${s.recordingMaxConcurrent}" style="width:80px"></div></div>
      <div class="row end"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div></form></div>
    <div class="card"><div class="card-head"><h2>${t('À venir et en cours')}</h2></div>${upcoming.length ? `<div class="list">${upcoming.map(row).join('')}</div>` : `<p class="muted">${t('Aucun enregistrement programmé.')}</p>`}</div>
    ${r.series.length ? `<div class="card"><div class="card-head"><h2>${t('Séries')}</h2></div><div class="list">${r.series.map((x) => `<div class="item"><div class="body"><div class="title">${esc(x.title)}</div><div class="meta"><span class="small muted">${esc(x.channel || t('Toutes les chaînes'))} · ${esc(x.profile)}</span></div></div><div class="actions"><button class="btn ghost icon-only" data-series="${esc(x.id)}" title="${esc(t('Supprimer'))}">${icon('trash')}</button></div></div>`).join('')}</div></div>` : ''}
    <div class="card"><div class="card-head"><h2>${t('Terminés')}</h2>${done.length ? `<button class="btn sm danger" type="button" data-del-all>${icon('trash')}${t('Tout supprimer')}</button>` : ''}</div>${done.length ? `<div class="list">${done.map(row).join('')}</div>` : `<p class="muted">${t('Aucun enregistrement.')}</p>`}</div></div>`;
  const again = () => renderRecordings(main);
  $('#recForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const res = await busy($('button[type=submit]', f), () => api('PUT', '/settings', { recordingsPath: f.path.value.trim(), recordingPrePadding: Number(f.pre.value), recordingPostPadding: Number(f.post.value), recordingMaxConcurrent: Number(f.max.value) }), t('Enregistré'));
    if (res) state.settings = res;
  };
  $('#recPage').onclick = async (e) => {
    const b = e.target.closest('[data-del]');
    const sr = e.target.closest('[data-series]');
    if (e.target.closest('[data-del-all]')) {
      const bytes = done.reduce((n, x) => n + (x.size || 0), 0);
      if (!(await confirmDialog(t('Supprimer tous les enregistrements terminés ?'), t('{n} enregistrement(s), {s}. Leurs fichiers sont supprimés du serveur. Ce qui est programmé ou en cours reste.', { n: done.length, s: bytes ? fmtSize(bytes) : '0' }), t('Tout supprimer'), true))) return;
      const res = await busy(null, () => api('DELETE', '/recordings'));
      if (!res) return;
      toast(res.failed ? t('{n} fichier(s) impossible(s) à supprimer : un autre programme les utilise.', { n: res.failed }) : t('{n} enregistrement(s) supprimé(s)', { n: res.removed }), !!res.failed);
      again();
    } else if (b) {
      const cancel = !!b.dataset.active;
      const lead = cancel ? (b.dataset.status === 'recording' ? t('L’enregistrement s’arrête et son fichier est supprimé du serveur.') : '') : t('Le fichier est supprimé du serveur.');
      const ok = await confirmDialog(cancel ? t('Annuler cet enregistrement ?') : t('Supprimer cet enregistrement ?'), lead, cancel ? t('Annuler l’enregistrement') : t('Supprimer'), true);
      if (ok && (await busy(null, () => api('DELETE', `/recordings/${b.dataset.del}`), t('Fait')))) again();
    } else if (sr && (await confirmDialog(t('Supprimer cette série ?'), t('Ses prochaines diffusions ne seront plus enregistrées.'), t('Supprimer'), true))) {
      if (await busy(null, () => api('DELETE', `/recordings/series/${sr.dataset.series}`), t('Fait'))) again();
    }
  };
}
PAGES.recordings = (main) => renderRecordings(main);

PAGES.iptv = (main, parts) => (parts[1] ? sourcePage(main, parts[1], (parts[2] || 'summary').split('?')[0]) : renderSources(main));
window.StremfinIptv = { profileTab, addSourceDialog, kindLabel };
})();
