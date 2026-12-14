---
title: Updating and backup
description: Getting a new version, and what to back up.
---

## Update

In the folder with `docker-compose.yml`:

```sh
docker compose pull
docker compose up -d
docker image prune -f      # optional: removes the old image
```

Your accounts, settings and thumbnails are kept: they live in `data` and `cache`, outside the container.
NAS container apps have their own update button, described in each [install guide](/files/install/).

To stay on a specific version, use its tag instead of `latest`, for example `image: {{IMAGE}}:0.1.0`.
**Settings → About** shows the version you're running.

## Backup

- **`data`** holds accounts and settings: include it in your NAS backup. It is small.
- **`cache`** doesn't need a backup. If it's lost, thumbnails are regenerated.
- **Your photos:** the app doesn't change them unless you do, so your existing photo backup still covers
  them. The trash is in `/files/.trash`, inside your photo folder (or in each folder mounted inside
  `/files`).
