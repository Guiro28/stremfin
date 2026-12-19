// Accueil des apps Jellyfin et Emby : ordre des sections (homesection0..9 des reglages de l'app).
// L'accueil par defaut se regle dans l'admin (page Accueil) ; un profil peut avoir le sien
// (homeSectionsLayout "custom", onglet Accueil de son espace), sinon il suit le defaut.
// sections null : chaque app garde sa propre disposition.
const config = require('./config');

const DEFAULT_ID = 'default';

function defaultSections() {
  return config.get().jfHomeDefaults?.sections || null;
}

function followsDefault(profile) {
  return profile?.homeSectionsLayout !== 'custom';
}

/** Sections que voient les apps de ce profil (null : l'app decide). */
function sectionsOf(profile) {
  return followsDefault(profile) ? defaultSections() : profile.homeSections || null;
}

function clean(sections) {
  if (sections === null || sections === undefined) return null;
  if (!Array.isArray(sections)) throw new Error('Sections invalides');
  return sections.map(String).filter((x) => config.HOME_SECTIONS.includes(x)).slice(0, 10);
}

/** Enregistre l'accueil par defaut (target "default") ou celui d'un profil (qui passe en personnalise). */
function save(target, sections) {
  const c = clean(sections);
  if (target === DEFAULT_ID) config.get().jfHomeDefaults = { sections: c };
  else {
    target.homeSections = c;
    target.homeSectionsLayout = 'custom';
  }
  config.save();
  return c;
}

/** Le profil revient a l'accueil par defaut. */
function useDefault(profile) {
  delete profile.homeSectionsLayout;
  profile.homeSections = null;
  config.save();
}

/** Disposition renvoyee par une app : enregistree seulement si elle change ce que voit le profil. */
function fromApp(profile, sections) {
  const c = clean(sections);
  if (JSON.stringify(c) === JSON.stringify(sectionsOf(profile))) return false;
  save(profile, c);
  return true;
}

/**
 * Une seule fois : l'accueil par defaut reprend celui du premier profil actif, et les profils
 * dont l'accueil differe gardent le leur (rien ne change pour les apps).
 */
function init() {
  const s = config.get();
  if (s.jfHomeDefaults) return;
  const first = s.profiles.find((p) => !p.disabled) || s.profiles[0];
  const def = first?.homeSections || null;
  s.jfHomeDefaults = { sections: def ? [...def] : null };
  const key = JSON.stringify(def);
  for (const p of s.profiles) if (JSON.stringify(p.homeSections || null) !== key) p.homeSectionsLayout = 'custom';
  config.save();
}

module.exports = { DEFAULT_ID, defaultSections, followsDefault, sectionsOf, save, useDefault, fromApp, init };
