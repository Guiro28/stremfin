// Mode "chaines regroupees" d'une source IPTV (option lineup = 'merged') : les qualites d'une meme
// chaine (|FR| TF1 4K, TF1 FHD, TF1 HD, TF1 SD...) n'en font qu'une, "TF1", qui demarre dans la
// qualite preferee et passe a la suivante si le flux ne vient pas ou se coupe (src/iptv/relay.js).
//
// Regle automatique (tests sur une vraie liste de 7 400 chaines) :
//   - nom analyse : prefixe pays (|FR|, FR|, [FR|...) et marqueurs de qualite retires ; la cle est
//     le reste, en majuscules sans accents ni ponctuation (on garde + et les chiffres : TF1+1,
//     TELETOON +1, LIGUE 1+ 10 restent distinctes de TF1, TELETOON+, LIGUE 1+ 1) ;
//   - seules les chaines qui portent une qualite sont regroupees : les chaines 24/24 sans qualite
//     (Breaking Bad, One piece, une emission "Automoto") peuvent avoir le meme nom qu'une autre
//     sans en etre une variante ;
//   - separateurs (▬▬ FRANCE ▬▬, ----- AFRICA -----) retires ;
//   - a l'interieur d'une seule source (chaque compte a sa limite de connexions).
// Associations a la main : merge_to d'une chaine (cle de la chaine regroupee, '-' = toujours seule)
// et merge_into d'une chaine regroupee (elle rejoint une autre, ses futures variantes aussi).
//
// Ce mode a ses propres reglages (tables iptv_merged / iptv_merged_groups) : la liste du fournisseur
// (iptv_channels, iptv_groups) reste telle quelle, on passe de l'un a l'autre sans rien perdre. Une
// chaine regroupee nouvelle est active si l'une de ses variantes l'est dans la liste du fournisseur.
const crypto = require('crypto');
const { db, transaction } = require('../db');
const ids = require('../ids');

function log(...args) {
  console.log(new Date().toISOString(), '[live]', ...args);
}

// ---- Analyse des noms ------------------------------------------------------------------------

const QUALITIES = [
  ['4k', /\b(4K|UHD|2160[PI]?)\b/gi],
  ['hdr', /\bHDR(10\+?)?\b/gi],
  ['fhd', /\b(FHD|FULL ?HD|1080[PI]?)\b/gi],
  ['hd', /\b(HD|720[PI]?)\b/gi],
  ['sd', /\b(SD|576[PI]?|480[PI]?)\b/gi],
  ['hevc', /\b(H\.?265|HEVC|X265)\b/gi]
];
const LABEL = { '4k': '4K', hdr: 'HDR', fhd: 'FHD', hd: 'HD', sd: 'SD', hevc: 'H.265', '': '?' };
/** Ordres des qualites : "FHD d'abord" (par defaut) ou "toujours la meilleure". */
const ORDERS = {
  fhd: ['fhd', 'hd', '4k', 'hdr', '', 'sd', 'hevc'],
  best: ['4k', 'hdr', 'fhd', 'hd', '', 'sd', 'hevc']
};
const RANK = ORDERS.best; // la "meilleure" qualite d'un nom qui en porte plusieurs (4K HDR -> 4K)
const SUPERSCRIPT = [
  [/ᵁᴴᴰ|ᵘᴴᴰ/g, ' UHD '],
  [/ᶠᴴᴰ/g, ' FHD '],
  [/ᴴᴰ/g, ' HD '],
  [/ˢᴰ/g, ' SD '],
  [/⁴ᴷ/g, ' 4K ']
];
const SEPARATOR = /▬{2,}|-{3,}|={3,}|\*{3,}|#{3,}|━{2,}|═{2,}|~{3,}/;
const PREFIX = /^\s*[[|(]?\s*([A-Z]{2,4})\s*[|\]:)]\s*/;
// Prefixe sans lettres (|⚽️| LIGUE 1+ 10) : retire, pays inconnu.
const PREFIX_SIGN = /^\s*\|[^|\p{L}\p{N}]{1,8}\|\s*/u;

/** Prefixe pays d'un nom : { country ('' si aucun), rest }. */
function splitPrefix(s) {
  const m = String(s || '').match(PREFIX);
  if (m) return { country: m[1], rest: s.slice(m[0].length) };
  const n = String(s || '').match(PREFIX_SIGN);
  return { country: '', rest: n ? s.slice(n[0].length) : String(s || '') };
}
const NOISE = /\b(BACKUP|BKP|MULTI(AUDIO)?|VIP)\b|\(\s*\)|\[\s*\]/gi;

function keyOf(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9+]/g, '');
}

/**
 * Analyse d'un nom de chaine : { base (nom nettoye), key, country (prefixe pays, '' si aucun),
 * quality ('' si aucune), tags, separator }.
 */
function parse(name) {
  const raw = String(name || '');
  if (SEPARATOR.test(raw) || !/[\p{L}\p{N}]/u.test(raw)) return { base: raw.trim(), key: '', country: '', quality: '', tags: [], separator: true };
  let s = raw;
  for (const [re, v] of SUPERSCRIPT) s = s.replace(re, v);
  // Emojis et fleches (|↕FR| T18 HD, LIGUE 1+ ⚽️10) : retires partout, avant le prefixe pays.
  s = s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}↕↔]/gu, '');
  const { country, rest } = splitPrefix(s);
  s = rest;
  const tags = [];
  for (const [k, re] of QUALITIES) {
    const before = s;
    s = s.replace(re, ' ');
    if (s !== before) tags.push(k);
  }
  s = s.replace(NOISE, ' ').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}↕↔]/gu, ' ').replace(/\s+/g, ' ').replace(/^[\s\-_|:•·/]+|[\s\-_|:•·/]+$/g, '').trim();
  const quality = tags.length ? RANK.find((q) => tags.includes(q)) : '';
  return { base: s || rest.trim() || raw.trim(), key: keyOf(s), country, quality, tags, separator: false };
}

/** Nom d'un groupe du fournisseur sans prefixe pays ni qualite ("FR| FRANCE FHD HD" -> "FRANCE"). */
function cleanGroup(name) {
  const raw = String(name || '').trim();
  const rest = splitPrefix(raw).rest;
  let s = rest;
  for (const [, re] of QUALITIES) s = s.replace(re, ' ');
  s = s.replace(/\s+/g, ' ').replace(/^[\s\-_|:&+/]+|[\s\-_|:&+/]+$/g, '').trim();
  return s || rest.trim() || raw;
}

// ---- Pannes recentes des variantes (en memoire) ------------------------------------------------

const FAIL_FOR = 10 * 60e3;
const failures = new Map(); // "source|cle de la chaine du fournisseur" -> { until, why }

function markFailed(source, vkey, why) {
  failures.set(`${source}|${vkey}`, { until: Date.now() + FAIL_FOR, why: String(why || '') });
}
const working = new Map(); // "source|cle" -> date de la derniere reponse correcte
function clearFailed(source, vkey) {
  failures.delete(`${source}|${vkey}`);
  working.set(`${source}|${vkey}`, Date.now());
}
/** Variante qui a repondu correctement il y a moins de `ms` (pas besoin de la verifier a nouveau). */
function recentlyOk(source, vkey, ms = 60e3) {
  return Date.now() - (working.get(`${source}|${vkey}`) || 0) < ms && !failedWhy(source, vkey);
}
function failedWhy(source, vkey) {
  const f = failures.get(`${source}|${vkey}`);
  if (!f) return null;
  if (f.until < Date.now()) {
    failures.delete(`${source}|${vkey}`);
    return null;
  }
  return f.why || 'en panne';
}

// ---- Construction (gardee en memoire, refaite apres chaque changement) ----------------------

const q = {
  rows: db.prepare(`SELECT c.key, c.uuid, c.name, c.custom_name, c.logo, c.custom_logo, c.group_key, c.position, c.enabled,
      c.url, c.headers, COALESCE(c.custom_epg, c.epg_id) AS epg_id, c.archive_days, c.catchup, c.epg_guide, c.epg_channel,
      c.merge_to, c.variant_off, c.variant_pos, g.name AS gname, g.position AS gpos, COALESCE(g.enabled, 1) AS genabled
    FROM iptv_channels c LEFT JOIN iptv_groups g ON g.source = c.source AND g.key = c.group_key
    WHERE c.source = ? ORDER BY COALESCE(g.position, 0), c.position`),
  settings: db.prepare('SELECT * FROM iptv_merged WHERE source = ?'),
  settingPut: db.prepare('INSERT OR IGNORE INTO iptv_merged (source, mkey, enabled) VALUES (?, ?, ?)'),
  groups: db.prepare('SELECT * FROM iptv_merged_groups WHERE source = ?'),
  groupIns: db.prepare('INSERT INTO iptv_merged_groups (source, key, name, position, enabled, added) VALUES (?, ?, ?, ?, ?, 0)'),
  groupUpd: db.prepare('UPDATE iptv_merged_groups SET name = ?, position = ? WHERE source = ? AND key = ?'),
  groupDel: db.prepare('DELETE FROM iptv_merged_groups WHERE source = ? AND key = ?'),
  sources: db.prepare('SELECT DISTINCT source FROM iptv_channels')
};

const TTL = 10 * 60e3;
const cache = new Map(); // source -> { at, ... }

function sourceOf(id) {
  return require('../iptvSources').byId(id);
}

/** Source en mode "chaines regroupees" ? */
function isMerged(source) {
  return sourceOf(source)?.options?.lineup === 'merged';
}

function orderOf(source) {
  return sourceOf(source)?.options?.qualityOrder === 'best' ? 'best' : 'fhd';
}

function invalidate(source) {
  if (source) cache.delete(source);
  else cache.clear();
}

function mchanUuid(source, mkey) {
  return ids.uuidOf(`chan|${source}|m:${mkey}`);
}

function json(s, fallback) {
  try {
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
}

function build(source) {
  const order = ORDERS[orderOf(source)];
  const settings = new Map(q.settings.all(source).map((r) => [r.mkey, r]));
  const follow = (mk) => {
    for (let i = 0; i < 5 && settings.get(mk)?.merge_into && settings.get(mk).merge_into !== mk; i++) mk = settings.get(mk).merge_into;
    return mk;
  };
  const byMkey = new Map();
  const autoGroups = new Map(); // cle -> { name, country, position, enabled }
  const rows = q.rows.all(source).map((c) => ({ c, p: parse(c.name) }));
  // Pays d'une chaine sans prefixe pays (|⚽️| LIGUE 1+ 10 FHD) : celui de ses homonymes le plus courant.
  const countries = new Map();
  const tally = new Map();
  for (const { p } of rows) {
    if (!p.country || !p.key) continue;
    const t = countries.get(p.key) || new Map();
    t.set(p.country, (t.get(p.country) || 0) + 1);
    countries.set(p.key, t);
    tally.set(p.country, (tally.get(p.country) || 0) + 1);
  }
  const main = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const countryOf = (p) => p.country || [...(countries.get(p.key) || [])].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  let index = 0;
  let separators = 0;
  for (const { c, p } of rows) {
    index++;
    if (p.separator) {
      separators++;
      continue;
    }
    // Groupes : "FR| FRANCE FHD HD" et "FR| FRANCE HEVC SD" -> "FRANCE" ; "IT| CINEMA" reste a part.
    const gname = cleanGroup(c.gname);
    const gcountry = splitPrefix(String(c.gname || '').trim()).country;
    const gkey = `a:${gcountry}:${keyOf(gname) || '-'}`;
    const ag = autoGroups.get(gkey);
    if (!ag) autoGroups.set(gkey, { name: gname, country: gcountry, position: c.gpos ?? 0, enabled: !!c.genabled });
    else {
      ag.position = Math.min(ag.position, c.gpos ?? 0);
      ag.enabled ||= !!c.genabled;
    }
    // Chaines : meme pays seulement (|MQ| TF1 HD, Martinique, n'est pas decalee comme |FR| TF1).
    const country = countryOf(p);
    let own;
    if (c.merge_to === '-') own = `c:${c.key}`;
    else if (c.merge_to) own = c.merge_to;
    else own = p.quality && p.key ? `a:${country}:${p.key}` : `c:${c.key}`;
    const mkey = follow(own);
    let m = byMkey.get(mkey);
    if (!m) byMkey.set(mkey, (m = { mkey, variants: [] }));
    m.variants.push({
      key: c.key,
      uuid: c.uuid,
      name: c.name,
      customName: c.custom_name,
      base: p.base,
      country,
      quality: p.quality,
      logo: c.custom_logo || c.logo || null,
      gkey,
      index,
      shown: !!c.enabled && !!c.genabled,
      off: !!c.variant_off,
      pos: c.variant_pos,
      manual: own !== mkey || !!c.merge_to,
      url: c.url,
      headers: json(c.headers, {}),
      epg_id: c.epg_id,
      epg_guide: c.epg_guide,
      epg_channel: c.epg_channel,
      archive_days: c.archive_days,
      catchup: json(c.catchup, null)
    });
  }

  // Meme nom de groupe dans deux pays : "CINEMA (IT)", "CINEMA (FR)".
  const gnames = new Map();
  for (const g of autoGroups.values()) gnames.set(keyOf(g.name), (gnames.get(keyOf(g.name)) || 0) + 1);
  for (const g of autoGroups.values()) if (g.country && gnames.get(keyOf(g.name)) > 1) g.name = `${g.name} (${g.country})`;
  // Groupes automatiques (ceux du fournisseur, nettoyes) : crees, renommes, ou retires.
  const groupRows = new Map(q.groups.all(source).map((g) => [g.key, g]));
  const groupWrites = [];
  for (const [k, g] of autoGroups) {
    const old = groupRows.get(k);
    if (!old) groupWrites.push(() => q.groupIns.run(source, k, g.name, g.position, g.enabled ? 1 : 0));
    else if (old.name !== g.name || old.position !== g.position) groupWrites.push(() => q.groupUpd.run(g.name, g.position, source, k));
  }
  for (const [k, g] of groupRows) if (!g.added && !autoGroups.has(k)) groupWrites.push(() => q.groupDel.run(source, k));

  const rank = (v) => {
    const i = order.indexOf(v.quality);
    return i < 0 ? order.length : i;
  };
  const channels = [];
  const seeds = [];
  for (const m of byMkey.values()) {
    m.variants.sort((a, b) => (a.pos ?? 1e6) - (b.pos ?? 1e6) || rank(a) - rank(b) || a.index - b.index);
    const st = settings.get(m.mkey);
    if (!st) seeds.push([m.mkey, m.variants.some((v) => v.shown) ? 1 : 0]);
    const active = m.variants.filter((v) => !v.off);
    const first = m.variants[0];
    // Groupe : celui de la plupart des variantes (TF1 : 4 en "FRANCE FHD HD", 2 en "FRANCE HEVC SD").
    const votes = new Map();
    for (const v of m.variants) votes.set(v.gkey, (votes.get(v.gkey) || 0) + 1);
    const autoGroup = [...votes].sort((a, b) => b[1] - a[1])[0][0];
    const repr = m.variants.find((v) => v.gkey === autoGroup) || first;
    Object.assign(m, {
      source,
      uuid: mchanUuid(source, m.mkey),
      autoName: m.variants.length === 1 && first.customName ? first.customName : first.base,
      customName: st?.custom_name || null,
      customLogo: st?.custom_logo || null,
      customNumber: st?.custom_number || null,
      customGroup: st?.custom_group && (groupRows.has(st.custom_group) || autoGroups.has(st.custom_group)) ? st.custom_group : null,
      autoGroup,
      position: st?.custom_position ?? repr.index,
      enabled: st ? !!st.enabled : m.variants.some((v) => v.shown),
      nosuggest: !!st?.nosuggest,
      active
    });
    m.country = first.country;
    m.name = m.customName || m.autoName;
    m.group = m.customGroup || m.autoGroup;
    m.logo = m.customLogo || active.find((v) => v.logo)?.logo || first.logo || null;
    channels.push(m);
  }
  // Meme nom dans deux pays (TF1 de France et de Belgique) : pays entre parentheses, sauf le principal.
  const homonyms = new Map();
  for (const m of channels) {
    const k = keyOf(m.autoName);
    if (!homonyms.has(k)) homonyms.set(k, new Set());
    homonyms.get(k).add(m.country);
  }
  for (const m of channels) {
    if (m.country && m.country !== main && homonyms.get(keyOf(m.autoName))?.size > 1) {
      m.autoName = `${m.autoName} (${m.country})`;
      if (!m.customName) m.name = m.autoName;
    }
  }
  if (groupWrites.length || seeds.length) {
    transaction(() => {
      groupWrites.forEach((w) => w());
      for (const [mk, on] of seeds) q.settingPut.run(source, mk, on);
    });
  }
  const groups = new Map(q.groups.all(source).map((g) => [g.key, g]));
  const gpos = (k) => {
    const g = groups.get(k);
    return g ? g.custom_position ?? g.position : 1e9;
  };
  channels.sort((a, b) => gpos(a.group) - gpos(b.group) || a.position - b.position || a.index - b.index);
  const byUuid = new Map();
  for (const m of channels) {
    byUuid.set(m.uuid, m);
    for (const v of m.variants) byUuid.set(v.uuid, m);
  }
  return { at: Date.now(), source, channels, byMkey: new Map(channels.map((m) => [m.mkey, m])), byUuid, groups, separators, settings };
}

function data(source) {
  const hit = cache.get(source);
  if (hit && Date.now() - hit.at < TTL) return hit;
  const d = build(source);
  cache.set(source, d);
  return d;
}

// ---- Chaines regroupees, sous la forme d'une chaine de store.js -----------------------------

/** Variantes a essayer, dans l'ordre : celles en panne recente a la fin. */
function candidates(m) {
  const list = m.active.length ? m.active : m.variants;
  return [...list.filter((v) => !failedWhy(m.source, v.key)), ...list.filter((v) => failedWhy(m.source, v.key))];
}

function publicRow(m) {
  const d = data(m.source);
  const g = d.groups.get(m.group);
  const tries = candidates(m);
  const cur = tries[0];
  const guide = m.active.find((v) => v.epg_channel) || m.variants.find((v) => v.epg_channel);
  const replay = m.active.find((v) => require('./replay').daysOf(v)) || null;
  return {
    source: m.source,
    key: `m:${m.mkey}`,
    uuid: m.uuid,
    name: m.name,
    logo: m.logo,
    number: m.customNumber,
    group_key: m.group,
    group_name: g ? g.custom_name || g.name : '',
    enabled: m.enabled ? 1 : 0,
    group_enabled: g ? g.enabled : 1,
    url: cur.url,
    headers: cur.headers,
    epg_id: guide?.epg_id || cur.epg_id || null,
    epg_guide: guide?.epg_guide || null,
    epg_channel: guide?.epg_channel || null,
    archive_days: replay?.archive_days || 0,
    catchup: replay?.catchup || null,
    replayVariant: replay ? { key: replay.key, url: replay.url, catchup: replay.catchup, archive_days: replay.archive_days, headers: replay.headers } : null,
    provider_name: m.name,
    merged: true,
    mkey: m.mkey,
    vkey: cur.key,
    quality: cur.quality,
    variants: tries.map((v) => ({ key: v.key, uuid: v.uuid, name: v.name, quality: v.quality, label: LABEL[v.quality] || '?', url: v.url, headers: v.headers }))
  };
}

/** Chaine regroupee par son uuid, ou par l'uuid d'une de ses variantes (anciens favoris). */
function channelByUuid(uuid) {
  for (const { source } of q.sources.all()) {
    const m = data(source).byUuid.get(uuid);
    if (m) return publicRow(m);
  }
  return null;
}

/** Chaine regroupee qui contient une chaine du fournisseur (cle). */
function channelOfVariant(source, key) {
  const m = data(source).channels.find((x) => x.variants.some((v) => v.key === key));
  return m ? publicRow(m) : null;
}

/** Chaine regroupee par sa cle "m:<cle>". */
function channelByKey(source, key) {
  const m = data(source).byMkey.get(String(key || '').replace(/^m:/, ''));
  return m ? publicRow(m) : null;
}

/** Chaines visibles d'une source regroupee (actives, groupe actif), filtres comme store.visible. */
function visible(source, { groups, uuids, search } = {}) {
  const d = data(source);
  const want = groups?.length ? new Set(groups) : null;
  const fav = uuids ? new Set(uuids) : null;
  const text = search ? String(search).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() : '';
  const out = [];
  for (const m of d.channels) {
    if (!m.enabled || !m.active.length) continue;
    const g = d.groups.get(m.group);
    if (g && !g.enabled) continue;
    if (want && !want.has(`${source}|${m.group}`)) continue;
    if (fav && !fav.has(m.uuid) && !m.variants.some((v) => fav.has(v.uuid))) continue;
    if (text && !m.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(text)) continue;
    out.push(publicRow(m));
  }
  return out;
}

/** Groupes visibles d'une source regroupee (actifs, avec au moins une chaine visible). */
function visibleGroups(source) {
  const d = data(source);
  const n = new Map();
  for (const m of d.channels) if (m.enabled && m.active.length) n.set(m.group, (n.get(m.group) || 0) + 1);
  return [...d.groups.values()]
    .filter((g) => g.enabled && n.get(g.key))
    .sort((a, b) => (a.custom_position ?? a.position) - (b.custom_position ?? b.position))
    .map((g) => ({ source, key: g.key, name: g.custom_name || g.name, image: g.image || null, n: n.get(g.key) }));
}

// ---- Admin ---------------------------------------------------------------------------------

function adminVariant(source, v) {
  return { key: v.key, name: v.name, quality: v.quality, label: LABEL[v.quality] || '?', off: v.off, manual: v.manual, failed: failedWhy(source, v.key), epg: !!v.epg_channel, archive: !!v.archive_days };
}

function adminChannel(d, m) {
  const g = d.groups.get(m.group);
  return {
    mkey: m.mkey,
    uuid: m.uuid,
    name: m.name,
    autoName: m.autoName,
    customName: m.customName || '',
    logo: m.logo || '',
    customLogo: m.customLogo || '',
    number: m.customNumber || '',
    group: m.group,
    groupName: g ? g.custom_name || g.name : '',
    customGroup: m.customGroup || '',
    enabled: m.enabled,
    hidden: m.enabled && !!g && !g.enabled,
    epg: m.active.some((v) => v.epg_channel),
    variants: m.variants.map((v) => adminVariant(d.source, v))
  };
}

/** Chaines regroupees d'une source pour l'admin : filtres group, state (on|off|hidden), search, kind (multi|single). */
function channelsOf(source, { group, state, search, kind, start = 0, limit = 100 } = {}) {
  const d = data(source);
  const text = search ? String(search).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() : '';
  const list = d.channels.filter((m) => {
    const g = d.groups.get(m.group);
    if (group && m.group !== group) return false;
    if (state === 'on' && !(m.enabled && (!g || g.enabled))) return false;
    if (state === 'off' && m.enabled) return false;
    if (state === 'hidden' && !(m.enabled && g && !g.enabled)) return false;
    if (kind === 'multi' && m.variants.length < 2) return false;
    if (kind === 'single' && m.variants.length > 1) return false;
    if (text) {
      const hay = [m.name, ...m.variants.map((v) => v.name)].join(' ').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      if (!hay.includes(text)) return false;
    }
    return true;
  });
  const from = Math.max(0, start);
  return { total: list.length, items: list.slice(from, from + Math.min(500, Math.max(1, limit))).map((m) => adminChannel(d, m)) };
}

function adminChannelOf(source, mkey) {
  const d = data(source);
  const m = d.byMkey.get(mkey);
  return m ? adminChannel(d, m) : null;
}

/** Groupes du mode regroupe, dans l'ordre, avec le nombre de chaines (toutes et actives). */
function groupsOf(source) {
  const d = data(source);
  const n = new Map();
  for (const m of d.channels) {
    const c = n.get(m.group) || { all: 0, on: 0 };
    c.all++;
    if (m.enabled) c.on++;
    n.set(m.group, c);
  }
  return [...d.groups.values()]
    .sort((a, b) => (a.custom_position ?? a.position) - (b.custom_position ?? b.position))
    .map((g) => ({
      key: g.key,
      name: g.custom_name || g.name,
      providerName: g.name,
      customName: g.custom_name || '',
      enabled: !!g.enabled,
      added: !!g.added,
      image: g.image || '',
      channels: n.get(g.key)?.all || 0,
      enabledChannels: n.get(g.key)?.on || 0
    }));
}

function counts(source) {
  const d = data(source);
  const lost = db.prepare('SELECT COUNT(*) AS n FROM iptv_merge_lost WHERE source = ?').get(source).n;
  let multi = 0;
  let shown = 0;
  for (const m of d.channels) {
    if (m.variants.length > 1) multi++;
    const g = d.groups.get(m.group);
    if (m.enabled && m.active.length && (!g || g.enabled)) shown++;
  }
  return { channels: d.channels.length, multi, shown, separators: d.separators, lost };
}

function ensureSetting(source, mkey) {
  db.prepare('INSERT OR IGNORE INTO iptv_merged (source, mkey, enabled) VALUES (?, ?, 1)').run(source, mkey);
}

const EDITABLE = { name: 'custom_name', logo: 'custom_logo', number: 'custom_number', group: 'custom_group' };

/** Modifie des chaines regroupees : patch { enabled, name, logo, number, group, epg }. */
function updateChannels(source, mkeys, patch) {
  const d = data(source);
  const sets = [];
  const args = [];
  if (typeof patch.enabled === 'boolean') {
    sets.push('enabled = ?');
    args.push(patch.enabled ? 1 : 0);
  }
  for (const [k, col] of Object.entries(EDITABLE)) {
    if (patch[k] === undefined) continue;
    let v = patch[k] === null ? '' : String(patch[k]).trim();
    if (k === 'number' && v && !/^\d+(\.\d+)?$/.test(v)) throw new Error('Numéro de chaîne invalide');
    if (k === 'logo' && v && !/^https?:\/\//i.test(v)) throw new Error('Adresse du logo invalide');
    if (k === 'group' && v && !d.groups.has(v)) throw new Error('Groupe introuvable');
    if (k === 'name') v = v.slice(0, 200);
    sets.push(`${col} = ?`);
    args.push(v || null);
  }
  let n = 0;
  transaction(() => {
    for (const mk of mkeys) {
      if (!d.byMkey.has(mk)) continue;
      ensureSetting(source, mk);
      if (sets.length) n += db.prepare(`UPDATE iptv_merged SET ${sets.join(', ')} WHERE source = ? AND mkey = ?`).run(...args, source, mk).changes;
    }
  });
  // Guide : applique a toutes les variantes (association du fournisseur, colonne custom_epg).
  if (patch.epg !== undefined) {
    const keys = mkeys.flatMap((mk) => d.byMkey.get(mk)?.variants.map((v) => v.key) || []);
    require('./store').updateChannels(source, keys, { epg: patch.epg });
    n = n || keys.length;
  }
  invalidate(source);
  return n;
}

/** Nouvel ordre des chaines regroupees d'un groupe : liste complete de leurs cles. */
function orderChannels(source, mkeys) {
  const st = db.prepare('UPDATE iptv_merged SET custom_position = ? WHERE source = ? AND mkey = ?');
  transaction(() =>
    mkeys.forEach((mk, i) => {
      ensureSetting(source, mk);
      st.run(i, source, mk);
    })
  );
  invalidate(source);
}

/**
 * Associe des chaines regroupees en une seule (la premiere de la liste garde sa cle) : les
 * chaines regroupees automatiquement la rejoignent par leur cle (leurs futures variantes aussi),
 * les chaines seules par la cle de leur chaine du fournisseur. name : nom garde (facultatif).
 */
function associate(source, mkeys, name) {
  const d = data(source);
  const list = [...new Set(mkeys)].filter((mk) => d.byMkey.has(mk));
  if (list.length < 2) throw new Error('Choisis au moins deux chaînes');
  // Cible : une chaine regroupee automatiquement si possible (cle plus stable qu'une chaine seule).
  const target = list.find((mk) => mk.startsWith('a:')) || list[0];
  transaction(() => {
    ensureSetting(source, target);
    for (const mk of list) {
      if (mk === target) continue;
      if (mk.startsWith('a:')) {
        ensureSetting(source, mk);
        db.prepare('UPDATE iptv_merged SET merge_into = ? WHERE source = ? AND mkey = ?').run(target, source, mk);
      } else {
        for (const v of d.byMkey.get(mk).variants) db.prepare('UPDATE iptv_channels SET merge_to = ? WHERE source = ? AND key = ?').run(target, source, v.key);
      }
    }
    if (name !== undefined && String(name).trim()) db.prepare('UPDATE iptv_merged SET custom_name = ? WHERE source = ? AND mkey = ?').run(String(name).trim().slice(0, 200), source, target);
  });
  invalidate(source);
  return target;
}

/** Separe une variante : elle redevient une chaine seule. */
function detach(source, key) {
  db.prepare("UPDATE iptv_channels SET merge_to = '-', variant_pos = NULL WHERE source = ? AND key = ?").run(source, key);
  invalidate(source);
  const d = data(source);
  return d.channels.find((m) => m.variants.some((v) => v.key === key))?.mkey || null;
}

/** Remet une chaine regroupee a la regle automatique (associations et separations retirees). */
function reset(source, mkey) {
  const d = data(source);
  const m = d.byMkey.get(mkey);
  if (!m) throw new Error('Chaîne introuvable');
  transaction(() => {
    for (const v of m.variants) db.prepare('UPDATE iptv_channels SET merge_to = NULL, variant_pos = NULL, variant_off = 0 WHERE source = ? AND key = ?').run(source, v.key);
    db.prepare('UPDATE iptv_merged SET merge_into = NULL WHERE source = ? AND (merge_into = ? OR mkey = ?)').run(source, mkey, mkey);
    db.prepare("UPDATE iptv_channels SET merge_to = NULL WHERE source = ? AND merge_to = ?").run(source, mkey);
  });
  invalidate(source);
}

/** Variantes d'une chaine regroupee : ordre (liste complete de cles) et/ou desactivees. */
function setVariants(source, mkey, { order, off } = {}) {
  const d = data(source);
  const m = d.byMkey.get(mkey);
  if (!m) throw new Error('Chaîne introuvable');
  const mine = new Set(m.variants.map((v) => v.key));
  transaction(() => {
    if (Array.isArray(order)) order.filter((k) => mine.has(k)).forEach((k, i) => db.prepare('UPDATE iptv_channels SET variant_pos = ? WHERE source = ? AND key = ?').run(i, source, k));
    if (off && typeof off === 'object') for (const [k, v] of Object.entries(off)) if (mine.has(k)) db.prepare('UPDATE iptv_channels SET variant_off = ? WHERE source = ? AND key = ?').run(v ? 1 : 0, source, k);
  });
  invalidate(source);
}

/**
 * Suggestions d'association : chaines regroupees dont les noms ont la meme cle sans espaces
 * ("NAT GEO WILD" / "NATIONAL GEO WILD" non, "4 TEEN" / "4TEEN" oui) ou dont l'une contient
 * l'autre en mots entiers ("NICKELODEON 4 TEEN" / "4 TEEN"), dans un meme groupe.
 */
function suggestions(source, limit = 50) {
  const d = data(source);
  const words = (s) =>
    String(s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toUpperCase()
      .split(/[^A-Z0-9+]+/)
      .filter(Boolean);
  const list = d.channels.filter((m) => !m.nosuggest && m.enabled);
  const out = [];
  const byKey = new Map();
  for (const m of list) {
    const k = keyOf(m.autoName);
    if (!k) continue;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(m);
  }
  // 1. meme cle (chaines seules sans qualite et chaine regroupee : "TF1" et "TF1 FHD/HD...")
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    if (!group.some((m) => m.variants.some((v) => v.quality))) continue; // deux 24/24 du meme nom : pas sur
    out.push({ mkeys: group.map((m) => m.mkey), names: group.map((m) => m.name), why: 'même nom' });
  }
  // 2. un nom contenu dans l'autre en mots entiers, dans le meme groupe (3 lettres au moins)
  const inGroup = new Map();
  for (const m of list) {
    if (!inGroup.has(m.group)) inGroup.set(m.group, []);
    inGroup.get(m.group).push({ m, w: words(m.autoName) });
  }
  for (const arr of inGroup.values()) {
    for (const a of arr) {
      // Chaines de television seulement (avec qualites) : pas les chaines 24/24 de films ou series.
      if (!a.m.mkey.startsWith('a:')) continue;
      if (!a.w.length || a.w.join('').length < 3) continue;
      for (const b of arr) {
        if (a === b || b.w.length <= a.w.length || !b.m.mkey.startsWith('a:')) continue;
        const s = ` ${b.w.join(' ')} `;
        if (!s.includes(` ${a.w.join(' ')} `)) continue;
        if (a.w.length === 1 && /^\d+\+?$/.test(a.w[0])) continue;
        // "TF1" dans "TF1 SERIES FILMS" : pas une variante (chaine differente) ; seulement si
        // la difference est un nom de marque en tete ("NICKELODEON 4 TEEN" / "4 TEEN").
        if (s.startsWith(` ${a.w.join(' ')} `)) continue;
        out.push({ mkeys: [b.m.mkey, a.m.mkey], names: [b.m.name, a.m.name], why: 'nom contenu dans l’autre' });
      }
    }
  }
  return out.slice(0, limit);
}

/** Ne plus proposer une chaine dans les suggestions. */
function ignoreSuggestion(source, mkeys) {
  transaction(() =>
    mkeys.forEach((mk) => {
      ensureSetting(source, mk);
      db.prepare('UPDATE iptv_merged SET nosuggest = 1 WHERE source = ? AND mkey = ?').run(source, mk);
    })
  );
  invalidate(source);
}

// ---- Groupes du mode regroupe (admin) --------------------------------------------------------

function updateGroup(source, key, { name, enabled } = {}) {
  if (name !== undefined) db.prepare('UPDATE iptv_merged_groups SET custom_name = ? WHERE source = ? AND key = ?').run(String(name || '').trim().slice(0, 120) || null, source, key);
  if (typeof enabled === 'boolean') db.prepare('UPDATE iptv_merged_groups SET enabled = ? WHERE source = ? AND key = ?').run(enabled ? 1 : 0, source, key);
  invalidate(source);
}
function orderGroups(source, keys) {
  const st = db.prepare('UPDATE iptv_merged_groups SET custom_position = ? WHERE source = ? AND key = ?');
  transaction(() => keys.forEach((k, i) => st.run(i, source, k)));
  invalidate(source);
}
function addGroup(source, name) {
  const n = String(name || '').trim().slice(0, 120);
  if (!n) throw new Error('Le nom du groupe est obligatoire');
  data(source);
  const key = `u:${crypto.randomBytes(6).toString('hex')}`;
  const max = db.prepare('SELECT MAX(COALESCE(custom_position, position)) AS m FROM iptv_merged_groups WHERE source = ?').get(source).m ?? -1;
  db.prepare('INSERT INTO iptv_merged_groups (source, key, name, position, custom_position, enabled, added) VALUES (?, ?, ?, ?, ?, 1, 1)').run(source, key, n, max + 1, max + 1);
  invalidate(source);
  return key;
}
function removeGroup(source, key) {
  const g = db.prepare('SELECT added FROM iptv_merged_groups WHERE source = ? AND key = ?').get(source, key);
  if (!g) throw new Error('Groupe introuvable');
  if (!g.added) throw new Error('Seuls les groupes ajoutés à la main peuvent être supprimés');
  transaction(() => {
    db.prepare('UPDATE iptv_merged SET custom_group = NULL WHERE source = ? AND custom_group = ?').run(source, key);
    db.prepare('DELETE FROM iptv_merged_groups WHERE source = ? AND key = ?').run(source, key);
  });
  invalidate(source);
}
function groupImage(source, key) {
  return db.prepare('SELECT image FROM iptv_merged_groups WHERE source = ? AND key = ?').get(source, key)?.image || null;
}
function setGroupImage(source, key, image) {
  db.prepare('UPDATE iptv_merged_groups SET image = ? WHERE source = ? AND key = ?').run(image || null, source, key);
  invalidate(source);
}

// ---- Entretien -----------------------------------------------------------------------------

/**
 * Avant le retrait d'une chaine du fournisseur (reconcile) : une association faite a la main sur
 * elle est perdue, on le note pour l'admin.
 */
function noteLost(source, rows) {
  const st = db.prepare('INSERT INTO iptv_merge_lost (source, name, mkey, at) VALUES (?, ?, ?, ?)');
  for (const r of rows) if (r.merge_to && r.merge_to !== '-') st.run(source, r.name, r.merge_to, Date.now());
}
function lostOf(source) {
  return db.prepare('SELECT name, mkey, at FROM iptv_merge_lost WHERE source = ? ORDER BY at DESC LIMIT 100').all(source);
}
function clearLost(source) {
  db.prepare('DELETE FROM iptv_merge_lost WHERE source = ?').run(source);
}

/** Source supprimee : ses reglages du mode regroupe aussi. */
function drop(source) {
  transaction(() => {
    db.prepare('DELETE FROM iptv_merged WHERE source = ?').run(source);
    db.prepare('DELETE FROM iptv_merged_groups WHERE source = ?').run(source);
    db.prepare('DELETE FROM iptv_merge_lost WHERE source = ?').run(source);
  });
  invalidate(source);
}

module.exports = {
  parse,
  cleanGroup,
  keyOf,
  LABEL,
  ORDERS,
  isMerged,
  invalidate,
  markFailed,
  clearFailed,
  recentlyOk,
  failedWhy,
  candidates: (row) => row.variants || [row],
  channelByUuid,
  channelOfVariant,
  channelByKey,
  visible,
  visibleGroups,
  channelsOf,
  adminChannelOf,
  groupsOf,
  counts,
  updateChannels,
  orderChannels,
  associate,
  detach,
  reset,
  setVariants,
  suggestions,
  ignoreSuggestion,
  updateGroup,
  orderGroups,
  addGroup,
  removeGroup,
  groupImage,
  setGroupImage,
  noteLost,
  lostOf,
  clearLost,
  drop,
  log
};
