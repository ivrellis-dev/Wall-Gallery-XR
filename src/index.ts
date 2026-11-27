import * as xb from 'xrblocks';
import {WallGalleryApp} from './gallery/WallGalleryApp.ts';

function start() {
  const options = new xb.Options();
  options.setAppTitle('Wall Gallery XR');
  options.setAppDescription(
    'Scan your room and hang curated paintings on your walls using controllers or hands.'
  );

  // Enable full-resolution depth mesh with normals and real-world occlusion.
  options.depth = new xb.DepthOptions(xb.xrDepthMeshVisualizationOptions);
  options.depth.depthMesh.updateVertexNormals = true;
  options.depth.depthMesh.updateFullResolutionGeometry = true;
  options.depth.depthMesh.depthMeshUpdateFps = 15;
  options.depth.depthMesh.renderShadow = false;
  options.depth.depthMesh.opacity = 0;
  options.depth.depthTexture.enabled = true;
  options.depth.occlusion.enabled = true;

  // Enable plane detection for semantic wall planes when supported.
  options.enablePlaneDetection();

  // Enable both hand tracking and controller rays + surface-projected reticles.
  options.enableHands();
  options.hands.visualization = true;
  options.hands.visualizeMeshes = true;
  options.controllers.visualizeRays = true;
  options.enableReticles();
  options.reticles.projectOnDepthMesh = true;
  options.reticles.defaultRenderDistance = 8;

  xb.add(new WallGalleryApp());
  void xb.init(options);
}

document.addEventListener('DOMContentLoaded', start);
