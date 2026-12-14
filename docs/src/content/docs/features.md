---
title: Features
description: What the app can do.
---

{{NAME}} shows the folders you already have. Folders are albums, and the app doesn't add anything
else on top of them.

## Browsing

- Folder tree in a sidebar (a drawer on phones), breadcrumbs and an **Up** button.
- **Tiles or a list.** The list shows the date, type and size of each file.
- Sort by name, date or size, in either direction. Name sorting is natural: `IMG_2` comes before `IMG_10`.
- Thumbnails for photos and videos, generated as you scroll and cached after that. The ones on screen
  come first, so scrolling quickly through a big folder doesn't keep you waiting.
- System folders that NAS systems create inside shares are hidden: `@eaDir`, `#recycle`, `#snapshot`,
  `.@__thumb`, `@Recycle`, `@Recently-Snapshot`, `$RECYCLE.BIN`, `System Volume Information`,
  `lost+found`, `Thumbs.db`, `desktop.ini`, and anything starting with a dot.
  [You can change the list](/files/guides/configuration/).

## Viewer

- Full screen, with swipe and arrow keys, and zoom by pinching, double-tapping or clicking.
- Large photos open as a quick preview (up to 2560 px), with a button for the original.
- **Full screen** for any file, from the top bar or with **F**. On iPhone, only videos go full screen.
- **Videos** play in the same viewer, with seeking, zoom, a sound button and a Play/Pause button in the
  middle of the screen. **Space** or **K** pauses. The bars hide while a video plays.
- **Documents:** PDF, plain text (including TSV and code), Markdown and CSV tables open in the viewer.
  Long text files show their first 1 MB, and CSV files their first 2,000 rows. Other files show a card
  with a download button.
- **Details** for any file or folder: dimensions, duration, codecs, camera, lens, exposure, the date
  taken, a map link when the photo has a location, and for a folder, how many items it contains.
- The phone's **Back** button closes the viewer, a dialog, a menu, the folder drawer or a selection, one
  step at a time.

## Formats

| | |
|---|---|
| Photos shown as they are | JPEG, PNG, GIF, WebP, AVIF, BMP |
| Photos converted on the fly | HEIC/HEIF (iPhone), TIFF |
| Videos | MP4, M4V, MOV, WebM, MKV, AVI, 3GP, MTS/M2TS, MPEG, WMV |
| Documents | PDF, TXT and other text, Markdown, CSV, TSV |

Thumbnails are generated for all of these photo and video formats except BMP. Videos play if your
browser can decode them. MP4 with H.264 plays everywhere. HEVC (H.265), which many phones record, plays
in Safari and in most up-to-date browsers on hardware that supports it. When a browser can't play a
video, the viewer shows its poster and a download link. Videos are not transcoded.

## Organizing

- Select with a long press on phones (keep sliding your finger to select more), or with the check mark,
  Ctrl/Cmd-click, Shift-click or by dragging a box around files on a computer. Ctrl/Cmd+A selects
  everything, Escape clears the selection.
- Move, copy, rename and delete files. Create folders.
- Drag files onto a folder in the tree or the grid to move them; hold **Option** (Mac) or **Alt** to copy.
  While you drag, hovering over a collapsed folder in the tree expands it.
- When a name is already taken, you choose whether to skip the file or keep both.
- **Trash:** deleted items can be restored, and right after deleting, **Undo** puts them back. After 30
  days they're permanently deleted. You can change the number of days in **Settings → Trash**.
- Turn all of this off with [read-only mode](/files/guides/read-only/).

## Accounts

- The administrator account is created on first start with a setup code, so a stranger who finds the page first can't take it over.
- The administrator adds users, resets their passwords and makes them administrators.
- **Each user sees only the folders you choose**, at any depth, with everything inside them. Multiple
  folders appear side by side at the user's top level. Everything else, including the folders above
  them, stays hidden throughout the app, even in the trash. If a user has only one folder, it appears as
  their "All files".
- **View only or can change, per folder:** for example, view-only access to the whole library and one
  folder the user can tidy up.
- Changing your password signs out your other devices.

## Everything else

- Works on phones and tablets. Add it to your home screen and it opens like an app.
- Light and dark themes that follow your device's setting.
- The interface is in English and Russian.
- **Settings:** shows the cache size and can remove unused thumbnails or clear the cache.
