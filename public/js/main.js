import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildPlaceholder } from './placeholder.js';
import { parseMap, cellCenter } from './floorplan.js';
import { getPlayer } from './player.js';
import { createJoystick } from './joystick.js';
import { createUI } from './ui.js';
import { ICONS } from './icons.js';

const WALK_SPEED = 2.6; // m/s at full stick
const BODY_RADIUS = 0.35;
const CAM_DISTANCE = 6.5;
const CAM_FOLLOW_RATE = 1.6; // how quickly the camera swings back behind the walker
const OFF_PATH_DISTANCE = 3;
const POLL_MS = 10_000; // quick enough that a room full of reports shows up almost at once
const ROUTE_COLOR = 0x3d6fe0;
const MINI_HALF = 11; // metres from the minimap's centre to its rim
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const loading = document.getElementById('loading');
const loadingStatus = document.getElementById('loading-status');

// ---------- config ----------
// go.html?to=<location id>
const config = await fetch('config/locations.json').then((r) => r.json());
const wanted = new URLSearchParams(location.search).get('to');
const destination = config.locations.find((l) => l.id === wanted) ?? config.locations[0];
const plan = parseMap(destination.map);
const player = getPlayer();

// ---------- renderer / scene ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdfeafb);
scene.fog = new THREE.Fog(0xdfeafb, 22, 60);
scene.add(new THREE.HemisphereLight(0xffffff, 0xb8c8e6, 1.9));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.1);
sun.position.set(12, 25, 8);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
camera.layers.enable(2); // the avatar lives on layer 2 so the minimap can leave it out

function resize() {
  const { clientWidth: w, clientHeight: h } = canvas;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Keep a usable horizontal view on tall phone screens.
  camera.fov = w < h ? 70 : 55;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);

// ---------- world ----------
let world;
let path = plan.route.map((cell) => {
  const [x, z] = cellCenter(cell);
  return new THREE.Vector3(x, 0, z);
});

if (config.model?.url) {
  loadingStatus.textContent = 'Loading campus model…';
  const gltf = await new GLTFLoader().loadAsync(config.model.url, (e) => {
    if (e.total) loadingStatus.textContent = `Loading campus model… ${Math.round((e.loaded / e.total) * 100)}%`;
  });
  world = gltf.scene;
  world.scale.setScalar(config.model.scale ?? 1);
  // The camera looks down from above, so ceilings and roofs would hide everything.
  // Moving them to layer 1 hides them from both rendering and the raycasts.
  world.traverse((o) => {
    if (/ceiling|roof/i.test(o.name)) o.traverse((c) => c.layers.set(1));
  });
  world.updateMatrixWorld(true);
  const fromModel = waypointsFromModel(world, destination.id);
  if (fromModel.length >= 2) path = fromModel;
} else {
  world = buildPlaceholder(plan);
}
scene.add(world);

// Lets the 3D artist author the route inside the model: empties named
// WP_<locationId>_01, WP_<locationId>_02, … override the JSON path.
function waypointsFromModel(root, id) {
  const re = new RegExp(`^WP_${id}_(\\d+)$`, 'i');
  const found = [];
  root.traverse((o) => {
    const match = o.name.match(re);
    if (match) found.push([Number(match[1]), o.getWorldPosition(new THREE.Vector3()).setY(0)]);
  });
  return found.sort((a, b) => a[0] - b[0]).map(([, p]) => p);
}

// ---------- route overlay ----------
const routeMat = new THREE.MeshBasicMaterial({ color: ROUTE_COLOR, transparent: true, opacity: 0.85 });
const chevronMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 });
const chevronGeom = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.2, -0.05);
  s.lineTo(0, 0.15);
  s.lineTo(0.2, -0.05);
  s.lineTo(0.2, -0.17);
  s.lineTo(0, 0.03);
  s.lineTo(-0.2, -0.17);
  s.closePath();
  // Drawn in XY pointing +Y; lay it flat pointing -Z (yaw 0 = "forward").
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
})();

const routeGroup = new THREE.Group();
// A thicker copy of the route on layer 3, which only the minimap camera sees.
const miniRouteMat = new THREE.MeshBasicMaterial({ color: ROUTE_COLOR });
const addMiniRoute = (mesh, pos) => {
  mesh.position.copy(pos).setY(0.015);
  mesh.layers.set(3);
  routeGroup.add(mesh);
  return mesh;
};
for (let i = 0; i < path.length - 1; i++) {
  const a = path[i];
  const b = path[i + 1];
  const len = a.distanceTo(b);
  const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));

  const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.55, len).rotateX(-Math.PI / 2), routeMat);
  ribbon.position.copy(a).lerp(b, 0.5).setY(0.02);
  ribbon.rotation.y = yaw;
  routeGroup.add(ribbon);
  addMiniRoute(new THREE.Mesh(new THREE.PlaneGeometry(1.3, len).rotateX(-Math.PI / 2), miniRouteMat), ribbon.position).rotation.y = yaw;

  for (let d = 0.8; d < len - 0.3; d += 1.4) {
    const chevron = new THREE.Mesh(chevronGeom, chevronMat);
    chevron.position.copy(a).lerp(b, d / len).setY(0.03);
    chevron.rotation.y = yaw;
    routeGroup.add(chevron);
  }
}
for (const p of path) {
  const joint = new THREE.Mesh(new THREE.CircleGeometry(0.275, 24).rotateX(-Math.PI / 2), routeMat);
  joint.position.copy(p).setY(0.02);
  routeGroup.add(joint);
  addMiniRoute(new THREE.Mesh(new THREE.CircleGeometry(0.65, 24).rotateX(-Math.PI / 2), miniRouteMat), p);
}

const goal = path.at(-1);
const goalRing = new THREE.Mesh(
  new THREE.RingGeometry(destination.arrivalRadius - 0.12, destination.arrivalRadius, 64).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: ROUTE_COLOR, transparent: true, opacity: 0.7 })
);
goalRing.position.copy(goal).setY(0.025);
routeGroup.add(goalRing);
const goalDot = new THREE.Mesh(
  new THREE.CircleGeometry(0.6, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: ROUTE_COLOR })
);
goalDot.position.copy(goal).setY(0.03);
routeGroup.add(goalDot);
scene.add(routeGroup);

// ---------- walker (third-person avatar) ----------
// The SpaceSense blob: a gumdrop lathe with a face pointing -Z (yaw 0 = forward).
const avatar = new THREE.Group();
const blob = new THREE.Group(); // bobs and squashes while walking
const blobProfile = [[0, 0], [0.32, 0.01], [0.41, 0.1], [0.43, 0.28], [0.4, 0.5], [0.32, 0.74], [0.2, 0.94], [0.08, 1.06], [0, 1.09]];
blob.add(
  new THREE.Mesh(
    new THREE.LatheGeometry(new THREE.SplineCurve(blobProfile.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(28), 40),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(player.color).lerp(new THREE.Color(0xffffff), 0.25), roughness: 0.4 })
  )
);
const faceMat = new THREE.MeshBasicMaterial({ color: 0x1d2f5e });
const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const cheekMat = new THREE.MeshBasicMaterial({ color: 0xffb3c8 });
for (const side of [-1, 1]) {
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), faceMat);
  eye.scale.set(1, 1.4, 0.6);
  eye.position.set(side * 0.12, 0.62, -0.34);
  const glint = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), glintMat);
  glint.position.set(side * 0.12 + 0.02, 0.66, -0.37);
  const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 8), cheekMat);
  cheek.scale.set(1, 0.6, 0.3);
  cheek.position.set(side * 0.22, 0.48, -0.35);
  cheek.rotation.y = side * -0.6;
  blob.add(eye, glint, cheek);
}
avatar.add(blob);
// "You are here" puck on the floor, with a heading wedge, like a map location dot.
const puck = new THREE.Mesh(
  new THREE.CircleGeometry(0.62, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: ROUTE_COLOR, transparent: true, opacity: 0.22, depthWrite: false })
);
puck.position.y = 0.035;
avatar.add(puck);
const heading = new THREE.Mesh(
  new THREE.ShapeGeometry(
    new THREE.Shape([new THREE.Vector2(-0.22, 0.48), new THREE.Vector2(0, 0.9), new THREE.Vector2(0.22, 0.48)])
  ).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: ROUTE_COLOR })
);
heading.position.y = 0.04;
avatar.add(heading);
avatar.traverse((o) => o.layers.set(2));
scene.add(avatar);

// Start at the route's first point, facing along it.
const walker = {
  pos: path[0].clone(),
  yaw: Math.atan2(-(path[1].x - path[0].x), -(path[1].z - path[0].z)),
};
const cam = { yaw: walker.yaw, pitch: 0.85, shownPitch: 0.85, manualUntil: 0 };

// ---------- input ----------
const stick = createJoystick(document.getElementById('joystick'), document.getElementById('joystick-knob'));
const keys = new Set();
const MOVE_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];
let drag = null;
function releaseInput() {
  keys.clear();
  stick.reset();
  drag = null;
}
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea, select, dialog') || document.querySelector('dialog[open]')) return;
  if (MOVE_KEYS.includes(e.code)) {
    e.preventDefault();
    keys.add(e.code);
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', releaseInput);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseInput();
});

function readInput() {
  const k = (...codes) => (codes.some((c) => keys.has(c)) ? 1 : 0);
  let x = stick.x + k('ArrowRight', 'KeyD') - k('ArrowLeft', 'KeyA');
  let y = stick.y + k('ArrowUp', 'KeyW') - k('ArrowDown', 'KeyS');
  const len = Math.hypot(x, y);
  if (len > 1) (x /= len), (y /= len);
  return { x, y, mag: Math.min(1, len) };
}

// Drag anywhere on the 3D view to orbit the camera.
canvas.addEventListener('pointerdown', (e) => {
  if (drag) return;
  if (typeof canvas.setPointerCapture !== 'function') return;
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    drag = null;
    return;
  }
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  cam.yaw -= (e.clientX - drag.x) * 0.006;
  cam.pitch = THREE.MathUtils.clamp(cam.pitch + (e.clientY - drag.y) * 0.004, 0.3, 1.25);
  cam.manualUntil = performance.now() + 2500;
  drag.x = e.clientX;
  drag.y = e.clientY;
});
const endDrag = (e) => {
  if (drag && e.pointerId === drag.id) drag = null;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('lostpointercapture', endDrag);

// ---------- movement ----------
const ray = new THREE.Raycaster();
const rayOrigin = new THREE.Vector3();
const rayDir = new THREE.Vector3();
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Move one axis at a time so the walker slides along walls instead of sticking.
function tryMove(dx, dz) {
  for (const [axis, d] of [['x', dx], ['z', dz]]) {
    if (!d) continue;
    rayOrigin.copy(walker.pos).setY(0.5);
    rayDir.set(0, 0, 0)[axis] = Math.sign(d);
    ray.set(rayOrigin, rayDir);
    ray.far = Math.abs(d) + BODY_RADIUS;
    if (ray.intersectObject(world, true).length === 0) walker.pos[axis] += d;
  }
}

function faceToward(dx, dz, dt, rate = 10) {
  walker.yaw += wrapAngle(Math.atan2(-dx, -dz) - walker.yaw) * Math.min(1, dt * rate);
}

// ---------- path math ----------
function progressAlongPath(p) {
  let best = { dist: Infinity };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const ab = new THREE.Vector3().subVectors(path[i + 1], a);
    const t = THREE.MathUtils.clamp(new THREE.Vector3().subVectors(p, a).dot(ab) / ab.lengthSq(), 0, 1);
    const point = a.clone().addScaledVector(ab, t);
    const dist = point.distanceTo(p);
    if (dist < best.dist) best = { dist, segment: i, point };
  }
  const toNext = best.point.distanceTo(path[best.segment + 1]);
  let remaining = toNext;
  for (let i = best.segment + 1; i < path.length - 1; i++) remaining += path[i].distanceTo(path[i + 1]);
  return { ...best, remaining, toNext };
}

function turnAt(i) {
  const a = new THREE.Vector3().subVectors(path[i], path[i - 1]).normalize();
  const b = new THREE.Vector3().subVectors(path[i + 1], path[i]).normalize();
  const cross = a.x * b.z - a.z * b.x; // +ve = right turn when north is -Z
  if (Math.abs(cross) < 0.3) return 'straight';
  return cross > 0 ? 'right' : 'left';
}

const TURN_TEXT = { right: 'Turn right', left: 'Turn left', straight: 'Continue straight' };
const metres = (d) => `${Math.max(1, Math.round(d))} m`;

function directions() {
  const prog = progressAlongPath(walker.pos);
  if (walker.pos.distanceTo(goal) <= destination.arrivalRadius) {
    return { kind: 'arrive', title: 'You’ve arrived', sub: destination.name, remaining: 0 };
  }
  if (prog.dist > OFF_PATH_DISTANCE) {
    return { kind: 'off', title: 'Off route', sub: 'Head back to the blue line, or tap GO', remaining: prog.remaining };
  }
  const next = prog.segment + 1;
  if (next === path.length - 1) {
    return { kind: 'straight', title: `${destination.name} ahead`, sub: `in ${metres(prog.toNext)}`, toNext: prog.toNext, remaining: prog.remaining };
  }
  const turn = turnAt(next);
  return { kind: turn, title: TURN_TEXT[turn], sub: `in ${metres(prog.toNext)}`, toNext: prog.toNext, remaining: prog.remaining };
}

// ---------- guided walk ----------
const guide = { active: false, targets: [] };
function startGuide() {
  const prog = progressAlongPath(walker.pos);
  guide.targets = [prog.point, ...path.slice(prog.segment + 1)];
  guide.active = true;
  ui.setGuiding(true);
}
function stopGuide() {
  if (!guide.active) return;
  guide.active = false;
  ui.setGuiding(false);
}
function updateGuide(dt) {
  const target = guide.targets[0];
  if (!target) return stopGuide();
  const to = new THREE.Vector3().subVectors(target, walker.pos).setY(0);
  const dist = to.length();
  if (dist < 0.1) {
    guide.targets.shift();
    return;
  }
  faceToward(to.x, to.z, dt, reducedMotion ? 4 : 7);
  walker.pos.addScaledVector(to.normalize(), Math.min(dist, WALK_SPEED * dt));
}

// ---------- UI + data ----------
const ui = createUI({
  location: destination,
  player,
  onToggleGuide: () => (guide.active ? stopGuide() : startGuide()),
  onSubmitReport: async (values) => {
    const res = await fetch('api/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ locationId: destination.id, player, ...values }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      throw new Error(err?.error || res.statusText || `HTTP ${res.status}`);
    }
    const result = await res.json();
    ui.setSummary(result.summary);
    return result;
  },
  onDialogOpen: () => {
    releaseInput();
    stopGuide();
  },
});

async function refreshSummary() {
  try {
    const res = await fetch(`api/reports?location=${encodeURIComponent(destination.id)}`);
    if (res.ok) ui.setSummary(await res.json());
  } catch {
    // Offline or API not running — keep showing the last known values.
  }
}
refreshSummary();
setInterval(refreshSummary, POLL_MS);

// ---------- floating destination tag ----------
const tag = document.getElementById('dest-tag');
tag.innerHTML = `<span class="icon">${ICONS.pin}</span>`;
tag.append(destination.name);
const tagPoint = goal.clone().setY(3.2);
const projected = new THREE.Vector3();
function updateTag() {
  projected.copy(tagPoint).project(camera);
  const visible = projected.z < 1 && Math.abs(projected.x) < 1.1 && Math.abs(projected.y) < 1.1;
  tag.hidden = !visible;
  if (visible)
    tag.style.transform = `translate(${((projected.x + 1) / 2) * canvas.clientWidth}px, ${((1 - projected.y) / 2) * canvas.clientHeight}px) translate(-50%, -100%)`;
}

// ---------- camera ----------
function placeCamera(out, pitch) {
  const horiz = CAM_DISTANCE * Math.cos(pitch);
  return out.set(
    walker.pos.x + Math.sin(cam.yaw) * horiz,
    1 + CAM_DISTANCE * Math.sin(pitch),
    walker.pos.z + Math.cos(cam.yaw) * horiz
  );
}

// When a wall sits between the camera and the walker (e.g. backed into a dead
// end), tilt the camera up towards top-down until the view is clear, rather
// than pulling it in close. Reads like a map and never ends up inside a wall.
const camProbe = new THREE.Vector3();
const camHead = new THREE.Vector3();
function clearPitch(pitch) {
  camHead.copy(walker.pos).setY(0.3); // ankle height, so the whole body stays in view
  for (let p = pitch; p < 1.5; p += 0.08) {
    placeCamera(camProbe, p).sub(camHead);
    const dist = camProbe.length();
    ray.set(camHead, camProbe.normalize());
    ray.far = dist;
    if (ray.intersectObject(world, true).length === 0) return p;
  }
  return 1.5;
}

// ---------- minimap (GTA-style, rotates with the camera) ----------
const miniCanvas = document.getElementById('minimap');
const miniRenderer = new THREE.WebGLRenderer({ canvas: miniCanvas, antialias: true });
miniRenderer.setPixelRatio(Math.min(devicePixelRatio, 2));
new ResizeObserver(() => miniRenderer.setSize(miniCanvas.clientWidth, miniCanvas.clientHeight, false)).observe(miniCanvas);
const miniCam = new THREE.OrthographicCamera(-MINI_HALF, MINI_HALF, MINI_HALF, -MINI_HALF, 1, 100);
miniCam.layers.enable(3);
const miniYou = document.getElementById('minimap-you');
const miniNorth = document.getElementById('minimap-north');
const miniGoal = document.getElementById('minimap-goal');
miniGoal.innerHTML = ICONS.arrive;

// Lit from straight above, floors and ground both blow out to white. For the map
// pass, world meshes swap to unlit copies with squared (higher-contrast) colours.
const mapSwaps = [];
const mapMaterials = new Map();
world.traverse((o) => {
  if (!o.isMesh || Array.isArray(o.material)) return;
  let flat = mapMaterials.get(o.material);
  if (!flat) {
    const color = (o.material.color ?? new THREE.Color(0xffffff)).clone();
    color.setRGB(color.r ** 2, color.g ** 2, color.b ** 2);
    flat = new THREE.MeshBasicMaterial({ color, map: o.material.map ?? null });
    mapMaterials.set(o.material, flat);
  }
  mapSwaps.push([o, o.material, flat]);
});

function renderMinimap() {
  const { x, z } = walker.pos;
  const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw);
  // Looking straight down with "up" = where the follow camera faces, so ahead is always up.
  miniCam.position.set(x, 50, z);
  miniCam.up.set(-s, 0, -c);
  miniCam.lookAt(x, 0, z);
  const fog = scene.fog;
  scene.fog = null;
  for (const [mesh, , flat] of mapSwaps) mesh.material = flat;
  miniRenderer.render(scene, miniCam);
  for (const [mesh, lit] of mapSwaps) mesh.material = lit;
  scene.fog = fog;

  const half = miniCanvas.clientWidth / 2;
  miniYou.style.transform = `rotate(${cam.yaw - walker.yaw}rad)`;
  miniNorth.style.transform = `rotate(${cam.yaw}rad) translateY(${2 - half}px) rotate(${-cam.yaw}rad)`;
  // Goal in map space (right, ahead), pinned to the rim when it's out of range.
  const rx = goal.x - x, rz = goal.z - z;
  const k = half / MINI_HALF;
  let gx = (rx * c - rz * s) * k;
  let gy = (rx * s + rz * c) * k;
  const len = Math.hypot(gx, gy);
  const max = half - 14;
  if (len > max) (gx *= max / len), (gy *= max / len);
  miniGoal.style.transform = `translate(${gx}px, ${gy}px)`;
}

// ---------- loop ----------
let arrived = false;
let walkPhase = 0;
const clock = new THREE.Clock();
const lookAt = new THREE.Vector3();

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const input = readInput();

  if (input.mag > 0) stopGuide();
  if (guide.active) {
    updateGuide(dt);
  } else if (input.mag > 0) {
    // Stick direction is relative to the camera: up = away from the camera.
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
    const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
    const dx = fx * input.y + rx * input.x;
    const dz = fz * input.y + rz * input.x;
    faceToward(dx, dz, dt);
    const step = WALK_SPEED * input.mag * dt;
    const len = Math.hypot(dx, dz);
    tryMove((dx / len) * step, (dz / len) * step);
  }

  const moving = guide.active || input.mag > 0;
  if (moving && performance.now() > cam.manualUntil) {
    cam.yaw += wrapAngle(walker.yaw - cam.yaw) * Math.min(1, dt * CAM_FOLLOW_RATE);
  }

  avatar.position.copy(walker.pos);
  avatar.rotation.y = walker.yaw;
  if (!reducedMotion) {
    if (moving) walkPhase += dt * 10;
    const hop = moving ? Math.abs(Math.sin(walkPhase)) : 0;
    const squash = moving ? (1 - hop) * 0.07 : 0.012 * Math.sin(clock.elapsedTime * 2.2);
    blob.position.y = hop * 0.09;
    blob.scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6);
  }

  cam.shownPitch += (clearPitch(cam.pitch) - cam.shownPitch) * Math.min(1, dt * 4);
  placeCamera(camera.position, cam.shownPitch);
  lookAt.set(walker.pos.x - Math.sin(cam.yaw) * 2, 0.8, walker.pos.z - Math.cos(cam.yaw) * 2);
  camera.lookAt(lookAt);

  if (!reducedMotion) chevronMat.opacity = 0.75 + 0.2 * Math.sin(clock.elapsedTime * 2.5);

  const dir = directions();
  ui.setDirections(dir);
  updateTag();

  const dist = walker.pos.distanceTo(goal);
  if (dist <= destination.arrivalRadius && !arrived) {
    arrived = true;
    stopGuide();
    ui.setArrived(true);
  } else if (dist > destination.arrivalRadius + 2 && arrived) {
    arrived = false;
    ui.setArrived(false);
  }

  renderer.render(scene, camera);
  renderMinimap();
  requestAnimationFrame(frame);
}

resize();
loading.hidden = true;
requestAnimationFrame(frame);
