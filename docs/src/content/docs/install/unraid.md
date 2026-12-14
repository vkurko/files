---
title: Unraid
description: Install the app on Unraid.
sidebar:
  label: Unraid
---

:::caution[Not tested yet]
Based on Unraid's documentation and community guides; not yet tested on a real device. If a step
doesn't match what you see, please [open an issue]({{REPO}}/issues), or let an
[AI agent](/files/install/ai-agent/) do the installation: it can adapt to your system.
:::

Unraid 7 can run the app with its built-in Docker manager. Docker Compose needs a plugin, so the
simplest way is to add the container in the **Docker** tab.

## The Docker tab

1. Open **Docker → Add Container** and switch on **Advanced View** (top right).
2. Fill in:
   - **Name:** `files`
   - **Repository:** `{{IMAGE}}:latest`
   - **Network Type:** `bridge`
   - **Extra Parameters:** `--user 99:100`
3. With **Add another Path, Port, Variable, Label or Device**, add:

| Config Type | Name | Container | Host | Access |
|---|---|---|---|---|
| Port | Web UI | `3000` | `3000` | |
| Path | Photos | `/files` | `/mnt/user/photos` | Read/Write, or Read Only |
| Path | Cache | `/cache` | `/mnt/user/appdata/files/cache` | Read/Write |
| Path | Data | `/data` | `/mnt/user/appdata/files/data` | Read/Write |
| Variable | Setup code | Key `SETUP_CODE` | Value `auto` | |

4. Optionally add a **Variable** `CONVERT_CONCURRENCY` with the value `2`, or `READ_ONLY` = `true`
   if you mounted the photos read-only.
5. Click **Apply**.

Then open `http://<server>:3000` and create the administrator account right away. The page asks for the setup code: it's in `/mnt/user/appdata/files/data/setup-code.txt` and in the container log (see [First start](/files/guides/first-start/#create-the-administrator)).

`99:100` is `nobody:users`, the account that owns user shares and `appdata` on Unraid. If thumbnails or
accounts can't be saved, fix the ownership of the appdata folder:

```sh
chown -R nobody:users /mnt/user/appdata/files
```

Keep `appdata` on a cache pool or an SSD if you have one: the thumbnail cache is read constantly.

## With Docker Compose

Install the **Compose Manager Plus** plugin from **Apps**, then go to **Docker → Compose → Add Stack**,
paste the file, and click **Compose Up**:

```yaml title="docker-compose.yml"
services:
  files:
    image: {{IMAGE}}:latest
    container_name: files
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "99:100"
    environment:
      SETUP_CODE: auto   # the code for creating the administrator
    volumes:
      - /mnt/user/photos:/files
      - /mnt/user/appdata/files/cache:/cache
      - /mnt/user/appdata/files/data:/data
```

Use absolute paths. Stacks are stored on the USB flash drive, so `./cache` would end up there.

## Hidden folders

The **Recycle Bin** plugin creates `.Recycle.Bin` in shares. It starts with a dot, so it's already
hidden.

## Updating

- Docker tab: click **Check for Updates**, then **apply update** next to the container.
- Compose Manager Plus: **Update Stack**.
