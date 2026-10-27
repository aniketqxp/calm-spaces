// Grey-box stand-in for the UE5 model, built from a parsed text floor plan
// (see floorplan.js). Everything that isn't floor is wall.
import * as THREE from 'three';
import { CELL } from './floorplan.js';

const WALL_H = 2.6;
const WALL_T = 0.2;
const FLOOR_COLOR = { '.': 0xf2f6fd, R: 0xfdf0dc, r: 0xe9eefa };

export function buildPlaceholder(plan) {
  const { rows, cols } = plan;
  const at = (r, c) => plan.floor[r]?.[c] ?? '#';
  const walkable = (t) => t in FLOOR_COLOR;

  const group = new THREE.Group();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(cols * CELL + 40, rows * CELL + 40),
    new THREE.MeshStandardMaterial({ color: 0xc9d7ee, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((cols * CELL) / 2, 0, (rows * CELL) / 2);
  group.add(ground);

  // Thin wall slabs wherever a walkable cell meets solid space, so the camera
  // can see over them like a cut-away floor plan.
  const cells = { '.': [], R: [], r: [] };
  const walls = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const t = at(r, c);
      if (!walkable(t)) continue;
      cells[t].push([r, c]);
      if (!walkable(at(r - 1, c))) walls.push([(c + 0.5) * CELL, r * CELL, 0]);
      if (!walkable(at(r + 1, c))) walls.push([(c + 0.5) * CELL, (r + 1) * CELL, 0]);
      if (!walkable(at(r, c - 1))) walls.push([c * CELL, (r + 0.5) * CELL, Math.PI / 2]);
      if (!walkable(at(r, c + 1))) walls.push([(c + 1) * CELL, (r + 0.5) * CELL, Math.PI / 2]);
    }
  }

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const wallMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(CELL + WALL_T, WALL_H, WALL_T),
    new THREE.MeshStandardMaterial({ color: 0xf7f9fe, roughness: 0.85 }),
    walls.length
  );
  walls.forEach(([x, z, rot], i) =>
    wallMesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, WALL_H / 2, z), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rot), one))
  );
  group.add(wallMesh);

  const tile = new THREE.PlaneGeometry(CELL, CELL).rotateX(-Math.PI / 2);
  for (const [t, list] of Object.entries(cells)) {
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(tile, new THREE.MeshStandardMaterial({ color: FLOOR_COLOR[t], roughness: 0.95 }), list.length);
    list.forEach(([r, c], i) => mesh.setMatrixAt(i, m.makeTranslation((c + 0.5) * CELL, 0.005, (r + 0.5) * CELL)));
    group.add(mesh);
  }

  for (const { type, r, c } of plan.props) {
    const prop = PROPS[type]();
    prop.position.set((c + 0.5) * CELL, 0, (r + 0.5) * CELL);
    group.add(prop);
  }
  return group;
}

// One builder per prop letter; each fits inside a single cell.
const mat = (color, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });
const woodMat = mat(0xe0c4a0);
const shelfMat = mat(0xc9a27a);
const bookMats = [mat(0x8fb2f8), mat(0xf2b8a0), mat(0x8fd3b0), mat(0xf6d67a)];
const couchMat = mat(0xb9c8f0, 0.9);
const potMat = mat(0xf2b8a0, 0.7);
const leafMat = mat(0x8fd3b0, 0.6);

const box = (w, h, d, material, y = h / 2) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.y = y;
  return mesh;
};

const PROPS = {
  t: () => box(1.4, 0.75, 1.0, woodMat),
  b: () => {
    const g = new THREE.Group();
    g.add(box(1.4, 1.8, 0.5, shelfMat));
    for (let shelf = 0; shelf < 3; shelf++) {
      const books = box(1.2, 0.36, 0.52, bookMats[shelf % bookMats.length], 0.35 + shelf * 0.55);
      g.add(books);
    }
    return g;
  },
  c: () => {
    const g = new THREE.Group();
    g.add(box(1.3, 0.45, 0.9, couchMat));
    const back = box(1.3, 0.5, 0.25, couchMat, 0.7);
    back.position.z = 0.32;
    g.add(back);
    return g;
  },
  p: () => {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.2, 0.5, 20), potMat);
    pot.position.y = 0.25;
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), leafMat);
    leaves.position.y = 0.85;
    leaves.scale.set(1, 1.15, 1);
    g.add(pot, leaves);
    return g;
  },
};
