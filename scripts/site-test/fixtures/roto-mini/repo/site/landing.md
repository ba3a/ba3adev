---
layout:
  hero: terminal
  visual:
    hero: pre
    problem: blockquote
    timeline: ul
    spec-example: pre
    quick-start: pre
  dogfood: gitlog
  when: time
  brand: 5
  strings:
    terminal_title: "pixelmill — demo"
    hero_terminal: A made-up terminal session that mills a made-up clip.
    dogfood_terminal: A made-up git log of the made-up tool.
    chat: A made-up chat in which the person keeps asking for the next frame.
accent:
  light:
    accent: "#2a6f8f"
    accent-text: "#1f5a77"
    accent-soft: "#dcecf3"
    term-accent: "#7cc4e0"
    on-accent: "#ffffff"
  dark:
    accent: "#6cbbe0"
    accent-text: "#6cbbe0"
    accent-soft: "#13262f"
    term-accent: "#7cc4e0"
    on-accent: "#10181c"
---

<div class="section-marker" id="hero"></div>

###### For people who mill pixels

# Pick a clip. Mill the frames. Keep the best ones.

Pixelmill is a pretend tool for the tests. It turns a made-up clip into made-up sprites, and every sprite is yours to finish.

[Get it on the fixture host →](https://code.example/fixture/pixelmill) [Try the demo](#quick-start)

- Made up from the first line
- No network needed
- Any desktop
- Apache-2.0 licensed

```console
$ pixelmill mill clip.mp4 --frames 12
clip.mp4: 12 frame(s) -> sprites/clip
Frames kept for review (2)
  sprites/clip/frame-04.png
  sprites/clip/frame-09.png

$ pixelmill check sprites/clip
sprites/clip: 12 frame(s) checked, no failures
```

<div class="section-marker" id="problem"></div>

###### The problem

## Every clip becomes a chore

A clip has hundreds of frames. You pick a few by hand, and you lose the one you wanted.

The tool is not slow. The picking is.

> **You:** which frames are the sharp ones?
>
> **Claude:** I looked at all of them. Frames 4 and 9 are sharp.
>
> **You:** and the rest?
>
> **Claude:** The rest are blurred. Shall I list them?

<div class="section-marker" id="audience"></div>

###### Who it is for

## Made for a few kinds of people

- **🎞️ Clip makers.** You film a short clip and want sprites out of it.
- **🖌️ Pixel painters.** You finish frames by hand and want a clean start.
- **🧭 Tool tinkerers.** You like a tool you can read in one evening.

<div class="section-marker" id="how-it-works"></div>

###### How it works

## Three steps. Each one ends at a check.

Each step writes its files in a folder of its own. A step that fails stops the run.

| Step | What happens | Check |
|------|--------------|-------|
| **01 · mill** | Reads the clip and writes one picture for each frame. | The folder has the frames |
| **02 · pick** | Scores each frame and keeps the sharp ones. | At least one frame is kept |
| **03 · check** | Opens each kept frame and measures it. | `no failures` is printed |

<div class="section-marker" id="timeline"></div>

###### Your evening

## One command. Then you paint.

You choose the clip. The tool does the counting.

- **19:00** · *you* · Film a clip of the pier.
- **19:05** · *you* · `pixelmill mill`. The tool writes 12 frames.
- **19:06** · The pick step keeps two frames.
- **19:07** · The check step prints `no failures`.
- **19:30** · *you* · You paint the two frames.

<div class="section-marker" id="spec-example"></div>

###### The input

## A job file is just Markdown

Say which clip you have and how many frames you want. The clearer the job file, the fewer frames you throw away.

Tip: write the job file after you film, not before.

```markdown
# Pier clip

## Goal
Twelve frames of the pier at low tide.

## Settings
1. Read `clip.mp4`.
2. Keep the two sharpest frames.
3. Write them to `sprites/pier`.

## Done when
- The folder has two frames.
- The check prints `no failures`.
```

<div class="section-marker" id="features"></div>

###### Why it is calm

## Small steps, so nothing surprises you

- **🧱 Plain files.** Each frame is one picture in one folder. No hidden state.
- **🔍 A real check.** The check opens each kept frame. It does not trust the step before.
- **🧪 Repeatable.** The same clip gives the same frames every time.
- **🔒 Offline.** Nothing leaves your machine. Nothing needs a network.

<div class="section-marker" id="compare"></div>

###### Compared

## Pixelmill and the rest

| | Pixelmill | By hand |
|---|---|---|
| Picks sharp frames | Yes | If you have the time |
| Repeatable | Yes | No |
| Needs a network | No | No |
| Works on any clip | Yes | Yes |

<div class="section-marker" id="dogfood"></div>

###### Dogfooding

## Pixelmill mills its own demo

The demo clip on this page is milled by Pixelmill. The tool is held by its own check.

- **12** · frames in the demo clip
- **2** · frames kept by the pick step
- **0** · frames the check rejected
- **40+** · unit tests guarding the steps

The made-up `git log` of the demo:

```console
$ git log --format='%h %s%n    %b'
a1b2c3d feat: Pick the sharp frames
    specloop step 2/3 (2) of specs/demo.md
b2c3d4e feat: Mill the frames of a clip
    specloop step 1/3 (1) of specs/demo.md
…
c3d4e5f docs: Describe the job file
    specloop step 3/3 (3) of specs/demo.md
```

<div class="section-marker" id="quick-start"></div>

###### Quick start

## Run it on a clip

You need a desktop and a clip. The tool needs no setup and no account.

Then read the frames in the folder.

```bash
# once
pixelmill mill clip.mp4 --frames 12

# keep the sharp frames
pixelmill pick sprites/clip

# measure them
pixelmill check sprites/clip
```

<div class="section-marker" id="faq"></div>

###### FAQ

## Questions people ask

### Does it cost anything?

No. Pixelmill is made up, and so is its price.

### Does it need a network?

Never. It reads a clip from your disk and writes frames to your disk.

### Which clips work?

Any clip that a made-up decoder can open. Short clips work best.

<div class="section-marker" id="final-cta"></div>

## Mill your first clip

Pick a clip. Run one command. Paint the frames.

[Get Pixelmill](https://code.example/fixture/pixelmill) [Read the guides](https://code.example/fixture/pixelmill/tree/main/docs)

---

Pixelmill · Apache-2.0 · made up for the tests. Nothing here is real.
