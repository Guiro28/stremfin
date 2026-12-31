<p align="center"><img src="public/admin/icon.svg" width="112" alt="Stremfin"></p>

<h1 align="center">Stremfin</h1>

<p align="center">Tus addons de Stremio y tu TV en directo en las apps de <b>Jellyfin</b>, <b>Emby</b> y <b>Plex</b>.</p>

<p align="center"><a href="README.md">Français</a> · <a href="README.en.md">English</a> · <b>Español</b> · <a href="README.de.md">Deutsch</a> · <a href="README.it.md">Italiano</a></p>

<p align="center"><a href="https://discordapp.com/invite/ZhWvKVmTuh">Discord</a> · <a href="CHANGELOG.md">Historial de versiones (en francés)</a></p>

Stremfin es un servidor multimedia que alojas tú mismo. No almacena películas: obtiene las fichas de TMDB y los
vídeos de tus addons, y los presenta a las apps como un verdadero servidor Jellyfin, Emby o Plex.

## Capturas de pantalla

Aquí la interfaz aparece en francés; también está disponible en español.

<table>
  <tr>
    <td width="50%"><a href=".github/captures/web-accueil.webp"><img src=".github/captures/web-accueil.webp" alt="Cliente web: inicio"></a><br><sub>Cliente web: inicio</sub></td>
    <td width="50%"><a href=".github/captures/web-collections.webp"><img src=".github/captures/web-collections.webp" alt="Cliente web: colecciones"></a><br><sub>Cliente web: colecciones</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/admin-tableau-de-bord.webp"><img src=".github/captures/admin-tableau-de-bord.webp" alt="Administración: panel"></a><br><sub>Administración: panel</sub></td>
    <td width="50%"><a href=".github/captures/admin-bibliotheques.webp"><img src=".github/captures/admin-bibliotheques.webp" alt="Administración: bibliotecas"></a><br><sub>Administración: bibliotecas</sub></td>
  </tr>
  <tr>
    <td width="50%"><a href=".github/captures/profils.webp"><img src=".github/captures/profils.webp" alt="Perfiles"></a><br><sub>Perfiles</sub></td>
    <td width="50%"><a href=".github/captures/profil-preferences.webp"><img src=".github/captures/profil-preferences.webp" alt="Preferencias de un perfil"></a><br><sub>Preferencias de un perfil</sub></td>
  </tr>
</table>

## Funciones

- **Una sola cuenta para todas las apps**: la reanudación, los títulos vistos y los favoritos te siguen de un
  dispositivo a otro.
- **Bibliotecas**: 22 bibliotecas listas para usar (Streaming, Géneros, Sagas, Marvel, Estudios, Kids…), y las tuyas,
  a partir de listas de TMDB o de los catálogos de tus addons. Cada perfil puede tener las suyas.
- **Elección de la versión**: por calidad o por release, con tus idiomas preferidos primero y un tamaño máximo por
  calidad.
- **Reproducción**: pistas de audio, subtítulos y capítulos, saltar la intro y los créditos, conversión de vídeo si la
  app no puede leer el archivo (tarjeta gráfica o procesador).
- **TV en directo**: cuentas Xtream Codes, listas M3U y portales Stalker, con guía, repetición, grabaciones, películas
  y series.
- **Inicio personalizable**: Continuar viendo, Top 10, tendencias, nuevos episodios, banner…
- **Seguimiento**: Trakt, Simkl y Scrob en ambos sentidos, e importación del historial de Nuvio.
- **Perfiles e invitaciones**: una cuenta por persona, configuración guiada, aplicaciones para descargar.
- **Administración**: interfaz web en 5 idiomas, estadísticas, estado del servidor, registro y copias de seguridad
  automáticas.

## Instalación

Con Docker (amd64 y arm64):

```bash
mkdir stremfin && cd stremfin
curl -fsSLO https://raw.githubusercontent.com/Guiro28/stremfin/main/docker-compose.yml
docker compose up -d
```

Después abre `http://IP-DEL-SERVIDOR:8096` y crea la cuenta de administrador. Todo lo demás se ajusta en la interfaz.

| Puerto | Uso |
| --- | --- |
| `8096` | Apps de Jellyfin y Emby, interfaz web |
| `32400` | Apps de Plex |
| `7359/udp` | Detección automática en la red local |

Los datos están en `./data`. Para convertir los vídeos con la tarjeta gráfica, sigue los comentarios de
[`docker-compose.yml`](docker-compose.yml) (en francés).

**Actualización**:

```bash
docker compose pull && docker compose up -d
```

## Primeros pasos

1. **TMDB**: añade una clave API gratuita ([themoviedb.org](https://www.themoviedb.org/settings/api)) en
   *Ajustes → Metadatos*. Proporciona las fichas en tu idioma y llena las bibliotecas.
2. **Addons**: añade la dirección de tus addons de Stremio en *Addons* y elige los perfiles que los usan.
3. **Bibliotecas**: elige las que quieres mostrar en *Bibliotecas*.
4. **TV en directo** (opcional): añade tu suscripción en *TV en directo*.
5. **Perfiles**: crea un perfil por persona, o envía un enlace de invitación, en *Perfiles*.

### Ruta del vídeo

Se elige para cada addon y cada perfil:

| Modo | El vídeo pasa por |
| --- | --- |
| Sin proxy | la app, que lee directamente la fuente |
| Proxy interno | el servidor, con su dirección IP |
| Proxy externo | un proxy SOCKS5 o HTTP, configurado en *Ajustes → Reproducción y red* |

Las fuentes de servicios debrid funcionan directamente. Para los torrents sin debrid hace falta un servidor de
streaming de Stremio (consulta `docker-compose.yml`).

## Conectar las apps

### Jellyfin y Emby

Introduce la dirección del servidor y después el nombre y la contraseña del perfil. En las apps de Jellyfin también
funciona **Quick Connect**: escribe el código que muestra la app en `http://IP-DEL-SERVIDOR:8096/pin`.

El cliente web de Jellyfin está incluido, en `http://IP-DEL-SERVIDOR:8096/web`.

### Plex

1. En *Apps de Plex*, activa las apps de Plex y haz clic en **Vincular a mi cuenta de Plex**.
2. Stremfin aparece entonces entre los servidores de tu cuenta de Plex.
3. Para otra persona, vincula su cuenta de Plex a su perfil (pestaña *Iniciar sesión*).
4. Para ver contenido fuera de casa, añade tu dirección pública en *Direcciones adicionales*.

Se aplican las reglas de Plex: una cuenta por persona, y un Plex Pass o un Remote Watch Pass para ver contenido fuera
de casa.

## Acceso desde Internet

Coloca Stremfin detrás de un reverse proxy HTTPS y rellena la URL pública en *Ajustes → Servidor*.
Ejemplo con Caddy:

```
stremfin.midominio.com {
    reverse_proxy localhost:8096
}
```

## Variables de entorno

Todas son opcionales.

| Variable | Función |
| --- | --- |
| `TZ` | Zona horaria, por ejemplo `Europe/Madrid` (horas de la repetición y de las grabaciones) |
| `PORT` | Puerto HTTP (8096 por defecto) |
| `DATA_DIR` | Carpeta de datos |
| `LOG_REQUESTS` | `1` para anotar cada petición de las apps en el registro |

Estas solo sirven en el primer arranque; después todo se cambia en la interfaz:

| Variable | Función |
| --- | --- |
| `AUTH_USER` / `AUTH_PASS` | Cuenta de administrador |
| `TMDB_API_KEY` | Clave API de TMDB |
| `SERVER_NAME` | Nombre del servidor en las apps |
| `PLEX_PORT` | Puerto de las apps de Plex (32400 por defecto) |
| `UPSTREAM_MODE` / `UPSTREAM_URL` | Proxy externo: `socks` o `http`, y su dirección |
| `TORRENT_SERVER` | Dirección de un servidor de streaming de Stremio |

## Ejecutar sin Docker

Se necesita Node.js 22.13 o posterior, y FFmpeg para la conversión de vídeo.

```bash
npm install
npm start
```

El cliente web de Jellyfin solo está incluido en la imagen de Docker. Si no, indica su carpeta con `WEB_DIR`. Si no se
encuentra FFmpeg, indica la ruta de su ejecutable con `FFMPEG_PATH`.

## Limitaciones

- Las pistas de audio, los subtítulos integrados y los capítulos solo se leen en los archivos MKV.
- Saltar la intro solo funciona con los títulos que conoce [TheIntroDB](https://theintrodb.org).
- La app web de Plex solo reproduce los vídeos que acepta sin conversión.

## Créditos

- Temas del cliente web: [Abyss](https://github.com/AumGupta/abyss-jellyfin) (MIT) y
  [ElegantFin](https://github.com/lscambo13/ElegantFin) (GPL-2.0).
- Fuentes Anton y Montserrat (SIL OFL 1.1).
- Fichas e imágenes: [TMDB](https://www.themoviedb.org). Este producto utiliza la API de TMDB, pero no está avalado ni
  certificado por TMDB.

Stremfin no está afiliado a Jellyfin, Emby, Plex ni Stremio. No proporciona ningún contenido: eres responsable de los
addons y las suscripciones que añades.
