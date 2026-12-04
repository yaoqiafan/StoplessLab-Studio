import * as THREE from 'three';
import { createTracker, hdr, type ActiveModelRig, type RigBuildContext, type RigFrame } from './shared';

/** 伪随机（固定种子，保证每次构建的脉冲分布一致） */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildPrismRig(ctx: RigBuildContext): ActiveModelRig {
  const tr = createTracker();
  const group = new THREE.Group();
  const rand = mulberry32(20261203);

  // ---- 1. 双层嵌套切割棱镜 ----
  const prismGeo = tr.geo(new THREE.OctahedronGeometry(1.08, 0));
  prismGeo.scale(1, 1.32, 1);

  const prismMat = tr.mat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.02,
      transmission: 1,
      thickness: 2.4,
      ior: 1.82,
      dispersion: 6.5,
      iridescence: 0.6,
      flatShading: true,
      specularIntensity: 0.7,
      attenuationColor: new THREE.Color('#bae6fd'),
      attenuationDistance: 4,
      envMapIntensity: 0.85,
    }),
  );
  const outer = new THREE.Mesh(prismGeo, prismMat);
  const prismEdgesGeo = tr.geo(new THREE.EdgesGeometry(prismGeo));
  // 棱边光纤：HDR 冰白，越过 Bloom 阈值形成锋利发光折边
  outer.add(new THREE.LineSegments(prismEdgesGeo, tr.mat(new THREE.LineBasicMaterial({ color: hdr('#e0f2fe', 2.2) }))));
  group.add(outer);

  // 内层黑曜石棱镜：不透明，会出现在外层棱镜的透射采样中形成“镜中镜”
  const inner = new THREE.Mesh(
    prismGeo,
    tr.mat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#1e1b4b'),
        metalness: 0.25,
        roughness: 0.08,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
        emissive: new THREE.Color('#3730a3'),
        emissiveIntensity: 0.55,
        flatShading: true,
        envMapIntensity: 1.5,
      }),
    ),
  );
  inner.scale.setScalar(0.52);
  inner.add(new THREE.LineSegments(prismEdgesGeo, tr.mat(new THREE.LineBasicMaterial({ color: hdr('#5eead4', 1.6) }))));
  group.add(inner);

  // ---- 2. 动态信号脉冲神经测地线壳 ----
  const latticeBase = tr.geo(new THREE.IcosahedronGeometry(1.78, 1));
  const latticeGeo = tr.geo(new THREE.EdgesGeometry(latticeBase));
  const edgeVertCount = latticeGeo.attributes.position.count;
  const aT = new Float32Array(edgeVertCount);
  const aSeed = new Float32Array(edgeVertCount);
  for (let i = 0; i < edgeVertCount; i += 2) {
    const s = rand();
    aT[i] = 0;
    aT[i + 1] = 1;
    aSeed[i] = s;
    aSeed[i + 1] = s;
  }
  latticeGeo.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
  latticeGeo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));

  const pulseUniforms = { uTime: { value: 0 } };
  const latticeMat = tr.mat(
    new THREE.ShaderMaterial({
      uniforms: pulseUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aT;
        attribute float aSeed;
        varying float vT;
        varying float vSeed;
        varying float vFront;
        void main() {
          vT = aT;
          vSeed = aSeed;
          vec3 nView = normalize(normalMatrix * position);
          vFront = smoothstep(-0.9, 0.8, nView.z);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying float vT;
        varying float vSeed;
        varying float vFront;
        void main() {
          float isLive = step(0.32, vSeed);
          float speed = 0.35 + vSeed * 0.6;
          float head = fract(uTime * speed + vSeed * 13.7);
          float tt = vSeed > 0.66 ? 1.0 - vT : vT;
          float d = head - tt;
          float pulse = isLive * (d >= 0.0 ? exp(-d * 9.0) : exp(d * 60.0));
          vec3 col = vec3(0.13, 0.55, 0.95) * 0.22 + vec3(0.75, 0.95, 1.0) * pulse * 3.2;
          gl_FragColor = vec4(col * mix(0.3, 1.0, vFront), 1.0);
        }
      `,
    }),
  );
  const lattice = new THREE.Group();
  lattice.add(new THREE.LineSegments(latticeGeo, latticeMat));

  // 神经节点：去重顶点 + 呼吸辉光
  const basePos = latticeBase.attributes.position as THREE.BufferAttribute;
  const seen = new Set<string>();
  const nodePos: number[] = [];
  const nodeSeed: number[] = [];
  for (let i = 0; i < basePos.count; i++) {
    const x = basePos.getX(i);
    const y = basePos.getY(i);
    const z = basePos.getZ(i);
    const key = `${x.toFixed(3)}_${y.toFixed(3)}_${z.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    nodePos.push(x, y, z);
    nodeSeed.push(rand());
  }
  const nodeGeo = tr.geo(new THREE.BufferGeometry());
  nodeGeo.setAttribute('position', new THREE.Float32BufferAttribute(nodePos, 3));
  nodeGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(nodeSeed, 1));
  const nodeUniforms = {
    uTime: pulseUniforms.uTime,
    uPixelRatio: { value: 1 },
    uSize: { value: ctx.isMobile ? 44 : 60 },
  };
  const nodeMat = tr.mat(
    new THREE.ShaderMaterial({
      uniforms: nodeUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uSize;
        varying float vGlow;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float breath = 0.5 + 0.5 * sin(uTime * (1.4 + aSeed * 1.6) + aSeed * 40.0);
          vec3 nView = normalize(normalMatrix * position);
          vGlow = breath * mix(0.35, 1.0, smoothstep(-0.9, 0.8, nView.z));
          gl_Position = projectionMatrix * mv;
          gl_PointSize = uSize * uPixelRatio * (0.7 + 0.5 * breath) / -mv.z;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vGlow;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(p, p);
          if (r2 > 1.0) discard;
          float core = exp(-r2 * 10.0);
          float halo = exp(-r2 * 3.0) * 0.3;
          gl_FragColor = vec4(vec3(0.8, 0.95, 1.0) * (core * 2.8 * vGlow + halo * (0.4 + vGlow)), 1.0);
        }
      `,
    }),
  );
  lattice.add(new THREE.Points(nodeGeo, nodeMat));
  group.add(lattice);

  // ---- 3. 悬浮精雕六棱晶簇碎片 ----
  const shardGeo = tr.geo(
    new THREE.LatheGeometry(
      [new THREE.Vector2(0, -0.34), new THREE.Vector2(0.075, -0.21), new THREE.Vector2(0.075, 0.21), new THREE.Vector2(0, 0.36)],
      6,
    ),
  );
  const shardEdgeGeo = tr.geo(new THREE.EdgesGeometry(shardGeo, 15));
  const shardEdgeMat = tr.mat(new THREE.LineBasicMaterial({ color: hdr('#bae6fd', 1.35) }));
  const shardSpecs = Array.from({ length: ctx.isMobile ? 6 : 8 }, (_, i) => ({
    r: 2.15 + rand() * 0.35,
    speed: (rand() > 0.5 ? 1 : -1) * (0.22 + rand() * 0.22),
    phase: (i / 8) * Math.PI * 2 + rand() * 0.4,
    y: (rand() - 0.5) * 1.9,
    s: 0.7 + rand() * 0.6,
    spin: 0.4 + rand() * 0.8,
    tilt: (rand() - 0.5) * 1.2,
  }));
  const shards = shardSpecs.map((sp) => {
    const m = new THREE.Mesh(shardGeo, prismMat);
    m.scale.setScalar(sp.s);
    m.add(new THREE.LineSegments(shardEdgeGeo, shardEdgeMat));
    group.add(m);
    return m;
  });

  const pose = (t: number) => {
    outer.rotation.set(Math.sin(t * 0.55) * 0.22, t * 0.3, 0);
    inner.rotation.set(t * 0.2, -t * 0.55, Math.sin(t * 0.4) * 0.3);
    lattice.rotation.set(0, -t * 0.12, Math.sin(t * 0.3) * 0.18);
    shards.forEach((sh, i) => {
      const sp = shardSpecs[i];
      const a = t * sp.speed + sp.phase;
      sh.position.set(Math.cos(a) * sp.r, sp.y + Math.sin(t * 0.9 + i) * 0.16, Math.sin(a) * sp.r * 0.55);
      sh.rotation.set(sp.tilt, t * sp.spin + i, sp.tilt * 0.5 + Math.sin(t * 0.5 + i) * 0.3);
    });
  };
  pose(0);

  const update = (frame: RigFrame) => {
    nodeUniforms.uPixelRatio.value = frame.pixelRatio;
    if (!frame.reducedMotion) {
      pulseUniforms.uTime.value = frame.t;
      pose(frame.t);
    }
  };

  return { group, update, dispose: tr.dispose, bloom: { strength: 0.38, radius: 0.45 } };
}
