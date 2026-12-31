<p align="center"><img src="public/admin/icon.svg" width="112" alt="Stremfin"></p>

<h1 align="center">Stremfin</h1>

<p align="center">Deine Stremio-Addons und dein Live-TV in den Apps von <b>Jellyfin</b>, <b>Emby</b> und <b>Plex</b>.</p>

<p align="center"><a href="README.md">Français</a> · <a href="README.en.md">English</a> · <a href="README.es.md">Español</a> · <b>Deutsch</b> · <a href="README.it.md">Italiano</a></p>

<p align="center"><a href="https://discordapp.com/invite/ZhWvKVmTuh">Discord</a> · <a href="CHANGELOG.md">Änderungsprotokoll (auf Französisch)</a></p>

Stremfin ist ein Medienserver, den du selbst hostest. Er speichert keine Filme: Er holt die Infos von TMDB und die
Videos aus deinen Addons und stellt sie den Apps wie ein echter Jellyfin-, Emby- oder Plex-Server bereit.

## Screenshots

Die Oberfläche ist hier auf Französisch zu sehen; es gibt sie auch auf Deutsch.

<table>
  <tr>
    <td width="50%"><a href=".github/captures/web-accueil.webp"><img src=".github/captures/web-accueil.webp" alt="Webclient: Startseite"></a><br><sub>Webclient: Startseite</sub></td>
    <td width="50%"><a href=".github/captures/web-collections.webp"><img src=".github/captures/web-collections.webp" alt="Webclient: Sammlungen"></a><br><sub>Webclient: Sammlungen</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/admin-tableau-de-bord.webp"><img src=".github/captures/admin-tableau-de-bord.webp" alt="Verwaltung: Übersicht"></a><br><sub>Verwaltung: Übersicht</sub></td>
    <td width="50%"><a href=".github/captures/admin-bibliotheques.webp"><img src=".github/captures/admin-bibliotheques.webp" alt="Verwaltung: Bibliotheken"></a><br><sub>Verwaltung: Bibliotheken</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/profils.webp"><img src=".github/captures/profils.webp" alt="Profile"></a><br><sub>Profile</sub></td>
    <td width="50%"><a href=".github/captures/profil-preferences.webp"><img src=".github/captures/profil-preferences.webp" alt="Einstellungen eines Profils"></a><br><sub>Einstellungen eines Profils</sub></td>
  </tr>
</table>

## Funktionen

- **Ein Konto für alle Apps**: Wiedergabeposition, gesehene Titel und Favoriten begleiten dich von Gerät zu Gerät.
- **Bibliotheken**: 22 fertige Bibliotheken (Streaming, Genres, Sagas, Marvel, Studios, Kids…) und deine eigenen, aus
  TMDB-Listen oder den Katalogen deiner Addons. Jedes Profil kann eigene haben.
- **Wahl der Version**: nach Qualität oder nach Release, deine bevorzugten Sprachen zuerst, mit einer maximalen Größe
  pro Qualität.
- **Wiedergabe**: Tonspuren, Untertitel und Kapitel, Intro und Abspann überspringen, Videokonvertierung, wenn die App
  die Datei nicht abspielen kann (Grafikkarte oder Prozessor).
- **Live-TV**: Xtream-Codes-Konten, M3U-Listen und Stalker-Portale, mit Programmführer, Replay, Aufnahmen, Filmen und
  Serien.
- **Anpassbare Startseite**: Weiterschauen, Top 10, Trends, neue Folgen, Banner…
- **Tracking**: Trakt, Simkl und Scrob in beide Richtungen, Import des Nuvio-Verlaufs.
- **Profile und Einladungen**: ein Konto pro Person, geführte Einrichtung, Apps zum Herunterladen.
- **Verwaltung**: Weboberfläche in 5 Sprachen, Statistiken, Serverstatus, Protokoll und automatische Sicherungen.

## Installation

Mit Docker (amd64 und arm64):

```bash
mkdir stremfin && cd stremfin
curl -fsSLO https://raw.githubusercontent.com/Guiro28/stremfin/main/docker-compose.yml
docker compose up -d
```

Öffne dann `http://SERVER-IP:8096` und erstelle das Administratorkonto. Alles Weitere wird in der Oberfläche
eingestellt.

| Port | Verwendung |
| --- | --- |
| `8096` | Jellyfin- und Emby-Apps, Weboberfläche |
| `32400` | Plex-Apps |
| `7359/udp` | Automatische Erkennung im lokalen Netzwerk |

Die Daten liegen in `./data`. Um Videos mit der Grafikkarte zu konvertieren, folge den Kommentaren in der
[`docker-compose.yml`](docker-compose.yml) (auf Französisch).

**Aktualisierung**:

```bash
docker compose pull && docker compose up -d
```

## Erste Schritte

1. **TMDB**: Trage einen kostenlosen API-Schlüssel ([themoviedb.org](https://www.themoviedb.org/settings/api)) unter
   *Einstellungen → Metadaten* ein. Er liefert die Infos in deiner Sprache und füllt die Bibliotheken.
2. **Addons**: Füge die Adresse deiner Stremio-Addons unter *Addons* hinzu und wähle die Profile, die sie nutzen.
3. **Bibliotheken**: Wähle unter *Bibliotheken*, welche angezeigt werden.
4. **Live-TV** (optional): Füge dein Abonnement unter *Live-TV* hinzu.
5. **Profile**: Erstelle unter *Profile* ein Profil pro Person oder verschicke einen Einladungslink.

### Weg des Videos

Er wird für jedes Addon und jedes Profil gewählt:

| Modus | Das Video läuft über |
| --- | --- |
| Kein Proxy | die App, die die Quelle direkt abspielt |
| Interner Proxy | den Server, mit seiner IP-Adresse |
| Externer Proxy | einen SOCKS5- oder HTTP-Proxy, eingestellt unter *Einstellungen → Wiedergabe und Netzwerk* |

Debrid-Quellen funktionieren direkt. Für reine Torrents wird ein Stremio-Streaming-Server benötigt (siehe
`docker-compose.yml`).

## Apps verbinden

### Jellyfin und Emby

Gib die Serveradresse ein, dann Name und Passwort des Profils. In den Jellyfin-Apps funktioniert auch
**Quick Connect**: Gib den von der App angezeigten Code unter `http://SERVER-IP:8096/pin` ein.

Der Jellyfin-Webclient ist enthalten, unter `http://SERVER-IP:8096/web`.

### Plex

1. Aktiviere unter *Plex-Apps* die Plex-Apps und klicke auf **Mit meinem Plex-Konto verknüpfen**.
2. Stremfin erscheint dann unter den Servern deines Plex-Kontos.
3. Für eine andere Person verknüpfst du ihr Plex-Konto mit ihrem Profil (Tab *Anmeldung*).
4. Um unterwegs zu schauen, füge deine öffentliche Adresse unter *Weitere Adressen* hinzu.

Es gelten die Regeln von Plex: ein Konto pro Person und ein Plex Pass oder ein Remote Watch Pass, um außerhalb des
eigenen Zuhauses zu schauen.

## Zugriff aus dem Internet

Betreibe Stremfin hinter einem HTTPS-Reverse-Proxy und trage die öffentliche URL unter *Einstellungen → Server* ein.
Beispiel mit Caddy:

```
stremfin.meinedomain.com {
    reverse_proxy localhost:8096
}
```

## Umgebungsvariablen

Alle sind optional.

| Variable | Zweck |
| --- | --- |
| `TZ` | Zeitzone, zum Beispiel `Europe/Berlin` (Zeiten von Replay und Aufnahmen) |
| `PORT` | HTTP-Port (Standard: 8096) |
| `DATA_DIR` | Datenordner |
| `LOG_REQUESTS` | `1`, um jede Anfrage der Apps im Protokoll festzuhalten |

Diese gelten nur beim ersten Start, danach wird alles in der Oberfläche geändert:

| Variable | Zweck |
| --- | --- |
| `AUTH_USER` / `AUTH_PASS` | Administratorkonto |
| `TMDB_API_KEY` | TMDB-API-Schlüssel |
| `SERVER_NAME` | Name des Servers in den Apps |
| `PLEX_PORT` | Port der Plex-Apps (Standard: 32400) |
| `UPSTREAM_MODE` / `UPSTREAM_URL` | Externer Proxy: `socks` oder `http`, und seine Adresse |
| `TORRENT_SERVER` | Adresse eines Stremio-Streaming-Servers |

## Ohne Docker starten

Du brauchst Node.js 22.13 oder neuer sowie FFmpeg für die Videokonvertierung.

```bash
npm install
npm start
```

Der Jellyfin-Webclient ist nur im Docker-Image enthalten. Gib sonst seinen Ordner mit `WEB_DIR` an. Wird FFmpeg nicht
gefunden, gib den Pfad zur Programmdatei mit `FFMPEG_PATH` an.

## Einschränkungen

- Tonspuren, eingebettete Untertitel und Kapitel werden nur aus MKV-Dateien gelesen.
- Das Überspringen des Intros funktioniert nur bei Titeln, die [TheIntroDB](https://theintrodb.org) kennt.
- Die Plex-Web-App spielt nur Videos ab, die sie ohne Konvertierung akzeptiert.

## Danksagungen

- Themes des Webclients: [Abyss](https://github.com/AumGupta/abyss-jellyfin) (MIT) und
  [ElegantFin](https://github.com/lscambo13/ElegantFin) (GPL-2.0).
- Schriftarten Anton und Montserrat (SIL OFL 1.1).
- Infos und Bilder: [TMDB](https://www.themoviedb.org). Dieses Produkt verwendet die TMDB-API, wird aber von TMDB weder
  unterstützt noch zertifiziert.

Stremfin steht in keiner Verbindung zu Jellyfin, Emby, Plex oder Stremio. Es stellt keine Inhalte bereit: Du bist für
die Addons und Abonnements verantwortlich, die du hinzufügst.
