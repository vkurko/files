---
title: Configuration
description: Environment variables and folders.
---

Settings are environment variables, set under `environment:` in `docker-compose.yml`. After changing
them, run `docker compose up -d` again. `true` must be written in lowercase. If `PORT` or
`CONVERT_CONCURRENCY` isn't a valid number, or `SETUP_CODE` is missing or too short, the app refuses to
start and the log says why.

| Variable | Default | |
|---|---|---|
| `SETUP_CODE` | `auto` | The code needed to create the first administrator: `auto` (generated, shown in the log and saved in `data/setup-code.txt`), `off` (no code) or your own code of at least 8 characters. See [First start](/files/guides/first-start/#create-the-administrator). |
| `READ_ONLY` | `false` | `true` turns off moving, copying, renaming, deleting, creating folders and changing the trash. See [Read-only mode](/files/guides/read-only/). |
| `CONVERT_CONCURRENCY` | 1 or 2, depending on the CPU | How many thumbnails and previews are generated at once. Use `1` on a very weak CPU, more on a strong one. |
| `SHOW_DOTFILES` | `false` | `true` shows files and folders whose names start with a dot. |
| `HIDDEN_NAMES` | NAS system folders | Comma-separated names to hide anywhere in the tree. Replaces the built-in list, so include its entries if you still want them hidden. |
| `PORT` | `3000` | The port inside the container. You rarely need to change it; change the host side of `ports:` instead. |
| `HOST` | `0.0.0.0` | The address the server listens on inside the container. Leave it as is in Docker. |

The built-in hidden list is:

```
@eaDir, #recycle, #snapshot, .@__thumb, @Recycle, @Recently-Snapshot,
$RECYCLE.BIN, System Volume Information, lost+found, Thumbs.db, desktop.ini
```

It also hides the invisible `Icon` files macOS leaves in folders with a custom icon. Names starting
with a dot, such as Unraid's `.Recycle.Bin`, are hidden anyway unless `SHOW_DOTFILES` is `true`.

For example, to also hide every folder named `Private`:

```yaml
    environment:
      HIDDEN_NAMES: "@eaDir,#recycle,#snapshot,.@__thumb,@Recycle,@Recently-Snapshot,$$RECYCLE.BIN,System Volume Information,lost+found,Thumbs.db,desktop.ini,Private"
```

In `docker-compose.yml`, a `$` must be written as `$$`.

## Folders

| Path in the container | |
|---|---|
| `/files` | The folder the app shows. Mount several folders under it (`/files/Photos`, `/files/Videos`) to show them side by side. |
| `/cache` | Thumbnails and previews. Must be outside `/files`. |
| `/data` | The database: accounts, sessions, settings, the trash list. Must be outside `/files` and `/cache`. |

The app refuses to start if these folders overlap. This way, clearing the cache can never touch your photos.

## Port

To use another port, change the first number in `ports:`. For `http://your-server:8090`:

```yaml
    ports:
      - "8090:3000"
```
