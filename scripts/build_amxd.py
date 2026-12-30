#!/usr/bin/env python3
"""
Builds dist/PatternKing.amxd (Ableton Live 12 Max MIDI Effect) and copies
src/pattern_king_engine.js into dist/pattern_king_engine.js.
"""

import json
import os
import shutil
import struct

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_JS = os.path.join(ROOT_DIR, "src", "pattern_king_engine.js")
DIST_DIR = os.path.join(ROOT_DIR, "dist")
OUT_AMXD = os.path.join(DIST_DIR, "PatternKing.amxd")
OUT_JS = os.path.join(DIST_DIR, "pattern_king_engine.js")

INSTRUMENT_ENUM = [
    "Keys",
    "Horns",
    "Strings",
    "Bass",
    "Guitar",
    "Synth/Lead",
    "Pluck/Mallets",
    "Pad/Choir",
]

DEGREE_ENUM = ["Off", "I", "II", "III", "IV", "V", "VI", "VII"]
LENGTH_ENUM = ["1 Bar", "2 Bar", "4 Bar", "8 Bar", "16 Bar"]


def make_box(box_dict):
    return {"box": box_dict}


def make_line(src_id, src_outlet, dst_id, dst_inlet):
    return {
        "patchline": {
            "source": [src_id, src_outlet],
            "destination": [dst_id, dst_inlet],
        }
    }


def build_patcher():
    boxes = []
    lines = []

    # 1. MIDI Thru (midiin -> midiout)
    boxes.append(make_box({
        "id": "obj-midiin",
        "maxclass": "newobj",
        "text": "midiin",
        "numinlets": 1,
        "numoutlets": 1,
        "outlettype": ["int"],
        "patching_rect": [20.0, 20.0, 45.0, 22.0],
    }))
    boxes.append(make_box({
        "id": "obj-midiout",
        "maxclass": "newobj",
        "text": "midiout",
        "numinlets": 1,
        "numoutlets": 0,
        "patching_rect": [20.0, 70.0, 50.0, 22.0],
    }))
    lines.append(make_line("obj-midiin", 0, "obj-midiout", 0))

    # 2. live.thisdevice -> js pattern_king_engine.js
    boxes.append(make_box({
        "id": "obj-thisdevice",
        "maxclass": "newobj",
        "text": "live.thisdevice",
        "numinlets": 1,
        "numoutlets": 2,
        "outlettype": ["bang", "bang"],
        "patching_rect": [100.0, 20.0, 88.0, 22.0],
    }))
    boxes.append(make_box({
        "id": "obj-js",
        "maxclass": "newobj",
        "text": "js pattern_king_engine.js",
        "numinlets": 1,
        "numoutlets": 1,
        "outlettype": [""],
        "patching_rect": [100.0, 290.0, 160.0, 22.0],
        "saved_object_attributes": {
            "filename": "pattern_king_engine.js",
            "parameter_enable": 0,
        },
    }))
    lines.append(make_line("obj-thisdevice", 0, "obj-js", 0))

    # 3. Title & Subtitle in Presentation Mode
    boxes.append(make_box({
        "id": "obj-title",
        "maxclass": "comment",
        "text": "PATTERN KING",
        "fontface": 1,
        "fontsize": 12.0,
        "patching_rect": [220.0, 20.0, 110.0, 20.0],
        "presentation": 1,
        "presentation_rect": [12.0, 8.0, 110.0, 20.0],
    }))
    boxes.append(make_box({
        "id": "obj-sub",
        "maxclass": "comment",
        "text": "Scale-Aware Push Phrase Generator",
        "fontsize": 10.0,
        "patching_rect": [340.0, 20.0, 220.0, 18.0],
        "presentation": 1,
        "presentation_rect": [124.0, 9.0, 220.0, 18.0],
    }))

    # 4. Bank 1 Controls (8 Push Encoders)
    # 4a. Pattern (0..127)
    boxes.append(make_box({
        "id": "obj-pattern",
        "maxclass": "live.dial",
        "varname": "Pattern",
        "numinlets": 1,
        "numoutlets": 2,
        "outlettype": ["", "float"],
        "parameter_enable": 1,
        "patching_rect": [20.0, 120.0, 48.0, 48.0],
        "presentation": 1,
        "presentation_rect": [12.0, 40.0, 48.0, 48.0],
        "saved_attribute_attributes": {
            "valueof": {
                "parameter_longname": "Pattern",
                "parameter_shortname": "Pattern",
                "parameter_type": 1,
                "parameter_mmin": 0.0,
                "parameter_mmax": 127.0,
                "parameter_unitstyle": 0,
                "parameter_initial_enable": 1,
                "parameter_initial": [0.0],
                "parameter_automatable": 1,
            }
        },
    }))
    boxes.append(make_box({
        "id": "obj-prep-pattern",
        "maxclass": "newobj",
        "text": "prepend pattern",
        "numinlets": 1,
        "numoutlets": 1,
        "outlettype": [""],
        "patching_rect": [20.0, 180.0, 96.0, 22.0],
    }))
    lines.append(make_line("obj-pattern", 0, "obj-prep-pattern", 0))
    lines.append(make_line("obj-prep-pattern", 0, "obj-js", 0))

    # 4b. Instrument (Enum 0..7)
    boxes.append(make_box({
        "id": "obj-instrument",
        "maxclass": "live.menu",
        "varname": "Instrument",
        "numinlets": 1,
        "numoutlets": 3,
        "outlettype": ["", "", "float"],
        "parameter_enable": 1,
        "patching_rect": [90.0, 120.0, 96.0, 20.0],
        "presentation": 1,
        "presentation_rect": [68.0, 54.0, 92.0, 20.0],
        "saved_attribute_attributes": {
            "valueof": {
                "parameter_longname": "Instrument",
                "parameter_shortname": "Inst",
                "parameter_type": 2,
                "parameter_enum": INSTRUMENT_ENUM,
                "parameter_unitstyle": 9,
                "parameter_initial_enable": 1,
                "parameter_initial": [0.0],
                "parameter_automatable": 1,
            }
        },
    }))
    boxes.append(make_box({
        "id": "obj-prep-instrument",
        "maxclass": "newobj",
        "text": "prepend instrument",
        "numinlets": 1,
        "numoutlets": 1,
        "outlettype": [""],
        "patching_rect": [90.0, 180.0, 114.0, 22.0],
    }))
    lines.append(make_line("obj-instrument", 0, "obj-prep-instrument", 0))
    lines.append(make_line("obj-prep-instrument", 0, "obj-js", 0))

    # 4c. Deg1..Deg4 (Default: I, IV, V, VI)
    default_degrees = [1.0, 4.0, 5.0, 6.0]
    for idx in range(4):
        name = "Deg{}".format(idx + 1)
        dial_id = "obj-deg-{}".format(idx)
        prep_id = "obj-prep-deg-{}".format(idx)
        px = 200.0 + idx * 62.0
        pres_x = 170.0 + idx * 50.0

        boxes.append(make_box({
            "id": dial_id,
            "maxclass": "live.dial",
            "varname": name,
            "numinlets": 1,
            "numoutlets": 2,
            "outlettype": ["", "float"],
            "parameter_enable": 1,
            "patching_rect": [px, 120.0, 44.0, 48.0],
            "presentation": 1,
            "presentation_rect": [pres_x, 40.0, 44.0, 48.0],
            "saved_attribute_attributes": {
                "valueof": {
                    "parameter_longname": name,
                    "parameter_shortname": name,
                    "parameter_type": 2,
                    "parameter_enum": DEGREE_ENUM,
                    "parameter_unitstyle": 9,
                    "parameter_initial_enable": 1,
                    "parameter_initial": [default_degrees[idx]],
                    "parameter_automatable": 1,
                }
            },
        }))
        boxes.append(make_box({
            "id": prep_id,
            "maxclass": "newobj",
            "text": "prepend degree {}".format(idx),
            "numinlets": 1,
            "numoutlets": 1,
            "outlettype": [""],
            "patching_rect": [px, 180.0, 102.0, 22.0],
        }))
        lines.append(make_line(dial_id, 0, prep_id, 0))
        lines.append(make_line(prep_id, 0, "obj-js", 0))

    # 4d. Length (1, 2, 4, 8, 16 Bar — default 4 Bar = index 2)
    boxes.append(make_box({
        "id": "obj-length",
        "maxclass": "live.tab",
        "varname": "Length",
        "numinlets": 1,
        "numoutlets": 3,
        "outlettype": ["", "", "float"],
        "parameter_enable": 1,
        "num_lines_patching": 2,
        "num_lines_presentation": 2,
        "patching_rect": [460.0, 120.0, 110.0, 40.0],
        "presentation": 1,
        "presentation_rect": [374.0, 44.0, 96.0, 40.0],
        "saved_attribute_attributes": {
            "valueof": {
                "parameter_longname": "Length",
                "parameter_shortname": "Length",
                "parameter_type": 2,
                "parameter_enum": LENGTH_ENUM,
                "parameter_unitstyle": 9,
                "parameter_initial_enable": 1,
                "parameter_initial": [2.0],
                "parameter_automatable": 1,
            }
        },
    }))
    boxes.append(make_box({
        "id": "obj-prep-len",
        "maxclass": "newobj",
        "text": "prepend length_idx",
        "numinlets": 1,
        "numoutlets": 1,
        "outlettype": [""],
        "patching_rect": [460.0, 180.0, 115.0, 22.0],
    }))
    lines.append(make_line("obj-length", 0, "obj-prep-len", 0))
    lines.append(make_line("obj-prep-len", 0, "obj-js", 0))

    # 4e. Octave (-2..+2)
    boxes.append(make_box({
        "id": "obj-octave",
        "maxclass": "live.dial",
        "varname": "Octave",
        "numinlets": 1,
        "numoutlets": 2,
        "outlettype": ["", "float"],
        "parameter_enable": 1,
        "patching_rect": [585.0, 120.0, 44.0, 48.0],
        "presentation": 1,
        "presentation_rect": [478.0, 40.0, 44.0, 48.0],
        "saved_attribute_attributes": {
            "valueof": {
                "parameter_longname": "Octave",
                "parameter_shortname": "Octave",
                "parameter_type": 1,
                "parameter_mmin": -2.0,
                "parameter_mmax": 2.0,
                "parameter_unitstyle": 0,
                "parameter_initial_enable": 1,
                "parameter_initial": [0.0],
                "parameter_automatable": 1,
            }
        },
    }))
    boxes.append(make_box({
        "id": "obj-prep-oct",
        "maxclass": "newobj",
        "text": "prepend octave",
        "numinlets": 1,
        "numoutlets": 1,
        "outlettype": [""],
        "patching_rect": [585.0, 180.0, 92.0, 22.0],
    }))
    lines.append(make_line("obj-octave", 0, "obj-prep-oct", 0))
    lines.append(make_line("obj-prep-oct", 0, "obj-js", 0))

    # 5. live.banks for Push Encoder Bank 1
    boxes.append(make_box({
        "id": "obj-banks",
        "maxclass": "newobj",
        "text": "live.banks",
        "numinlets": 1,
        "numoutlets": 1,
        "outlettype": [""],
        "patching_rect": [290.0, 290.0, 80.0, 22.0],
    }))
    lines.append(make_line("obj-js", 0, "obj-banks", 0))

    parameters = {
        "obj-pattern": ["Pattern", "Pattern", 0],
        "obj-instrument": ["Instrument", "Inst", 0],
        "obj-deg-0": ["Deg1", "Deg1", 0],
        "obj-deg-1": ["Deg2", "Deg2", 0],
        "obj-deg-2": ["Deg3", "Deg3", 0],
        "obj-deg-3": ["Deg4", "Deg4", 0],
        "obj-length": ["Length", "Length", 0],
        "obj-octave": ["Octave", "Octave", 0],
        "parameterbanks": {
            "0": {
                "index": 0,
                "name": "Main",
                "parameters": [
                    "Pattern",
                    "Instrument",
                    "Deg1",
                    "Deg2",
                    "Deg3",
                    "Deg4",
                    "Length",
                    "Octave",
                ],
            }
        },
        "inherited_shortname": 1,
    }

    return {
        "patcher": {
            "fileversion": 1,
            "appversion": {
                "major": 8,
                "minor": 6,
                "revision": 0,
                "architecture": "x64",
                "modernui": 1,
            },
            "classnamespace": "box",
            "rect": [100.0, 100.0, 700.0, 360.0],
            "openinpresentation": 1,
            "default_fontsize": 11.0,
            "default_fontname": "Arial",
            "devicewidth": 540.0,
            "openrect": [0.0, 0.0, 540.0, 110.0],
            "boxes": boxes,
            "lines": lines,
            "parameters": parameters,
            "dependency_cache": [
                {
                    "name": "pattern_king_engine.js",
                    "bootpath": ".",
                    "type": "TEXT",
                    "implicit": 1,
                }
            ],
            "autosave": 0,
        }
    }


def write_amxd(patcher_dict, out_path):
    json_bytes = json.dumps(patcher_dict, separators=(",", ":")).encode("utf-8")
    header = (
        b"ampf"
        + struct.pack("<I", 4)
        + b"mmmm"
        + b"meta"
        + struct.pack("<I", 4)
        + struct.pack("<I", 0)
        + b"ptch"
        + struct.pack("<I", len(json_bytes))
    )
    with open(out_path, "wb") as f:
        f.write(header)
        f.write(json_bytes)


def main():
    os.makedirs(DIST_DIR, exist_ok=True)
    patcher = build_patcher()
    write_amxd(patcher, OUT_AMXD)
    shutil.copy2(SRC_JS, OUT_JS)
    print("Built:", OUT_AMXD)
    print("Copied:", OUT_JS)


if __name__ == "__main__":
    main()
