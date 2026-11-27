import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import * as xb from 'xrblocks';
import {DEFAULT_PAINTING_SCALE, PAINTINGS} from '../constants.ts';
import {FrameStyleId, PaintingDefinition, WallHitResult} from '../types.ts';
import {GalleryUI} from './GalleryUI.ts';
import {PaintingFrame} from './PaintingFrame.ts';
import {RoomWallScanner} from './RoomWallScanner.ts';
import {WallPreviewIndicator} from './WallPreviewIndicator.ts';

/**
 * Root XR Blocks script for Wall Gallery XR.
 * Coordinates room scanning, wall surface targeting with controller or hands,
 * painting placement/repositioning on vertical walls, and spatial curator UI.
 */
export class WallGalleryApp extends xb.Script {
  private scanner!: RoomWallScanner;
  private preview!: WallPreviewIndicator;
  private galleryUI!: GalleryUI;

  private placedPaintings: PaintingFrame[] = [];
  private selectedPainting: PaintingFrame | null = null;
  private draggingPainting: PaintingFrame | null = null;
  private draggingControllerId = -1;

  private activePainting: PaintingDefinition = PAINTINGS[0];
  private activeFrameStyle: FrameStyleId = 'oak';
  private activeScale: number = DEFAULT_PAINTING_SCALE;

  private nextPaintingIndex = 1;
  private envTexture: THREE.Texture | null = null;
  private uiValidated = false;
  private frameCounter = 0;

  init() {
    this.setupLighting();

    this.scanner = new RoomWallScanner((metrics) => {
      this.galleryUI.updateScanMetrics(
        metrics,
        this.scanner.isPersistentMeshVisible()
      );
    });

    this.preview = new WallPreviewIndicator(
      this.activePainting,
      this.activeFrameStyle,
      this.activeScale
    );

    this.galleryUI = new GalleryUI({
      onSelectArtwork: (paintingId) => this.handleSelectArtwork(paintingId),
      onSelectFrameStyle: (styleId) => this.handleSelectFrameStyle(styleId),
      onChangeScale: (scale) => this.handleScaleChange(scale),
      onScanRoom: () => this.handleScanRoom(),
      onToggleScanMesh: () => this.handleToggleScanMesh(),
      onRemoveSelected: () => this.handleRemoveSelected(),
      onClearAll: () => this.handleClearAll(),
    });

    this.add(this.scanner, this.preview, this.galleryUI);
    this.syncUIState();
  }

  onXRSessionStarted() {
    this.scanner.startScan();
  }

  onSimulatorStarted() {
    this.scanner.startScan();
  }

  update() {
    this.frameCounter++;
    if (!this.uiValidated && this.frameCounter === 15) {
      this.uiValidated = true;
      const cardReport = xb.ui.validate(this.galleryUI.getPaletteCard());
      if (!cardReport.ok) {
        console.warn('Curator palette layout issues:', cardReport.issues);
      }
    }

    // If dragging a placed painting along a wall, update its wall-aligned pose.
    if (this.draggingPainting) {
      const dragHit = this.scanner.detectWallHit(this.draggingControllerId);
      if (dragHit?.isWall) {
        this.draggingPainting.alignToWall(dragHit.point, dragHit.wallNormal);
      }
      this.preview.updateFromHit(null, true);
      return;
    }

    // Otherwise, update the live wall-placement ghost preview.
    const pointingAtUiOrPainting = this.isUserPointingAtInteractiveObject();
    const hit = pointingAtUiOrPainting
      ? null
      : this.scanner.detectWallHit(-1);
    this.preview.updateFromHit(hit, pointingAtUiOrPainting);
  }

  onSelectStart(event: xb.SelectEvent) {
    // Ignore selections already targeting UI or an existing painting.
    if (this.isInternalInteractiveTarget(event.target)) {
      return;
    }

    const controllerId = event.source.controller?.userData?.id ?? 0;

    // Classify hit from the event if it hit depthMesh or a DetectedPlane;
    // otherwise fall back to our combined wall scanner raycast.
    let wallHit: WallHitResult | null = null;
    if (event.intersection && event.surface) {
      wallHit = this.scanner.classifySurfaceHit(
        event.intersection,
        event.surface,
        controllerId
      );
    }
    if (!wallHit) {
      wallHit = this.scanner.detectWallHit(controllerId);
    }

    if (!wallHit) {
      return;
    }

    if (!wallHit.isWall) {
      this.galleryUI.setOverlayHint(
        'That looks like a floor or table — aim at a vertical wall to hang.'
      );
      this.playToneSafe(220, 0.08, 0.14);
      return;
    }

    const painting = this.placePaintingOnWall(wallHit);
    this.draggingPainting = painting;
    this.draggingControllerId = controllerId;
  }

  onSelectEnd(event: xb.SelectEndEvent) {
    const controllerId = event.source.controller?.userData?.id ?? 0;
    if (this.draggingPainting && controllerId === this.draggingControllerId) {
      this.draggingPainting = null;
      this.draggingControllerId = -1;
    }
  }

  private placePaintingOnWall(hit: WallHitResult): PaintingFrame {
    const id = `painting_${this.nextPaintingIndex++}`;
    const frame = new PaintingFrame({
      id,
      painting: this.activePainting,
      frameStyle: this.activeFrameStyle,
      scaleFactor: this.activeScale,
      callbacks: {
        onSelect: (target, event) =>
          this.handlePaintingSelectStart(target, event),
        onSelectEnd: (target, event) =>
          this.handlePaintingSelectEnd(target, event),
      },
    });

    frame.alignToWall(hit.point, hit.wallNormal);
    frame.triggerHangAnimation();
    this.add(frame);
    this.placedPaintings.push(frame);
    this.selectPainting(frame);

    this.playPresetSafe('ACTIVATE', 0.28);
    this.galleryUI.setOverlayHint(
      `Hung "${this.activePainting.title}". Tap it to drag along the wall or customize.`
    );
    return frame;
  }

  private handlePaintingSelectStart(
    painting: PaintingFrame,
    event: xb.SelectEvent
  ) {
    this.selectPainting(painting);
    this.draggingPainting = painting;
    this.draggingControllerId = event.source.controller?.userData?.id ?? 0;
    this.playPresetSafe('CLICK', 0.22);
  }

  private handlePaintingSelectEnd(
    painting: PaintingFrame,
    event: xb.SelectEndEvent
  ) {
    const controllerId = event.source.controller?.userData?.id ?? 0;
    if (
      this.draggingPainting === painting &&
      controllerId === this.draggingControllerId
    ) {
      this.draggingPainting = null;
      this.draggingControllerId = -1;
    }
  }

  private selectPainting(painting: PaintingFrame | null) {
    if (this.selectedPainting && this.selectedPainting !== painting) {
      this.selectedPainting.setSelected(false);
    }
    this.selectedPainting = painting;
    if (painting) {
      painting.setSelected(true);
      this.activePainting = painting.painting;
      this.activeFrameStyle = painting.frameStyle;
      this.activeScale = painting.scaleFactor;
      this.preview.setConfig(
        this.activePainting,
        this.activeFrameStyle,
        this.activeScale
      );
    }
    this.syncUIState();
  }

  private handleSelectArtwork(paintingId: string) {
    const found = PAINTINGS.find((p) => p.id === paintingId);
    if (!found) return;
    this.activePainting = found;
    if (this.selectedPainting) {
      this.selectedPainting.setPainting(found);
    }
    this.preview.setConfig(
      this.activePainting,
      this.activeFrameStyle,
      this.activeScale
    );
    this.playPresetSafe('CLICK', 0.2);
    this.syncUIState();
  }

  private handleSelectFrameStyle(styleId: FrameStyleId) {
    this.activeFrameStyle = styleId;
    if (this.selectedPainting) {
      this.selectedPainting.setFrameStyle(styleId);
    }
    this.preview.setConfig(
      this.activePainting,
      this.activeFrameStyle,
      this.activeScale
    );
    this.playPresetSafe('CLICK', 0.2);
    this.syncUIState();
  }

  private handleScaleChange(scale: number) {
    this.activeScale = scale;
    if (this.selectedPainting) {
      this.selectedPainting.setScaleFactor(scale);
    }
    this.preview.setConfig(
      this.activePainting,
      this.activeFrameStyle,
      this.activeScale
    );
  }

  private handleScanRoom() {
    this.scanner.startScan();
    this.playPresetSafe('BEEP', 0.2);
    this.galleryUI.setOverlayHint(
      'Scanning room walls… Point at any wall and pinch or pull trigger to hang.'
    );
  }

  private handleToggleScanMesh() {
    const visible = this.scanner.togglePersistentMesh();
    this.galleryUI.updateScanMetrics(this.scanner.getMetrics(), visible);
  }

  private handleRemoveSelected() {
    if (!this.selectedPainting) return;
    const target = this.selectedPainting;
    this.removePainting(target);
    this.selectedPainting = null;
    if (this.draggingPainting === target) {
      this.draggingPainting = null;
    }
    this.playPresetSafe('DEACTIVATE', 0.22);
    this.syncUIState();
  }

  private handleClearAll() {
    for (const painting of this.placedPaintings) {
      this.remove(painting);
      painting.dispose();
    }
    this.placedPaintings = [];
    this.selectedPainting = null;
    this.draggingPainting = null;
    this.playPresetSafe('DEACTIVATE', 0.22);
    this.syncUIState();
  }

  private removePainting(painting: PaintingFrame) {
    const idx = this.placedPaintings.indexOf(painting);
    if (idx !== -1) {
      this.placedPaintings.splice(idx, 1);
    }
    this.remove(painting);
    painting.dispose();
  }

  private syncUIState() {
    this.galleryUI.updatePlacementState({
      activeArtworkId: this.activePainting.id,
      activeFrameStyle: this.activeFrameStyle,
      activeScale: this.activeScale,
      placedCount: this.placedPaintings.length,
      selectedTitle: this.selectedPainting
        ? this.selectedPainting.painting.title
        : null,
    });
  }

  private isUserPointingAtInteractiveObject(): boolean {
    const palette = this.galleryUI.getPaletteCard();
    const overlay = this.galleryUI.getOverlay();
    if (xb.user.isPointingAt(palette) || xb.user.isPointingAt(overlay)) {
      return true;
    }
    for (const painting of this.placedPaintings) {
      if (xb.user.isPointingAt(painting)) return true;
    }
    return false;
  }

  private isInternalInteractiveTarget(
    target: THREE.Object3D | undefined | null
  ): boolean {
    if (!target) return false;
    if (
      xb.objectIsDescendantOf(target, this.galleryUI.getPaletteCard()) ||
      xb.objectIsDescendantOf(target, this.galleryUI.getOverlay())
    ) {
      return true;
    }
    for (const painting of this.placedPaintings) {
      if (xb.objectIsDescendantOf(target, painting)) return true;
    }
    return false;
  }

  private setupLighting() {
    // Cool ambient hemisphere fill paired with warm museum key light.
    const hemi = new THREE.HemisphereLight(0xf3f6ff, 0x4b5563, 1.85);
    this.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.2);
    keyLight.position.set(1.5, 4.0, 2.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.add(keyLight);

    // Subtle procedural environment reflection map for brushed brass & satin frames.
    const renderer = xb.core.renderer;
    if (renderer && 'compile' in renderer && !('backend' in renderer)) {
      try {
        const pmrem = new THREE.PMREMGenerator(
          renderer as THREE.WebGLRenderer
        );
        this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        xb.core.scene.environment = this.envTexture;
        pmrem.dispose();
      } catch {
        // Safe fallback if renderer isn't WebGLRenderer.
      }
    }
  }

  private playPresetSafe(
    preset: keyof typeof xb.SOUND_PRESETS,
    volume: number
  ) {
    try {
      xb.core.sound?.soundSynthesizer?.playPresetTone(preset, volume);
    } catch {
      // Audio context may be locked prior to user gesture.
    }
  }

  private playToneSafe(freq: number, duration: number, volume: number) {
    try {
      xb.core.sound?.soundSynthesizer?.playTone(freq, duration, volume, 'sine');
    } catch {
      // Ignore if AudioContext is unavailable.
    }
  }

  dispose() {
    this.handleClearAll();
    if (this.envTexture) {
      if (xb.core.scene.environment === this.envTexture) {
        xb.core.scene.environment = null;
      }
      this.envTexture.dispose();
      this.envTexture = null;
    }
  }
}
