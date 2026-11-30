import { SHIP_SPRITE_CAMERA_EXTENT, SHIP_SPRITE_CAMERA_Y, SHIP_SPRITE_CAMERA_Z, SHIP_SPRITE_HEADINGS } from "../src/shipSpriteLayout.js";

export function makeShipBakeCamera(THREE) {
  const camera = new THREE.OrthographicCamera(
    -SHIP_SPRITE_CAMERA_EXTENT,
    SHIP_SPRITE_CAMERA_EXTENT,
    SHIP_SPRITE_CAMERA_EXTENT,
    -SHIP_SPRITE_CAMERA_EXTENT,
    0.01,
    30
  );
  camera.position.set(0, SHIP_SPRITE_CAMERA_Y, SHIP_SPRITE_CAMERA_Z);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

export function projectShipBakePoint(point, camera, viewport) {
  const ndc = point.clone().project(camera);
  const view = point.clone().applyMatrix4(camera.matrixWorldInverse);
  return {
    x: (ndc.x * 0.5 + 0.5) * viewport.width,
    y: (-ndc.y * 0.5 + 0.5) * viewport.height,
    z: view.z,
    wx: point.x,
    wy: point.y,
    wz: point.z
  };
}

export function shipBakeYawForScreenDirection(THREE, desired, camera) {
  if (!desired || ![desired.x, desired.y].every(Number.isFinite)) {
    throw new Error("Ship screen heading requires finite coordinates");
  }
  const elements = camera.matrixWorld.elements;
  const cameraRight = new THREE.Vector3(elements[0], 0, elements[2]);
  const cameraUp = new THREE.Vector3(elements[4], 0, elements[6]);
  const rightProjection = cameraRight.length();
  const downProjection = cameraUp.length();
  if (rightProjection <= 1e-6 || downProjection <= 1e-6) {
    throw new Error("Ship camera cannot resolve screen-aligned headings");
  }
  const worldForward = cameraRight.normalize().multiplyScalar(desired.x / rightProjection)
    .add(cameraUp.normalize().multiplyScalar(-desired.y / downProjection))
    .normalize();
  return Math.atan2(worldForward.x, worldForward.z);
}

export function shipBakeScreenHeading(frameIndex, headings = SHIP_SPRITE_HEADINGS) {
  const angle = frameIndex / headings * Math.PI * 2;
  return {
    x: Math.cos(angle),
    y: -Math.sin(angle)
  };
}
