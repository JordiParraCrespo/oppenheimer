# @oppenheimer/mascots

The bots' eight characters: plush scientists, one for each avatar colour. The
package holds their clips, their pictures, the list of them, and the Blender
scripts that make them. It has no React and no other dependency; the component
that shows one is `Mascot` in
[`@oppenheimer/design-system-web`](../frontend/design-system/web).

| Character | Colour | Wears, or holds |
| --- | --- | --- |
| Meitner | mint | a striped scarf |
| Oppie | tangerine | a fedora and a red tie |
| Albert | snow | wild white hair, a moustache and a tie |
| Bohr | sky | two electrons in orbit round its head |
| Curie | lilac | gold glasses, a glowing flask |
| Noether | lemon | a butterfly: one wing and its mirror |
| Feynman | coral | bongo drums |
| Wu | moss | a horseshoe magnet and its sparks |

## What each one has

| File | Size | For |
| --- | --- | --- |
| `assets/<name>/face.webp` | 96px, about 3 KB | a list, a tab: anywhere up to 44px, standing still |
| `assets/<name>/still.webp` | 256px, about 8 KB | the whole character before its clip can play, and under reduced motion |
| `assets/<name>/<mood>.mp4` | 256px, 30 to 80 KB | the whole character, moving: `idle`, `working`, `needs`, `asleep` (they loop) and `waking` (once) |
| `assets/<name>/<mood>-face.mp4` | 64px, 5 to 10 KB | the face alone in that clip, for a sidebar row |

A character may lack a clip: `MASCOT_FILES[name].clips[mood]`, and its
`faceClips[mood]`, is then undefined, and the component idles, or shows the still.

```ts
import { MASCOT_FILES, MASCOTS } from '@oppenheimer/mascots';

MASCOTS;                          // ['meitner', 'oppie', …], in the order of the avatar colours
MASCOT_FILES.curie.clips.working; // the clip's URL
```

`src/files.gen.ts` is written from what is in `assets/`: run
`pnpm --filter @oppenheimer/mascots generate` after adding or removing a file.
It names each file in a literal `new URL(…, import.meta.url)`, which is what
Vite and Next need to ship it.

## Making a clip

`studio/` models, poses and renders the characters in code, with Blender as a
Python library. There is no `.blend` file. It needs Python 3.13 and `ffmpeg`:

```bash
cd packages/mascots/studio
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt

.venv/bin/python render.py clip curie idle                  # assets/curie/idle.mp4
.venv/bin/python render.py clip curie idle --quality large  # .frames/large/idle-curie.mp4
.venv/bin/python render.py pictures curie                   # its still and its face
.venv/bin/python render.py faces curie                      # its face, cut again from each clip it has
```

| Quality | Size | For | One clip on four cores |
| --- | --- | --- | --- |
| `small` | 256px | the console; written into `assets/`, with its face cut from it | 5 to 10 minutes |
| `large` | 720px | a landing page, a post; left in `.frames/`, never committed here | about an hour |

It renders on the processor, one process a core (`--jobs`). Each frame is kept
in `.frames/`, so a render that stopped goes on where it was; delete
`.frames/` after changing a script, or the old frames are used.

| File | Holds |
| --- | --- |
| `plush.py` | the body, the fur, the face, the lights, and how a pose bends them |
| `characters.py` | the eight: colour, clothes, what it holds, where its face is |
| `sets.py` | what a mood puts around a character: a laptop, a page, confetti |
| `motion.py` | how it moves in each mood: springs between a few poses |
| `kitchen.py` | cooking, where each makes its own dish (Curie and Albert so far) |
| `shapes.py` | rings, cylinders, boxes, letters |
| `render.py` | the command |

- **Change a character**: its function in `characters.py`, then `pictures` and
  each of its clips.
- **Add a mood**: its things in `sets.py` (`SETS`), its frames in `motion.py`
  (`LENGTH` and `_frames`), a clip for each character. For the console to play
  it, add it to `MASCOT_MOODS` in `src/catalog.ts` and run `generate`.
  `cooking`, `stuck`, `done`, `milestone`, `notes` and `music` render today and
  are not in the console yet.
- **Add a character**: a line in `CHARACTERS`, its pictures and its clips, and
  its name in `MASCOTS`. A bot's character is its avatar colour, so the
  console also needs a ninth colour (`BOT_AVATAR_COLORS` and `BOT_CHARACTERS`
  in `@oppenheimer/shared`, `AVATAR_MASCOT` in the design system).
