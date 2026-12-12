#!/usr/bin/env python3
"""Build web-ready media + photos/photo-data.json from photos/raw. See photos/spec/implementation.md s1."""
import argparse, io, json, os, re, shutil, subprocess, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "photos" / "raw"
IMG = ROOT / "photos" / "img"
THUMBS = ROOT / "photos" / "thumbnails"
DATA = ROOT / "photos" / "photo-data.json"
OVERRIDES = Path(__file__).resolve().parent / "media-overrides.json"
PHOTO_EXT = {".jpg", ".jpeg", ".png"}
VIDEO_EXT = {".mp4", ".mov", ".m4v"}
DEFAULT_OFFSET = "-07:00"
MAX_BYTES = 1_000_000
PANO_LIMIT = 25 * 1024 * 1024
warnings = []


def warn(msg):
    warnings.append(msg)
    print("WARNING: " + msg, file=sys.stderr)


def make_id(stem):
    return re.sub(r"[^A-Za-z0-9_-]", "-", stem)


def parse_offset(s):
    m = re.fullmatch(r"([+-])(\d{2}):?(\d{2})", s.strip())
    if not m:
        raise ValueError("bad offset " + s)
    d = timedelta(hours=int(m[2]), minutes=int(m[3]))
    return timezone(d if m[1] == "+" else -d)


def parse_shift(s):
    """Clock correction like '+193d', '-1h30m', '+2d4h10m5s'."""
    m = re.fullmatch(r"([+-])(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?", s.strip())
    if not m or not any(m.group(i) for i in range(2, 6)):
        raise ValueError("bad shift " + s)
    d = timedelta(days=int(m[2] or 0), hours=int(m[3] or 0), minutes=int(m[4] or 0), seconds=int(m[5] or 0))
    return d if m[1] == "+" else -d


def iso(dt):
    s = dt.isoformat(timespec="seconds")
    return s


def find_tool(name, ffdir):
    p = shutil.which(name)
    if p:
        return p
    if ffdir:
        for cand in (Path(ffdir) / (name + ".exe"), Path(ffdir) / name):
            if cand.exists():
                return str(cand)
    return None


def resize_to(img, w, h):
    return img.resize((max(1, w), max(1, h)), Image.LANCZOS)


def save_jpeg(img, path, quality, icc):
    kw = dict(format="JPEG", quality=quality, progressive=True, optimize=True)
    if icc:
        kw["icc_profile"] = icc
    img.save(path, **kw)


def out_dims(path):
    with Image.open(path) as im:
        return im.size


# ---------- dates ----------
def exif_date(exif, model_offsets, model_shifts=None):
    ifd = exif.get_ifd(0x8769)
    raw = ifd.get(0x9003) or exif.get(0x0132)
    if not raw:
        return None
    try:
        naive = datetime.strptime(str(raw).strip(), "%Y:%m:%d %H:%M:%S")
    except ValueError:
        return None
    model = str(exif.get(0x0110) or "").strip().strip("\x00")
    if model_shifts and model in model_shifts:
        naive += parse_shift(model_shifts[model])
    off = ifd.get(0x9011)
    if off and re.fullmatch(r"[+-]\d{2}:\d{2}", str(off).strip()):
        tz = parse_offset(str(off))
    else:
        tz = parse_offset(model_offsets.get(model, DEFAULT_OFFSET))
    return naive.replace(tzinfo=tz)


def filename_date(name):
    m = re.match(r"PXL_(\d{8})_(\d{6})", name)
    if not m:
        return None
    try:
        return datetime.strptime(m[1] + m[2], "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def display_tz():
    return parse_offset(DEFAULT_OFFSET)


# ---------- photos ----------
def process_photo(src, pid, force, pano_override):
    web = IMG / (pid + ".jpg")
    thumb = THUMBS / (pid + ".webp")
    need = force or not web.exists() or not thumb.exists()
    with Image.open(src) as im0:
        exif = im0.getexif()
        icc = im0.info.get("icc_profile")
        im = ImageOps.exif_transpose(im0)
        im.load()
    date = exif_date(exif, process_photo.offsets, process_photo.shifts)
    if im.mode != "RGB":
        im = im.convert("RGB")
    w, h = im.size
    ar = w / h
    pano = 0
    if ".PANO" in src.name.upper() or ar >= 2.0:
        pano = 2 if ar >= 1 else 1
    elif ar <= 0.5:
        pano = 1
    if pano_override is not None:
        pano = pano_override
    if not need:
        return dict(pano=pano, date=date, size=out_dims(web), status="skipped")
    # web file
    if pano:
        if pano == 2:
            scale = min(1.0, 2000 / h)
        else:
            scale = min(1.0, 2000 / w)
        big = resize_to(im, round(w * scale), round(h * scale)) if scale < 1 else im
        save_jpeg(big, web, 82, icc)
        if web.stat().st_size >= PANO_LIMIT:
            raise SystemExit(f"ERROR: panorama {web.name} is {web.stat().st_size} bytes, over 25 MiB limit")
    else:
        scale = min(1.0, 2560 / max(w, h))
        big = resize_to(im, round(w * scale), round(h * scale)) if scale < 1 else im
        cur, shrunk = big, False
        while True:
            for q in (85, 80, 75, 70):
                buf = io.BytesIO()
                kw = dict(format="JPEG", quality=q, progressive=True, optimize=True)
                if icc:
                    kw["icc_profile"] = icc
                cur.save(buf, **kw)
                if buf.tell() <= MAX_BYTES:
                    break
            if buf.tell() <= MAX_BYTES or max(cur.size) <= 1200:
                break
            # still over 1 MB at q70: shrink 10% and retry (deviation: plan only specified quality stepping)
            cur = resize_to(big, round(cur.width * 0.9), round(cur.height * 0.9))
            shrunk = True
        if shrunk:
            warn(f"{pid}.jpg needed downscale to {cur.size[0]}x{cur.size[1]} to fit 1 MB at q{q}")
        big = cur
        web.write_bytes(buf.getvalue())
    # thumbnail
    bw, bh = big.size
    if pano == 2:
        th = 400
        tw = max(1, round(bw * th / bh))
    else:
        tw = 600
        th = max(1, round(bh * tw / bw))
    resize_to(big, tw, th).save(thumb, format="WEBP", quality=80)
    return dict(pano=pano, date=date, size=big.size, status="built")


# ---------- videos ----------
def probe(ffprobe, path):
    r = subprocess.run([ffprobe, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
                       capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def video_dims(info):
    """Display width/height accounting for rotation."""
    v = next(s for s in info["streams"] if s["codec_type"] == "video")
    w, h = int(v["width"]), int(v["height"])
    rot = 0
    for sd in v.get("side_data_list", []) or []:
        if "rotation" in sd:
            rot = int(round(float(sd["rotation"])))
    if "rotate" in (v.get("tags") or {}):
        rot = int(float(v["tags"]["rotate"]))
    if abs(rot) % 180 == 90:
        w, h = h, w
    return w, h


def video_date(info):
    ct = (info.get("format", {}).get("tags") or {}).get("creation_time")
    if not ct:
        for s in info["streams"]:
            ct = (s.get("tags") or {}).get("creation_time")
            if ct:
                break
    if not ct:
        return None
    try:
        dt = datetime.fromisoformat(ct.replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(display_tz())


def process_video(src, pid, force, ffmpeg, ffprobe):
    web = IMG / (pid + ".mp4")
    thumb = THUMBS / (pid + ".webp")
    info = probe(ffprobe, src)
    date = video_date(info)
    need = force or not web.exists() or not thumb.exists()
    if not need:
        return dict(pano=0, date=date, size=video_dims(probe(ffprobe, web)), status="skipped")
    w, h = video_dims(info)
    if w >= h:
        vf = "scale=-2:'min(720,ih)'"
    else:
        vf = "scale='min(720,iw)':-2"
    if force or not web.exists():
        tmp = web.with_suffix(".tmp.mp4")
        subprocess.run([ffmpeg, "-y", "-v", "error", "-i", str(src), "-vf", vf, "-c:v", "libx264", "-crf", "26",
                        "-preset", "slow", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k",
                        "-movflags", "+faststart", "-map_metadata", "-1", str(tmp)], check=True)
        os.replace(tmp, web)
    frame = subprocess.run([ffmpeg, "-v", "error", "-ss", "1", "-i", str(web), "-frames:v", "1",
                            "-f", "image2pipe", "-vcodec", "png", "-"], capture_output=True, check=True).stdout
    if not frame:  # video shorter than 1s
        frame = subprocess.run([ffmpeg, "-v", "error", "-i", str(web), "-frames:v", "1",
                                "-f", "image2pipe", "-vcodec", "png", "-"], capture_output=True, check=True).stdout
    with Image.open(io.BytesIO(frame)) as fr:
        fr = fr.convert("RGB")
        tw = 600
        resize_to(fr, tw, round(fr.height * tw / fr.width)).save(thumb, format="WEBP", quality=80)
    return dict(pano=0, date=date, size=video_dims(probe(ffprobe, web)), status="built")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true", help="rebuild existing outputs")
    ap.add_argument("--prune", action="store_true", help="delete orphaned outputs")
    ap.add_argument("--ffmpeg-dir", default=os.environ.get("FFMPEG_DIR"))
    args = ap.parse_args()

    ov = {"cameraOffsets": {}, "cameraShift": {}, "files": {}}
    if OVERRIDES.exists():
        ov.update(json.loads(OVERRIDES.read_text(encoding="utf-8")))
    process_photo.offsets = ov.get("cameraOffsets", {})
    process_photo.shifts = ov.get("cameraShift", {})
    IMG.mkdir(parents=True, exist_ok=True)
    THUMBS.mkdir(parents=True, exist_ok=True)
    ffmpeg = find_tool("ffmpeg", args.ffmpeg_dir)
    ffprobe = find_tool("ffprobe", args.ffmpeg_dir)

    files = sorted(p for p in RAW.iterdir() if p.is_file() and p.suffix.lower() in PHOTO_EXT | VIDEO_EXT)
    seen = {}
    for p in files:
        pid = make_id(p.stem)
        if pid in seen:
            raise SystemExit(f"ERROR: duplicate id {pid}: {seen[pid].name} and {p.name}")
        seen[pid] = p

    entries, counts, skipped_videos = [], {"built": 0, "skipped": 0}, []
    for pid, p in seen.items():
        fo = ov.get("files", {}).get(pid, {})
        is_video = p.suffix.lower() in VIDEO_EXT
        if is_video:
            if not (ffmpeg and ffprobe):
                skipped_videos.append(p.name)
                continue
            r = process_video(p, pid, args.force, ffmpeg, ffprobe)
        else:
            r = process_photo(p, pid, args.force, fo.get("panorama"))
        counts[r["status"]] += 1
        date = r["date"]
        if date is None:
            date = filename_date(p.name)
            if date:
                date = date.astimezone(display_tz())
        if date is None:
            date = datetime.fromtimestamp(p.stat().st_mtime, tz=display_tz())
            warn(f"{p.name}: no EXIF/filename date, using file mtime")
        elif r["date"] is None:
            warn(f"{p.name}: no embedded date, used filename timestamp (UTC)")
        if "date" in fo:
            date = datetime.fromisoformat(fo["date"])
            if date.tzinfo is None:
                date = date.replace(tzinfo=display_tz())
        ext = ".mp4" if is_video else ".jpg"
        entries.append((date, pid, {
            "id": pid, "type": "video" if is_video else "photo", "date": iso(date),
            "url": f"/photos/img/{pid}{ext}", "thumbnail": f"/photos/thumbnails/{pid}.webp",
            "panorama": r["pano"], "width": r["size"][0], "height": r["size"][1]}))
        print(f"  {r['status']:7} {p.name}")
    entries.sort(key=lambda e: (e[0].astimezone(timezone.utc), e[1]))
    DATA.write_text(json.dumps([e[2] for e in entries], indent=2) + "\n", encoding="utf-8", newline="\n")

    # orphans
    expected = set()
    for e in entries:
        expected.add(IMG / Path(e[2]["url"]).name)
        expected.add(THUMBS / Path(e[2]["thumbnail"]).name)
    for pid, p in seen.items():  # skipped videos keep their outputs
        if p.name in skipped_videos:
            expected.add(IMG / (pid + ".mp4")); expected.add(THUMBS / (pid + ".webp"))
    orphans = [f for d in (IMG, THUMBS) for f in sorted(d.iterdir()) if f.is_file() and f not in expected]
    for f in orphans:
        if args.prune:
            f.unlink()
        print(("pruned orphan: " if args.prune else "orphan (use --prune): ") + str(f.relative_to(ROOT)))

    print(f"\n{len(entries)} entries in photo-data.json ({counts['built']} built, {counts['skipped']} skipped, "
          f"{len(orphans)} orphans{' pruned' if args.prune else ''}, {len(warnings)} warnings)")
    if skipped_videos:
        print("Videos skipped (ffmpeg not found): " + ", ".join(skipped_videos))


if __name__ == "__main__":
    main()
