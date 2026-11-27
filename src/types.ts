import type * as THREE from 'three';

export type FrameStyleId = 'oak' | 'brass' | 'obsidian' | 'frameless';

export interface PaintingDefinition {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  aspectRatio: number; // width / height
  defaultHeightMeters: number;
}

export interface FrameStyleConfig {
  id: FrameStyleId;
  label: string;
  frameColor: number;
  roughness: number;
  metalness: number;
  frameThickness: number;
  frameDepth: number;
  hasMatBoard: boolean;
  matWidth: number;
  matColor: number;
  plaqueColor: number;
}

export type SurfaceCategory = 'wall' | 'non-wall';

export interface WallHitResult {
  point: THREE.Vector3;
  rawNormal: THREE.Vector3;
  wallNormal: THREE.Vector3;
  distance: number;
  isWall: boolean;
  sourceType: 'plane' | 'depth';
  controllerId: number;
}

export type ScanState = 'idle' | 'scanning' | 'ready';

export interface RoomScanMetrics {
  state: ScanState;
  depthReady: boolean;
  wallPlaneCount: number;
  totalPlaneCount: number;
  scanProgress: number; // 0..1
}
