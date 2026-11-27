import * as THREE from 'three';
import * as xb from 'xrblocks';
import {ROOM_SCAN_DURATION_SEC, WALL_MAX_NORMAL_Y} from '../constants.ts';
import {RoomScanMetrics, ScanState, WallHitResult} from '../types.ts';

const _ray = new THREE.Ray();
const _toCamera = new THREE.Vector3();
const _worldNormal = new THREE.Vector3();
const _wallNormal = new THREE.Vector3();
const _planeNormal = new THREE.Vector3();

/**
 * Coordinates room depth scanning, vertical wall detection (via both WebXR
 * PlaneDetector and DepthMesh surface normals), and architectural scan visuals.
 */
export class RoomWallScanner extends xb.Script {
  static dependencies = {
    camera: THREE.Camera,
    depth: xb.Depth,
    user: xb.User,
    world: xb.World,
  };

  private camera!: THREE.Camera;
  private depth!: xb.Depth;
  private user!: xb.User;
  private world!: xb.World;

  private raycaster = new THREE.Raycaster();
  private scanState: ScanState = 'idle';
  private scanElapsed = 0;
  private showScanMeshAlways = false;

  private wallOutlineGroup = new THREE.Group();
  private wallOutlineMaterial = new THREE.LineBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.65,
  });
  private trackedPlaneIds = new Map<xb.DetectedPlane, THREE.LineSegments>();

  private onMetricsChange?: (metrics: RoomScanMetrics) => void;
  private lastMetricsNotify = 0;

  constructor(onMetricsChange?: (metrics: RoomScanMetrics) => void) {
    super();
    this.onMetricsChange = onMetricsChange;
    this.wallOutlineGroup.name = 'WallScanOutlines';
    this.wallOutlineGroup.xb = {pointerEvents: 'none'};
    this.add(this.wallOutlineGroup);
  }

  init({
    camera,
    depth,
    user,
    world,
  }: {
    camera: THREE.Camera;
    depth: xb.Depth;
    user: xb.User;
    world: xb.World;
  }) {
    this.camera = camera;
    this.depth = depth;
    this.user = user;
    this.world = world;

    // Start hidden until scan triggers.
    this.setDepthMeshOpacity(0);
    this.notifyMetrics();
  }

  /** Starts an animated room scan sweep over the depth mesh and wall planes. */
  startScan() {
    this.scanState = 'scanning';
    this.scanElapsed = 0;
    this.notifyMetrics();
  }

  /** Toggles persistent translucent room scan overlay on/off. */
  togglePersistentMesh(): boolean {
    this.showScanMeshAlways = !this.showScanMeshAlways;
    if (!this.showScanMeshAlways && this.scanState !== 'scanning') {
      this.setDepthMeshOpacity(0);
    } else if (this.showScanMeshAlways) {
      this.setDepthMeshOpacity(0.42);
    }
    return this.showScanMeshAlways;
  }

  isPersistentMeshVisible(): boolean {
    return this.showScanMeshAlways;
  }

  getMetrics(): RoomScanMetrics {
    const allPlanes = this.world?.planes?.get() ?? [];
    const wallPlanes = this.getWallPlanes();
    const depthReady = Boolean(this.depth?.enabled && this.depth?.depthMesh);
    const scanProgress =
      this.scanState === 'ready'
        ? 1
        : this.scanState === 'scanning'
          ? Math.min(1, this.scanElapsed / ROOM_SCAN_DURATION_SEC)
          : depthReady
            ? 1
            : 0;

    return {
      state: this.scanState,
      depthReady,
      wallPlaneCount: wallPlanes.length,
      totalPlaneCount: allPlanes.length,
      scanProgress,
    };
  }

  update() {
    const dt = Math.min(xb.getDeltaTime(), 0.1);

    if (this.scanState === 'scanning') {
      this.scanElapsed += dt;
      const t = Math.min(1, this.scanElapsed / ROOM_SCAN_DURATION_SEC);
      // Smooth bell curve sweep from 0 -> 0.55 -> 0 (or 0.42 if persistent).
      const targetEnd = this.showScanMeshAlways ? 0.42 : 0.0;
      const pulse = Math.sin(t * Math.PI);
      const opacity = Math.max(targetEnd, pulse * 0.58);
      this.setDepthMeshOpacity(opacity);

      if (t >= 1) {
        this.scanState = 'ready';
        this.setDepthMeshOpacity(targetEnd);
        this.notifyMetrics();
      } else if (this.scanElapsed - this.lastMetricsNotify > 0.15) {
        this.notifyMetrics();
      }
    } else if (this.scanState === 'idle' && this.depth?.depthMesh) {
      // If depth becomes available before explicit scan, mark ready on first sweep.
      this.startScan();
    }

    this.syncWallPlaneOutlines();
  }

  /**
   * Returns all detected planes classified as vertical walls.
   */
  getWallPlanes(): xb.DetectedPlane[] {
    const planes = this.world?.planes?.get() ?? [];
    return planes.filter(
      (plane) =>
        plane.label === 'wall' ||
        plane.orientation?.toLowerCase() === 'vertical'
    );
  }

  /**
   * Raycasts from the active controller or hand ray against detected wall
   * planes and the depth mesh to find the best wall placement hit.
   */
  detectWallHit(preferredControllerId = -1): WallHitResult | null {
    const controllerIds =
      preferredControllerId >= 0
        ? [preferredControllerId]
        : this.getOrderedControllerIds();

    for (const id of controllerIds) {
      const hit = this.raycastControllerAgainstRoom(id);
      if (hit) return hit;
    }
    return null;
  }

  /**
   * Classifies a surface hit received from an XR Blocks interaction event
   * (`onSelectStart` / `onSelectEnd`), validating whether it is a vertical wall.
   */
  classifySurfaceHit(
    intersection: THREE.Intersection,
    surface: THREE.Object3D | undefined,
    controllerId: number
  ): WallHitResult | null {
    if (!intersection || !surface) return null;

    const isDepthSurface = surface === this.depth?.depthMesh;
    const isPlaneSurface = surface instanceof xb.DetectedPlane;
    if (!isDepthSurface && !isPlaneSurface) return null;

    return this.buildWallHitResult(
      intersection,
      isPlaneSurface ? 'plane' : 'depth',
      controllerId
    );
  }

  private getOrderedControllerIds(): number[] {
    const controllers = this.user?.controllers ?? [];
    const ids: number[] = [];
    for (let i = 0; i < controllers.length; i++) {
      if (controllers[i]?.visible) {
        ids.push(i);
      }
    }
    if (ids.length === 0) {
      for (let i = 0; i < controllers.length; i++) {
        ids.push(i);
      }
    }
    return ids.length > 0 ? ids : [0];
  }

  private raycastControllerAgainstRoom(
    controllerId: number
  ): WallHitResult | null {
    let bestPlaneHit: WallHitResult | null = null;

    // 1. Check detected vertical wall planes if available.
    const wallPlanes = this.getWallPlanes();
    if (wallPlanes.length > 0 && this.user) {
      this.user.getRay(controllerId, _ray);
      this.raycaster.ray.copy(_ray);
      this.raycaster.near = 0.25;
      this.raycaster.far = 12;
      const planeHits = this.raycaster.intersectObjects(wallPlanes, false);
      if (planeHits.length > 0) {
        bestPlaneHit = this.buildWallHitResult(
          planeHits[0],
          'plane',
          controllerId
        );
      }
    }

    // 2. Check depth mesh intersection (works in both simulator and live XR).
    let depthResult: WallHitResult | null = null;
    if (this.depth?.depthMesh && this.user) {
      const depthHit = this.user.getIntersectionAt(
        this.depth.depthMesh,
        controllerId
      );
      if (depthHit) {
        depthResult = this.buildWallHitResult(depthHit, 'depth', controllerId);
      }
    }

    if (bestPlaneHit && depthResult) {
      // Prefer explicit vertical plane when close to the depth hit for cleaner normal.
      if (Math.abs(bestPlaneHit.distance - depthResult.distance) < 0.35) {
        return bestPlaneHit;
      }
      return bestPlaneHit.distance < depthResult.distance
        ? bestPlaneHit
        : depthResult;
    }

    return bestPlaneHit ?? depthResult;
  }

  private buildWallHitResult(
    intersection: THREE.Intersection,
    sourceType: 'plane' | 'depth',
    controllerId: number
  ): WallHitResult | null {
    const localNormal = intersection.normal ?? intersection.face?.normal;
    if (!localNormal) return null;

    intersection.object.updateWorldMatrix(true, false);
    _worldNormal
      .copy(localNormal)
      .transformDirection(intersection.object.matrixWorld)
      .normalize();

    // Ensure normal faces toward the viewer camera.
    _toCamera.copy(this.camera.position).sub(intersection.point);
    if (_worldNormal.dot(_toCamera) < 0) {
      _worldNormal.negate();
    }

    let isWall = Math.abs(_worldNormal.y) <= WALL_MAX_NORMAL_Y;

    if (
      sourceType === 'plane' &&
      intersection.object instanceof xb.DetectedPlane
    ) {
      const plane = intersection.object;
      if (
        plane.label === 'wall' ||
        plane.orientation?.toLowerCase() === 'vertical'
      ) {
        // Use the plane's clean local +Y (rotated shape normal) if available.
        _planeNormal.set(0, 1, 0).applyQuaternion(plane.quaternion).normalize();
        if (_planeNormal.dot(_toCamera) < 0) {
          _planeNormal.negate();
        }
        if (Math.abs(_planeNormal.y) <= WALL_MAX_NORMAL_Y) {
          _worldNormal.copy(_planeNormal);
          isWall = true;
        }
      }
    }

    _wallNormal.copy(_worldNormal);
    if (isWall) {
      // Force strictly horizontal normal so paintings hang plumb against the wall.
      _wallNormal.y = 0;
      if (_wallNormal.lengthSq() < 1e-6) {
        _wallNormal.copy(_toCamera).setY(0);
      }
    }
    _wallNormal.normalize();

    return {
      point: intersection.point.clone(),
      rawNormal: _worldNormal.clone(),
      wallNormal: _wallNormal.clone(),
      distance: intersection.distance,
      isWall,
      sourceType,
      controllerId,
    };
  }

  private syncWallPlaneOutlines() {
    const showOutlines =
      this.scanState === 'scanning' || this.showScanMeshAlways;
    this.wallOutlineGroup.visible = showOutlines;
    if (!showOutlines) return;

    const wallPlanes = this.getWallPlanes();
    const activeSet = new Set(wallPlanes);

    // Remove stale outlines.
    for (const [plane, line] of this.trackedPlaneIds.entries()) {
      if (!activeSet.has(plane)) {
        this.wallOutlineGroup.remove(line);
        line.geometry.dispose();
        this.trackedPlaneIds.delete(plane);
      }
    }

    // Add or update outlines for current wall planes.
    for (const plane of wallPlanes) {
      let line = this.trackedPlaneIds.get(plane);
      if (!line && plane.geometry) {
        const edges = new THREE.EdgesGeometry(plane.geometry, 15);
        line = new THREE.LineSegments(edges, this.wallOutlineMaterial);
        line.xb = {pointerEvents: 'none'};
        this.wallOutlineGroup.add(line);
        this.trackedPlaneIds.set(plane, line);
      }
      if (line) {
        line.position.copy(plane.position);
        line.quaternion.copy(plane.quaternion);
        line.scale.copy(plane.scale);
      }
    }

    // Pulse outline opacity gently during active scan.
    if (this.scanState === 'scanning') {
      const pulse = 0.4 + 0.45 * Math.sin(this.scanElapsed * 4.5);
      this.wallOutlineMaterial.opacity = Math.max(0.25, pulse);
    } else {
      this.wallOutlineMaterial.opacity = 0.42;
    }
  }

  private setDepthMeshOpacity(opacity: number) {
    const material = this.depth?.depthMesh?.material as
      | (THREE.Material & {uniforms?: {uOpacity?: {value: number}}})
      | undefined;
    if (!material) return;
    if (material.uniforms?.uOpacity) {
      material.uniforms.uOpacity.value = opacity;
    }
    material.visible = opacity > 0.005;
  }

  private notifyMetrics() {
    this.lastMetricsNotify = this.scanElapsed;
    this.onMetricsChange?.(this.getMetrics());
  }

  dispose() {
    for (const line of this.trackedPlaneIds.values()) {
      line.geometry.dispose();
    }
    this.trackedPlaneIds.clear();
    this.wallOutlineMaterial.dispose();
  }
}
