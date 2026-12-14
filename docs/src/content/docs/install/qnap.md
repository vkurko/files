---
title: QNAP
description: Install the app on a QNAP NAS with Container Station.
sidebar:
  label: QNAP
---

:::caution[Not tested yet]
Based on QNAP's documentation and community guides; not yet tested on a real device. If a step
doesn't match what you see, please [open an issue]({{REPO}}/issues), or let an
[AI agent](/files/install/ai-agent/) do the installation: it can adapt to your system.
:::

You need **Container Station 3**, which requires **QTS 5.1 / QuTS hero h5.1 or later**. Models with
an Intel or AMD CPU are supported. Some ARM models also get Container Station: check whether App
Center offers it for your model. Older 32-bit ARM models can't run this image.

## 1. Install Container Station

Open **App Center** and install **Container Station**. It creates a shared folder called `Container`.

## 2. Create the folders

In **File Station**, create `Container/files` with two folders inside: `cache` and `data`.

Shared folders are at `/share/<name>`, for example `/share/Multimedia` or `/share/Photos`.

## 3. Find your user ID

Enable SSH in **Control Panel → Network & File Services → Telnet / SSH**, connect and run `id` with
your username:

```sh
id <username>
# uid=1000(alice) gid=100(everyone) groups=100(everyone)
```

Use these IDs in the next step. The `admin` account is UID 0 (root). Don't use it. Create or use
an ordinary account and give it access to the photo share in **Control Panel → Privilege → Shared
Folders**: read/write if you want the app to organize files, or read-only for [read-only mode](/files/guides/read-only/).
It also needs read/write on `Container/files`. If access still fails, try group `100` (`everyone`).

## 4. Create the application

Open **Container Station → Applications → Create**. Enter the name `files` and paste:

```yaml title="docker-compose.yml"
services:
  files:
    image: {{IMAGE}}:latest
    container_name: files
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "1000:100"                         # your uid:gid from step 3
    environment:
      SETUP_CODE: auto                       # the code for creating the administrator
      CONVERT_CONCURRENCY: 2
    volumes:
      - /share/Multimedia/Photos:/files      # your photo folder
      - /share/Container/files/cache:/cache
      - /share/Container/files/data:/data
```

Click **Validate**, then **Create**.

## 5. Open it

Go to `http://<nas-address>:3000` and create the administrator account right away. The page asks for the setup code: it's in `/share/Container/files/data/setup-code.txt` and in the container log (see [First start](/files/guides/first-start/#create-the-administrator)).

QNAP's system folders, `.@__thumb` (thumbnails), `@Recycle` (the recycle bin) and
`@Recently-Snapshot`, are hidden automatically.

## Updating

Container Station may reuse the image it already has for `latest`. To update:

1. **Images** → find `{{IMAGE}}` → **Pull**.
2. **Applications** → `files` → **Recreate**.
3. Delete the old, unused image in **Images**.

To make **Recreate** always download the newest image, add `pull_policy: always` under `files:` in the
YAML.

## HTTPS

QTS has a reverse proxy in **Control Panel → Network & File Services → Network Access → Reverse
Proxy**. See [HTTPS and remote access](/files/guides/https/).
