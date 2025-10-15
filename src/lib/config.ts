export default {
    path: {
        // files: '/files',
        // cache: '/cache'
        files: '/path/to/photos',
        cache: '/path/to/photos-cache'
    },
    convert: {
        thumb: {
            all: {
                to: 'webp',
                size: '224',
                cache: true
            }
        },
        view: {
            heic: {
                to: 'webp',
                size: '1920',
                cache: true
            }
        }
    }
} as Config;

type Config = {
    path: Path,
    convert: ConvertTypes
};

type Path = {
    files: string,
    cache: string
};

export type ConvertTypes = {
    thumb: ConvertType,
    view: ConvertType
};

export type MediaExt = 'gif'|'heic'|'jpg'|'png'|'webp';

export type ConvertType = Partial<Record<MediaExt|'all', Convert>>;

export type Convert = {
    to: MediaExt,
    size?: string,
    cache?: boolean
};
