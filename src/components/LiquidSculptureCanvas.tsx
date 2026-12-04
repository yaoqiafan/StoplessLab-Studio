import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { siteConfig } from '../data/site';
import type { HeroModelId } from '../data/heroModels';

interface LiquidSculptureCanvasProps {
  modelId: HeroModelId;
  autoRotate: boolean;
  onPointerHoverChange?: (hovering: boolean) => void;
}

/**
 * 柔和圆形发光粒子贴图
 */
function createSoftParticleTexture(): THREE.CanvasTexture {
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
 * 在 WebGL 内部绘制高清不透明背景纹理（深空黑曜石 + 极光光晕 + 细微建筑网格 + 巨幅 STOPLESSLAB 排版）
 * 这样 Three.js 的物理 transmission 材质就能真正把背后的文字和极光折射、放大、色散！
 */
function createRefractableBackdropTexture(aspect: number): THREE.CanvasTexture {
  const width = 2048;
  const height = Math.max(768, Math.round(width / Math.max(aspect, 0.8)));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // 1. 与网页完全无缝融合的黑曜石底色
    ctx.fillStyle = '#05060b';
    ctx.fillRect(0, 0, width, height);

    // 2. 丰富的深空极光色彩（供透明玻璃模型折射出流动的光影层次）
    const glow1 = ctx.createRadialGradient(
      width * 0.42,
      height * 0.45,
      width * 0.02,
      width * 0.42,
      height * 0.45,
      width * 0.36,
    );
    glow1.addColorStop(0, 'rgba(99, 102, 241, 0.42)');
    glow1.addColorStop(0.45, 'rgba(56, 189, 248, 0.16)');
    glow1.addColorStop(1, 'rgba(5, 6, 11, 0)');
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, width, height);

    const glow2 = ctx.createRadialGradient(
      width * 0.62,
      height * 0.54,
      width * 0.01,
      width * 0.62,
      height * 0.54,
      width * 0.28,
    );
    glow2.addColorStop(0, 'rgba(192, 132, 252, 0.32)');
    glow2.addColorStop(0.5, 'rgba(129, 140, 248, 0.1)');
    glow2.addColorStop(1, 'rgba(5, 6, 11, 0)');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, width, height);

    // 3. 精致微弱网格线（穿过玻璃透镜会产生非常高级的光学格栅畸变）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1.5;
    const step = 92;
    for (let x = (width % step) / 2; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = (height % step) / 2; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // 4. 细腻的水平光丝参考线
    const lineGrad = ctx.createLinearGradient(width * 0.1, 0, width * 0.9, 0);
    lineGrad.addColorStop(0, 'rgba(129, 140, 248, 0)');
    lineGrad.addColorStop(0.5, 'rgba(186, 230, 253, 0.28)');
    lineGrad.addColorStop(1, 'rgba(129, 140, 248, 0)');
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(width * 0.08, height * 0.5);
    ctx.lineTo(width * 0.92, height * 0.5);
    ctx.stroke();

    // 5. 巨幅 STOPLESSLAB 主视觉排版（直接被前方 3D 玻璃实时折射扭曲！）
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
    ctx.shadowColor = 'rgba(129, 140, 248, 0.35)';
    ctx.shadowBlur = 32;
    ctx.fillStyle = textGrad;
    ctx.fillText(word, width / 2, height * 0.5);
    ctx.restore();

    // 6. 上下细小辅助标语（靠近中心更容易产生微距折射美感）
    ctx.font = `600 ${Math.round(fontSize * 0.085)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillStyle = 'rgba(199, 210, 254, 0.42)';
    ctx.fillText('OPTICAL REFRACTION  ·  DIGITAL CRAFT  ·  WEBGL LAB', width / 2, height * 0.5 + fontSize * 0.64);

    // 7. 边缘暗角羽化，确保画布边缘与网页 #05060b 无缝衔接
    const vignette = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.25,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.56,
    );
    vignette.addColorStop(0, 'rgba(5, 6, 11, 0)');
    vignette.addColorStop(0.75, 'rgba(5, 6, 11, 0.35)');
    vignette.addColorStop(1, 'rgba(5, 6, 11, 1)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 程序化暗黑摄影棚柔光箱环境贴图（赋予玻璃边缘锐利的亮面反光）
 */
function buildStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#04050c');

  const panelConfigs: Array<{
    color: string;
    intensity: number;
    pos: [number, number, number];
    scale: [number, number, number];
  }> = [
    { color: '#ffffff', intensity: 7.5, pos: [0, 8.5, 4], scale: [14, 0.25, 3.5] },
    { color: '#38bdf8', intensity: 8.5, pos: [-9, 2, 3], scale: [0.3, 8, 9] },
    { color: '#818cf8', intensity: 8.0, pos: [9, 3, -1], scale: [0.3, 9, 8] },
    { color: '#e879f9', intensity: 5.5, pos: [2, -7.5, 4], scale: [10, 0.25, 4] },
    { color: '#e0f2fe', intensity: 6.0, pos: [-3, 5, -9], scale: [10, 2.8, 0.25] },
    { color: '#f8fafc', intensity: 4.0, pos: [4, -4, 8], scale: [6, 1.2, 0.25] },
  ];

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  for (const cfg of panelConfigs) {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const m = new THREE.MeshBasicMaterial({
      color: new THREE.Color(cfg.color).multiplyScalar(cfg.intensity),
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...cfg.pos);
    mesh.scale.set(...cfg.scale);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
    geos.push(g);
    mats.push(m);
  }

  const target = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
  return target;
}

/**
 * 为精密星环生成半透明刻度纹理
 */
function createGyroTickTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 1024, 128);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
    for (let i = 0; i < 128; i++) {
      const x = (i / 128) * 1024;
      const major = i % 8 === 0;
      ctx.lineWidth = major ? 2.5 : 1;
      ctx.globalAlpha = major ? 0.95 : 0.45;
      ctx.beginPath();
      ctx.moveTo(x, major ? 18 : 34);
      ctx.lineTo(x, major ? 110 : 94);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 构建 4 款半透明光学折射模型的统一接口
 */
interface ActiveModelRig {
  group: THREE.Group;
  update: (t: number, reducedMotion: boolean) => void;
  dispose: () => void;
}

function buildHeroModelRig(
  modelId: HeroModelId,
  isMobile: boolean,
  particleTex: THREE.CanvasTexture,
): ActiveModelRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // =========================================================================
  // 候选 A：液态折射水晶球 (Liquid Glass Morphing Blob — 索引球体确保 100% 丝滑液态曲面)
  // =========================================================================
  if (modelId === 'liquid') {
    const segW = isMobile ? 48 : 80;
    const segH = isMobile ? 36 : 60;
    const blobGeo = trackGeo(new THREE.SphereGeometry(1.42, segW, segH));
    const posAttr = blobGeo.attributes.position as THREE.BufferAttribute;
    const basePositions = new Float32Array(posAttr.array.length);
    basePositions.set(posAttr.array);

    const blobMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#f8fafc'),
        metalness: 0.04,
        roughness: 0.025,
        transmission: 0.99,
        thickness: 2.6,
        ior: 1.46,
        dispersion: 4.2,
        iridescence: 0.85,
        iridescenceIOR: 1.38,
        iridescenceThicknessRange: [120, 620],
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        attenuationColor: new THREE.Color('#a5b4fc'),
        attenuationDistance: 4.8,
        envMapIntensity: 2.2,
      }),
    );

    const blobMesh = new THREE.Mesh(blobGeo, blobMat);
    group.add(blobMesh);

    // 环绕的 6 颗折射水滴小透镜
    const dropGeo = trackGeo(new THREE.SphereGeometry(0.15, 28, 28));
    const dropMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#ffffff'),
        metalness: 0.05,
        roughness: 0.02,
        transmission: 0.98,
        thickness: 0.9,
        ior: 1.56,
        dispersion: 4.5,
        iridescence: 0.9,
        envMapIntensity: 2.2,
      }),
    );
    const dropSpecs = [
      { r: 2.05, speed: 0.55, phase: 0.3, yAmp: 0.55, s: 1.15 },
      { r: 1.92, speed: -0.45, phase: 1.9, yAmp: 0.65, s: 0.78 },
      { r: 2.25, speed: 0.36, phase: 3.4, yAmp: 0.42, s: 0.62 },
      { r: 1.85, speed: -0.62, phase: 4.8, yAmp: 0.5, s: 0.52 },
      { r: 2.35, speed: 0.28, phase: 5.7, yAmp: 0.7, s: 0.85 },
      { r: 2.1, speed: -0.38, phase: 2.7, yAmp: 0.35, s: 0.45 },
    ];
    const drops = dropSpecs.map((sp) => {
      const m = new THREE.Mesh(dropGeo, dropMat);
      m.scale.setScalar(sp.s);
      group.add(m);
      return m;
    });

    const update = (t: number, reducedMotion: boolean) => {
      if (!reducedMotion) {
        const arr = posAttr.array as Float32Array;
        for (let i = 0; i < arr.length; i += 3) {
          const bx = basePositions[i];
          const by = basePositions[i + 1];
          const bz = basePositions[i + 2];
          // 多频平滑 3D 谐波产生流动液态水银起伏
          const wave1 = Math.sin(bx * 2.1 + t * 1.15) * Math.cos(by * 2.0 - t * 0.9);
          const wave2 = Math.sin(bz * 2.4 + t * 0.85) * Math.cos(bx * 1.7 + by * 1.4 + t * 0.7);
          const wave3 = Math.sin((bx + by - bz) * 3.1 - t * 1.35) * 0.35;
          const disp = 1 + (wave1 * 0.13 + wave2 * 0.11 + wave3 * 0.06);
          arr[i] = bx * disp;
          arr[i + 1] = by * disp;
          arr[i + 2] = bz * disp;
        }
        posAttr.needsUpdate = true;
        blobGeo.computeVertexNormals();

        drops.forEach((drop, idx) => {
          const sp = dropSpecs[idx];
          const a = t * sp.speed + sp.phase;
          drop.position.set(
            Math.cos(a) * sp.r,
            Math.sin(a * 1.35) * sp.yAmp,
            Math.sin(a) * sp.r * 0.65,
          );
        });
      }
    };

    return {
      group,
      update,
      dispose: () => {
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
        textures.forEach((tx) => tx.dispose());
      },
    };
  }

  // =========================================================================
  // 候选 B：光学引力透镜黑洞 (Gravitational Lens Singularity)
  // =========================================================================
  if (modelId === 'singularity') {
    // 1. 强引力透镜高折射率透明球体（真实扭曲背后的 STOPLESSLAB 字母！）
    const lensGeo = trackGeo(new THREE.SphereGeometry(1.16, 64, 64));
    const lensMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#eef2ff'),
        metalness: 0.0,
        roughness: 0.02,
        transmission: 0.99,
        thickness: 3.4,
        ior: 2.18,
        dispersion: 6.2,
        iridescence: 0.65,
        clearcoat: 1.0,
        attenuationColor: new THREE.Color('#312e81'),
        attenuationDistance: 2.25,
        envMapIntensity: 1.85,
      }),
    );
    const lensMesh = new THREE.Mesh(lensGeo, lensMat);
    group.add(lensMesh);

    // 2. 半透明深邃事件视界内影（保留黑洞深邃中心感，同时仍能透出背景微弱扭曲）
    const coreGeo = trackGeo(new THREE.SphereGeometry(0.68, 48, 48));
    const coreMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#020308'),
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    );
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    group.add(coreMesh);

    // 3. 360° 视角自适应 Fresnel 爱因斯坦光子环（任何角度拖拽都紧贴奇点轮廓发光）
    const photonHaloGeo = trackGeo(new THREE.SphereGeometry(1.24, 64, 64));
    const photonUniforms = { uTime: { value: 0 } };
    const photonHaloMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: photonUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormalView = normalize(normalMatrix * normal);
            vViewDir = normalize(-mvPos.xyz);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying vec3 vNormalView;
          varying vec3 vViewDir;
          void main() {
            float ndotv = clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0);
            float rimSharp = pow(1.0 - ndotv, 5.2);
            float rimSoft = pow(1.0 - ndotv, 2.4) * 0.48;
            float shimmer = 0.92 + 0.08 * sin(uTime * 2.4);
            vec3 col = mix(vec3(0.45, 0.52, 1.0), vec3(0.88, 0.97, 1.0), rimSharp);
            float alpha = clamp((rimSharp * 1.45 + rimSoft) * shimmer, 0.0, 1.0);
            gl_FragColor = vec4(col * 1.35, alpha);
          }
        `,
      }),
    );
    const photonHalo = new THREE.Mesh(photonHaloGeo, photonHaloMat);
    group.add(photonHalo);

    // 4. 倾斜半透明流光吸积盘（自定义 GLSL 旋转星云条纹）
    const diskGeo = trackGeo(new THREE.RingGeometry(1.18, 2.68, 128, 8));
    const diskUniforms = {
      uTime: { value: 0 },
    };
    const diskMat = trackMat(
      new THREE.ShaderMaterial({
        uniforms: diskUniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vPos;
          void main() {
            vPos = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying vec2 vPos;
          void main() {
            float r = length(vPos);
            float normR = clamp((r - 1.18) / (2.68 - 1.18), 0.0, 1.0);
            float angle = atan(vPos.y, vPos.x);

            // 螺旋流光条纹
            float spiral1 = sin(angle * 3.0 + normR * 18.0 - uTime * 2.2) * 0.5 + 0.5;
            float spiral2 = sin(angle * 7.0 - normR * 28.0 + uTime * 1.6) * 0.5 + 0.5;
            float rings = sin(normR * 32.0 - uTime * 3.0) * 0.5 + 0.5;
            float intensity = mix(0.45, 1.0, spiral1 * 0.6 + spiral2 * 0.4) * mix(0.65, 1.15, rings);

            // 内圈冰白青 -> 中圈电光蓝紫 -> 外圈柔和淡出
            vec3 cInner = vec3(0.92, 0.98, 1.0);
            vec3 cMid = vec3(0.22, 0.74, 0.98);
            vec3 cOuter = vec3(0.58, 0.36, 0.96);
            vec3 col = mix(cInner, cMid, smoothstep(0.0, 0.38, normR));
            col = mix(col, cOuter, smoothstep(0.35, 0.92, normR));

            float edgeFade = smoothstep(0.0, 0.08, normR) * (1.0 - smoothstep(0.55, 1.0, normR));
            float alpha = edgeFade * intensity * 0.82;
            gl_FragColor = vec4(col * 1.25, alpha);
          }
        `,
      }),
    );

    const diskHolder = new THREE.Group();
    diskHolder.rotation.x = Math.PI * 0.39;
    diskHolder.rotation.y = -0.22;
    diskHolder.rotation.z = 0.28;
    const diskMesh = new THREE.Mesh(diskGeo, diskMat);
    diskHolder.add(diskMesh);

    // 5. 漩涡轨道星尘微粒
    const dustCount = isMobile ? 380 : 850;
    const dustPos = new Float32Array(dustCount * 3);
    const dustCol = new Float32Array(dustCount * 3);
    const palette = [
      new THREE.Color('#e0f2fe'),
      new THREE.Color('#38bdf8'),
      new THREE.Color('#818cf8'),
      new THREE.Color('#c084fc'),
    ];
    for (let i = 0; i < dustCount; i++) {
      const rad = 1.22 + Math.pow(Math.random(), 0.7) * 1.72;
      const ang = Math.random() * Math.PI * 2;
      const spreadZ = (Math.random() - 0.5) * 0.24 * (rad / 2.2);
      dustPos[i * 3] = Math.cos(ang) * rad;
      dustPos[i * 3 + 1] = Math.sin(ang) * rad;
      dustPos[i * 3 + 2] = spreadZ;
      const c = palette[i % palette.length];
      dustCol[i * 3] = c.r;
      dustCol[i * 3 + 1] = c.g;
      dustCol[i * 3 + 2] = c.b;
    }
    const dustGeo = trackGeo(new THREE.BufferGeometry());
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(dustCol, 3));
    const dustMat = trackMat(
      new THREE.PointsMaterial({
        size: 0.085,
        map: particleTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    diskHolder.add(dustPoints);
    group.add(diskHolder);

    const update = (t: number, reducedMotion: boolean) => {
      if (!reducedMotion) {
        diskUniforms.uTime.value = t;
        photonUniforms.uTime.value = t;
        dustPoints.rotation.z = -t * 0.24;
      }
    };

    return {
      group,
      update,
      dispose: () => {
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
        textures.forEach((tx) => tx.dispose());
      },
    };
  }

  // =========================================================================
  // 候选 C：精密折射星环陀螺仪与水晶核 (Crystal Gyroscope)
  // =========================================================================
  if (modelId === 'gyroscope') {
    const tickTex = trackTex(createGyroTickTexture());

    // 半透明烟熏水晶星环材质
    const ringGlassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#e2e8f0'),
        metalness: 0.14,
        roughness: 0.08,
        transmission: 0.9,
        thickness: 0.9,
        ior: 1.54,
        dispersion: 3.2,
        iridescence: 0.75,
        clearcoat: 1.0,
        attenuationColor: new THREE.Color('#6366f1'),
        attenuationDistance: 4.5,
        envMapIntensity: 2.1,
      }),
    );

    const tickRibbonMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: tickTex,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );

    const createRingAssembly = (radius: number, tube: number) => {
      const holder = new THREE.Group();
      const torusGeo = trackGeo(new THREE.TorusGeometry(radius, tube, 28, 120));
      const torusMesh = new THREE.Mesh(torusGeo, ringGlassMat);
      holder.add(torusMesh);

      // 精密刻度光环带
      const bandGeo = trackGeo(new THREE.CylinderGeometry(radius + tube + 0.01, radius + tube + 0.01, tube * 1.45, 96, 1, true));
      bandGeo.rotateX(Math.PI / 2);
      const bandMesh = new THREE.Mesh(bandGeo, tickRibbonMat);
      holder.add(bandMesh);

      // 外沿极细发丝金属光圈
      const rimGeo = trackGeo(new THREE.TorusGeometry(radius + tube * 0.78, 0.009, 12, 120));
      const rimMat = trackMat(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color('#bae6fd'),
          transparent: true,
          opacity: 0.55,
        }),
      );
      holder.add(new THREE.Mesh(rimGeo, rimMat));
      return holder;
    };

    const ringOuter = createRingAssembly(1.92, 0.1);
    const ringMid = createRingAssembly(1.52, 0.095);
    const ringInner = createRingAssembly(1.14, 0.085);
    ringMid.rotation.set(0.65, 0.4, 0.2);
    ringInner.rotation.set(-0.55, 0.8, 0.5);
    group.add(ringOuter, ringMid, ringInner);

    // 中央折面折射钻石水晶核心（高色散万花筒折射！）
    const crystalGeo = trackGeo(new THREE.IcosahedronGeometry(0.64, 0));
    const crystalMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#e0e7ff'),
        metalness: 0.04,
        roughness: 0.03,
        transmission: 0.98,
        thickness: 2.6,
        ior: 1.88,
        dispersion: 6.5,
        iridescence: 1.0,
        flatShading: true,
        clearcoat: 1.0,
        attenuationColor: new THREE.Color('#818cf8'),
        attenuationDistance: 3.0,
        envMapIntensity: 2.4,
      }),
    );
    const crystalCore = new THREE.Mesh(crystalGeo, crystalMat);
    group.add(crystalCore);

    // 钻石棱边微弱发光描线
    const edgeGeo = trackGeo(new THREE.EdgesGeometry(crystalGeo));
    const edgeMat = trackMat(
      new THREE.LineBasicMaterial({
        color: new THREE.Color('#bae6fd'),
        transparent: true,
        opacity: 0.55,
      }),
    );
    crystalCore.add(new THREE.LineSegments(edgeGeo, edgeMat));

    const update = (t: number, reducedMotion: boolean) => {
      if (!reducedMotion) {
        ringOuter.rotation.z = t * 0.16;
        ringOuter.rotation.y = Math.sin(t * 0.25) * 0.28;
        ringMid.rotation.x = 0.65 + t * 0.34;
        ringMid.rotation.y = 0.4 - t * 0.22;
        ringInner.rotation.y = 0.8 + t * 0.52;
        ringInner.rotation.z = 0.5 - t * 0.38;
        crystalCore.rotation.y = -t * 0.45;
        crystalCore.rotation.x = Math.sin(t * 0.7) * 0.35;
      }
    };

    return {
      group,
      update,
      dispose: () => {
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
        textures.forEach((tx) => tx.dispose());
      },
    };
  }

  // =========================================================================
  // 候选 D：全息折射棱镜神经网络 (Holographic Refractive Neural Prism)
  // =========================================================================
  const prismGeo = trackGeo(new THREE.OctahedronGeometry(1.08, 0));
  const prismMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#dbeafe'),
      metalness: 0.06,
      roughness: 0.03,
      transmission: 0.98,
      thickness: 2.8,
      ior: 1.76,
      dispersion: 5.8,
      iridescence: 0.95,
      flatShading: true,
      clearcoat: 1.0,
      attenuationColor: new THREE.Color('#38bdf8'),
      attenuationDistance: 3.4,
      envMapIntensity: 2.35,
    }),
  );
  const prismMesh = new THREE.Mesh(prismGeo, prismMat);
  const prismEdgeGeo = trackGeo(new THREE.EdgesGeometry(prismGeo));
  const prismEdgeMat = trackMat(
    new THREE.LineBasicMaterial({
      color: new THREE.Color('#e0f2fe'),
      transparent: true,
      opacity: 0.72,
    }),
  );
  prismMesh.add(new THREE.LineSegments(prismEdgeGeo, prismEdgeMat));
  group.add(prismMesh);

  // 外层测地线神经网络壳（发光光丝 + 能量节点）
  const latticeBaseGeo = trackGeo(new THREE.IcosahedronGeometry(1.78, 1));
  const latticeEdgesGeo = trackGeo(new THREE.EdgesGeometry(latticeBaseGeo));
  const latticeLineMat = trackMat(
    new THREE.LineBasicMaterial({
      color: new THREE.Color('#38bdf8'),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const latticeGroup = new THREE.Group();
  latticeGroup.add(new THREE.LineSegments(latticeEdgesGeo, latticeLineMat));

  // 去重顶点生成发光神经节点
  const lPos = latticeBaseGeo.attributes.position as THREE.BufferAttribute;
  const uniqueKeys = new Set<string>();
  const uniqueVerts: number[] = [];
  for (let i = 0; i < lPos.count; i++) {
    const x = lPos.getX(i);
    const y = lPos.getY(i);
    const z = lPos.getZ(i);
    const key = `${x.toFixed(2)}_${y.toFixed(2)}_${z.toFixed(2)}`;
    if (!uniqueKeys.has(key)) {
      uniqueKeys.add(key);
      uniqueVerts.push(x, y, z);
    }
  }
  const nodeGeo = trackGeo(new THREE.BufferGeometry());
  nodeGeo.setAttribute('position', new THREE.Float32BufferAttribute(uniqueVerts, 3));
  const nodeMat = trackMat(
    new THREE.PointsMaterial({
      size: 0.24,
      map: particleTex,
      color: new THREE.Color('#e0f2fe'),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  latticeGroup.add(new THREE.Points(nodeGeo, nodeMat));
  group.add(latticeGroup);

  // 4 块环绕悬浮的小折射水晶碎片
  const shardGeo = trackGeo(new THREE.OctahedronGeometry(0.22, 0));
  shardGeo.scale(0.65, 1.45, 0.65);
  const shardSpecs = [
    { r: 2.25, speed: 0.38, phase: 0.5, y: 0.85 },
    { r: 2.32, speed: -0.32, phase: 2.1, y: -0.78 },
    { r: 2.18, speed: 0.44, phase: 3.9, y: -0.65 },
    { r: 2.28, speed: -0.35, phase: 5.2, y: 0.72 },
  ];
  const shards = shardSpecs.map(() => {
    const m = new THREE.Mesh(shardGeo, prismMat);
    group.add(m);
    return m;
  });

  const update = (t: number, reducedMotion: boolean) => {
    if (!reducedMotion) {
      prismMesh.rotation.y = t * 0.34;
      prismMesh.rotation.x = Math.sin(t * 0.55) * 0.28;
      latticeGroup.rotation.y = -t * 0.18;
      latticeGroup.rotation.z = Math.sin(t * 0.3) * 0.2;
      latticeLineMat.opacity = 0.34 + Math.sin(t * 2.2) * 0.1;

      shards.forEach((sh, i) => {
        const sp = shardSpecs[i];
        const a = t * sp.speed + sp.phase;
        sh.position.set(Math.cos(a) * sp.r, sp.y + Math.sin(t * 1.2 + i) * 0.18, Math.sin(a) * 1.1);
        sh.rotation.y = t * 0.9 + i;
        sh.rotation.z = t * 0.5;
      });
    }
  };

  return {
    group,
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((tx) => tx.dispose());
    },
  };
}

export const LiquidSculptureCanvas: React.FC<LiquidSculptureCanvasProps> = ({
  modelId,
  autoRotate,
  onPointerHoverChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const autoRotateRef = useRef(autoRotate);
  const modelIdRef = useRef(modelId);
  const switchModelFnRef = useRef<((id: HeroModelId) => void) | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    modelIdRef.current = modelId;
    switchModelFnRef.current?.(modelId);
  }, [modelId]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isMobile = window.innerWidth < 768;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setClearColor('#05060b', 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.3 : 1.75));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#05060b');
    const envTarget = buildStudioEnvironment(renderer);
    scene.environment = envTarget.texture;

    const aspect = container.clientWidth / Math.max(container.clientHeight, 1);
    const camera = new THREE.PerspectiveCamera(40, aspect, 0.1, 60);
    camera.position.set(0, 0, isMobile ? 7.4 : 6.0);

    // 1. 场景内不透明背景排版层（被所有半透明玻璃模型真实折射扭曲！）
    const backdropZ = -2.35;
    let backdropTex = createRefractableBackdropTexture(aspect);
    backdropTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const backdropGeo = new THREE.PlaneGeometry(1, 1);
    const backdropMat = new THREE.MeshBasicMaterial({
      map: backdropTex,
      transparent: false,
      toneMapped: false,
    });
    const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
    backdropMesh.position.set(0, 0, backdropZ);
    scene.add(backdropMesh);

    const fitBackdropToFrustum = () => {
      const dist = camera.position.z - backdropZ;
      const vFov = THREE.MathUtils.degToRad(camera.fov);
      const visH = 2 * Math.tan(vFov / 2) * dist * 1.14;
      const visW = visH * camera.aspect;
      backdropMesh.scale.set(visW, visH, 1);
    };
    fitBackdropToFrustum();

    // 2. 氛围微星尘粒子
    const particleTex = createSoftParticleTexture();
    const starCount = isMobile ? 45 : 90;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 2.8 + Math.random() * 4.2;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.7;
      starPos[i * 3 + 2] = r * Math.cos(phi) - 0.5;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.11,
      map: particleTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // 3. 动态点光源
    const lightBlue = new THREE.PointLight('#38bdf8', 22, 18);
    const lightViolet = new THREE.PointLight('#8b5cf6', 20, 18);
    const lightMagenta = new THREE.PointLight('#e879f9', 12, 16);
    const rimLight = new THREE.DirectionalLight('#ffffff', 2.0);
    rimLight.position.set(4, 6, 5);
    scene.add(lightBlue, lightViolet, lightMagenta, rimLight);

    // 4. 模型容器（支持无缝实时热切换 4 款半透明模型）
    const rootModelGroup = new THREE.Group();
    scene.add(rootModelGroup);

    let currentRig: ActiveModelRig | null = null;
    const mountModel = (id: HeroModelId) => {
      if (currentRig) {
        rootModelGroup.remove(currentRig.group);
        currentRig.dispose();
      }
      currentRig = buildHeroModelRig(id, isMobile, particleTex);
      rootModelGroup.add(currentRig.group);
      // 切换模型时赋予轻微弹性入场旋转
      rootModelGroup.scale.setScalar(0.84);
    };

    mountModel(modelIdRef.current);
    switchModelFnRef.current = mountModel;

    // 拖拽惯性与鼠标视差
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let velX = 0;
    let velY = 0;
    let pointerNormX = 0;
    let pointerNormY = 0;
    let isVisible = true;

    const domEl = renderer.domElement;
    domEl.style.touchAction = 'pan-y';
    domEl.style.cursor = 'grab';

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      domEl.style.cursor = 'grabbing';
      domEl.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointerNormX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
      pointerNormY = -(((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1);

      if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        velY = dx * 0.0085;
        velX = dy * 0.0085;
        rootModelGroup.rotation.y += velY;
        rootModelGroup.rotation.x += velX;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      domEl.style.cursor = 'grab';
      if (domEl.hasPointerCapture(e.pointerId)) {
        domEl.releasePointerCapture(e.pointerId);
      }
    };

    domEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);

    const observer = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.02 },
    );
    observer.observe(container);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(container.clientHeight, 1);
      const nextAspect = w / h;
      camera.aspect = nextAspect;
      camera.position.z = w < 768 ? 7.4 : 6.0;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      fitBackdropToFrustum();

      const nextTex = createRefractableBackdropTexture(nextAspect);
      nextTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      backdropMat.map = nextTex;
      backdropMat.needsUpdate = true;
      backdropTex.dispose();
      backdropTex = nextTex;
    };
    window.addEventListener('resize', handleResize);

    const clock = new THREE.Clock();
    let rafId = 0;

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      if (!isVisible) return;

      const t = clock.getElapsedTime();

      // 切换模型时的丝滑弹性放大过渡
      const s = rootModelGroup.scale.x + (1 - rootModelGroup.scale.x) * 0.1;
      rootModelGroup.scale.setScalar(s);

      if (!isDragging) {
        rootModelGroup.rotation.y += velY;
        rootModelGroup.rotation.x += velX;
        velX *= 0.93;
        velY *= 0.93;

        if (autoRotateRef.current && !reducedMotion) {
          rootModelGroup.rotation.y += 0.0032;
        }
      }

      // 柔和的鼠标视差：背景文字与前景玻璃产生真实光学视差折射流动！
      const targetCamX = pointerNormX * 0.42;
      const targetCamY = pointerNormY * 0.25;
      camera.position.x += (targetCamX - camera.position.x) * 0.05;
      camera.position.y += (targetCamY - camera.position.y) * 0.05;
      camera.lookAt(0, 0, 0);

      if (!reducedMotion) {
        rootModelGroup.position.y = Math.sin(t * 0.95) * 0.09;
        stars.rotation.y = t * 0.03;
        lightBlue.position.set(Math.cos(t * 0.7) * 4.6, Math.sin(t * 0.5) * 2.5, 3.6);
        lightViolet.position.set(Math.sin(t * 0.6) * 4.6, Math.cos(t * 0.4) * 3.0, -2.2);
        lightMagenta.position.set(Math.cos(t * 0.45 + 1.5) * 3.8, -2.6, Math.sin(t * 0.55) * 3.6);
      }

      currentRig?.update(t, reducedMotion);
      renderer.render(scene, camera);
    };

    animate();

    return () => {
      switchModelFnRef.current = null;
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('pointerdown', onPointerDown);

      currentRig?.dispose();
      backdropGeo.dispose();
      backdropMat.dispose();
      backdropTex.dispose();
      starGeo.dispose();
      starMat.dispose();
      particleTex.dispose();
      envTarget.dispose();
      renderer.dispose();

      if (domEl.parentNode === container) {
        container.removeChild(domEl);
      }
    };
  }, []);

  if (webglFailed) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="animate-liquid-float relative h-64 w-64 rounded-full bg-gradient-to-tr from-indigo-500/70 via-sky-300/80 to-fuchsia-400/70 blur-xl opacity-80" />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => onPointerHoverChange?.(true)}
      onMouseLeave={() => onPointerHoverChange?.(false)}
      className="h-full w-full select-none [mask-image:radial-gradient(ellipse_92%_92%_at_50%_50%,black_68%,transparent_100%)]"
      aria-label="可拖拽旋转的 3D 半透明折射主视觉雕塑"
    />
  );
};
