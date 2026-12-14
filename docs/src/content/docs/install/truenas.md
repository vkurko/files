---
title: TrueNAS
description: Install the app on TrueNAS Community Edition (SCALE) as a custom app.
sidebar:
  label: TrueNAS
---

:::caution[Not tested yet]
Based on TrueNAS's documentation and community guides; not yet tested on a real device. If a step
doesn't match what you see, please [open an issue]({{REPO}}/issues), or let an
[AI agent](/files/install/ai-agent/) do the installation: it can adapt to your system.
:::

This guide is for **TrueNAS Community Edition / SCALE 25.04 and later**, which run apps with Docker.
TrueNAS CORE (FreeBSD) isn't supported.

## 1. Choose the apps pool

If you haven't used apps yet, open **Apps → Configuration → Choose Pool** and pick a pool.

## 2. Create datasets for the cache and data

In **Datasets**, create a dataset for the app, for example `tank/apps/files`, and inside it `cache` and
`data`. For each one choose **Dataset Preset: Apps**. This gives the TrueNAS `apps` user (UID and GID
`568`) write access.

Don't put them inside `ix-apps`: that folder belongs to TrueNAS.

## 3. Give the apps user access to your photos

Your photo dataset, for example `/mnt/tank/photos`, is probably shared over SMB and has its own
permissions. Open **Datasets → (photo dataset) → Permissions → Edit** and add an entry for the
group `apps` (568): **Read** for [read-only mode](/files/guides/read-only/), or **Modify** if you want the app to
organize files. Apply it to child folders as well.

## 4. Install the app

Open **Apps → Discover Apps**, click the **⋮** menu next to **Custom App** and choose **Install via
YAML**. Name it `files` and paste:

```yaml
services:
  files:
    image: {{IMAGE}}:latest
    restart: unless-stopped
    pull_policy: always
    ports:
      - "3000:3000"
    user: "568:568"
    environment:
      SETUP_CODE: auto   # the code for creating the administrator
      CONVERT_CONCURRENCY: 2
    volumes:
      - /mnt/tank/photos:/files
      - /mnt/tank/apps/files/cache:/cache
      - /mnt/tank/apps/files/data:/data
```

Replace `tank` with your pool and use absolute paths. Click **Save**.

## 5. Open it

Go to `http://<truenas-address>:3000` and create the administrator account right away. The page asks for the setup code: it's in `/mnt/tank/apps/files/data/setup-code.txt` and in the container log (see [First start](/files/guides/first-start/#create-the-administrator)).

ZFS snapshots live in a hidden `.zfs` folder, and SMB recycle bins in `.recycle`. Both start with a dot,
so they're hidden.

## Updating

When TrueNAS shows an update for the app in **Apps → Installed**, click **Update**. With
`pull_policy: always` in the YAML, you can also open the app, click **Edit**, then **Save** without changes to
redeploy it with the newest image.
