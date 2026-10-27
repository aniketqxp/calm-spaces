// Grey-box stand-in for the UE5 model. The floor plan is a grid of CELL x CELL
// squares (row 0 = north); everything not carved out by AREAS is wall.
import * as THREE from 'three';

const CELL = 1.5;
const WALL_H = 2.6;
const WALL_T = 0.2;
const ROWS = 22;
const COLS = 26;

// [firstRow, lastRow, firstCol, lastCol, tile]   R = destination room, r = other room, . = hallway
const AREAS = [
  [1, 6, 9, 17, 'R'], //   Study Room B214 (destination)
  [2, 5, 4, 7, 'r'], //    another room off the west hallway
  [2, 20, 2, 3, '.'], //   west hallway — the student starts at its south end
  [11, 12, 2, 24, '.'], // main east–west hallway
  [7, 10, 12, 13, '.'], // short hall up to B214
  [8, 9, 12, 24, '.'], //  side hallway running east
  [8, 12, 23, 24, '.'], // links the side hallway back to the main one
  [16, 17, 4, 9, '.'], //  dead-end branch
];

export function buildPlaceholder() {
  const grid = Array.from({ length: ROWS }, () => Array(COLS).fill('#'));
  for (const [r0, r1, c0, c1, tile] of AREAS)
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) grid[r][c] = tile;
  const at = (r, c) => grid[r]?.[c] ?? '#';

  const group = new THREE.Group();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(COLS * CELL + 40, ROWS * CELL + 40),
    new THREE.MeshStandardMaterial({ color: 0xd9ddd6, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((COLS * CELL) / 2, 0, (ROWS * CELL) / 2);
  group.add(ground);

  // Thin wall slabs wherever a walkable cell meets solid space, so the camera
  // can see over them like a cut-away floor plan.
  const cells = { '.': [], R: [], r: [] };
  const walls = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = at(r, c);
      if (t === '#') continue;
      cells[t].push([r, c]);
      if (at(r - 1, c) === '#') walls.push([(c + 0.5) * CELL, r * CELL, 0]);
      if (at(r + 1, c) === '#') walls.push([(c + 0.5) * CELL, (r + 1) * CELL, 0]);
      if (at(r, c - 1) === '#') walls.push([c * CELL, (r + 0.5) * CELL, Math.PI / 2]);
      if (at(r, c + 1) === '#') walls.push([(c + 1) * CELL, (r + 0.5) * CELL, Math.PI / 2]);
    }
  }

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const wallMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(CELL + WALL_T, WALL_H, WALL_T),
    new THREE.MeshStandardMaterial({ color: 0xfaf8f4, roughness: 0.85 }),
    walls.length
  );
  walls.forEach(([x, z, rot], i) =>
    wallMesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, WALL_H / 2, z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rot), one))
  );
  group.add(wallMesh);

  const tile = new THREE.PlaneGeometry(CELL, CELL).rotateX(-Math.PI / 2);
  const floorTiles = (list, color) => {
    const mesh = new THREE.InstancedMesh(tile, new THREE.MeshStandardMaterial({ color, roughness: 0.95 }), list.length);
    list.forEach(([r, c], i) => mesh.setMatrixAt(i, m.makeTranslation((c + 0.5) * CELL, 0.005, (r + 0.5) * CELL)));
    group.add(mesh);
  };
  floorTiles(cells['.'], 0xf3f2ee);
  floorTiles(cells.R, 0xe9dcc6);
  floorTiles(cells.r, 0xe4e7e7);

  const tableMat = new THREE.MeshStandardMaterial({ color: 0x9a8b76, roughness: 0.8 });
  for (const [x, z] of [[16, 3], [24, 3], [24, 8.5], [8, 5]]) {
    const table = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.75, 1.1), tableMat);
    table.position.set(x, 0.375, z);
    group.add(table);
  }

  return group;
}
