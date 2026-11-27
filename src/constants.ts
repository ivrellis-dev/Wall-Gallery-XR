import alpineDawnUrl from './assets/images/alpine_dawn_painting_1795783975846.jpg';
import bauhausStudyUrl from './assets/images/bauhaus_study_painting_1795784005906.jpg';
import cobaltBotanicalUrl from './assets/images/cobalt_botanical_painting_1795783975576.jpg';
import nocturneHarborUrl from './assets/images/nocturne_harbor_painting_1795783979595.jpg';
import terracottaCanyonUrl from './assets/images/terracotta_canyon_painting_1795783976898.jpg';
import {FrameStyleConfig, FrameStyleId, PaintingDefinition} from './types.ts';

export const PAINTINGS: PaintingDefinition[] = [
  {
    id: 'alpine-dawn',
    title: 'Alpine Dawn',
    subtitle: 'Impressionist Oil',
    imageUrl: alpineDawnUrl,
    aspectRatio: 4 / 3,
    defaultHeightMeters: 0.62,
  },
  {
    id: 'cobalt-botanical',
    title: 'Cobalt Vase',
    subtitle: 'Still Life',
    imageUrl: cobaltBotanicalUrl,
    aspectRatio: 3 / 4,
    defaultHeightMeters: 0.72,
  },
  {
    id: 'bauhaus-study',
    title: 'Arcs No. 4',
    subtitle: 'Bauhaus Study',
    imageUrl: bauhausStudyUrl,
    aspectRatio: 1,
    defaultHeightMeters: 0.64,
  },
  {
    id: 'nocturne-harbor',
    title: 'Harbor Lights',
    subtitle: 'Twilight Nocturne',
    imageUrl: nocturneHarborUrl,
    aspectRatio: 16 / 9,
    defaultHeightMeters: 0.56,
  },
  {
    id: 'terracotta-canyon',
    title: 'Red Canyon',
    subtitle: 'Impasto Landscape',
    imageUrl: terracottaCanyonUrl,
    aspectRatio: 3 / 4,
    defaultHeightMeters: 0.72,
  },
];

export const FRAME_STYLES: Record<FrameStyleId, FrameStyleConfig> = {
  oak: {
    id: 'oak',
    label: 'Oak',
    frameColor: 0x8b623f,
    roughness: 0.62,
    metalness: 0.04,
    frameThickness: 0.042,
    frameDepth: 0.038,
    hasMatBoard: true,
    matWidth: 0.048,
    matColor: 0xf4f0e8,
    plaqueColor: 0xc9a35b,
  },
  brass: {
    id: 'brass',
    label: 'Brass',
    frameColor: 0xc8a45c,
    roughness: 0.24,
    metalness: 0.88,
    frameThickness: 0.032,
    frameDepth: 0.034,
    hasMatBoard: true,
    matWidth: 0.044,
    matColor: 0xf6f3ec,
    plaqueColor: 0xd9b86c,
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian',
    frameColor: 0x1d1f24,
    roughness: 0.34,
    metalness: 0.18,
    frameThickness: 0.038,
    frameDepth: 0.04,
    hasMatBoard: true,
    matWidth: 0.052,
    matColor: 0xf2efe9,
    plaqueColor: 0xb69553,
  },
  frameless: {
    id: 'frameless',
    label: 'Canvas',
    frameColor: 0xdfd8cc,
    roughness: 0.85,
    metalness: 0.0,
    frameThickness: 0.0,
    frameDepth: 0.028,
    hasMatBoard: false,
    matWidth: 0.0,
    matColor: 0xf4f0e8,
    plaqueColor: 0xc9a35b,
  },
};

export const FRAME_STYLE_ORDER: FrameStyleId[] = [
  'oak',
  'brass',
  'obsidian',
  'frameless',
];

export const MIN_PAINTING_SCALE = 0.6;
export const MAX_PAINTING_SCALE = 1.8;
export const DEFAULT_PAINTING_SCALE = 1.0;

/**
 * Maximum |normal.y| for a surface to be considered a vertical wall.
 * cos(68deg) ~= 0.375 -> accepts walls tilted up to ~22 degrees from plumb.
 */
export const WALL_MAX_NORMAL_Y = 0.38;

/** Offset along wall normal (meters) so the back of the frame sits flush without z-fighting. */
export const WALL_FLUSH_OFFSET = 0.008;

/** Duration of the animated room scan sweep in seconds. */
export const ROOM_SCAN_DURATION_SEC = 4.0;
