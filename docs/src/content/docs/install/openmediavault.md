---
title: OpenMediaVault
description: Install the app on OpenMediaVault with the compose plugin.
sidebar:
  label: OpenMediaVault
---

:::caution[Not tested yet]
Based on the OpenMediaVault and omv-extras documentation and community guides; not yet tested on a real device. If a step
doesn't match what you see, please [open an issue]({{REPO}}/issues), or let an
[AI agent](/files/install/ai-agent/) do the installation: it can adapt to your system.
:::

This works on **OpenMediaVault 7 and 8**, on 64-bit Intel/AMD or ARM (for example a Raspberry Pi 4 or 5
with a 64-bit OS). OMV 7 on 32-bit ARM (`armhf`) can't run this image.

## 1. Install Docker and the compose plugin

1. Install **omv-extras** if you haven't already (see the [omv-extras wiki](https://wiki.omv-extras.org/)).
2. **System → omv-extras**: check **Docker repo** and save.
3. **System → Plugins**: install **openmediavault-compose**.
4. **Storage → Shared Folders**: create the folders `compose` and `appdata` on a data disk with ext4
   or another Linux file system (not a USB stick, not NTFS).
5. **Services → Compose → Settings**: set **Compose Files** to `compose` and **Data** to `appdata`,
   and save.

## 2. Create a user for apps

The omv-extras guide recommends a dedicated account for containers. Create one in **Users → Users**,
for example `appuser`, and give it access to the photo folder in **Storage → Shared Folders →
Permissions**: read/write if you want the app to organize files, or read-only for [read-only mode](/files/guides/read-only/).
It needs read/write on `appdata` too.

Its UID and GID are shown in the users list (turn on those columns if they're hidden). The `users` group is `100`.
Don't use root or OMV's own admin account.

## 3. Add the compose file

Copy the absolute path of your photo folder from **Storage → Shared Folders** (it looks like
`/srv/dev-disk-by-uuid-…/Photos`). Then **Services → Compose → Files → Add**, name it `files`, and
paste:

```yaml title="files.yml"
services:
  files:
    image: {{IMAGE}}:latest
    container_name: files
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "1001:100"                                    # appuser's uid and the users group
    environment:
      SETUP_CODE: auto                                  # the code for creating the administrator
    volumes:
      - /srv/dev-disk-by-uuid-XXXX/Photos:/files
      - /srv/dev-disk-by-uuid-XXXX/appdata/files/cache:/cache
      - /srv/dev-disk-by-uuid-XXXX/appdata/files/data:/data
```

Create `appdata/files/cache` and `appdata/files/data` first, owned by that user:

```sh
mkdir -p /srv/dev-disk-by-uuid-XXXX/appdata/files/{cache,data}
chown -R 1001:100 /srv/dev-disk-by-uuid-XXXX/appdata/files
```

Save, select the file and click **Up**.

## 4. Open it

Go to `http://<omv-address>:3000` and create the administrator account right away. The page asks for the setup code: it's in `/srv/dev-disk-by-uuid-XXXX/appdata/files/data/setup-code.txt` and in the container log (see [First start](/files/guides/first-start/#create-the-administrator)).

## Updating

In **Services → Compose → Files**, select `files`, click **Pull**, then **Up**. A scheduled task with
the **Update** action in **Services → Compose → Schedule** can do this automatically.
