import * as THREE from 'three';

export interface Hero {
  /** 0 at the top of the page, 1 once the hero has scrolled away. */
  setScroll(progress: number): void;
}

const LINES = [
  'BUY A COFFEE ........ -₹100.00',
  '+10 POINTS',
  'REFUND A COFFEE ..... +₹100.00',
  'BUY A COFFEE ........ -₹100.00',
  '+10 POINTS',
  'REFUND A COFFEE ..... +₹100.00',
  'REDEEM 100 POINTS ... +₹10.00',
  '*** NET +₹10.00 ***',
  'REPEAT',
];

/** A paper receipt strip, drawn once onto a canvas and wrapped round the loop. */
function receiptTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4096;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff8ea';
  g.fillRect(0, 0, c.width, c.height);
  // Faint paper grain.
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = `rgba(80,60,30,${Math.random() * 0.05})`;
    g.fillRect(Math.random() * c.width, Math.random() * c.height, 2, 2);
  }
  g.strokeStyle = 'rgba(23,18,14,0.35)';
  g.setLineDash([10, 8]);
  g.lineWidth = 3;
  for (const y of [26, 230]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(c.width, y);
    g.stroke();
  }
  g.fillStyle = '#17120e';
  g.textBaseline = 'middle';
  let x = 40;
  for (let i = 0; x < c.width - 200; i++) {
    const text = LINES[i % LINES.length];
    const loud = text.startsWith('***') || text === 'REPEAT';
    g.font = `${loud ? 800 : 600} ${loud ? 86 : 70}px "Martian Mono Variable", ui-monospace, monospace`;
    g.fillStyle = loud ? '#ec3b24' : '#17120e';
    g.fillText(text, x, 128);
    x += g.measureText(text).width + 90;
    // A barcode now and then.
    if (i % 4 === 3) {
      g.fillStyle = '#17120e';
      for (let b = 0; b < 26; b++) {
        const w = 2 + ((b * 7) % 5) * 2;
        g.fillRect(x, 66, w, 124);
        x += w + 5;
      }
      x += 90;
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A lemniscate, lifted in depth so the strip passes over itself instead of through it. */
function loopPoint(t: number, out = new THREE.Vector3()): THREE.Vector3 {
  const s = Math.sin(t);
  const c = Math.cos(t);
  const d = 1 + s * s;
  return out.set((5 * c) / d, ((5 * s * c) / d) * 1.35, 1.1 * s);
}

function ribbon(segments: number, width: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const z = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    loopPoint(t, p);
    loopPoint(t + 0.001, q);
    tangent.subVectors(q, p).normalize();
    side.crossVectors(tangent, z).normalize();
    // A gentle twist makes it read as paper, not a tube.
    side.applyAxisAngle(tangent, 0.55 * Math.sin(t * 2));
    pos.push(p.x + side.x * width, p.y + side.y * width, p.z + side.z * width);
    pos.push(p.x - side.x * width, p.y - side.y * width, p.z - side.z * width);
    uv.push((i / segments) * 3, 1, (i / segments) * 3, 0);
    if (i < segments) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/** onCoin runs each time a coin passes the start of the loop. */
export function startHero(canvas: HTMLCanvasElement, onCoin: () => void, still: boolean): Hero {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    canvas.remove();
    return { setScroll() {} };
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 17);
  scene.add(new THREE.AmbientLight(0xffffff, 1.5));
  const key = new THREE.DirectionalLight(0xfff1d6, 1.9);
  key.position.set(4, 6, 9);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffc21a, 1.4);
  rim.position.set(-6, -3, -4);
  scene.add(rim);

  const group = new THREE.Group();
  scene.add(group);
  const tex = receiptTexture();
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const paper = new THREE.Mesh(ribbon(900, 0.62), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.78, metalness: 0 }));
  group.add(paper);

  // Gold coins riding the loop. Every lap of the lead coin is money out of the till.
  const COINS = 16;
  const coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.07, 40);
  coinGeo.rotateX(Math.PI / 2);
  const coins = new THREE.InstancedMesh(coinGeo, new THREE.MeshStandardMaterial({ color: 0xffc21a, metalness: 0.75, roughness: 0.28, emissive: 0x5a3a00, emissiveIntensity: 0.25 }), COINS);
  group.add(coins);
  const m = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const at = new THREE.Vector3();
  const lift = new THREE.Vector3();
  const euler = new THREE.Euler();

  let width = 0;
  let height = 0;
  /** How far right the loop sits, so it clears the headline on wide screens. */
  let shift = 0;
  const resize = () => {
    const r = canvas.parentElement!.getBoundingClientRect();
    if (r.width === width && r.height === height) return;
    width = r.width;
    height = r.height;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Keep the whole loop in view on narrow screens.
    camera.position.z = width < 700 ? 30 : width < 1100 ? 21 : 17;
    shift = width > 1100 ? 2.6 : 0;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas.parentElement!);
  resize();

  const pointer = { x: 0, y: 0 };
  addEventListener('pointermove', (e) => {
    pointer.x = e.clientX / innerWidth - 0.5;
    pointer.y = e.clientY / innerHeight - 0.5;
  });

  let scroll = 0;
  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(canvas);

  let lead = 0;
  let passed = 0;
  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (visible || still) {
      resize();
      const speed = still ? 0 : 0.42;
      tex.offset.x -= dt * speed * 0.5;
      lead += dt * speed;
      const count = Math.floor((lead / (Math.PI * 2)) * COINS);
      if (count > passed) {
        passed = count;
        onCoin();
      }
      for (let i = 0; i < COINS; i++) {
        const t = lead + (i / COINS) * Math.PI * 2;
        loopPoint(t, at);
        lift.set(0, 0, 0.18);
        euler.set(0.35, now / 600 + i, 0);
        quat.setFromEuler(euler);
        m.compose(at.add(lift), quat, scale);
        coins.setMatrixAt(i, m);
      }
      coins.instanceMatrix.needsUpdate = true;
      group.rotation.y += ((pointer.x * 0.55 - group.rotation.y) * dt * 3) as number;
      group.rotation.x += ((pointer.y * 0.4 + scroll * 0.9 - group.rotation.x) * dt * 3) as number;
      group.rotation.z = Math.sin(now / 3000) * 0.06 - scroll * 0.25;
      group.position.y = -scroll * 3;
      group.position.x = shift * (1 - scroll);
      const s = 1 + scroll * 0.35;
      group.scale.set(s, s, s);
      renderer.render(scene, camera);
    }
    if (!still) requestAnimationFrame(frame);
  };
  document.fonts.ready.then(() => {
    // Redraw once the receipt font has loaded.
    const fresh = receiptTexture();
    tex.image = fresh.image;
    tex.needsUpdate = true;
    if (still) requestAnimationFrame(frame);
  });
  requestAnimationFrame(frame);

  return {
    setScroll(p) {
      scroll = p;
      if (still) requestAnimationFrame(frame);
    },
  };
}
