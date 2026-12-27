'use strict';
// Apps Plex : serveur Plex (port a part), lien avec le compte Plex (code PIN valide sur plex.tv),
// adresses publiees et comptes Plex associes aux profils.
// esc, $, $$, api, busy, toast, icon, toggle, head, ago, t, state, PAGES, confirmDialog : app.js.
(() => {
let pollTimer = null;

function stopPoll() {
  clearInterval(pollTimer);
  pollTimer = null;
}

function when(ts) {
  return ts ? new Date(ts).toLocaleString(UI.locale, { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

function serverCard(v) {
  const state = !v.enabled
    ? `<span class="badge">${t('Désactivé')}</span>`
    : v.listening
      ? `<span class="badge ok">${t('Actif')}</span> ${t('Écoute sur le port {port}', { port: v.listening })}`
      : `<span class="badge bad">${t('Arrêté')}</span> ${esc(t(v.listenError || 'erreur inconnue'))}`;
  return `<form class="card" id="plexServer">
    <h2>${t('Serveur Plex')}</h2>
    <div class="setting"><div class="text"><b>${t('Activer les apps Plex')}</b><span>${t('Stremfin répond aussi comme un serveur Plex, sur un port à part.')}</span></div>
      <div class="control">${toggle('name="enabled"', v.enabled)}</div></div>
    <div class="setting"><div class="text"><b>${t('Port')}</b><span>${t('32400 par défaut, comme Plex. En Docker, publie aussi ce port (ex. 32400:32400).')}</span></div>
      <div class="control"><input name="port" type="number" min="1024" max="65535" value="${v.port}" style="width:110px"></div></div>
    <div class="setting"><div class="text"><b>${t('Adresses en plus')}</b><span>${t('Adresses publiées en plus des adresses locales, une par ligne : ton domaine derrière un reverse proxy (https://plex.mondomaine.com) ou ton IP publique avec le port.')}</span></div>
      <div class="control wide"><textarea name="extraUrls" rows="2" placeholder="https://plex.mondomaine.com">${esc((v.extraUrls || []).join('\n'))}</textarea></div></div>
    <div class="setting"><div class="text"><b>${t('État')}</b><span>${t('Adresses locales : {list}', { list: esc((v.localAddresses || []).join(', ') || '—') })}</span></div>
      <div class="control">${state}</div></div>
    <div class="row end" style="margin-top:8px"><button class="btn primary" type="submit">${t('Enregistrer')}</button></div>
  </form>`;
}

function linkCard(v) {
  if (!v.linked) {
    const linking = v.linking
      ? `<div class="setting"><div class="text"><b>${t('En attente de validation')}</b><span>${t('Valide sur la page plex.tv qui vient de s’ouvrir (connecte-toi si besoin). Code : {code}', { code: `<b>${esc(v.linking.code.slice(0, 8))}…</b>` })}</span></div>
          <div class="control"><a class="btn" href="${esc(v.linking.url)}" target="_blank" rel="noopener">${t('Ouvrir plex.tv')}</a></div></div>`
      : '';
    return `<div class="card" id="plexLink">
      <h2>${t('Compte Plex')}</h2>
      <p class="muted">${t('Les apps Plex ne trouvent un serveur que par un compte Plex. Lie Stremfin à ton compte (gratuit) : il apparaîtra dans tes apps Plex, et dans celles des personnes avec qui tu le partages.')}</p>
      ${linking}
      <div class="row end" style="margin-top:8px"><button class="btn primary" type="button" id="plexLinkBtn" ${v.enabled && v.listening ? '' : 'disabled'}>${t('Lier à mon compte Plex')}</button></div>
      ${v.enabled && v.listening ? '' : `<p class="small muted">${t('Active d’abord les apps Plex ci-dessus.')}</p>`}
    </div>`;
  }
  const pub = v.published || {};
  const pubLine = pub.error
    ? `<span class="badge bad">${t('Échec')}</span> ${esc(pub.error)}`
    : pub.at
      ? t('Le {date} : {list}', { date: when(pub.at), list: esc((pub.uris || []).join(', ')) })
      : t('Pas encore publiées');
  return `<div class="card" id="plexLink">
    <h2>${t('Compte Plex')}</h2>
    <div class="setting"><div class="text"><b>${esc(v.owner?.name || '?')}</b><span>${t('Serveur rattaché le {date}', { date: when(v.claimedAt) })}</span></div>
      <div class="control">${v.online ? `<span class="badge ok">${t('En ligne sur plex.tv')}</span>` : `<span class="badge warn">${t('Hors ligne sur plex.tv')}</span>`}</div></div>
    <div class="setting"><div class="text"><b>${t('Adresses publiées')}</b><span>${pubLine}</span></div>
      <div class="control"><button class="btn" type="button" id="plexRefresh">${t('Republier')}</button></div></div>
    <div class="setting"><div class="text"><b>${t('Détacher le serveur')}</b><span>${t('Retire Stremfin de ton compte Plex : il disparaît des apps Plex.')}</span></div>
      <div class="control"><button class="btn danger" type="button" id="plexUnlink">${t('Détacher')}</button></div></div>
  </div>`;
}

function accountsCard(v) {
  if (!v.linked) return '';
  const opts = (a) =>
    [`<option value="" ${!a.profileId ? 'selected' : ''}>${esc(a.owner ? t('Par défaut (premier profil)') : t('Aucun (refusé)'))}</option>`]
      .concat(v.profiles.filter((p) => !p.disabled).map((p) => `<option value="${esc(p.id)}" ${a.profileId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`))
      .concat(a.owner ? [`<option value="none" ${a.profileId === 'none' ? 'selected' : ''}>${esc(t('Aucun (refusé)'))}</option>`] : [])
      .join('');
  const rows = (v.accounts || [])
    .map((a) => {
      const kind = a.owner ? t('Propriétaire') : a.home ? t('Foyer Plex') : t('Ami');
      const warn = a.noAccess ? ` <span class="badge warn">${t('Pas de partage')}</span>` : '';
      return `<div class="setting"><div class="text"><b>${esc(a.name)}</b><span>${esc(kind)}${a.username && a.username !== a.name ? ' · ' + esc(a.username) : ''}${warn}</span></div>
        <div class="control"><select data-acc="${a.id}">${opts(a)}</select></div></div>`;
    })
    .join('');
  return `<div class="card" id="plexAccounts">
    <h2>${t('Comptes Plex')}</h2>
    <p class="muted">${t('Chaque compte Plex qui a accès au serveur regarde avec un profil Stremfin. Pour ajouter quelqu’un : crée-lui un lien d’invitation (page Profils), ou lie son compte Plex dans l’onglet Connexion de son profil.')}</p>
    ${rows || `<p class="muted">${t('Aucun compte pour l’instant.')}</p>`}
  </div>`;
}

function trailersCard(v) {
  const x = v.trailers;
  const max = Math.round(x.cache.max / 1e6);
  const sizes = [...new Set([256, 512, 1000, 2000, 5000, 10000, max])].sort((a, b) => a - b);
  const ytState = !x.supported
    ? `<span class="badge bad">${t('Pas disponible pour ce système')}</span>`
    : `${x.installed ? `<span class="badge ok">${esc(x.version)}</span>` : `<span class="badge">${t('Pas installé')}</span>`}
        <button class="btn" type="button" id="ytInstall">${x.installed ? t('Mettre à jour') : t('Installer')}</button>`;
  return `<div class="card" id="plexTrailers">
    <h2>${t('Bandes-annonces')}</h2>
    <p class="muted">${t('Un bouton « Bande-annonce » sur les fiches des films et des séries, dans les apps Plex.')}</p>
    <div class="setting"><div class="text"><b>${t('Bandes-annonces de Plex')}</b><span>${t('Utilisées en premier quand elles sont dans la langue des fiches.')}</span></div>
      <div class="control">${x.plex === 'on' ? '' : `<span class="badge">${x.plex === 'checking' ? t('Vérification en cours') : t('Pas sur ton compte')}</span>`}
        ${toggle(`id="plexTrailersOn" aria-label="${esc(t('Bandes-annonces de Plex'))}"`, x.plexEnabled && x.plex !== 'off', x.plex === 'off')}</div></div>
    <div class="setting"><div class="text"><b>${t('Bandes-annonces de YouTube')}</b><span>${t('Quand Plex n’en donne pas dans la langue des fiches. Lues avec yt-dlp, à installer ci-dessous.')}</span></div>
      <div class="control">${toggle(`id="ytEnabled" aria-label="${esc(t('Bandes-annonces de YouTube'))}"`, x.enabled && x.installed, !x.installed)}</div></div>
    <div class="setting"><div class="text"><b>yt-dlp</b><span>${t('Version officielle, téléchargée depuis GitHub (environ 40 Mo) et vérifiée. À mettre à jour si les bandes-annonces ne se lancent plus.')}${x.ffmpeg ? '' : ` ${t('Sans FFmpeg, la qualité est limitée à 360p.')}`}</span></div>
      <div class="control">${ytState}</div></div>
    <div class="setting"><div class="text"><b>${t('Mettre à jour yt-dlp automatiquement')}</b><span>${t('Une vérification par jour. Une nouvelle version officielle est installée toute seule, après contrôle de son empreinte.')}</span></div>
      <div class="control">${toggle(`id="ytAuto" aria-label="${esc(t('Mettre à jour yt-dlp automatiquement'))}"`, x.auto && x.installed, !x.installed)}</div></div>
    <div class="setting"><div class="text"><b>${t('Cache des bandes-annonces')}</b><span>${t('Pour relancer une bande-annonce sans la télécharger à nouveau. Quand la taille choisie est dépassée, les moins récentes sont supprimées.')}</span><br><span id="trailersUsed">${x.cache.count ? t('Utilisé : {size} sur {max} ({n} vidéos)', { size: fmtSize(x.cache.bytes), max: fmtSize(x.cache.max), n: x.cache.count }) : t('Cache vide')}</span></div>
      <div class="control" style="display:flex;align-items:center;gap:8px;white-space:nowrap"><select id="trailersMax" style="width:auto;flex:none" aria-label="${esc(t('Taille du cache'))}">${sizes.map((n) => `<option value="${n}" ${n === max ? 'selected' : ''}>${fmtSize(n * 1e6)}</option>`).join('')}</select>
        <button class="btn" type="button" id="trailersClear" ${x.cache.count ? '' : 'disabled'}>${t('Vider le cache')}</button></div></div>
  </div>`;
}

PAGES.plex = async (main) => {
  stopPoll();
  const v = await api('GET', '/plex');
  if (!v) return;
  const draw = (view) => {
    main.innerHTML = `${head(t('Apps Plex'), t('Les apps Plex (téléphone, TV, ordinateur) se connectent à Stremfin comme à un serveur Plex.'))}
      ${serverCard(view)}<div style="margin-top:16px">${linkCard(view)}</div><div style="margin-top:16px">${accountsCard(view)}</div><div style="margin-top:16px">${trailersCard(view)}</div>`;
    bind(view);
  };

  const poll = () => {
    stopPoll();
    pollTimer = setInterval(async () => {
      if (!document.body.contains($('#plexLink'))) return stopPoll();
      const r = await api('GET', '/plex/link').catch(() => null);
      if (!r || r.state === 'waiting') return;
      stopPoll();
      if (r.state === 'linked') {
        toast(t('Serveur rattaché à ton compte Plex'));
        draw(r.view);
      } else if (r.state === 'expired') {
        toast(t('Le code a expiré, recommence'), true);
        draw(await api('GET', '/plex'));
      }
    }, 2000);
  };

  function bind(view) {
    const f = $('#plexServer');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const r = await busy($('button[type=submit]', f), () =>
        api('PUT', '/plex', { enabled: f.enabled.checked, port: Number(f.port.value), extraUrls: f.extraUrls.value.split(/\s+/).filter(Boolean) })
      );
      if (r) {
        toast(t('Enregistré'));
        draw(r);
      }
    };
    const linkBtn = $('#plexLinkBtn');
    if (linkBtn)
      linkBtn.onclick = async () => {
        // Fenetre ouverte tout de suite (sinon bloquee par le navigateur), adresse donnee ensuite.
        const w = window.open('about:blank', '_blank');
        const r = await busy(linkBtn, () => api('POST', '/plex/link'));
        if (!r) {
          if (w) w.close();
          return;
        }
        if (w) w.location = r.url;
        draw({ ...view, linking: r });
        poll();
      };
    if (view.linking && !view.linked) poll();
    const refresh = $('#plexRefresh');
    if (refresh)
      refresh.onclick = async () => {
        const r = await busy(refresh, () => api('POST', '/plex/refresh'));
        if (r) draw(r);
      };
    const unlink = $('#plexUnlink');
    if (unlink)
      unlink.onclick = async () => {
        if (!(await confirmDialog(t('Détacher le serveur ?'), t('Stremfin disparaîtra des apps Plex, pour toi et les personnes avec qui il est partagé.'), t('Détacher'), true))) return;
        const r = await busy(unlink, () => api('DELETE', '/plex/link'));
        if (!r) return;
        toast(r.removed ? t('Serveur détaché') : t('Détaché ici ; retire-le aussi dans plex.tv › Appareils autorisés'));
        draw(r.view);
      };
    $('#ytEnabled').onchange = async (e) => {
      const box = e.target;
      if (!(await busy(null, () => api('PUT', '/plex/trailers', { enabled: box.checked }), t('Enregistré')))) box.checked = !box.checked;
    };
    $('#ytAuto').onchange = async (e) => {
      const box = e.target;
      if (!(await busy(null, () => api('PUT', '/plex/trailers', { auto: box.checked }), t('Enregistré')))) box.checked = !box.checked;
    };
    $('#plexTrailersOn').onchange = async (e) => {
      const box = e.target;
      if (!(await busy(null, () => api('PUT', '/plex/trailers', { plex: box.checked }), t('Enregistré')))) box.checked = !box.checked;
    };
    $('#trailersMax').onchange = async (e) => {
      const r = await busy(null, () => api('PUT', '/plex/trailers', { cacheMb: Number(e.target.value) }), t('Enregistré'));
      draw(r || view);
    };
    $('#trailersClear').onclick = async (e) => {
      const r = await busy(e.currentTarget, () => api('DELETE', '/plex/trailers/cache'), t('Cache vidé'));
      if (r) draw(r);
    };
    const ytInstall = $('#ytInstall');
    if (ytInstall)
      ytInstall.onclick = async () => {
        const r = await busy(ytInstall, () => api('POST', '/plex/trailers/install'));
        if (!r) return;
        toast(r.trailers.enabled ? t('yt-dlp est à jour') : t('yt-dlp est installé : tu peux activer les bandes-annonces de YouTube'));
        draw(r);
      };
    $$('#plexAccounts select[data-acc]').forEach((sel) => {
      sel.onchange = async () => {
        const r = await api('PUT', `/plex/accounts/${sel.dataset.acc}`, { profileId: sel.value || null });
        if (r) toast(t('Enregistré'));
      };
    });
  }

  draw(v);
};
})();
