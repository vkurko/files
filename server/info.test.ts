import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseProbe, parseVipsHeader } from './info.ts';

test('reads size and camera data from vipsheader output, raw values only', () => {
    const info = parseVipsHeader([
        'width: 4032',
        'height: 3024',
        'orientation: 6',
        'exif-ifd0-Make: Apple (Apple, ASCII, 6 components, 6 bytes)',
        'exif-ifd0-Model: iPhone 15 Pro (iPhone 15 Pro, ASCII, 14 components, 14 bytes)',
        'exif-ifd2-LensModel: iPhone 15 Pro back camera 6.86mm f/1.78 (iPhone 15 Pro back camera 6.86mm f/1.78, ASCII, 40 components, 40 bytes)',
        'exif-ifd2-DateTimeOriginal: 2024:05:17 14:03:21 (2024:05:17 14:03:21, ASCII, 20 components, 20 bytes)',
        'exif-ifd2-ExposureTime: 1/120 (1/120 сек., Рациональное, 1 components, 8 bytes)',
        'exif-ifd2-FNumber: 178/100 (f/1,8, Рациональное, 1 components, 8 bytes)',
        'exif-ifd2-ISOSpeedRatings: 80 (80, Короткое целое, 1 components, 2 bytes)',
        'exif-ifd2-FocalLength: 686/100 (6,9 мм, Рациональное, 1 components, 8 bytes)',
        'exif-ifd2-FocalLengthIn35mmFilm: 24 (24, Короткое целое, 1 components, 2 bytes)',
        'exif-ifd3-GPSLatitudeRef: N (N, ASCII, 2 components, 2 bytes)',
        'exif-ifd3-GPSLatitude: 55/1 45/1 2100/100 (55, 45, 21,00, Рациональное, 3 components, 24 bytes)',
        'exif-ifd3-GPSLongitudeRef: W (W, ASCII, 2 components, 2 bytes)',
        'exif-ifd3-GPSLongitude: 37/1 37/1 0/1 (37, 37, 0, Рациональное, 3 components, 24 bytes)',
    ].join('\n'));
    assert.deepEqual(info, {
        width: 3024, height: 4032, // orientation 6: turned by 90°
        camera: 'Apple iPhone 15 Pro', // the model doesn't start with the brand, so it is added
        lens: 'iPhone 15 Pro back camera 6.86mm f/1.78',
        taken: '2024-05-17T14:03:21',
        exposure: '1/120', aperture: 1.8, iso: 80, focalLength: 6.9, focal35: 24,
        gps: { lat: 55.755833, lon: -37.616667 }, // 55° 45′ 21″ N, 37° 37′ W
    } as typeof info);
});

test('camera names the brand once', () => {
    assert.equal(parseVipsHeader('exif-ifd0-Make: Canon (Canon)\nexif-ifd0-Model: Canon EOS R6 (Canon EOS R6)').camera, 'Canon EOS R6');
    assert.equal(parseVipsHeader('exif-ifd0-Make: SONY (SONY)\nexif-ifd0-Model: ILCE-7M3 (ILCE-7M3)').camera, 'SONY ILCE-7M3');
});

test('reads resolution, rotation, length and recording data from ffprobe', () => {
    const info = parseProbe({
        streams: [
            { codec_type: 'video', codec_name: 'hevc', width: 1920, height: 1080, side_data_list: [{ rotation: -90 }] },
            { codec_type: 'audio', codec_name: 'aac' },
        ],
        format: {
            duration: '12.345',
            tags: {
                'com.apple.quicktime.make': 'Apple',
                'com.apple.quicktime.model': 'iPhone 15 Pro',
                'com.apple.quicktime.creationdate': '2024-05-17T14:03:21+0300',
                'com.apple.quicktime.location.ISO6709': '+55.7558+037.6173+150.000/',
            },
        },
    });
    assert.deepEqual(info, {
        width: 1080, height: 1920, videoCodec: 'hevc', audioCodec: 'aac', duration: 12.3,
        taken: '2024-05-17T14:03:21+0300', camera: 'Apple iPhone 15 Pro', gps: { lat: 55.7558, lon: 37.6173 },
    });
});

test('a tag written twice gives its first value', () => {
    const info = parseProbe({ format: { tags: { creation_time: '2024-07-14T15:42:05.000000Z;2024-07-14T15:42:05Z' } } });
    assert.equal(info.taken, '2024-07-14T15:42:05.000000Z');
});
