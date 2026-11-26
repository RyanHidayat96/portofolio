import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { resolveContactBookScreen } from '../../src/features/portfolio-3d/arcade-screen';

function createStackedPaperMesh(indices: readonly number[]): THREE.Group {
  const geometry = new THREE.BufferGeometry();
  // Exact vertices from haker_room.glb Plane.029: top sheet (y=0) + rotated bottom sheet (y=-0.0125).
  const positions = new Float32Array([
    -1, 0, 1,
    1, 0, 1,
    -1, 0, -1,
    1, 0, -1,
    -0.4762, -0.0125, 1.2573,
    1.3704, -0.0125, 1.8436,
    0.5301, -0.0125, -0.5893,
    2.3767, -0.0125, -0.003
  ]);
  const uvs = new Float32Array([
    0.03, 0.97,
    0.47, 0.97,
    0.03, 0.03,
    0.47, 0.03,
    0.53, 0.95,
    0.97, 0.95,
    0.53, 0.05,
    0.97, 0.05
  ]);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex([...indices]);

  const material = new THREE.MeshStandardMaterial();
  material.name = 'RealisticNotebookAndPaper';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'papers over table';
  mesh.matrixAutoUpdate = false;
  mesh.matrix.fromArray([
    0.10595108485074915, 0, -0.044071540467657905, 0,
    0, 0.11475161463022232, 0, 0,
    0.0577346843032059, 0, 0.1387982441850248, 0,
    1.4206626415252686, 0.6121639013290405, 0.16668455302715302, 1
  ]);
  mesh.updateMatrixWorld(true);

  const root = new THREE.Group();
  root.add(mesh);
  return root;
}

describe('resolveContactBookScreen', () => {
  it('anchors to the top sheet regardless of triangle ordering (Draco-invariant)', () => {
    const topFirstRoot = createStackedPaperMesh([
      0, 1, 3, 0, 3, 2,
      4, 5, 7, 4, 7, 6
    ]);
    const bottomFirstRoot = createStackedPaperMesh([
      4, 5, 7, 4, 7, 6,
      0, 1, 3, 0, 3, 2
    ]);

    const topFirst = resolveContactBookScreen(topFirstRoot);
    const bottomFirst = resolveContactBookScreen(bottomFirstRoot);

    expect(topFirst).toBeDefined();
    expect(bottomFirst).toBeDefined();
    if (!topFirst || !bottomFirst) return;

    expect(Math.round((1000 * topFirst.height) / topFirst.width)).toBe(1103);
    expect(Math.round((1000 * bottomFirst.height) / bottomFirst.width)).toBe(1103);
    expect(bottomFirst.width).toBeCloseTo(topFirst.width, 5);
    expect(bottomFirst.height).toBeCloseTo(topFirst.height, 5);
    expect(bottomFirst.position.distanceTo(topFirst.position)).toBeLessThan(1e-5);
    expect(Math.abs(bottomFirst.quaternion.dot(topFirst.quaternion))).toBeGreaterThan(0.99999);
  });
});
