// Types shared by the server and the web UI. Keep free of runtime imports.

export type EntryKind = 'dir' | 'image' | 'video' | 'file';

export type Entry = {
    name: string;
    kind: EntryKind;
    size: number;
    /** Modification time, ms since epoch. Also used as a cache-busting version. */
    mtime: number;
    /** A thumbnail can be generated. */
    thumb?: true;
    /** The lightbox should show the generated preview instead of the original. */
    preview?: true;
    /**
     * Full path, when it isn't the listed folder + name: the top level of a user limited to some
     * folders lists those folders, wherever they are. `name` is then made unique for display.
     */
    path?: string;
};

export type Listing = {
    /** Folder path relative to the files root, '' for the root. */
    path: string;
    entries: Entry[];
};

export type TreeFolder = {
    name: string;
    /** Full path, when it isn't the parent + name (see Entry.path). */
    path?: string;
    /** The folder has at least one visible subfolder. */
    hasChildren: boolean;
};

export type FolderTree = {
    path: string;
    folders: TreeFolder[];
};

export type ServerInfo = {
    readOnly: boolean;
    version: string;
    /** 0 = deleted items are kept until the trash is emptied. */
    trashRetentionDays: number;
};

/** What to do when a name is taken in the destination: ask first, skip the item, or keep both. */
export type ConflictPolicy = 'ask' | 'skip' | 'rename';

export type OpResult = {
    from: string;
    to?: string;
    status: 'done' | 'skipped' | 'error';
    error?: string;
};

export type TransferResponse = { conflicts: string[] } | { results: OpResult[] };

type Usage = { files: number; bytes: number };

export type CacheStats = {
    thumb: Usage;
    preview: Usage;
    /** Files that are not this version's thumbnails/previews (e.g. the old layout). */
    other: Usage;
};

export type CleanupResult = Usage;

export type Role = 'admin' | 'user';

export type FolderGrant = { path: string; canEdit: boolean };

export type User = {
    id: number;
    username: string;
    role: Role;
    createdAt: number;
    /**
     * Folders a user (not an admin) can see, with everything inside them, and whether they may
     * change files there. '' is all files. A grant inside another one overrides it for that
     * folder (e.g. all files view-only, one folder editable). Admins see and change everything.
     */
    folders: FolderGrant[];
    /** Admin's user list only: granted folders that no longer exist. */
    missingFolders?: string[];
};

/** What the UI needs before rendering anything. */
export type Session = {
    user: User | null;
    /** No admin exists yet: the UI shows the setup page. */
    setupRequired: boolean;
    /** While setup is required: which setup code the page asks for. */
    setupCode?: SetupCodeMode;
};

/** SETUP_CODE: a generated code, the code from the setting, or none. */
export type SetupCodeMode = 'auto' | 'custom' | 'off';

export type TrashItem = {
    id: number;
    name: string;
    /** Where it was deleted from and is restored to. */
    originalPath: string;
    kind: EntryKind;
    size: number;
    deletedAt: number;
    deletedBy: string | null;
    /** When it is deleted for good; null if the trash keeps items forever. */
    expiresAt: number | null;
    /** The viewer shows a generated preview instead of the original (as in Entry). */
    preview?: true;
};

/** Details of a file beyond its listing entry; every field is optional (unknown or not applicable). */
export type FileInfo = {
    /** Pixels, as displayed (EXIF rotation applied). */
    width?: number;
    height?: number;
    /** Seconds. */
    duration?: number;
    videoCodec?: string;
    audioCodec?: string;
    /** When the photo or video was taken, as the camera recorded it (local time, ISO-like). */
    taken?: string;
    camera?: string;
    lens?: string;
    /** Exposure time as the camera wrote it, e.g. "1/120". */
    exposure?: string;
    aperture?: number;
    iso?: number;
    /** Millimetres; `focal35` is the 35 mm equivalent. */
    focalLength?: number;
    focal35?: number;
    gps?: { lat: number; lon: number };
    /** Folders: how many items they hold (hidden ones not counted). */
    items?: number;
};
