---
title: How it works
description: What the app reads, what it writes, and where.
---

## The idea

{{NAME}} works on top of the folders you already have and leaves their structure alone. It doesn't
import, sort, rename or tag anything, keeps no catalog of your library and writes nothing next to your
files. What you see in the app is exactly what's on disk. Files change only when you move, copy, rename,
delete or create something yourself. In [read-only mode](/files/guides/read-only/), they don't change at
all. Everything below follows from that.

## The parts

{{NAME}} is a single Docker container: a small Node.js server, a web interface, and two tools inside the
image, [libvips](https://www.libvips.org/) for photos and [FFmpeg](https://ffmpeg.org/) for videos.
You give it three folders.

| Inside the container | What it is | Written by the app |
|---|---|---|
| `/files` | Your photos and videos. | Only when you move, copy, rename, delete or create something. Never with `READ_ONLY=true`. |
| `/cache` | Thumbnails and previews. | Always. Safe to delete at any time: everything in it can be regenerated. |
| `/data` | Accounts, sessions, settings and the list of items in the trash (one SQLite file). | Always. Back it up. |

## Your files

There is no import step and no catalog of your library. Each time you open a folder, the app reads
it from disk. Files you add, remove or rename through the NAS, a file share or a phone backup app
show up the next time you open the folder.

The app never writes metadata into your files or next to them. When you delete something in the app,
it goes to a `.trash` folder at the top of `/files`. If you mount several folders inside `/files`, each
of them gets its own `.trash`. Either way, deleting and restoring never copy anything between disks.
The app never shows these folders.

## Thumbnails and previews

As you scroll through a folder, the app generates a thumbnail for each photo and video you reach:
320 px on the short side, in WebP format. A large photo or a HEIC/TIFF file also gets a preview of up to 2560 px for
the viewer. These go into `/cache` and are reused until the original file changes.

Thumbnails are generated as you browse, not in the background. Thumbnails on screen come first, and
ones you've scrolled past are dropped from the queue. This keeps a low-power NAS responsive, and a big
folder fills in from where you're looking. The number of conversions running at
once is set by `CONVERT_CONCURRENCY`.

For a video, the thumbnail comes from a keyframe near the start, so even long 4K files are quick. Videos
themselves are streamed to the browser as is, without transcoding.

## Security

- Every request except the sign-in page requires you to be signed in.
- After five wrong passwords, signing in is blocked for a while, longer after each new attempt, up to an
  hour.
- Sessions last 30 days and are extended while you use the app.
- On every request, including thumbnails, downloads and the trash, the server checks which folders a
  user can see and whether they can change anything. Folders a user can't access return "not found".
- Requests that change anything must come from the app's own page, so another website you visit
  can't make your browser move or delete files.
- The app can only see the folders you mount into the container, and with `:ro` and `READ_ONLY=true` it
  cannot change them at all.

For access from outside your home network, put it behind HTTPS. See [HTTPS and remote access](/files/guides/https/).
