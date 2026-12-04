import * as THREE from 'three';
import { siteConfig } from '../../data/site';
import { BACKDROP_GLSL, type BackdropUniforms } from './shared';

/** 柔和圆形发光粒子贴图 */
export function createSoftParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.3, 'rgba(186, 230, 253, 0.85)');
    grad.addColorStop(0.65, 'rgba(129, 140, 248, 0.25)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 场景内高清可折射背景（深空黑曜石 + 极光星云 + 极细建筑网格 + 巨幅 STOPLESSLAB）
 */
export function createRefractableBackdropTexture(aspect: number): THREE.CanvasTexture {
  const width = 2048;
  const height = Math.max(768, Math.round(width / Math.max(aspect, 0.8)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#05060b';
    ctx.fillRect(0, 0, width, height);

    // 极光星云：多层错位径向光晕
    const glows: Array<[number, number, number, string, string]> = [
      [0.4, 0.44, 0.38, 'rgba(99, 102, 241, 0.46)', 'rgba(56, 189, 248, 0.14)'],
      [0.63, 0.55, 0.3, 'rgba(192, 132, 252, 0.34)', 'rgba(129, 140, 248, 0.1)'],
      [0.52, 0.3, 0.22, 'rgba(56, 189, 248, 0.22)', 'rgba(14, 165, 233, 0.06)'],
      [0.3, 0.66, 0.2, 'rgba(232, 121, 249, 0.14)', 'rgba(168, 85, 247, 0.04)'],
    ];
    for (const [cx, cy, r, c0, c1] of glows) {
      const g = ctx.createRadialGradient(width * cx, height * cy, width * 0.01, width * cx, height * cy, width * r);
      g.addColorStop(0, c0);
      g.addColorStop(0.48, c1);
      g.addColorStop(1, 'rgba(5, 6, 11, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }

    // 极细建筑网格（穿过玻璃会产生高级的光学格栅畸变）
    const step = 92;
    ctx.lineWidth = 1.25;
    for (let x = (width % step) / 2, i = 0; x < width; x += step, i++) {
      ctx.strokeStyle = i % 4 === 0 ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255, 255, 255, 0.04)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = (height % step) / 2, i = 0; y < height; y += step, i++) {
      ctx.strokeStyle = i % 4 === 0 ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255, 255, 255, 0.04)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // 水平光丝参考线
    const lineGrad = ctx.createLinearGradient(width * 0.1, 0, width * 0.9, 0);
    lineGrad.addColorStop(0, 'rgba(129, 140, 248, 0)');
    lineGrad.addColorStop(0.5, 'rgba(186, 230, 253, 0.3)');
    lineGrad.addColorStop(1, 'rgba(129, 140, 248, 0)');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width * 0.08, height * 0.5);
    ctx.lineTo(width * 0.92, height * 0.5);
    ctx.stroke();

    // 巨幅 STOPLESSLAB 主视觉排版
    const word = siteConfig.heroWordmark;
    const fontSize = Math.min(width * 0.118, height * 0.34);
    ctx.font = `900 ${fontSize}px "SF Pro Display", "Segoe UI", "Inter", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const textGrad = ctx.createLinearGradient(0, height * 0.5 - fontSize * 0.5, 0, height * 0.5 + fontSize * 0.5);
    textGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    textGrad.addColorStop(0.58, 'rgba(226, 232, 240, 0.88)');
    textGrad.addColorStop(1, 'rgba(148, 163, 184, 0.42)');

    ctx.save();
    ctx.shadowColor = 'rgba(129, 140, 248, 0.38)';
    ctx.shadowBlur = 34;
    ctx.fillStyle = textGrad;
    ctx.fillText(word, width / 2, height * 0.5);
    ctx.restore();

    ctx.font = `600 ${Math.round(fontSize * 0.085)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = 'rgba(199, 210, 254, 0.42)';
    ctx.fillText('OPTICAL REFRACTION  ·  DIGITAL CRAFT  ·  WEBGL LAB', width / 2, height * 0.5 + fontSize * 0.64);

    // 平滑径向暗角，边缘与网页 #05060B 无缝融合
    const vignette = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.25,
      width / 2,
      height / 2,
      Math.hypot(width, height) * 0.5,
    );
    vignette.addColorStop(0, 'rgba(5, 6, 11, 0)');
    vignette.addColorStop(0.72, 'rgba(5, 6, 11, 0.38)');
    vignette.addColorStop(1, 'rgba(5, 6, 11, 1)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 背景平面材质：采样背景纹理并做 ACES 预补偿 */
export function createBackdropMaterial(uniforms: BackdropUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${BACKDROP_GLSL}
      varying vec2 vUv;
      void main() {
        gl_FragColor = vec4(sampleBackdropUV(vUv), 1.0);
      }
    `,
  });
}

/**
 * Studio Lightbox PMREM v2：程序化 HDR 条纹柔光箱环境。
 * 在环境球内用 Shader 直接计算细长渐变灯带（线性 HDR 强度），
 * 比 8-bit CanvasTexture 更锐利且不会截断高光，烘焙后在玻璃表面拉出丝绸般的细长高光带。
 */
export function buildStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const geo = new THREE.SphereGeometry(10, 96, 48);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;

      // 以方向 axis 为中心的矩形柔光箱：halfSize 为切平面半尺寸，feather 为边缘羽化宽度
      float softbox(vec3 d, vec3 axis, vec3 upHint, vec2 halfSize, float feather) {
        vec3 f = normalize(axis);
        vec3 r = normalize(cross(upHint, f));
        vec3 u = cross(f, r);
        float w = dot(d, f);
        if (w <= 0.0) return 0.0;
        vec2 p = vec2(dot(d, r), dot(d, u)) / w;
        vec2 q = abs(p) - halfSize;
        float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        float mask = 1.0 - smoothstep(-feather, feather, sd);
        // 灯带中心更亮、两端柔和衰减（渐变灯管质感）
        vec2 n = clamp(abs(p) / halfSize, 0.0, 1.0);
        float falloff = (1.0 - 0.45 * n.x * n.x) * (1.0 - 0.45 * n.y * n.y);
        return mask * falloff;
      }

      void main() {
        vec3 d = normalize(vDir);
        vec3 col = mix(vec3(0.0035, 0.004, 0.009), vec3(0.016, 0.02, 0.045), smoothstep(-0.3, 1.0, d.y));
        col += vec3(0.02, 0.03, 0.06) * exp(-abs(d.y) * 9.0);

        col += vec3(1.0, 1.0, 1.0) * 9.0 * softbox(d, vec3(0.0, 1.0, 0.25), vec3(0.0, 0.0, 1.0), vec2(1.8, 0.07), 0.02);
        col += vec3(0.6, 0.85, 1.0) * 8.0 * softbox(d, vec3(-1.0, 0.05, 0.45), vec3(0.0, 1.0, 0.0), vec2(0.05, 1.3), 0.015);
        col += vec3(0.62, 0.55, 1.0) * 7.0 * softbox(d, vec3(1.0, 0.15, -0.05), vec3(0.0, 1.0, 0.0), vec2(0.045, 1.5), 0.015);
        col += vec3(0.85, 0.92, 1.0) * 3.5 * softbox(d, vec3(-0.3, 0.45, -1.0), vec3(0.0, 1.0, 0.0), vec2(0.7, 0.28), 0.08);
        col += vec3(1.0, 1.0, 1.0) * 7.0 * softbox(d, vec3(0.55, 0.35, 1.0), vec3(0.0, 1.0, 0.0), vec2(0.16, 0.42), 0.03);
        col += vec3(1.0, 0.45, 0.95) * 5.0 * softbox(d, vec3(0.15, -1.0, 0.35), vec3(0.0, 0.0, 1.0), vec2(1.4, 0.045), 0.02);
        col += vec3(0.75, 0.9, 1.0) * 10.0 * softbox(d, vec3(-0.75, -0.05, 1.0), vec3(0.0, 1.0, 0.0), vec2(0.025, 1.1), 0.01);
        col += vec3(0.55, 0.75, 1.0) * 7.0 * softbox(d, vec3(0.95, -0.2, 0.6), vec3(0.0, 1.0, 0.0), vec2(0.02, 0.9), 0.01);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(geo, mat));

  const target = pmrem.fromScene(envScene, 0, 0.1, 100);
  pmrem.dispose();
  geo.dispose();
  mat.dispose();
  return target;
}
