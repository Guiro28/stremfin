# Journal des versions

Numérotation [SemVer](https://semver.org/lang/fr/) : `MAJEUR.MINEUR.CORRECTIF`. Chaque version a son
tag `vX.Y.Z` ; l'image Docker est alors publiée avec les étiquettes `X.Y.Z` et `X.Y`.

## 0.5.3 — 2027-01-01

### Ajouts
- **Types d'addons** : chaque addon indique ce qu'il fournit (streaming, catalogues, sous-titres),
  chaque type avec sa couleur, et une légende les explique.

### Modifications
- **Choix de l'avatar** : la galerie s'ouvre sur *Toutes les catégories*.
- **Lien d'invitation expiré** : un bouton *Retour à l'accueil*, et un retour automatique au bout de
  10 secondes, avec un décompte.

## 0.5.2 — 2027-01-01

### Ajouts
- **Icône d'une source TV** : un clic sur l'icône d'un abonnement IPTV permet d'envoyer une image ou de donner son adresse.
- **Voyant des addons** : vert *En ligne* ou rouge *Hors ligne* avec la cause, sur la page *Addons* et dans l'onglet *Addons* d'un
  profil.
- **Origine des addons et des sources TV** : dans un profil et dans la configuration guidée, ceux proposés par le serveur sont en
  violet, avec son nom, et ceux ajoutés par l'utilisateur en turquoise.

### Modifications
- **TV en direct** : la page a la même présentation que celle des addons. Un clic sur les avatars d'une source change le
  mode de lecture de chaque profil ou le retire.
- **Profil et configuration guidée** : *TV en direct* vient juste après *Addons*, avant *Bibliothèques*.

### Corrections
- **Page d'une source TV** : sur téléphone, elle ne dépasse plus de l'écran.

## 0.5.1 — 2027-01-01

### Modifications
- **Configuration guidée** : la carte *Compte Plex* de l'étape *Comptes liés* a son logo, comme les sources de suivi.

### Corrections
- **Configuration guidée** : sur téléphone, à l'étape de l'avatar, le texte n'est plus écrasé quand le profil n'a pas
  encore d'avatar.
- **Mises à jour derrière un proxy** : les nouveautés de l'interface s'affichent tout de suite, même si le proxy garde les
  fichiers en mémoire (*Cache Assets* de Nginx Proxy Manager).

### Sécurité
- **Connexions en direct des apps (WebSocket)** : une adresse mal formée, un message invalide ou une app qui raccroche ne
  ferme plus que sa propre connexion, jamais le serveur. Messages limités à 64 Ko, connexions muettes fermées, profil
  désactivé refusé. Bibliothèque `ws` en 8.23.4.

## 0.5.0 — 2026-12-31

### Ajouts
- **Marvel** dans les bibliothèques de Stremfin, en films (18 groupes) et en séries (2 groupes), avec une image par groupe.
- **Bibliothèques d'un profil** : chaque utilisateur ajoute, modifie, retire ou supprime ses bibliothèques et leurs
  groupes depuis son espace, y compris les groupes de *Films* et de *Séries*, sans rien changer aux autres. Le bouton
  *Ajouter une bibliothèque* propose celles du serveur et celles de Stremfin. Dès qu'il change le contenu d'une
  bibliothèque commune, il reçoit sa propre version (noms, ordre et images gardés) ; un bouton revient à celle du serveur.
- **Tableau de bord** : processeur, mémoire et espace disque du serveur, mis à jour en direct, et version installée avec
  l'annonce d'une nouvelle version. Une carte *TV en direct et addons* donne l'état de chaque abonnement (lectures,
  expiration), les prochains enregistrements et les addons en panne, avec la cause. Alkodiques a sa ligne dans *État*.
  La carte *À surveiller* n'apparaît qu'en cas de souci : abonnement expiré ou bientôt, addon en panne, enregistrement
  raté, disque presque plein, sauvegarde trop vieille, erreurs dans le journal.
- **Bibliothèques** : chaque groupe fait de listes TMDB a son menu *Ordre des titres* : listes mélangées (comme avant),
  populaires, nouveautés, mieux notés, plus anciens ou de A à Z. Les listes d'un addon gardent leur ordre.
  Un menu en tête de la bibliothèque donne le même ordre à tous ses groupes (*Personnalisé* s'ils diffèrent).
- **Droit d'enregistrer la TV en direct**, donné par l'admin à chaque utilisateur (sa fiche › *Connexion*), désactivé
  par défaut. Sans lui, rien ne se programme et les enregistrements déjà programmés ne partent pas.
  Dans l'app Emby, l'onglet *Planning* affiche l'image des émissions et ouvre leur fiche.
- **Enregistrement des séries** : les réglages choisis dans l'app sont gardés et appliqués (marges, nouveaux épisodes
  seulement, jours, horaire, chaînes, nombre à garder, durée maximale, épisodes déjà enregistrés). Une série ne se
  programme plus deux fois, et un épisode annulé à la main ne revient plus.
- **Enregistrer depuis les apps Plex**, pour les utilisateurs qui en ont le droit : bouton Enregistrer du guide (film,
  émission ou série, avec ses réglages), icône des programmes prévus, onglet *DVR Schedule* pour les voir et les annuler,
  et deux bibliothèques, *Films enregistrés* et *Séries enregistrées*, avec reprise de la lecture et suppression.
- **Tout supprimer** dans la page *Enregistrements* de l'admin : les enregistrements terminés ou échoués, avec leurs fichiers.
- **Invitations** : le proxy des addons proposés se choisit à la création du lien (sans proxy, interne ou externe).
  Par défaut, c'est celui des *Réglages*. Les addons du profil modèle gardent le leur.
- **Applications à télécharger** : nouvelle présentation dans l'onglet *Téléchargements* du profil, reprise en dernière
  page de la configuration guidée si le profil en a. Elle explique les deux façons d'installer un APK : avec un code
  Downloader sur la TV, ou avec le bouton *Télécharger*.
- **Base des fichiers déjà lus** : les pistes et les chapitres d'un fichier sont lus une seule fois, puis gardés pour
  tous les profils. Les versions données par les addons sont gardées aussi (jamais leurs liens) : la fiche les propose
  toutes à l'ouverture suivante, sans attendre les addons, qui donnent un lien frais au lancement.
- **Alkodiques** : les pistes absentes du catalogue sont complétées par Stremfin, à l'ouverture d'une fiche et peu à
  peu en arrière-plan pour les titres de l'accueil et les prochains épisodes. L'onglet affiche les compteurs.
- **Client web** : la bannière Spotlight est aussi proposée avec le thème ElegantFin, à ses couleurs (sombres ou claires).
  Elle s'affiche si *Bannière Spotlight* est activée dans *Réglages → Client web*.
- **Apps Emby** : grande bannière en haut de l'accueil, à activer dans la page *Accueil* : films tendance, séries
  tendance, les deux, reprises du profil ou une bibliothèque au choix, avec le slogan ou le début du résumé.
  Stremfin décrit alors tout l'accueil
  d'Emby, qui suit l'ordre choisi dans cette page.
  Il faut une version récente de l'app (à partir de la 2.1.48 sur Android TV).
- **App Emby pour téléphone** : elle se connecte et s'utilise avec Stremfin (accueil, bibliothèques, choix de la version,
  reprise, recherche, favoris, TV en direct et son guide). À la maison, elle ne se limite plus à 7 Mb/s. Comme dans les
  autres apps Emby, les bibliothèques gardent l'ordre des catalogues : pas de barre A-Z, et ses filtres sont vides.

### Modifications
- **Client web Jellyfin** : la fiche d'une chaîne TV affiche l'image de chaque programme (ou le logo de la chaîne s'il n'en a pas), son heure de fin, sa durée, l'épisode, le genre et le résumé.
  Le logo des chaînes n'est plus rogné, sur leur fiche et dans *Replay*.
- **Replay** : la date et l'heure de diffusion s'affichent sous chaque programme (« 29/12 · 20:50 »), à la place de sa durée.
  Les programmes d'une chaîne s'ouvrent en vignettes, sans rien régler dans l'app ; une autre vue choisie dans l'app
  reste gardée.
- **Images des bibliothèques de Stremfin** : elles ont toutes une image fournie avec Stremfin, visible tout de suite dans *Mes médias*. Une image choisie reste prioritaire. Après un
  changement de nom, le bouton *Générer l'image* en refait une avec le nouveau.
- **Fiche d'un profil** : ce que l'admin y change dans l'onglet *Bibliothèques* ne vaut plus que pour ce profil. Pour
  tous les profils, c'est la page *Bibliothèques*. La carte *Bibliothèques du serveur* est remplacée par le bouton
  *Ajouter une bibliothèque*.
- **Abonnements IPTV** (Xtream, Stalker, M3U et abonnements de secours) : actualisés un par un, avec 5 minutes de
  pause entre deux, pour ne pas être banni par le fournisseur. Avant, ils se suivaient sans pause. Les abonnements
  de secours ne sont plus vérifiés qu'une fois par jour.
- **Admin et espace utilisateur** : le bouton *Regarder* s'appelle maintenant *Lecteur web* et passe dans la barre du
  haut ; le choix de la langue devient un petit bouton en bas du menu, à côté des liens Discord et GitHub.
- **Sauvegardes** : le réglage *Garder* est maintenant un nombre de sauvegardes automatiques, et non plus de jours (le
  chiffre réglé est repris tel quel). Les sauvegardes manuelles et envoyées ne comptent pas.
- **Se connecter depuis une app** : un bloc pour chaque app, Jellyfin, Emby et Plex, dans la fiche du profil et à la fin
  de la configuration guidée. Pour Emby, l'hôte et le port à saisir ; pour Plex, le compte se lie sur place.
- **Enregistrements** : une programmation annulée disparaît de la liste. Dans l'admin, arrêter un enregistrement en cours
  supprime aussi son fichier.
- **TV en direct** : les groupes et les chaînes se renomment d'un clic sur leur nom, dans la liste. Tab passe au
  suivant, Échap annule, un nom vide reprend celui d'origine. La fenêtre *Renommer* des groupes disparaît.
- **TV en direct** : les chaînes s'ouvrent plus vite dans les apps qui les lisent en HLS (Plex, Emby, web). Segments
  de 2 s au lieu de 4, l'avance envoyée par le fournisseur à l'ouverture est gardée, et Plex n'attend plus pour lancer
  le découpage.

### Corrections
- **Bibliothèques** : la page ne dépasse plus de l'écran sur téléphone.
- **Tableau de bord** : un titre lancé n'apparaît plus deux fois dans *Activité récente*.
- **Sauvegardes** : les fichiers inachevés laissés par une sauvegarde interrompue (serveur arrêté au milieu) sont
  effacés. Ils pouvaient peser plusieurs Go sans apparaître dans l'admin.
- **Téléchargements** : la destination des codes Downloader est de nouveau lue. AFTVnews affiche maintenant une page
  intermédiaire, et Stremfin répondait toujours « destination inconnue ».
- **Mode clair** : la carte *Ajouter un profil* n'a plus de fond gris sombre.
- **Enregistrements** : une émission dont l'enregistrement a échoué sans rien garder peut être programmée de nouveau.
  Supprimer un enregistrement en cours efface aussi son fichier sous Windows, et le dossier du titre s'il est vide.
- **Guide TV** : une chaîne nommée « |FR| NOVO19 » retrouve son guide et ses images par son nom, comme « FR | NOVO19 ».
- **TV en direct dans Plex** : les rangées *En ce moment* se chargent jusqu'au bout. Celles des groupes s'arrêtaient
  après 20 chaînes, et la première en répétait 5.
- **Guide des apps Plex** : après un redémarrage de Stremfin, les fiches des programmes s'ouvrent sans recharger le guide.

## 0.4.1 — 2026-12-27

### Ajouts
- **Bandes-annonces dans Plex** : un bouton sur les fiches des films et des séries. Celles de Plex d'abord, si le
  compte relié y a droit (Plex Pass), sinon celles de YouTube, lues par yt-dlp. YouTube est désactivé par défaut et
  yt-dlp n'est pas fourni : il s'installe d'un bouton dans la page *Apps Plex*, et peut se mettre à jour tout
  seul. L'adresse de la vidéo est cherchée pendant que la fiche est ouverte, la vidéo est téléchargée au lancement,
  puis gardée dans un cache dont la taille se règle (512 Mo au départ).

### Modifications
- **Apps Plex** : la carte *Bon à savoir* est retirée.
- **Compte Plex** : si plex.tv ne répond pas, les fonctions du compte restent celles de la dernière lecture, et
  Stremfin réessaie chaque minute.

### Corrections
- **Bandes-annonces en français** : la version doublée (VF) passe avant la version sous-titrée (VOST), que TMDB range
  dans la même langue. Vaut aussi pour les liens donnés à Jellyfin et Emby, et pour les autres langues. Dans Plex,
  si TMDB n'a pas de version dans la langue des fiches, yt-dlp en cherche une sur YouTube, qui passe avant une
  version de Plex dans une autre langue.

## 0.4.0 — 2026-12-27

### Modifications
- **Bibliothèques et collections refondues** : une seule page, *Bibliothèques*, pour les bibliothèques,
  leurs groupes et leurs listes. Un groupe est une rangée dans Plex et une collection dans Plex, Emby et
  Jellyfin. La page *Collections* disparaît ; les réglages de l'accueil ne changent pas.
- **Une bibliothèque de films et une de séries** par thème (« Streaming · Films », « Streaming · Séries »),
  indépendantes : groupes, image, profils, suppression. Celles déjà présentes sont séparées au premier
  démarrage, sans changement dans les apps.
- **Films et Séries** ne montrent plus, dans leurs collections, les groupes de toutes les autres
  bibliothèques : seulement leurs propres catalogues (Populaires, Tendances…).
- **Sagas TMDB** : désormais désactivées par défaut dans Films, à réactiver dans la page *Bibliothèques*.
- **« À suivre »** : l'historique n'est plus relu en entier à chaque fiche de série.

### Ajouts
- **L'IPTV comme source de recherche** : les films et séries d'un abonnement sont proposés comme versions sur les
  fiches, à côté d'Alkodiques et des addons. Un bouton par abonnement (activé par défaut) remplace l'ancien réglage
  « Chercher dans l'IPTV quand les addons ne trouvent rien ». Si le fournisseur refuse le fichier ou n'a plus de
  connexion libre, une autre source prend le relais.
- **Ordre de recherche** (Réglages → Lecture et réseau) : Alkodiques, addons et IPTV, à glisser.
- **Films et séries des portails Stalker** : bibliothèques et source de recherche, comme un compte Xtream. Le portail
  les donne page par page : ils sont lus en arrière-plan, avec l'avancement dans le résumé de la source, en pause
  pendant une lecture sur ce compte. En attendant, un titre ouvert est demandé directement au portail. Ensuite, seules les nouveautés sont lues, et tout le catalogue une fois par semaine.
- **Choix de la qualité dans les apps** : avec la conversion de l'image activée, les menus de qualité de Plex et de
  Jellyfin proposent leurs paliers. La version en cours de lecture est gardée, l'image suit le palier (4 Mb/s =
  720p), et les sous-titres texte du fichier restent affichés dans Plex.
- **Version plus légère plutôt qu'un transcodage** : quand une app demande un débit réduit, ou ne lit pas le codec,
  Stremfin prend d'abord une autre version du titre qui convient (même langue, même montage, sous-titre gardé).
  L'image n'est convertie que s'il n'y en a pas. Les statistiques l'indiquent.
- **Conversion plus rapide des vidéos 4K HDR** : l'image est réduite avant la correction des couleurs, sur la carte
  graphique avec NVIDIA. La cadence du film est annoncée aux apps, pour une image sans à-coups.
- **Lecture en cours** (statistiques) : chaque carte indique si le fichier est en lecture directe, en remux ou en
  transcodage (image, son ou les deux), avec les codecs et la raison au survol.
- **Alkodiques** (option, désactivée par défaut) : un onglet *Alkodiques* relie Stremfin au catalogue d'un
  StreamFusion Reborn. Activé, ses fichiers AllDebrid passent devant les addons, qui prennent le relais
  quand un titre manque ou qu'un fichier échoue. Les versions et les pistes s'affichent sans attendre les
  addons. Si un proxy externe est réglé, la demande de lien et la vidéo passent par lui.
- **14 nouvelles bibliothèques de Stremfin**, à ajouter depuis « Bibliothèques de Stremfin » : Sagas, Studios,
  Chaînes TV, Décennies, Plateformes françaises, Tour du monde, Thèmes, Fêtes, Réalisateurs et acteurs.
  227 groupes remplis par TMDB, chacun avec son image. Plus rien n'est coché d'avance dans la fenêtre.
- **Listes venues d'un addon** du serveur dans un groupe : catalogue, et genre si besoin.
- **Groupes ajoutés à Films et à Séries**, et copie ou déplacement d'un groupe d'une bibliothèque à l'autre.
- Les **bibliothèques fournies** (Streaming, Kids, Genres) se modifient, avec retour possible à la
  version de Stremfin.
- **Image au choix** pour chaque groupe et chaque catalogue de Films et Séries.
- **Images de TV en direct et Replay** : faites avec les logos des chaînes du profil, comme celles des bibliothèques
  avec les jaquettes. Une image choisie dans l'admin reste prioritaire.

### Corrections
- **Portail Stalker** : un compte annoncé « refusé » sans explication, mais dont les chaînes sont bien données, est
  accepté. Un vrai refus est toujours signalé, et le journal en dit plus.
- **Conversion** : arrêter une lecture ne coupe plus celle d'un autre appareil sur le même titre, et les
  statistiques indiquent la version vraiment lue dans Plex.
- **Bibliothèques Jellyfin et Emby** : afficher une longue liste ne lance plus une recherche de sources par film,
  ce qui saturait les addons et retardait les fiches ouvertes juste après.
- **Préchauffage des bibliothèques** (toutes les 2 heures et au démarrage) : il ne fige plus le serveur, et ce
  qu'une app demande passe devant.
- **Lien mort au lancement** : si le lien du fichier est refusé (404 ou panne de l'addon), Stremfin lit un autre
  fichier de la même qualité, chez un autre addon d'abord. Avant, l'app recevait le lien en erreur.
- **Pistes manquantes** : un fichier illisible une seule fois n'était plus jamais relu. Il l'est à nouveau après
  une minute.

### Retraits
- **Collections Nuvio / Xperience (fichiers `.json`)** : plus d'import ni de mise à jour automatique. Celles
  déjà présentes deviennent des bibliothèques ordinaires, sans leurs listes Trakt. Une sauvegarde
  automatique est faite avant la conversion, au premier démarrage.

## 0.3.4 — 2026-12-23

### Ajouts
- **Portails IPTV Stalker / Ministra (adresse MAC)** : nouveau type de source dans « TV en direct ».
  Chaînes, groupes, lecture dans Plex, Jellyfin et Emby, enregistrements, guide du portail et replay.
  Numéro de série, Device ID, identifiant et nombre de lectures dans les options avancées. Lecture
  par Stremfin, ou « lu à la source » par l'app. Pas de films ni de séries pour l'instant.
- **Abonnements de secours** (Stalker et Xtream) : plusieurs abonnements du même fournisseur dans une
  seule source, collés un par ligne. Chaque lecture (direct, replay, enregistrement) prend le premier
  abonnement libre ; un abonnement refusé, déjà utilisé ou qui coupe souvent laisse la place au
  suivant sans arrêter la chaîne. Les chaînes sont alors toujours relayées par Stremfin.
- **Taille maximum des fichiers par qualité** (4K, 1080p, 720p, SD), en Go : valeurs par défaut choisies par
  l'admin (Réglages › Lecture et réseau), données à chaque nouveau compte, que chacun change ensuite dans
  ses préférences. Si tous les fichiers d'un titre dépassent, le plus petit reste proposé.
- **Versions proposées** (par qualité ou par release) : valeur par défaut choisie par l'admin, au même endroit,
  donnée à chaque nouveau compte.
- **Nom et logo de l'interface web** au choix (Réglages › Serveur) : administration, espace utilisateur,
  connexion, invitations, page /pin et onglet du navigateur.
- **Nombre de lectures simultanées par profil**, choisi par l'admin : valeur par défaut pour tous
  (Réglages › Lecture et réseau), réglage propre à un profil (fiche › Connexion, ou à sa création) et
  dans un lien d'invitation. Tout compte, dans Plex, Emby et Jellyfin : addons, TV en direct, replays
  et enregistrements. Une lecture en cours n'est jamais coupée, seul un appareil de plus est refusé.
- **Statistiques, lecture en cours** : la TV en direct, les replays et les enregistrements s'affichent
  aussi, avec la chaîne, le programme et son avancement.
- **Onglet Suggestions** de la bibliothèque Films (Jellyfin) : rangées « Parce que vous avez
  regardé… », « Parce que vous aimez… », « Réalisé par… » et « Avec… », d'après les derniers films
  vus et les favoris du profil, sans les titres déjà vus.

### Modifications
- **Modifier le compte d'une source IPTV** : l'adresse et les identifiants actuels sont affichés, pour
  les corriger directement. Seuls l'admin et le propriétaire de la source y ont accès.
  Le nombre de lectures simultanées se règle aussi pour un compte Xtream.
- **Statistiques, lectures en cours** : l'app utilisée (Plex, Emby ou Jellyfin) et l'appareil sont
  affichés sous le nom du profil, et la jaquette est plus grande.
- **Page Téléchargements de l'admin** : même présentation que l'onglet des profils (description plus
  visible, code Downloader en grand avec sa consigne à côté).

### Corrections
- **Onglet Collections** des bibliothèques (Jellyfin) : en vue « Vignette », les dossiers montrent
  leur jaquette avec leur nom, et plus seulement leur fond coloré.
- **Replay IPTV dans un navigateur** (client web de Jellyfin) : le programme se lance, même avec la
  conversion désactivée (reconditionné sans conversion, comme la TV en direct). La recherche dans la
  barre de progression se fait par position, y compris quand l'horloge du flux est coupée.
- **Plex sur téléphone** : les films montrent leur affiche dans les bibliothèques et les listes, et
  plus leur image de fond en largeur.

## 0.3.3 — 2026-12-22

### Ajouts
- **Configuration guidée d'un profil**, à sa création dans l'admin comme par un lien d'invitation :
  identifiants, avatar, langues et lecture, addons, collections, TV en direct, comptes liés (Plex,
  Trakt, Simkl, Scrob, Nuvio), puis récapitulatif avec la connexion d'une app. Chaque choix est
  enregistré tout de suite ; on peut passer une étape, finir plus tard, ou la relancer depuis la
  fiche du profil.
- **Invitations** : l'admin choisit les addons, collections et sources TV proposés à la personne
  pendant sa configuration. Elle coche ce qu'elle veut et peut ajouter les siens.
- **Onglet Collections** dans la fiche d'un profil et dans l'espace utilisateur. Un utilisateur peut
  y créer ses propres collections TMDB (20 au plus), privées : seul son profil les voit.
- **Collections Stremfin** : *Streaming*, *Kids* et *Genres* (47 dossiers, 218 listes) sont fournies
  avec Stremfin et remplies directement par TMDB : un bouton dans la page *Collections*, une clé
  TMDB, aucun addon. Plateformes d'après leur catalogue aux États-Unis. Remplacent sur place les
  mêmes collections venues d'Xperience (images choisies, profils et ordre gardés). TMDB ne publiant
  pas les Top 10 des plateformes, ces listes montrent les titres populaires du moment.
- **Créer une collection** dans la page *Collections* : un nom, des dossiers, et dans chacun des
  listes TMDB ajoutées par leur adresse (liste, saga, studio, chaîne, mot-clé, genre, personne,
  recherche filtrée) ou leur numéro. Modifiable ensuite (noms, ordre, ajout, retrait).
- **Page Collections** : l'image de chaque dossier s'affiche en miniature ; un clic la change.
- **TV en direct : chaînes regroupées** (option de la source) : les qualités d'une même chaîne
  (TF1 4K, FHD, HDR, HD, SD, H.265) n'en font qu'une, au nom nettoyé, qui démarre dans la qualité
  choisie (FHD d'abord, ou toujours la meilleure) et passe d'elle-même à la suivante si le flux ne
  vient pas ou se coupe, sans couper l'app. Mode avec ses propres groupes et pages dans l'admin
  (qualités de chaque chaîne, association à la main, suggestions) ; la liste du fournisseur reste
  enregistrée. Seules les chaînes du même pays et qui portent une qualité sont réunies.
- **Recherche dans les guides** (association d'une chaîne à son guide) : chaque résultat indique
  les guides qui proposent la chaîne, dans l'ordre de priorité, et celui d'où viendront ses
  programmes (en vert ; en orange s'il n'en a aucun pour elle). Les guides suivants ont aussi leur
  part de résultats (avant, le premier guide prenait toute la liste). Aussi dans la fenêtre
  *Modifier* d'une chaîne, qui n'affichait pas le guide.
- **Onglet Groupes d'une source IPTV** : filtre *Tous / Activés / Désactivés*, avec le nombre de
  groupes de chaque état (chaînes TV, films, séries et groupes des chaînes regroupées).
- **FFmpeg dans le dossier de Stremfin** : sans Docker, Stremfin utilise tout seul celui de
  `ffmpeg/bin` (hors du dépôt), sans réglage ni variable `FFMPEG_PATH`.

### Corrections
- **Adresses des addons** : l'espace utilisateur recevait l'adresse complète des addons donnés par
  l'admin, donc leur jeton. Elle est maintenant remplacée par un repère ; seuls les addons ajoutés
  par l'utilisateur lui-même gardent la leur (et leur bouton de configuration).
- **Page d'invitation** : le lien vers l'espace Stremfin menait à une page « Unauthorized ».
- **Images des tuiles et des collections dans les apps Plex** : celles enregistrées sur Stremfin
  n'étaient pas servies sur le port Plex.
- **TMDB** : une requête refusée parce que trop rapprochée (HTTP 429) est refaite un peu plus tard.
- **Page Groupes d'une source IPTV** : une erreur de script empêchait d'activer, de désactiver ou de
  renommer un groupe depuis la liste.
- **Fiches dans les apps Plex** : une fiche jamais ouverte pouvait dépasser 10 s (sources des addons
  puis analyse des pistes du fichier) ; l'app Android TV abandonne alors (« Quelque chose s'est mal
  passé », bouton Recommencer). La fiche répond maintenant en 8 s au plus : la recherche des sources
  et l'analyse s'arrêtent à temps et continuent en arrière-plan pour l'ouverture suivante.

## 0.3.2 — 2026-12-20

### Ajouts
- **Journal** : page de l'admin (*Système › Journal*) avec une console en direct (heure, niveau,
  catégorie, message), filtres par niveau et par catégorie, recherche, pause et téléchargement.
  **Niveau du journal** réglable (débogage, infos, avertissements, erreurs), aussi pour la sortie
  Docker ; option **Requêtes HTTP** en débogage (sans redémarrer, à la place de `LOG_REQUESTS=1`,
  qui reste possible). Jetons, mots de passe, identifiants Xtream et adresses d'addons masqués.
  Fichier tournant `data/logs/stremfin.log` (5 Mo).
  Chaque ligne liée à une requête dit **qui** l'a lancée (profil, app, appareil). Messages de
  lecture plus clairs : sources trouvées et version choisie, lecture lancée (reprise), arrêtée
  (position, %), marquée vue ; une seule ligne par flux redirigé.

- **Top 10 de l'accueil Plex** : jaquettes numérotées comme sur Ether (grand chiffre du classement
  en police Anton, jaquette à droite, fond flou), dans la rangée et sa page « Tout voir » ; la fiche
  garde la jaquette normale. Images fabriquées à l'avance (toutes les 30 min) ou à la demande,
  puis gardées dans `data/cache/top10`.

### Corrections
- **TV en direct sur l'accueil Plex** : l'image du programme en cours (guide) sert de jaquette et de
  fond, le logo de la chaîne seulement s'il n'y en a pas (images SFR en https). Les apps Android TV
  n'affichaient aucune image de la TV en direct : le serveur annonce maintenant son redimensionneur
  d'images (`/photo/:/transcode`), par lequel ces apps les chargent, et y accepte les adresses de
  lui-même (`http://127.0.0.1:32400/...`).
- **Journal** : `LOG_REQUESTS=1` note les requêtes quel que soit le niveau du journal.
- **Apps Plex** : la liste des comptes Plex est lue après l'annonce du serveur à plex.tv (plus de
  « HTTP 403 » au démarrage), et Plex Web obtient la fiche du compte (`/accounts/<id>`).
- **Routes des apps** : avatar par `/UserImage` (Jellyfin 10.9+), sections d'accueil et vignettes
  de défilement d'Emby, épisodes à venir, musiques de générique, journal du client web Jellyfin
  (gardé en débogage), recherche de mise à jour de Plex : réponses propres, plus de « route non
  gérée » dans le journal. Un corps de requête illisible renvoie 400 avec un avertissement au lieu
  d'une erreur 500.
- **Accueil Plex** : un nom égal à un titre automatique (« Top 10 du jour ») n'est plus gardé ;
  le titre suit la période et le type choisis (« Top 10 de la semaine »), aussi dans l'admin avant
  l'enregistrement. Les rangées limitées aux films n'affichent plus « · undefined ».

## 0.3.1 — 2026-12-20

### Changements
- **Proxy externe** : le mode s'appelle maintenant « proxy » (SOCKS5 ou HTTP) dans les réglages ; les
  anciens réglages sont convertis tout seuls au démarrage (addons, lecture et requêtes des sources IPTV).
- **docker-compose** : le proxy externe y est facultatif (lignes commentées), sinon il se règle dans
  l'interface.
- **README** : présentation Jellyfin, Emby et Plex, résumé des fonctions principales, section
  Conversion vidéo, déploiement Docker et limites mis à jour.

## 0.3.0 — 2026-12-20

Première version avec les apps Plex. Regroupe aussi les versions de développement 0.2.10-dev.3
à 0.2.10-dev.7 (détaillées plus bas).

### Ajouts
- **Bouton « Tester » du proxy externe** (Réglages › Lecture et réseau) : essaie l'adresse saisie,
  enregistrée ou non, en passant par le proxy comme les addons. Affiche l'IP de sortie, le lieu
  et le temps de réponse ; signale une sortie par la même IP que le serveur et,
  en cas d'échec la raison (connexion refusée, hôte introuvable, pas de réponse, identifiants
  refusés). Une adresse invalide n'est plus testée en passant discrètement par l'IP du serveur.
- **Apps Plex** : Stremfin est aussi un serveur Plex (port 32400), lié au compte plex.tv ;
  bibliothèques, fiches, recherche, versions, pistes, reprise, marqueurs d'intro et de générique.
  Autres personnes : compte Plex lié à leur profil (invitation dans le foyer Plex).
- **Accueil des apps Plex** réglable sur le modèle d'Ether (Reprendre, Top 10, listes TMDB, les
  plus regardés, Parce que tu as regardé…, Peu de temps ?, Nouveaux épisodes, rangées de
  bibliothèques), par défaut ou par profil.
- **TV en direct dans les apps Plex** (protocole natif « Live TV & DVR ») : guide avec les
  groupes de chaînes en filtres, « En ce moment », lecture des chaînes (HLS du fournisseur ou
  FFmpeg en copie), y compris dans l'interface TV d'Android. Les fonctions du compte Plex ne
  sont pas modifiées (pas de faux Plex Pass).
- **Bibliothèques sur le modèle d'Ether**, les mêmes dans Jellyfin, Emby et Plex : Films,
  Séries et bibliothèques à thème par collection (« Streaming · Films »…), rangées,
  collections et sagas. Page *Bibliothèques* : organisation par défaut ou par profil (nom,
  ordre, visibilité, image, rangées), reprise de l'ordre choisi dans les apps.
- **TV en direct et Replay** dans la liste des bibliothèques : masquer, renommer, ordonner,
  changer l'image.
- **Accueil des apps Jellyfin et Emby** réglable (ordre des sections, TV en direct),
  par défaut ou par profil.
- **Invitations** : lien à usage unique pour qu'une personne crée son profil (et lie son compte
  Plex).
- **Téléchargements** : page de l'admin pour proposer des applications ou des fichiers aux
  profils, à tous ou à certains : APK envoyé sur le serveur depuis la page (ou lien) et son code
  Downloader (AFTVnews), icône Android TV (bannière 1280 × 720 du Play Store). Onglet
  *Téléchargements* dans la page de chaque profil, avec un bouton Télécharger et le code.
- **IPTV** : édition rapide des chaînes (numéro, nom, guide avec les correspondances de tous les
  guides), priorité des guides EPG, groupes dans l'onglet *Tags* des apps Emby avec leur image.

- **Chapitres** des fichiers MKV, lus avec les pistes et envoyés aux apps Jellyfin, Emby (avec
  les marqueurs d'intro et de générique) et Plex, sans images : ceux de la dernière version lue,
  sinon de la version par défaut.

### Changements
- **IPTV, source par le proxy externe** : le réglage de la source (« Requêtes du serveur vers le
  fournisseur », ex-« Téléchargement des listes ») vaut aussi pour les flux que le serveur lit
  lui-même : relais du client web, FFmpeg et ffprobe, Replay, enregistrements, films et séries.
  Un fournisseur qui refuse l'IP du serveur fonctionne donc même quand le profil est en « lu à
  la source » ; les apps lisent toujours le flux elles-mêmes, sans proxy.
- **Téléchargements** : la carte du profil met la description en avant, et la consigne
  Downloader est à côté du code (au-dessus sur téléphone).

### Corrections
- **Images des bibliothèques de l'organisation par défaut** : « Générer l'image » échouait
  (« Aucune jaquette utilisable ») ; les titres sont lus avec les sources de tous les profils.

## 0.2.10-dev.7

### Corrections
- **Jellyfin Android TV 0.20** : l'app plantait à l'ouverture d'une bibliothèque (champ
  `DisplayPreferencesId` absent des fiches ; il est maintenant envoyé comme par Jellyfin). Sa
  connexion temps réel (`/socket`) est acceptée avec le jeton dans l'en-tête `Authorization`, et
  chaque message porte un `MessageId`, que le SDK de l'app exige.
- **IPTV dans Jellyfin Android TV 0.20** (chaînes, films et séries) : la réponse de lecture
  n'était pas lue (`IsHearingImpaired` et `HasSegments` absents des pistes et des sources
  analysées par ffprobe). Toute réponse `PlaybackInfo` est maintenant complétée avec les champs
  obligatoires du SDK. Une chaîne a aussi une adresse complète dans `Path`, que l'app lit
  directement (une adresse relative était prise pour un fichier local).
- **Ids TMDB des titres IPTV sans année** : un nom porté par plusieurs titres (Serenity 2005 et
  2019, Dune, Le Roi Lion) n'est plus associé au premier résultat ; seul un titre nettement plus
  connu (5 fois plus de votes) est retenu. Sinon l'id est demandé au fournisseur à l'ouverture de
  la fiche (`get_vod_info`, ou `get_series_info` déjà lu pour les épisodes). Les titres sans année
  déjà associés sont revérifiés une fois en arrière-plan.

## 0.2.10-dev.6

### Ajouts
- **TV en direct (IPTV)** : comptes Xtream Codes et listes M3U, ajoutés par l'admin (attribués
  aux profils) ou par chaque utilisateur (sources privées). Vue « TV en direct » et chaînes dans
  les apps Jellyfin ; une seule connexion par chaîne chez le fournisseur, partagée entre les apps ;
  limite de connexions des comptes Xtream respectée ; client web en HLS (liste du fournisseur
  relayée ou FFmpeg).
- **Gestion des groupes et des chaînes** : renommer, réordonner, activer ou masquer, logo,
  numéro, groupe, actions en lot ; gardée à chaque mise à jour de la liste. Groupes en trois
  onglets (Chaînes TV, Films, Séries) à l'ajout de la source et sur sa page : une catégorie de
  films ou de séries désactivée disparaît de la bibliothèque et de la recherche de secours.
- **Guide des programmes** (XMLTV) : guide du fournisseur et guides ajoutés, association
  automatique et à la main, programme en cours, grille du guide et « En ce moment ».
- **Replay** des chaînes à archive (Xtream timeshift, M3U catchup).
- **Films et séries IPTV** : bibliothèques par source, et recherche de secours dans la VOD quand
  les addons ne trouvent aucune source.
- **Enregistrements** depuis le guide des apps (émission ou série), page « Enregistrements ».

### Changements
- Une version de qualité inconnue s'appelle « Auto » au lieu de « 4K → ? ».
- Conversion HLS : le son n'est recopié que dans un codec que les navigateurs lisent (AAC, MP3,
  AC3, E-AC3, Opus, FLAC) ; le MP2 des chaînes IPTV est converti en AAC (lecture impossible dans
  le navigateur sinon).
- Films et épisodes IPTV : pistes et conteneur réels lus par ffprobe (gardés 7 jours), pour que
  le client web les convertisse quand il le faut ; une seule version « IPTV » au lieu de
  4K / 1080p / 720p ; un titre d'une bibliothèque IPTV reste lu par sa source IPTV, même quand sa
  fiche vient de TMDB.
- Films et séries IPTV sans id TMDB dans la liste du fournisseur (cas fréquent) : id cherché dans
  TMDB par nom nettoyé (« |FR| After Life 2019 FHD MULTI » → « After Life ») et année, en
  arrière-plan, puis à l'ouverture d'une fiche (fiche du fournisseur d'abord pour un film Xtream).
  Les ids trouvés restent d'une mise à jour à l'autre. Le fournisseur n'est jamais sollicité en
  rafale : la recherche passe par TMDB, ses fiches (`get_vod_info`, `get_series_info`) sont
  demandées une à la fois, 3 s d'écart au moins, et les épisodes des séries IPTV ne sont plus
  comptés depuis les listes.

## 0.2.10-dev.5

### Ajouts
- **Catalogues gardés en base** : le préchauffage charge chaque catalogue (bibliothèques, dossiers des
  collections) jusqu'au nombre de titres réglé et le garde en base ; les titres affichés plus loin ou
  trouvés par une recherche s'y ajoutent (10 000 par liste au plus). Après un redémarrage, les
  bibliothèques s'ouvrent tout de suite ; une liste de plus d'une heure est relue en arrière-plan sur
  la même longueur, et reste telle quelle si l'addon ne répond pas. Réglages › Métadonnées › « Titres
  gardés par catalogue » (1000 par défaut, de 100 à 10 000).
- **Recherches gardées** : une recherche déjà faite (addons et TMDB) est servie depuis la base et mise
  à jour en arrière-plan.

### Changements
- **Badge des épisodes restants refait** (sur le modèle de Polyfin) : épisodes sortis moins épisodes
  vus, sur toutes les séries, même pas commencées, et sur chaque saison. Le nombre d'épisodes sortis
  est gardé par série (sans enregistrer tous les épisodes) et recalculé chaque jour ; une réponse
  attend jusqu'à 1,5 s les séries jamais comptées. Marquer un épisode vu met à jour l'épisode, la
  saison et la série dans l'app, y compris pour l'autre version d'un titre.
- **La base n'est plus jamais nettoyée** : fiches, listes et réponses en cache sont toutes gardées
  (le ménage automatique du cache est retiré). Les nouvelles réponses TMDB des saisons ne gardent que
  ce que Stremfin utilise (numéro, nom, résumé, image, date, durée).

## 0.2.10-dev.4

### Ajouts
- **Conversion vidéo pour le client web** (sur le modèle de Polyfin) : l'app envoie ce qu'elle lit
  (profil de lecture) ; une version qu'elle ne lit pas telle quelle est diffusée en HLS avec FFmpeg,
  en ne convertissant que le nécessaire (le son en AAC, l'image en H.264 en 1080p au plus, couleurs
  corrigées pour le HDR). Une avance rapide relance FFmpeg à l'endroit demandé ; FFmpeg lit la
  source par les mêmes routes que les apps (proxy compris) et à deux fois la vitesse de la vidéo au plus.
  Les apps qui n'envoient pas de profil (apps TV) lisent tout en direct, comme avant.
- **Encodeur détecté automatiquement** et vérifié par un essai : NVIDIA (NVENC), Intel (QuickSync,
  VA-API), AMD (VA-API, AMF), Apple (VideoToolbox), sinon le processeur. Réglages › Lecture et réseau
  › Conversion vidéo : mode (son et image, son seulement, désactivée), encodeur, conversions
  simultanées, débit maximal, chemin de FFmpeg.
- **Release compatible d'abord** : à qualité égale, une release que l'app lit telle quelle passe devant.
- **Images des bibliothèques générées** (style Polyfin) : mur de jaquettes de la bibliothèque, dégradé
  sombre et nom en gras blanc, sans jaquette répétée quand il y en a assez. Automatique pour les
  bibliothèques, collections, dossiers et sous-dossiers sans image ; bouton « Générer l'image » dans
  l'admin. Les dossiers en affiche reçoivent une image 2:3.
- **Réglages du client web Jellyfin** pris en compte : changer son mot de passe (les autres appareils
  sont déconnectés) et son avatar, ordre et bibliothèques de « Mes médias », rangées « ajouts
  récents » et titres vus masqués, lecture automatique de l'épisode suivant, épisodes à venir
  affichés grisés. Les mêmes réglages apparaissent dans l'admin (onglets Préférences et Accueil).

### Changements
- **Suivi** : Trakt, Simkl et Scrob reçoivent la lecture en direct, et l'arrêt dès que le titre est
  vu (90 %) ; un double envoi à Simkl (409) n'est plus une erreur. Statistiques : une lecture signalée
  seulement à l'arrêt (lecteur externe) compte, et un long trou entre deux rapports compte si la
  position a avancé d'autant.
- **Docker** : l'image inclut FFmpeg, les pilotes Intel et AMD et la police des images ; le conteneur
  rejoint seul le groupe de la carte graphique donnée (/dev/dri). Exemples NVIDIA, Intel et AMD dans
  `docker-compose.yml`.

## 0.2.10-dev.3

### Changements
- **Index des catalogues retiré** (essayé en 0.2.10-dev.1 et 0.2.10-dev.2) : les catalogues sont de
  nouveau lus à la demande, comme en 0.2.9. Au démarrage, les tables et réglages qu'il avait créés
  sont supprimés.

## 0.2.9 — 2026-10-26

### Ajouts
- **« Continuer de regarder » depuis toutes les sources de suivi** : en plus de Nuvio, les
  lectures en cours sont importées de Scrob (*Continue watching*), de Trakt et de Simkl (lectures
  mises en pause, `/sync/playback`), entre 5 et 90 %. Trakt et Simkl ne donnant qu'un
  pourcentage, la position est calculée d'après la durée du titre (fiche, sinon TMDB). Une
  reprise importée n'écrase jamais une lecture plus récente faite dans Stremfin.

### Changements
- Une reprise importée d'un titre déjà vu (revisionnage) le laisse vu, comme une lecture faite
  dans Stremfin.

## 0.2.8 — 2026-10-26

### Changements
- **Sélecteur de version** : le nom de l'addon qui fournit la release s'affiche juste après la
  qualité (« 4K · StreamFusionReborn · 13,0 Go · release »), en mode « releases » comme pour
  la release lancée en mode « qualités ».

## 0.2.7 — 2026-10-26

### Corrections
- **« À suivre » fonctionne comme Jellyfin** :
  - toutes les séries regardées depuis la limite choisie dans l'app (365 jours par défaut dans le
    client web) sont prises en compte, plus seulement les 500 dernières lignes d'historique ;
  - l'épisode proposé suit l'épisode vu le plus avancé (et non le dernier regardé) : une
    nouvelle saison y apparaît d'elle-même ;
  - une série n'en disparaît plus parce qu'un épisode a été ouvert quelques secondes ;
  - les réglages des apps sont respectés (ancienneté, épisode déjà commencé, revisionnage).
- **Revisionnage** : un épisode déjà vu que l'on revoit reste vu ; arrêté en cours, il va dans
  « Reprendre ». Chaque visionnage complet compte.
- **Vu / pas vu partagé entre les deux versions d'un titre** (catalogue d'un addon en IMDb,
  catalogue TMDB) : progression et « vu » sont recopiés sur l'autre version. Au démarrage, une
  fois, les épisodes importés sous un id TMDB sont rangés sous l'id de la fiche, et les vus
  existants sont recopiés.

### Ajouts
- **Affiches de séries** : coche quand tous les épisodes sortis sont vus, pastille du nombre
  d'épisodes restants pour une série commencée.

## 0.2.6 — 2026-10-26

### Corrections
- **Statistiques sans doublons entre sources de suivi** : un même visionnage importé de plusieurs
  sources (Trakt, Simkl, Scrob, Nuvio) ou lu dans Stremfin puis importé ne compte qu'une fois.
  Un titre a désormais la même identité quelle que soit la source (l'id IMDb ou TMDB manquant est
  retrouvé sur TMDB) ; les revisionnages venant d'une même source restent comptés. Les doublons
  déjà enregistrés sont retirés au démarrage.
- **Scrob** : ses heures (UTC sans fuseau) étaient lues comme des heures locales, avec 1 à 2 h
  de décalage. Elles sont lues en UTC ; les lignes déjà importées sont corrigées une fois
  (réimport pour un profil encore associé, remise à l'heure sinon).

## 0.2.5 — 2026-10-26

### Ajouts
- **Scrob** ([ellite/scrob](https://github.com/ellite/scrob), suivi auto-hébergé) comme source de
  suivi, à côté de Trakt, Simkl et Nuvio. L'adresse du serveur se règle dans *Réglages → Suivi* ;
  chaque profil associe son compte par code, validé sur la page `/link` de Scrob.
  - Import de tout l'historique, chaque visionnage avec sa date : les films et épisodes vus
    plusieurs fois comptent plusieurs fois dans les statistiques.
  - Envoi des lectures en direct (début, pause, reprise, fin) et des titres vus ; « pas vu »
    pour les films.
  - Jeton renouvelé tout seul (un seul renouvellement à la fois).

### Changements
- *Profil → Source de suivi* : les quatre services côte à côte, en cartes compactes.
- Simkl : plus d'emplacement pour un Client ID intégré, chaque serveur renseigne le sien.

### Corrections
- Statistiques : deux visionnages rapprochés (moins de 4 h) d'un même titre venant d'un même
  service ne sont plus fusionnés ; seul un même visionnage vu par deux services l'est.

## 0.2.4 — 2026-10-26

### Changements
- **Simkl en AUTH V2** (OAuth 2.0, code appareil) à la place de l'ancien code PIN (AUTH V1), que
  Simkl prévoit d'arrêter. Il faut une application Simkl de type *TV, devices & command line*
  (Client ID seul, *Réglages → Suivi*). Le jeton de chaque profil (7 jours) est renouvelé tout
  seul, une seule fois même si plusieurs envois arrivent en même temps, et l'autorisation est
  révoquée chez Simkl quand on dissocie le compte.
- Les comptes Simkl associés en V1 ne sont plus pris en charge : il faut les associer de nouveau.

## 0.2.3 — 2026-10-26

### Corrections
- **Mise à jour en direct des apps** : après l'arrêt d'une lecture, « Reprendre » et les
  indicateurs vu / pas vu se mettent à jour dans les apps Jellyfin et Emby et le client web,
  sans relancer l'app ni recharger la page (notification `UserDataChanged`). Vaut aussi pour les
  titres importés de Trakt, Simkl ou Nuvio.
- **Statistiques → Lecture en cours** : sans proxy, le débit et la quantité lue ne restent plus à
  zéro ; ils sont estimés d'après la taille du fichier et la progression (affichés avec « ≈ »).

## 0.2.2 — 2026-10-26

Regroupe les versions publiées un temps sous les numéros 0.3.0, 0.4.0 et 0.4.1 (retirées).

### Ajouts
- **Pistes audio et sous-titres intégrés** : Stremfin lit l'en-tête des fichiers MKV (sans les
  télécharger) et annonce aux apps toutes leurs pistes audio (VF, VO, commentaires…) et leurs
  sous-titres intégrés (SRT, ASS, PGS), avec langue et nom. Un lien de débrideur pas encore
  prêt est réessayé.
- **Préférences de lecture** par profil : langue audio, langue des sous-titres et sous-titres au
  lancement (Par défaut, Intelligent, Toujours, Seulement les forcés, Aucun). Réglables dans
  l'onglet *Préférences* et dans les paramètres des apps Jellyfin et Emby, qui les enregistrent
  sur le serveur ; la liste des langues leur est fournie.
- **Aucune source** : le sélecteur de version affiche « 😕 Aucune source disponible », et la
  lecture lance un court clip au lieu d'une erreur (activable dans *Réglages → Lecture et
  réseau*). Un clip de 10 s est fourni ; on peut envoyer sa propre vidéo (MP4, WebM, MKV) ou en
  créer une depuis une image, dans le navigateur. Le clip ne compte jamais comme une lecture.
- **Thème ElegantFin** (lscambo13, GPL-2.0) pour le client web, au choix avec Abyss : fichier et
  polices servis par Stremfin (`vendor/elegantfin`), sans appel externe.
- **Icône de Stremfin** (les flux des addons arrivent dans le bouton lecture) : logo de
  l'interface et de Quick Connect, favicon, icônes d'écran d'accueil, README.

### Changements
- **Disposition reprise de Nuvio Manager** : barre du haut avec fil d'Ariane, menu des langues
  (drapeaux), bouton mode clair / sombre et déconnexion ; en bas de la barre latérale, liens
  Discord et GitHub et numéro de version (lien vers le commit, fourni par la CI dans l'image
  Docker).
- Le mode de connexion des addons (proxy) ne se règle plus que sur la page *Addons*, plus depuis
  la page d'un profil.
- *Réglages → Client web* : les réglages de Spotlight n'apparaissent qu'avec le thème Abyss.
- Sous-titres des addons (OpenSubtitles…) : langues du profil en premier, noms de langue lisibles.
- Une seule recherche de sources pour la fiche, son préchargement et la lecture ; activer ou
  couper un addon la relance.

## 0.2.1 — 2026-10-26

### Changements
- **Collections** : le GIF animé d'un dossier (`focusGifUrl`) sert de fond dans toutes les apps et
  d'icône dans les apps Jellyfin. Les apps Emby, qui n'affichent pas les GIF, gardent la
  couverture (`coverImageUrl`) en icône. Une image choisie qui est un GIF suit la même règle.

## 0.2.0 — 2026-10-25

### Ajouts
- **Interface** : thème Aurora (clair et sombre) et 5 langues (français, anglais, espagnol,
  allemand, italien).
- **Sauvegardes** : archive quotidienne (base, réglages, avatars, images), téléchargement,
  envoi et restauration.
- **Collections** : collections Nuvio / Xperience depuis un fichier `.json` et les addons
  qu'elles utilisent, une bibliothèque par collection dans les apps (remplacent les
  « Plateformes »).
- **Suivi** : Trakt et Simkl dans les deux sens, historique d'un profil Nuvio en lecture seule.
- **Statistiques** : page reprise de Nuvio Manager, avec le panneau « Lecture en cours » et les
  addons les plus actifs.
- **Bibliothèque d'addons** : addons ajoutés une fois au serveur puis attribués aux profils, avec
  un mode de connexion par profil (sans proxy, proxy interne, proxy externe).
- **Tableau de bord** : statut des proxys interne et externe.
- **Profils** : avatars Xperience (galerie par catégorie) ou image envoyée ; onglet « Source de
  suivi » avec les logos des services.

### Changements
- Réglages → Lecture et réseau : « Mode de connexion par défaut » remplace « Lecture des
  vidéos » ; les addons existants sont migrés vers la bibliothèque.
- Réglages → Suivi : Trakt et Simkl séparés.

## 0.1.0

Première version : serveur compatible Jellyfin / Emby au-dessus des addons Stremio.
