import * as THREE from 'three';
import { SIMPLEX_GLSL, createTracker, type ActiveModelRig, type RigBuildContext, type RigFrame } from './shared';

const BLOB_RADIUS = 1.42;

/**
 * 液态熔融水晶球：GPU 3D Simplex 域扭曲 FBM 位移 + 有限差分精确法线 + 鼠标引力波纹。
 * 采用 MeshPhysicalMaterial.onBeforeCompile 注入，完整保留内置 transmission / dispersion / iridescence。
 */
export function buildLiquidRig(ctx: RigBuildContext): ActiveModelRig {
  const tr = createTracker();
  const group = new THREE.Group();

  const uniforms = {
    uTime: { value: 0 },
    uMouseDir: { value: new THREE.Vector3(0, 0, 1) },
    uMouseAmt: { value: 0 },
  };

  const blobGeo = tr.geo(
    ctx.isMobile ? new THREE.SphereGeometry(BLOB_RADIUS, 64, 48) : new THREE.SphereGeometry(BLOB_RADIUS, 128, 96),
  );
  const blobMat = tr.mat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      metalness: 0,
      roughness: 0.02,
      transmission: 1,
      thickness: 2.6,
      ior: 1.46,
      dispersion: 4.5,
      iridescence: 1,
      iridescenceIOR: 1.32,
      iridescenceThicknessRange: [180, 680],
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      specularIntensity: 1,
      attenuationColor: new THREE.Color('#c7d2fe'),
      attenuationDistance: 5.5,
      envMapIntensity: 1.6,
    }),
  );

  const octaves = ctx.isMobile ? 2 : 3;
  blobMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${SIMPLEX_GLSL}
        uniform float uTime;
        uniform vec3 uMouseDir;
        uniform float uMouseAmt;

        // 单位方向 -> 液面半径：域扭曲 + 多倍频 FBM + 鼠标引力隆起与涟漪
        float lqRadius(vec3 d) {
          vec3 q = d * 0.82 + vec3(0.0, uTime * 0.14, uTime * 0.06);
          vec3 w = q * 0.55 + vec3(0.0, 0.0, uTime * 0.04);
          q += vec3(snoise(w + 3.1), snoise(w + 7.4), snoise(w + 1.7)) * 0.28;
          float n = snoise(q) * 0.55;
          n += snoise(q * 1.87 + 11.0) * 0.2;
          #if ${octaves} > 2
          n += snoise(q * 3.6 + 23.0) * 0.06;
          #endif
          float md = distance(d, uMouseDir);
          float bump = uMouseAmt * (0.12 * exp(-md * md * 7.0) + 0.025 * sin(md * 22.0 - uTime * 5.0) * exp(-md * md * 3.5));
          return ${BLOB_RADIUS.toFixed(2)} * (1.0 + n * 0.13 + bump);
        }
        vec3 lqSurface(vec3 d) { return d * lqRadius(d); }
        `,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        vec3 lqDir = normalize(position);
        vec3 lqTan = normalize(cross(lqDir, abs(lqDir.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
        vec3 lqBit = cross(lqDir, lqTan);
        vec3 lqP0 = lqSurface(lqDir);
        vec3 lqP1 = lqSurface(normalize(lqDir + lqTan * 0.01));
        vec3 lqP2 = lqSurface(normalize(lqDir + lqBit * 0.01));
        vec3 objectNormal = normalize(cross(lqP1 - lqP0, lqP2 - lqP0));
        #ifdef USE_TANGENT
          vec3 objectTangent = vec3(tangent.xyz);
        #endif
        `,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = lqP0;');
  };
  blobMat.customProgramCacheKey = () => `sl-liquid-fbm-${octaves}`;

  const blob = new THREE.Mesh(blobGeo, blobMat);
  // 位移超出原始包围球，避免被错误视锥剔除
  blob.frustumCulled = false;
  group.add(blob);

  // 环绕微透镜水滴（倾斜椭圆轨道）
  const dropGeo = tr.geo(new THREE.SphereGeometry(0.15, 32, 24));
  const dropMat = tr.mat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.01,
      transmission: 1,
      thickness: 0.9,
      ior: 1.52,
      dispersion: 4.5,
      iridescence: 0.9,
      clearcoat: 1,
      specularIntensity: 1,
      envMapIntensity: 2.2,
    }),
  );
  const dropSpecs = [
    { r: 2.05, speed: 0.55, phase: 0.3, yAmp: 0.4, s: 1.15 },
    { r: 1.92, speed: -0.45, phase: 1.9, yAmp: 0.5, s: 0.78 },
    { r: 2.25, speed: 0.36, phase: 3.4, yAmp: 0.32, s: 0.62 },
    { r: 1.85, speed: -0.62, phase: 4.8, yAmp: 0.38, s: 0.5 },
    { r: 2.35, speed: 0.28, phase: 5.7, yAmp: 0.55, s: 0.88 },
    { r: 2.1, speed: -0.38, phase: 2.7, yAmp: 0.28, s: 0.42 },
    { r: 2.45, speed: 0.22, phase: 0.9, yAmp: 0.45, s: 0.58 },
  ];
  const orbit = new THREE.Group();
  orbit.rotation.set(0.38, 0, -0.18);
  group.add(orbit);
  const drops = dropSpecs.map((sp) => {
    const m = new THREE.Mesh(dropGeo, dropMat);
    m.scale.setScalar(sp.s);
    orbit.add(m);
    return m;
  });

  const placeDrops = (t: number) => {
    drops.forEach((drop, i) => {
      const sp = dropSpecs[i];
      const a = t * sp.speed + sp.phase;
      drop.position.set(Math.cos(a) * sp.r, Math.sin(a * 1.35) * sp.yAmp, Math.sin(a) * sp.r * 0.62);
    });
  };
  placeDrops(0);

  const sphere = new THREE.Sphere();
  const hit = new THREE.Vector3();
  const targetDir = new THREE.Vector3(0, 0, 1);

  const update = (frame: RigFrame) => {
    // 鼠标流体交互：射线与液面包围球求交，转换到液面局部方向
    let targetAmt = 0;
    if (frame.pointerRay) {
      blob.getWorldPosition(sphere.center);
      sphere.radius = BLOB_RADIUS * 1.05 * blob.getWorldScale(hit).x;
      if (frame.pointerRay.intersectSphere(sphere, hit)) {
        targetDir.copy(blob.worldToLocal(hit)).normalize();
        targetAmt = 1;
      }
    }
    uniforms.uMouseDir.value.lerp(targetDir, 0.12).normalize();
    uniforms.uMouseAmt.value += (targetAmt - uniforms.uMouseAmt.value) * 0.06;

    if (!frame.reducedMotion) {
      uniforms.uTime.value = frame.t;
      placeDrops(frame.t);
    }
  };

  return { group, update, dispose: tr.dispose };
}
