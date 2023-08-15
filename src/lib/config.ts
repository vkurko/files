export default {
    path: {
        // files: '/files',
        // cache: '/cache'
        files: '/path/to/photos',
        cache: '/path/to/photos-cache'
    },
    convert: {
        thumb_h: {
            all: {
                to: 'webp',
                size: 'x224',
                cache: true
            }
        },
        thumb_v: {
            all: {
                to: 'webp',
                size: '224x',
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
    thumb_h: ConvertType,
    thumb_v: ConvertType,
    view: ConvertType
};

export type ImageType = 'gif'|'heic'|'jpg'|'png'|'webp';

export type ConvertType = Partial<Record<ImageType|'all', Convert>>;

export type Convert = {
    to: ImageType,
    size?: string,
    cache?: boolean
};
