---
title: Instructions for AI agents
description: How an AI agent should install the app for a user. Plain steps, safety rules and checks.
sidebar:
  label: For AI agents
---

This page is written for AI agents asked to install {{NAME}}. People can read it too: it describes
exactly what the agent will do. The full documentation is available as plain text at
[/files/llms-full.txt](/files/llms-full.txt), with an index at [/files/llms.txt](/files/llms.txt).

## What you are installing

- One container from the image `{{IMAGE}}:latest` (`amd64` and `arm64`; no 32-bit ARM).
- It listens on port `3000` and runs as a non-root user (`1000:1000` unless `user:` is set).
- Three bind mounts:
  - `/files`: the user's photos. Read-write, or `:ro` together with `READ_ONLY=true`.
  - `/cache`: thumbnails. Writable, can be deleted at any time.
  - `/data`: SQLite database with accounts. Writable, must be backed up.
- `/cache` and `/data` must not be inside `/files` or inside each other, or the app will refuse to start.
- The app writes into `/files` only when a user moves, copies, renames, deletes or creates something.
  Deleted items go to `/files/.trash`.

## Rules

1. **Ask before every change** on the user's server: creating folders, writing files, pulling images,
   starting containers, installing packages. Show the exact command or file first. Reading
   (`id`, `ls`, `docker ps`, `cat /etc/os-release`) is fine without asking.
2. **Never change the ownership or permissions of the photo folder** or anything in it: no `chown`,
   `chmod`, `setfacl` there, recursive or not. If the app's user can't read it, choose a `user:` that
   can, or explain to the user how to grant access in their NAS interface.
3. **Don't touch other containers, compose projects, services, firewall or network settings.**
   If port 3000 is taken, use another host port (`"8090:3000"`); don't stop whatever is using it.
4. **Don't install Docker or other packages** without asking. On a NAS, Docker comes from the vendor's
   app store: tell the user which package to install.
5. **Don't expose the app to the internet**: no router port forwarding, no tunnels, unless the user
   explicitly asks. For remote access, point the user to [HTTPS and remote access](/files/guides/https/).
6. Don't use `sudo` or root unless the step needs it and the user agrees.
7. If unsure, stop and ask. A half-finished installation is fine; a damaged photo library is not.

## Steps

### 1. Look at the system

```sh
cat /etc/os-release; uname -m; dpkg --print-architecture 2>/dev/null
docker version --format '{{.Server.Version}}'; docker compose version
docker ps --format '{{.Names}}\t{{.Ports}}'
```

Identify the platform (Synology DSM, QNAP, Unraid, TrueNAS, OpenMediaVault, UGREEN, Asustor, ZimaOS,
CasaOS, Proxmox, plain Linux) and read its page under [Install](/files/install/). Those pages list paths,
user IDs and pitfalls for each platform. Several are not tested on real hardware, so trust what you see
over what they say.

Stop if the architecture is 32-bit ARM (`armhf`, `armv7l`): the image won't run.

### 2. Ask the user

- Which folder holds the photos (a host path)? Several folders are fine: mount them as
  `/files/<Name>`.
- Should the app be able to change files, or only show them (read-only)? Suggest read-only if the folder
  is synced both ways with phones (see [Read-only mode](/files/guides/read-only/)).
- Where to put the app's folders. Default: next to other compose projects, for example
  `/volume1/docker/files` on Synology or `~/files` on Linux.

### 3. Choose the user

Find who owns the photos and who can read them:

```sh
ls -ln <photo-folder> | head
id <username>
```

Use the UID and GID of the user's own account, one that has access to the photos, as `user: "UID:GID"`. Platform defaults:
Unraid `99:100`, TrueNAS apps `568:568`, Synology first user usually `1026:100`. Never use `0:0`.

Check that this user can read the photos, and write to them if the app should change files. If it can't,
stop and tell the user what access to grant. Don't change it yourself (rule 2).

### 4. Write the compose file

```yaml
services:
  files:
    image: {{IMAGE}}:latest
    container_name: files
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "UID:GID"
    environment:
      SETUP_CODE: auto            # the code for creating the administrator
      CONVERT_CONCURRENCY: 2      # 1 on a weak CPU or with little RAM
      # READ_ONLY: "true"         # if read-only; then also add :ro below
    volumes:
      - /path/to/photos:/files
      - /path/to/app/cache:/cache
      - /path/to/app/data:/data
```

Use absolute host paths: some NAS interfaces store compose files in unexpected places. Create `cache`
and `data` and make the chosen user their owner (this is the app's own folder, so `chown` is allowed here).
On NAS systems with a container UI (Synology Container Manager, QNAP Container Station, TrueNAS apps,
Portainer), prefer telling the user how to create the project there, so they can manage it later. Or
ask whether a plain `docker compose` project is fine.

### 5. Start and check

```sh
docker compose up -d
docker compose logs --tail 50 files
curl -s http://127.0.0.1:3000/api/session
```

The last command must print `{"user":null,"setupRequired":true,"setupCode":"auto"}`. If the container keeps restarting, the log
shows why. It's usually a folder that isn't writable, or overlapping folders. See
[Troubleshooting](/files/guides/troubleshooting/).

### 6. Hand off

Tell the user:

- the address: `http://<server-ip>:<port>`;
- the setup code: the `Setup code:` line in the log (it's also in `data/setup-code.txt`);
- to open the address **now** and create the administrator account with that code;
- where the compose file is and how to update: `docker compose pull && docker compose up -d`;
- that the `data` folder should be in their backups.
