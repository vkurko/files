---
title: ZimaOS and CasaOS
description: Install the app on ZimaOS or CasaOS by importing a compose file.
sidebar:
  label: ZimaOS / CasaOS
---

:::caution[Not tested yet]
Based on the ZimaOS and CasaOS documentation and community guides; not yet tested on a real device. If a step
doesn't match what you see, please [open an issue]({{REPO}}/issues), or let an
[AI agent](/files/install/ai-agent/) do the installation: it can adapt to your system.
:::

ZimaOS runs on 64-bit Intel/AMD machines (ZimaBoard, ZimaCube and others). CasaOS runs on top of
Debian, Ubuntu or Raspberry Pi OS. On a Raspberry Pi it needs the **64-bit** OS.

## 1. Choose the folders

On ZimaOS and CasaOS, data lives under `/DATA`: app data in `/DATA/AppData`, and your media in folders
such as `/DATA/Media` or `/DATA/Gallery`. Extra disks appear under `/media/<disk>`. Pick your photo
folder in the **Files** app and note its path.

## 2. Import the app

On the dashboard, click **+** → **Install a customized app**, then the **Import** icon at the top
right of the dialog. Paste:

```yaml title="docker-compose.yml"
services:
  files:
    image: {{IMAGE}}:latest
    container_name: files
    restart: unless-stopped
    ports:
      - "3000:3000"
    user: "1000:1000"
    environment:
      SETUP_CODE: auto                       # the code for creating the administrator
    volumes:
      - /DATA/Gallery:/files                 # your photo folder
      - /DATA/AppData/files/cache:/cache
      - /DATA/AppData/files/data:/data
```

Click **Submit**, check the settings form it fills in, and click **Install**.

## 3. Permissions

The app runs as user `1000`. That user must be able to read the photos and write to its own folders.
Over SSH:

```sh
sudo mkdir -p /DATA/AppData/files/cache /DATA/AppData/files/data
sudo chown -R 1000:1000 /DATA/AppData/files
```

Make sure user 1000 can also read the photo folder (`ls -ln /DATA/Gallery` shows the owner). Disks
formatted as exFAT or NTFS ignore ownership, so everything on them is accessible.

Even if the import drops the `user:` line, the app still runs as user `1000`: that's the default built
into the image.

## 4. Open it

Click the app's icon on the dashboard, or go to `http://<address>:3000`, and create the administrator
account right away. The page asks for the setup code. It's in `/DATA/AppData/files/data/setup-code.txt`,
which you can open in the Files app, and in the container log (**Settings → Terminal and Logs**). See
[First start](/files/guides/first-start/#create-the-administrator).

## Updating

Use the app store's update button if it offers one. Otherwise, pull the new image over SSH:

```sh
docker pull {{IMAGE}}:latest
```

Then open the app's settings on the dashboard and save them: this recreates the container with the new
image. **Settings → About** in the app shows the version it's running.
