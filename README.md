<p align="center"><img src="public/admin/icon.svg" width="112" alt="Stremfin"></p>

<h1 align="center">Stremfin</h1>

<p align="center">Tes addons Stremio et ta TV en direct dans les apps <b>Jellyfin</b>, <b>Emby</b> et <b>Plex</b>.</p>

<p align="center"><b>Français</b> · <a href="README.en.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a></p>

<p align="center"><a href="https://discordapp.com/invite/ZhWvKVmTuh">Discord</a> · <a href="CHANGELOG.md">Journal des versions</a></p>

Stremfin est un serveur multimédia à héberger chez soi. Il ne stocke pas de films : il va chercher les
fiches sur TMDB et les vidéos dans tes addons, puis les présente aux apps comme un vrai serveur
Jellyfin, Emby ou Plex.

## Captures d'écran

<table>
  <tr>
    <td width="50%"><a href=".github/captures/web-accueil.webp"><img src=".github/captures/web-accueil.webp" alt="Client web : accueil"></a><br><sub>Client web : accueil</sub></td>
    <td width="50%"><a href=".github/captures/web-collections.webp"><img src=".github/captures/web-collections.webp" alt="Client web : collections"></a><br><sub>Client web : collections</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/admin-tableau-de-bord.webp"><img src=".github/captures/admin-tableau-de-bord.webp" alt="Administration : tableau de bord"></a><br><sub>Administration : tableau de bord</sub></td>
    <td width="50%"><a href=".github/captures/admin-bibliotheques.webp"><img src=".github/captures/admin-bibliotheques.webp" alt="Administration : bibliothèques"></a><br><sub>Administration : bibliothèques</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/profils.webp"><img src=".github/captures/profils.webp" alt="Profils"></a><br><sub>Profils</sub></td>
    <td width="50%"><a href=".github/captures/profil-preferences.webp"><img src=".github/captures/profil-preferences.webp" alt="Préférences d'un profil"></a><br><sub>Préférences d'un profil</sub></td>
  </tr>
</table>

## Fonctions

- **Un seul compte pour toutes les apps** : reprise, titres vus et favoris suivent d'un appareil à l'autre.
- **Bibliothèques** : 22 bibliothèques prêtes à l'emploi (Streaming, Genres, Sagas, Marvel, Studios, Kids…), et
  les tiennes, à partir de listes TMDB ou des catalogues de tes addons. Chaque profil peut avoir les siennes.
- **Choix de la version** : par qualité ou par release, tes langues préférées d'abord, avec une taille maximum
  par qualité.
- **Lecture** : pistes audio, sous-titres et chapitres, passer l'intro et le générique, conversion vidéo si l'app
  ne lit pas le fichier (carte graphique ou processeur).
- **TV en direct** : comptes Xtream Codes, listes M3U et portails Stalker, avec guide, Replay, enregistrements,
  films et séries.
- **Accueil réglable** : Reprendre, Top 10, tendances, nouveaux épisodes, bannière…
- **Suivi** : Trakt, Simkl et Scrob dans les deux sens, import de l'historique Nuvio.
- **Profils et invitations** : un compte par personne, configuration guidée, applications à télécharger.
- **Administration** : interface web en 5 langues, statistiques, état du serveur, journal et sauvegardes automatiques.

## Installation

Avec Docker (amd64 et arm64) :

```bash
mkdir stremfin && cd stremfin
curl -fsSLO https://raw.githubusercontent.com/Guiro28/stremfin/main/docker-compose.yml
docker compose up -d
```

Ouvre ensuite `http://IP-du-serveur:8096` et crée le compte administrateur. Tout le reste se règle dans
l'interface.

| Port | Usage |
| --- | --- |
| `8096` | Apps Jellyfin et Emby, interface web |
| `32400` | Apps Plex |
| `7359/udp` | Découverte automatique sur le réseau local |

Les données sont dans `./data`. Pour convertir les vidéos avec la carte graphique, suis les commentaires du
[`docker-compose.yml`](docker-compose.yml).

**Mise à jour** :

```bash
docker compose pull && docker compose up -d
```

## Premiers pas

1. **TMDB** : ajoute une clé API gratuite ([themoviedb.org](https://www.themoviedb.org/settings/api)) dans
   *Réglages → Métadonnées*. Elle donne les fiches dans ta langue et remplit les bibliothèques.
2. **Addons** : ajoute l'adresse de tes addons Stremio dans *Addons*, puis choisis les profils qui les utilisent.
3. **Bibliothèques** : choisis celles à afficher dans *Bibliothèques*.
4. **TV en direct** (facultatif) : ajoute ton abonnement dans *TV en direct*.
5. **Profils** : crée un profil par personne, ou envoie un lien d'invitation, dans *Profils*.

### Chemin de la vidéo

Il se choisit pour chaque addon et chaque profil :

| Mode | La vidéo passe par |
| --- | --- |
| Sans proxy | l'app, qui lit directement la source |
| Proxy interne | le serveur, avec son adresse IP |
| Proxy externe | un proxy SOCKS5 ou HTTP, réglé dans *Réglages → Lecture et réseau* |

Les sources débridées fonctionnent directement. Pour les torrents bruts, il faut un serveur de streaming Stremio
(voir le `docker-compose.yml`).

## Connecter les apps

### Jellyfin et Emby

Entre l'adresse du serveur, puis le nom et le mot de passe du profil. Dans les apps Jellyfin, **Quick Connect**
marche aussi : saisis le code affiché sur `http://IP-du-serveur:8096/pin`.

Le client web de Jellyfin est fourni, sur `http://IP-du-serveur:8096/web`.

### Plex

1. Dans *Apps Plex*, active les apps Plex, puis clique sur **Lier à mon compte Plex**.
2. Stremfin apparaît alors parmi les serveurs de ton compte Plex.
3. Pour une autre personne, lie son compte Plex à son profil (onglet *Connexion*).
4. Pour regarder hors de chez toi, ajoute ton adresse publique dans *Adresses en plus*.

Les règles de Plex s'appliquent : un compte par personne, et un Plex Pass ou un Remote Watch Pass pour regarder
hors de chez soi.

## Accès depuis Internet

Place Stremfin derrière un reverse proxy HTTPS, puis renseigne l'URL publique dans *Réglages → Serveur*.
Exemple avec Caddy :

```
stremfin.mondomaine.com {
    reverse_proxy localhost:8096
}
```

## Variables d'environnement

Toutes sont facultatives.

| Variable | Rôle |
| --- | --- |
| `TZ` | Fuseau horaire, par exemple `Europe/Paris` (heures du Replay et des enregistrements) |
| `PORT` | Port HTTP (8096 par défaut) |
| `DATA_DIR` | Dossier des données |
| `LOG_REQUESTS` | `1` pour noter chaque requête des apps dans le journal |

Celles-ci ne servent qu'au premier démarrage, ensuite tout se change dans l'interface :

| Variable | Rôle |
| --- | --- |
| `AUTH_USER` / `AUTH_PASS` | Compte administrateur |
| `TMDB_API_KEY` | Clé API TMDB |
| `SERVER_NAME` | Nom du serveur dans les apps |
| `PLEX_PORT` | Port des apps Plex (32400 par défaut) |
| `UPSTREAM_MODE` / `UPSTREAM_URL` | Proxy externe : `socks` ou `http`, et son adresse |
| `TORRENT_SERVER` | Adresse d'un serveur de streaming Stremio |

## Lancer sans Docker

Il faut Node.js 22.13 ou plus récent, et FFmpeg pour la conversion vidéo.

```bash
npm install
npm start
```

Le client web de Jellyfin n'est inclus que dans l'image Docker. Sinon, indique son dossier avec `WEB_DIR`. Si FFmpeg
n'est pas trouvé, donne le chemin de son programme avec `FFMPEG_PATH`.

## Limites

- Les pistes audio, les sous-titres intégrés et les chapitres ne sont lus que dans les fichiers MKV.
- Passer l'intro ne marche que pour les titres connus de [TheIntroDB](https://theintrodb.org).
- L'app web de Plex ne lit que les vidéos qu'elle accepte sans conversion.

## Crédits

- Thèmes du client web : [Abyss](https://github.com/AumGupta/abyss-jellyfin) (MIT) et
  [ElegantFin](https://github.com/lscambo13/ElegantFin) (GPL-2.0).
- Polices Anton et Montserrat (SIL OFL 1.1).
- Fiches et images : [TMDB](https://www.themoviedb.org). Ce produit utilise l'API TMDB, mais n'est ni approuvé ni
  certifié par TMDB.

Stremfin n'est lié ni à Jellyfin, ni à Emby, ni à Plex, ni à Stremio. Il ne fournit aucun contenu : tu es
responsable des addons et des abonnements que tu ajoutes.
