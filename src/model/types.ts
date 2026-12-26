import { z } from 'zod';

/** Alle Längen in Metern. Grundriss: x nach rechts, y nach unten (in 3D: z). */
const num = z.number().finite();
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const pointSchema = z.object({ x: num, y: num });
export type Point = z.infer<typeof pointSchema>;

/** Wand i läuft von ihrem Startpunkt zum Startpunkt der nächsten Wand. */
export const wallSchema = z.object({ id, x: num, y: num, color });
export type Wall = z.infer<typeof wallSchema>;

export const openingSchema = z.object({
  id,
  kind: z.enum(['door', 'window', 'passage']),
  wallId: id,
  /** Abstand vom Wandanfang zur nahen Kante. */
  offset: num.min(0),
  width: num.positive(),
  height: num.positive(),
  sill: num.min(0),
  hinge: z.enum(['start', 'end']),
  swing: z.enum(['in', 'out']),
});
export type Opening = z.infer<typeof openingSchema>;

export const FURNITURE_TYPES = [
  'sofa', 'armchair', 'bed', 'nightstand', 'wardrobe', 'shelf', 'dresser', 'tv',
  'table', 'coffeetable', 'desk', 'chair', 'rug', 'plant', 'lamp', 'other',
] as const;
export type FurnitureType = (typeof FURNITURE_TYPES)[number];

export const furnitureSchema = z.object({
  id,
  name: z.string().max(120),
  type: z.enum(FURNITURE_TYPES),
  /** Breite (x), Tiefe (y), Höhe. Die Vorderseite zeigt bei rot = 0 nach +y. */
  width: num.positive().max(20),
  depth: num.positive().max(20),
  height: num.positive().max(10),
  color,
  modelId: id.optional(),
  /** Vierteldrehungen, damit die Vorderseite stimmt bzw. das Modell steht. */
  modelTurn: z.number().int().min(0).max(3).default(0),
  modelTilt: z.number().int().min(0).max(3).default(0),
});
export type FurnitureItem = z.infer<typeof furnitureSchema>;

export const placedSchema = z.object({
  id, itemId: id, x: num, y: num, rot: num, locked: z.boolean().default(false),
});
export type Placed = z.infer<typeof placedSchema>;

export const backgroundSchema = z.object({
  blobId: id,
  pxWidth: num.positive(),
  pxHeight: num.positive(),
  metersPerPx: num.positive(),
  /** Position der linken oberen Bildecke, Drehung um diese Ecke. */
  x: num, y: num, rot: num,
  opacity: num.min(0).max(1),
  calibrated: z.boolean(),
});
export type Background = z.infer<typeof backgroundSchema>;

export const FLOORS = ['oak', 'walnut', 'grey', 'tiles', 'carpet', 'concrete'] as const;
export type FloorKind = (typeof FLOORS)[number];

export const roomSchema = z.object({
  id,
  name: z.string().max(120),
  height: num.positive().max(20),
  walls: z.array(wallSchema).min(3).max(200),
  openings: z.array(openingSchema).max(200),
  placed: z.array(placedSchema).max(300),
  floor: z.enum(FLOORS),
  background: backgroundSchema.optional(),
}).superRefine((r, ctx) => {
  const ids = new Set(r.walls.map((w) => w.id));
  for (const o of r.openings) {
    if (!ids.has(o.wallId)) ctx.addIssue({ code: 'custom', message: 'Öffnung ohne Wand' });
  }
});
export type Room = z.infer<typeof roomSchema>;

export const FORMAT_VERSION = 1;
export const projectSchema = z.object({
  format: z.literal('raumplaner'),
  version: z.literal(FORMAT_VERSION),
  id,
  name: z.string().max(120),
  updatedAt: num,
  rooms: z.array(roomSchema).min(1).max(100),
  furniture: z.array(furnitureSchema).max(500),
}).superRefine((p, ctx) => {
  const ids = new Set(p.furniture.map((f) => f.id));
  for (const r of p.rooms) for (const x of r.placed) {
    if (!ids.has(x.itemId)) ctx.addIssue({ code: 'custom', message: 'Platziertes Möbel fehlt' });
  }
});
export type Project = z.infer<typeof projectSchema>;

export const newId = () => crypto.randomUUID();

/** Beschriftung und Startmaße (Breite, Tiefe, Höhe) je Möbeltyp. */
export const TYPE_INFO: Record<FurnitureType, { label: string; size: [number, number, number] }> = {
  sofa: { label: 'Sofa', size: [2.0, 0.9, 0.85] },
  armchair: { label: 'Sessel', size: [0.8, 0.85, 0.9] },
  bed: { label: 'Bett', size: [1.6, 2.1, 0.5] },
  nightstand: { label: 'Nachttisch', size: [0.45, 0.4, 0.5] },
  wardrobe: { label: 'Kleiderschrank', size: [1.5, 0.6, 2.0] },
  shelf: { label: 'Regal', size: [0.8, 0.3, 2.0] },
  dresser: { label: 'Kommode', size: [1.2, 0.45, 0.8] },
  tv: { label: 'TV mit Lowboard', size: [1.6, 0.4, 1.2] },
  table: { label: 'Esstisch', size: [1.6, 0.9, 0.75] },
  coffeetable: { label: 'Couchtisch', size: [1.0, 0.6, 0.45] },
  desk: { label: 'Schreibtisch', size: [1.4, 0.7, 0.75] },
  chair: { label: 'Stuhl', size: [0.45, 0.5, 0.9] },
  rug: { label: 'Teppich', size: [2.0, 1.4, 0.02] },
  plant: { label: 'Pflanze', size: [0.4, 0.4, 1.2] },
  lamp: { label: 'Stehlampe', size: [0.4, 0.4, 1.6] },
  other: { label: 'Sonstiges', size: [0.8, 0.6, 0.8] },
};

export const FLOOR_LABELS: Record<FloorKind, string> = {
  oak: 'Eiche', walnut: 'Nussbaum', grey: 'Holz grau', tiles: 'Fliesen', carpet: 'Teppichboden', concrete: 'Beton',
};
export const OPENING_LABELS: Record<Opening['kind'], string> = { door: 'Tür', window: 'Fenster', passage: 'Durchgang' };
