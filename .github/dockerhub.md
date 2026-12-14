# vkurko/files

A self-hosted file browser that's great at photos. Point it at the photo and video folders you already
have on your NAS or home server, and browse them on any device. Nothing is imported, and the folder
structure stays exactly as it is.

![Folder with photos](https://raw.githubusercontent.com/vkurko/files/master/docs/src/assets/screenshots/desktop-grid-light.jpg)

**Website and install guides** for Synology, QNAP, UGREEN, TrueNAS, Unraid, ZimaOS/CasaOS and plain
Linux: **https://vkurko.github.io/files/**

- Folder tree, tiles or a list; thumbnails for photos and videos, made on demand
- Full-screen viewer with swipe and zoom; HEIC and TIFF converted on the fly; built-in video player
- PDF, text, Markdown and CSV in the same viewer
- Move, copy, rename, delete, drag and drop; a trash you can restore from
- Accounts: each user sees all files or only chosen folders, view only or can change
- Works on phones and installs as an app; light and dark themes
- Read-only mode, if the app should never change anything

The app never changes your files on its own. Thumbnails go into a separate cache folder, and accounts and
settings into a small database in the data folder.

## Quick start

```yaml
services:
  files:
    image: vkurko/files:latest
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "1000:1000"            # a user that can read your photos
    environment:
      SETUP_CODE: auto           # the code for creating the administrator
    volumes:
      - /volume1/photos:/files   # your photo folder
      - ./cache:/cache           # thumbnails: safe to delete
      - ./data:/data             # accounts and settings: back this up
```

Create `cache` and `data`, owned by the same user, then run `docker compose up -d` and open
`http://your-server:3000`. The first page creates the administrator and asks for the setup code: it's in
the container log and in `data/setup-code.txt`.

All settings: [Configuration](https://vkurko.github.io/files/guides/configuration/).

## Tags

- `latest`: the latest release
- `0.1.0`, `0.1` and so on: a specific release, or the latest one of a minor version
- Images for `linux/amd64` and `linux/arm64`

## Source and license

Source code: https://github.com/vkurko/files. License: [AGPL-3.0](https://github.com/vkurko/files/blob/master/LICENSE).
