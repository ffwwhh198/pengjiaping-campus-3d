import * as THREE from 'three';
import { LANDMARKS, type LandmarkInfo } from '../data/campusData';

interface BeaconEntry {
  landmark: LandmarkInfo;
  index: number;
  beamMesh: THREE.Mesh;
  beamMat: THREE.ShaderMaterial;
  visited: boolean;
}

export interface CheckinBeaconsController {
  group: THREE.Group;
  update: (elapsed: number) => void;
  setVisited: (visitedIds: Set<string>) => void;
  findNearestInteractive: (playerPos: THREE.Vector3, maxDistance?: number) => LandmarkInfo | null;
}

/**
 * Creates 8 floating rotating holographic light pillars at Pengjiaping Campus core landmarks.
 * Batched via InstancedMesh for rings & crystals (~7-11 DC total instead of 32 DC!).
 */
export function buildCheckinBeacons(): CheckinBeaconsController {
  const root = new THREE.Group();
  root.name = 'CheckinBeacons';

  const entries: BeaconEntry[] = [];
  const count = LANDMARKS.length;

  const beamGeo = new THREE.CylinderGeometry(1.15, 1.55, 16, 16, 1, true);
  beamGeo.translate(0, 8, 0);

  const ringGeo = new THREE.RingGeometry(1.85, 2.35, 24);
  ringGeo.rotateX(-Math.PI / 2);

  const innerRingGeo = new THREE.RingGeometry(1.2, 1.42, 24);
  innerRingGeo.rotateX(-Math.PI / 2);

  const crystalGeo = new THREE.OctahedronGeometry(0.85, 0);

  const ringMat = new THREE.MeshBasicMaterial({
    color: '#FFFFFF',
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const crystalMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    emissive: '#FFFFFF',
    emissiveIntensity: 0.85,
    roughness: 0.18,
    metalness: 0.4,
    transparent: true,
    opacity: 0.9,
  });

  const outerRingInst = new THREE.InstancedMesh(ringGeo, ringMat, count);
  const innerRingInst = new THREE.InstancedMesh(innerRingGeo, ringMat, count);
  const crystalInst = new THREE.InstancedMesh(crystalGeo, crystalMat, count);
  outerRingInst.frustumCulled = false;
  innerRingInst.frustumCulled = false;
  crystalInst.frustumCulled = false;
  root.add(outerRingInst, innerRingInst, crystalInst);

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const lm = LANDMARKS[i];
    const bx = lm.beaconPos[0];
    const bz = lm.beaconPos[1];
    tmpColor.set(lm.color);

    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: tmpColor.clone() },
        uTime: { value: 0 },
        uOpacity: { value: 0.42 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float fadeY = pow(1.0 - vUv.y, 1.85) * smoothstep(0.0, 0.08, vUv.y);
          float pulse = 0.8 + 0.2 * sin(vUv.y * 12.0 - uTime * 3.2);
          float stripes = 0.72 + 0.28 * sin(vUv.x * 37.699 + uTime * 1.4);
          gl_FragColor = vec4(uColor * 1.25, fadeY * pulse * stripes * uOpacity);
        }
      `,
    });

    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.set(bx, 0.1, bz);
    root.add(beamMesh);

    // Initialize static inner ring transform & colors
    dummy.position.set(bx, 0.16, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    innerRingInst.setMatrixAt(i, dummy.matrix);
    outerRingInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(bx, 2.8, bz);
    dummy.updateMatrix();
    crystalInst.setMatrixAt(i, dummy.matrix);

    outerRingInst.setColorAt(i, tmpColor);
    innerRingInst.setColorAt(i, tmpColor);
    crystalInst.setColorAt(i, tmpColor);

    entries.push({
      landmark: lm,
      index: i,
      beamMesh,
      beamMat,
      visited: false,
    });
  }

  outerRingInst.instanceMatrix.needsUpdate = true;
  innerRingInst.instanceMatrix.needsUpdate = true;
  crystalInst.instanceMatrix.needsUpdate = true;
  if (outerRingInst.instanceColor) outerRingInst.instanceColor.needsUpdate = true;
  if (innerRingInst.instanceColor) innerRingInst.instanceColor.needsUpdate = true;
  if (crystalInst.instanceColor) crystalInst.instanceColor.needsUpdate = true;

  const completedColor = new THREE.Color('#34D399');

  const setVisited = (visitedIds: Set<string>) => {
    for (const e of entries) {
      const done = visitedIds.has(e.landmark.id);
      e.visited = done;
      if (done) tmpColor.copy(completedColor);
      else tmpColor.set(e.landmark.color);

      e.beamMat.uniforms.uColor.value.copy(tmpColor);
      e.beamMat.uniforms.uOpacity.value = done ? 0.2 : 0.42;
      outerRingInst.setColorAt(e.index, tmpColor);
      innerRingInst.setColorAt(e.index, tmpColor);
      crystalInst.setColorAt(e.index, tmpColor);
    }
    if (outerRingInst.instanceColor) outerRingInst.instanceColor.needsUpdate = true;
    if (innerRingInst.instanceColor) innerRingInst.instanceColor.needsUpdate = true;
    if (crystalInst.instanceColor) crystalInst.instanceColor.needsUpdate = true;
  };

  const update = (elapsed: number) => {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const bx = e.landmark.beaconPos[0];
      const bz = e.landmark.beaconPos[1];
      e.beamMat.uniforms.uTime.value = elapsed + i * 0.7;

      const pulse = 1.0 + Math.sin(elapsed * 2.5 + i) * 0.08;
      dummy.position.set(bx, 0.14, bz);
      dummy.rotation.set(0, elapsed * 0.65, 0);
      dummy.scale.set(pulse, 1, pulse);
      dummy.updateMatrix();
      outerRingInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(bx, 2.75 + Math.sin(elapsed * 2.2 + i) * 0.32, bz);
      dummy.rotation.set(0, elapsed * 1.4 + i, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      crystalInst.setMatrixAt(i, dummy.matrix);
    }
    outerRingInst.instanceMatrix.needsUpdate = true;
    crystalInst.instanceMatrix.needsUpdate = true;
  };

  const findNearestInteractive = (playerPos: THREE.Vector3, maxDistance = 14): LandmarkInfo | null => {
    let best: LandmarkInfo | null = null;
    let bestDist = maxDistance;
    for (const e of entries) {
      const d = Math.hypot(playerPos.x - e.landmark.beaconPos[0], playerPos.z - e.landmark.beaconPos[1]);
      if (d < bestDist) {
        bestDist = d;
        best = e.landmark;
      }
    }
    return best;
  };

  return { group: root, update, setVisited, findNearestInteractive };
}
