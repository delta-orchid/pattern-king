# Pattern King

**Push-first, scale-aware Max for Live MIDI phrase generator for Ableton Live 12.**

Turn a single Push encoder from `1` to `127` to sweep density-ascending melodic and harmonic patterns directly into your Session clip—automatically respecting Live 12's active Scale, your chosen Instrument idiom, and your 4-slot Scale Degree progression (`I`, `IV`, `V`, `VI`, etc.).

## Push Bank 1 (`Main`)

| Encoder | Parameter | Values | Default |
| :--- | :--- | :--- | :--- |
| **1** | `Pattern` | `0` (Clear) – `127` (Densest) | `0` |
| **2** | `Instrument` | `Keys`, `Horns`, `Strings`, `Bass`, `Guitar`, `Synth/Lead`, `Pluck/Mallets`, `Pad/Choir` | `Keys` |
| **3** | `Deg1` | `Off`, `I`–`VII` | `I` |
| **4** | `Deg2` | `Off`, `I`–`VII` | `IV` |
| **5** | `Deg3` | `Off`, `I`–`VII` | `V` |
| **6** | `Deg4` | `Off`, `I`–`VII` | `VI` |
| **7** | `Length` | `1 Bar`, `2 Bar`, `4 Bar`, `8 Bar`, `16 Bar` | `4 Bar` |
| **8** | `Octave` | `-2` – `+2` | `0` |

## Key Features

- **Live 12 / Push Scale Awareness:** Reads `live_set` `scale_mode`, `root_note`, and `scale_intervals` (falling back to C Major when Scale Mode is off) so every generated chord, bassline, stab, and run stays strictly in key.
- **8 Instrument Idioms:** Each instrument shapes register, voicing (triads, 7ths, spread voicings, octaves, power fifths, monophonic grooves), note lengths, and rhythmic phrasing.
- **127 Density-Ascending Patterns:** `0` clears the clip; `1`–`127` scales smoothly from sparse downbeat anchors to dense 16th-note runs and fills.
- **DrumBud-Speed Clip Streaming:** Uses a `16ms` leading+trailing throttle and `250ms` LOM cache to overwrite the target Session clip (`remove_notes_extended` + `add_new_notes`) live as you turn encoders. Auto-creates a MIDI clip in the highlighted slot if empty.
- **Push 3 Standalone Safe:** Pure Max + ES5 `js` (no `node.script`).

## Installation

### Ableton Live 12 (macOS / Windows)

```bash
python3 scripts/build_amxd.py
cp dist/PatternKing.amxd dist/pattern_king_engine.js "$HOME/Music/Ableton/User Library/Presets/MIDI Effects/Max MIDI Effect/"
```

Drag **PatternKing** onto a MIDI track **before** any Instrument / Synth / Instrument Rack.

### Push 3 Standalone

1. Load `PatternKing.amxd` in Ableton Live 12 on your computer.
2. Click **Edit** on the device title bar to open it in Max.
3. Click **Freeze** (snowflake icon) and save (`Cmd+S`) so `pattern_king_engine.js` is embedded inside `PatternKing.amxd`.
4. Transfer the frozen `PatternKing.amxd` to your Push 3 User Library.

## Development & Tests

```bash
python3 scripts/build_amxd.py && node tests/test_engine.js
```
