import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export interface PickleScene {
  render(progress: number, pointerX?: number, pointerY?: number): void;
  resize(width: number, height: number, pixelRatio: number): void;
  dispose(): void;
}

type SceneOptions = { compact: boolean; onRenderNeeded: () => void; logoUrl?: string };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number) => {
  const x = clamp((v - a) / (b - a));
  return x * x * (3 - 2 * x);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const palette = { teal: '#1B4D2E', cream: '#F7F5E9', yellow: '#D9C9A7', leaf: '#6B8F5B', chilli: '#B36B3C' };

/** A small, deterministic three-dimensional kitchen illustration. The caller
 * supplies scroll progress, schedules frames and handles motion preferences.
 * There are no timers, physics loops, remote models or third-party requests. */
export function createPickleScene(canvas: HTMLCanvasElement, options: SceneOptions): PickleScene {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !options.compact, powerPreference: 'low-power' });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-3.5, 3.5, 4, -4, 0.1, 60);
  camera.position.set(3.8, 3.3, 8.4);
  camera.lookAt(0, 0.9, 0);
  const world = new THREE.Group();
  scene.add(world);
  let disposed = false;
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const geometry = <T extends THREE.BufferGeometry>(g: T): T => { geometries.add(g); return g; };
  const material = <T extends THREE.Material>(m: T): T => { materials.add(m); return m; };
  const matte = (color: string, roughness = 0.58) => material(new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 }));
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const object = new THREE.Mesh(g, m);
    object.position.set(x, y, z);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  };
  const sphere = geometry(new THREE.SphereGeometry(1, 16, 12));
  const cube = geometry(new RoundedBoxGeometry(1, 1, 1, 2, 0.13));
  const yellow = matte(palette.yellow, 0.36);
  const orange = matte('#ee7f20', 0.5);
  const carrotCut = matte('#ffa138');
  const pith = matte('#fff4c5');
  const lemonFlesh = matte('#f7c82c', 0.35);
  const lemonLight = matte('#ffda49', 0.4);
  const green = matte(palette.leaf);
  const darkGreen = matte('#36702b');
  const mango = matte('#ffd25b', 0.4);
  const spice = matte('#6f3823');
  const seed = matte('#fff6db');
  const white = matte('#fffbe9');
  scene.add(new THREE.HemisphereLight(0xfff7e8, 0x688163, 1.8));
  const key = new THREE.DirectionalLight(0xfff7e7, 2.2);
  key.position.set(-2.5, 12, 4.8);
  key.castShadow = true;
  key.shadow.mapSize.set(options.compact ? 512 : 1024, options.compact ? 512 : 1024);
  key.shadow.camera.left = -5; key.shadow.camera.right = 5;
  key.shadow.camera.top = 7; key.shadow.camera.bottom = -5;
  key.shadow.camera.near = 0.1; key.shadow.camera.far = 25;
  key.shadow.normalBias = 0.04;
  key.shadow.bias = -0.0001;
  key.shadow.radius = 6;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffdf8c, 1.2);
  rim.position.set(3, 3, -4);
  scene.add(rim);
  const fillLight = new THREE.DirectionalLight(0xffffff, 0.5);
  fillLight.position.set(2, 0, 6);
  scene.add(fillLight);
  const ground = mesh(geometry(new THREE.PlaneGeometry(22, 22)), material(new THREE.ShadowMaterial({ color: '#3f4e30', opacity: 0.1 })), scene, 0, -2.2, 0);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;

  // A glazed, softly shouldered jar. A light transparent outer surface and
  // separate fill make the opening and the pieces inside read as actual volume.
  const jar = new THREE.Group();
  world.add(jar);
  const profile = [
    [0, -2.12], [.75, -2.12], [.97, -2.08], [1.09, -1.98], [1.13, -1.82],
    [1.13, -.15], [1.12, .15], [1.05, .37], [.94, .53], [.91, .66], [.91, .79],
    [.86, .82], [.82, .78], [.83, .65], [.86, .51], [1.01, .31], [1.05, .12],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const glassMat = material(new THREE.MeshPhysicalMaterial({ color: '#edf2dc', transparent: true, opacity: .12, roughness: .12, metalness: .03, clearcoat: 1, clearcoatRoughness: .12, side: THREE.DoubleSide, depthWrite: false }));
  const glass = mesh(geometry(new THREE.LatheGeometry(profile, options.compact ? 40 : 56)), glassMat, jar);
  glass.castShadow = false;
  glass.renderOrder = 5;
  const rimMat = material(new THREE.MeshStandardMaterial({ color: '#d8e8bd', transparent: true, opacity: .72, roughness: .25, depthWrite: false }));
  const lip = mesh(geometry(new THREE.TorusGeometry(.87, .055, 10, 52)), rimMat, jar, 0, .79, 0);
  lip.rotation.x = Math.PI / 2;
  lip.renderOrder = 6;
  const base = mesh(geometry(new THREE.TorusGeometry(1.01, .075, 10, 48)), rimMat, jar, 0, -2.02, 0);
  base.rotation.x = Math.PI / 2;
  base.castShadow = false;
  const threadMat = material(new THREE.MeshStandardMaterial({ color: '#c5d8aa', transparent: true, opacity: .44, roughness: .28, depthWrite: false }));
  for (const y of [.59, .68]) {
    const ring = mesh(geometry(new THREE.TorusGeometry(.914, .025, 6, 48)), threadMat, jar, 0, y, 0);
    ring.rotation.x = Math.PI / 2;
  }
  const brineMat = material(new THREE.MeshStandardMaterial({ color: '#ae4e16', transparent: true, opacity: .66, roughness: .3, metalness: .04, depthWrite: false }));
  const brine = mesh(geometry(new THREE.CylinderGeometry(1.025, 1.025, 1, 40)), brineMat, jar);
  brine.castShadow = false;
  brine.renderOrder = 3;
  const brineTop = mesh(geometry(new THREE.CircleGeometry(1.025, 40)), material(new THREE.MeshStandardMaterial({ color: '#bf621c', transparent: true, opacity: .52, roughness: .27, side: THREE.DoubleSide, depthWrite: false })), jar);
  brineTop.rotation.x = -Math.PI / 2;
  brineTop.renderOrder = 4;
  brineTop.castShadow = false;
  // Glass highlights are narrow, curved meshes, not a screen-space shine.
  const shineMat = material(new THREE.MeshBasicMaterial({ color: '#fffef2', transparent: true, opacity: .28, depthWrite: false, side: THREE.DoubleSide }));
  for (const [start, length] of [[-.86, .07], [.92, .035]]) {
    const shine = mesh(geometry(new THREE.CylinderGeometry(1.137, 1.137, 1.9, 8, 1, true, start, length)), shineMat, jar, 0, -.75, 0);
    shine.renderOrder = 8;
    shine.castShadow = false;
  }

  // Cream paper label with the real, locally stored ELAM wordmark. The fallback
  // text is drawn synchronously, so the label never waits on a font or image.
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 1024; labelCanvas.height = 660;
  const labelContext = labelCanvas.getContext('2d');
  if (!labelContext) { renderer.dispose(); throw new Error('Canvas label unavailable'); }
  const labelTexture = new THREE.CanvasTexture(labelCanvas);
  textures.add(labelTexture);
  labelTexture.colorSpace = THREE.SRGBColorSpace;
  labelTexture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  function drawLabel(logo?: HTMLImageElement, paper?: HTMLImageElement) {
    const c = labelContext!;
    c.fillStyle = palette.cream; c.fillRect(0, 0, 1024, 660);
    if (paper) c.drawImage(paper, 0, 0, 1024, 660);
    c.fillStyle = palette.yellow; c.fillRect(0, 0, 1024, 26); c.fillRect(0, 634, 1024, 26);
    c.fillStyle = palette.teal;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '700 24px sans-serif'; c.fillText('FROM OUR FAMILY KITCHEN', 512, 84);
    if (logo) {
      const w = 570, h = w * (logo.naturalHeight / logo.naturalWidth);
      c.drawImage(logo, 512 - w / 2, 245 - h / 2, w, h);
    } else { c.font = '900 150px sans-serif'; c.fillText('ELAM', 512, 245); }
    c.font = '700 44px sans-serif'; c.fillText('A LITTLE JAR OF JOY', 512, 397);
    c.fillStyle = palette.leaf;
    c.font = '500 25px sans-serif'; c.fillText('CHOPPED. SPICED. LOVED.', 512, 468);
    c.fillStyle = palette.teal; c.globalAlpha = .65;
    c.font = '400 22px sans-serif'; c.fillText('from Jannath Food Products', 512, 565);
    c.globalAlpha = 1;
    labelTexture.needsUpdate = true;
  }
  drawLabel();
  const labelMaterial = material(new THREE.MeshStandardMaterial({ map: labelTexture, roughness: .88, side: THREE.DoubleSide }));
  const labelAngle = 2.05;
  const label = mesh(geometry(new THREE.CylinderGeometry(1.145, 1.145, 1.38, 48, 1, true, .425 - labelAngle / 2, labelAngle)), labelMaterial, jar, 0, -.8, 0);
  label.castShadow = false;
  label.renderOrder = 10;
  const logoImage = new Image();
  const paperImage = new Image();
  const loaded = (image: HTMLImageElement) => image.complete && image.naturalWidth > 0 ? image : undefined;
  const repaintLabel = () => {
    if (disposed) return;
    drawLabel(loaded(logoImage), loaded(paperImage));
    options.onRenderNeeded();
  };
  logoImage.onload = repaintLabel;
  paperImage.onload = repaintLabel;
  // Fall back to the synchronous cream label if either local asset fails.
  logoImage.src = options.logoUrl || '/brand/elam-heritage-logo.png';
  paperImage.src = '/brand/elam-paper.webp';

  const lid = new THREE.Group();
  world.add(lid);
  const lidShell = mesh(geometry(new THREE.CylinderGeometry(1.01, 1.01, .32, 56, 1)), yellow, lid);
  const lidTop = mesh(geometry(new THREE.CylinderGeometry(.965, .985, .08, 56)), matte('#D9C9A7', .3), lid, 0, .18, 0);
  const lidRing = mesh(geometry(new THREE.TorusGeometry(.97, .035, 8, 56)), yellow, lid, 0, -.14, 0);
  lidRing.rotation.x = Math.PI / 2;
  for (let i = 0; i < 40; i++) {
    const a = i / 40 * Math.PI * 2;
    const grip = mesh(cube, yellow, lid, Math.sin(a) * 1.006, -.01, Math.cos(a) * 1.006);
    grip.scale.set(.035, .23, .025);
    grip.rotation.y = a;
  }
  const seal = mesh(geometry(new THREE.CircleGeometry(.54, 40)), matte('#fff0be'), lid, 0, .225, 0);
  seal.rotation.x = -Math.PI / 2;
  seal.castShadow = false;
  const sealPod = mesh(sphere, green, lid, 0, .252, 0);
  sealPod.scale.set(.3, .012, .18);
  sealPod.rotation.y = -.5;
  void lidShell; void lidTop;

  function carrot() {
    const g = new THREE.Group();
    mesh(geometry(new THREE.CylinderGeometry(.33, .35, .19, 24)), orange, g);
    mesh(geometry(new THREE.CylinderGeometry(.285, .285, .195, 24)), carrotCut, g);
    mesh(geometry(new THREE.CylinderGeometry(.12, .12, .2, 20)), orange, g);
    const thin = mesh(geometry(new THREE.TorusGeometry(.215, .009, 4, 24)), orange, g, 0, .101, 0);
    thin.rotation.x = Math.PI / 2;
    return g;
  }
  function lemon() {
    const g = new THREE.Group();
    mesh(geometry(new THREE.CylinderGeometry(.44, .44, .15, 32)), yellow, g);
    mesh(geometry(new THREE.CylinderGeometry(.398, .398, .158, 32)), pith, g);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2 + .045;
      const b = (i + 1) / 8 * Math.PI * 2 - .045;
      const shape = new THREE.Shape();
      shape.moveTo(Math.cos(a) * .045, Math.sin(a) * .045);
      shape.lineTo(Math.cos(a) * .347, Math.sin(a) * .347);
      shape.absarc(0, 0, .347, a, b, false);
      shape.lineTo(Math.cos(b) * .045, Math.sin(b) * .045);
      shape.closePath();
      const segment = mesh(geometry(new THREE.ExtrudeGeometry(shape, { depth: .012, bevelEnabled: true, bevelSegments: 1, steps: 1, bevelSize: .008, bevelThickness: .006, curveSegments: 5 })), i % 2 ? lemonFlesh : lemonLight, g, 0, .084, 0);
      segment.rotation.x = -Math.PI / 2;
    }
    for (const a of [.7, 3.8]) {
      const pit = mesh(sphere, seed, g, Math.cos(a) * .18, .105, Math.sin(a) * .18);
      pit.scale.set(.018, .009, .04);
      pit.rotation.y = -a;
    }
    return g;
  }
  function mangoChunk() {
    const g = new THREE.Group();
    const flesh = mesh(cube, mango, g);
    flesh.scale.set(.48, .34, .38);
    const peel = mesh(cube, green, g, 0, -.165, 0);
    peel.scale.set(.49, .055, .39);
    return g;
  }
  function curryLeaf() {
    const g = new THREE.Group();
    const leafMesh = mesh(sphere, green, g);
    leafMesh.scale.set(.14, .035, .43);
    const vein = mesh(geometry(new THREE.CylinderGeometry(.008, .008, .75, 5)), darkGreen, g, 0, .035, 0);
    vein.rotation.x = Math.PI / 2;
    return g;
  }
  type Ingredient = { group: THREE.Group; start: THREE.Vector3; end: THREE.Vector3; rotation: THREE.Vector3; delay: number; spin: number };
  const ingredients: Ingredient[] = [];
  const types = [lemon, mangoChunk, carrot, curryLeaf, mangoChunk, carrot, lemon, curryLeaf, mangoChunk, carrot, curryLeaf, lemon, mangoChunk, carrot];
  const starts = [
    [-1.65, 2.7, .25], [1.65, 2.2, .2], [.6, 3.65, -.2], [-1.5, 4.1, -.4],
    [-.7, 3.5, .6], [1.9, 3.8, -.35], [.1, 4.5, -.55], [1.65, 4.8, .15],
    [-2.0, 1.55, -.2], [-.15, 2.65, .6], [-2.2, 3.2, .1], [2.1, 1.2, -.45],
    [.7, 2.5, -.55], [1.2, 4.6, -.7],
  ];
  types.forEach((make, i) => {
    const group = make();
    world.add(group);
    const a = i * 2.399;
    ingredients.push({
      group,
      start: new THREE.Vector3(...starts[i] as [number, number, number]),
      end: new THREE.Vector3(Math.sin(a) * .43, -1.62 + i * .135, Math.cos(a) * .43),
      rotation: new THREE.Vector3(.45 + i * .51, i * .7, -.4 + i * .2),
      delay: .11 + (i % 7) * .026,
      spin: i % 2 ? 1 : -1,
    });
  });
  // A small base layer keeps the jar appetising at the start and visually rich
  // in the uncovered shoulder at the end, without hundreds of separate objects.
  const settled = new THREE.Group();
  jar.add(settled);
  for (let i = 0; i < 18; i++) {
    const a = i * 2.399;
    const item = i % 3 ? mangoChunk() : carrot();
    const radius = .22 + (i % 3) * .2;
    item.position.set(Math.sin(a) * radius, -1.72 + Math.floor(i / 6) * .3, Math.cos(a) * radius);
    item.rotation.set(i * .7, i * .5, i * .23);
    item.scale.setScalar(.8);
    settled.add(item);
  }
  const seeds: { mesh: THREE.Mesh; start: THREE.Vector3; end: THREE.Vector3; delay: number }[] = [];
  for (let i = 0; i < 24; i++) {
    const a = i * 2.399;
    const pepper = mesh(sphere, i % 3 === 0 ? seed : spice, world);
    pepper.scale.setScalar(i % 3 === 0 ? .035 : .04);
    seeds.push({ mesh: pepper, start: new THREE.Vector3(Math.sin(a) * 1.5, 2 + (i % 6) * .35, Math.cos(a) * .9), end: new THREE.Vector3(Math.sin(a) * .65, -.05 + (i % 5) * .035, Math.cos(a) * .65), delay: .28 + (i % 8) * .025 });
  }
  const squash = new THREE.Group();
  // This tiny chilli-coloured ring catches the light as the last pieces land.
  const ripple = mesh(geometry(new THREE.TorusGeometry(.47, .015, 6, 40)), material(new THREE.MeshBasicMaterial({ color: '#f9bd54', transparent: true, opacity: 0, depthWrite: false })), squash);
  ripple.rotation.x = Math.PI / 2;
  jar.add(squash);

  function render(progress: number, pointerX = 0, pointerY = 0) {
    if (disposed) return;
    const p = clamp(progress);
    const finish = smooth(.92, 1, p);
    world.rotation.y = -.04 + Math.sin(p * Math.PI) * .09 + Math.max(-1, Math.min(1, pointerX)) * .055;
    world.rotation.z = finish * -.025;
    // Hold the wide, slightly higher composition while the lid is floating.
    // Reframe only after it has begun descending (.77), so the camera never
    // zooms past the lid. The final jar framing stays exactly the same.
    const cameraSettle = smooth(.83, 1, p);
    const cameraShift = -1.3 * cameraSettle;
    camera.position.y = 3.3 + cameraShift + Math.max(-1, Math.min(1, pointerY)) * .1;
    camera.lookAt(0, .9 + cameraShift, 0);
    camera.zoom = 1 + cameraSettle * .24;
    camera.updateProjectionMatrix();
    const liquidLevel = mix(-1.08, .31, smooth(.16, .78, p));
    brine.scale.y = liquidLevel + 1.97;
    brine.position.y = (liquidLevel - 1.97) / 2;
    brineTop.position.y = liquidLevel + .005;
    for (let i = 0; i < ingredients.length; i++) {
      const item = ingredients[i];
      const t = smooth(item.delay, .61 + item.delay * .48, p);
      // Finish the horizontal move above the rim; only then descend inside it.
      const gather = smooth(0, .48, t);
      const sink = smooth(.42, 1, t);
      const y = t < .42 ? mix(item.start.y, 1.32, smooth(0, .42, t)) : mix(1.32, item.end.y, sink);
      item.group.position.set(mix(item.start.x, item.end.x * .65, gather), y, mix(item.start.z, item.end.z * .65, gather));
      item.group.rotation.set(item.rotation.x + t * Math.PI * 1.75 * item.spin, item.rotation.y + t * Math.PI * 1.35, item.rotation.z + t * Math.PI * .8 * item.spin);
      const settle = Math.sin(clamp((t - .88) / .12) * Math.PI) * .07;
      item.group.position.y += settle;
    }
    for (const item of seeds) {
      const t = smooth(item.delay, .72, p);
      const gather = smooth(0, .42, t);
      item.mesh.position.set(mix(item.start.x, item.end.x, gather), mix(item.start.y, item.end.y, t * t), mix(item.start.z, item.end.z, gather));
    }
    const close = smooth(.77, .95, p);
    lid.position.set(mix(-1.25, 0, close), mix(3.75, 1.01, close), mix(-.85, 0, close));
    lid.rotation.set(mix(.4, 0, close), mix(-.6, .4, close), mix(-.35, 0, close));
    const rippleAmount = Math.sin(smooth(.59, .78, p) * Math.PI);
    (ripple.material as THREE.MeshBasicMaterial).opacity = rippleAmount * .65;
    ripple.scale.setScalar(1 + rippleAmount * .65);
    squash.position.y = liquidLevel + .02;
    renderer.render(scene, camera);
  }
  function resize(width: number, height: number, pixelRatio: number) {
    if (disposed || width <= 0 || height <= 0) return;
    renderer.setPixelRatio(Math.max(1, Math.min(options.compact ? 1.5 : 2, pixelRatio || 1)));
    renderer.setSize(width, height, false);
    // Keep the opening composition (including the floating lid) in view. The
    // minimum width prevents clipping in very narrow, tall phone containers.
    const aspect = width / height;
    const viewHeight = Math.max(8.9, 5.65 / aspect);
    camera.left = -viewHeight * aspect / 2;
    camera.right = viewHeight * aspect / 2;
    camera.top = viewHeight / 2;
    camera.bottom = -viewHeight / 2;
    camera.updateProjectionMatrix();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    logoImage.onload = null; logoImage.onerror = null;
    logoImage.removeAttribute('src');
    paperImage.onload = null; paperImage.removeAttribute('src');
    geometries.forEach(g => g.dispose());
    materials.forEach(m => m.dispose());
    textures.forEach(t => t.dispose());
    key.shadow.map?.dispose();
    renderer.renderLists.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    scene.clear();
    labelCanvas.width = labelCanvas.height = 0;
  }
  return { render, resize, dispose };
}
