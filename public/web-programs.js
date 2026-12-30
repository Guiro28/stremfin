// Ajoute au client web Jellyfin (servi par Stremfin), sur la fiche d'une chaine TV, l'image et les infos
// de chaque programme (fin, duree, episode, genre, resume) : Jellyfin web n'y ecrit que l'heure et le
// titre. Sans image, le logo de la chaine.
// Et montre en entier le logo des chaines, que Jellyfin web rogne sur leur fiche et dans Replay.
(function () {
  var ROWS = '.programGuide .listItem[data-type="Program"]:not(.sf-program)';
  // Fiche d'une chaine : la seule dont la section du guide est visible. Dossiers : chaines de Replay.
  var LOGO = '{background-size:contain!important;background-origin:content-box!important;box-sizing:border-box;padding:';
  var CSS =
    '.page:has(.programGuideSection:not(.hide)) .detailImageContainer .cardImageContainer' + LOGO + '8%!important}' +
    '.card[data-type="Folder"][data-channelid] .cardImageContainer.coveredImage' + LOGO + '1em 1.4em!important}' +
    '.sf-program .sf-shot{flex-shrink:0;width:9.6em;height:5.4em;margin:.35em 1em .35em 0;border-radius:.4em;overflow:hidden;background:rgba(128,128,128,.14);cursor:pointer}' +
    '.sf-program .sf-shot img{display:block;width:100%;height:100%;object-fit:cover}' +
    '.sf-program .sf-shot img.sf-logo{object-fit:contain;box-sizing:border-box;padding:.6em 1em}' +
    '.sf-program .sf-infos{font-size:.88em}' +
    '.sf-program .sf-resume{font-size:.88em;line-height:1.4;opacity:.75;white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}' +
    '@media (max-width:40em){.sf-program .sf-shot{width:7.4em;height:4.16em;margin-right:.8em}}';

  // Adresse du serveur : la page est servie sous <serveur>/web/.
  function image(id) {
    return location.pathname.replace(/\/web(\/.*)?$/, '') + '/Items/' + encodeURIComponent(id) + '/Images/Primary';
  }

  function decorate(row) {
    row.classList.add('sf-program');
    var id = row.getAttribute('data-id');
    var channel = row.getAttribute('data-channelid');
    if (!id) return;
    var box = document.createElement('div');
    box.className = 'sf-shot itemAction';
    var img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.onerror = function () {
      if (!channel) return img.remove();
      img.className = 'sf-logo';
      img.src = image(channel);
      channel = null;
    };
    img.src = image(id);
    box.appendChild(img);
    row.insertBefore(box, row.firstChild);
  }

  // Programmes d'une chaine, par id (gardes 5 minutes : la page les redessine en y revenant).
  var guides = {};
  function guide(channel) {
    var known = guides[channel];
    if (known && Date.now() - known.at < 300000) return known.list;
    var api = window.ApiClient;
    if (!api) return Promise.resolve({});
    var list = api.getLiveTvPrograms({
      ChannelIds: channel, UserId: api.getCurrentUserId(), HasAired: false, EnableTotalRecordCount: false, EnableImages: false
    }).then(function (r) {
      var byId = {};
      (r.Items || []).forEach(function (p) { byId[p.Id] = p; });
      return byId;
    }).catch(function () {
      delete guides[channel];
      return {};
    });
    guides[channel] = { at: Date.now(), list: list };
    return list;
  }

  function length(p) {
    var min = Math.round((p.RunTimeTicks || 0) / 6e8);
    var h = Math.floor(min / 60);
    return !min ? '' : !h ? min + 'm' : h + 'h' + (min % 60 ? ' ' + (min % 60) + 'm' : '');
  }

  function line(body, className, text) {
    if (!text) return;
    var el = document.createElement('div');
    el.className = 'secondary listItemBodyText ' + className;
    el.textContent = text;
    body.appendChild(el);
  }

  function describe(row, p) {
    var body = row.querySelector('.listItemBody');
    if (!p || !body) return;
    // Heure de fin, ecrite comme l'heure de debut (« 0:35 », sans zero devant).
    var time = body.querySelector('.listItemBodyText bdi');
    if (time && p.EndDate) {
      var end = new Date(p.EndDate).toLocaleTimeString(document.documentElement.lang || undefined, { hour: 'numeric', minute: '2-digit' });
      time.textContent += ' – ' + (/^0\d/.test(time.textContent) ? end : end.replace(/^0(\d)/, '$1'));
    }
    var episode = p.IndexNumber ? (p.ParentIndexNumber ? 'S' + p.ParentIndexNumber + ':' : '') + 'E' + p.IndexNumber : '';
    line(body, 'sf-infos', [length(p), episode, (p.Genres || []).slice(0, 2).join(', ')].filter(Boolean).join(' · '));
    line(body, 'sf-resume', p.Overview);
  }

  function scan() {
    var channels = {};
    document.querySelectorAll(ROWS).forEach(function (row) {
      decorate(row);
      var channel = row.getAttribute('data-channelid');
      if (channel) (channels[channel] = channels[channel] || []).push(row);
    });
    Object.keys(channels).forEach(function (channel) {
      guide(channel).then(function (byId) {
        channels[channel].forEach(function (row) { describe(row, byId[row.getAttribute('data-id')]); });
      });
    });
  }

  var style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  var planned = false;
  new MutationObserver(function () {
    if (planned) return;
    planned = true;
    requestAnimationFrame(function () {
      planned = false;
      scan();
    });
  }).observe(document.body, { childList: true, subtree: true });
  scan();
})();
