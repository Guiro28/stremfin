'use strict';
// Tableau de bord, partie vivante (relue toutes les 5 s) : a surveiller, processeur, memoire, disque,
// version, TV en direct et addons, Alkodiques. Le reste de la page est dans app.js.
// esc, $, api, icon, ago, num, fmtSize, fmtDate, t, UI : app.js.
(() => {
const EVERY = 5000;
let timer = null;

const pct = (n) => `${Number(n).toLocaleString(UI.locale, { maximumFractionDigits: 0 })} %`;
const gib = (n) => t('{n} Go', { n: (n / 2 ** 30).toLocaleString(UI.locale, { maximumFractionDigits: 1 }) });
const level = (used) => (used >= 95 ? 'bad' : used >= 85 ? 'warn' : '');
const meter = (used) => `<div class="meter ${level(used)}"><i style="width:${Math.min(100, Math.max(0, used)).toFixed(1)}%"></i></div>`;
const two = (a, b) => `${a}<br>${b}`;
const stat = (ic, label, value, bar, hint) => `<div class="label">${icon(ic)} ${label}</div><div class="value">${value}</div>${bar}<div class="hint">${hint}</div>`;

/** Panne d'un addon, en clair. */
function why(e) {
  if (e.code === 'refused') return t('accès refusé (HTTP {n})', { n: e.http });
  if (e.code === 'limited') return t('trop de demandes, il fait patienter');
  if (e.code === 'missing') return t('adresse introuvable (HTTP 404)');
  if (e.code === 'http') return t('erreur de l’addon (HTTP {n})', { n: e.http });
  if (e.code === 'timeout') return t('ne répond pas à temps');
  if (e.code === 'invalid') return t('réponse illisible');
  return t('injoignable');
}

function warning(x) {
  const name = esc(x.name || '');
  const n = num(x.n);
  switch (x.code) {
    case 'tvExpired': return t('L’abonnement TV <b>{name}</b> est expiré.', { name });
    case 'tvError': return t('L’abonnement TV <b>{name}</b> est en erreur.', { name });
    case 'tvSoon': return x.n > 1 ? t('L’abonnement TV <b>{name}</b> expire dans {n} jours.', { name, n }) : t('L’abonnement TV <b>{name}</b> expire dans moins d’un jour.', { name });
    case 'tvBackup': return t('Abonnements de secours de <b>{name}</b> en panne ou expirés : {n}.', { name, n });
    case 'addon': return t('L’addon <b>{name}</b> est en panne : {why}.', { name, why: why(x.error) });
    case 'recordings': return t('Enregistrements ratés cette semaine : {n}.', { n });
    case 'disk': return x.kind === 'recordings' ? t('Le disque des enregistrements est presque plein : {free} libres.', { free: fmtSize(x.free) }) : t('Le disque du serveur est presque plein : {free} libres.', { free: fmtSize(x.free) });
    case 'alko': return t('La mise à jour d’Alkodiques a échoué.');
    case 'backup': return x.at ? t('Dernière sauvegarde : {when}.', { when: ago(x.at) }) : t('Aucune sauvegarde pour l’instant.');
    case 'errors': return t('Erreurs dans le journal depuis 24 h : {n}.', { n });
    default: return '';
  }
}

function attentionHtml(list) {
  if (!list.length) return '';
  return `<div class="card dash-watch"><div class="card-head"><div><h2>${icon('alert')} ${t('À surveiller')}</h2></div></div>
    ${list.map((x) => `<a class="watch-row ${x.level}" href="${esc(x.link)}"><i></i><span class="grow">${warning(x)}</span><span class="btn sm">${t('Voir')}</span></a>`).join('')}</div>`;
}

function versionTile(v, u) {
  const r = u.value;
  const notes = 'https://github.com/Guiro28/stremfin/blob';
  const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  const hint = u.checking ? t('Vérification…')
    : !r ? t('GitHub injoignable, nouvel essai plus tard')
    : r.status === 'release' ? link(`${notes}/main/CHANGELOG.md`, t('Version {v} disponible', { v: esc(r.latest) }))
    : r.status === 'dev' ? link(`${notes}/dev/CHANGELOG.md`, t('Changements plus récents sur dev : {n}', { n: num(r.ahead) }))
    : t('À jour');
  return stat('refresh', t('Version'), esc(v), '', `<span class="${r && r.status !== 'ok' ? 'dash-new' : ''}">${hint}</span>`);
}

function tiles(v, d) {
  const { cpu, memory, disks, backups } = d.system;
  const ram = (1 - memory.free / memory.total) * 100;
  const disk = disks[0];
  const other = disks[1];
  return {
    cpu: stat('server', t('Processeur'), cpu.used === null ? '—' : pct(cpu.used), meter(cpu.used || 0), two(t('{n} cœurs', { n: cpu.cores }), t('Stremfin : {own}', { own: pct(cpu.own) }))),
    ram: stat('layers', t('Mémoire'), pct(ram), meter(ram), two(t('{free} libres sur {total}', { free: gib(memory.free), total: gib(memory.total) }), t('Stremfin : {own}', { own: fmtSize(memory.own) }))),
    disk: disk
      ? stat('archive', t('Espace disque'), fmtSize(disk.free), meter((1 - disk.free / disk.total) * 100),
        `${two(t('libres sur {total}', { total: fmtSize(disk.total) }), t('Sauvegardes : {size}', { size: fmtSize(backups) }))}${other ? `<br>${t('Enregistrements : {free} libres sur {total}', { free: fmtSize(other.free), total: fmtSize(other.total) })}` : ''}`)
      : stat('archive', t('Espace disque'), '—', '', t('Inconnu')),
    version: versionTile(v, d.update)
  };
}

function tvRow(s) {
  const now = Date.now();
  const expired = s.expires && s.expires <= now;
  const badge = expired ? `<span class="badge bad">${t('Expiré')}</span>`
    : s.error ? `<span class="badge bad" title="${esc(s.error)}">${t('En erreur')}</span>`
    : s.refreshing ? `<span class="badge">${t('Mise à jour…')}</span>`
    : s.expires && s.expires - now < 14 * 864e5 ? `<span class="badge warn">${t('Expire bientôt')}</span>`
    : `<span class="badge ok">${t('Actif')}</span>`;
  const facts = [s.limit ? t('{n} lecture(s) sur {max}', { n: s.used, max: s.limit }) : t('{n} lecture(s) en cours', { n: s.used })];
  if (s.expires && !expired) facts.push(t('expire le {date}', { date: new Date(s.expires).toLocaleDateString(UI.locale) }));
  if (s.lastRefresh) facts.push(t('chaînes relues {when}', { when: ago(s.lastRefresh) }));
  return `<div class="setting"><div class="text"><b><a href="#/iptv/${esc(s.id)}">${esc(s.name)}</a></b><span>${facts.join(' · ')}</span></div><div class="control">${badge}</div></div>`;
}

function servicesHtml(d) {
  const r = d.recordings;
  const down = d.addons.filter((a) => a.error);
  const waiting = d.addons.some((a) => a.checking);
  const rec = [r.running ? t('{n} en cours', { n: r.running }) : '', ...r.next.map((x) => `${esc(x.name)}${x.channel ? ` (${esc(x.channel)})` : ''}, ${esc(fmtDate(x.start))}`)].filter(Boolean);
  // Addons qui marchent : une seule ligne. En panne : une ligne chacun, avec la cause.
  const addons = !d.addons.length ? ''
    : `<div class="setting"><div class="text"><b><a href="#/library">${t('Addons')}</a></b><span>${waiting ? t('Vérification…') : down.length ? t('{n} sur {total} répondent.', { n: d.addons.length - down.length, total: d.addons.length }) : t('Tous les addons répondent.')}</span></div>
        <div class="control">${waiting ? '<span class="spinner"></span>' : down.length ? `<span class="badge bad">${t('{n} en panne', { n: down.length })}</span>` : `<span class="badge ok">${t('OK')}</span>`}</div></div>
      ${down.map((a) => `<div class="setting dash-sub"><div class="text"><b>${esc(a.name)}</b><span>${why(a.error)}</span></div><div class="control"><span class="badge bad">${t('En panne')}</span></div></div>`).join('')}`;
  const tv = d.tv.length
    ? `${d.tv.map(tvRow).join('')}
      <div class="setting"><div class="text"><b><a href="#/recordings">${t('Enregistrements')}</a></b><span>${rec.length ? rec.join('<br>') : t('Rien de programmé.')}</span></div>
        <div class="control">${r.planned ? `<span class="badge">${t('{n} prévu(s)', { n: r.planned })}</span>` : ''}</div></div>`
    : `<div class="setting"><div class="text"><b>${t('TV en direct')}</b><span>${t('Aucun abonnement.')}</span></div><div class="control"><a class="btn sm" href="#/iptv">${t('Ajouter')}</a></div></div>`;
  return `<div class="card-head"><div><h2>${t('TV en direct et addons')}</h2></div></div>${tv}${addons}`;
}

function alkoRow(a) {
  const [badge, info] = !a.enabled
    ? [`<a class="btn sm" href="#/alkodiques">${t('Configurer')}</a>`, t('Option désactivée : les addons suffisent.')]
    : a.error ? [`<span class="badge bad">${t('En erreur')}</span>`, esc(t(a.error))]
    : a.importing ? [`<span class="badge warn">${t('En préparation')}</span>`, t('Lecture du catalogue en cours : {n} fichiers.', { n: num(a.done) })]
    : a.active ? [`<span class="badge ok">${t('Actif')}</span>`, t('{n} fichiers, mis à jour {when}.', { n: num(a.files), when: ago(a.syncAt) })]
    : [`<span class="badge warn">${t('En préparation')}</span>`, t('Tes addons servent encore, le temps de lire le catalogue.')];
  return `<div class="text"><b><a href="#/alkodiques">Alkodiques</a></b><span>${info}</span></div><div class="control">${badge}</div>`;
}

/** Remplit la page et la tient a jour tant qu'elle est affichee. */
window.dashboardLive = (version) => {
  clearInterval(timer);
  let busy = false;
  // Rien n'est reecrit si rien n'a change (pas de clignotement, liens toujours cliquables).
  const set = (sel, html) => {
    const el = $(sel);
    if (el && el.dataset.html !== html) {
      el.innerHTML = html;
      el.dataset.html = html;
    }
  };
  const tick = async () => {
    if (!$('#dashCpu')) return clearInterval(timer);
    if (busy || document.hidden) return;
    busy = true;
    try {
      const d = await api('GET', '/overview/live');
      const all = tiles(version, d);
      set('#dashWatch', attentionHtml(d.attention));
      set('#dashCpu', all.cpu);
      set('#dashRam', all.ram);
      set('#dashDisk', all.disk);
      set('#dashVersion', all.version);
      set('#dashServices', servicesHtml(d));
      set('#dashAlko', alkoRow(d.alko));
    } catch {
      // Raté passager : la mesure suivante corrige.
    } finally {
      busy = false;
    }
  };
  timer = setInterval(tick, EVERY);
  tick();
};
})();
