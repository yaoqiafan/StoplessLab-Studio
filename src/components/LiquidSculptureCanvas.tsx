import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { HeroLoader } from './HeroLoader';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { HeroModelId } from '../data/heroModels';
import type { ActiveModelRig, BackdropUniforms, RigBuildContext } from './hero3d/shared';
import {
  buildStudioEnvironment,
  createBackdropMaterial,
  createRefractableBackdropTexture,
  createSoftParticleTexture,
} from './hero3d/environment';
import { buildLiquidRig } from './hero3d/liquidModel';
import { buildSingularityRig } from './hero3d/singularityModel';
import { buildGyroscopeRig } from './hero3d/gyroscopeModel';
import { buildPrismRig } from './hero3d/prismModel';
import { buildMobiusRig } from './hero3d/mobiusModel';
import { isScenePaused, onScenePauseChange } from '../utils/scenePause';
import { DEFAULT_HERO_TUNING, type HeroOpticalTuning } from '../utils/heroTuning';
import { AsciiPostPass } from './hero3d/asciiPostPass';

export type { HeroOpticalTuning } from '../utils/heroTuning';

interface LiquidSculptureCanvasProps {
  modelId: HeroModelId;
  autoRotate: boolean;
  onPointerHoverChange?: (hovering: boolean) => void;
  /** 可选：读取实时环境音频归一化能量 [0, 1]，用于声画联动光学呼吸 */
  getAudioEnergy?: () => number;
  /** 可选：首屏 3D 光学参数微调（辉光/曝光/自转速率，热更新不重建 WebGL） */
  tuning?: HeroOpticalTuning;
  /** 可选：注册无 UI 高清 3D 壁纸截图回调 */
  captureFnRef?: React.MutableRefObject<(() => string | null) | null>;
}

/** 渲染管线参数：阈值高于背景最高亮度（≈1.0），只让高光、光子环、发光节点产生柔光 */
const BLOOM = { strength: 0.48, radius: 0.55, threshold: 1.1 };
const EXPOSURE = 1.1;
/**
 * 取景半径（世界单位）：模型竖向半径 radiusV 填满取景区高度，横向半径 radiusH 不超出取景区宽度。
 * 数值越小模型显得越大；radiusV 略小于最大模型外径，允许星环 / 星尘轻微越出取景区，更具沉浸感。
 */
const FRAME = { radiusV: 1.85, radiusH: 2.7 };
/** 模型切换后跳过的帧数（着色器预热期间不计入性能统计） */
const PERF_WARMUP_FRAMES = 90;

function buildHeroModelRig(id: HeroModelId, ctx: RigBuildContext, maxAnisotropy: number): ActiveModelRig {
  switch (id) {
    case 'mobius':
      return buildMobiusRig(ctx);
    case 'liquid':
      return buildLiquidRig(ctx);
    case 'singularity':
      return buildSingularityRig(ctx);
    case 'gyroscope':
      return buildGyroscopeRig(ctx, maxAnisotropy);
    default:
      return buildPrismRig(ctx);
  }
}

export const LiquidSculptureCanvas: React.FC<LiquidSculptureCanvasProps> = ({
  modelId,
  autoRotate,
  onPointerHoverChange,
  getAudioEnergy,
  tuning = DEFAULT_HERO_TUNING,
  captureFnRef,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const autoRotateRef = useRef(autoRotate);
  const modelIdRef = useRef(modelId);
  const getAudioEnergyRef = useRef(getAudioEnergy);
  const tuningRef = useRef<HeroOpticalTuning>(tuning);
  const switchModelFnRef = useRef<((id: HeroModelId) => void) | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [loadStage, setLoadStage] = useState<'init' | 'compile' | 'ready'>('init');
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    getAudioEnergyRef.current = getAudioEnergy;
  }, [getAudioEnergy]);

  useEffect(() => {
    tuningRef.current = tuning;
  }, [tuning]);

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
    const maxDpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.3 : 1.75);
    let dpr = maxDpr;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false, // 抗锯齿由 composer 的 MSAA 渲染目标负责
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = () => Math.max(container.clientWidth, 1);
    const height = () => Math.max(container.clientHeight, 1);

    renderer.setClearColor('#05060b', 1);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width(), height());
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#05060b');
    const envTarget = buildStudioEnvironment(renderer);
    scene.environment = envTarget.texture;

    const camera = new THREE.PerspectiveCamera(40, width() / height(), 0.1, 80);
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);

    // ---- 取景：画布铺满整个首屏，模型按 [data-hero-stage] 取景区居中并缩放 ----
    // camDist：让模型的竖向半径 FRAME.radiusV 恰好填满取景区高度（同时保证横向不越界）
    // stageShift：取景区中心相对画布中心的世界单位偏移，相机整体下移使场景上移居中
    let camDist = 6;
    let stageShift = 0;
    let activeFrame = FRAME;
    const computeFraming = () => {
      const cw = width();
      const ch = height();
      // 用 offset* 而非 getBoundingClientRect：不受滚动时 framer-motion 缩放 transform 的影响。
      // 画布层 absolute inset-0 铺满 section，取景区的 offsetParent 同为该 section。
      const stage = container.closest('section')?.querySelector<HTMLElement>('[data-hero-stage]');
      const hasStage = !!stage && stage.offsetHeight > 80 && stage.offsetWidth > 80;
      const stageH = hasStage && stage ? stage.offsetHeight : ch;
      const stageW = hasStage && stage ? stage.offsetWidth : cw;
      const stageCy = hasStage && stage ? stage.offsetTop + stage.offsetHeight / 2 : ch / 2;
      const visH = Math.max((2 * activeFrame.radiusV * ch) / stageH, (2 * activeFrame.radiusH * ch) / stageW);
      camDist = visH / (2 * tanHalfFov);
      stageShift = ((ch / 2 - stageCy) * visH) / ch;
    };
    computeFraming();
    camera.position.set(0, -stageShift, camDist);

    // ---- HDR 后处理管线 ----
    const composerTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: isMobile ? 2 : 4,
    });
    const composer = new EffectComposer(renderer, composerTarget);
    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width() * dpr, height() * dpr),
      BLOOM.strength,
      BLOOM.radius,
      BLOOM.threshold,
    );
    const outputPass = new OutputPass();
    // ASCII 着色器模式：置于 OutputPass 之后；关闭时 composer 跳过它，OutputPass 直接上屏
    const asciiPass = new AsciiPostPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
    composer.addPass(asciiPass);
    composer.setPixelRatio(dpr);
    composer.setSize(width(), height());

    // ---- 场景内可折射背景层 ----
    const backdropZ = -2.35;
    // 背景平面以世界原点（= 取景区中心）为中心，STOPLESSLAB 因此始终位于模型正后方；
    // 平面需覆盖下移后的视锥，故高度额外加上 2 × stageShift。返回平面宽高比用于绘制纹理。
    const backdropPlaneSize = () => {
      const visH = 2 * tanHalfFov * (camDist - backdropZ) * 1.14;
      return { w: visH * camera.aspect, h: visH + 2 * Math.abs(stageShift) };
    };
    let backdropAspect = backdropPlaneSize().w / backdropPlaneSize().h;
    const backdropUniforms: BackdropUniforms = {
      uBackdrop: { value: createRefractableBackdropTexture(backdropAspect) },
      uBackdropZ: { value: backdropZ },
      uBackdropCenter: { value: new THREE.Vector2() },
      uBackdropSize: { value: new THREE.Vector2(1, 1) },
      uExposure: { value: EXPOSURE },
    };
    backdropUniforms.uBackdrop.value.anisotropy = Math.min(8, maxAnisotropy);
    const backdropGeo = new THREE.PlaneGeometry(1, 1);
    const backdropMat = createBackdropMaterial(backdropUniforms);
    const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
    backdropMesh.position.z = backdropZ;
    scene.add(backdropMesh);

    const fitBackdropToFrustum = () => {
      const { w, h } = backdropPlaneSize();
      backdropMesh.scale.set(w, h, 1);
      backdropUniforms.uBackdropSize.value.set(w, h);
      return w / h;
    };
    fitBackdropToFrustum();

    // ---- 氛围微星尘 ----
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

    // ---- 动态点光源 ----
    const lightBlue = new THREE.PointLight('#38bdf8', 22, 18);
    const lightViolet = new THREE.PointLight('#8b5cf6', 20, 18);
    const lightMagenta = new THREE.PointLight('#e879f9', 12, 16);
    const rimLight = new THREE.DirectionalLight('#ffffff', 2.0);
    rimLight.position.set(4, 6, 5);
    scene.add(lightBlue, lightViolet, lightMagenta, rimLight);

    // ---- 模型容器：新模型着色器编译完成后再替换，避免切换黑屏 / 卡顿 ----
    const rootModelGroup = new THREE.Group();
    scene.add(rootModelGroup);

    const rigCtx: RigBuildContext = { isMobile, particleTex, backdrop: backdropUniforms };
    let currentRig: ActiveModelRig | null = null;
    let switchToken = 0;
    let disposed = false;
    let perfWarmup = PERF_WARMUP_FRAMES;

    // 加载提示：首个模型渲染出第一帧后才淡出；切换模型时编译超过 150ms 才显示轻量提示，避免闪烁
    let revealPending = false;
    let switchHintTimer = 0;
    let baseBloomStrength = BLOOM.strength;
    let audioSmooth = 0;

    const commitRig = (next: ActiveModelRig, token: number) => {
      if (disposed || token !== switchToken) {
        next.dispose();
        return;
      }
      window.clearTimeout(switchHintTimer);
      setSwitching(false);
      if (!currentRig) revealPending = true;
      if (currentRig) {
        rootModelGroup.remove(currentRig.group);
        currentRig.dispose();
      }
      currentRig = next;
      rootModelGroup.add(next.group);
      baseBloomStrength = next.bloom?.strength ?? BLOOM.strength;
      bloomPass.strength = baseBloomStrength;
      bloomPass.radius = next.bloom?.radius ?? BLOOM.radius;
      const nextFrame = next.frame ?? FRAME;
      if (nextFrame.radiusV !== activeFrame.radiusV || nextFrame.radiusH !== activeFrame.radiusH) {
        // 换取景半径：相机距离直接跳到位（背景平面同步铺满视锥，屏幕上背景不变，新模型本身就在缩放入场）
        activeFrame = nextFrame;
        computeFraming();
        fitBackdropToFrustum();
        camera.position.z = camDist;
        camera.position.y = -stageShift;
      }
      rootModelGroup.scale.setScalar(0.84);
      perfWarmup = PERF_WARMUP_FRAMES;
    };

    const mountModel = (id: HeroModelId) => {
      const token = ++switchToken;
      const next = buildHeroModelRig(id, rigCtx, maxAnisotropy);
      if (currentRig) {
        window.clearTimeout(switchHintTimer);
        switchHintTimer = window.setTimeout(() => {
          if (!disposed && token === switchToken) setSwitching(true);
        }, 150);
      }
      // 首个模型同样异步编译：编译期间主线程不被阻塞，加载动效保持流畅，背景层先行显示
      renderer.compileAsync(next.group, camera, scene).then(
        () => commitRig(next, token),
        () => commitRig(next, token),
      );
    };

    setLoadStage('compile');
    mountModel(modelIdRef.current);
    switchModelFnRef.current = (id) => mountModel(id);

    // ---- 拖拽惯性与鼠标视差 ----
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;
    let velX = 0;
    let velY = 0;
    let pointerNormX = 0;
    let pointerNormY = 0;
    let pointerInside = false;
    let isVisible = true;
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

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
      const nx = (e.clientX - rect.left) / Math.max(rect.width, 1);
      const ny = (e.clientY - rect.top) / Math.max(rect.height, 1);
      pointerInside = nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1;
      pointerNormX = nx * 2 - 1;
      pointerNormY = -(ny * 2 - 1);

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
        const nextVisible = entries[0]?.isIntersecting ?? true;
        if (nextVisible && !isVisible) perfWarmup = PERF_WARMUP_FRAMES;
        isVisible = nextVisible;
      },
      { threshold: 0.02 },
    );
    observer.observe(container);

    // ---- 尺寸：渲染尺寸立即同步，背景纹理重绘做防抖 ----
    let backdropTimer = 0;
    const rebuildBackdropTexture = () => {
      const nextTex = createRefractableBackdropTexture(backdropAspect);
      nextTex.anisotropy = Math.min(8, maxAnisotropy);
      const prev = backdropUniforms.uBackdrop.value;
      backdropUniforms.uBackdrop.value = nextTex;
      prev.dispose();
    };

    const applySize = () => {
      const w = width();
      const h = height();
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      computeFraming();
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      const nextAspect = fitBackdropToFrustum();
      // 平面比例明显变化时才重绘背景纹理（防抖），避免文字被拉伸
      if (Math.abs(nextAspect / backdropAspect - 1) > 0.02) {
        backdropAspect = nextAspect;
        window.clearTimeout(backdropTimer);
        backdropTimer = window.setTimeout(rebuildBackdropTexture, 220);
      }
    };

    // 画布与取景区任一尺寸变化（窗口缩放、字体加载、布局变化）都重新取景
    const resizeObserver = new ResizeObserver(() => applySize());
    resizeObserver.observe(container);
    const stageEl = container.closest('section')?.querySelector<HTMLElement>('[data-hero-stage]');
    if (stageEl) resizeObserver.observe(stageEl);

    // ---- 渲染循环 ----
    if (captureFnRef) {
      captureFnRef.current = () => {
        try {
          // 导出前按当前偏好同步 ASCII 状态，保证壁纸与所见一致
          const tune = tuningRef.current;
          asciiPass.enabled = tune.asciiMode;
          if (tune.asciiMode) {
            asciiPass.update({
              cellSize: tune.asciiCellSize,
              dpr,
              palette: tune.asciiPalette,
              edgeBoost: tune.asciiEdgeBoost,
              surfaceMix: tune.asciiSurfaceMix,
              audioPulse: 0,
            });
          }
          composer.render(0);
          return renderer.domElement.toDataURL('image/png');
        } catch {
          return null;
        }
      };
    }

    const clock = new THREE.Clock();
    let rafId = 0;
    let perfTime = 0;
    let perfFrames = 0;

    // 全屏弹窗（工具工作台等）盖住页面时完全停掉渲染循环，关闭后从暂停处继续（动画时间不跳变）
    let scenePaused = isScenePaused();
    const offScenePause = onScenePauseChange((paused) => {
      scenePaused = paused;
      if (!paused && rafId === 0 && !disposed) {
        clock.elapsedTime -= clock.getDelta();
        perfWarmup = PERF_WARMUP_FRAMES;
        animate();
      }
    });

    // 切回标签页时：动画从离开处接着播（不跳一大段），并让性能监测重新预热，避免把这一帧算作掉帧
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      clock.elapsedTime -= clock.getDelta();
      perfWarmup = PERF_WARMUP_FRAMES;
    };
    document.addEventListener('visibilitychange', onVisibility);

    const animate = () => {
      if (scenePaused || disposed) {
        rafId = 0;
        return;
      }
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.1);
      if (!isVisible) return;

      const t = clock.elapsedTime;

      // 动态分辨率：持续掉帧时逐级降低像素比（只降不升，避免来回抖动）
      if (perfWarmup > 0) {
        perfWarmup--;
      } else {
        perfTime += dt;
        perfFrames++;
        if (perfFrames >= 90) {
          if (perfTime / perfFrames > 1 / 42 && dpr > 1) {
            dpr = Math.max(1, dpr - 0.25);
            applySize();
            perfWarmup = PERF_WARMUP_FRAMES;
          }
          perfTime = 0;
          perfFrames = 0;
        }
      }

      // 声画联动 + 实时光学参数调校（零 WebGL 重建）
      const tune = tuningRef.current;
      renderer.toneMappingExposure = tune.exposure;
      backdropUniforms.uExposure.value = tune.exposure;
      const rawAudio = !reducedMotion && getAudioEnergyRef.current ? getAudioEnergyRef.current() : 0;
      audioSmooth += (rawAudio - audioSmooth) * 0.12;
      const targetScale = 1 + audioSmooth * 0.048;

      const s = rootModelGroup.scale.x + (targetScale - rootModelGroup.scale.x) * 0.1;
      rootModelGroup.scale.setScalar(s);

      if (!isDragging) {
        rootModelGroup.rotation.y += velY;
        rootModelGroup.rotation.x += velX;
        velX *= 0.93;
        velY *= 0.93;
        if (autoRotateRef.current && !reducedMotion) {
          rootModelGroup.rotation.y += (0.0032 + audioSmooth * 0.0035) * tune.orbitSpeed;
        }
      }

      // 鼠标视差：相机微移 + 背景反向微移，增强前景玻璃与背景文字的光学景深
      // 相机整体下移 stageShift，使场景中心落在取景区中心；视差幅度随相机距离等比放大
      const parallax = camDist / 6;
      camera.position.x += (pointerNormX * 0.42 * parallax - camera.position.x) * 0.05;
      camera.position.y += (pointerNormY * 0.25 * parallax - stageShift - camera.position.y) * 0.05;
      camera.position.z += (camDist - camera.position.z) * 0.12;
      camera.lookAt(0, -stageShift, 0);
      backdropMesh.position.x = -camera.position.x * 0.3;
      backdropMesh.position.y = -(camera.position.y + stageShift) * 0.3;
      backdropUniforms.uBackdropCenter.value.set(backdropMesh.position.x, backdropMesh.position.y);

      if (!reducedMotion) {
        rootModelGroup.position.y = Math.sin(t * 0.95) * 0.09;
        stars.rotation.y += dt * (0.03 + audioSmooth * 0.14);
        lightBlue.intensity = 22 + audioSmooth * 18;
        lightViolet.intensity = 20 + audioSmooth * 15;
        lightMagenta.intensity = 12 + audioSmooth * 14;
        bloomPass.strength = Math.max(0, baseBloomStrength + tune.bloomBoost + audioSmooth * 0.24);
        lightBlue.position.set(Math.cos(t * 0.7) * 4.6, Math.sin(t * 0.5) * 2.5, 3.6);
        lightViolet.position.set(Math.sin(t * 0.6) * 4.6, Math.cos(t * 0.4) * 3.0, -2.2);
        lightMagenta.position.set(Math.cos(t * 0.45 + 1.5) * 3.8, -2.6, Math.sin(t * 0.55) * 3.6);
      } else {
        bloomPass.strength = Math.max(0, baseBloomStrength + tune.bloomBoost);
      }

      // ASCII 模式热切换：enabled 决定 composer 是否经过该 Pass；dpr 可能已被动态降档，每帧重算格尺寸
      asciiPass.enabled = tune.asciiMode;
      if (tune.asciiMode) {
        asciiPass.update({
          cellSize: tune.asciiCellSize,
          dpr,
          palette: tune.asciiPalette,
          edgeBoost: tune.asciiEdgeBoost,
          surfaceMix: tune.asciiSurfaceMix,
          audioPulse: audioSmooth,
        });
      }

      camera.updateMatrixWorld();
      scene.updateMatrixWorld();
      let pointerRay: THREE.Ray | null = null;
      if (pointerInside && !isDragging) {
        pointerNdc.set(pointerNormX, pointerNormY);
        raycaster.setFromCamera(pointerNdc, camera);
        pointerRay = raycaster.ray;
      }
      currentRig?.update({ t, reducedMotion, pixelRatio: dpr, camera, pointerRay });

      composer.render(dt);
      if (revealPending) {
        revealPending = false;
        setLoadStage('ready');
      }
    };

    animate();

    return () => {
      disposed = true;
      if (captureFnRef) captureFnRef.current = null;
      window.clearTimeout(switchHintTimer);
      switchModelFnRef.current = null;
      window.cancelAnimationFrame(rafId);
      offScenePause();
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearTimeout(backdropTimer);
      observer.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('pointerdown', onPointerDown);

      currentRig?.dispose();
      backdropGeo.dispose();
      backdropMat.dispose();
      backdropUniforms.uBackdrop.value.dispose();
      starGeo.dispose();
      starMat.dispose();
      particleTex.dispose();
      envTarget.dispose();
      renderPass.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      asciiPass.dispose();
      composer.dispose();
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

  const loaderProps =
    loadStage === 'init'
      ? { progress: 0.45, ceiling: 0.62, label: '初始化渲染管线' }
      : { progress: loadStage === 'ready' ? 1 : 0.68, ceiling: 0.94, label: loadStage === 'ready' ? '就绪' : '编译光学着色器' };

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        onMouseEnter={() => onPointerHoverChange?.(true)}
        onMouseLeave={() => onPointerHoverChange?.(false)}
        className={`h-full w-full select-none transition-opacity duration-700 [mask-image:linear-gradient(to_bottom,black_78%,transparent_100%)] ${
          loadStage === 'ready' ? 'opacity-100' : 'opacity-90'
        }`}
        aria-label="可拖拽旋转的 3D 半透明折射主视觉雕塑"
        aria-busy={loadStage !== 'ready'}
      />

      <AnimatePresence>
        {loadStage !== 'ready' && (
          <motion.div
            key="hero-loader"
            initial={false}
            exit={{ opacity: 0, scale: 1.08, filter: 'blur(6px)' }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <HeroLoader {...loaderProps} />
          </motion.div>
        )}
        {loadStage === 'ready' && switching && (
          <motion.div
            key="hero-switching"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <HeroLoader compact progress={0} ceiling={0} label="切换模型" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
