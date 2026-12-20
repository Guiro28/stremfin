// Page Journal : niveau du journal, requetes HTTP, et console en direct (lignes du serveur,
// jetons deja masques par le serveur). Les lignes arrivent par un flux (Server-Sent Events).

const LOG_LEVELS = [
  ['debug', 'Débogage', 'Tout, y compris le détail (analyse des fichiers, requêtes HTTP si activées).'],
  ['info', 'Infos', 'Le fonctionnement normal : démarrage, lectures, synchronisations, avertissements et erreurs.'],
  ['warn', 'Avertissements', 'Seulement ce qui a échoué ou mérite attention, et les erreurs.'],
  ['error', 'Erreurs', 'Seulement les erreurs.']
];
const LOG_RANK = { debug: 10, info: 20, warn: 30, error: 40 };
const LOG_BADGE = { debug: 'DEBUG', info: 'INFO', warn: 'AVERT.', error: 'ERREUR' };

let logStream = null;
function closeLogStream() {
  if (logStream) logStream.close();
  logStream = null;
}
window.addEventListener('hashchange', () => {
  if (!location.hash.startsWith('#/logs')) closeLogStream();
});

PAGES.logs = async (main) => {
  closeLogStream();
  const first = await api('GET', '/logs?limit=1500');
  const entries = first.entries || [];
  const view = { min: 'debug', tag: '', q: '', paused: false, pending: [], follow: true };

  main.innerHTML = `${head(t('Journal'), t('Ce que fait le serveur, en direct. Les jetons, mots de passe et identifiants sont masqués.'))}
    <div class="card" style="margin-bottom:16px">
      <div class="setting" style="border-top:0;padding-top:0"><div class="text"><b>${t('Niveau du journal')}</b><span id="lvlHelp"></span></div>
        <div class="control"><select id="logLevel">${LOG_LEVELS.map(([v, l]) => `<option value="${v}" ${v === first.level ? 'selected' : ''}>${esc(t(l))}</option>`).join('')}</select></div></div>
      <div class="setting" id="reqRow"><div class="text"><b>${t('Requêtes HTTP')}</b><span>${first.forcedRequests ? t('Activées par la variable LOG_REQUESTS=1.') : t('Chaque requête des apps (adresse, statut, durée, app), au niveau Débogage. Pour diagnostiquer une app ; très bavard.')}</span></div>
        <div class="control">${toggle('id="logRequests"', first.logRequests || first.forcedRequests, first.forcedRequests)}</div></div>
    </div>
    <div class="card log-card">
      <div class="log-tools">
        <div class="chips" id="logMin">${LOG_LEVELS.map(([v, l]) => `<button type="button" class="chip" data-min="${v}">${esc(t(l))}</button>`).join('')}</div>
        <select id="logTag" aria-label="${esc(t('Catégorie'))}"><option value="">${t('Toutes les catégories')}</option></select>
        <input id="logQ" type="search" placeholder="${esc(t('Rechercher…'))}" aria-label="${esc(t('Rechercher'))}">
        <div class="row" style="gap:6px;margin-left:auto">
          <span class="small muted" id="logCount"></span>
          <button type="button" class="btn sm" id="logPause">${t('Pause')}</button>
          <button type="button" class="btn sm ghost" id="logClear" title="${esc(t('Vide l’affichage (le journal du serveur est gardé)'))}">${icon('trash')}${t('Effacer')}</button>
          <a class="btn sm" href="/stremfin/api/logs/download" download>${icon('download')}${t('Télécharger')}</a>
        </div>
      </div>
      <div class="log-console" id="logBox" role="log" aria-live="off"></div>
      <div class="log-foot small muted"><span id="logLive"></span><button type="button" class="btn ghost sm" id="logEnd" style="display:none">${t('Aller aux dernières lignes')}</button></div>
    </div>`;

  const box = $('#logBox');
  const all = [...entries];
  const tags = new Set();

  const helpOf = (lvl) => t(LOG_LEVELS.find((x) => x[0] === lvl)?.[2] || '');
  const showReq = () => {
    $('#reqRow').style.display = $('#logLevel').value === 'debug' || first.forcedRequests ? '' : 'none';
    $('#lvlHelp').textContent = helpOf($('#logLevel').value);
  };
  showReq();

  const time = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const visible = (e) => LOG_RANK[e.level] >= LOG_RANK[view.min] && (!view.tag || e.tag === view.tag) && (!view.q || `${e.tag} ${e.who || ''} ${e.msg}`.toLowerCase().includes(view.q));
  const lineHtml = (e) =>
    `<div class="log-line lv-${e.level}"><span class="log-time" title="${esc(new Date(e.at).toLocaleString())}">${time(e.at)}</span><span class="log-lvl">${esc(t(LOG_BADGE[e.level]))}</span><span class="log-tag">${esc(e.tag)}</span><span class="log-msg">${e.who ? `<span class="log-who">${esc(e.who)}</span>` : ''}${esc(e.msg)}</span></div>`;
  /** Ligne en texte (copie, comme dans le fichier du journal). */
  const lineText = (el) => {
    const g = (c) => el.querySelector(c)?.textContent || '';
    const who = g('.log-who');
    return `${g('.log-time')} ${g('.log-lvl').padEnd(6)} [${g('.log-tag')}]${who ? ` <${who}>` : ''} ${g('.log-msg').slice(who.length)}`;
  };

  const addTags = (list) => {
    let changed = false;
    for (const e of list) if (!tags.has(e.tag)) {
      tags.add(e.tag);
      changed = true;
    }
    if (!changed) return;
    const sel = $('#logTag');
    const cur = sel.value;
    sel.innerHTML = `<option value="">${t('Toutes les catégories')}</option>${[...tags].sort().map((g) => `<option value="${esc(g)}" ${g === cur ? 'selected' : ''}>${esc(g)}</option>`).join('')}`;
  };
  const atBottom = () => box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  const count = () => {
    const shown = box.childElementCount;
    $('#logCount').textContent = t('{n} ligne(s)', { n: shown });
  };
  const redraw = () => {
    box.innerHTML = all.filter(visible).map(lineHtml).join('') || `<div class="log-empty">${t('Aucune ligne pour ces filtres.')}</div>`;
    box.scrollTop = box.scrollHeight;
    count();
  };
  const append = (list) => {
    all.push(...list);
    if (all.length > 3000) all.splice(0, all.length - 3000);
    addTags(list);
    const shown = list.filter(visible);
    if (!shown.length) return;
    const follow = atBottom();
    box.querySelector('.log-empty')?.remove();
    box.insertAdjacentHTML('beforeend', shown.map(lineHtml).join(''));
    while (box.childElementCount > 3000) box.firstElementChild.remove();
    if (follow) box.scrollTop = box.scrollHeight;
    else $('#logEnd').style.display = '';
    count();
  };

  const setMin = (m) => {
    view.min = m;
    $$('#logMin .chip').forEach((c) => c.classList.toggle('on', LOG_RANK[c.dataset.min] >= LOG_RANK[m]));
    redraw();
  };
  addTags(all);
  setMin(first.level);

  $('#logMin').onclick = (e) => {
    const c = e.target.closest('[data-min]');
    if (c) setMin(c.dataset.min);
  };
  $('#logTag').onchange = (e) => {
    view.tag = e.target.value;
    redraw();
  };
  let qTimer;
  $('#logQ').oninput = (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      view.q = e.target.value.trim().toLowerCase();
      redraw();
    }, 150);
  };
  $('#logPause').onclick = (e) => {
    view.paused = !view.paused;
    e.currentTarget.textContent = view.paused ? t('Reprendre le direct') : t('Pause');
    if (!view.paused && view.pending.length) {
      append(view.pending);
      view.pending = [];
    }
    live();
  };
  $('#logClear').onclick = () => {
    all.length = 0;
    view.pending = [];
    redraw();
  };
  $('#logEnd').onclick = () => {
    box.scrollTop = box.scrollHeight;
    $('#logEnd').style.display = 'none';
  };
  // Copie de plusieurs lignes : texte lisible (heure, niveau, [categorie], qui, message).
  box.addEventListener('copy', (ev) => {
    const sel = getSelection();
    if (!sel || sel.isCollapsed) return;
    const picked = [...box.querySelectorAll('.log-line')].filter((l) => sel.containsNode(l, true));
    if (picked.length < 2) return;
    ev.clipboardData.setData('text/plain', picked.map(lineText).join('\n'));
    ev.preventDefault();
  });
  box.onscroll = () => {
    if (atBottom()) $('#logEnd').style.display = 'none';
  };

  const save = async (patch, msg) => {
    try {
      state.settings = await api('PUT', '/settings', patch);
      toast(msg);
    } catch (err) {
      toast(err.message, true);
    }
  };
  $('#logLevel').onchange = async (e) => {
    showReq();
    await save({ logLevel: e.target.value }, t('Niveau du journal enregistré'));
    // Les lignes d'un niveau plus bas n'arrivent plus : le filtre d'affichage suit.
    if (LOG_RANK[e.target.value] > LOG_RANK[view.min]) setMin(e.target.value);
  };
  const reqBox = $('#logRequests');
  if (reqBox) reqBox.onchange = (e) => save({ logRequests: e.target.checked }, e.target.checked ? t('Requêtes HTTP journalisées') : t('Requêtes HTTP plus journalisées'));

  // Flux en direct : reprend apres la derniere ligne recue (reconnexion automatique du navigateur).
  let lastId = all.length ? all[all.length - 1].id : 0;
  let batch = [];
  const live = (state_) => {
    const el = $('#logLive');
    if (!el) return;
    const s = state_ || (logStream?.readyState === 1 ? 'on' : 'off');
    el.innerHTML = view.paused
      ? `<span class="badge warn">${t('En pause')}</span> ${t('{n} nouvelle(s) ligne(s) en attente', { n: view.pending.length })}`
      : s === 'on' ? `<span class="badge ok">${t('En direct')}</span>` : `<span class="badge">${t('Reconnexion…')}</span>`;
  };
  logStream = new EventSource(`/stremfin/api/logs/stream?after=${lastId}`);
  logStream.onopen = () => live('on');
  logStream.onerror = () => live('off');
  logStream.onmessage = (m) => {
    let e;
    try {
      e = JSON.parse(m.data);
    } catch {
      return;
    }
    if (e.id <= lastId) return;
    lastId = e.id;
    if (view.paused) {
      view.pending.push(e);
      if (view.pending.length > 3000) view.pending.shift();
      live();
      return;
    }
    // Lignes regroupees par image affichee (un journal bavard reste fluide).
    batch.push(e);
    if (batch.length === 1) requestAnimationFrame(() => {
      const list = batch;
      batch = [];
      append(list);
    });
  };
  live('off');
};
