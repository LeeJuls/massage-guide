import { z } from 'zod';

/** Kebab-case id shared by data files, string keys and GLB node names. */
export const Id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const PAIN_TYPES = ['stiff', 'ache', 'sharp', 'radiating'] as const;
export const GRADES = ['strong', 'moderate', 'limited', 'expert'] as const;
export const MECHANISMS = [
  'local', 'referred-pain', 'kinetic-chain', 'fascial', 'antagonist', 'synergist', 'nerve-pathway',
] as const;
export const LANGS = ['en', 'ko', 'ja'] as const;

export const PainType = z.enum(PAIN_TYPES);
export const Grade = z.enum(GRADES);
export const Mechanism = z.enum(MECHANISMS);
export const Lang = z.enum(LANGS);

export const Region = z.strictObject({
  id: Id,
  group: z.enum(['head', 'neck', 'shoulder', 'torso', 'hip', 'leg', 'arm']),
  view: z.enum(['front', 'back', 'side', 'bottom']),
});

export const Muscle = z.strictObject({
  id: Id,
  regionId: Id,
  layer: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  /**
   * Z-Anatomy object names without the `.l` / `.r` suffix. The source has the ascending and
   * descending trapezius labels swapped, so `trapezius-upper` lists "Ascending part" on purpose.
   */
  meshes: z.array(z.string()).min(1),
});

export const Bone = z.strictObject({ mesh: z.string(), regionId: Id });

/** Strings: `guide.<regionId>.summary`, `guide.<regionId>.target.<muscleId>.why`. */
export const Guide = z.strictObject({
  regionId: Id,
  targets: z.array(z.strictObject({
    muscleId: Id,
    role: z.enum(['local', 'connected']),
    /** 1 = do first. Unique within a guide. */
    priority: z.number().int().min(1),
    mechanism: Mechanism,
    /** Evidence that working THIS muscle helps THIS region, not that the technique is safe. */
    grade: Grade,
    sourceIds: z.array(Id),
    techniqueId: Id,
    /** Pain types for which this target is offered. `sharp`/`radiating` need a deliberate reason. */
    painTypes: z.array(PainType).min(1),
  })).min(1),
  redFlagIds: z.array(Id).min(1),
});

/** Strings: `technique.<id>.name|setup|feel|avoid`, `technique.<id>.step.<1..stepCount>`. */
export const Technique = z.strictObject({
  id: Id,
  kind: z.enum(['massage', 'stretch', 'movement']),
  muscleIds: z.array(Id).min(1),
  tool: z.enum(['hand', 'ball', 'roller', 'stick', 'towel', 'none']),
  posture: z.enum(['sitting', 'standing', 'lying-back', 'lying-front', 'lying-side', 'kneeling', 'wall']),
  stepCount: z.number().int().min(2).max(6),
  durationSec: z.number().int().min(10).max(300),
  sets: z.number().int().min(1).max(5),
  timesPerDay: z.number().int().min(1).max(3),
  /** Pain-free scale 0-10; the upper bound never exceeds 6. */
  pressure: z.tuple([z.number().int().min(0).max(6), z.number().int().min(0).max(6)]),
  grade: Grade,
  sourceIds: z.array(Id),
  cautionIds: z.array(Id),
});

/** Strings: `demo.move.<move>`. `stroke` is a light glide, `lean` is pressing with the forearm. */
export const MOVES = ['stroke', 'glide', 'circle', 'knead', 'press', 'tap', 'lean', 'roll', 'rest'] as const;
export const ACTORS = ['fingers', 'palm', 'thumb', 'grip', 'fist', 'forearm', 'ball', 'roller', 'towel'] as const;
/** In the space of the model, on the left side of the body: metres or a direction. +X is the body's left, +Y up, +Z the front. */
const Vec = z.tuple([z.number(), z.number(), z.number()]);

/** What a method looks like on the body. The engine mirrors it for the right side. */
export const Demo = z.strictObject({
  techniqueId: Id,
  /** The muscles this demonstration is for. Absent: every muscle of the method. */
  muscleIds: z.array(Id).min(1).optional(),
  /** Direction from the body to the camera. */
  look: Vec,
  clips: z.array(z.strictObject({
    /** The steps of the method that this movement shows. */
    steps: z.array(z.number().int().min(1).max(6)).min(1),
    move: z.enum(MOVES),
    actor: z.enum(ACTORS),
    /** Where the touch starts and ends, roughly: both points are laid onto the skin along `out`. */
    path: z.tuple([Vec, Vec]),
    out: Vec,
    /** Where the fingers point. Only for hands. */
    toward: Vec.optional(),
    /** The hand on the same side of the body as the muscle, or the other one. */
    hand: z.enum(['same', 'other']).optional(),
    /** On both sides of the body at once. */
    both: z.boolean().optional(),
  })).min(1),
});

/** Strings: `demo.move.<move>`. What the body itself does in a stretch or an exercise. */
export const ACTIONS = ['stretch', 'nod', 'turn', 'bend', 'raise', 'slide', 'squeeze', 'tilt', 'breathe', 'open', 'push', 'close'] as const;
const Degrees = z.tuple([z.number(), z.number(), z.number()]);
/** The end of a limb is put somewhere, and the rest of the limb follows. */
const Reach = z.strictObject({
  /** `floor` for a place in the room, or a bone: then `at` is a point of the resting body that moves with that bone. */
  on: z.string(),
  at: Vec,
  /** Which point of the hand or foot arrives there. For a foot, `palm` is the sole, `ball` its front, `top` the back of the toes and `wrist` the ankle. */
  by: z.enum(['palm', 'tips', 'wrist', 'ball', 'top']).optional(),
  /** Where fingers or toes point, where palm or sole faces, and where elbow or knee points. */
  ahead: Vec, face: Vec, pole: Vec,
});
/** Or its joints are bent by angles. */
const Bent = z.strictObject({ turn: Degrees.optional(), fold: z.number().optional(), end: Degrees.optional() });
const Limb = z.union([Reach, Bent]);
/** How the whole body stands, sits or lies. Degrees and metres, written for the left side. What is missing rests. */
const Posture = z.strictObject({
  /** Middle between the hip joints, and how the pelvis is tipped back or forward, turned and rolled. */
  root: z.strictObject({ at: Vec, turn: Degrees }).optional(),
  /** Forward, to the left, turned to the left. */
  waist: Degrees.optional(), chest: Degrees.optional(), neck: Degrees.optional(), head: Degrees.optional(),
  jaw: z.number().optional(),
  /** Up and forward. */
  girdleL: z.tuple([z.number(), z.number()]).optional(), girdleR: z.tuple([z.number(), z.number()]).optional(),
  armL: Limb.optional(), armR: Limb.optional(), legL: Limb.optional(), legR: Limb.optional(),
  /** Knuckles, middle joints, thumb. */
  fingersL: Degrees.optional(), fingersR: Degrees.optional(),
  toesL: z.number().optional(), toesR: z.number().optional(),
  /** The belly rises: 0 to 1. */
  breath: z.number().optional(),
});

/** Things to sit on, lean on or hold. `at` is the middle of the bottom, `size` is width, height and depth. */
const Prop = z.strictObject({
  kind: z.enum(['chair', 'block', 'soft', 'roll', 'strap']),
  at: Vec.optional(), size: Vec.optional(),
  /** Turned to the left, in degrees. */
  turn: z.number().optional(),
});

/** A method that the body itself performs. The engine mirrors it for the right side. */
export const Motion = z.strictObject({
  techniqueId: Id,
  /** Direction from the body to the camera. */
  look: Vec,
  /** The bones that have to be in the picture. Absent: the whole body. */
  near: z.array(z.string()).min(1).optional(),
  props: z.array(Prop).optional(),
  base: Posture,
  clips: z.array(z.strictObject({
    steps: z.array(z.number().int().min(1).max(6)).min(1),
    move: z.enum(ACTIONS),
    /** How the movement starts and which postures it goes through, as differences from `base`. */
    from: Posture.optional(),
    path: z.array(Posture).min(1),
    /** Seconds on the way to a posture and seconds in it. */
    pace: z.number().min(0.5).max(6).optional(),
    hold: z.number().min(0).max(6).optional(),
  })).min(1),
});

/** Strings: `redflag.<id>.text`. */
/** Moves that follow each other by themselves, for people who want to do something without anything hurting. */
export const Routine = z.strictObject({
  id: Id,
  /** How sure it is that stretching of this kind helps. */
  grade: Grade,
  /** `sides`: first with the left, then with the right. */
  moves: z.array(z.strictObject({ techniqueId: Id, sides: z.boolean() })).min(3),
  sourceIds: z.array(Id).min(1),
  cautionIds: z.array(Id).min(1),
});

export const RedFlag = z.strictObject({
  id: Id,
  /** `emergency` = call an ambulance, `urgent` = seen today, `doctor` = book a visit. */
  level: z.enum(['emergency', 'urgent', 'doctor']),
  sourceIds: z.array(Id),
});

/** Strings: `caution.<id>.text`. */
export const Caution = z.strictObject({ id: Id });

export const Source = z.strictObject({
  id: z.string().regex(/^(pmid|doi|guideline|thesis|book)-[a-z0-9-]+$/),
  type: z.enum(['guideline', 'systematic-review', 'rct', 'observational', 'mechanistic', 'thesis', 'textbook']),
  title: z.string().min(5),
  authors: z.string().min(2),
  year: z.number().int().min(1950).max(2026),
  venue: z.string(),
  url: z.url({ protocol: /^https$/ }),
  /** What it actually found, in the researcher's words, internal English. */
  finding: z.string().min(20),
  /** ISO date on which the record was opened and matched against `title`. */
  checkedOn: z.iso.date(),
});

export const Video = z.strictObject({
  youtubeId: z.string().regex(/^[\w-]{11}$/),
  lang: Lang,
  title: z.string().min(3),
  channel: z.string().min(1),
  publisherType: z.enum(['hospital', 'physio', 'doctor', 'trainer', 'university', 'other']),
  muscleIds: z.array(Id).min(1),
  regionIds: z.array(Id).min(1),
  embeddable: z.boolean(),
  checkedOn: z.iso.date(),
});

export type Region = z.infer<typeof Region>;
export type Muscle = z.infer<typeof Muscle>;
export type Bone = z.infer<typeof Bone>;
export type Guide = z.infer<typeof Guide>;
export type Technique = z.infer<typeof Technique>;
export type Demo = z.infer<typeof Demo>;
export type Clip = Demo['clips'][number];
export type Motion = z.infer<typeof Motion>;
export type Prop = z.infer<typeof Prop>;
/** Hands on the body, or the body itself. */
export type Showing = Demo | Motion;
export type Posture = z.infer<typeof Posture>;
export type Reach = z.infer<typeof Reach>;
export type Limb = z.infer<typeof Limb>;
export type Routine = z.infer<typeof Routine>;
export type RedFlag = z.infer<typeof RedFlag>;
export type Caution = z.infer<typeof Caution>;
export type Source = z.infer<typeof Source>;
export type Video = z.infer<typeof Video>;
export type PainType = z.infer<typeof PainType>;
export type Grade = z.infer<typeof Grade>;
export type Mechanism = z.infer<typeof Mechanism>;
export type Lang = z.infer<typeof Lang>;
