// Everything you are most likely to want to tweak lives here.
// Edit a number, save the file, then close the app and run `npm start` again.

// Hair brushing: where the hand goes, measured from the head bone (model units).
//   side   = how far out from the head the hand is (smaller = closer to the hair)
//   height = how high up the head the hand is (smaller = lower)
//   front  = how far forward the sweep starts
//   back   = how far behind the ear the sweep ends
export const HAIR_TUNE = { side: 0.145, height: 0.065, front: 0.14, back: 0.08 };

// Extra gap kept between her hands and the jacket. Raise it if hands sink into the coat,
// lower it if they float away from it.
export const COAT_PAD = 0.02;

// How close the hands-on-hips pose sits to the jacket (1.0 = touching, bigger = further away).
export const HIPS_HAND_PAD = 0.97;

// Playful arm swing speed (radians per second). Higher = peppier.
export const SWING_BEAT = 3.6;

// Her hands move her hair. HAIR_PUSH is the strength (0 turns it off, try 1 to 4) and
// HAIR_PUSH_RANGE is how close a hand has to be to a strand to push it.
export const HAIR_PUSH = 2.5;
export const HAIR_PUSH_RANGE = 0.17;

// Invisible spheres on the hands that the hair physics collides with.
// Set to false if the hair ever jitters or behaves strangely.
export const HAND_PHYSICS = true;

// Pacing (walking back and forth with her hands behind her back).
//   PACE_RANGE     = how far she walks to each side of centre (model units; it is trimmed to fit the window)
//   PACE_HIP_SWING = how far each leg swings, so how long her steps are (her walking speed follows from this)
//   PACE_STEP_RATE = how quickly her legs cycle (higher = quicker, more hurried steps)
export const PACE_RANGE = 0.55;
export const PACE_HIP_SWING = 0.24;
export const PACE_STEP_RATE = 3.0;

// How alive she looks while standing still. 1 = default. Raise it (1.5, 2) for livelier, looser movement,
// lower it (0.5) for a calmer, stiffer look. 0 turns the random drifting off completely.
export const LIVELINESS = 1;

// Drinking from a can: from time to time she pulls a can out, takes a drink and puts it away.
//   DRINK_EVERY = the least time, in seconds, between drinks (she may wait longer)
//   canHeight   = how tall the can is, in model units (a real can is 122 mm; one unit is about 0.8 m)
//   mouthForward / mouthUp = where her lips are, measured from the head bone: the top of the can is brought
//   to this spot, so raise or lower mouthUp if the can sits too high or too low on her face
//   headTurn / headTilt = how far she turns and tilts her head while drinking (a minus sign goes the other way)
//   gripAlong / gripPalm / gripAxis = where the can sits in her hand: along the fingers, into the palm,
//   and toward the top of the can (she holds it low, so the top is free for her mouth)
export const DRINK_EVERY = 150;
export const DRINK_TUNE = {
  canHeight: 0.1525,
  mouthForward: 0.095,
  mouthUp: 0.035,
  gripAlong: 0.05,
  gripPalm: 0.057,
  gripAxis: 0.025,
  headTurn: 0.12,      // how far she turns her head while drinking (radians; towards her right)
  headTilt: 0.10       // how far she tilts it (towards her right shoulder). Use a minus sign to go the other way.
};

// Looking over the Divergence Meter: now and then she takes it out, holds it in both hands and turns it every
// which way (each end, the top, underneath, the back, along it), puzzled, then puts it away. Needs a model named like "divergence_meter.glb" in models/props.
//   INSPECT_EVERY = the least time, in seconds, between looks (she may wait longer)
//   length      = how long the meter is, in model units (one unit is about 0.8 m, so 0.27 is about 22 cm)
//   up / forward = where she holds it, from her head bone: how far below her head, and how far in front of it
//   tipBack     = how far the display tips back toward her, so she looks down onto the digits (radians)
//   turn        = how far she turns it to look at each end (radians)
//   endOn       = how far she turns it to look along it, one end toward her eyes (radians)
//   headTilt    = her puzzled head tilt (radians, towards her left shoulder; a minus sign goes the other way)
//   puzzled     = how strongly her face shows it (0 = not at all, 1 = fully)
export const INSPECT_EVERY = 200;
export const METER_TUNE = {
  length: 0.27,
  up: -0.24,
  forward: 0.2,
  tipBack: 0.35,
  turn: 0.75,
  endOn: 1.2,
  headTilt: 0.16,
  puzzled: 0.5
};

// How the can is lit. A shiny metal can needs something to reflect or it turns almost black, so the can gets its
// own soft studio to reflect (her own materials are not touched).
//   envIntensity = how strong the reflections are      brightness   = overall lightness of the can's colours
//   maxMetalness = lower for less mirror-like metal    minRoughness = higher for softer, less glossy highlights
export const CAN_LOOK = { envIntensity: 1.2, maxMetalness: 0.6, minRoughness: 0.3, brightness: 1.2 };

// Most frames per second she is drawn at. Fast monitors (120 Hz, 144 Hz...) would otherwise redraw her that
// often all day long; 60 looks just as smooth for her and uses far less of your graphics card.
// She uses an even share of your monitor's rate (a 144 Hz screen gives 72), so motion stays steady.
export const MAX_FPS = 60;

// How tightly her fingers close around the can. 1 wraps them round it; raise it (1.2) for a tighter grip,
// lower it (0.8) for a looser one. If her fingers sink into the can, lower this or raise DRINK_TUNE.gripPalm.
export const GRIP_CURL = 1;

// Thinking (hand to chin): where her wrist goes, from her head bone, in metres. Raise `up` if her fingers
// stop short of her chin; lower it if her hand covers her mouth. `forward` moves the hand out from her face.
export const CHIN_TUNE = { up: -0.12, forward: 0.1 };
