import * as THREE from 'three';
import {
  BACKDROP_GLSL,
  SIMPLEX_GLSL,
  createTracker,
  type ActiveModelRig,
  type RigBuildContext,
  type RigFrame,
} from './shared';

/** 史瓦西半径（世界单位）。阴影半径 ≈ 2.6 rs，ISCO = 3 rs */
const RS = 0.26;
/** 光线步进代理球半径（世界单位） */
const PROXY_RADIUS = 2.25;
const DISK_INNER = 3.0;
const DISK_OUTER = 7.6;

/**
 * 真·引力透镜黑洞：
 * - 在代理球内按 a = -1.5·h²·r/|r|⁵ 积分光线（以 rs 为单位），出射后用偏折方向与背景平面求交采样，
 *   STOPLESSLAB 会沿事件视界被拉弯成爱因斯坦环；
 * - 光线每次穿过赤道面累加吸积盘辐射（旋转 FBM 等离子体 + 相对论多普勒增亮），盘背面自动折弯到黑洞上下方；
 * - 引力在代理球外壳附近平滑衰减为 0，使球面轮廓处的光线与真实背景完全一致，无接缝。
 */
export function buildSingularityRig(ctx: RigBuildContext): ActiveModelRig {
  const tr = createTracker();
  const group = new THREE.Group();
  const holder = new THREE.Group();
  // 初始斜置：吸积盘前倾约 26°、侧滚约 +24°（左低右高的对角线展示）
  holder.rotation.set(0.45, -0.2, 0.42);
  group.add(holder);

  const lensUniforms = {
    ...ctx.backdrop,
    uModelMatrix: { value: new THREE.Matrix4() },
    uCamObj: { value: new THREE.Vector3() },
    uTime: { value: 0 },
  };

  const steps = ctx.isMobile ? 72 : 150;
  const lensMat = tr.mat(
    new THREE.ShaderMaterial({
      uniforms: lensUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vObjPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vObjPos = position;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = mat3(modelMatrix) * normal;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        #define MAX_STEPS ${steps}
        #define RS ${RS.toFixed(4)}
        #define RP ${(PROXY_RADIUS / RS).toFixed(4)}
        #define DISK_IN ${DISK_INNER.toFixed(2)}
        #define DISK_OUT ${DISK_OUTER.toFixed(2)}

        uniform mat4 uModelMatrix;
        uniform vec3 uCamObj;
        uniform float uTime;
        varying vec3 vObjPos;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        ${SIMPLEX_GLSL}
        ${BACKDROP_GLSL}

        // 吸积盘辐射：p 为盘面交点（rs 单位），rd 为光线追踪方向
        vec3 diskEmission(vec3 p, vec3 rd, out float alpha) {
          alpha = 0.0;
          float r = length(p.xz);
          if (r < DISK_IN || r > DISK_OUT) return vec3(0.0);
          float x = (r - DISK_IN) / (DISK_OUT - DISK_IN);

          // 开普勒差速旋转的螺旋等离子体
          float phi = atan(p.z, p.x);
          float a = phi - uTime * pow(r / DISK_IN, -1.5) * 0.55;
          vec3 q = vec3(cos(a) * r, sin(a) * r, r * 0.6) * 0.55;
          // simplex 输出会轻微越出 [-1, 1]：必须钳制，否则 pow(负数) 产生 NaN，
          // 经 Bloom 模糊扩散后整帧变黑（偶发 1 帧黑屏闪烁）
          float n1 = clamp(snoise(q) * 0.5 + 0.5, 0.0, 1.0);
          float n2 = clamp(snoise(q * 2.7 + vec3(5.2, 1.3, 0.0)) * 0.5 + 0.5, 0.0, 1.0);
          float lanes = 0.65 + 0.35 * sin(r * 6.0 + n1 * 4.0);
          float dens = pow(n1 * 0.6 + n2 * 0.4, 1.8) * lanes;
          float profile = smoothstep(0.0, 0.04, x) * pow(max(1.0 - x, 0.0), 1.4) / (0.25 + x * 1.8);

          // 相对论多普勒 beaming：朝向相机运动的一侧更亮、偏冰白青
          vec3 vel = normalize(vec3(-p.z, 0.0, p.x));
          float beta = 0.38 * sqrt(DISK_IN / r);
          float gamma = inversesqrt(1.0 - beta * beta);
          float D = 1.0 / (gamma * (1.0 - beta * dot(vel, -rd)));
          float boost = D * D * D;

          vec3 cold = vec3(0.32, 0.2, 0.95);
          vec3 mid = vec3(0.25, 0.62, 1.0);
          vec3 hot = vec3(0.85, 0.97, 1.0);
          vec3 col = mix(cold, mid, smoothstep(0.7, 1.0, D));
          col = mix(col, hot, smoothstep(1.0, 1.35, D));
          col = mix(col, hot, (1.0 - x) * (1.0 - x) * 0.6);

          float I = dens * profile * boost;
          alpha = clamp(I * 1.1, 0.0, 0.94);
          return col * I * 3.4;
        }

        void main() {
          vec3 ro = uCamObj / RS;
          vec3 pos = vObjPos / RS;
          vec3 vel = normalize(pos - ro);
          vec3 hv = cross(pos, vel);
          float h2 = dot(hv, hv);

          vec3 col = vec3(0.0);
          float T = 1.0;
          float minR = 1e4;
          bool captured = false;

          for (int i = 0; i < MAX_STEPS; i++) {
            float r = length(pos);
            minR = min(minR, r);
            if (r < 1.0) { captured = true; break; }
            if (r > RP * 1.001 && dot(pos, vel) > 0.0) break;

            float dt = clamp(0.085 * r, 0.03, 0.6);
            float w = 1.0 - smoothstep(0.55 * RP, 0.92 * RP, r);
            vec3 prev = pos;
            vel += -1.5 * h2 * pos / pow(r, 5.0) * w * dt;
            pos += vel * dt;

            if (prev.y * pos.y < 0.0) {
              vec3 pc = mix(prev, pos, prev.y / (prev.y - pos.y));
              float a;
              vec3 e = diskEmission(pc, normalize(vel), a);
              col += T * e;
              T *= 1.0 - a;
              if (T < 0.02) break;
            }
          }

          vec3 bg;
          if (captured) {
            // 半透明深邃奇点核：在显示空间保留约 4–8% 的深靛蓝透底；
            // 用守恒的冲击参数 b 在临界值 3√3/2 rs 附近与光子环平滑过渡，消除阴影边缘锯齿
            vec3 straight = normalize(vWorldPos - cameraPosition);
            vec3 core = rawBackdropWorld(vWorldPos, straight) * vec3(0.035, 0.045, 0.085) + SL_PAGE_BASE;
            float rim = smoothstep(2.47, 2.598, sqrt(h2));
            bg = precompensateACES(core) + vec3(0.78, 0.9, 1.0) * rim * 1.3;
          } else {
            vec3 pW = (uModelMatrix * vec4(pos * RS, 1.0)).xyz;
            vec3 dW = normalize((uModelMatrix * vec4(vel, 0.0)).xyz);
            bg = sampleBackdropWorld(pW, dW);
          }

          // 光子环：逃逸光线越贴近光子球（1.5 rs）越亮，内缘与阴影形成锐利分界
          float ring = captured ? 0.0 : exp(-max(minR - 1.5, 0.0) * 9.0);
          vec3 outCol = col + T * bg + vec3(0.78, 0.9, 1.0) * ring * 1.3 * T;

          // 兜底：任何非法值（NaN / 半精度溢出）都会被 Bloom 扩散成整帧黑屏，这里统一过滤
          if (any(isnan(outCol)) || any(isinf(outCol))) outCol = vec3(0.0);
          outCol = clamp(outCol, 0.0, 32.0);

          float ndv = abs(dot(normalize(vWorldNormal), normalize(cameraPosition - vWorldPos)));
          gl_FragColor = vec4(outCol, smoothstep(0.02, 0.3, ndv));
        }
      `,
    }),
  );
  const lens = new THREE.Mesh(tr.geo(new THREE.SphereGeometry(PROXY_RADIUS, 64, 32)), lensMat);
  lens.renderOrder = 1;
  holder.add(lens);

  // ---- 前景 3D 轨道星尘：开普勒差速旋转，处于黑洞阴影后方的粒子会被遮挡 ----
  const dustCount = ctx.isMobile ? 220 : 480;
  const orbitAttr = new Float32Array(dustCount * 3);
  const seedAttr = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i++) {
    const r = RS * (DISK_INNER + 0.4) + Math.pow(Math.random(), 0.8) * 2.1;
    orbitAttr[i * 3] = r;
    orbitAttr[i * 3 + 1] = Math.random() * Math.PI * 2;
    orbitAttr[i * 3 + 2] = (Math.random() - 0.5) * 0.09 * r;
    seedAttr[i] = Math.random();
  }
  const dustGeo = tr.geo(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dustCount * 3), 3));
  dustGeo.setAttribute('aOrbit', new THREE.BufferAttribute(orbitAttr, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(seedAttr, 1));
  const dustUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uSize: { value: ctx.isMobile ? 22 : 30 },
    uCenterView: { value: new THREE.Vector3(0, 0, -6) },
    uShadowR: { value: 0.1 },
  };
  const dustMat = tr.mat(
    new THREE.ShaderMaterial({
      uniforms: dustUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aOrbit;
        attribute float aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform float uSize;
        uniform vec3 uCenterView;
        uniform float uShadowR;
        varying float vAlpha;
        varying vec3 vCol;
        void main() {
          float r = aOrbit.x;
          float phi = aOrbit.y + uTime * 0.55 * pow(r / ${(RS * DISK_INNER).toFixed(4)}, -1.5);
          vec3 p = vec3(cos(phi) * r, aOrbit.z, sin(phi) * r);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vec2 dxy = mv.xy / -mv.z - uCenterView.xy / -uCenterView.z;
          float behind = step(mv.z, uCenterView.z);
          float occl = behind * (1.0 - smoothstep(uShadowR * 0.9, uShadowR * 1.2, length(dxy)));
          vAlpha = (1.0 - occl) * (0.35 + 0.65 * aSeed);
          vCol = mix(vec3(0.55, 0.78, 1.0), vec3(0.72, 0.55, 1.0), aSeed);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = uSize * uPixelRatio * (0.45 + aSeed) / -mv.z;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAlpha;
        varying vec3 vCol;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(p, p);
          if (r2 > 1.0) discard;
          float core = exp(-r2 * 8.0);
          gl_FragColor = vec4(vCol * core * vAlpha * 1.6, 1.0);
        }
      `,
    }),
  );
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  dust.renderOrder = 2;
  holder.add(dust);

  const tmp = new THREE.Vector3();
  const scaleTmp = new THREE.Vector3();

  const update = (frame: RigFrame) => {
    lens.updateWorldMatrix(true, false);
    lensUniforms.uModelMatrix.value.copy(lens.matrixWorld);
    lensUniforms.uCamObj.value.copy(frame.camera.position);
    lens.worldToLocal(lensUniforms.uCamObj.value);

    lens.getWorldPosition(tmp);
    tmp.applyMatrix4(frame.camera.matrixWorldInverse);
    dustUniforms.uCenterView.value.copy(tmp);
    const worldScale = lens.getWorldScale(scaleTmp).x;
    dustUniforms.uShadowR.value = (2.6 * RS * worldScale) / Math.max(-tmp.z, 0.1);
    dustUniforms.uPixelRatio.value = frame.pixelRatio;

    if (!frame.reducedMotion) {
      lensUniforms.uTime.value = frame.t;
      dustUniforms.uTime.value = frame.t;
    }
  };

  return { group, update, dispose: tr.dispose, bloom: { strength: 0.3, radius: 0.32 } };
}
