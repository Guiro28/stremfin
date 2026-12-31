<p align="center"><img src="public/admin/icon.svg" width="112" alt="Stremfin"></p>

<h1 align="center">Stremfin</h1>

<p align="center">Your Stremio addons and live TV in the <b>Jellyfin</b>, <b>Emby</b> and <b>Plex</b> apps.</p>

<p align="center"><a href="README.md">Français</a> · <b>English</b> · <a href="README.es.md">Español</a> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a></p>

<p align="center"><a href="https://discordapp.com/invite/ZhWvKVmTuh">Discord</a> · <a href="CHANGELOG.md">Changelog (in French)</a></p>

Stremfin is a self-hosted media server. It does not store movies: it gets the details from TMDB and the
videos from your addons, then presents them to the apps like a real Jellyfin, Emby or Plex server.

## Screenshots

The interface is shown in French here; it is also available in English.

<table>
  <tr>
    <td width="50%"><a href=".github/captures/web-accueil.webp"><img src=".github/captures/web-accueil.webp" alt="Web client: home"></a><br><sub>Web client: home</sub></td>
    <td width="50%"><a href=".github/captures/web-collections.webp"><img src=".github/captures/web-collections.webp" alt="Web client: collections"></a><br><sub>Web client: collections</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/admin-tableau-de-bord.webp"><img src=".github/captures/admin-tableau-de-bord.webp" alt="Administration: dashboard"></a><br><sub>Administration: dashboard</sub></td>
    <td width="50%"><a href=".github/captures/admin-bibliotheques.webp"><img src=".github/captures/admin-bibliotheques.webp" alt="Administration: libraries"></a><br><sub>Administration: libraries</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/profils.webp"><img src=".github/captures/profils.webp" alt="Profiles"></a><br><sub>Profiles</sub></td>
    <td width="50%"><a href=".github/captures/profil-preferences.webp"><img src=".github/captures/profil-preferences.webp" alt="Profile preferences"></a><br><sub>Profile preferences</sub></td>
  </tr>
</table>

## Features

- **One account for every app**: resume points, watched titles and favorites follow you from one device to another.
- **Libraries**: 22 ready-made libraries (Streaming, Genres, Sagas, Marvel, Studios, Kids…), plus your own, built
  from TMDB lists or your addons' catalogs. Each profile can have its own.
- **Version choice**: by quality or by release, your preferred languages first, with a maximum size per quality.
- **Playback**: audio tracks, subtitles and chapters, skip intro and credits, video conversion when the app cannot
  play the file (graphics card or processor).
- **Live TV**: Xtream Codes accounts, M3U playlists and Stalker portals, with guide, catch-up, recordings, movies
  and series.
- **Customizable home**: Continue watching, Top 10, trending, new episodes, banner…
- **Tracking**: two-way sync with Trakt, Simkl and Scrob, and import of your Nuvio history.
- **Profiles and invites**: one account per person, guided setup, apps to download.
- **Administration**: web interface in 5 languages, statistics, server status, log and automatic backups.

## Installation

With Docker (amd64 and arm64):

```bash
mkdir stremfin && cd stremfin
curl -fsSLO https://raw.githubusercontent.com/Guiro28/stremfin/main/docker-compose.yml
docker compose up -d
```

Then open `http://SERVER-IP:8096` and create the administrator account. Everything else is set in the interface.

| Port | Use |
| --- | --- |
| `8096` | Jellyfin and Emby apps, web interface |
| `32400` | Plex apps |
| `7359/udp` | Automatic discovery on the local network |

Data is stored in `./data`. To convert videos with the graphics card, follow the comments in
[`docker-compose.yml`](docker-compose.yml) (in French).

**Update**:

```bash
docker compose pull && docker compose up -d
```

## First steps

1. **TMDB**: add a free API key ([themoviedb.org](https://www.themoviedb.org/settings/api)) in
   *Settings → Metadata*. It provides details in your language and fills the libraries.
2. **Addons**: add the address of your Stremio addons in *Addons*, then choose which profiles use them.
3. **Libraries**: choose the ones to show in *Libraries*.
4. **Live TV** (optional): add your subscription in *Live TV*.
5. **Profiles**: create one profile per person, or send an invite link, in *Profiles*.

### Video path

It is chosen for each addon and each profile:

| Mode | The video goes through |
| --- | --- |
| No proxy | the app, which plays the source directly |
| Internal proxy | the server, with its IP address |
| External proxy | a SOCKS5 or HTTP proxy, set in *Settings → Playback and network* |

Debrid sources work directly. Raw torrents need a Stremio streaming server (see `docker-compose.yml`).

## Connect the apps

### Jellyfin and Emby

Enter the server address, then the profile's name and password. In the Jellyfin apps, **Quick Connect** works too:
enter the code shown by the app at `http://SERVER-IP:8096/pin`.

The Jellyfin web client is included, at `http://SERVER-IP:8096/web`.

### Plex

1. In *Plex apps*, turn on the Plex apps, then click **Link to my Plex account**.
2. Stremfin then appears among the servers of your Plex account.
3. For someone else, link their Plex account to their profile (*Sign in* tab).
4. To watch away from home, add your public address in *Extra addresses*.

Plex's rules apply: one account per person, and a Plex Pass or a Remote Watch Pass to watch away from home.

## Access from the Internet

Put Stremfin behind an HTTPS reverse proxy, then fill in the public URL in *Settings → Server*.
Example with Caddy:

```
stremfin.mydomain.com {
    reverse_proxy localhost:8096
}
```

## Environment variables

All of them are optional.

| Variable | Purpose |
| --- | --- |
| `TZ` | Time zone, for example `Europe/Paris` (catch-up and recording times) |
| `PORT` | HTTP port (8096 by default) |
| `DATA_DIR` | Data folder |
| `LOG_REQUESTS` | `1` to write every app request to the log |

These are only used on first start; after that, everything is changed in the interface:

| Variable | Purpose |
| --- | --- |
| `AUTH_USER` / `AUTH_PASS` | Administrator account |
| `TMDB_API_KEY` | TMDB API key |
| `SERVER_NAME` | Server name shown in the apps |
| `PLEX_PORT` | Port for the Plex apps (32400 by default) |
| `UPSTREAM_MODE` / `UPSTREAM_URL` | External proxy: `socks` or `http`, and its address |
| `TORRENT_SERVER` | Address of a Stremio streaming server |

## Run without Docker

You need Node.js 22.13 or later, and FFmpeg for video conversion.

```bash
npm install
npm start
```

The Jellyfin web client is only included in the Docker image. Otherwise, set its folder with `WEB_DIR`. If FFmpeg is
not found, give the path to its executable with `FFMPEG_PATH`.

## Limitations

- Audio tracks, embedded subtitles and chapters are only read from MKV files.
- Skip intro only works for titles known to [TheIntroDB](https://theintrodb.org).
- The Plex web app only plays videos it accepts without conversion.

## Credits

- Web client themes: [Abyss](https://github.com/AumGupta/abyss-jellyfin) (MIT) and
  [ElegantFin](https://github.com/lscambo13/ElegantFin) (GPL-2.0).
- Anton and Montserrat fonts (SIL OFL 1.1).
- Details and images: [TMDB](https://www.themoviedb.org). This product uses the TMDB API but is not endorsed or
  certified by TMDB.

Stremfin is not affiliated with Jellyfin, Emby, Plex or Stremio. It does not provide any content: you are responsible
for the addons and subscriptions you add.
