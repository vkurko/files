---
title: UGREEN NAS
description: Install the app on a UGREEN NASync with UGOS Pro.
sidebar:
  label: UGREEN
---

:::caution[Not tested yet]
Based on UGREEN's documentation and community guides; not yet tested on a real device. If a step
doesn't match what you see, please [open an issue]({{REPO}}/issues), or let an
[AI agent](/files/install/ai-agent/) do the installation: it can adapt to your system.
:::

The DXP models (Intel CPUs) and the ARM-based DH4300 Plus support Docker. The DH2300 doesn't.

## 1. Install Docker

Open **App Center** and install **Docker**. It creates a shared folder called `docker`.

## 2. Create the folders

In **Files**, create a folder for the app, for example `docker/files`, with `cache` and `data` inside.
Shared folders are at `/volume1/<name>`, for example `/volume1/Photos`. Check the exact path in the
**Files** app (folder properties).

## 3. Find your user ID

Turn on SSH in **Control Panel → Terminal**, connect with your account and run `id`:

```sh
id
# uid=1000(alice) gid=10(admin) groups=10(admin),100(users)
```

Note the UID and GID and turn SSH off again. Your account needs read access to the photo folder (or
read/write if you want the app to organize files) and read/write on `docker/files`. UGOS uses folder permissions (ACLs):
if the app reports it can't open a folder, grant that user access to the shared folder in the
permissions settings.

## 4. Create the project

Open **Docker → Project → Create**. Name it `files`, keep the storage path in the `docker` folder, and
paste:

```yaml title="docker-compose.yml"
services:
  files:
    image: {{IMAGE}}:latest
    container_name: files
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "1000:100"                          # your uid, and the users group
    environment:
      SETUP_CODE: auto                        # the code for creating the administrator
    volumes:
      - /volume1/Photos:/files                # your photo folder
      - /volume1/docker/files/cache:/cache
      - /volume1/docker/files/data:/data
```

Click **Deploy**.

## 5. Open it

Go to `http://<nas-address>:3000` and create the administrator account right away. The page asks for the setup code: it's in `/volume1/docker/files/data/setup-code.txt` and in the container log (see [First start](/files/guides/first-start/#create-the-administrator)).

## Updating

Open the project in **Docker → Project** and use its update or rebuild action. It pulls the newer image
and recreates the container. Or, more reliably, over SSH:

```sh
cd /volume1/docker/files
sudo docker compose pull && sudo docker compose up -d
```
