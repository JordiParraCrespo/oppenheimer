"""Renders a character: its clip in a mood, its two pictures, or its face in each clip it has.

    python render.py clip curie idle
    python render.py clip curie idle --quality large
    python render.py pictures curie
    python render.py faces curie

See README.md for the setup, how long it takes, and how to add a character or a mood.
"""

import argparse
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

STUDIO = Path(__file__).parent
ASSETS = STUDIO.parent / "assets"
WORK = STUDIO / ".frames"


@dataclass(frozen=True)
class Quality:
    size: int
    samples: int
    # How much of the fur is drawn: 1 is every strand.
    density: float
    # H.264's constant rate factor: lower is sharper and heavier.
    crf: int


QUALITIES = {
    # What the console loads: at most 96px on screen, so 256px is sharp on any display.
    "small": Quality(size=256, samples=12, density=0.65, crf=25),
    # For a page or a post that shows one big. Never goes in `assets/`, nor in the bucket.
    "large": Quality(size=720, samples=24, density=1, crf=20),
}
STILL_SIZE = 256
FACE_SIZE = 96
# Sharp at 20px on a phone, and light enough for every row of a list to have one.
FACE_CLIP_SIZE = 64
FACE_CLIP_CRF = 30


def render_frames(who, mood, quality, out, start, step):
    """Every `step`th frame from `start`; one already on disk is kept, so a stopped render resumes."""
    import bpy

    import characters
    import kitchen
    import motion
    from sets import set_up

    q = QUALITIES[quality]
    p = characters.make(who, q.density, q.size, q.samples, threads=1)
    cooking = mood == "cooking"
    before = set(bpy.data.objects)
    if cooking:
        kitchen.cook(p, who)
    elif mood == "idle":
        characters.CHARACTERS[who].holds(p)
    else:
        set_up(p, who, mood)
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    rest = {o.name: o.matrix_world.copy() for o in new}
    frames = kitchen.cooking_frames() if cooking else motion.frames(mood, who)
    for i in range(start, len(frames), step):
        path = out / f"{i:04d}.png"
        if path.exists():
            continue
        first = i == 0 and mood in motion.ONE_SHOT
        p.pose(frames[i], frames[0 if first else i - 1], i / len(frames))
        if cooking:
            kitchen.stir(p, frames[i], i)
        else:
            motion.move(p, mood, who, new, rest, frames[i], i)
        # Written aside first: a render stopped halfway leaves no broken frame to resume over.
        partial = out / f"partial-{i:04d}.png"
        p.render(str(partial))
        partial.rename(path)


def render_clip(who, mood, quality, jobs):
    frames = WORK / quality / f"{mood}-{who}"
    frames.mkdir(parents=True, exist_ok=True)
    worker = [sys.executable, __file__, "frames", who, mood, "--quality", quality]
    with ThreadPoolExecutor(jobs) as pool:
        runs = [
            pool.submit(
                subprocess.run, [*worker, "--start", str(i), "--step", str(jobs)], check=True
            )
            for i in range(jobs)
        ]
        for run in runs:
            run.result()
    clip = ASSETS / who / f"{mood}.mp4" if quality == "small" else frames.with_suffix(".mp4")
    clip.parent.mkdir(exist_ok=True)
    encode(frames, clip, QUALITIES[quality].crf)
    print(clip)
    if quality == "small":
        cut_face(who, clip)


def cut_face(who, clip):
    """The clip's face alone, for a sidebar row: the same crop as `face.webp`."""
    import bpy  # noqa: F401 - `characters` needs the modules it brings

    import characters

    left, top, size = (
        round(part * QUALITIES["small"].size) for part in characters.CHARACTERS[who].face
    )
    crop = f"crop={size}:{size}:{left}:{top},scale={FACE_CLIP_SIZE}:{FACE_CLIP_SIZE}:flags=lanczos"
    command = "ffmpeg -loglevel error -y -i".split()
    out = clip.with_name(f"{clip.stem}-face.mp4")
    subprocess.run([*command, clip, "-vf", crop, *h264(FACE_CLIP_CRF), out], check=True)
    print(out)


def encode(frames, clip, crf):
    command = "ffmpeg -loglevel error -y -framerate 24 -i".split()
    subprocess.run([*command, frames / "%04d.png", *h264(crf), clip], check=True)


def h264(crf):
    # `faststart` puts the index first, so a browser plays before the whole file is there.
    options = f"-c:v libx264 -crf {crf} -preset veryslow -pix_fmt yuv420p -movflags +faststart -an"
    return options.split()


def render_pictures(who):
    """The still and the face close up, both from the first frame it idles in."""
    from PIL import Image

    import characters

    frames = WORK / "pictures" / who
    frames.mkdir(parents=True, exist_ok=True)
    render_frames(who, "idle", "large", frames, 0, 10_000)
    whole = Image.open(frames / "0000.png").convert("RGB")
    out = ASSETS / who
    out.mkdir(exist_ok=True)
    whole.resize((STILL_SIZE, STILL_SIZE), Image.LANCZOS).save(out / "still.webp", quality=86)
    left, top, size = (round(part * whole.width) for part in characters.CHARACTERS[who].face)
    face = whole.crop((left, top, left + size, top + size))
    face.resize((FACE_SIZE, FACE_SIZE), Image.LANCZOS).save(out / "face.webp", quality=86)
    print(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    clip = commands.add_parser("clip", help="a mood's clip, from start to finish")
    clip.add_argument("--jobs", type=int, default=4, help="renders at once: one per core")
    frames = commands.add_parser("frames", help="some frames of a clip: what `clip` runs")
    frames.add_argument("--start", type=int, default=0)
    frames.add_argument("--step", type=int, default=1)
    for command in (clip, frames):
        command.add_argument("who")
        command.add_argument("mood")
        command.add_argument("--quality", choices=QUALITIES, default="small")
    commands.add_parser("pictures", help="its still and its face").add_argument("who")
    commands.add_parser("faces", help="its face, cut from each clip").add_argument("who")
    args = parser.parse_args()
    if args.command == "clip":
        render_clip(args.who, args.mood, args.quality, args.jobs)
    elif args.command == "pictures":
        render_pictures(args.who)
    elif args.command == "faces":
        for clip in sorted((ASSETS / args.who).glob("*.mp4")):
            if not clip.stem.endswith("-face"):
                cut_face(args.who, clip)
    else:
        out = WORK / args.quality / f"{args.mood}-{args.who}"
        out.mkdir(parents=True, exist_ok=True)
        render_frames(args.who, args.mood, args.quality, out, args.start, args.step)


if __name__ == "__main__":
    main()
