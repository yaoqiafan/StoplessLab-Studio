import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createTracker, hdr, type ActiveModelRig, type RigBuildContext, type RigFrame } from './shared';

interface RingSpec {
  R: number; // 平均半径
  W: number; // 径向半宽
  H: number; // 轴向半高
}

/**
 * 用逐段独立 LatheGeometry 旋转复合机械截面：
 * 每一段截面线拥有独立法线 → 切面之间棱线锐利，而沿圆周方向保持绝对平滑。
 * 截面按逆时针（r 向右、h 向上）排列以保证法线朝外。
 */
function buildRingGeometries(spec: RingSpec, radialSegments: number) {
  const { R, W, H } = spec;
  const ri = R - W;
  const ro = R + W;
  const c = Math.min(W, H) * 0.32; // 45° 倒角
  const d = W * 0.24; // 刻度槽深
  const g = H * 0.3; // 刻度槽半高
  const s = W * 0.5; // 阶梯内沿宽
  const st = H * 0.32; // 阶梯下沉
  const P = (r: number, h: number) => new THREE.Vector2(r, h);

  const pts = [
    P(ri + c, -H),
    P(ro - c, -H),
    P(ro, -H + c),
    P(ro, -g),
    P(ro - d, -g * 0.55),
    P(ro - d, g * 0.55),
    P(ro, g),
    P(ro, H - c),
    P(ro - c, H),
    P(ri + s, H),
    P(ri + s - c * 0.4, H - st),
    P(ri + c * 0.5, H - st),
    P(ri, H - st - c * 0.5),
    P(ri, -H + c),
  ];
  // 截面段索引 i 表示 pts[i] -> pts[i+1]；以下几段做成拉丝钛金属嵌边
  const metalSegments = new Set([4, 9, 10, 11]);

  const glassParts: THREE.BufferGeometry[] = [];
  const metalParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const part = new THREE.LatheGeometry([a, b], radialSegments);
    (metalSegments.has(i) ? metalParts : glassParts).push(part);
  }
  const glass = mergeGeometries(glassParts) ?? new THREE.BufferGeometry();
  const metal = mergeGeometries(metalParts) ?? new THREE.BufferGeometry();
  glassParts.forEach((p) => p.dispose());
  metalParts.forEach((p) => p.dispose());
  // 旋转使圆环轴线朝向相机（Z 轴），顶面位于 +Z
  glass.rotateX(Math.PI / 2);
  metal.rotateX(Math.PI / 2);
  return { glass, metal, faceInner: ri + s, faceOuter: ro - c, bottomInner: ri + c };
}

/** 激光蚀刻刻度贴图：u = 圆周角度，v = 径向（0 内沿 → 1 外沿） */
function createDialTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 2048;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    // 画布 y=0 对应外沿（纹理 v=1）
    for (let deg = 0; deg < 360; deg += 2) {
      const x = (deg / 360) * w;
      const major = deg % 10 === 0;
      const cardinal = deg % 90 === 0;
      ctx.globalAlpha = cardinal ? 1 : major ? 0.9 : 0.42;
      ctx.lineWidth = cardinal ? 3.2 : major ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x, cardinal ? 74 : major ? 54 : 30);
      ctx.stroke();
    }
    // 45° 点状指示灯
    for (let deg = 45; deg < 360; deg += 90) {
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc((deg / 360) * w, 90, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // 方位数字
    ctx.globalAlpha = 0.85;
    ctx.font = '600 30px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const deg of [0, 90, 180, 270]) {
      ctx.fillText(`${String(deg).padStart(2, '0')}°`, (deg / 360) * w + 10, 98);
    }
    // 外沿细线
    ctx.globalAlpha = 0.6;
    ctx.fillRect(0, 0, w, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

/** 带极坐标 UV 的平面环带（u 沿圆周，v 沿半径） */
function createPolarAnnulus(inner: number, outer: number, segments: number): THREE.RingGeometry {
  const geo = new THREE.RingGeometry(inner, outer, segments, 1);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const cols = segments + 1;
  for (let k = 0; k < uv.count; k++) {
    uv.setXY(k, (k % cols) / segments, Math.floor(k / cols));
  }
  uv.needsUpdate = true;
  return geo;
}

export function buildGyroscopeRig(ctx: RigBuildContext, maxAnisotropy: number): ActiveModelRig {
  const tr = createTracker();
  const group = new THREE.Group();
  const radialSegments = ctx.isMobile ? 128 : 220;

  const crystalMat = tr.mat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#dbe4f3'),
      metalness: 0,
      roughness: 0.05,
      transmission: 0.92,
      thickness: 1.1,
      ior: 1.56,
      dispersion: 3.5,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      specularIntensity: 1,
      attenuationColor: new THREE.Color('#7c8cc4'),
      attenuationDistance: 2.4,
      envMapIntensity: 1.7,
    }),
  );
  const titaniumMat = tr.mat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#9aa3b2'),
      metalness: 0.95,
      roughness: 0.22,
      anisotropy: 0.6,
      clearcoat: 0.3,
      clearcoatRoughness: 0.2,
      envMapIntensity: 1.4,
    }),
  );
  const dialTex = tr.tex(createDialTexture(maxAnisotropy));
  const dialMat = tr.mat(
    new THREE.MeshBasicMaterial({
      map: dialTex,
      color: hdr('#7dd3fc', 2.1),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const createRing = (spec: RingSpec) => {
    const holder = new THREE.Group();
    const { glass, metal, faceInner, faceOuter, bottomInner } = buildRingGeometries(spec, radialSegments);
    holder.add(new THREE.Mesh(tr.geo(glass), crystalMat), new THREE.Mesh(tr.geo(metal), titaniumMat));

    const topDial = tr.geo(createPolarAnnulus(faceInner + 0.004, faceOuter - 0.004, radialSegments));
    const top = new THREE.Mesh(topDial, dialMat);
    top.position.z = spec.H + 0.0015;
    const bottomDial = tr.geo(createPolarAnnulus(bottomInner + 0.004, faceOuter - 0.004, radialSegments));
    const bottom = new THREE.Mesh(bottomDial, dialMat);
    bottom.rotation.y = Math.PI;
    bottom.position.z = -spec.H - 0.0015;
    holder.add(top, bottom);
    return holder;
  };

  const outerSpec: RingSpec = { R: 1.92, W: 0.085, H: 0.13 };
  const midSpec: RingSpec = { R: 1.52, W: 0.07, H: 0.1 };
  const innerSpec: RingSpec = { R: 1.14, W: 0.05, H: 0.075 };

  // 万向节层级：外环 →(X 轴销钉)→ 中环 →(Y 轴销钉)→ 内环
  const outerHolder = new THREE.Group();
  const midPivot = new THREE.Group();
  const innerPivot = new THREE.Group();
  outerHolder.add(createRing(outerSpec), midPivot);
  midPivot.add(createRing(midSpec), innerPivot);
  innerPivot.add(createRing(innerSpec));
  group.add(outerHolder);

  // 联轴销钉：轴承座 + 销轴 + 微螺丝
  const shaftGeo = tr.geo(new THREE.CylinderGeometry(0.026, 0.026, 1, 20));
  const collarGeo = tr.geo(new THREE.CylinderGeometry(0.062, 0.062, 0.034, 32));
  const screwGeo = tr.geo(new THREE.CylinderGeometry(0.016, 0.016, 0.01, 12));
  screwGeo.rotateX(Math.PI / 2);

  /** 沿局部 axis（'x' | 'y'）在两环之间安装一对销钉 */
  const addPins = (parent: THREE.Object3D, axis: 'x' | 'y', outer: RingSpec, inner: RingSpec) => {
    const rStart = inner.R + inner.W;
    const rEnd = outer.R - outer.W;
    const len = rEnd - rStart + 0.06;
    const mid = (rStart + rEnd) / 2;
    for (const sign of [1, -1]) {
      const pin = new THREE.Group();
      const shaft = new THREE.Mesh(shaftGeo, titaniumMat);
      shaft.scale.y = len;
      shaft.position.y = mid;
      const collarOuter = new THREE.Mesh(collarGeo, titaniumMat);
      collarOuter.position.y = rEnd - 0.012;
      const collarInner = new THREE.Mesh(collarGeo, titaniumMat);
      collarInner.position.y = rStart + 0.012;
      pin.add(shaft, collarOuter, collarInner);
      // 外环正反面各两颗微螺丝
      for (const z of [outer.H + 0.005, -outer.H - 0.005]) {
        for (const off of [-0.045, 0.045]) {
          const screw = new THREE.Mesh(screwGeo, titaniumMat);
          screw.position.set(off, outer.R, z);
          pin.add(screw);
        }
      }
      if (axis === 'x') pin.rotation.z = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
      else if (sign < 0) pin.rotation.z = Math.PI;
      parent.add(pin);
    }
  };
  addPins(outerHolder, 'x', outerSpec, midSpec);
  addPins(midPivot, 'y', midSpec, innerSpec);

  // 中心双层切割钻石：明亮式切割（冠部 + 亭部）
  const gemGeo = tr.geo(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0, -0.78),
        new THREE.Vector2(0.6, -0.04),
        new THREE.Vector2(0.64, 0),
        new THREE.Vector2(0.64, 0.05),
        new THREE.Vector2(0.4, 0.3),
        new THREE.Vector2(0, 0.3),
      ],
      10,
    ),
  );
  const gemMat = tr.mat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0,
      transmission: 0.99,
      thickness: 1.6,
      ior: 2.15,
      dispersion: 7.5,
      iridescence: 1,
      iridescenceIOR: 1.5,
      flatShading: true,
      specularIntensity: 1,
      attenuationColor: new THREE.Color('#c7d2fe'),
      attenuationDistance: 3,
      envMapIntensity: 2,
    }),
  );
  const gem = new THREE.Mesh(gemGeo, gemMat);
  const gemEdges = new THREE.LineSegments(
    tr.geo(new THREE.EdgesGeometry(gemGeo, 20)),
    tr.mat(new THREE.LineBasicMaterial({ color: hdr('#93c5fd', 0.9) })),
  );
  gem.add(gemEdges);
  // 内层发光能量核（不透明，会被外层钻石真实折射）
  const coreMat = tr.mat(new THREE.MeshBasicMaterial({ color: hdr('#8b7cf6', 3.2) }));
  const core = new THREE.Mesh(tr.geo(new THREE.SphereGeometry(0.12, 32, 16)), coreMat);
  const gemHolder = new THREE.Group();
  gemHolder.rotation.x = 0.35;
  gemHolder.add(gem, core);
  group.add(gemHolder);

  const pose = (t: number) => {
    outerHolder.rotation.set(0.42 + Math.sin(t * 0.2) * 0.12, -0.35 + Math.sin(t * 0.13) * 0.2, t * 0.12);
    midPivot.rotation.x = 0.7 + t * 0.42;
    innerPivot.rotation.y = 0.5 + t * 0.63;
    gem.rotation.y = -t * 0.5;
    const pulse = 1 + Math.sin(t * 2.4) * 0.12;
    core.scale.setScalar(pulse);
  };
  pose(0);

  const update = (frame: RigFrame) => {
    if (!frame.reducedMotion) pose(frame.t);
  };

  return { group, update, dispose: tr.dispose };
}
