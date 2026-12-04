import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

interface LiquidSculptureCanvasProps {
  autoRotate: boolean;
  onPointerHoverChange?: (hovering: boolean) => void;
}

function createSoftParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.35, 'rgba(196, 181, 253, 0.75)');
    grad.addColorStop(0.7, 'rgba(56, 189, 248, 0.2)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

/**
 * 构建程序化暗黑摄影棚柔光箱环境贴图（无需下载外部 HDRI，0KB 网络资源）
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
    lookAt?: [number, number, number];
  }> = [
    // 主顶柔光白板（制造锐利液态金属高光条）
    { color: '#ffffff', intensity: 6.5, pos: [0, 8, 3], scale: [14, 0.25, 4] },
    // 左侧宝蓝轮廓柔光箱
    { color: '#38bdf8', intensity: 7.5, pos: [-9, 2, 4], scale: [0.3, 8, 9] },
    // 右侧电光紫柔光箱
    { color: '#818cf8', intensity: 7.0, pos: [9, 3, -2], scale: [0.3, 9, 8] },
    // 底部洋红冷暖反光条
    { color: '#e879f9', intensity: 4.8, pos: [2, -7, 4], scale: [10, 0.25, 4] },
    // 背后冰蓝补光环
    { color: '#bae6fd', intensity: 5.5, pos: [-3, 5, -9], scale: [10, 3, 0.25] },
    // 前下方柔和珍珠反光
    { color: '#e2e8f0', intensity: 3.2, pos: [0, -5, 8], scale: [8, 1.5, 0.25] },
  ];

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  for (const cfg of panelConfigs) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(cfg.color).multiplyScalar(cfg.intensity),
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(...cfg.pos);
    mesh.scale.set(...cfg.scale);
    mesh.lookAt(...(cfg.lookAt ?? [0, 0, 0]));
    envScene.add(mesh);
    disposableGeos.push(geo);
    disposableMats.push(mat);
  }

  const renderTarget = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  disposableGeos.forEach((g) => g.dispose());
  disposableMats.forEach((m) => m.dispose());
  return renderTarget;
}

export const LiquidSculptureCanvas: React.FC<LiquidSculptureCanvasProps> = ({
  autoRotate,
  onPointerHoverChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const autoRotateRef = useRef(autoRotate);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isMobile = window.innerWidth < 768;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.35 : 1.85));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const envTarget = buildStudioEnvironment(renderer);
    scene.environment = envTarget.texture;

    const camera = new THREE.PerspectiveCamera(
      40,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      50,
    );
    camera.position.set(0, 0, isMobile ? 7.2 : 6.0);

    // 雕塑主组（支持鼠标拖拽与惯性旋转）
    const sculptureGroup = new THREE.Group();
    scene.add(sculptureGroup);

    // 1. 核心液态铬金虹彩扭结雕塑
    const coreGeo = new THREE.TorusKnotGeometry(
      1.12,
      0.34,
      isMobile ? 128 : 220,
      isMobile ? 28 : 48,
      2,
      3,
    );
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#dbeafe'),
      metalness: 0.96,
      roughness: 0.06,
      iridescence: 1.0,
      iridescenceIOR: 1.42,
      iridescenceThicknessRange: [140, 720],
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      reflectivity: 1.0,
      envMapIntensity: 2.05,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    sculptureGroup.add(coreMesh);

    // 2. 环绕外圈细丝折射光环
    const haloGeo = new THREE.TorusKnotGeometry(
      1.48,
      0.036,
      isMobile ? 96 : 160,
      18,
      3,
      2,
    );
    const haloMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#c4b5fd'),
      metalness: 0.25,
      roughness: 0.05,
      transmission: 0.72,
      thickness: 0.6,
      ior: 1.48,
      iridescence: 0.85,
      envMapIntensity: 2.2,
      transparent: true,
      opacity: 0.88,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    sculptureGroup.add(haloMesh);

    // 3. 三颗悬浮液态水银卫星球
    const orbGeo = new THREE.SphereGeometry(0.16, 32, 32);
    const orbMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#f1f5f9'),
      metalness: 1.0,
      roughness: 0.04,
      iridescence: 1.0,
      iridescenceIOR: 1.5,
      envMapIntensity: 2.2,
    });
    const orbSpecs = [
      { radius: 2.15, speed: 0.55, phase: 0.4, yAmp: 0.45, scale: 1.0 },
      { radius: 1.9, speed: -0.42, phase: 2.6, yAmp: 0.65, scale: 0.72 },
      { radius: 2.35, speed: 0.34, phase: 4.5, yAmp: 0.35, scale: 0.54 },
    ];
    const orbMeshes = orbSpecs.map((spec) => {
      const m = new THREE.Mesh(orbGeo, orbMat);
      m.scale.setScalar(spec.scale);
      sculptureGroup.add(m);
      return m;
    });

    // 4. 氛围星尘粒子
    const particleCount = isMobile ? 55 : 110;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const r = 2.6 + Math.random() * 4.2;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.72;
      positions[i * 3 + 2] = r * Math.cos(phi) - 0.8;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particleTex = createSoftParticleTexture();
    const particleMat = new THREE.PointsMaterial({
      size: 0.14,
      map: particleTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    // 5. 动态电影级色彩点光源（沿轨道轻柔流动）
    const lightBlue = new THREE.PointLight('#38bdf8', 18, 16);
    const lightViolet = new THREE.PointLight('#8b5cf6', 16, 16);
    const lightMagenta = new THREE.PointLight('#e879f9', 10, 14);
    const rimLight = new THREE.DirectionalLight('#f8fafc', 1.8);
    rimLight.position.set(4, 6, 5);
    scene.add(lightBlue, lightViolet, lightMagenta, rimLight);

    // 交互状态（拖拽 + 惯性 + 视差）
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
        sculptureGroup.rotation.y += velY;
        sculptureGroup.rotation.x += velX;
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

    // 离开首屏时自动暂停渲染循环，保护访客 GPU 与电量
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
      camera.aspect = w / h;
      camera.position.z = w < 768 ? 7.2 : 6.0;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const clock = new THREE.Clock();
    let rafId = 0;

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      if (!isVisible) return;

      const t = clock.getElapsedTime();

      if (!isDragging) {
        // 惯性阻尼衰减
        sculptureGroup.rotation.y += velY;
        sculptureGroup.rotation.x += velX;
        velX *= 0.93;
        velY *= 0.93;

        if (autoRotateRef.current && !reducedMotion) {
          sculptureGroup.rotation.y += 0.0038;
          sculptureGroup.rotation.x += Math.sin(t * 0.5) * 0.0008;
        }
      }

      // 柔和的鼠标视差倾角
      const targetCamX = pointerNormX * 0.38;
      const targetCamY = pointerNormY * 0.24;
      camera.position.x += (targetCamX - camera.position.x) * 0.045;
      camera.position.y += (targetCamY - camera.position.y) * 0.045;
      camera.lookAt(0, 0, 0);

      // 呼吸悬浮与细丝反向旋转
      if (!reducedMotion) {
        const breath = 1 + Math.sin(t * 1.15) * 0.028;
        coreMesh.scale.setScalar(breath);
        sculptureGroup.position.y = Math.sin(t * 0.9) * 0.12;
        haloMesh.rotation.z = -t * 0.22;
        haloMesh.rotation.x = Math.sin(t * 0.4) * 0.25;
        particles.rotation.y = t * 0.035;

        orbMeshes.forEach((orb, idx) => {
          const spec = orbSpecs[idx];
          const angle = t * spec.speed + spec.phase;
          orb.position.set(
            Math.cos(angle) * spec.radius,
            Math.sin(angle * 1.4) * spec.yAmp,
            Math.sin(angle) * spec.radius * 0.7,
          );
        });

        lightBlue.position.set(Math.cos(t * 0.7) * 4.5, Math.sin(t * 0.5) * 2.5, 3.2);
        lightViolet.position.set(Math.sin(t * 0.6) * 4.5, Math.cos(t * 0.4) * 3.0, -2.5);
        lightMagenta.position.set(Math.cos(t * 0.45 + 1.5) * 3.5, -2.8, Math.sin(t * 0.55) * 3.5);
      }

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('pointerdown', onPointerDown);

      coreGeo.dispose();
      coreMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      orbGeo.dispose();
      orbMat.dispose();
      particleGeo.dispose();
      particleMat.dispose();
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
      className="h-full w-full select-none"
      aria-label="可拖拽旋转的 3D 液态铬金雕塑"
    />
  );
};
