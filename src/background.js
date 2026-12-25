// Travail de fond (prechauffage des listes, comptage des episodes, traductions) : il passe apres ce
// qu'une app attend. Sans cela, une fiche ouverte pendant un prechauffage attendait plusieurs secondes.
const { AsyncLocalStorage } = require('async_hooks');

const store = new AsyncLocalStorage();
// Une fiche ou une recherche de sources tres longue ne suspend pas le travail de fond indefiniment.
const MAX_PAUSE = 3000;
let waiting = 0;

/** Lance fn comme travail de fond : tout ce qu'elle appelle l'est aussi. */
const run = (fn) => store.run(true, fn);

/** Le code en cours fait-il partie d'un travail de fond ? */
const active = () => store.getStore() === true;

/** Une app attend cette promesse : le travail de fond fait une pause jusque-la. Renvoie la promesse. */
function hold(promise) {
  if (active()) return promise;
  waiting++;
  const done = () => waiting--;
  promise.then(done, done);
  return promise;
}

/** Entre deux etapes d'un travail de fond : laisse passer les demandes des apps. */
async function breathe() {
  await new Promise((r) => setImmediate(r));
  const t0 = Date.now();
  while (waiting && Date.now() - t0 < MAX_PAUSE) await new Promise((r) => setTimeout(r, 50));
}

module.exports = { run, active, hold, breathe };
