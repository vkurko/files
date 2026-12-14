---
title: Linux and Raspberry Pi
description: Install the app on a Linux server or a Raspberry Pi with Docker.
sidebar:
  label: Linux / Raspberry Pi
---

:::tip[Tested]
On Debian 13 (x86-64) with Docker 29. The Raspberry Pi part is not tested yet.
:::

Any 64-bit Linux with Docker works: Debian, Ubuntu, Fedora, Raspberry Pi OS and others, on Intel/AMD
(`amd64`) or ARM (`arm64`).

## Raspberry Pi

Use the **64-bit** Raspberry Pi OS. This works on the Pi 3, 4, 5, 400, 500 and Zero 2 W. Check with:

```sh
dpkg --print-architecture     # must print arm64
```

(`uname -m` can show `aarch64` even on the 32-bit OS, so don't rely on it.) The 32-bit OS
(`armhf`) can't run this image.

A Pi 4 or 5 handles thumbnails fine. Keep `CONVERT_CONCURRENCY` at 1 or 2, and put `cache` on an SSD
rather than the SD card if you can.

## 1. Install Docker

Follow Docker's instructions for your system:
[Debian](https://docs.docker.com/engine/install/debian/) (also for Raspberry Pi OS 64-bit),
[Ubuntu](https://docs.docker.com/engine/install/ubuntu/),
[Fedora](https://docs.docker.com/engine/install/fedora/). For a home server, the convenience script is
fine too:

```sh
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER     # use docker without sudo; log out and back in
```

## 2. Create the compose file

```sh
mkdir -p ~/files/cache ~/files/data && cd ~/files
id                                  # uid=1000(pi) gid=1000(pi) ...
```

```yaml title="~/files/docker-compose.yml"
services:
  files:
    image: {{IMAGE}}:latest
    container_name: files
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "1000:1000"                 # from `id`
    environment:
      SETUP_CODE: auto                # the code for creating the administrator
    volumes:
      - /srv/photos:/files            # your photo folder
      - ./cache:/cache
      - ./data:/data
```

## 3. Start

```sh
docker compose up -d
```

Open `http://<server-address>:3000` and create the administrator account right away. The page asks for the setup code: `docker compose logs files` shows it, and it's also in `data/setup-code.txt` (see [First start](/files/guides/first-start/#create-the-administrator)).

:::note[Firewall]
Ports published by Docker bypass `ufw` and `firewalld` rules. If the server is reachable from the
internet, don't publish port 3000 there: see [HTTPS and remote access](/files/guides/https/).
:::

## Updating

```sh
cd ~/files
docker compose pull && docker compose up -d
docker image prune -f
```
