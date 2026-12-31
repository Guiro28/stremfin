<p align="center"><img src="public/admin/icon.svg" width="112" alt="Stremfin"></p>

<h1 align="center">Stremfin</h1>

<p align="center">I tuoi addon Stremio e la tua TV in diretta nelle app <b>Jellyfin</b>, <b>Emby</b> e <b>Plex</b>.</p>

<p align="center"><a href="README.md">Français</a> · <a href="README.en.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.de.md">Deutsch</a> · <b>Italiano</b></p>

<p align="center"><a href="https://discordapp.com/invite/ZhWvKVmTuh">Discord</a> · <a href="CHANGELOG.md">Registro delle versioni (in francese)</a></p>

Stremfin è un server multimediale da ospitare a casa propria. Non conserva film: prende le schede da TMDB e i video dai
tuoi addon, poi li presenta alle app come un vero server Jellyfin, Emby o Plex.

## Schermate

Qui l'interfaccia è in francese; è disponibile anche in italiano.

<table>
  <tr>
    <td width="50%"><a href=".github/captures/web-accueil.webp"><img src=".github/captures/web-accueil.webp" alt="Client web: home"></a><br><sub>Client web: home</sub></td>
    <td width="50%"><a href=".github/captures/web-collections.webp"><img src=".github/captures/web-collections.webp" alt="Client web: collezioni"></a><br><sub>Client web: collezioni</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/admin-tableau-de-bord.webp"><img src=".github/captures/admin-tableau-de-bord.webp" alt="Amministrazione: dashboard"></a><br><sub>Amministrazione: dashboard</sub></td>
    <td width="50%"><a href=".github/captures/admin-bibliotheques.webp"><img src=".github/captures/admin-bibliotheques.webp" alt="Amministrazione: librerie"></a><br><sub>Amministrazione: librerie</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/profils.webp"><img src=".github/captures/profils.webp" alt="Profili"></a><br><sub>Profili</sub></td>
    <td width="50%"><a href=".github/captures/profil-preferences.webp"><img src=".github/captures/profil-preferences.webp" alt="Preferenze di un profilo"></a><br><sub>Preferenze di un profilo</sub></td>
  </tr>
</table>

## Funzioni

- **Un solo account per tutte le app**: ripresa, titoli visti e preferiti ti seguono da un dispositivo all'altro.
- **Librerie**: 22 librerie pronte all'uso (Streaming, Generi, Saghe, Marvel, Studi, Kids…) e le tue, create da liste
  TMDB o dai cataloghi dei tuoi addon. Ogni profilo può avere le proprie.
- **Scelta della versione**: per qualità o per release, prima le tue lingue preferite, con una dimensione massima per
  qualità.
- **Riproduzione**: tracce audio, sottotitoli e capitoli, salto della sigla e dei titoli di coda, conversione video se
  l'app non legge il file (scheda grafica o processore).
- **TV in diretta**: account Xtream Codes, liste M3U e portali Stalker, con guida, replay, registrazioni, film e serie.
- **Home personalizzabile**: Continua a guardare, Top 10, tendenze, nuovi episodi, banner…
- **Monitoraggio**: Trakt, Simkl e Scrob in entrambe le direzioni, importazione della cronologia Nuvio.
- **Profili e inviti**: un account per persona, configurazione guidata, applicazioni da scaricare.
- **Amministrazione**: interfaccia web in 5 lingue, statistiche, stato del server, registro e backup automatici.

## Installazione

Con Docker (amd64 e arm64):

```bash
mkdir stremfin && cd stremfin
curl -fsSLO https://raw.githubusercontent.com/Guiro28/stremfin/main/docker-compose.yml
docker compose up -d
```

Apri poi `http://IP-DEL-SERVER:8096` e crea l'account amministratore. Tutto il resto si regola nell'interfaccia.

| Porta | Uso |
| --- | --- |
| `8096` | App Jellyfin ed Emby, interfaccia web |
| `32400` | App Plex |
| `7359/udp` | Rilevamento automatico sulla rete locale |

I dati sono in `./data`. Per convertire i video con la scheda grafica, segui i commenti del file
[`docker-compose.yml`](docker-compose.yml) (in francese).

**Aggiornamento**:

```bash
docker compose pull && docker compose up -d
```

## Primi passi

1. **TMDB**: aggiungi una chiave API gratuita ([themoviedb.org](https://www.themoviedb.org/settings/api)) in
   *Impostazioni → Metadati*. Fornisce le schede nella tua lingua e riempie le librerie.
2. **Addon**: aggiungi l'indirizzo dei tuoi addon Stremio in *Addon*, poi scegli i profili che li usano.
3. **Librerie**: scegli quelle da mostrare in *Librerie*.
4. **TV in diretta** (facoltativo): aggiungi il tuo abbonamento in *TV in diretta*.
5. **Profili**: crea un profilo per persona, o invia un link di invito, in *Profili*.

### Percorso del video

Si sceglie per ogni addon e ogni profilo:

| Modalità | Il video passa da |
| --- | --- |
| Nessun proxy | l'app, che legge direttamente la sorgente |
| Proxy interno | il server, con il suo indirizzo IP |
| Proxy esterno | un proxy SOCKS5 o HTTP, impostato in *Impostazioni → Riproduzione e rete* |

Le sorgenti debrid funzionano direttamente. Per i torrent senza debrid serve un server di streaming Stremio (vedi
`docker-compose.yml`).

## Collegare le app

### Jellyfin ed Emby

Inserisci l'indirizzo del server, poi il nome e la password del profilo. Nelle app Jellyfin funziona anche
**Quick Connect**: inserisci il codice mostrato dall'app su `http://IP-DEL-SERVER:8096/pin`.

Il client web di Jellyfin è incluso, su `http://IP-DEL-SERVER:8096/web`.

### Plex

1. In *App Plex*, attiva le app Plex, poi fai clic su **Collega al mio account Plex**.
2. Stremfin appare allora tra i server del tuo account Plex.
3. Per un'altra persona, collega il suo account Plex al suo profilo (scheda *Accesso*).
4. Per guardare fuori casa, aggiungi il tuo indirizzo pubblico in *Indirizzi aggiuntivi*.

Valgono le regole di Plex: un account per persona, e un Plex Pass o un Remote Watch Pass per guardare fuori casa.

## Accesso da Internet

Metti Stremfin dietro un reverse proxy HTTPS, poi inserisci l'URL pubblico in *Impostazioni → Server*.
Esempio con Caddy:

```
stremfin.miodominio.com {
    reverse_proxy localhost:8096
}
```

## Variabili d'ambiente

Sono tutte facoltative.

| Variabile | Ruolo |
| --- | --- |
| `TZ` | Fuso orario, per esempio `Europe/Rome` (orari del replay e delle registrazioni) |
| `PORT` | Porta HTTP (8096 per impostazione predefinita) |
| `DATA_DIR` | Cartella dei dati |
| `LOG_REQUESTS` | `1` per annotare ogni richiesta delle app nel registro |

Queste servono solo al primo avvio, poi tutto si cambia nell'interfaccia:

| Variabile | Ruolo |
| --- | --- |
| `AUTH_USER` / `AUTH_PASS` | Account amministratore |
| `TMDB_API_KEY` | Chiave API TMDB |
| `SERVER_NAME` | Nome del server nelle app |
| `PLEX_PORT` | Porta delle app Plex (32400 per impostazione predefinita) |
| `UPSTREAM_MODE` / `UPSTREAM_URL` | Proxy esterno: `socks` o `http`, e il suo indirizzo |
| `TORRENT_SERVER` | Indirizzo di un server di streaming Stremio |

## Avviare senza Docker

Servono Node.js 22.13 o successivo e FFmpeg per la conversione video.

```bash
npm install
npm start
```

Il client web di Jellyfin è incluso solo nell'immagine Docker. Altrimenti, indica la sua cartella con `WEB_DIR`. Se
FFmpeg non viene trovato, indica il percorso del suo eseguibile con `FFMPEG_PATH`.

## Limiti

- Le tracce audio, i sottotitoli integrati e i capitoli vengono letti solo nei file MKV.
- Il salto della sigla funziona solo per i titoli noti a [TheIntroDB](https://theintrodb.org).
- L'app web di Plex legge solo i video che accetta senza conversione.

## Crediti

- Temi del client web: [Abyss](https://github.com/AumGupta/abyss-jellyfin) (MIT) e
  [ElegantFin](https://github.com/lscambo13/ElegantFin) (GPL-2.0).
- Caratteri Anton e Montserrat (SIL OFL 1.1).
- Schede e immagini: [TMDB](https://www.themoviedb.org). Questo prodotto usa l'API TMDB, ma non è approvato né
  certificato da TMDB.

Stremfin non è affiliato a Jellyfin, Emby, Plex o Stremio. Non fornisce alcun contenuto: sei responsabile degli addon e
degli abbonamenti che aggiungi.
