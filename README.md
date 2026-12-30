<p align="center"><img src="public/admin/icon.svg" width="112" alt="Stremfin"></p>

# Stremfin

<p align="center"><a href="https://discordapp.com/invite/ZhWvKVmTuh">Discord</a> · <a href="https://github.com/Guiro28/stremfin">GitHub</a></p>

Un serveur auto-hébergé **compatible Jellyfin, Emby et Plex** qui sert tes **addons Stremio /
Nuvio** et tes **sources IPTV**. Tu ajoutes tes addons (catalogues, fiches, sources débridées)
dans l'admin. Ensuite, les applications s'y connectent comme à un vrai serveur :

- **Jellyfin** : Android TV, Swiftfin, Findroid, Streamyfin, Infuse, Jellyfin Media Player, web… ;
- **Emby** : Emby pour Android TV, Android, iOS, web… ;
- **Plex** : Plex pour Android, Android TV, iOS, Apple TV, Windows, TV connectées (port 32400).

```
Apps Jellyfin / Emby / Plex  ──►  Stremfin  ──►  addons Stremio (catalog / meta / stream / subtitles)
                                     │       ──►  TMDB, TheIntroDB, sources IPTV (Xtream, M3U, Stalker)
                                     │
                                     └──►  vidéo : selon l'addon, relayée par le serveur (son IP ou un
                                           proxy externe), ou lue en direct par l'app
```

## Fonctions principales

- **Trois familles d'apps** sur les mêmes profils : Jellyfin, Emby et Plex (bibliothèques,
  fiches, recherche, reprise, vus, favoris synchronisés entre tous les appareils).
- **Bibliothèques à groupes, les mêmes dans toutes les apps** : Films, Séries et des bibliothèques
  à thème (« Streaming · Films »…). Un groupe de listes est une rangée dans Plex et une collection
  dans Plex, Emby et Jellyfin. Tout se règle sur une seule page ; images générées ou au choix ;
  organisation par défaut ou par profil ([détails](#bibliothèques-et-accueil)).
- **Fiches TMDB dans ta langue**, catalogues Tendances / Populaires / Mieux notés, sagas,
  similaires ([détails](#tmdb-intégré-recommandé)).
- **Versions** par qualité (4K, 1080p, 720p, SD) ou par release, langues préférées d'abord
  ([détails](#versions--par-qualité-ou-par-release)).
- **Pistes audio, sous-titres intégrés et chapitres** lus dans l'en-tête des MKV, sous-titres des
  addons, **passer l'intro et le générique** (TheIntroDB).
- **Conversion vidéo** avec FFmpeg pour les apps qui ne lisent pas une vidéo telle quelle (client
  web), sur carte graphique si possible ([détails](#conversion-vidéo)).
- **TV en direct (IPTV)** : comptes Xtream Codes, listes M3U et portails Stalker (adresse MAC), guide des programmes, Replay,
  films et séries de la source, enregistrements ; dans les apps Jellyfin, Emby et Plex
  ([détails](#tv-en-direct-iptv--xtream-codes-et-m3u)).
- **Accueils réglables** pour Jellyfin / Emby et pour Plex (Reprendre, Top 10, listes TMDB,
  Parce que tu as regardé…, Nouveaux épisodes…).
- **Suivi** : Trakt, Simkl, Scrob et historique Nuvio, dans les deux sens
  ([détails](#suivi--trakt-simkl-scrob-et-historique-nuvio)).
- **Statistiques** des lectures, par profil ([détails](#statistiques)).
- **Profils et invitations** : un compte par personne, lien d'invitation à usage unique,
  configuration guidée étape par étape, liaison des comptes Plex.
- **Téléchargements** : APK et fichiers proposés aux profils, avec code Downloader et icône
  Android TV.
- **Proxy** : la vidéo et les requêtes d'un addon ou d'une source IPTV peuvent passer par le
  serveur (son IP) ou par un proxy externe SOCKS5 / HTTP.
- **Journal en direct** dans l'admin, avec niveaux (débogage, infos, avertissements, erreurs),
  filtres et secrets masqués.
- **Interface web** en 5 langues (français, anglais, espagnol, allemand, italien), sauvegardes
  quotidiennes, image Docker amd64 et arm64.

## Ce que ça fait

| Dans les apps | Côté Stremio |
| --- | --- |
| Bibliothèques (« Films », « Séries ») | Catalogues de tes addons (activables, renommables, ordonnables) |
| Rangées « Derniers ajouts » de l'accueil | Première page de chaque catalogue |
| Fiche film / série, saisons, épisodes | TMDB intégré, sinon ressource `meta` d'un addon |
| Choix de version à la lecture | Toutes les sources `stream`, langues préférées en premier |
| Sous-titres externes | Ressource `subtitles` (OpenSubtitles…) |
| Recherche, genres | Catalogues avec `search` / `genre` |
| Reprendre, À suivre, Vu, Favoris, J'aime | Stockés par profil, synchronisés entre tous les appareils |
| Connexion | Nom libre + **code du profil** comme mot de passe, ou **Quick Connect** |
| TV en direct, guide, replay, enregistrements | Comptes **Xtream Codes**, listes **M3U** et portails **Stalker** (IPTV) |

### TMDB intégré (recommandé)

Avec une clé API TMDB (gratuite, sur themoviedb.org → Paramètres → API), renseignée dans
l'admin ou via `TMDB_API_KEY` :

- **Fiches dans ta langue** pour tous les identifiants `tt…` et `tmdb:…`, quel que soit
  l'addon d'origine : titre, résumé, accroche, logo, classification (TP, 12, 16…),
  studios, bande-annonce, casting avec photos, et saisons/épisodes traduits.
- **Traduction en arrière-plan** des éléments venant d'addons en anglais.
- **Catalogues intégrés** : Tendances, Populaires, Les mieux notés, Au cinéma / En cours
  de diffusion, filtrables par genre.
- **Sagas** : collections TMDB (Marvel, Dune, Le Seigneur des anneaux…) déduites des films
  populaires : en option (page *Bibliothèques*), des collections de la bibliothèque Films, avec
  les films dans l'ordre.
- **Similaires** sur chaque fiche.

Les addons de sources reçoivent automatiquement l'identifiant qu'ils comprennent (IMDb
`tt…` en priorité, sinon `tmdb:…`).

Option du profil **« Masquer ce qui n'est pas encore sorti en VOD, DVD ou à la TV »** :
un film n'apparaît que si TMDB connaît une sortie numérique, physique ou TV déjà passée
(ou, à défaut, une sortie en salle de plus de 6 mois) ; une série, que si sa diffusion a
commencé ; un épisode, que s'il est déjà diffusé (même si « Afficher les épisodes à venir » est
coché). L'option vaut pour tout le profil, dans les apps Jellyfin, Emby et Plex : bibliothèques
et leurs rangées, collections et sagas, recherche, Similaires, accueil (rangées des
bibliothèques, Top 10, listes TMDB, « Peu de temps ? », bandeau Spotlight du client web) et
filmographie d'un acteur.

### Versions : par qualité ou par release

Deux modes par profil (*Préférences → Versions proposées*) :

- **Par qualité** (par défaut) : chaque film et épisode propose dans l'app (sélecteur
  « Version ») une version par qualité **trouvée par les addons**, parmi 4K, 1080p, 720p et
  SD. S'il n'y a que de la 4K et du 1080p, la fiche ne propose que ces deux-là. Chacune lance
  la meilleure source de cette qualité. Si les addons ne répondent pas dans les 4 s, la fiche
  propose les quatre qualités, et chacune lance à défaut la plus proche disponible.
  Sources sans qualité reconnue : une seule version, « Auto ».
- **Par release** : la fiche liste les **5 meilleures releases de chaque qualité** trouvées
  par les addons (qualité par défaut en tête). Si les addons ne répondent pas dans les 8 s,
  la fiche propose les qualités ; les réponses restent en cache pour la prochaine ouverture.

Les langues préférées du profil passent avant la qualité : une VF en 1080p est préférée à
une VO en 4K. La qualité lancée par défaut (4K, 1080p, 720p ou SD) se règle par profil
dans l'admin.

Quand aucun addon ne fournit la vidéo, le sélecteur de version affiche « 😕 Aucune source
disponible » et « 🔄 Réessaie un peu plus tard » (dans la langue des libellés du serveur) au
lieu des qualités ou des releases. Une recherche de sources sert à la fiche et à la lecture
pendant 2 min (20 s si elle n'a rien trouvé) ; activer ou couper un addon la relance.

Appuyer sur Lecture dans ce cas lance un **clip « aucune source disponible »** au lieu d'une
erreur (*Réglages → Lecture et réseau*, activable). Un clip de 10 s est fourni ; on peut envoyer
sa propre vidéo (MP4, WebM ou MKV, 50 Mo max.) ou en **créer une depuis une image** : le
navigateur fabrique la vidéo (image, message, durée) et l'envoie au serveur, sans ffmpeg. Ce
clip ne compte jamais comme une lecture (statistiques, suivi Trakt / Simkl, titres vus).

### Alkodiques (option)

Désactivée par défaut : les addons restent la base de Stremfin. L'onglet *Alkodiques* de l'admin relie le
serveur au catalogue Alkodiques d'un StreamFusion Reborn, en lecture seule.

- **Priorité** : Alkodiques est utilisé en premier par défaut (*Réglages → Lecture et réseau → Ordre de
  recherche*), pour tous les profils. Les autres sources prennent le relais quand le titre manque, qu'aucune version n'est dans une langue du profil ou qu'un fichier échoue.
- **Fiches** : versions et pistes viennent de la copie locale du catalogue, sans attendre les addons.
- **Lecture** : le lien AllDebrid est demandé au lancement. *Chemin de la vidéo* : automatique (proxy
  externe s'il est réglé, sinon le mode de connexion par défaut), ou choisi à la main. Avec le proxy
  externe, la demande de lien et la vidéo passent toutes les deux par lui.
- **Copie locale** : `data/alko.db`, environ 500 Mo pour 580 000 fichiers, lue en une minute puis mise à
  jour toutes les 10 minutes. Elle ne contient aucun lien et n'est pas dans les sauvegardes.
- **Pistes manquantes** : le catalogue ne connaît pas les pistes de tous ses fichiers. Stremfin les lit une fois,
  puis les garde (voir ci-dessous). En arrière-plan, il complète peu à peu les titres de l'accueil, des
  bibliothèques de films et les prochains épisodes : 30 fichiers par heure au plus, jamais pendant une lecture.
  StreamFusion n'est pas modifié.

### Base des fichiers déjà lus

Ce que Stremfin apprend en ouvrant les fiches sert à tout le serveur, dans `stremfin.db` :

- **Pistes et chapitres** d'un fichier, lus une seule fois, pour tous les profils et même si son lien change. Un
  fichier Alkodiques est reconnu par son titre, son nom et sa taille : une mise à jour du catalogue ne les perd pas.
- **Fichiers trouvés par les addons** : les versions montrées sur une fiche (nom, qualité, taille). À l'ouverture
  suivante, elles s'affichent tout de suite, pendant que l'addon est interrogé pour mettre la liste à jour. Le lien
  de lecture vient toujours de l'addon, au lancement ; si le fichier n'y est plus, une autre version est lue et il
  est oublié.

Aucun lien n'est gardé. Un fichier d'addon n'est proposé qu'aux profils qui ont ce même addon, et seulement s'il a
été revu depuis moins de 30 jours. *Vider le cache* n'efface pas cette base, et les sauvegardes la contiennent.

### Pistes audio et sous-titres

Au lancement, Stremfin lit l'en-tête du fichier (MKV, quelques centaines de Ko, sans le
télécharger) pour annoncer aux apps **toutes ses pistes** : audios (VF, VO, commentaires…) et
**sous-titres intégrés** (SRT, ASS, PGS), avec leur langue et leur nom. L'audio par défaut
suit les langues préférées du profil ; des sous-titres « forcés » dans cette langue sont
activés d'office. Les sous-titres des addons de sous-titres (ex. OpenSubtitles) s'ajoutent à la
liste, langues du profil d'abord. Résultat gardé pour chaque fichier (voir *Base des fichiers déjà lus*) ;
un lien de débrideur pas encore prêt est réessayé.

**Préférences de lecture** (par profil, onglet *Préférences*, ou dans les paramètres des apps
Jellyfin et Emby, qui les enregistrent sur le serveur) : langue de la piste audio, langue des
sous-titres et sous-titres au lancement : *Par défaut* (pistes forcées ou marquées par défaut),
*Intelligent* (sous-titres complets si l'audio est dans une autre langue), *Toujours*,
*Seulement les forcés* ou *Aucun*.

### Chapitres

Les **chapitres du fichier** (MKV) sont lus avec ses pistes, dans le même en-tête, et envoyés aux
apps : Jellyfin (liste des chapitres, Scènes), Emby (avec les marqueurs d'intro et de générique)
et Plex (chapitres de la fiche et du lecteur), avec leurs noms (dans la langue des libellés du
serveur si le fichier la propose), sans images. Ils dépendent du fichier : un film ou un épisode
montre ceux de la dernière version lue (gardés 7 jours), sinon ceux de la version par défaut une
fois son fichier lu. Aucun fichier n'est ouvert exprès pour les chapitres (un lien de débrideur
peut lancer un téléchargement) : dans les apps Jellyfin et Emby, ils apparaissent après une
première lecture ; les apps Plex lisent les pistes dès la fiche, et les voient tout de suite.

### Conversion vidéo

Les apps qui annoncent ce qu'elles savent lire (le client web dans un navigateur, surtout)
reçoivent une version qu'elles ne lisent pas telle quelle **en HLS, avec FFmpeg** : seul le
nécessaire est converti (le son en AAC, l'image en H.264 en 1080p au plus, couleurs corrigées
pour le HDR). À qualité égale, une release que l'app lit telle quelle passe devant. Les apps TV
lisent presque tout sans conversion.

L'encodeur est détecté et vérifié par un essai : NVIDIA (NVENC), Intel (QuickSync, VA-API), AMD
(VA-API, AMF), Apple (VideoToolbox), sinon le processeur. *Réglages → Lecture et réseau →
Conversion vidéo* : mode (son et image, son seulement, désactivée), encodeur, conversions
simultanées, débit maximal, chemin de FFmpeg. L'image Docker inclut FFmpeg et les pilotes Intel
et AMD (voir le compose pour la carte graphique).

Sans Docker, FFmpeg est cherché dans cet ordre : le chemin des réglages, la variable
`FFMPEG_PATH`, le dossier `ffmpeg/bin` de Stremfin (`ffmpeg` et `ffprobe`, à y copier : ce dossier
n'est pas dans le dépôt), puis le PATH.

### Passer l'intro et le générique

Les timestamps viennent de [TheIntroDB](https://theintrodb.org) (base communautaire,
sans clé) et sont exposés comme *media segments* Jellyfin : les apps compatibles (web,
Android TV récentes…) affichent « Passer le générique » et, à la fin d'un épisode,
« Épisode suivant ». Les apps Emby les reçoivent comme chapitres (IntroStart / IntroEnd /
CreditsStart), les apps Plex comme marqueurs d'intro et de générique (fiche et file de
lecture) : elles affichent « Passer l'intro » et « Passer le générique », ou passent tout
seules selon leur propre réglage (Paramètres → Lecture). Désactivable dans les réglages du
serveur (*Métadonnées*).

Pour aller vite, tout est mis en cache (SQLite + mémoire) : un écran déjà vu s'affiche sans
attendre les addons, et les sources sont cherchées **dès l'ouverture de la fiche**. Quand
on appuie sur Lecture, elles sont déjà là.

**Torrents** : les apps Jellyfin ne lisent que du HTTP. Les sources débridées (Torbox,
Real-Debrid… via Torrentio, Comet, MediaFusion, Lumio…) marchent directement. Pour les
torrents bruts, ajoute un serveur de streaming Stremio (`TORRENT_SERVER`, voir le compose).

## Lancer en local

```bash
npm install
npm start
```

- API Jellyfin : `http://localhost:8096` (port par défaut de Jellyfin)
- Connexion Stremfin (admin et utilisateurs) : `http://localhost:8096/`
- Client web Jellyfin : `http://localhost:8096/web`
- Quick Connect : `http://localhost:8096/pin`

Au premier lancement, ouvre la racine du serveur dans un navigateur : l'interface demande
de créer le compte administrateur. Un profil « Moi » est créé, sans addon : les fiches, les
catalogues et la traduction viennent de l'intégration TMDB (clé dans les *Réglages*), et les
addons que tu ajoutes servent surtout aux sources.

## Déployer (Docker)

Le [`docker-compose.yml`](docker-compose.yml) démarre Stremfin (et, en option, un serveur de
streaming Stremio pour les torrents).

```bash
mkdir stremfin && cd stremfin
curl -fsSLO https://raw.githubusercontent.com/Guiro28/stremfin/main/docker-compose.yml
docker compose up -d
```

Puis ouvre `http://IP-du-serveur:8096/` : l'interface demande de créer le compte
administrateur. Tout le reste (clé TMDB, profils, addons, sortie réseau…) se règle dans
l'interface.

- **Image** : `ghcr.io/guiro28/stremfin:latest` (amd64 et arm64), construite par GitHub
  Actions ; chaque version a aussi son étiquette (`0.3.0`, `0.3`). Pour la construire
  toi-même, remplace `image:` par `build: .` dans le compose.
- **Données** : profils, progression, réglages et cache dans `./data`.
- **Ports** : `8096` (Jellyfin, Emby et interface web), `32400` (apps Plex, si activées),
  `7359/udp` (découverte sur le réseau local).
- **Proxy externe** (facultatif) : un proxy SOCKS5 ou HTTP par lequel passent TMDB, les
  catalogues, les addons et les sources IPTV qui le demandent. Il se règle dans *Réglages →
  Lecture et réseau* (bouton **Tester** : IP de sortie, lieu, temps de réponse) ; les variables
  `UPSTREAM_MODE` / `UPSTREAM_URL` du compose ne servent qu'à le fournir dès le 1er démarrage.

L'image embarque le client web officiel de Jellyfin (servi sur `/web`), dont ont besoin
l'app Android « Jellyfin » et Jellyfin Media Player.

Derrière un reverse-proxy HTTPS (recommandé hors du réseau local), renseigne l'**URL
publique** dans l'admin. Exemple Caddy :

```
jelly.mondomaine.com {
    reverse_proxy localhost:8096
}
```

## Interface Stremfin (racine du serveur)

Tout se règle depuis l'interface web, rien n'est à modifier à la main sur le serveur.
L'interface (thème Aurora, sombre ou clair) existe en **français, anglais, espagnol,
allemand et italien** : la langue suit le navigateur et se change en bas de la barre
latérale. Les traductions sont dans `public/admin/i18n/` (le texte français sert de clé).
Une seule page de connexion, à la racine (`https://jelly.mondomaine.com/`) : le compte
administrateur ouvre l'administration, un compte de profil ouvre son espace. Les apps qui
affichent le client web (Jellyfin Media Player, app Android pour téléphone) ouvrent aussi
la racine : elles sont reconnues et envoyées directement sur `/web`.

- **Comptes** : un compte administrateur (créé au premier lancement) et un compte par
  profil (nom d'utilisateur + mot de passe définis par l'admin). Un utilisateur ne
  gère que **son** profil : mot de passe (l'actuel est exigé), avatar,
  préférences, accueil, addons, bibliothèques, appareils, Quick Connect.
- **Sécurité** : mots de passe hachés (scrypt), sessions par cookie `HttpOnly` /
  `SameSite=Strict`, protection CSRF, blocage de 15 min après 10 échecs.
- **Profils** (un onglet par sujet) : *Connexion*, *Préférences* (langues, qualité,
  versions proposées, vus masqués, seulement ce qui est sorti, CSS du client web), *Accueil*, *Addons* (choix dans la bibliothèque,
  activation, ordre, catalogues affichés ou masqués, copie depuis un autre profil ; le mode de
  connexion se règle seulement sur la page *Addons*), *Bibliothèques* (comme la page
  *Bibliothèques*, pour ce profil seulement), *Appareils*.
- **Bibliothèques** (page du menu) : les bibliothèques, leurs groupes et leurs listes
  ([détails](#bibliothèques-et-accueil)), et l'**organisation par défaut**, suivie par tous les profils
  qui ne l'ont pas personnalisée. Un profil la personnalise depuis son espace (onglet
  *Bibliothèques*) ou en changeant l'ordre ou la visibilité dans une app Jellyfin ou Emby :
  il garde alors sa propre organisation, jusqu'au bouton « Revenir à l'organisation par
  défaut » (dans son onglet, ou dans la liste des profils en bas de la page). Le défaut couvre
  les sources de tous les profils ; chacun n'en voit que les siennes. On y règle les
  bibliothèques telles que les voient les apps Jellyfin, Emby et Plex, dans leur ordre
  (glisser-déposer). Pour chacune :
  nom dans les apps, visible ou non, rangée sur l'accueil, image (générée, envoyée ou par
  adresse), sagas pour Films, et ses groupes (ordre, nom, image, masqués ; pour Films et Séries,
  masquer un catalogue le désactive aussi pour la recherche). Les catalogues qui ne
  servent qu'à la recherche s'activent à part.
- **Invitations** (page *Profils*) : lien à usage unique (1, 7 ou 30 jours, révocable), avec
  un profil modèle facultatif, les addons, bibliothèques et sources TV à proposer, et le proxy des
  addons proposés (sans proxy, interne ou externe ; sinon celui des *Réglages*). La personne
  crée elle-même son profil (nom + mot de passe) sur la page `/invite/…`, utilisable dans les
  apps Jellyfin, Emby et Plex, puis suit la configuration guidée. Seule l'empreinte du lien est
  gardée. Les propositions restent valables 7 jours, ou jusqu'à la fin de la configuration.
- **Taille maximum par qualité** : en Go, pour la 4K, le 1080p, le 720p et la SD. L'admin choisit les valeurs
  par défaut (*Réglages › Lecture et réseau*), données à chaque nouveau compte ; l'utilisateur les change
  ensuite librement (*Préférences*). Les fichiers plus lourds ne sont pas proposés ; si tous dépassent, le
  plus petit reste proposé. Un fichier de taille inconnue est toujours proposé.
- **Versions proposées** : par qualité, ou par release (jusqu'à 5 par qualité). Même principe : valeur par défaut
  de l'admin, donnée à chaque nouveau compte, puis libre.
- **Nom et logo de l'interface** (*Réglages › Serveur*) : remplacent ceux de Stremfin dans l'administration,
  l'espace utilisateur, la connexion, les invitations et l'onglet du navigateur. Le nom vu dans les apps
  reste le nom du serveur.
- **Lectures simultanées** : l'admin limite le nombre de lectures d'un profil, toutes apps et toutes
  sources confondues (addons, TV en direct, replays, enregistrements). Valeur par défaut dans *Réglages ›
  Lecture et réseau*, réglage propre dans la fiche du profil (*Connexion*), à sa création ou dans une
  invitation. Un appareil compte pour une lecture ; au-delà, un nouvel appareil est refusé et les lectures
  en cours continuent. Une app fermée sans prévenir libère sa place après 90 s (5 min en pause).
- **Configuration guidée** (nouveau profil, invitation, ou bouton de la fiche d'un profil) :
  identifiants, avatar, langues et lecture, addons, bibliothèques, TV en direct, comptes liés,
  récapitulatif, avec comment se connecter depuis les apps Jellyfin, Emby et Plex, puis les
  applications à télécharger s'il y en a pour ce profil. Un utilisateur choisit parmi ce que l'admin lui propose et ajoute ses propres
  addons, bibliothèques et sources TV ; ses bibliothèques et ses sources sont privées. Il ne voit pas
  l'adresse des addons donnés par l'admin (elle contient souvent un jeton).
- **Téléchargements** (page du menu) : applications et fichiers proposés aux profils. Pour
  chacun : le **fichier** (APK…) envoyé sur le serveur depuis la page, ou un lien, et son
  **code Downloader** (app AFTVnews, à taper sur la TV ; Stremfin affiche l'adresse vers
  laquelle le code renvoie), et son **icône Android TV** (bannière 16:9, 1280 × 720 px comme sur
  le Play Store). Pour tous les profils (y compris ceux créés plus tard) ou pour
  certains, avec une note facultative, dans l'ordre choisi. Chaque profil les retrouve dans
  l'onglet *Téléchargements* de sa page : icône, bouton **Télécharger** et code en grand.
  - Un fichier envoyé (4 Go max., gardé dans `data/downloads/`, hors sauvegardes) se
    télécharge **sans connexion**, pour que l'app Downloader de la TV puisse le récupérer : son
    adresse contient un jeton aléatoire, renouvelé à chaque nouvel envoi. Copie-la depuis la
    liste pour créer le code sur aftv.news.
  - Derrière un reverse-proxy, la taille d'envoi peut être limitée par celui-ci (par exemple
    100 Mo par requête chez Cloudflare en offre gratuite).
- **Addons** : bibliothèque d'addons du serveur, reprise de Nuvio Manager. Chaque addon est
  ajouté une fois (URL du manifest, nom facultatif), avec les profils qui l'utilisent ; on
  l'attribue à un ou plusieurs profils, ou plusieurs addons d'un coup à un profil (dans l'ordre
  choisi par glisser-déposer). Changer son nom ou son URL met à jour tous les profils ; le
  retirer l'enlève aussi des profils. Un addon ajouté depuis l'onglet d'un profil rejoint la
  bibliothèque. **Mode de connexion**, profil par profil (fenêtre ouverte depuis les avatars) :
  - *Sans proxy* : l'app lit la vidéo directement à la source (redirection) ;
  - *Proxy interne* : la vidéo passe par le serveur, avec son IP ;
  - *Proxy externe* : l'addon et la vidéo passent par le proxy externe (*Réglages → Lecture et
    réseau*, SOCKS5 ou HTTP).

  Les sources qui exigent des en-têtes et les torrents (serveur de streaming) passent toujours
  par le serveur. Le mode proposé pour un nouvel addon se règle dans *Lecture et réseau*.
- **Avatar d'un profil** : un clic sur l'avatar ouvre la galerie des avatars Xperience (par
  catégorie, avec recherche, comme dans Nuvio Manager) ; l'avatar choisi est téléchargé par le
  serveur et envoyé aux apps. On peut aussi envoyer sa propre image (3 Mo max.).
- **Réglages** : serveur, lecture et réseau, métadonnées (TMDB, identifiant d'app Trakt),
  client web.
- **Maintenance** : vider le cache, recharger les addons, réindexer TMDB.
- **Journal** (page du menu, *Système*) : ce que fait le serveur, **en direct**, dans une console :
  heure, niveau (débogage, infos, avertissements, erreurs), catégorie (`tmdb`, `plex`, `play`,
  `iptv`…) et message. Filtres par niveau et par catégorie, recherche, pause, téléchargement du
  fichier. Le **niveau du journal** se règle sur la même page (*Infos* par défaut) et vaut aussi
  pour la sortie Docker (`docker logs`) ; en *Débogage*, l'option **Requêtes HTTP** ajoute chaque
  requête des apps. Les jetons, mots de passe, identifiants Xtream et adresses d'addons sont
  masqués avant d'être écrits. Fichier : `data/logs/stremfin.log` (5 Mo, l'ancien gardé en
  `stremfin.1.log`), hors sauvegardes.
- **Sauvegardes** : une archive `.tar.gz` par jour dans `data/backups` (base de données sans
  le cache, réglages, avatars, images des tuiles), à l'heure choisie, gardée 7 jours par
  défaut. On peut aussi sauvegarder à la demande, télécharger, envoyer une archive et
  restaurer : les données actuelles sont mises de côté dans `data/backups`, puis le serveur
  redémarre (sous Docker, `restart: unless-stopped` le relance tout seul ; en local, relance
  `npm start`).

**Thème du client web** (*Réglages → Client web*) : le client web Jellyfin servi par Stremfin
utilise par défaut le thème [Abyss](https://github.com/AumGupta/abyss-jellyfin) (MIT), avec
sa bannière Spotlight en haut de l'accueil. Fichiers et polices sont servis par Stremfin
(`vendor/abyss`), sans appel à Google Fonts, jsDelivr ni GitHub. On peut revenir au thème
d'origine de Jellyfin ou couper Spotlight.

Autre choix : [ElegantFin](https://github.com/lscambo13/ElegantFin) de lscambo13 (GPL-2.0),
thème sombre élégant inspiré de Jellyseerr. Fichier et polices servis par Stremfin
(`vendor/elegantfin`, licence et crédits dans le dossier), sans appel externe. La bannière
Spotlight d'Abyss y est aussi proposée, aux couleurs d'ElegantFin.

Par défaut, Spotlight présente les **films tendance du jour sur TMDB**, même absents des
bibliothèques : logo, image, année, note et résumé. Le bouton « i » ouvre la fiche Stremfin
du film, lisible via les addons. L'autre choix (*Réglages → Client web*), « Mes reprises »,
garde le contenu d'origine d'Abyss.

**Bannière dans les apps Emby** (page *Accueil*, désactivée par défaut), dans le style d'Emby :
films tendance, séries tendance, les deux, reprises du profil ou une bibliothèque au choix.
Stremfin annonce alors Emby 4.10 et décrit lui-même l'accueil, dans l'ordre choisi sur cette page ; coupée, il annonce Emby 4.9 et l'app compose son accueil comme avant.

**App Emby pour téléphone** : même adresse que sur la TV. Les versions proposées par les addons se
choisissent sur la fiche. Les bibliothèques gardent l'ordre des catalogues : la barre A-Z reste absente
et les filtres de l'app (année, âge, genre…) sont vides. La limite de lecture sans Emby Premiere vient de l'app.

**CSS par profil** : le client web Jellyfin servi par Stremfin (`/web`, aussi utilisé par
Jellyfin Media Player et l'app Android pour téléphone) applique le CSS du profil connecté.
Il suit les connexions et changements de profil ; une modification s'applique au prochain
chargement de la page ou au retour sur l'onglet. Les apps natives n'utilisent pas de CSS.

## Bibliothèques et accueil

Une **bibliothèque** contient des **groupes**, et un groupe une ou plusieurs **listes** de films ou
de séries :

| | Apps Plex | Apps Emby et Jellyfin |
|---|---|---|
| Bibliothèque | une section | une bibliothèque |
| Groupe | une rangée de l'onglet *Recommandé*, et une collection | une collection |
| Contenu de la bibliothèque | les titres de tous ses groupes, sans doublons | pareil |

- **Films** et **Séries** : un groupe par catalogue actif du profil (Populaires, Tendances, Les mieux
  notés, catalogues d'addons…), plus les groupes que l'admin y ajoute. L'option **Sagas** ajoute aux
  collections les sagas TMDB, dans l'ordre de sortie.
- **Bibliothèques à thème** (« Streaming · Films », « Streaming · Séries »…) : chacune est de films ou de
  séries, avec ses propres groupes, son image et ses profils.
- **TV en direct** et **Replay** (sources IPTV, apps Jellyfin et Emby) sont aussi dans la liste : on
  peut les masquer, les renommer, les placer dans l'ordre et leur donner une image.
- Apps Jellyfin et Emby : onglet *Collections* des bibliothèques de films, onglet *Réseaux TV* des
  bibliothèques de séries. Rangée « ajouts récents » : les premiers titres de la bibliothèque.

Tout se règle dans la page **Bibliothèques** (les réglages de l'accueil restent dans la page
*Accueil*) :

- **Organisation** : ordre des bibliothèques et des groupes (glisser-déposer), noms dans les apps,
  visible ou masqué, rangée sur l'accueil. Un profil peut avoir la sienne, dans son espace ; l'ordre
  et le masquage choisis dans une app Jellyfin ou Emby (*Paramètres › Accueil*) y sont repris.
- **Profils** : ceux qui ont une bibliothèque à thème se cochent sur sa fiche.
- **Groupes** : créer, modifier les listes, copier ou déplacer vers une autre bibliothèque, supprimer.
- **Images** des bibliothèques et des groupes : générées par Stremfin (mur de jaquettes et nom, logos des chaînes pour *TV en direct* et *Replay*),
  envoyées, ou par adresse.
- **Bibliothèques de Stremfin** : 22 bibliothèques toutes prêtes, de films ou de séries, avec une image
  pour chaque groupe. Elles sont remplies par TMDB, sans addon à
  installer (il faut seulement une clé TMDB). Leurs listes suivent la version de Stremfin tant que
  leur contenu n'est pas modifié ; un bouton permet de revenir à la version d'origine.
  - **Streaming** : 13 plateformes (Netflix, Disney+, Prime Video, HBO Max…), d'après leur
    catalogue aux États-Unis ;
  - **Kids** : films et séries pour enfants, Nickelodeon, Nick Jr, DreamWorks ;
  - **Genres** : 24 genres, du film d'action au K-Drama ;
  - **Sagas** (films) : 58 sagas dans l'ordre de sortie, de Star Wars à Astérix et Obélix ;
  - **Marvel** : l'univers Marvel, 16 sagas (Avengers, Spider-Man, X-Men, Venom…) et Marvel Animation ;
  - **Studios** (films) : 28 studios (Pixar, Ghibli, Marvel, A24, Gaumont…) ;
  - **Chaînes TV** (séries) : 23 chaînes (HBO, AMC, FX, BBC…) ;
  - **Décennies** : des années 1950 aux années 2020 ;
  - **Plateformes françaises** : Canal+, TF1+, M6+, France.tv, Arte, Ciné+ OCS, ADN…, d'après leur
    catalogue en France ;
  - **Tour du monde** : 17 pays ou régions ;
  - **Thèmes** : 26 sujets (histoires vraies, braquages, voyage dans le temps, zombies…) ;
  - **Fêtes** : Noël, Halloween, Nouvel An, Saint-Valentin… ;
  - **Réalisateurs et acteurs** (films) : 18 réalisateurs et 27 acteurs.

Les listes d'un groupe viennent :

- de **TMDB** (clé TMDB nécessaire) : on colle l'**adresse** d'une page de themoviedb.org (liste
  publique, saga, studio, chaîne ou plateforme, mot-clé, genre, personne, *Populaires*, *Les mieux
  notés*, ou une recherche *Découvrir* avec ses filtres), ou un simple **numéro** en précisant ce
  qu'il désigne. D'une liste mélangée, seuls les titres du type de la bibliothèque sont pris ;
- d'un **addon** du serveur : un de ses catalogues de films ou de séries, avec son genre si besoin.
  Une liste dont l'addon n'est plus sur le serveur reste, signalée « introuvable ».

Depuis son espace, un utilisateur ajoute les bibliothèques du serveur ou de Stremfin qu'il veut, crée les
siennes, et modifie, retire ou supprime toutes celles de son profil. Rien ne change pour les autres : la
première fois qu'il touche au contenu d'une bibliothèque commune (groupes, listes, images, ordre des
titres), il en reçoit sa propre version, qui ne suit plus celle du serveur. Un bouton permet d'y revenir.
L'onglet *Bibliothèques* d'une fiche de profil, dans l'admin, fonctionne de la même façon.

Les fichiers `.json` de collections Nuvio / Xperience ne sont plus pris en charge. Les collections déjà
ajoutées par un fichier deviennent des bibliothèques ordinaires (films et séries séparés), modifiables dans la page ; seules
leurs listes Trakt sont retirées. Une sauvegarde automatique est faite avant.

- **Accueil** (page du menu) : l'accueil par défaut des apps Jellyfin et Emby (ordre des
  sections : Mes médias, Continuer à regarder, rangées des bibliothèques, À suivre, TV en
  direct (programmes en cours, avec les boutons Guide et Chaînes), enregistrements en cours ; ou
  « Laisser l'app décider ») et celui des apps Plex (voir plus bas), suivis par tous les
  profils qui ne les ont pas personnalisés. Un profil personnalise le sien depuis son espace
  (onglet *Accueil*) ; pour Jellyfin et Emby, réorganiser l'accueil dans l'app le
  personnalise aussi. Les rangées des bibliothèques suivent l'ordre des bibliothèques, et
  chacune s'active dans la page *Bibliothèques*.
- **Ouverture rapide** : les bibliothèques et leurs groupes sont préparés en
  arrière-plan (300 premiers titres, une minute après le démarrage puis toutes les 2 h) et
  s'ouvrent en quelques dizaines de millisecondes. Les pages se chargent par lots en
  parallèle et la suite d'une grille se prépare pendant qu'on la parcourt.
- **Tri dans les apps Emby** : elles demandent toujours un tri par nom ; par défaut,
  Stremfin garde l'ordre du catalogue (populaires, tendances…), réglable dans
  *Réglages → Serveur*. Les autres tris choisis dans l'app (date, note) sont respectés.

## Suivi : Trakt, Simkl, Scrob et historique Nuvio

Onglet **Source de suivi** de chaque profil (aussi dans l'espace de l'utilisateur), une carte par
service avec son logo, comme dans Nuvio Manager :

- **Trakt** et **Simkl** : association par code, à saisir sur trakt.tv / simkl.com. Il faut
  d'abord une application de chaque service, créée une fois par l'administrateur
  (*Réglages → Suivi*) :
  - Trakt : adresse de redirection `urn:ietf:wg:oauth:2.0:oob`, Client ID et Client Secret ;
  - Simkl : application **AUTH V2** (OAuth 2.0) de type *TV, devices & command line*, Client ID
    seul. Le jeton de chaque profil (7 jours) est renouvelé tout seul, et l'autorisation est
    révoquée chez Simkl quand on dissocie le compte.
  - *Importer* : l'historique (tout la première fois, puis ce qui est nouveau, toutes les 6 h
    ou avec *Importer maintenant*) marque les titres vus, et les lectures mises en pause
    (`/sync/playback`, entre 5 et 90 %) arrivent dans « Continuer de regarder ».
  - *Envoyer* : la lecture en cours part vers Trakt (début, pause, fin ; Trakt marque vu
    au-delà de 80 %), les titres vus / « pas vus » vers Trakt et Simkl. Ce qui vient d'un
    import n'est jamais renvoyé.
- **Scrob** ([ellite/scrob](https://github.com/ellite/scrob), suivi auto-hébergé) : l'adresse du
  serveur se règle dans *Réglages → Suivi*, puis chaque profil associe son compte par code, à
  valider sur la page `/link` du serveur Scrob (comme son extension Kodi). Scrob garde chaque
  visionnage avec sa date : l'import reprend aussi les films et épisodes vus plusieurs fois,
  et ses lectures en cours (*Continue watching*) arrivent dans « Continuer de regarder ».
  L'envoi passe les lectures en direct (début, pause, reprise, fin ; Scrob marque vu à 90 %) et
  les titres vus ; un « pas vu » n'est envoyé que pour les films. Pour retirer l'accès côté
  Scrob, supprime l'appareil dans *Connections → Connected Apps*. Si Scrob envoie lui-même vers
  Trakt ou Simkl, coupe l'envoi direct de Stremfin vers ces services pour éviter les doublons.
  - L'interface web de Scrob ne relaie, pour un appareil, que les routes de son extension Kodi
    (lectures en direct). Stremfin ajoute un en-tête `X-Api-Key` pour atteindre aussi
    l'historique et les « vu / pas vu » ; c'est le serveur Scrob qui vérifie le jeton. Si une
    version de Scrob refusait un jour cet en-tête, l'import l'indiquerait ; les lectures en
    direct continueraient.
- **Nuvio** : chaque profil associe **son propre compte Nuvio** (code, comme une TV, en
  lecture seule) et choisit le profil Nuvio dont il récupère l'historique : titres vus et
  lectures en cours (reprises entre 5 et 90 %).

Un titre vu ailleurs n'écrase jamais une lecture plus récente ici. Un même titre peut exister
en version IMDb (addons) et TMDB (catalogues TMDB) : les deux sont marqués, et il n'apparaît
qu'une fois dans « Reprendre » et « À suivre ». Les jetons restent dans `data/config.json`.

## Statistiques

Page **Statistiques** (reprise de celle de Nuvio Manager), pour l'administrateur (tous les
profils, ou ceux choisis) et pour chaque utilisateur (son profil) :

- **En ce moment** : lectures en cours (profil, titre, app et appareil, release, progression).
  TV en direct, replays et enregistrements compris (chaîne et programme), sans entrer dans l'historique.
- Chiffres de la période (30 / 90 jours, 1 an, tout, ou un nombre de jours) : lectures,
  titres uniques, temps suivi.
- **Activité quotidienne** (films / séries) : un clic sur un jour ouvre ce qui a été regardé,
  par profil.
- Classements : séries et films les plus regardés et les plus populaires, apps et services,
  profils les plus actifs ; fiches détaillées (TMDB) et derniers visionnages.

Sources : les lectures faites dans les apps (début, fin, temps réellement regardé, release,
app et appareil) et les historiques importés (Trakt, Simkl, Nuvio). Une même lecture envoyée
à Trakt puis réimportée n'est comptée qu'une fois.

## TV en direct (IPTV : Xtream Codes et M3U)

Page **TV en direct** de l'interface (admin), et onglet **TV en direct** de chaque profil.

- **Sources** : un compte Xtream Codes (serveur, identifiant, mot de passe), une liste M3U
  (adresse) ou un portail Stalker / Ministra (adresse du portail et adresse MAC), avec un user agent si le fournisseur l'exige. L'ajout se fait en deux étapes : le
  compte est vérifié, puis on choisit ce qu'on importe (chaînes, films, séries) et les groupes.
- **Portail Stalker** : Stremfin se présente comme une box MAG et trouve seul l'adresse de l'API à
  partir de celle du fournisseur (souvent terminée par `/c/`). Chaînes, groupes, direct,
  enregistrements, guide, replay, films et séries.
  - Options avancées : numéro de série, Device ID, identifiant et mot de passe, si le portail les
    demande. Une adresse MAC déjà utilisée dans une box ou une autre app garde souvent les siens en
    mémoire : il faut alors recopier les mêmes.
  - Une seule lecture à la fois par défaut (réglable). Une même adresse MAC ne doit pas servir en
    même temps dans une autre box : le portail déconnecte la première.
  - Ses liens ne valent que quelques secondes : Stremfin en demande un à chaque lecture et relaie le
    flux.
  - « Lu à la source » (à choisir par profil) : Stremfin donne un lien neuf à l'app, qui lit la
    chaîne elle-même. Il ne voit alors plus la lecture : il ne peut ni empêcher une deuxième lecture
    sur la même adresse MAC, ni relancer une chaîne coupée. Certains portails refusent leurs liens à
    une autre IP que celle de Stremfin (serveur chez un hébergeur, app chez toi). Le client web, les
    chaînes MPEG-TS dans Plex, les flux reconditionnés, le replay et les enregistrements passent
    toujours par Stremfin.
  - Guide : celui du portail s'il en donne un, sinon un guide XMLTV ajouté à la main.
- **Abonnements de secours** (Stalker et Xtream) : dans le résumé de la source, colle les adresses MAC, ou les
  identifiants et mots de passe, un abonnement par ligne. Chacun est vérifié et comparé à la liste de chaînes du
  principal. À chaque lecture, Stremfin prend le premier abonnement libre dans l'ordre choisi ; deux personnes sur la
  même chaîne partagent une seule connexion. Une première coupure relance la chaîne, une deuxième en 5 minutes passe à
  l'abonnement suivant et met l'autre de côté 10 minutes. « Lu à la source » n'est pas disponible avec des secours, et
  les films et séries Xtream passent par l'abonnement principal.
- **Qui les utilise** : une source ajoutée par l'admin est attribuée aux profils (cases à
  cocher) ; un utilisateur peut ajouter ses propres sources depuis son espace : elles sont
  **privées** (seul son profil les utilise, l'admin les voit sans pouvoir les donner à
  d'autres). Seul l'admin peut ajouter une adresse du réseau local.
- **Lecture**, par profil et par source, comme les addons : via le serveur (son IP), via le
  proxy externe, ou lue à la source par l'app (identifiants visibles par l'app). Le
  client web reçoit toujours du HLS : la liste du fournisseur relayée, ou fabriquée par FFmpeg
  (son converti en AAC, image désentrelacée si besoin).
- **Requêtes du serveur vers le fournisseur** (réglage de la source) : par l'IP du serveur ou par
  le proxy externe. Il vaut pour tout ce que le serveur lit lui-même chez le fournisseur : listes,
  guides, fiches, et flux relayés ou convertis (client web, FFmpeg, analyse des pistes, Replay,
  enregistrements). Pour un fournisseur qui refuse l'IP du serveur : proxy externe ici, et les
  apps en « lu à la source » continuent de lire le flux elles-mêmes, sans proxy.
- **Une connexion par chaîne** chez le fournisseur, partagée entre les apps, l'analyse et les
  enregistrements. La limite de connexions d'un compte Xtream est respectée : on ferme une
  chaîne que plus personne ne regarde, puis la plus ancienne du même profil, sinon refus.
- **Groupes et chaînes** : renommer, réordonner, activer ou masquer ; chaînes : nom, logo,
  numéro, groupe, identifiant du guide, actions en lot (sélection ou mot-clé), et **Édition
  rapide** : numéro, nom et guide (tvg-id) modifiés directement dans la liste ; dans la case
  du guide, taper le nom de la chaîne affiche les correspondances de tous les guides (logo,
  identifiant, guide, programme en cours) : un clic associe la chaîne. Ces modifications
  restent quand la liste est téléchargée à nouveau (toutes les 12 h par défaut). Les groupes
  sont rangés en trois onglets, **Chaînes TV**, **Films** et **Séries** (à l'ajout et sur la
  page de la source) : une catégorie de films ou de séries désactivée n'apparaît nulle part.
- **Chaînes regroupées** (option de la source, carte *Organisation des chaînes* du Résumé) : les
  qualités d'une même chaîne (`|FR| TF1 4K`, `FHD`, `HDR`, `HD`, `SD`, `H.265`) n'en font qu'une,
  **TF1**, avec un nom nettoyé (sans préfixe pays ni qualité). Elle démarre dans la qualité choisie
  (**FHD d'abord** ou **toujours la meilleure**) et passe d'elle-même à la suivante si le flux ne
  vient pas (7 s par qualité) ou se coupe en cours de lecture (coupure, fin du flux, 8 s sans
  image), sans couper l'app. Une qualité en panne est essayée en dernier pendant 10 min. La limite
  de connexions du compte est respectée : un essai raté est fermé avant le suivant.
  - Règle automatique : seules les chaînes qui portent une qualité sont réunies, et seulement dans
    le même pays (`|BE| TF1 HD` et `|MQ| TF1 HD` restent à part, avec le pays entre parenthèses) ;
    `TF1+1`, `TF1 SERIES FILMS` ou `MCM TOP` restent distinctes de `TF1` et `MCM` ; les chaînes
    24/24 sans qualité (films, séries) restent seules ; les séparateurs (`▬▬ FRANCE ▬▬`) sont
    retirés.
  - Ce mode a **ses propres groupes et réglages** (pages *Groupes* et *Chaînes* de la source) :
    groupes tirés de ceux du fournisseur sans pays ni qualité (`FR| FRANCE FHD HD` et
    `FR| FRANCE HEVC SD` donnent `FRANCE`), chaînes activées, renommées, déplacées, réordonnées ;
    pour chacune, ses qualités : ordre, qualité jamais utilisée, **Séparer**. **Associer** réunit
    des chaînes que le fournisseur nomme différemment (`NAT GEO WILD` / `NATIONAL GEO WILD`), et
    des **suggestions** sont proposées. La liste du fournisseur reste enregistrée : on y revient
    sans rien perdre. Favoris, enregistrements programmés et replay suivent la chaîne regroupée.
  - En « lu à la source », la première qualité qui répond est choisie au lancement ; Stremfin ne
    voit pas le flux ensuite et ne peut pas changer de qualité en cours de lecture. Une image
    figée ou une boucle « chaîne indisponible » envoyées par le fournisseur ne se détectent pas.
- **Groupes dans les apps Emby** : dans la TV en direct, l'onglet **Tags** liste les groupes de
  chaînes actifs (dans leur ordre) et ouvre leurs chaînes. Chaque groupe peut avoir son image
  (bouton **Image** de la page Groupes : fichier envoyé ou adresse d'une image).
- **Guide des programmes** (XMLTV, `.xml` ou `.xml.gz`) : celui du fournisseur (xmltv.php,
  url-tvg) et des guides ajoutés à la main. Les guides se classent par priorité (glisser dans
  l'onglet Guides) : chaque chaîne prend ses programmes dans le premier guide qui la connaît et en
  a pour elle, les suivants servent de secours (par exemple xmltvfr.fr par défaut, le guide du
  fournisseur pour le reste). Association automatique par tvg-id puis par nom, ou
  à la main avec une recherche dans les guides. Programme en cours, grille du guide, « En ce
  moment » dans les apps.
- **Apps Emby (Android TV…)** : la TV en direct y est toujours lue en HLS. Stremfin donne la
  version HLS de la chaîne chez le fournisseur (`.m3u8`, si le compte Xtream l'autorise), sans
  FFmpeg ; sinon FFmpeg reconditionne le flux en HLS sans rien convertir (permis même quand la
  conversion est désactivée), et ne convertit le son ou l'image que si la conversion le permet.
- **Replay** : vue « Replay » avec un dossier par chaîne à archive (Xtream timeshift, M3U
  `catchup` default / append / shift / flussonic, archive d'un portail Stalker), programmes passés lus depuis l'archive.
- **Films et séries** : bibliothèques de la source (option), fiches TMDB quand le fournisseur
  donne l'id TMDB. Et, même sans bibliothèque, **source de recherche** (option de l'abonnement, activée
  par défaut) : ses films et épisodes sont proposés comme versions sur les fiches, à côté d'Alkodiques et des addons.
- **Films et séries d'un portail Stalker** : lus page par page en arrière-plan (environ une page par seconde, donc
  plus d'une demi-heure pour 25 000 titres), puis les nouveautés seulement, et tout le catalogue une fois par semaine.
- **Ordre de recherche** (Réglages › Lecture et réseau) : Alkodiques, addons et IPTV, à glisser. La langue du
  profil et la qualité choisie passent avant. Si le fichier IPTV est refusé ou si l'abonnement n'a plus de
  connexion libre, une version d'une autre origine est lue à la place.
- **Enregistrements** : droit à donner à chaque utilisateur (sa fiche › *Connexion*), puis bouton Enregistrer du
  guide des apps (une émission ou une série ; les apps Emby peuvent demander Emby Premiere),
  marges réglables, fichiers `.ts` dans `data/recordings` (page **Enregistrements**). Ils ne
  sont pas dans les sauvegardes. Supprimer un enregistrement dans l'admin, un par un ou avec *Tout
  supprimer*, efface aussi son fichier ; une programmation annulée disparaît de la liste.

## Se connecter depuis une app Jellyfin

1. Adresse du serveur (affichée dans l'admin).
2. Nom d'utilisateur + mot de passe du profil.
3. Ou **Quick Connect** : l'app affiche un code à 6 chiffres, à saisir sur
   `https://ton-domaine/pin` (connexion avec ses identifiants Stremfin) ou dans l'admin.

Sur le réseau local, les apps trouvent aussi le serveur toutes seules (découverte UDP 7359).

## Se connecter depuis une app Plex

Les apps Plex (Android, Android TV, iOS, Apple TV, Windows, TV connectées) voient Stremfin
comme un serveur Plex : bibliothèques, fiches, accueil, recherche, choix de la version,
pistes audio et sous-titres, reprise, passer l'intro.

Bibliothèques dans les apps Plex (les mêmes que dans Jellyfin et Emby, voir
*Bibliothèques*) :

- onglet *Recommandé* : une rangée par groupe de la bibliothèque ; « Tout voir » ouvre la collection de la rangée. « Reprendre »
  reste sur l'accueil ;
- onglet *Bibliothèque* : tous les titres des groupes réunis ;
- onglet *Collections* : les groupes de la bibliothèque, et les sagas si l'option est active ; la fiche d'un
  film montre sa saga.

Accueil des apps Plex : une liste de rangées réglable, sur le modèle d'Ether. L'accueil par
défaut se règle dans Admin › **Accueil** ; chaque profil peut avoir le sien (onglet
*Accueil* de son espace, bouton « Revenir à l'accueil par défaut »). Rangées possibles :

- **Reprendre** (en grand ou normale) : reprises et épisodes à suivre ;
- **Top 10** du jour ou de la semaine (films, séries ou les deux), avec des **jaquettes
  numérotées** comme sur Ether : grand chiffre du classement à gauche, jaquette à droite, sur un
  fond flou (seulement dans la rangée, la fiche garde la jaquette normale ; images faites une
  fois puis gardées dans `data/cache/top10`, police Anton sous licence SIL OFL 1.1, voir
  `assets/fonts/Anton-OFL.txt`) ;
- **listes TMDB** (tendances de la semaine, populaires, les mieux notés, à l'affiche) ;
- **Les plus regardés sur Stremfin** (7 ou 30 jours, tous profils) ;
- **Parce que tu as regardé…** (1 à 3 rangées) : titres similaires (TMDB) aux derniers
  titres terminés, sans ceux déjà vus ;
- **Peu de temps ?** : films populaires de moins de 100 min ;
- **Nouveaux épisodes** : épisodes sortis cette semaine des séries en cours ;
- une **rangée d'une bibliothèque** (Netflix, Action, Populaires…) ;
- **Bibliothèques** : une rangée par bibliothèque (celles dont « Accueil » est actif).

**Bandes-annonces** : un bouton sur les fiches des films et des séries, dans cet ordre :

1. **Plex**, seulement si plex.tv donne cette fonction au compte relié (Plex Pass) ;
2. **YouTube**, lu par [yt-dlp](https://github.com/yt-dlp/yt-dlp). Désactivé par défaut, et yt-dlp n'est pas fourni :
   Admin › *Apps Plex* › *Bandes-annonces* › **Installer** prend la version officielle sur GitHub et contrôle son
   empreinte (fichier dans `data/tools`). YouTube n'autorise que son propre lecteur et bloque souvent les serveurs
   loués : à toi de choisir. S'il ne marche plus, commence par **Mettre à jour**. La mise à jour peut aussi
   se faire toute seule (une vérification par jour, désactivée au départ).

Chaque source s'active ou se coupe dans la même carte, où se trouvent aussi la taille du cache, la place
utilisée et le bouton **Vider le cache**.

La version doublée dans la langue des fiches passe avant la version sous-titrée. Si TMDB n'en a pas, yt-dlp en
cherche une sur YouTube (titre et année doivent correspondre), sinon la vidéo de TMDB est lue telle quelle.

La vidéo (1080p au plus, 360p sans FFmpeg) est téléchargée au lancement, puis gardée dans `data/cache/trailers` (taille au
choix, 512 Mo au départ). Son adresse est cherchée dès que la fiche reste ouverte plus d'une seconde, pour un départ plus rapide. Jellyfin et Emby reçoivent toujours le lien YouTube, que leurs apps ouvrent elles-mêmes.

**TV en direct** dans les apps Plex : si le profil a des sources IPTV, Stremfin annonce le
guide comme un serveur Plex avec un DVR (onglets *En ce moment* et *Guide*, plus *DVR Schedule* si le
profil peut enregistrer) :
- les chaînes du profil, avec leur numéro et leur logo ; les **groupes** de chaînes servent
  de filtres du guide ;
- le guide des programmes (sources EPG, dans l'ordre de priorité) ; une chaîne sans guide
  montre des blocs de 2 h à son nom, pour pouvoir quand même la lancer ;
- la lecture passe par le HLS du fournisseur (relayé, ou lu à la source selon le mode de la
  source), sinon par FFmpeg en copie, comme pour les apps Emby ;
- les apps Plex (surtout l'interface TV d'Android) exigent un serveur capable de conversion
  pour lancer une chaîne : avec FFmpeg présent, Stremfin l'annonce dès que le profil a la TV
  en direct, même si la conversion est désactivée (les chaînes ne sont que reconditionnées,
  les films restent servis tels quels).
- Stremfin ne fait pas croire à Plex que ton compte a le Plex Pass : les fonctions du compte
  restent celles que donne plex.tv, et c'est l'app qui décide d'afficher ou non la TV en
  direct.

**Enregistrer** depuis les apps Plex, si l'admin a donné ce droit au profil (sa fiche › *Connexion*) :
- bouton Enregistrer d'un programme du guide : ce film, cette émission, ou toute la série (toutes les
  diffusions ou les nouvelles seulement, nombre à garder), avec ses marges ;
- une icône marque les programmes prévus dans le guide ; l'onglet *DVR Schedule* les liste et les annule ;
- deux bibliothèques, *Films enregistrés* et *Séries enregistrées*, propres à chaque profil : Plex range un
  enregistrement selon son type. La reprise est commune avec les apps Emby et Jellyfin ;
- **Supprimer** un enregistrement (son fichier aussi) depuis ces bibliothèques, avec le compte propriétaire du
  serveur. Plex affiche alors *Supprimer* sur tous les titres : Stremfin le refuse pour les autres ;
- un abonnement IPTV limité à une connexion ne peut pas enregistrer une chaîne pendant qu'une autre est regardée.

Chaque rangée peut être renommée ou masquée ; « Tout voir » ouvre la liste complète. Une
rangée vide n'apparaît pas. L'accueil de départ : Reprendre, Top 10 du jour, Tendances de
la semaine, Parce que tu as regardé… (2 rangées), Peu de temps ?, Nouveaux épisodes,
Bibliothèques.

1. Admin › **Apps Plex** : active-les. Le serveur Plex écoute sur un port à part
   (32400 par défaut ; en Docker, publie `32400:32400`).
2. **Lier à mon compte Plex** : valide le code sur la page plex.tv qui s'ouvre. Stremfin
   apparaît alors dans tes apps Plex, connecté à ton compte.
3. Pour d'autres personnes, chacune avec son compte Plex et son profil Stremfin :
   - **Lier un compte Plex** (onglet Connexion du profil, côté admin ou dans l'espace
     utilisateur) : la personne valide le code sur plex.tv avec son propre compte. Stremfin
     l'invite dans ton foyer Plex, accepte l'invitation pour elle et associe son compte au
     profil. Son jeton Plex sert une seule fois et n'est jamais enregistré.
   - **Lien d'invitation** (page *Profils* › Invitations) : la personne crée son profil, puis
     lie son compte Plex à l'étape *Comptes liés* de sa configuration.
   - Ton propre compte regarde avec le premier profil, ou celui où tu l'associes
     (« Associer mon compte Plex »).
   - Délier un compte ne le retire de ton foyer Plex que si tu coches la case.
   - Le foyer Plex compte 15 membres au plus, et ses membres voient tous tes serveurs Plex :
     limite leur accès aux autres serveurs dans Plex si besoin.
4. Hors de chez toi : ajoute ton adresse publique (reverse proxy ou IP + port) dans
   « Adresses en plus ».

Règles de Plex, que Stremfin ne contourne pas :

- chaque spectateur a besoin d'un compte Plex (gratuit) ;
- chez soi (même réseau), la lecture est gratuite ; hors de chez soi, Plex demande un
  Plex Pass sur le compte du propriétaire, ou un Remote Watch Pass pour le spectateur.

Limites : pas d'enregistrement depuis les apps Plex ; l'app web Plex (app.plex.tv) ne lit que
les vidéos lisibles telles quelles (pas de DASH).

## Variables d'environnement

Elles ne servent qu'au **premier démarrage** (valeurs initiales) ; ensuite tout se modifie
dans l'admin. Seuls `PORT`, `DATA_DIR` et `TZ` restent des réglages de déploiement.

| Variable | Rôle |
| --- | --- |
| `PORT` | Port HTTP (défaut 8096) |
| `PLEX_PORT` | Port des apps Plex au premier démarrage (défaut 32400, modifiable dans l'admin) |
| `DATA_DIR` | Dossier des données (défaut `./data`) |
| `TZ` | Fuseau horaire en Docker, par exemple `Europe/Paris` (heures du Replay et des enregistrements) |
| `AUTH_USER` / `AUTH_PASS` | Compte admin initial (sinon créé depuis l'interface au premier accès) |
| `UPSTREAM_MODE` / `UPSTREAM_URL` | Proxy externe initial : `direct` (aucun), `socks` (SOCKS5) ou `http` |
| `TORRENT_SERVER` | URL d'un serveur de streaming Stremio pour les torrents |
| `SERVER_NAME` | Nom affiché dans les apps (modifiable dans l'admin) |
| `TMDB_API_KEY` | Clé API TMDB v3 (modifiable dans l'admin) |
| `WEB_DIR` | Dossier du client web Jellyfin (fourni dans l'image Docker) |
| `LOG_REQUESTS` | `1` : journal de chaque requête (méthode, adresse, statut, durée, app), jetons masqués, quel que soit le réglage de la page *Journal*. Pour diagnostiquer une app |

## Limites actuelles

- La conversion vidéo ne sert qu'aux apps qui annoncent ce qu'elles lisent (client web
  surtout) ; les apps TV reçoivent le fichier tel quel, et le lisent presque toujours.
- La résolution et le HDR sont déduits du nom de la source ; les pistes audio, les sous-titres
  intégrés et les chapitres ne sont lus que dans les MKV.
- Chapitres sans images, connus après une première lecture dans les apps Jellyfin et Emby.
- Saut d'intro : seulement pour les épisodes et films présents dans TheIntroDB.
- Les sagas se limitent à celles des films populaires et les mieux notés du moment.
- Pas d'enregistrement de la TV en direct depuis les apps Plex.
