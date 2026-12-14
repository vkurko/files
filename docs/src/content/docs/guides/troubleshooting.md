---
title: Troubleshooting
description: Common problems and what to check.
---

Start with the log: `docker compose logs -f files`, or the container's **Log** tab in your NAS's
container app.

## The page doesn't open

- Check that the container is running (`docker compose ps`).
- Use the server's IP address and the port from the first number in `ports:`, for example
  `http://192.168.1.10:3000`.
- Port already in use: `bind: address already in use` in the log. Change the first number in `ports:`,
  for example `"8090:3000"`.

## Folders are empty or can't be opened

The app's user can't read the photos. See [Permissions](/files/guides/permissions/). Also check
that the photo folder is mounted at `/files`: the left side of `volumes:` must be the real path on
the server.

## Thumbnails stay gray or show a crossed-out picture

- Gray for a long time: thumbnails are being generated, and a weak CPU needs time for big HEIC or 4K
  video files.
- A crossed-out picture on every file: the user can't write to `cache`. See
  [Permissions](/files/guides/permissions/).
- A crossed-out picture on one file: the file is damaged or in a format that can't be read. The log
  shows the error.

## A video doesn't play

The browser can't decode it. HEVC (H.265) needs a recent browser and hardware support. Older formats
such as AVI, WMV or MPEG-2 usually don't play in browsers. The viewer then offers the file for download.
The app doesn't convert videos.

## The container keeps restarting

Usually `data` isn't writable, or the folders overlap (for example, `cache` inside the photo
folder). The log says which.

## The setup code isn't accepted

Check which value `SETUP_CODE` has in the container settings. With `auto`, use the code from
`data/setup-code.txt` or the `Setup code:` line in the log; with your own code, type it exactly, with the
same case. If you can't find the code, delete `setup-code.txt` and restart the container: the app makes a
new one. After five wrong attempts, wait a minute before trying again.

## Lost administrator password

Another administrator can set a new password in **Settings → Users**. If there isn't another
administrator, stop the container, move `files.db` out of `data` and start the container again. The app
will ask you to create the administrator, with a new setup code. Other accounts and settings will need to be set up again.
Items in the trash show up again with today's date, to be restored to the top of the folder they were
deleted from.
