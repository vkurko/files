---
title: Read-only mode
description: Browse without any chance of changing your files.
---

In read-only mode the app only shows files. Move, copy, rename, delete and new folder are turned off,
and so are restoring and emptying the trash. Items in the trash are no longer deleted automatically.
It's a good way to start, or to share a library you don't want anyone to tidy up.

Set two things:

```yaml
    environment:
      READ_ONLY: "true"
    volumes:
      - /volume1/photo:/files:ro     # :ro: the container can't write here at all
      - ./cache:/cache
      - ./data:/data
```

`READ_ONLY` hides the editing actions in the interface. `:ro` makes Docker mount the folder read-only,
so even a bug can't change anything. Use both.

Thumbnails and accounts still work, because `cache` and `data` stay writable. **Settings → About**
shows that the server is in read-only mode.

## Folders synced with phones

If a folder is synced both ways with phones or computers, for example by a NAS photo backup app,
anything deleted or moved in the app may also disappear from those devices at the next sync. That's how
two-way sync works. Consider keeping such folders read-only, or mounting them separately with `:ro`:

```yaml
    volumes:
      - /volume1/photo:/files/Photos
      - /volume1/homes/alice/Phone:/files/Phone:ro
```

When only part of the tree is mounted `:ro`, leave `READ_ONLY` unset. Actions in that part then fail
with an error (the log says "read-only file system"), and nothing changes there.
