// Reponses Plex en XML (par defaut, comme PMS) ou en JSON (Accept: application/json).
// Un noeud est un objet : valeurs simples = attributs, tableaux = elements enfants (cle = nom de
// l'element ; `_el` sur l'enfant change son nom en XML seulement, ex. Metadata -> <Video>),
// objet simple = un seul enfant (objet en JSON, element en XML).

function wantsJson(req) {
  const a = String(req.headers.accept || '');
  return /application\/json/i.test(a) || req.query?.format === 'json';
}

function xmlAttr(v) {
  return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '&#10;');
}

function toXml(name, node, out) {
  let attrs = '';
  const kids = [];
  for (const [k, v] of Object.entries(node)) {
    if (k === '_el' || v === undefined || v === null) continue;
    if (Array.isArray(v)) {
      for (const c of v) if (c && typeof c === 'object') kids.push([c._el || k, c]);
    } else if (typeof v === 'object') {
      kids.push([v._el || k, v]);
    } else {
      attrs += ` ${k}="${xmlAttr(typeof v === 'boolean' ? (v ? 1 : 0) : v)}"`;
    }
  }
  if (!kids.length) {
    out.push(`<${name}${attrs} />`);
    return;
  }
  out.push(`<${name}${attrs}>`);
  for (const [n, c] of kids) toXml(n, c, out);
  out.push(`</${name}>`);
}

function toJson(node) {
  if (Array.isArray(node)) return node.map(toJson);
  if (!node || typeof node !== 'object') return node;
  const o = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === '_el' || v === undefined || v === null) continue;
    o[k] = typeof v === 'object' ? toJson(v) : v;
  }
  return o;
}

/** Envoie un MediaContainer ; size est calcule s'il manque. */
function send(req, res, container, status = 200) {
  const mc = { ...container };
  if (mc.size === undefined) {
    let n = 0;
    for (const v of Object.values(mc)) if (Array.isArray(v)) n += v.length;
    mc.size = n;
  }
  res.status(status);
  res.setHeader('Cache-Control', 'no-cache');
  if (wantsJson(req)) {
    res.type('application/json').send(JSON.stringify({ MediaContainer: toJson(mc) }));
  } else {
    const out = ['<?xml version="1.0" encoding="UTF-8"?>'];
    toXml('MediaContainer', mc, out);
    res.type('application/xml').send(out.join('\n'));
  }
}

module.exports = { send, wantsJson };
