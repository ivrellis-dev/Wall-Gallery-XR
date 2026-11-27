import * as THREE from 'three';
import * as xb from 'xrblocks';
import {FRAME_STYLES, WALL_FLUSH_OFFSET} from '../constants.ts';
import {FrameStyleId, PaintingDefinition} from '../types.ts';

const _basisRight = new THREE.Vector3();
const _basisUp = new THREE.Vector3();
const _basisForward = new THREE.Vector3();
const _basisMatrix = new THREE.Matrix4();
const _targetScaleVec = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);

const textureLoader = new THREE.TextureLoader();
const artworkTextureCache = new Map<string, THREE.Texture>();
let sharedShadowTexture: THREE.CanvasTexture | null = null;
let sharedWoodGrainBump: THREE.CanvasTexture | null = null;

function getArtworkTexture(url: string): THREE.Texture {
  const existing = artworkTextureCache.get(url);
  if (existing) return existing;

  const texture = textureLoader.load(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  const renderer = xb.core.renderer;
  const maxAniso =
    renderer && 'capabilities' in renderer
      ? renderer.capabilities.getMaxAnisotropy()
      : 4;
  texture.anisotropy = Math.min(8, maxAniso);
  artworkTextureCache.set(url, texture);
  return texture;
}

function getContactShadowTexture(): THREE.CanvasTexture {
  if (sharedShadowTexture) return sharedShadowTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 256);
    // Soft architectural drop shadow slightly offset downward.
    const grad = ctx.createRadialGradient(128, 134, 48, 128, 134, 126);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.24)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  sharedShadowTexture = new THREE.CanvasTexture(canvas);
  sharedShadowTexture.colorSpace = THREE.SRGBColorSpace;
  return sharedShadowTexture;
}

function getWoodGrainBumpTexture(): THREE.CanvasTexture {
  if (sharedWoodGrainBump) return sharedWoodGrainBump;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 2) {
      const shade = 115 + Math.floor(Math.sin(y * 0.45) * 18 + Math.random() * 14);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(0, y, 128, 2);
    }
  }
  sharedWoodGrainBump = new THREE.CanvasTexture(canvas);
  sharedWoodGrainBump.wrapS = THREE.RepeatWrapping;
  sharedWoodGrainBump.wrapT = THREE.RepeatWrapping;
  return sharedWoodGrainBump;
}

export interface PaintingFrameCallbacks {
  onSelect?: (painting: PaintingFrame, event: xb.SelectEvent) => void;
  onSelecting?: (painting: PaintingFrame, event: xb.SelectEvent) => void;
  onSelectEnd?: (painting: PaintingFrame, event: xb.SelectEndEvent) => void;
}

/**
 * Multi-part museum-grade 3D framed painting assembled with contact shadow,
 * French-cleat backing, 4-rail molding, archival mat board, textured canvas,
 * brass museum plaque, and interactive hover/selection rim.
 *
 * Local coordinate convention:
 *   +Z points OUT from the wall toward the viewer.
 *   +Y points UP (plumb).
 *   z = 0 lies flush against the wall surface.
 */
export class PaintingFrame extends xb.Script {
  readonly paintingInstanceId: string;
  painting: PaintingDefinition;
  frameStyle: FrameStyleId;
  scaleFactor: number;

  private isPreview: boolean;
  private isSelected = false;
  private isHovered = false;
  private settleProgress = 1;
  private previewValid = true;

  private callbacks?: PaintingFrameCallbacks;

  private assembly = new THREE.Group();
  private disposableGeometries: THREE.BufferGeometry[] = [];
  private disposableMaterials: THREE.Material[] = [];

  private canvasMesh?: THREE.Mesh;
  private highlightMesh?: THREE.LineSegments;
  private highlightMaterial?: THREE.LineBasicMaterial;
  private previewMaterials: THREE.MeshStandardMaterial[] = [];

  constructor(options: {
    id: string;
    painting: PaintingDefinition;
    frameStyle?: FrameStyleId;
    scaleFactor?: number;
    isPreview?: boolean;
    callbacks?: PaintingFrameCallbacks;
  }) {
    super();
    this.paintingInstanceId = options.id;
    this.painting = options.painting;
    this.frameStyle = options.frameStyle ?? 'oak';
    this.scaleFactor = options.scaleFactor ?? 1.0;
    this.isPreview = Boolean(options.isPreview);
    this.callbacks = options.callbacks;
    this.name = this.isPreview
      ? 'PaintingWallPreview'
      : `Painting_${this.painting.title}`;

    if (this.isPreview) {
      this.xb = {pointerEvents: 'none'};
    }

    this.add(this.assembly);
    this.rebuildGeometry();
  }

  /** Triggers a crisp tactile hang-settle animation when placed on a wall. */
  triggerHangAnimation() {
    this.settleProgress = 0;
  }

  setPainting(painting: PaintingDefinition) {
    this.painting = painting;
    if (!this.isPreview) {
      this.name = `Painting_${this.painting.title}`;
    }
    this.rebuildGeometry();
  }

  setFrameStyle(style: FrameStyleId) {
    this.frameStyle = style;
    this.rebuildGeometry();
  }

  setScaleFactor(scale: number) {
    this.scaleFactor = scale;
    this.rebuildGeometry();
  }

  setSelected(selected: boolean) {
    this.isSelected = selected;
    this.updateHighlightVisuals();
  }

  setHovered(hovered: boolean) {
    this.isHovered = hovered;
    this.updateHighlightVisuals();
  }

  setPreviewValid(valid: boolean) {
    this.previewValid = valid;
    if (!this.isPreview) return;
    const tint = valid ? 0x6ee7b7 : 0xfbbf24;
    for (const mat of this.previewMaterials) {
      mat.emissive.setHex(tint);
      mat.emissiveIntensity = valid ? 0.28 : 0.36;
      mat.opacity = valid ? 0.72 : 0.45;
    }
    if (this.highlightMaterial && this.highlightMesh) {
      this.highlightMesh.visible = true;
      this.highlightMaterial.color.setHex(valid ? 0x34d399 : 0xf59e0b);
      this.highlightMaterial.opacity = valid ? 0.95 : 0.85;
    }
  }

  /**
   * Aligns the painting flush against a vertical wall at `point` with outward
   * normal `wallNormal` pointing into the room.
   */
  alignToWall(point: THREE.Vector3, wallNormal: THREE.Vector3) {
    _basisForward.copy(wallNormal).normalize(); // +Z faces into the room
    _basisUp.copy(_worldUp);
    if (Math.abs(_basisForward.dot(_basisUp)) > 0.98) {
      _basisUp.set(0, 0, -1);
    }
    _basisRight.crossVectors(_basisUp, _basisForward).normalize();
    _basisUp.crossVectors(_basisForward, _basisRight).normalize();

    _basisMatrix.makeBasis(_basisRight, _basisUp, _basisForward);
    this.quaternion.setFromRotationMatrix(_basisMatrix);

    this.position
      .copy(point)
      .addScaledVector(_basisForward, WALL_FLUSH_OFFSET);
  }

  update() {
    if (this.isPreview || this.settleProgress >= 1) return;
    const dt = Math.min(xb.getDeltaTime(), 0.1);
    this.settleProgress = Math.min(1, this.settleProgress + dt * 4.5);
    // Smooth ease-out overshoot settle.
    const eased = 1 - Math.pow(1 - this.settleProgress, 3);
    const scale = 0.92 + 0.08 * eased;
    _targetScaleVec.set(scale, scale, 1);
    this.assembly.scale.copy(_targetScaleVec);
    this.assembly.position.z = (1 - eased) * 0.03;
  }

  onObjectHoverStart() {
    if (this.isPreview) return;
    this.setHovered(true);
  }

  onObjectHoverEnd() {
    if (this.isPreview) return;
    this.setHovered(false);
  }

  onObjectSelectStart(event: xb.SelectEvent) {
    if (this.isPreview) return;
    this.callbacks?.onSelect?.(this, event);
    event.stopPropagation();
  }

  onObjectSelecting(event: xb.SelectEvent) {
    if (this.isPreview) return;
    this.callbacks?.onSelecting?.(this, event);
    event.stopPropagation();
  }

  onObjectSelectEnd(event: xb.SelectEndEvent) {
    if (this.isPreview) return;
    this.callbacks?.onSelectEnd?.(this, event);
    event.stopPropagation();
  }

  private updateHighlightVisuals() {
    if (!this.highlightMesh || !this.highlightMaterial || this.isPreview) return;
    if (this.isSelected) {
      this.highlightMesh.visible = true;
      this.highlightMaterial.color.setHex(0x60a5fa);
      this.highlightMaterial.opacity = 0.95;
    } else if (this.isHovered) {
      this.highlightMesh.visible = true;
      this.highlightMaterial.color.setHex(0xe2e8f0);
      this.highlightMaterial.opacity = 0.72;
    } else {
      this.highlightMesh.visible = false;
    }
  }

  private clearAssembly() {
    this.assembly.clear();
    for (const geo of this.disposableGeometries) geo.dispose();
    for (const mat of this.disposableMaterials) mat.dispose();
    this.disposableGeometries = [];
    this.disposableMaterials = [];
    this.previewMaterials = [];
    this.canvasMesh = undefined;
    this.highlightMesh = undefined;
    this.highlightMaterial = undefined;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.disposableMaterials.push(mat);
    return mat;
  }

  private rebuildGeometry() {
    this.clearAssembly();

    const style = FRAME_STYLES[this.frameStyle];
    const artHeight = this.painting.defaultHeightMeters * this.scaleFactor;
    const artWidth = artHeight * this.painting.aspectRatio;

    const matMargin = style.hasMatBoard ? style.matWidth * this.scaleFactor : 0;
    const frameThick = style.frameThickness * this.scaleFactor;
    const frameDepth = style.frameDepth * Math.max(0.85, Math.min(1.25, this.scaleFactor));

    const innerWidth = artWidth + matMargin * 2;
    const innerHeight = artHeight + matMargin * 2;
    const outerWidth = innerWidth + frameThick * 2;
    const outerHeight = innerHeight + frameThick * 2;

    const makeMat = (params: THREE.MeshStandardMaterialParameters) => {
      const mat = new THREE.MeshStandardMaterial({
        ...params,
        transparent: this.isPreview || Boolean(params.transparent),
        opacity: this.isPreview ? 0.72 : (params.opacity ?? 1),
      });
      if (this.isPreview) {
        mat.depthWrite = false;
        this.previewMaterials.push(mat);
      }
      return this.trackMat(mat);
    };

    // 1. Soft architectural wall contact shadow behind the frame (non-preview only).
    if (!this.isPreview) {
      const shadowGeo = this.trackGeo(
        new THREE.PlaneGeometry(outerWidth * 1.18, outerHeight * 1.18)
      );
      const shadowMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: getContactShadowTexture(),
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
        })
      );
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.position.set(0, -0.012, 0.001);
      shadowMesh.xb = {pointerEvents: 'none'};
      this.assembly.add(shadowMesh);
    }

    // 2. Recessed mounting cleat / backing board (sits from z=0.002 to z=0.012).
    const backGeo = this.trackGeo(
      new THREE.BoxGeometry(outerWidth - 0.012, outerHeight - 0.012, 0.01)
    );
    const backMat = makeMat({
      color: 0x16181c,
      roughness: 0.92,
      metalness: 0.0,
    });
    const backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.position.z = 0.007;
    this.assembly.add(backMesh);

    // 3. Archival mat board (passe-partout) if framed.
    if (style.hasMatBoard) {
      const matGeo = this.trackGeo(
        new THREE.BoxGeometry(innerWidth, innerHeight, 0.008)
      );
      const matMaterial = makeMat({
        color: style.matColor,
        roughness: 0.94,
        metalness: 0.0,
      });
      const matMesh = new THREE.Mesh(matGeo, matMaterial);
      matMesh.position.z = 0.016;
      this.assembly.add(matMesh);
    }

    // 4. Canvas artwork panel.
    const artDepth = style.id === 'frameless' ? frameDepth : 0.006;
    const artGeo = this.trackGeo(
      new THREE.BoxGeometry(artWidth, artHeight, artDepth)
    );
    const artTexture = getArtworkTexture(this.painting.imageUrl);
    const artMat = makeMat({
      map: artTexture,
      roughness: 0.68,
      metalness: 0.02,
      color: 0xffffff,
    });
    const canvasEdgeMat = makeMat({
      color: style.frameColor,
      roughness: 0.85,
      metalness: 0.0,
    });
    const artMaterials = [
      canvasEdgeMat,
      canvasEdgeMat,
      canvasEdgeMat,
      canvasEdgeMat,
      artMat, // +Z front artwork face
      canvasEdgeMat,
    ];
    this.canvasMesh = new THREE.Mesh(artGeo, artMaterials);
    this.canvasMesh.position.z =
      style.id === 'frameless' ? frameDepth / 2 + 0.003 : 0.022;
    this.canvasMesh.castShadow = !this.isPreview;
    this.canvasMesh.receiveShadow = !this.isPreview;
    this.assembly.add(this.canvasMesh);

    // 5. Four-rail gallery frame molding + subtle inner lip + brass plaque.
    if (frameThick > 0) {
      const frameMat = makeMat({
        color: style.frameColor,
        roughness: style.roughness,
        metalness: style.metalness,
        bumpMap: style.id === 'oak' ? getWoodGrainBumpTexture() : null,
        bumpScale: style.id === 'oak' ? 0.0018 : 0,
      });

      const railZ = frameDepth / 2 + 0.003;

      // Top & bottom horizontal rails span full outerWidth.
      const hRailGeo = this.trackGeo(
        new THREE.BoxGeometry(outerWidth, frameThick, frameDepth)
      );
      const topRail = new THREE.Mesh(hRailGeo, frameMat);
      topRail.position.set(0, innerHeight / 2 + frameThick / 2, railZ);
      topRail.castShadow = !this.isPreview;
      topRail.receiveShadow = !this.isPreview;

      const bottomRail = new THREE.Mesh(hRailGeo, frameMat);
      bottomRail.position.set(0, -(innerHeight / 2 + frameThick / 2), railZ);
      bottomRail.castShadow = !this.isPreview;
      bottomRail.receiveShadow = !this.isPreview;

      // Left & right vertical rails fit cleanly between top and bottom rails.
      const vRailGeo = this.trackGeo(
        new THREE.BoxGeometry(frameThick, innerHeight, frameDepth)
      );
      const leftRail = new THREE.Mesh(vRailGeo, frameMat);
      leftRail.position.set(-(innerWidth / 2 + frameThick / 2), 0, railZ);
      leftRail.castShadow = !this.isPreview;
      leftRail.receiveShadow = !this.isPreview;

      const rightRail = new THREE.Mesh(vRailGeo, frameMat);
      rightRail.position.set(innerWidth / 2 + frameThick / 2, 0, railZ);
      rightRail.castShadow = !this.isPreview;
      rightRail.receiveShadow = !this.isPreview;

      this.assembly.add(topRail, bottomRail, leftRail, rightRail);

      // Brass museum nameplate plaque centered on bottom rail.
      if (!this.isPreview) {
        const plaqueW = Math.min(0.11, outerWidth * 0.24);
        const plaqueH = Math.min(0.022, frameThick * 0.56);
        const plaqueGeo = this.trackGeo(
          new THREE.BoxGeometry(plaqueW, plaqueH, 0.003)
        );
        const plaqueMat = makeMat({
          color: style.plaqueColor,
          roughness: 0.25,
          metalness: 0.88,
        });
        const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
        plaque.position.set(
          0,
          -(innerHeight / 2 + frameThick / 2),
          frameDepth + 0.004
        );
        this.assembly.add(plaque);
      }
    }

    // 6. Crisp selection / hover / preview perimeter outline.
    const outlineGeo = this.trackGeo(
      new THREE.EdgesGeometry(
        new THREE.BoxGeometry(
          outerWidth + 0.016,
          outerHeight + 0.016,
          frameDepth + 0.01
        )
      )
    );
    this.highlightMaterial = this.trackMat(
      new THREE.LineBasicMaterial({
        color: 0x60a5fa,
        transparent: true,
        opacity: 0.9,
      })
    );
    this.highlightMesh = new THREE.LineSegments(
      outlineGeo,
      this.highlightMaterial
    );
    this.highlightMesh.position.z = frameDepth / 2 + 0.004;
    this.highlightMesh.xb = {pointerEvents: 'none'};
    this.highlightMesh.visible = this.isPreview;
    this.assembly.add(this.highlightMesh);

    if (this.isPreview) {
      this.setPreviewValid(this.previewValid);
    } else {
      this.updateHighlightVisuals();
    }
  }

  dispose() {
    this.clearAssembly();
  }
}
