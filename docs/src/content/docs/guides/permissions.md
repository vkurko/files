---
title: Permissions
description: Which user the app runs as and why it matters.
---

The container runs as an ordinary user, never as root. The user ID and group ID come from the
`user: "UID:GID"` line in `docker-compose.yml`. Without that line, the app runs as `1000:1000`.

The app can then do exactly what that user can do on your server:

| To | That user needs |
|---|---|
| Show photos | Read access to the photo folder |
| Move, rename, delete | Write access to the photo folder |
| Generate thumbnails | Write access to `cache` |
| Store accounts | Write access to `data` |

## Finding your UID and GID

Pick the account that already owns your photos, usually your own NAS account, and run:

```sh
id <username>
```

```
uid=1026(alice) gid=100(users) groups=100(users),101(administrators)
```

Use `user: "1026:100"`. The install guide for your system shows where to find these IDs.

## Make cache and data writable

Create the folders and make the same user their owner:

```sh
mkdir -p cache data
sudo chown 1026:100 cache data
```

## Common symptoms

- **The page says it cannot open the folder, or folders appear empty:** the user can't read the photos.
- **Every thumbnail shows a crossed-out picture:** the user can't write to `cache`.
- **The container restarts over and over, and its log mentions `/data`:** the user can't write to `data`.
- **Moving or deleting fails, and the log says "permission denied":** the user can read the photos
  but not write to them. Either give it write access or use [read-only mode](/files/guides/read-only/).

Check the log with `docker compose logs files` or in your NAS's container app.
