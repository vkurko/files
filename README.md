<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/logo-dark.svg">
    <img alt="vkurko/files" src="docs/src/assets/logo-light.svg" width="320">
  </picture>
</p>

A fast web file browser that's great at photos, for the photo and video folders on your NAS or home
server.
Website and install guides: **https://vkurko.github.io/files/**

<a href="https://vkurko.github.io/files/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/screenshots/desktop-grid-dark.jpg">
    <img alt="Folder with photos" src="docs/src/assets/screenshots/desktop-grid-light.jpg" width="100%">
  </picture>
</a>

**Your folder structure is yours.** No import, no catalog of your library, no reorganizing, no sidecar
files: the app never changes anything on its own. Files change only when you move, copy, rename, delete
or create something yourself (or not at all with `READ_ONLY=true`). Thumbnails and previews go into a
separate cache folder that you can clear from Settings or delete at any time. Accounts, settings and the
trash index live in a small SQLite file in the data folder.

- Folder tree in a sidebar (a drawer on phones), tiles or a list, sorting by name (natural: `IMG_2`
  before `IMG_10`), date or size
- Thumbnails for photos and videos, generated on demand, on-screen first
- Full-screen viewer with swipe, zoom and keyboard navigation; full screen for any file
- HEIC/HEIF (iPhone photos) and TIFF are converted on the fly; large photos open as a quick preview with
  an "original" button
- Built-in video player with seeking, zoom and sound control (no transcoding)
- PDF, text, Markdown and CSV files open in the same viewer
- Details for files and folders: dimensions, duration, camera data, location
- Select (long-press on phones, Ctrl/Cmd/Shift-click or a selection box on desktop), move, copy, rename,
  delete, create folders, drag files onto a folder; name conflicts ask whether to skip or keep both
- Trash with restore and a configurable retention period
- Accounts: administrators and users; each user sees all files or only chosen folders, view only or
  can change, per folder
- Settings: cache size, remove unused thumbnails or clear the cache
- Hides NAS system folders (`@eaDir`, `#recycle`, `.DS_Store`, …)
- Light and dark themes; works on phones and installs as an app
- Small Docker image: Node + libvips + ffmpeg, no `node_modules` at runtime

## Run with Docker

```yaml
# docker-compose.yml
services:
  files:
    image: vkurko/files:latest   # or build: . to build from this repository
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "1000:1000"          # needs access to the photos and write access to the cache
    environment:
      SETUP_CODE: auto         # code for creating the first administrator
    volumes:
      - /volume1/photos:/files      # add :ro and READ_ONLY=true for browsing only
      - ./cache:/cache              # thumbnails: safe to delete
      - ./data:/data                # accounts, trash index, settings: back this up
```

```sh
docker compose up -d
```

Open http://your-server:3000.

On first start there is no account yet: open the app in a browser and create the administrator. The page
asks for the setup code, which the app prints to the log (`docker compose logs files`) and saves in
`data/setup-code.txt`.

## Configuration

| Variable | Default | |
|---|---|---|
| `FILES_ROOT` | — (Docker: `/files`) | Folder to browse. Changed only by your own actions. |
| `CACHE_ROOT` | — (Docker: `/cache`) | Thumbnails and previews. Safe to delete. Must be outside `FILES_ROOT`. |
| `DATA_ROOT` | — (Docker: `/data`) | Accounts, sessions, trash index, settings (SQLite). Back it up. Outside `FILES_ROOT` and `CACHE_ROOT`. |
| `SETUP_CODE` | — (Docker: `auto`) | Code needed to create the first administrator: `auto` (generated, in the log and `DATA_ROOT/setup-code.txt`), `off` (no code) or your own code of at least 8 characters. |
| `READ_ONLY` | `false` | Disable moving, copying, renaming, deleting, creating folders and changing the trash. |
| `PORT` | `3000` | |
| `HOST` | `0.0.0.0` | |
| `CONVERT_CONCURRENCY` | `1–2` | Simultaneous vips/ffmpeg processes. Keep low on weak CPUs. |
| `SHOW_DOTFILES` | `false` | Show names starting with a dot. |
| `HIDDEN_NAMES` | NAS system folders | Comma-separated names to hide (replaces the built-in list). |

## Development

Requirements: Node 22.9+, pnpm, and on PATH `vipsthumbnail`/`vipsheader` (libvips with HEIF support) and `ffmpeg`.
On macOS: `brew install vips ffmpeg`.

```sh
pnpm install
cp .env.example .env   # set FILES_ROOT, CACHE_ROOT and DATA_ROOT
pnpm dev               # http://localhost:5173 (Vite) → proxies /api to the server
pnpm test              # server unit and integration tests (need vips and ffmpeg)
pnpm check             # type check
pnpm build && pnpm start
```

### Layout

```
server/   API (Hono on Node): accounts, listing, thumbnails/previews, file streaming, file operations, trash
web/      UI (React, Vite, Tailwind, PhotoSwipe)
shared/   Types used by both
```

API:

- `GET /api/session`, `POST /api/setup {username, password, code}|login|logout|password` — accounts and sign-in
- `GET|POST /api/users`, `PATCH|DELETE /api/users/:id` — user management (administrators)
- `GET /api/info`, `PUT /api/settings` — version, read-only flag, trash retention
- `GET /api/list?path=` — folder contents
- `GET /api/thumb?path=&v=<mtime>` — WebP thumbnail, short side 320px
- `GET /api/preview?path=&v=<mtime>` — WebP preview, up to 2560px
- `GET /api/file?path=[&download]` — original file, supports `Range`
- `GET /api/tree?path=` — subfolders only, for the sidebar
- `GET /api/details?path=` — dimensions, duration, camera data, location; item count for folders
- `POST /api/mkdir {path, name}`, `POST /api/rename {path, name}`, `POST /api/delete {paths}` (to the trash)
- `POST /api/move|copy {paths, dest, onConflict: ask|skip|rename}` — `ask` answers 409 with the taken names and changes nothing
- `GET /api/trash`, `POST /api/trash/restore|purge`, `GET /api/trash/thumb|preview|file|details?id=`
- `GET /api/cache`, `POST /api/cache/cleanup {mode: unused|all}`

Requests that change anything must be JSON and same-origin (checked with `Sec-Fetch-Site`), so other
websites can't make your browser move files.

Cached variants mirror the source file's mtime; a changed source is reconverted on the next request.

## Contributing

Reports from real installs, bug reports and ideas are welcome in
[issues](https://github.com/vkurko/files/issues). For pull requests, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[GNU Affero General Public License v3.0](LICENSE). You can use, change and share the app freely; if you
distribute a changed version or run it as a service for others, you must publish your changes under the
same license.
