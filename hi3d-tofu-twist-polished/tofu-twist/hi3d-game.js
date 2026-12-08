import * as THREE from 'three';
import {GLTFLoader} from './vendor/loaders/GLTFLoader.js';
import {createAudio} from './hi3d-audio.mjs';
import {TAU, PATH_RADIUS, SPACING, RING_SCALE, THICKNESS_SCALE, ROTATION_SPEED, DRAG_SPEED, FLOORS, wrap, near, detectSupport, detectHazard, recoverRun} from './hi3d-rules.mjs';

const el = (name) => document.getElementById(name);
const viewport = el('viewport');
const miles = {best: 'hi3d-tofu-twist-best-v1', run: 'hi3d-tofu-twist-run-v1', music: 'hi3d-tofu-twist-music-v1'};
const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const padded = (value, width = 2) => String(value).padStart(width, '0');
const audio = createAudio();
let musicEnabled = read(miles.music) !== false;
let saved = recoverRun(read(miles.run));
let best = Math.max(0, Number(read(miles.best)) || 0);
el('best').textContent = padded(best, 3);

const tower = new THREE.Group();
const scene = new THREE.Scene();
scene.add(tower);
const camera = new THREE.PerspectiveCamera(35, 1, 0.06, 92);
const sky = new THREE.HemisphereLight(0xfff6dc, 0x638c82, 2.0);
const key = new THREE.DirectionalLight(0xffe5ae, 2.2);
key.position.set(-5, 25, 14);
const rim = new THREE.DirectionalLight(0xb8ffef, 1.25);
rim.position.set(5, 16, -5);
scene.add(sky, key, rim);
const player = new THREE.Group();
const bodyAccent = new THREE.Group();
player.add(bodyAccent);
const fixedZ = PATH_RADIUS;
scene.add(player);
const coinPosition = new THREE.Vector3();
const bursts = [];
let impactAge = Infinity, impactY = 0;
const assetKeys = ['tofu', 'gap-ring', 'washer', 'column', 'pedestal', 'star'];
const qa = new URLSearchParams(location.search).has('qa');
const startHeight = FLOORS[0].height + 1.05;
const menuHeight = FLOORS[0].height + 0.32;
const floorMarkers = FLOORS.map(() => el('rungs').appendChild(document.createElement('li')));
const keys = new Set();
let renderer, mixer, idle, landing, tofuScene, animatedAction, loaded = false;
let stage = 'loading', nextFloor = 0, y = startHeight, velocity = 0, angle = 0, coins = new Set();
let wall = 0, accumulator = 0, simulation = 0, toastUntil = 0, frameId = 0, bounceCount = 0, contactUntil = 0;
let width = 0, height = 0, drag = null, hidden = Boolean(window.__hi3dHidden) || document.hidden;
let sprites = [], profile = [], goalHeight = 0, cameraTarget = menuHeight, displayY = menuHeight;
let renderedFrame = 0, lastEvent = 'loading';
const assetStats = {};
let exportGeometry = null;

function surfaceStats(gltf) {
  const contents = [];
  gltf.scene.traverse((object) => { if (object.isMesh) contents.push(object); });
  return {contents, triangles: contents.reduce((total, object) => total + (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3, 0)};
}

function normalize(data, material) {
  const mesh = surfaceStats(data).contents[0];
  if (!mesh) throw new Error('메시가 없는 모델이 있어요.');
  const geometry = mesh.geometry;
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return {geometry, box: geometry.boundingBox, material};
}

function readProfile(geometry) {
  const count = 360;
  const samples = Array.from({length: count}, (_, index) => {
    const turn = index / count * TAU;
    return {x: PATH_RADIUS / RING_SCALE * Math.sin(turn), z: PATH_RADIUS / RING_SCALE * Math.cos(turn), y: -Infinity};
  });
  const position = geometry.attributes.position.array, index = geometry.index.array;
  for (let offset = 0; offset < index.length; offset += 3) {
    const first = index[offset] * 3, second = index[offset + 1] * 3, third = index[offset + 2] * 3;
    const ax = position[first], az = position[first + 2], bx = position[second], bz = position[second + 2], cx = position[third], cz = position[third + 2];
    const denominator = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(denominator) < 1e-9) continue;
    const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx), minZ = Math.min(az, bz, cz), maxZ = Math.max(az, bz, cz);
    for (const sample of samples) {
      if (sample.x < minX || sample.x > maxX || sample.z < minZ || sample.z > maxZ) continue;
      const left = ((bz - cz) * (sample.x - cx) + (cx - bx) * (sample.z - cz)) / denominator;
      const right = ((cz - az) * (sample.x - cx) + (ax - cx) * (sample.z - cz)) / denominator;
      const point = 1 - left - right;
      if (Math.min(left, right, point) >= 0) sample.y = Math.max(sample.y, left * position[first + 1] + right * position[second + 1] + point * position[third + 1]);
    }
  }
  return samples.map((sample) => sample.y > 0 ? sample.y : null);
}

const material = (color, roughness = 0.52, metalness = 0) => new THREE.MeshStandardMaterial({color, roughness, metalness});
const radial = (radius, angle) => [Math.sin(angle) * radius, Math.cos(angle) * radius];
function place(object, radius, turn, yPosition) {
  const [x, z] = radial(radius, turn);
  object.position.set(x, yPosition, z);
}

function starOutline(points, innerRadius) {
  const outline = new THREE.Shape();
  for (let index = 0; index < points * 2; index++) {
    const turn = index * Math.PI / points, radius = index % 2 ? innerRadius : 1;
    const x = radius * Math.sin(turn), y = radius * Math.cos(turn);
    if (index === 0) outline.moveTo(x, y);
    else outline.lineTo(x, y);
  }
  outline.closePath();
  return outline;
}

function buildBursts(glint) {
  const puff = new THREE.IcosahedronGeometry(1, 1);
  for (let index = 0; index < 18; index++) {
    const star = index % 3 === 0;
    const mesh = new THREE.Mesh(star ? glint : puff, new THREE.MeshBasicMaterial({
      color: star ? '#ffe099' : '#fff6d6', transparent: true, depthWrite: false, toneMapped: false,
    }));
    mesh.visible = false;
    scene.add(mesh);
    const turn = index * Math.PI * 2 / 18;
    bursts.push({mesh, star, x: Math.cos(turn), z: Math.sin(turn), speed: 1.05 + (index % 5) * 0.24,
      rise: (star ? 1.95 : 0.98) + (index % 4) * 0.19, life: (star ? 0.50 : 0.35) + (index % 4) * 0.035});
  }
}

function renderImpact(dt) {
  const press = Math.max(0, 1 - impactAge / 0.19) ** 2;
  const recoil = impactAge < 0.33 ? Math.sin(Math.PI * Math.max(0, impactAge - 0.09) / 0.24) * 0.045 : 0;
  bodyAccent.scale.set(1 + press * 0.23, 1 - press * 0.38 + recoil, 1 + press * 0.23);
  for (const {mesh, star, x, z, speed, rise, life} of bursts) {
    mesh.visible = impactAge < life;
    if (!mesh.visible) continue;
    const phase = impactAge / life, radius = 0.49 + impactAge * speed;
    mesh.position.set(x * radius, impactY + 0.07 + Math.max(0, impactAge * (rise - impactAge * 2.25)), fixedZ + z * radius);
    mesh.scale.setScalar(star ? 0.058 + Math.sin(phase * Math.PI) * 0.069 : 0.055 + phase * 0.11);
    mesh.material.opacity = (1 - phase) ** (star ? 0.7 : 1.45) * (star ? 1 : 0.52);
    if (star) {
      mesh.quaternion.copy(camera.quaternion);
      mesh.rotateZ(impactAge * 4 + x);
    }
  }
  if (stage === 'playing' || stage === 'cleared') impactAge += dt;
}

function sector(turn, half, inner, outer, height, finish) {
  const shape = new THREE.Shape();
  const push = (radius, angle, first = false) => {
    const [x, z] = radial(radius, angle);
    shape[first ? 'moveTo' : 'lineTo'](x, -z);
  };
  for (let step = 0; step <= 20; step++) push(outer, turn - half + step / 10 * half, step === 0);
  for (let step = 20; step >= 0; step--) push(inner, turn - half + step / 10 * half);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {depth: height, bevelEnabled: false});
  const mesh = new THREE.Mesh(geometry, finish);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function band(radius, height, yPosition, color) {
  const round = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 44, 1, true), material(color));
  round.position.y = yPosition;
  tower.add(round);
}

function buildWorld(data) {
  const gapRing = normalize(data['gap-ring']);
  const washer = normalize(data.washer);
  const column = normalize(data.column);
  const pedestal = normalize(data.pedestal);
  const star = normalize(data.star);
  profile = readProfile(gapRing.geometry);
  if (detectSupport(profile, 0) !== null || detectSupport(profile, Math.PI) === null) throw new Error('C형 발판의 빈틈을 찾지 못했어요.');
  const washerProfile = readProfile(washer.geometry);
  goalHeight = detectSupport(washerProfile, 0);
  if (!Number.isFinite(goalHeight)) throw new Error('맨 아래 발판의 표면을 찾지 못했어요.');
  exportGeometry = {gapSamples: profile.filter((sample) => sample === null).length, goalHeight};

  const finish = material('#40866e', 0.48);
  const columnMesh = new THREE.Mesh(column.geometry, finish);
  const center = column.box.getCenter(new THREE.Vector3()), size = column.box.getSize(new THREE.Vector3());
  const towerHeight = FLOORS[0].height + 0.58;
  columnMesh.scale.set(1.55 / size.x, towerHeight / size.y, 1.55 / size.z);
  columnMesh.position.set(-center.x * columnMesh.scale.x, towerHeight / 2 - 0.22 - center.y * columnMesh.scale.y, -center.z * columnMesh.scale.z);
  tower.add(columnMesh);
  for (const floor of FLOORS) {
    band(0.803, 0.10, floor.height - 0.11, '#93bea2');
    band(0.79, 0.026, floor.height + 0.125, '#c0dba1');
  }

  const plinth = new THREE.Mesh(pedestal.geometry, material('#37675c'));
  const pedestalCenter = pedestal.box.getCenter(new THREE.Vector3());
  plinth.scale.set(8.1, 1.24, 8.1);
  plinth.position.set(-pedestalCenter.x * 8.1, -0.16 - pedestal.box.max.y * 1.24, -pedestalCenter.z * 8.1);
  tower.add(plinth);
  const goal = new THREE.Mesh(washer.geometry, material('#f5cb79', 0.47));
  goal.scale.set(RING_SCALE, THICKNESS_SCALE, RING_SCALE);
  tower.add(goal);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(PATH_RADIUS, 0.027, 6, 112), new THREE.MeshBasicMaterial({color: '#ffe6a2'}));
  halo.rotation.x = Math.PI / 2;
  halo.position.y = goalHeight + 0.025;
  tower.add(halo);

  const red = material('#f84b4e', 0.39);
  const stripe = new THREE.MeshBasicMaterial({color: '#ffd5ac'});
  const coinMat = new THREE.MeshPhysicalMaterial({color: '#ffc449', roughness: 0.26, metalness: 0.36,
    emissive: '#f09313', emissiveIntensity: 0.31, clearcoat: 0.85, clearcoatRoughness: 0.20});
  const glint = new THREE.ShapeGeometry(starOutline(4, 0.23));
  const badge = new THREE.ShapeGeometry(starOutline(5, 0.46));
  const badgeEdge = new THREE.MeshBasicMaterial({color: '#a8611b', toneMapped: false});
  const badgeFace = new THREE.MeshBasicMaterial({color: '#ffe396', toneMapped: false});
  buildBursts(glint);
  sprites = FLOORS.map((floor, index) => {
    const plate = new THREE.Mesh(gapRing.geometry, material(floor.color));
    plate.scale.set(RING_SCALE, THICKNESS_SCALE, RING_SCALE);
    plate.rotation.y = floor.gap;
    plate.position.y = floor.height;
    tower.add(plate);
    const hazardTop = floor.height + (detectSupport(profile, floor.hazard - floor.gap) || 0);
    const hazard = sector(floor.hazard, floor.halfHazard, 2.03, 3.23, 0.108, red);
    hazard.position.y = hazardTop - 0.031;
    tower.add(hazard);
    for (const offset of [-0.09, 0.0, 0.09]) {
      const dash = sector(floor.hazard + offset, 0.016, 2.23, 2.46, 0.009, stripe);
      dash.position.y = hazardTop + 0.078;
      tower.add(dash);
    }
    const pivot = new THREE.Group();
    const token = new THREE.Mesh(star.geometry, coinMat);
    token.scale.setScalar(0.67);
    token.position.copy(star.box.getCenter(new THREE.Vector3()).multiplyScalar(-0.67));
    pivot.add(token);
    const stamp = new THREE.Group();
    const outline = new THREE.Mesh(badge, badgeEdge), face = new THREE.Mesh(badge, badgeFace);
    outline.scale.setScalar(0.203);
    face.scale.setScalar(0.167);
    face.position.z = 0.003;
    stamp.position.z = 0.096;
    stamp.add(outline, face);
    pivot.add(stamp);
    const gleam = new THREE.Mesh(glint, new THREE.MeshBasicMaterial({color: '#fff3b5', transparent: true,
      depthWrite: false, toneMapped: false}));
    gleam.position.set(0.17, 0.17, 0.115);
    pivot.add(gleam);
    const base = floor.height + (detectSupport(profile, floor.coin - floor.gap) || 0) + 0.46;
    place(pivot, PATH_RADIUS, floor.coin, base);
    tower.add(pivot);
    return {pivot, token, stamp, gleam, base, index};
  });

  const dots = [];
  for (let index = 0; index < 175; index++) {
    const angle = index * 2.39996322973, radius = 5.7 + (index % 19) * 0.67;
    dots.push(Math.cos(angle) * radius, (index * 13.17) % 24 - 4, Math.sin(angle) * radius);
  }
  const dust = new THREE.BufferGeometry();
  dust.setAttribute('position', new THREE.Float32BufferAttribute(dots, 3));
  scene.add(new THREE.Points(dust, new THREE.PointsMaterial({color: '#dae6b1', size: 0.043, transparent: true, opacity: 0.50, depthWrite: false})));

  tofuScene = data.tofu.scene;
  const turntableBase = tofuScene.getObjectByName('Landing_Platform');
  if (turntableBase) turntableBase.visible = false;
  tofuScene.traverse((object) => {
    if (!object.isSkinnedMesh) return;
    object.frustumCulled = false;
    if (object.material.name.startsWith('Silken tofu')) object.material.color.multiply(new THREE.Color().setRGB(1.0, 0.985, 0.945));
  });
  tofuScene.position.y = 0.47230643033981323;
  bodyAccent.add(tofuScene);
  mixer = new THREE.AnimationMixer(tofuScene);
  const idleClip = THREE.AnimationClip.findByName(data.tofu.animations, 'Idle_Bounce_1s');
  const landingClip = THREE.AnimationClip.findByName(data.tofu.animations, 'Landing_Squash_1s');
  if (!idleClip || !landingClip || idleClip.duration !== 1 || landingClip.duration !== 1) throw new Error('두부의 두 애니메이션을 찾지 못했어요.');
  idle = mixer.clipAction(idleClip);
  landing = mixer.clipAction(landingClip).setLoop(THREE.LoopOnce, 1);
  landing.clampWhenFinished = true;
}

function introAction() {
  impactAge = Infinity;
  mixer.stopAllAction();
  idle.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveTimeScale(1).play();
  animatedAction = 'idle';
}

function landAction() {
  mixer.stopAllAction();
  landing.reset().play();
  landing.time = 0.30;
  landing.setEffectiveTimeScale(1.58);
  mixer.update(0);
  animatedAction = 'landing';
  bounceCount++;
  impactAge = 0;
  impactY = y;
  audio.play('land');
}

function checkpoint() {
  saved = {version: 1, floor: nextFloor, rotation: angle, coins: [...coins]};
  write(miles.run, saved);
  best = Math.max(best, coins.size * 10);
  write(miles.best, best);
}

function updateHud() {
  el('floor').textContent = padded(FLOORS.length - nextFloor);
  el('score').textContent = padded(coins.size * 10, 3);
  el('best').textContent = padded(best, 3);
  floorMarkers.forEach((mark, index) => {
    mark.classList.toggle('done', index < nextFloor);
    mark.classList.toggle('active', index === nextFloor);
  });
}

function syncAudio() {
  const looping = stage === 'ready' || stage === 'playing';
  audio.setState(!hidden && (looping || stage === 'failed' || stage === 'cleared'), looping && musicEnabled);
}

function musicLabel() {
  el('music').setAttribute('aria-pressed', String(musicEnabled));
  el('music-state').textContent = musicEnabled ? 'ON' : 'OFF';
}

function setStage(value) {
  stage = value;
  syncAudio();
  document.body.dataset.mode = value;
  el('intro').hidden = !['loading', 'ready', 'error'].includes(value);
  el('continue').hidden = value !== 'ready' || !saved;
  el('overlay').hidden = !['paused', 'failed', 'cleared'].includes(value);
  el('hud').hidden = el('progress').hidden = !['playing', 'paused', 'failed', 'cleared'].includes(value);
  el('pause').hidden = value !== 'playing';
  el('run-label').textContent = value === 'playing' ? 'RUN LIVE' : 'TOWER 01';
  if (!el('overlay').hidden) {
    const messages = {
      paused: ['PAUSED', '잠깐 쉬어요', '타워는 지금 위치에서 멈춰 있어요.', '계속하기'],
      failed: ['TRY AGAIN', '앗, 빨간 발판!', `별 점수 ${coins.size * 10}점 · 빈틈을 향해 다시 돌려보세요.`, '다시 도전'],
      cleared: ['TOWER CLEAR', '말랑하게 도착!', `타워를 끝까지 내려왔어요. 별 점수 ${coins.size * 10}점!`, '한 번 더'],
    };
    const [kicker, title, copy, label] = messages[value];
    el('result-kicker').textContent = kicker;
    el('result-title').textContent = title;
    el('result-copy').textContent = copy;
    el('result-action').firstElementChild.textContent = label;
    el('result-action').focus({preventScroll: true});
  }
  syncLoop();
}

function start(resume) {
  audio.unlock();
  nextFloor = resume?.floor ?? 0;
  coins = new Set(resume?.coins ?? []);
  angle = resume?.rotation ?? 0;
  y = nextFloor < FLOORS.length ? FLOORS[nextFloor].height + 1.05 : goalHeight + 1.14;
  velocity = -0.60;
  displayY = y;
  cameraTarget = y;
  mixer.stopAllAction();
  animatedAction = 'rest';
  bounceCount = 0;
  contactUntil = 0;
  impactAge = Infinity;
  lastEvent = 'start';
  el('notice').textContent = '';
  el('flash').classList.remove('danger');
  keys.clear();
  checkpoint();
  updateHud();
  setStage('playing');
}

function toast(message) {
  el('notice').textContent = message;
  toastUntil = simulation + 0.85;
}

function end(cleared) {
  if (cleared) lastEvent = 'clear';
  else {
    lastEvent = 'hazard';
    el('flash').classList.add('danger');
  }
  saved = null;
  write(miles.run, null);
  el('notice').textContent = '';
  keys.clear();
  setStage(cleared ? 'cleared' : 'failed');
  audio.play(cleared ? 'clear' : 'fail');
}

function step(dt) {
  simulation += dt;
  if (simulation > toastUntil) el('notice').textContent = '';
  if (stage !== 'playing') return;
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  if (left !== right) angle = wrap(angle + (right ? dt : -dt) * ROTATION_SPEED);
  const local = wrap(-angle);
  const oldY = y;
  const held = contactUntil > 0;
  if (!held) {
    velocity -= 18.3 * dt;
    y += velocity * dt;
  }
  if (nextFloor === FLOORS.length) {
    if (velocity <= 0 && y <= goalHeight) {
      y = goalHeight;
      velocity = 0;
      landAction();
      end(true);
    }
    return;
  }
  const floor = FLOORS[nextFloor];
  const support = detectSupport(profile, local - floor.gap);
  const plane = floor.height + (support ?? 0.035);
  const token = sprites[nextFloor];
  const tokenY = token.base + Math.sin(simulation * 3.8 + nextFloor) * 0.065;
  if (!coins.has(nextFloor) && near(local, floor.coin, 0.182) && tokenY > Math.min(y, oldY) + 0.05 && tokenY < Math.max(y, oldY) + 0.80) {
    coins.add(nextFloor);
    lastEvent = 'coin';
    checkpoint();
    updateHud();
    toast('★ 별 +10');
    audio.play('coin');
  }
  if (detectHazard(floor, local) && support !== null && Math.min(y, oldY) <= plane + 0.096 && Math.max(y, oldY) > plane - 0.075) {
    y = Math.max(y, plane);
    velocity = 0;
    end(false);
    return;
  }
  if (held) {
    if (support === null) {
      contactUntil = 0;
      velocity = 0;
    } else {
      y = plane;
      if (simulation >= contactUntil) {
        contactUntil = 0;
        velocity = 4.65;
      }
    }
    return;
  }
  if (velocity > 0 || y > plane) return;
  if (support !== null && oldY >= plane - 0.16) {
    y = plane;
    velocity = 0;
    contactUntil = simulation + 0.061;
    lastEvent = 'bounce';
    landAction();
  } else if (y < floor.height - 0.13) {
    nextFloor++;
    lastEvent = 'drop';
    checkpoint();
    updateHud();
    if (nextFloor < FLOORS.length) toast(`${padded(FLOORS.length - nextFloor)}층 남았어요`);
    else toast('마지막 발판!');
  }
}

function resize() {
  const box = viewport.getBoundingClientRect();
  if (box.width === width && box.height === height) return;
  width = Math.max(1, box.width);
  height = Math.max(1, box.height);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function render(dt) {
  resize();
  const menu = stage === 'ready';
  const desktop = width >= 650;
  const settle = stage === 'cleared' ? Math.ceil(1000 * dt) / 1000 : dt;
  if (menu) {
    mixer.update(dt);
    tower.rotation.y = -0.59 + Math.sin(simulation * 0.44) * 0.14;
    player.position.set(0, menuHeight, fixedZ);
    player.scale.setScalar(1.50);
    camera.position.set(desktop ? 5.6 : 4.1, menuHeight + (desktop ? 3.85 : 3.5), desktop ? 10.8 : 13.1);
    camera.lookAt(desktop ? -3.65 : -0.46, menuHeight - (desktop ? 1.14 : 1.3), desktop ? 1.15 : 1.4);
  } else {
    if (stage === 'playing' || stage === 'cleared') mixer.update(settle);
    tower.rotation.y = angle;
    displayY = y;
    cameraTarget = THREE.MathUtils.damp(cameraTarget, y, 7.5, dt);
    player.position.set(0, displayY, fixedZ);
    player.scale.setScalar(1.04);
    camera.position.set(desktop ? 4.05 : 3.1, cameraTarget + (desktop ? 3.15 : 3.1), desktop ? 9.35 : 11.25);
    camera.lookAt(0, cameraTarget - 0.98, desktop ? 1.47 : 1.95);
  }
  player.rotation.y = Math.atan2(camera.position.x - player.position.x, camera.position.z - player.position.z);
  renderImpact(dt);
  tower.updateMatrixWorld();
  for (const {pivot, token, stamp, gleam, base, index} of sprites) {
    const show = menu ? index < 2 : Math.abs(base - cameraTarget) < 4.2 && !coins.has(index);
    pivot.visible = show;
    if (show) {
      pivot.position.y = base + Math.sin(simulation * 3.8 + index) * 0.065;
      coinPosition.copy(pivot.position).applyMatrix4(tower.matrixWorld);
      const viewYaw = Math.atan2(camera.position.x - coinPosition.x, camera.position.z - coinPosition.z);
      pivot.rotation.y = viewYaw - tower.rotation.y + Math.sin(simulation * 1.1 + index * 0.42) * 0.53;
      pivot.rotation.x = -0.20;
      stamp.rotation.z = token.rotation.z = simulation * 0.42 + index * 0.22;
      const glimmer = Math.max(0, Math.sin(simulation * 2.5 + index * 1.34)) ** 3;
      gleam.scale.setScalar(0.041 + glimmer * 0.047);
      gleam.material.opacity = 0.25 + glimmer * 0.75;
    }
  }
  renderer.render(scene, camera);
  renderedFrame++;
}

function tick(timestamp) {
  frameId = 0;
  const elapsed = wall ? Math.min((timestamp - wall) / 1000, 0.18) : 0;
  wall = timestamp;
  if (!loaded || hidden) return;
  if (stage === 'playing' || stage === 'ready') {
    accumulator += elapsed;
    while (accumulator >= 1 / 120) {
      accumulator -= 1 / 120;
      step(1 / 120);
      if (stage === 'failed' || stage === 'cleared') { accumulator = 0; break; }
    }
  }
  render(elapsed);
  syncLoop();
}

function syncLoop() {
  if (!loaded || hidden) return;
  const animate = stage === 'ready' || stage === 'playing' || (stage === 'cleared' && (landing.isRunning() || impactAge < 0.62));
  if (animate && !frameId) frameId = requestAnimationFrame(tick);
}

function pause() {
  if (stage !== 'playing') return;
  checkpoint();
  keys.clear();
  wall = 0;
  setStage('paused');
}

function visibility() {
  hidden = Boolean(window.__hi3dHidden) || document.hidden;
  if (hidden) {
    if (stage === 'playing') checkpoint();
    keys.clear();
    drag = null;
    cancelAnimationFrame(frameId);
    frameId = 0;
    wall = 0;
    accumulator = 0;
  }
  syncAudio();
  syncLoop();
}

window.addEventListener('hi3d:visibilitychange', (event) => {
  window.__hi3dHidden = Boolean(event.detail?.hidden);
  visibility();
});
document.addEventListener('visibilitychange', visibility);
window.addEventListener('blur', () => { keys.clear(); drag = null; });
window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape') {
    if (stage === 'playing') pause();
    else if (stage === 'paused') { wall = 0; setStage('playing'); }
  }
  if (stage === 'playing' && ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'].includes(event.code)) {
    event.preventDefault();
    keys.add(event.code);
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
viewport.addEventListener('pointerdown', (event) => {
  if (stage !== 'playing' || event.button !== 0) return;
  viewport.setPointerCapture(event.pointerId);
  drag = {id: event.pointerId, x: event.clientX};
});
viewport.addEventListener('pointermove', (event) => {
  if (stage !== 'playing' || drag?.id !== event.pointerId) return;
  angle = wrap(angle + (event.clientX - drag.x) * DRAG_SPEED);
  drag.x = event.clientX;
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) viewport.addEventListener(type, () => { drag = null; });

el('start').addEventListener('click', () => { if (loaded) start(null); else if (stage === 'error') location.reload(); });
el('continue').addEventListener('click', () => { if (loaded && saved) start(saved); });
el('pause').addEventListener('click', pause);
el('music').addEventListener('click', () => {
  musicEnabled = !musicEnabled;
  write(miles.music, musicEnabled);
  if (musicEnabled) audio.unlock();
  musicLabel();
  syncAudio();
});
musicLabel();
el('result-action').addEventListener('click', () => {
  if (stage === 'paused') { wall = 0; setStage('playing'); }
  else start(null);
});
el('home').addEventListener('click', () => {
  wall = 0;
  introAction();
  setStage('ready');
});

if (qa) {
  window.hi3dQA = () => ({stage, angle, y, velocity, nextFloor, score: coins.size * 10, best, renderedFrame, simulation, bounceCount, animatedAction, lastEvent,
    clipTime: animatedAction === 'idle' ? idle?.time : landing?.time, hidden, assetStats, exportGeometry, floors: FLOORS, rotationPerPixel: DRAG_SPEED,
    audio: audio.status(), camera: camera.position.toArray(), yaw: player.rotation.y, player: player.position.toArray(), squash: bodyAccent.scale.y,
    burstCount: bursts.filter(({mesh}) => mesh.visible).length, coinSpin: sprites[0]?.token.rotation.z, coinYaw: sprites[0]?.pivot.rotation.y});
}

async function boot() {
  try {
    renderer = new THREE.WebGLRenderer({alpha: true, antialias: true, powerPreference: 'high-performance'});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.domElement.setAttribute('aria-label', '조작 가능한 두부의 나선 타워');
    viewport.appendChild(renderer.domElement);
    renderer.domElement.addEventListener('webglcontextlost', (event) => { event.preventDefault(); loadError(new Error('그래픽 화면 연결이 끊겼어요.')); });
    const loader = new GLTFLoader();
    const entries = await Promise.all(assetKeys.map(async (name) => {
      const gltf = await loader.loadAsync(`./assets/hi3d-${name}.glb`);
      assetStats[name] = {triangles: surfaceStats(gltf).triangles, clips: gltf.animations.map((clip) => clip.name)};
      return [name, gltf];
    }));
    buildWorld(Object.fromEntries(entries));
    new ResizeObserver(() => {
      if (!loaded || hidden) return;
      if (frameId) resize();
      else render(0);
    }).observe(viewport);
    introAction();
    loaded = true;
    el('start').disabled = false;
    el('start').firstElementChild.textContent = '타워 내려가기';
    setStage('ready');
    if (!hidden) render(0);
  } catch (error) { loadError(error); }
}

function loadError(error) {
  loaded = false;
  if (frameId) cancelAnimationFrame(frameId);
  frameId = 0;
  console.error(error);
  setStage('error');
  el('load-error').textContent = '게임을 불러오지 못했어요. 새로고침한 뒤에도 문제가 계속되면 WebGL과 게임 폴더를 확인해 주세요.';
  el('load-error').hidden = false;
  el('start').disabled = false;
  el('start').firstElementChild.textContent = '다시 불러오기';
}

boot();
