---
title: Asustor
description: Install the app on an Asustor NAS with Portainer.
sidebar:
  label: Asustor
---

:::caution[Not tested yet]
Based on the Asustor and Portainer documentation and community guides; not yet tested on a real device. If a step
doesn't match what you see, please [open an issue]({{REPO}}/issues), or let an
[AI agent](/files/install/ai-agent/) do the installation: it can adapt to your system.
:::

Asustor models with an Intel CPU and the newer 64-bit ARM models (Drivestor, AS11xx, AS33xx) can run
the app. Older 32-bit ARM models can't.

## 1. Install Portainer

In **App Central**, install **Portainer CE**. It installs **Docker Engine** with it.

Open Portainer at `https://<nas-address>:19943`. On first start it asks you to create an
administrator. Recent versions instead store a generated password in `Docker/PortainerCE/portainer_password.txt`,
which you can open in **File Explorer**.

## 2. Create the folders and find your user ID

In **File Explorer**, create `Docker/files` with `cache` and `data` inside. Shared folders are at
`/volume1/<name>`, for example `/volume1/Photo`.

To find your user's UID and GID, enable SSH in **Services → Terminal**, connect as an administrator and run
`id` with your username:

```sh
id <username>
```

Give that user access to the photo folder in **Access Control → Shared Folders**: read/write if
you want the app to organize files, or read-only for [read-only mode](/files/guides/read-only/). It needs read/write on
`Docker/files` as well.

## 3. Create the stack

In Portainer, open **Stacks → Add stack**, name it `files`, choose **Web editor** and paste:

```yaml title="docker-compose.yml"
services:
  files:
    image: {{IMAGE}}:latest
    container_name: files
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "1000:100"                          # your uid:gid
    environment:
      SETUP_CODE: auto                        # the code for creating the administrator
    volumes:
      - /volume1/Photo:/files                 # your photo folder
      - /volume1/Docker/files/cache:/cache
      - /volume1/Docker/files/data:/data
```

Click **Deploy the stack**.

Docker Engine on ADM includes Compose, so you can also run `docker compose up -d` over SSH in the folder
that contains this file.

## 4. Open it

Go to `http://<nas-address>:3000` and create the administrator account right away. The page asks for the setup code: it's in `/volume1/Docker/files/data/setup-code.txt` and in the container log (see [First start](/files/guides/first-start/#create-the-administrator)).

## Updating

In Portainer: **Stacks → files → Editor → Update the stack**, with **Re-pull image and redeploy**
turned on.
