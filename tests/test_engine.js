"use strict";

var assert = require("assert");
var engine = require("../src/pattern_king_engine.js");

var passed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log("  PASS:", name);
  } catch (err) {
    console.error("  FAIL:", name);
    console.error(err);
    process.exitCode = 1;
  }
}

function makeMockLiveAPI(fixtures) {
  return function MockLiveAPI(path) {
    this.path = path;
    var node = fixtures[path] || { id: 0 };
    this.id = node.id !== undefined ? node.id : 0;
    this.props = node.props || {};
    this.calls = node.calls || [];
    this.sets = node.sets || [];

    this.get = function (prop) {
      var val = this.props[prop];
      if (Array.isArray(val)) return val;
      return val !== undefined ? [val] : [];
    };
    this.set = function (prop, val) {
      this.props[prop] = val;
      this.sets.push({ prop: prop, val: val });
    };
    this.call = function () {
      var args = Array.prototype.slice.call(arguments);
      this.calls.push(args);
      if (args[0] === "create_clip" && node.onCreateClip) {
        node.onCreateClip(args[1]);
      }
    };
  };
}

function isPitchInScale(pitch, scale) {
  var pc = ((pitch - scale.rootNote) % 12 + 12) % 12;
  return scale.intervals.indexOf(pc) !== -1;
}

console.log("Running Pattern King Engine Tests...");

test("Pattern 0 clears notes for every instrument", function () {
  for (var i = 0; i < engine.INSTRUMENTS.length; i++) {
    var notes = engine.generatePatternNotes(i, 0, engine.DEFAULT_SCALE, [1, 4, 5, 6], 4, 0);
    assert.strictEqual(notes.length, 0, "Instrument " + i + " pattern 0 must be empty");
  }
});

test("All 8 instruments x 127 patterns produce valid, collision-free, in-scale notes", function () {
  var scales = [
    { name: "C Major", rootNote: 0, intervals: [0, 2, 4, 5, 7, 9, 11] },
    { name: "A Minor", rootNote: 9, intervals: [0, 2, 3, 5, 7, 8, 10] },
    { name: "D Dorian", rootNote: 2, intervals: [0, 2, 3, 5, 7, 9, 10] },
    { name: "F# Pentatonic Minor", rootNote: 6, intervals: [0, 3, 5, 7, 10] }
  ];

  for (var instIdx = 0; instIdx < engine.INSTRUMENTS.length; instIdx++) {
    var sc = scales[instIdx % scales.length];
    for (var pat = 1; pat <= 127; pat++) {
      var notes = engine.generatePatternNotes(instIdx, pat, sc, [1, 4, 5, 6], 4, 0);
      assert(notes.length > 0, "Inst " + instIdx + " pat " + pat + " should emit >= 1 note");

      var seen = {};
      for (var n = 0; n < notes.length; n++) {
        var note = notes[n];
        assert(note.pitch >= 0 && note.pitch <= 127, "Pitch out of range: " + note.pitch);
        assert(note.velocity >= 1 && note.velocity <= 127, "Velocity out of range: " + note.velocity);
        assert(note.duration >= 0.05, "Duration too short: " + note.duration);
        assert(note.start_time >= 0 && note.start_time < 16.0, "Start time out of 4-bar bounds: " + note.start_time);
        assert(note.start_time + note.duration <= 16.0001, "Note overflows clip end");
        assert(isPitchInScale(note.pitch, sc), "Pitch " + note.pitch + " not in " + sc.name);

        var key = note.pitch + "@" + note.start_time.toFixed(4);
        assert(!seen[key], "Duplicate note collision: " + key);
        seen[key] = true;
      }
    }
  }
});

test("Density ascends from pattern 1 to pattern 127 for every instrument", function () {
  for (var i = 0; i < engine.INSTRUMENTS.length; i++) {
    var sparse = engine.generatePatternNotes(i, 1, engine.DEFAULT_SCALE, [1, 4, 5, 6], 4, 0);
    var mid = engine.generatePatternNotes(i, 64, engine.DEFAULT_SCALE, [1, 4, 5, 6], 4, 0);
    var dense = engine.generatePatternNotes(i, 127, engine.DEFAULT_SCALE, [1, 4, 5, 6], 4, 0);
    assert(sparse.length < dense.length, "Expected dense > sparse for " + engine.INSTRUMENTS[i].name);
    assert(mid.length <= dense.length, "Expected dense >= mid for " + engine.INSTRUMENTS[i].name);
  }
});

test("Supports 1, 2, 4, 8, and 16 bar lengths", function () {
  var lengths = [1, 2, 4, 8, 16];
  for (var i = 0; i < lengths.length; i++) {
    var bars = lengths[i];
    var notes = engine.generatePatternNotes(0, 80, engine.DEFAULT_SCALE, [1, 4, 5, 6], bars, 0);
    assert(notes.length > 0, "Expected notes for " + bars + " bars");
    var maxStart = 0;
    for (var n = 0; n < notes.length; n++) {
      if (notes[n].start_time > maxStart) maxStart = notes[n].start_time;
      assert(notes[n].start_time + notes[n].duration <= bars * 4.0 + 0.0001);
    }
    if (bars >= 2) {
      assert(maxStart >= (bars - 1) * 4.0, "Expected multi-bar phrasing to reach final bar for " + bars + " bars");
    }
  }
});

test("Degree slots handle partial Off and all-Off fallback to I", function () {
  var partial = engine.getActiveDegrees([1, 0, 5, 0]);
  assert.deepStrictEqual(partial, [1, 5]);

  var allOff = engine.getActiveDegrees([0, 0, 0, 0]);
  assert.deepStrictEqual(allOff, [1]);

  var notes = engine.generatePatternNotes(3, 40, engine.DEFAULT_SCALE, [0, 0, 0, 0], 1, 0);
  assert(notes.length > 0);
});

test("Octave shift (-2..+2) stays within MIDI 0..127", function () {
  var lowBass = engine.generatePatternNotes(3, 64, engine.DEFAULT_SCALE, [1, 4, 5, 6], 2, -2);
  var highLead = engine.generatePatternNotes(5, 64, engine.DEFAULT_SCALE, [1, 4, 5, 6], 2, 2);
  var i;
  for (i = 0; i < lowBass.length; i++) {
    assert(lowBass[i].pitch >= 0 && lowBass[i].pitch <= 127);
  }
  for (i = 0; i < highLead.length; i++) {
    assert(highLead[i].pitch >= 0 && highLead[i].pitch <= 127);
  }
});

test("getActiveScale reads Live 12 scale_mode=1 and falls back to C Major when off", function () {
  var MockOn = makeMockLiveAPI({
    "live_set": {
      id: 1,
      props: {
        scale_mode: 1,
        root_note: 7,
        scale_intervals: [0, 2, 3, 5, 7, 9, 10]
      }
    }
  });
  var scOn = engine.getActiveScale(MockOn);
  assert.strictEqual(scOn.rootNote, 7);
  assert.deepStrictEqual(scOn.intervals, [0, 2, 3, 5, 7, 9, 10]);

  var MockOff = makeMockLiveAPI({
    "live_set": {
      id: 1,
      props: {
        scale_mode: 0,
        root_note: 7,
        scale_intervals: [0, 2, 3, 5, 7, 9, 10]
      }
    }
  });
  var scOff = engine.getActiveScale(MockOff);
  assert.strictEqual(scOff.rootNote, 0);
  assert.deepStrictEqual(scOff.intervals, [0, 2, 4, 5, 7, 9, 11]);
});

test("resolveTargetClip auto-creates MIDI clip in empty highlighted slot", function () {
  var fixtures = {
    "this_device canonical_parent": { id: 10, props: { playing_slot_index: -1 } },
    "live_set view highlighted_clip_slot": {
      id: 20,
      props: { has_clip: 0 },
      calls: [],
      onCreateClip: function () {
        fixtures["live_set view highlighted_clip_slot"].props.has_clip = 1;
        fixtures["live_set view highlighted_clip_slot clip"] = {
          id: 30,
          props: { is_midi_clip: 1, end_marker: 16.0, loop_end: 16.0 },
          calls: [],
          sets: []
        };
      }
    },
    "live_set view highlighted_clip_slot canonical_parent": { id: 10 }
  };

  var Mock = makeMockLiveAPI(fixtures);
  var clip = engine.resolveTargetClip(4, Mock);
  assert(clip && clip.id === 30, "Expected auto-created MIDI clip");
  assert.strictEqual(fixtures["live_set view highlighted_clip_slot"].calls[0][0], "create_clip");
  assert.strictEqual(fixtures["live_set view highlighted_clip_slot"].calls[0][1], 16.0);
});

test("writePatternToClip replaces 0..127 and adds notes (or clears on pattern 0)", function () {
  var clip = {
    id: 50,
    props: { end_marker: 16.0 },
    calls: [],
    get: function (p) { return [this.props[p]]; },
    call: function () { this.calls.push(Array.prototype.slice.call(arguments)); }
  };

  engine.writePatternToClip(clip, {
    pattern: 48,
    instrumentIdx: 0,
    degrees: [1, 4, 5, 6],
    lengthBars: 4,
    octaveShift: 0
  }, engine.DEFAULT_SCALE, 16.0);

  assert.strictEqual(clip.calls[0][0], "remove_notes_extended");
  assert.strictEqual(clip.calls[0][1], 0);
  assert.strictEqual(clip.calls[0][2], 128);
  assert.strictEqual(clip.calls[1][0], "add_new_notes");
  assert(clip.calls[1][1].notes.length > 0);

  clip.calls = [];
  engine.writePatternToClip(clip, {
    pattern: 0,
    instrumentIdx: 0,
    degrees: [1, 4, 5, 6],
    lengthBars: 4,
    octaveShift: 0
  }, engine.DEFAULT_SCALE, 16.0);

  assert.strictEqual(clip.calls.length, 1);
  assert.strictEqual(clip.calls[0][0], "remove_notes_extended");
});

console.log("All " + passed + " tests passed.");
