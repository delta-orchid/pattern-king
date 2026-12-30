<div align="center">

# 👑 Pattern King

**Turn one Push encoder to sweep 127 scale-aware melodic and harmonic patterns directly inside Ableton Live 12 MIDI clips — built on the fast clip-streaming engine of [DrumBud](https://github.com/delta-orchid/drumbud).**

[![Ableton Live](https://img.shields.io/badge/Ableton%20Live-12-black.svg?style=flat-square)](https://www.ableton.com/en/live/)
[![Push 3](https://img.shields.io/badge/Push%203-Standalone%20Ready-emerald.svg?style=flat-square)](https://www.ableton.com/en/push/)
[![Max for Live](https://img.shields.io/badge/Max%20for%20Live-MIDI%20Effect-blue.svg?style=flat-square)](https://www.ableton.com/en/live/max-for-live/)
[![ES5 JS](https://img.shields.io/badge/Engine-ES5%20JS-yellow.svg?style=flat-square)](src/pattern_king_engine.js)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

</div>

---

## Why Pattern King?

Sketching chord progressions, horn stabs, basslines, or string ostinatos on Push normally means switching between step-sequencing, chord mode, and clip editing just to audition a busier groove. **Pattern King** puts your entire phrase on Push **Bank 1**: pick an instrument, dial in up to four scale degrees (`I`–`VII`), and turn **Pattern** from `1` to `127` to stream scale-locked MIDI directly into your Session clip in real time.

## At a Glance

| Capability | Details |
| --- | --- |
| **Push Bank 1 (`Main`)** | `Pattern`, `Instrument`, `Deg1`–`Deg4`, `Length`, `Octave` (single-page layout) |
| **Scale Awareness** | Follows Live 12 / Push active scale (`live_set` `root_note` + `scale_intervals`, C Major fallback) |
| **Instruments** | `Keys`, `Horns`, `Strings`, `Bass`, `Guitar`, `Synth/Lead`, `Pluck/Mallets`, `Pad/Choir` |
| **Scale Degrees** | 4 progression slots (`Deg1`–`Deg4`: `Off`, `I`–`VII`; default `I`, `IV`, `V`, `VI`) |
| **Pattern Range** | `0` clears the clip; `1` (sparsest) → `127` (densest) per instrument & progression |
| **Clip Lengths** | `1 Bar`, `2 Bar`, `4 Bar`, `8 Bar`, `16 Bar` (default `4 Bar`) |
| **Target Clip** | Highlighted Session clip slot on the track (auto-creates if empty), or playing clip fallback |
| **Hardware Support** | Ableton Live 12, Push 2, Push 3 & Push 3 Standalone (pure Max + ES5 `js`, no `node.script`) |

### Push Bank 1 (`Main`) Mapping

| Encoder | Parameter | Values | Default |
| --- | --- | --- | --- |
| **1** | `Pattern` | `0` (Clear) – `127` (Densest) | `0` |
| **2** | `Instrument` | `Keys`, `Horns`, `Strings`, `Bass`, `Guitar`, `Synth/Lead`, `Pluck/Mallets`, `Pad/Choir` | `Keys` |
| **3** | `Deg1` | `Off`, `I`–`VII` | `I` |
| **4** | `Deg2` | `Off`, `I`–`VII` | `IV` |
| **5** | `Deg3` | `Off`, `I`–`VII` | `V` |
| **6** | `Deg4` | `Off`, `I`–`VII` | `VI` |
| **7** | `Length` | `1 Bar`, `2 Bar`, `4 Bar`, `8 Bar`, `16 Bar` | `4 Bar` |
| **8** | `Octave` | `-2` – `+2` | `0` |

## Key Features

- **Automatic Live 12 / Push Scale Lock:** Reads `live_set` `scale_mode`, `root_note`, and `scale_intervals` (falling back to C Major when Scale Mode is off) so every triad, 7th chord, bassline, and run stays strictly in key.
- **8 Idiomatic Instrument Engines:** Each instrument shapes register, voicing (`single`, `octave`, `fifth`, `triad`, `seventh`, `spread`, `stab`), articulation, and rhythmic feel across all 127 patterns.
- **Flexible 4-Slot Progression:** Active degree slots distribute evenly across the clip length (`1`–`16` bars); set unused slots to `Off` for 1-, 2-, or 3-chord vamps.
- **DrumBud-Speed Clip Streaming:** Uses a `16ms` leading+trailing throttle and `250ms` LOM cache to replace clip notes (`remove_notes_extended` across `0..127` + `add_new_notes`) live as you turn Push encoders.
- **MIDI Thru:** Passes incoming MIDI (`midiin` → `midiout`) untouched for live playing and recording.

---

## Installation

### Ableton Live 12 (macOS / Windows)

1. Clone the repository:
   ```bash
   git clone https://github.com/delta-orchid/pattern-king.git
   cd pattern-king
   ```
2. Copy `dist/PatternKing.amxd` and `dist/pattern_king_engine.js` (keep both in the same folder) into your Ableton User Library:
   ```bash
   cp dist/PatternKing.amxd dist/pattern_king_engine.js "$HOME/Music/Ableton/User Library/Presets/MIDI Effects/Max MIDI Effect/"
   ```
3. In Ableton Live 12, drag **PatternKing** from **User Library → Presets → MIDI Effects → Max MIDI Effect** onto a MIDI track **before** any Instrument or Instrument Rack.

### Push 3 Standalone

1. Load `PatternKing.amxd` in Ableton Live 12 on your computer.
2. Click **Edit** on the Pattern King title bar to open it in Max.
3. Click **Freeze** (snowflake icon) in the bottom-left toolbar and save (`Cmd+S`) so `pattern_king_engine.js` is embedded inside `PatternKing.amxd`.
4. Transfer the frozen `PatternKing.amxd` to your Push 3 User Library.

## Quick Start

1. Set your desired Scale on Push (or in Live 12's transport bar).
2. Select an empty Session clip slot on your instrument track.
3. Turn **Encoder 1 (`Pattern`)** on Push **Bank 1** from `0` upward — a MIDI clip is created automatically and updates live as you sweep `1`–`127`.
4. Adjust **Instrument** (`Encoder 2`), **Deg1–Deg4** (`Encoders 3–6`), **Length** (`Encoder 7`), or **Octave** (`Encoder 8`) at any time; turn **Pattern** back to `0` to clear the clip.

## Development & Tests

Rebuild `dist/PatternKing.amxd` and run the unit test suite (`9` tests):

```bash
python3 scripts/build_amxd.py && node tests/test_engine.js
```

## Related

- **[delta-orchid/drumbud](https://github.com/delta-orchid/drumbud)** — Companion 16-pad Push drum pattern generator sharing the same ES5 clip-streaming architecture.
- **[delta-orchid/pattern-king](https://github.com/delta-orchid/pattern-king)** — Source, `.amxd` builder (`scripts/build_amxd.py`), and ES5 engine (`src/pattern_king_engine.js`).

## License

MIT — see [LICENSE](LICENSE).
