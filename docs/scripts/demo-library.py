"""Builds the demo photo library used for the site's screenshots.

Photos are from Unsplash (Unsplash License), fetched through picsum.photos by id.
Videos are slow pans over some of those photos. Usage: python3 demo-library.py OUT_DIR
"""
import json, os, subprocess, sys, urllib.request, datetime

OUT = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(OUT, "..", "download-cache")

ALBUMS = {
    "Travel/2025 Coast trip": [10, 12, 13, 14, 16, 37, 44, 47, 50, 100, 154, 155, 124, 108],
    "Travel/2026 Mountains": [11, 15, 17, 28, 29, 62, 66, 67, 70, 79, 81, 83, 128, 191],
    "Travel/City weekends": [43, 49, 57, 61, 76, 78, 88, 116, 122, 142, 164, 163, 174, 203, 195, 188],
    "Countryside": [46, 54, 58, 75, 110, 125, 132, 136, 167, 170, 177, 190, 196, 200, 206, 182, 204, 93],
    "Flowers": [25, 82, 106, 152],
    "Everyday": [63, 40, 179, 169],
}
VIDEOS = {"Travel/2025 Coast trip": 47, "Travel/2026 Mountains": 29, "Travel/City weekends": 122}
HEIC = {"Phone uploads": [162, 136, 110, 191, 100, 128]}
START = {"Travel/2025 Coast trip": "2025-07-14", "Travel/2026 Mountains": "2026-08-02", "Travel/City weekends": "2026-03-21",
         "Countryside": "2025-09-06", "Flowers": "2026-05-10", "Everyday": "2026-10-03", "Phone uploads": "2026-11-28"}

run = lambda *a: subprocess.run(a, check=True, capture_output=True)
info = {}

def fetch(pid):
    os.makedirs(CACHE, exist_ok=True)
    meta = os.path.join(CACHE, f"{pid}.json")
    if not os.path.exists(meta):
        with urllib.request.urlopen(f"https://picsum.photos/id/{pid}/info") as r: open(meta, "wb").write(r.read())
    m = json.load(open(meta)); info[pid] = m
    path = os.path.join(CACHE, f"{pid}.jpg")
    if not os.path.exists(path):
        w, h = m["width"], m["height"]
        scale = min(1, 2400 / max(w, h))
        url = f"https://picsum.photos/id/{pid}/{round(w * scale)}/{round(h * scale)}.jpg"
        with urllib.request.urlopen(url) as r: open(path, "wb").write(r.read())
    return path

def stamp(path, when):
    t = when.timestamp(); os.utime(path, (t, t))

def clock(album, i):
    return datetime.datetime.fromisoformat(START[album]) + datetime.timedelta(hours=9, minutes=37 * i, seconds=13 * i)

for album, ids in ALBUMS.items():
    d = os.path.join(OUT, album); os.makedirs(d, exist_ok=True)
    for i, pid in enumerate(ids):
        when = clock(album, i)
        dest = os.path.join(d, when.strftime("IMG_%Y%m%d_%H%M%S.jpg"))
        run("cp", fetch(pid), dest); stamp(dest, when)

for album, ids in HEIC.items():
    d = os.path.join(OUT, album); os.makedirs(d, exist_ok=True)
    for i, pid in enumerate(ids):
        when = clock(album, i)
        dest = os.path.join(d, f"IMG_{4810 + i * 3}.HEIC")
        run("vips", "heifsave", fetch(pid), dest, "--Q", "60"); stamp(dest, when)

for album, pid in VIDEOS.items():
    when = clock(album, len(ALBUMS[album]))
    dest = os.path.join(OUT, album, when.strftime("VID_%Y%m%d_%H%M%S.mp4"))
    run("ffmpeg", "-v", "error", "-y", "-loop", "1", "-i", fetch(pid), "-t", "8",
        "-vf", "scale=3840:-2,crop=3200:1800,zoompan=z='1+0.0008*on':x='iw/2-(iw/zoom/2)+on*1.5':y='ih/2-(ih/zoom/2)':d=1:s=1920x1080:fps=30,format=yuv420p",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart", dest)
    stamp(dest, when)

docs = os.path.join(OUT, "Documents"); os.makedirs(docs, exist_ok=True)
open(os.path.join(docs, "Packing list.md"), "w").write(
    "# Packing list\n\n## Mountains\n\n- Boots, already worn in\n- Rain jacket\n- Map and a power bank\n\n"
    "## Coast\n\n- Sunscreen\n- Snorkel\n- A book for the train\n\n> Leave room for the cheese.\n")
open(os.path.join(docs, "Trip budget.csv"), "w").write(
    "Date;Item;Category;Amount\n2025-07-14;Train tickets;Transport;84.00\n2025-07-14;Guesthouse, 4 nights;Stay;360.00\n"
    "2025-07-15;Boat trip;Fun;45.00\n2025-07-16;Dinner by the harbour;Food;62.50\n2025-07-17;Bike rental;Transport;30.00\n")
run("magick", fetch(81), "-resize", "1240x1754^", "-gravity", "center", "-extent", "1240x1754", fetch(28), "-resize", "1240x1754^",
    "-gravity", "center", "-extent", "1240x1754", os.path.join(docs, "Hiking routes.pdf"))
for f in os.listdir(docs): stamp(os.path.join(docs, f), datetime.datetime(2026, 7, 20, 18, 0))

credits = sorted({(m["author"], m["url"]) for m in info.values()})
json.dump([{"author": a, "url": u} for a, u in credits], open(os.path.join(HERE, "..", "src", "data", "photo-credits.json"), "w"), indent=1, ensure_ascii=False)
print(len(info), "photos,", len(credits), "credits")
