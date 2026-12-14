---
title: First start
description: Creating the administrator, adding users and installing the app on a phone.
---

## Create the administrator

Open `http://your-server:3000`. The first page creates the administrator account: a username, a
password (at least 8 characters, entered twice) and the setup code. The code makes sure that the
administrator is you, and not someone else who reached the page first.

Which code the page asks for depends on `SETUP_CODE` in the container settings:

| `SETUP_CODE` | Setup code |
|---|---|
| `auto` | The app makes up a code like `K7QF-M2XP-9RTD` on first start. It's in the container log and in `setup-code.txt` in the `data` folder, whichever is easier to open on your system. Case, spaces and dashes don't matter. |
| your own code | The page asks for exactly this code (at least 8 characters, case matters). Use it if you'd rather not look anything up. |
| `off` | No code. Anyone who opens the page first becomes the administrator, so use it only if nobody else can reach the app. |

`auto` is the value in the install guides and in the image. Restarting the container keeps the same
code. Once the administrator exists, the code isn't used any more, `setup-code.txt` is deleted, and
`SETUP_CODE` can stay as it is. After five wrong codes, the page makes you wait before trying again.

## Add users

Open **Settings → Users → Add user** to add accounts for your family.

- An **Administrator** sees all files and can manage accounts, the thumbnail cache and how long the
  trash keeps items.
- A **User** sees either **All files** or **Only chosen folders**. A new user starts with
  **Only chosen folders** and no folders, so they see nothing until you add one. Click **Add folder** and
  pick any folder, at any depth; add as many as you like. The user then sees these folders side by side
  as their top level, with everything inside them. Everything else stays hidden: in the folder tree, in
  the **Move** dialog and in the trash.
- Every folder, and **All files**, has its own rights: **Can change** or **View only**. **View only** lets
  the user open and download files there, but not move, rename, delete or create anything.
  **All files** starts as **View only**.
- Rights can also differ further down: under **All files**, use **Different rights for folders inside**
  to add folders with other rights. For example, **All files** set to **View only** and `Family/Kids` set
  to **Can change**: the user sees the whole library but can tidy up only that folder. When entries
  overlap, the deepest folder wins.

What a user can do depends on where things are. Renaming, moving or deleting requires **Can change** on
both the source and the destination. Copying works from any folder they can see into any folder they
can change. In the trash, they can restore or permanently delete only what was deleted from a folder
they can change.

The user list shows each user's folders and their rights. **Change access** below them opens the same
settings. **Set password**, **Make administrator** (or **Make user** for an administrator) and
**Delete user** are in the **⋮** menu. Your own account has no menu, and at least one administrator
must remain.

A user can't rename, move or delete the folders they were given, or any folder that contains one, only
what is inside them. If such a folder is renamed or deleted outside the app, it disappears for the user
and is marked *not found* in the user list, so you can choose it again.

If someone forgets their password, an administrator can set a new one in the same list
(**⋮ → Set password**). That signs the user out on all their devices. When you change your own password,
your other devices are signed out.

## Trash

Deleted items stay in the trash for 30 days. To change that, open **Settings → Trash**, enter the number
of days in **Keep deleted items** and click **Save**. 0 keeps items until someone empties the trash.

## Thumbnails

There is nothing to scan. The first time you open a folder, thumbnails are generated for what's on
screen. On a small NAS, a folder of a few hundred photos takes anywhere from a few seconds to a minute to
fill in. After that, it opens instantly.

**Settings → Thumbnail cache** shows how much space thumbnails take (the ↻ button refreshes the numbers).
**Remove unused** deletes thumbnails of files that were deleted, moved or renamed outside the app.
**Clear all** deletes all of them; they're regenerated as needed.

## Install it on a phone

In the phone's browser, open the app and choose **Add to Home Screen** (Safari: the share button;
Chrome: the ⋮ menu → **Add to home screen** or **Install app**). It then opens full screen, like an
app.

Some browsers only offer full installation for sites served over HTTPS. Over plain `http://` the
icon still works, but it may open in a normal browser tab. See [HTTPS and remote access](/files/guides/https/).

:::tip[Did it work?]
A [star on GitHub]({{REPO}}) helps others find the project. If the app is useful to you, you can also
[become a sponsor]({{SPONSOR}}), with a one-time thank-you or a small monthly amount.
:::
