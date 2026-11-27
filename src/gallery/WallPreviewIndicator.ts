import * as THREE from 'three';
import * as xb from 'xrblocks';
import {WALL_FLUSH_OFFSET} from '../constants.ts';
import {FrameStyleId, PaintingDefinition, WallHitResult} from '../types.ts';
import {PaintingFrame} from './PaintingFrame.ts';

const _ringBasisX = new THREE.Vector3();
const _ringBasisY = new THREE.Vector3();
const _ringBasisZ = new THREE.Vector3();
const _ringMat = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);

/**
 * Displays a live spatial preview of where the active painting will hang on a
 * scanned wall, or an amber surface indicator when aiming at a non-wall surface.
 */
export class WallPreviewIndicator extends xb.Script {
  private previewFrame: PaintingFrame;
  private surfaceRingGroup = new THREE.Group();
  private ringMesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private crossLine: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;

  constructor(
    initialPainting: PaintingDefinition,
    initialFrameStyle: FrameStyleId,
    initialScale: number
  ) {
    super();
    this.name = 'WallPreviewIndicator';
    this.xb = {pointerEvents: 'none'};

    this.previewFrame = new PaintingFrame({
      id: 'preview',
      painting: initialPainting,
      frameStyle: initialFrameStyle,
      scaleFactor: initialScale,
      isPreview: true,
    });
    this.previewFrame.visible = false;
    this.add(this.previewFrame);

    // Surface reticle ring shown on non-wall surfaces (amber) or wall center (emerald).
    const ringGeo = new THREE.RingGeometry(0.038, 0.048, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, ringMat);
    this.ringMesh.xb = {pointerEvents: 'none'};

    const crossPoints = new Float32Array([
      -0.07, 0, 0.002, 0.07, 0, 0.002,
      0, -0.07, 0.002, 0, 0.07, 0.002,
    ]);
    const crossGeo = new THREE.BufferGeometry();
    crossGeo.setAttribute('position', new THREE.BufferAttribute(crossPoints, 3));
    const crossMat = new THREE.LineBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.9,
    });
    this.crossLine = new THREE.LineSegments(crossGeo, crossMat);
    this.crossLine.xb = {pointerEvents: 'none'};

    this.surfaceRingGroup.xb = {pointerEvents: 'none'};
    this.surfaceRingGroup.add(this.ringMesh, this.crossLine);
    this.surfaceRingGroup.visible = false;
    this.add(this.surfaceRingGroup);
  }

  setConfig(
    painting: PaintingDefinition,
    frameStyle: FrameStyleId,
    scale: number
  ) {
    if (this.previewFrame.painting.id !== painting.id) {
      this.previewFrame.setPainting(painting);
    }
    if (this.previewFrame.frameStyle !== frameStyle) {
      this.previewFrame.setFrameStyle(frameStyle);
    }
    if (Math.abs(this.previewFrame.scaleFactor - scale) > 0.001) {
      this.previewFrame.setScaleFactor(scale);
    }
  }

  updateFromHit(hit: WallHitResult | null, hiddenForInteraction = false) {
    if (!hit || hiddenForInteraction) {
      this.previewFrame.visible = false;
      this.surfaceRingGroup.visible = false;
      return;
    }

    if (hit.isWall) {
      this.previewFrame.visible = true;
      this.previewFrame.setPreviewValid(true);
      this.previewFrame.alignToWall(hit.point, hit.wallNormal);

      this.surfaceRingGroup.visible = true;
      this.ringMesh.material.color.setHex(0x34d399);
      this.crossLine.visible = true;
      this.surfaceRingGroup.position
        .copy(hit.point)
        .addScaledVector(hit.wallNormal, WALL_FLUSH_OFFSET * 0.6);
      this.surfaceRingGroup.quaternion.copy(this.previewFrame.quaternion);
    } else {
      // Non-wall surface (floor, table, ceiling): hide frame silhouette, show amber ring.
      this.previewFrame.visible = false;
      this.surfaceRingGroup.visible = true;
      this.ringMesh.material.color.setHex(0xf59e0b);
      this.crossLine.visible = false;

      _ringBasisZ.copy(hit.rawNormal).normalize();
      _ringBasisY.copy(_up);
      if (Math.abs(_ringBasisZ.dot(_ringBasisY)) > 0.96) {
        _ringBasisY.set(0, 0, -1);
      }
      _ringBasisX.crossVectors(_ringBasisY, _ringBasisZ).normalize();
      _ringBasisY.crossVectors(_ringBasisZ, _ringBasisX).normalize();
      _ringMat.makeBasis(_ringBasisX, _ringBasisY, _ringBasisZ);
      this.surfaceRingGroup.quaternion.setFromRotationMatrix(_ringMat);
      this.surfaceRingGroup.position
        .copy(hit.point)
        .addScaledVector(_ringBasisZ, 0.008);
    }
  }

  dispose() {
    this.ringMesh.geometry.dispose();
    this.ringMesh.material.dispose();
    this.crossLine.geometry.dispose();
    this.crossLine.material.dispose();
  }
}
