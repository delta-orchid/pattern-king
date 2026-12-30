/**
 * Pattern King Engine (Max for Live `js` + Node.js testable)
 *
 * Push-first melodic & harmonic pattern generator:
 * - Respects Live 12 / Push active scale (root_note + scale_intervals)
 * - 8 Instrument idioms (Keys, Horns, Strings, Bass, Guitar, Synth/Lead, Pluck/Mallets, Pad/Choir)
 * - 4 Scale Degree progression slots (Off, I..VII)
 * - 127 density-ascending patterns (0 = clear, 1..127 = sparse -> dense)
 * - Fast 16ms leading+trailing throttle + 250ms LOM cache (matching DrumBud)
 *
 * ES5-strict compatible for Max's SpiderMonkey `js` engine (Push 3 Standalone safe).
 */

/* global inlets, outlets, autowatch, post, Task, LiveAPI */

if (typeof inlets !== "undefined") {
  inlets = 1;
  outlets = 1;
  autowatch = 1;
}

var STEPS_PER_BAR = 16;
var STEP_BEATS = 0.25;
var THROTTLE_MS = 16;
var CACHE_TTL_MS = 250;

var INSTRUMENTS = [
  { id: "keys",   name: "Keys",          baseOct: 3 },
  { id: "horns",  name: "Horns",         baseOct: 3 },
  { id: "strings",name: "Strings",       baseOct: 3 },
  { id: "bass",   name: "Bass",          baseOct: 1 },
  { id: "guitar", name: "Guitar",        baseOct: 2 },
  { id: "lead",   name: "Synth/Lead",    baseOct: 4 },
  { id: "pluck",  name: "Pluck/Mallets", baseOct: 4 },
  { id: "pad",    name: "Pad/Choir",     baseOct: 3 }
];

var DEFAULT_SCALE = {
  rootNote: 0,
  intervals: [0, 2, 4, 5, 7, 9, 11] // C Major
};

var state = {
  pattern: 0,             // 0 = clear, 1..127
  instrumentIdx: 0,       // 0..7
  degrees: [1, 4, 5, 6],  // 4 slots: 0 = Off, 1..7 = I..VII
  lengthBars: 4,          // 1, 2, 4, 8, 16
  octaveShift: 0,         // -2..+2
  dirty: false
};

var throttleTask = null;
var throttleScheduled = false;
var lastFlushMs = 0;

var clipCache = {
  clip: null,
  clipEnd: 0,
  timestamp: 0
};

var scaleCache = {
  scale: null,
  timestamp: 0
};

// ============================================================================
// Utilities (ES5-safe)
// ============================================================================

function makeRng(seed) {
  var x = (seed >>> 0) || 1;
  return function () {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

function euclidean(pulses, steps, rotation) {
  var pattern = [];
  var k;
  if (pulses <= 0) {
    for (k = 0; k < steps; k++) pattern.push(0);
    return pattern;
  }
  if (pulses >= steps) {
    for (k = 0; k < steps; k++) pattern.push(1);
    return pattern;
  }
  var bucket = 0;
  for (k = 0; k < steps; k++) {
    bucket += pulses;
    if (bucket >= steps) {
      bucket -= steps;
      pattern.push(1);
    } else {
      pattern.push(0);
    }
  }
  var rot = ((rotation % steps) + steps) % steps;
  if (rot === 0) return pattern;
  var rotated = [];
  for (k = 0; k < steps; k++) {
    rotated.push(pattern[(k - rot + steps) % steps]);
  }
  return rotated;
}

function normalizeLengthBars(lengthBars) {
  if (lengthBars === 1 || lengthBars === 2 || lengthBars === 4 || lengthBars === 8 || lengthBars === 16) {
    return lengthBars;
  }
  return 4;
}

function clampInt(val, minVal, maxVal) {
  var n = Math.round(val);
  if (n < minVal) return minVal;
  if (n > maxVal) return maxVal;
  return n;
}

function clampMidi(pitch) {
  var p = Math.round(pitch);
  while (p < 0) p += 12;
  while (p > 127) p -= 12;
  return p;
}

function metricVelocity(stepInBar, rng, minVel, maxVel) {
  var accent;
  if (stepInBar === 0) {
    accent = 1.0;
  } else if (stepInBar % 8 === 0) {
    accent = 0.88;
  } else if (stepInBar % 4 === 0) {
    accent = 0.78;
  } else if (stepInBar % 2 === 0) {
    accent = 0.62;
  } else {
    accent = 0.45;
  }
  var jitter = (rng() - 0.5) * 0.12;
  var norm = Math.max(0.0, Math.min(1.0, accent + jitter));
  return clampInt(minVel + norm * (maxVel - minVel), 1, 127);
}

// ============================================================================
// LiveAPI Helpers & Scale Resolution
// ============================================================================

function getApiProp(api, prop) {
  if (!api) return null;
  var raw = api.get(prop);
  if (Array.isArray(raw)) {
    return raw.length > 0 ? raw[0] : null;
  }
  return raw;
}

function isValidApi(api) {
  return Boolean(api && api.id && String(api.id) !== "0");
}

function parseScaleIntervals(raw) {
  var arr = [];
  var i, v;
  if (Array.isArray(raw)) {
    for (i = 0; i < raw.length; i++) {
      v = parseInt(raw[i], 10);
      if (!isNaN(v) && v >= 0 && v < 12 && arr.indexOf(v) === -1) {
        arr.push(v);
      }
    }
  } else if (typeof raw === "string" && raw.length > 0) {
    var parts = raw.split(/\s+/);
    for (i = 0; i < parts.length; i++) {
      v = parseInt(parts[i], 10);
      if (!isNaN(v) && v >= 0 && v < 12 && arr.indexOf(v) === -1) {
        arr.push(v);
      }
    }
  }
  arr.sort(function (a, b) { return a - b; });
  return arr;
}

function getActiveScale(ApiCtor) {
  var LiveApiClass = ApiCtor || (typeof LiveAPI !== "undefined" ? LiveAPI : null);
  if (!LiveApiClass) {
    return { rootNote: DEFAULT_SCALE.rootNote, intervals: DEFAULT_SCALE.intervals.slice() };
  }

  var now = Date.now();
  if (!ApiCtor && scaleCache.scale && (now - scaleCache.timestamp) < CACHE_TTL_MS) {
    return scaleCache.scale;
  }

  var result = {
    rootNote: DEFAULT_SCALE.rootNote,
    intervals: DEFAULT_SCALE.intervals.slice()
  };

  var liveSet = new LiveApiClass("live_set");
  if (isValidApi(liveSet)) {
    var scaleMode = Number(getApiProp(liveSet, "scale_mode"));
    if (scaleMode === 1) {
      var root = parseInt(getApiProp(liveSet, "root_note"), 10);
      var rawIntervals = liveSet.get("scale_intervals");
      var intervals = parseScaleIntervals(rawIntervals);
      if (!isNaN(root) && root >= 0 && root < 12 && intervals.length >= 2) {
        result = { rootNote: root, intervals: intervals };
      }
    }
  }

  if (!ApiCtor) {
    scaleCache.scale = result;
    scaleCache.timestamp = now;
  }
  return result;
}

// ============================================================================
// Diatonic Harmony & Progression Helpers
// ============================================================================

/**
 * Returns MIDI pitch for a 1-based scale degree + diatonic step offset.
 * Ableton octave convention: C1 = 36, C2 = 48, C3 = 60, C4 = 72.
 */
function scaleDegreeNote(scale, degree1Based, stepOffset, baseOctave) {
  var intervals = scale.intervals;
  var n = intervals.length;
  var idx = (degree1Based - 1) + stepOffset;
  var octWrap = Math.floor(idx / n);
  var degInScale = ((idx % n) + n) % n;
  var midi = (baseOctave + 2 + octWrap) * 12 + scale.rootNote + intervals[degInScale];
  return clampMidi(midi);
}

function buildVoicing(scale, degree, baseOctave, voicingType) {
  var n = scale.intervals.length;
  var thirdStep = n >= 6 ? 2 : 1;
  var fifthStep = n >= 6 ? 4 : 3;
  var seventhStep = n >= 7 ? 6 : (n >= 5 ? 4 : 3);

  if (voicingType === "single") {
    return [scaleDegreeNote(scale, degree, 0, baseOctave)];
  }
  if (voicingType === "octave") {
    return [
      scaleDegreeNote(scale, degree, 0, baseOctave),
      scaleDegreeNote(scale, degree, 0, baseOctave + 1)
    ];
  }
  if (voicingType === "fifth") {
    return [
      scaleDegreeNote(scale, degree, 0, baseOctave),
      scaleDegreeNote(scale, degree, fifthStep, baseOctave)
    ];
  }
  if (voicingType === "triad") {
    return [
      scaleDegreeNote(scale, degree, 0, baseOctave),
      scaleDegreeNote(scale, degree, thirdStep, baseOctave),
      scaleDegreeNote(scale, degree, fifthStep, baseOctave)
    ];
  }
  if (voicingType === "seventh") {
    return [
      scaleDegreeNote(scale, degree, 0, baseOctave),
      scaleDegreeNote(scale, degree, thirdStep, baseOctave),
      scaleDegreeNote(scale, degree, fifthStep, baseOctave),
      scaleDegreeNote(scale, degree, seventhStep, baseOctave)
    ];
  }
  if (voicingType === "spread") {
    return [
      scaleDegreeNote(scale, degree, 0, baseOctave),
      scaleDegreeNote(scale, degree, fifthStep, baseOctave),
      scaleDegreeNote(scale, degree, thirdStep, baseOctave + 1)
    ];
  }
  // "stab"
  return [
    scaleDegreeNote(scale, degree, 0, baseOctave),
    scaleDegreeNote(scale, degree, thirdStep, baseOctave),
    scaleDegreeNote(scale, degree, fifthStep, baseOctave),
    scaleDegreeNote(scale, degree, 0, baseOctave + 1)
  ];
}

function getActiveDegrees(degrees) {
  var active = [];
  var i, d;
  if (Array.isArray(degrees)) {
    for (i = 0; i < degrees.length; i++) {
      d = parseInt(degrees[i], 10);
      if (!isNaN(d) && d >= 1 && d <= 7) {
        active.push(d);
      }
    }
  }
  if (active.length === 0) {
    active.push(1);
  }
  return active;
}

function getSlotInfo(stepIdx, totalSteps, activeDegrees) {
  var count = activeDegrees.length;
  var slotIdx = Math.floor((stepIdx * count) / totalSteps);
  if (slotIdx >= count) slotIdx = count - 1;
  var slotStartStep = Math.ceil((slotIdx * totalSteps) / count);
  var nextSlotStartStep = Math.ceil(((slotIdx + 1) * totalSteps) / count);
  return {
    slotIdx: slotIdx,
    degree: activeDegrees[slotIdx],
    isSlotStart: stepIdx === slotStartStep,
    stepsRemaining: Math.max(1, nextSlotStartStep - stepIdx)
  };
}

// ============================================================================
// 127 Density-Ascending Pattern Generator (8 Instrument Idioms)
// ============================================================================

function addNote(notes, pitch, startTime, duration, velocity, totalBeats) {
  var p = clampMidi(pitch);
  var t = Math.round(startTime * 10000) / 10000;
  if (t < 0 || t >= totalBeats) return;
  var maxDur = totalBeats - t;
  var d = Math.min(maxDur, Math.max(0.05, Math.round(duration * 10000) / 10000));
  var v = clampInt(velocity, 1, 127);
  notes.push({
    pitch: p,
    start_time: t,
    duration: d,
    velocity: v
  });
}

function deduplicateNotes(notes) {
  var seen = {};
  var out = [];
  var i, n, key;
  for (i = 0; i < notes.length; i++) {
    n = notes[i];
    key = n.pitch + "@" + n.start_time.toFixed(4);
    if (!seen[key]) {
      seen[key] = true;
      out.push(n);
    }
  }
  out.sort(function (a, b) {
    if (a.start_time !== b.start_time) return a.start_time - b.start_time;
    return a.pitch - b.pitch;
  });
  return out;
}

function buildStepMask(pattern, totalSteps, rng, biasMode) {
  var density = (pattern - 1) / 126.0;
  var mask = [];
  var s;
  for (s = 0; s < totalSteps; s++) mask.push(0);

  if (pattern <= 0) return mask;

  // Compute target hits per bar (smoothly ascending from 1 total hit at pattern=1 to 16/bar at pattern=127)
  var totalBars = totalSteps / STEPS_PER_BAR;
  var minHits = 1;
  var maxHits = totalSteps;
  var targetHits = Math.round(minHits + Math.pow(density, 1.15) * (maxHits - minHits));
  targetHits = clampInt(targetHits, 1, totalSteps);

  // Use Euclidean skeleton for structural coherence + metric weighting
  var pulsesPerBar = clampInt(Math.round(targetHits / totalBars), 1, STEPS_PER_BAR);
  var rot = (pattern % 4 === 0) ? 1 : 0;
  var barEuc = euclidean(pulsesPerBar, STEPS_PER_BAR, rot);

  var candidates = [];
  for (s = 0; s < totalSteps; s++) {
    var stepInBar = s % STEPS_PER_BAR;
    var barIdx = Math.floor(s / STEPS_PER_BAR);
    var score = 0;

    if (stepInBar === 0) score += 100;
    else if (stepInBar === 8) score += 75;
    else if (stepInBar === 4 || stepInBar === 12) score += 55;
    else if (stepInBar % 2 === 0) score += 30;
    else score += 12;

    if (barEuc[stepInBar]) score += 28;

    if (biasMode === "syncopated") {
      if (stepInBar === 3 || stepInBar === 6 || stepInBar === 10 || stepInBar === 14) score += 32;
    } else if (biasMode === "pickup") {
      if (stepInBar === 14 || stepInBar === 15 || stepInBar === 6) score += 26;
    } else if (biasMode === "sustained") {
      if (stepInBar === 0) score += 60;
      else if (stepInBar === 8) score += 35;
      else score -= 15;
    }

    // End-of-phrase fill energy on last bar for multi-bar loops
    if (totalBars >= 2 && barIdx === totalBars - 1 && stepInBar >= 12 && density > 0.35) {
      score += 24 * density;
    }

    score += rng() * 18;
    candidates.push({ step: s, score: score });
  }

  candidates.sort(function (a, b) { return b.score - a.score; });
  for (s = 0; s < targetHits; s++) {
    mask[candidates[s].step] = 1;
  }
  return mask;
}

function generatePatternNotes(instrumentIdx, pattern, scale, degrees, lengthBars, octaveShift) {
  var pat = clampInt(pattern, 0, 127);
  if (pat <= 0) return [];

  var instIdx = clampInt(instrumentIdx, 0, INSTRUMENTS.length - 1);
  var inst = INSTRUMENTS[instIdx];
  var bars = normalizeLengthBars(lengthBars);
  var octShift = clampInt(octaveShift || 0, -2, 2);
  var baseOct = inst.baseOct + octShift;
  var activeDegrees = getActiveDegrees(degrees);
  var totalSteps = bars * STEPS_PER_BAR;
  var totalBeats = bars * 4.0;
  var density = (pat - 1) / 126.0;

  var seed = (instIdx + 1) * 100003 + pat * 7919 + bars * 313 + octShift * 97;
  var rng = makeRng(seed);

  var biasMode = "standard";
  if (inst.id === "horns" || inst.id === "guitar") biasMode = "syncopated";
  else if (inst.id === "pad" || inst.id === "strings") biasMode = (density < 0.45) ? "sustained" : "standard";
  else if (inst.id === "bass") biasMode = "pickup";

  var mask = buildStepMask(pat, totalSteps, rng, biasMode);
  var notes = [];
  var s, k;

  for (s = 0; s < totalSteps; s++) {
    if (!mask[s]) continue;

    var startTime = s * STEP_BEATS;
    var stepInBar = s % STEPS_PER_BAR;
    var slot = getSlotInfo(s, totalSteps, activeDegrees);
    var deg = slot.degree;
    var maxSlotBeats = slot.stepsRemaining * STEP_BEATS;

    // Measure gap to next active step in mask to prevent awkward overlaps on mono/comping
    var nextActiveDistSteps = 1;
    while (s + nextActiveDistSteps < totalSteps && !mask[s + nextActiveDistSteps]) {
      nextActiveDistSteps++;
    }
    var gapBeats = Math.min(maxSlotBeats, nextActiveDistSteps * STEP_BEATS);

    if (inst.id === "keys") {
      if (density < 0.25) {
        var kv1 = buildVoicing(scale, deg, baseOct, slot.isSlotStart ? "triad" : "fifth");
        var dur1 = Math.min(maxSlotBeats * 0.92, Math.max(0.4, gapBeats * 0.88));
        var vel1 = metricVelocity(stepInBar, rng, 72, 108);
        for (k = 0; k < kv1.length; k++) addNote(notes, kv1[k], startTime, dur1, vel1, totalBeats);
      } else if (density < 0.65) {
        var kv2 = buildVoicing(scale, deg, baseOct, (stepInBar === 0 || pat % 2 === 0) ? "seventh" : "triad");
        var dur2 = Math.min(gapBeats * 0.85, (stepInBar % 4 === 0) ? 0.65 : 0.35);
        var vel2 = metricVelocity(stepInBar, rng, 68, 114);
        for (k = 0; k < kv2.length; k++) addNote(notes, kv2[k], startTime, dur2, vel2, totalBeats);
      } else {
        // Dense arpeggiated / comping mix
        if (stepInBar % 4 === 0 || (density > 0.85 && stepInBar % 4 === 2)) {
          var kv3 = buildVoicing(scale, deg, baseOct, "seventh");
          var vel3 = metricVelocity(stepInBar, rng, 78, 118);
          for (k = 0; k < kv3.length; k++) addNote(notes, kv3[k], startTime, 0.22, vel3, totalBeats);
        } else {
          var arpOffsets = [0, 2, 4, 6, 7, 4, 2, 1];
          var arpStep = arpOffsets[(s + pat) % arpOffsets.length];
          var arpPitch = scaleDegreeNote(scale, deg, arpStep, baseOct);
          var arpVel = metricVelocity(stepInBar, rng, 64, 106);
          addNote(notes, arpPitch, startTime, 0.2, arpVel, totalBeats);
          if (density > 0.78) {
            addNote(notes, scaleDegreeNote(scale, deg, arpStep + 2, baseOct), startTime, 0.2, arpVel - 8, totalBeats);
          }
        }
      }
    } else if (inst.id === "horns") {
      var hVoicing = density < 0.3 ? "fifth" : (density < 0.7 ? "triad" : "stab");
      var hv = buildVoicing(scale, deg, baseOct, hVoicing);
      var isAccent = (stepInBar === 0 || stepInBar === 6 || stepInBar === 10 || stepInBar === 12);
      var hDur = isAccent ? Math.min(gapBeats * 0.75, 0.45) : 0.18;
      var hVel = metricVelocity(stepInBar, rng, 82, 122);
      if (density > 0.75 && !isAccent && rng() < 0.45) {
        // Single horn pickup note
        var pickPitch = scaleDegreeNote(scale, deg, (s % 2 === 0) ? 4 : 2, baseOct);
        addNote(notes, pickPitch, startTime, 0.18, hVel - 12, totalBeats);
      } else {
        for (k = 0; k < hv.length; k++) addNote(notes, hv[k], startTime, hDur, hVel, totalBeats);
      }
    } else if (inst.id === "strings") {
      var sVoicing = density < 0.25 ? "spread" : (density < 0.6 ? "triad" : "seventh");
      var sv = buildVoicing(scale, deg, baseOct, sVoicing);
      if (density < 0.45) {
        var sDur = Math.min(maxSlotBeats * 0.96, gapBeats * 0.94);
        var sVel = metricVelocity(stepInBar, rng, 64, 100);
        for (k = 0; k < sv.length; k++) addNote(notes, sv[k], startTime, sDur, sVel, totalBeats);
      } else {
        // Spiccato / marcato ostinato
        var spiccDur = (stepInBar % 4 === 0) ? 0.32 : 0.18;
        var spiccVel = metricVelocity(stepInBar, rng, 72, 116);
        var ostIdx = (s + Math.floor(pat / 8)) % sv.length;
        addNote(notes, sv[ostIdx], startTime, spiccDur, spiccVel, totalBeats);
        if (stepInBar === 0 || (density > 0.8 && stepInBar % 4 === 0)) {
          addNote(notes, sv[0] + 12, startTime, spiccDur, spiccVel, totalBeats);
        }
      }
    } else if (inst.id === "bass") {
      var bassOffset = 0;
      if (stepInBar === 0) {
        bassOffset = 0;
      } else if (density > 0.2 && (stepInBar === 8 || stepInBar === 10)) {
        bassOffset = (rng() < 0.6) ? 4 : 7;
      } else if (density > 0.5 && stepInBar >= 14) {
        bassOffset = (rng() < 0.5) ? 6 : 4; // approach tone
      } else if (density > 0.4) {
        var bassChoices = [0, 0, 2, 4, 5, 7];
        bassOffset = bassChoices[Math.floor(rng() * bassChoices.length)];
      }
      var bPitch = scaleDegreeNote(scale, deg, bassOffset, baseOct);
      var bDur = (density < 0.35)
        ? Math.min(maxSlotBeats * 0.9, gapBeats * 0.88)
        : Math.min(gapBeats * 0.85, (stepInBar % 4 === 0) ? 0.42 : 0.2);
      var bVel = metricVelocity(stepInBar, rng, 76, 120);
      if (stepInBar % 2 === 1 && density > 0.65 && rng() < 0.35) bVel = clampInt(bVel - 24, 48, 90); // ghost note
      addNote(notes, bPitch, startTime, bDur, bVel, totalBeats);
    } else if (inst.id === "guitar") {
      var gv = buildVoicing(scale, deg, baseOct, density < 0.35 ? "triad" : "spread");
      if (density < 0.55) {
        var gDur = (stepInBar % 4 === 0) ? Math.min(gapBeats * 0.85, 0.55) : 0.18;
        var gVel = metricVelocity(stepInBar, rng, 68, 110);
        for (k = 0; k < gv.length; k++) addNote(notes, gv[k], startTime, gDur, gVel, totalBeats);
      } else {
        // Fingerpicked / funk strumming
        if (stepInBar % 4 === 0 || stepInBar === 6 || stepInBar === 14) {
          var strVel = metricVelocity(stepInBar, rng, 74, 116);
          for (k = 0; k < gv.length; k++) addNote(notes, gv[k], startTime, 0.18, strVel, totalBeats);
        } else {
          var pick = gv[(s + pat) % gv.length];
          addNote(notes, pick, startTime, 0.22, metricVelocity(stepInBar, rng, 62, 102), totalBeats);
        }
      }
    } else if (inst.id === "lead") {
      var leadPool = [0, 2, 4, 7, 1, 5, 6];
      var lStep = (stepInBar === 0) ? 0 : leadPool[(s + pat + Math.floor(rng() * 3)) % leadPool.length];
      var lPitch = scaleDegreeNote(scale, deg, lStep, baseOct);
      var lDur = (density < 0.3) ? Math.min(gapBeats * 0.85, 0.75) : Math.min(gapBeats * 0.82, 0.22);
      var lVel = metricVelocity(stepInBar, rng, 74, 118);
      addNote(notes, lPitch, startTime, lDur, lVel, totalBeats);
    } else if (inst.id === "pluck") {
      var pPool = [0, 2, 4, 6, 7, 9, 4, 2];
      var pStep = (stepInBar === 0) ? 0 : pPool[(s * 3 + pat) % pPool.length];
      var pPitch = scaleDegreeNote(scale, deg, pStep, baseOct);
      var pVel = metricVelocity(stepInBar, rng, 68, 116);
      addNote(notes, pPitch, startTime, 0.2, pVel, totalBeats);
      if (density > 0.7 && stepInBar % 4 === 0) {
        addNote(notes, scaleDegreeNote(scale, deg, 4, baseOct), startTime, 0.2, pVel - 10, totalBeats);
      }
    } else {
      // Pad/Choir
      var pv = buildVoicing(scale, deg, baseOct, density < 0.25 ? "fifth" : (density < 0.6 ? "spread" : "seventh"));
      var pDur = Math.min(maxSlotBeats * 0.96, gapBeats * 0.94);
      var pVelPad = metricVelocity(stepInBar, rng, 58, 96);
      for (k = 0; k < pv.length; k++) addNote(notes, pv[k], startTime, pDur, pVelPad, totalBeats);
    }
  }

  return deduplicateNotes(notes);
}

// ============================================================================
// Live Clip Target Resolution & Streaming (16ms Throttle + 250ms Cache)
// ============================================================================

function resolveTargetClip(lengthBars, ApiCtor) {
  var LiveApiClass = ApiCtor || (typeof LiveAPI !== "undefined" ? LiveAPI : null);
  if (!LiveApiClass) return null;

  var track = new LiveApiClass("this_device canonical_parent");
  if (!isValidApi(track)) return null;
  var trackId = parseInt(track.id, 10);

  var lengthBeats = normalizeLengthBars(lengthBars) * 4.0;

  var highlightedSlot = new LiveApiClass("live_set view highlighted_clip_slot");
  if (isValidApi(highlightedSlot)) {
    var slotParent = new LiveApiClass("live_set view highlighted_clip_slot canonical_parent");
    if (isValidApi(slotParent) && parseInt(slotParent.id, 10) === trackId) {
      var hasClip = Number(getApiProp(highlightedSlot, "has_clip"));
      if (!hasClip) {
        highlightedSlot.call("create_clip", lengthBeats);
      }
      var clip = new LiveApiClass("live_set view highlighted_clip_slot clip");
      if (isValidApi(clip) && Number(getApiProp(clip, "is_midi_clip")) === 1) {
        return clip;
      }
    }
  }

  var playingIdx = Number(getApiProp(track, "playing_slot_index"));
  if (!isNaN(playingIdx) && playingIdx >= 0) {
    var playingClip = new LiveApiClass("this_device canonical_parent clip_slots " + playingIdx + " clip");
    if (isValidApi(playingClip) && Number(getApiProp(playingClip, "is_midi_clip")) === 1) {
      return playingClip;
    }
  }

  return null;
}

function setClipLength(clip, lengthBars) {
  var lengthBeats = normalizeLengthBars(lengthBars) * 4.0;
  var currentLoopEnd = Number(getApiProp(clip, "loop_end"));
  clip.set("looping", 1);
  clip.set("loop_start", 0.0);
  if (lengthBeats >= currentLoopEnd) {
    clip.set("end_marker", lengthBeats);
    clip.set("loop_end", lengthBeats);
  } else {
    clip.set("loop_end", lengthBeats);
    clip.set("end_marker", lengthBeats);
  }
  clipCache.clipEnd = lengthBeats;
}

function resolveTargetClipCached(lengthBars) {
  var now = Date.now();
  if (
    clipCache.clip &&
    (now - clipCache.timestamp) < CACHE_TTL_MS &&
    isValidApi(clipCache.clip)
  ) {
    return clipCache.clip;
  }
  var clip = resolveTargetClip(lengthBars);
  if (clip) {
    clipCache.clip = clip;
    clipCache.clipEnd = Number(getApiProp(clip, "end_marker")) || 0;
    clipCache.timestamp = now;
  } else {
    clipCache.clip = null;
    clipCache.clipEnd = 0;
    clipCache.timestamp = 0;
  }
  return clip;
}

function writePatternToClip(clip, currentState, scale, knownClipEnd) {
  var bars = normalizeLengthBars(currentState.lengthBars);
  var notes = currentState.pattern > 0
    ? generatePatternNotes(
        currentState.instrumentIdx,
        currentState.pattern,
        scale,
        currentState.degrees,
        bars,
        currentState.octaveShift
      )
    : [];

  var clipEnd = (typeof knownClipEnd === "number" && knownClipEnd > 0)
    ? knownClipEnd
    : (Number(getApiProp(clip, "end_marker")) || 0);
  var searchSpan = Math.max(bars * 4.0, clipEnd, 16.0);

  // Replace all MIDI pitches 0..127 in the clip
  clip.call("remove_notes_extended", 0, 128, 0.0, searchSpan);

  if (notes.length > 0) {
    clip.call("add_new_notes", { notes: notes });
  }
}

function flushPending() {
  if (!state.dirty) return;
  var clip = resolveTargetClipCached(state.lengthBars);
  if (!clip) {
    state.dirty = false;
    return;
  }

  setClipLength(clip, state.lengthBars);
  var scale = getActiveScale();
  writePatternToClip(clip, state, scale, clipCache.clipEnd);
  state.dirty = false;
}

function runScheduledFlush() {
  throttleScheduled = false;
  lastFlushMs = Date.now();
  flushPending();
}

function scheduleFlush() {
  if (typeof Task === "undefined") {
    lastFlushMs = Date.now();
    flushPending();
    return;
  }
  var now = Date.now();
  var elapsed = now - lastFlushMs;
  if (elapsed >= THROTTLE_MS && !throttleScheduled) {
    lastFlushMs = now;
    flushPending();
    return;
  }
  if (!throttleScheduled) {
    if (!throttleTask) {
      throttleTask = new Task(runScheduledFlush, this);
    }
    throttleScheduled = true;
    var delay = Math.max(1, THROTTLE_MS - elapsed);
    throttleTask.schedule(delay);
  }
}

// ============================================================================
// Max `js` Message Handlers
// ============================================================================

function pattern(val) {
  var v = clampInt(parseInt(val, 10) || 0, 0, 127);
  if (state.pattern === v) return;
  state.pattern = v;
  state.dirty = true;
  scheduleFlush();
}

function instrument(idx) {
  var i = clampInt(parseInt(idx, 10) || 0, 0, INSTRUMENTS.length - 1);
  if (state.instrumentIdx === i) return;
  state.instrumentIdx = i;
  if (state.pattern > 0) {
    state.dirty = true;
    scheduleFlush();
  }
}

function degree(slotIdx, degVal) {
  var sIdx = parseInt(slotIdx, 10);
  if (isNaN(sIdx) || sIdx < 0 || sIdx >= 4) return;
  var d = clampInt(parseInt(degVal, 10) || 0, 0, 7);
  if (state.degrees[sIdx] === d) return;
  state.degrees[sIdx] = d;
  if (state.pattern > 0) {
    state.dirty = true;
    scheduleFlush();
  }
}

function length_idx(tabIndex) {
  var idx = parseInt(tabIndex, 10);
  var barMap = [1, 2, 4, 8, 16];
  var bars = (idx >= 0 && idx < barMap.length) ? barMap[idx] : 4;
  if (state.lengthBars === bars) return;
  state.lengthBars = bars;
  if (state.pattern > 0) {
    state.dirty = true;
    scheduleFlush();
  }
}

function octave(val) {
  var oct = clampInt(parseInt(val, 10) || 0, -2, 2);
  if (state.octaveShift === oct) return;
  state.octaveShift = oct;
  if (state.pattern > 0) {
    state.dirty = true;
    scheduleFlush();
  }
}

function bang() {
  // Banks are persisted natively in patcher.parameters.parameterbanks
}

// Node.js export for unit testing
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    INSTRUMENTS: INSTRUMENTS,
    DEFAULT_SCALE: DEFAULT_SCALE,
    parseScaleIntervals: parseScaleIntervals,
    getActiveScale: getActiveScale,
    scaleDegreeNote: scaleDegreeNote,
    buildVoicing: buildVoicing,
    getActiveDegrees: getActiveDegrees,
    generatePatternNotes: generatePatternNotes,
    resolveTargetClip: resolveTargetClip,
    setClipLength: setClipLength,
    writePatternToClip: writePatternToClip,
    pattern: pattern,
    instrument: instrument,
    degree: degree,
    length_idx: length_idx,
    octave: octave,
    bang: bang,
    state: state
  };
}
