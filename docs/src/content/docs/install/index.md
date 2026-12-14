---
title: Install with Docker Compose
description: The general way to install the app, on any system with Docker.
sidebar:
  label: Docker Compose
---

:::tip[Tested]
On Debian 13 (x86-64) with Docker 29 and Docker Compose.
:::

{{NAME}} runs on any computer with Docker: a NAS, a home server, a Raspberry Pi or a virtual machine.
The image is built for 64-bit Intel/AMD (`amd64`) and 64-bit ARM (`arm64`).

This page shows the general way to install it. If your system is listed in the sidebar, follow its own
guide instead: it explains where things are in that system's interface.

## 1. Choose three folders

| Folder on your server | Mounted at | |
|---|---|---|
| Your photos, for example `/volume1/photo` | `/files` | The folder to show. It can contain any subfolders. |
| A new empty folder, for example `cache` | `/cache` | Thumbnails. Can be deleted at any time. |
| A new empty folder, for example `data` | `/data` | Accounts and settings. Back it up. |

The `cache` and `data` folders must **not** be inside the photo folder. Keep them next to the
`docker-compose.yml` file, or on a fast disk (an SSD) if you have one: thumbnails load faster from there.

## 2. Find the user who can access your photos

The app runs as a regular user inside the container, not as root. That user needs to read the photos,
and to write to them if you want to move, rename or delete files. It also needs to write to `cache` and
`data`.

On the server, run `id` with the name of the account that owns your photos:

```sh
id <username>
# uid=1026(alice) gid=100(users) groups=100(users),101(administrators)
```

Put these two numbers in `user: "UID:GID"` in the next step; in this example, `user: "1026:100"`. For
details, see [Permissions](/files/guides/permissions/).

## 3. Create docker-compose.yml

```yaml title="docker-compose.yml"
services:
  files:
    image: {{IMAGE}}:latest
    container_name: files
    restart: unless-stopped
    ports:
      - "3000:3000"            # change the first number if port 3000 is taken: "8090:3000"
    user: "1000:1000"          # UID:GID from step 2
    environment:
      SETUP_CODE: auto         # the code for creating the administrator
      CONVERT_CONCURRENCY: 2   # conversions at once; 1 on a very weak CPU
      # READ_ONLY: "true"      # browsing only: also add :ro to the photo folder below
    volumes:
      - /volume1/photo:/files  # your photo folder
      - ./cache:/cache
      - ./data:/data
```

You can mount several photo folders by placing them inside `/files`:

```yaml
    volumes:
      - /volume1/photo:/files/Photos
      - /volume1/video:/files/Videos
      - /volume1/homes/alice/Phone:/files/Phone
      - ./cache:/cache
      - ./data:/data
```

The app then shows `Photos`, `Videos` and `Phone` at the top level. Moving files between two mounts
works, but it copies the data, so it's slower than moving within one folder. Each mounted folder keeps
its own trash. New folders can't be created at the top level, since `/files` itself is then part of the
container.

## 4. Create the folders and start

```sh
mkdir -p cache data
sudo chown 1000:1000 cache data      # the same UID:GID as in the file
docker compose up -d
```

## 5. Open it

Go to `http://your-server:3000` (use the server's address, for example `http://192.168.1.10:3000`).
The first time, the app asks you to create the administrator account and enter the setup code. With
`SETUP_CODE: auto` the code is in the container log (`docker compose logs files`) and in
`data/setup-code.txt`. See [First start](/files/guides/first-start/#create-the-administrator) for the
other values.

Next steps:

- [First start](/files/guides/first-start/): accounts, the cache, and adding the app to your phone.
- [Configuration](/files/guides/configuration/): all settings.
- [HTTPS and remote access](/files/guides/https/), if you want to use it outside your home.
- [Updating](/files/guides/updating/).

:::tip[Did it work?]
A [star on GitHub]({{REPO}}) helps others find the project. If the app is useful to you, you can also
[become a sponsor]({{SPONSOR}}), with a one-time thank-you or a small monthly amount.
:::
