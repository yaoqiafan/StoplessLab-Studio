import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 纯 Web Audio API 合成的柔和暗黑氛围和弦音景（0KB 音频文件，秒级响应）
 * 内置 AnalyserNode 实时暴露音频能量与频谱柱，供首屏 3D 光学雕塑与 Bento 频谱卡声画联动。
 */
export function useAmbientAudio() {
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const analyserGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const freqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const oscsRef = useRef<OscillatorNode[]>([]);

  const stop = useCallback(() => {
    const ctx = ctxRef.current;
    const gain = masterGainRef.current;
    const aGain = analyserGainRef.current;
    if (ctx && gain) {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, 0.25);
      if (aGain) {
        aGain.gain.cancelScheduledValues(now);
        aGain.gain.setTargetAtTime(0.0001, now, 0.18);
      }
      const oscsToStop = [...oscsRef.current];
      window.setTimeout(() => {
        oscsToStop.forEach((o) => {
          try {
            o.stop();
            o.disconnect();
          } catch {
            // ignore already stopped
          }
        });
      }, 900);
      oscsRef.current = [];
    }
    playingRef.current = false;
    setPlaying(false);
  }, []);

  const start = useCallback(() => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = ctxRef.current ?? new AudioCtx();
    ctxRef.current = ctx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(0.055, ctx.currentTime + 1.4);

    // 独立分析器支路（不直接输出至扬声器，确保柔和音量下也能输出饱满清晰的 FFT 能量）
    const analyserGain = ctx.createGain();
    analyserGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    analyserGain.gain.exponentialRampToValueAtTime(0.85, ctx.currentTime + 1.2);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.82;
    analyser.minDecibels = -86;
    analyser.maxDecibels = -18;
    analyserRef.current = analyser;
    freqDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480, ctx.currentTime);
    filter.Q.setValueAtTime(2.0, ctx.currentTime);

    // 缓慢呼吸的低频滤波器调制
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.setValueAtTime(0.14, ctx.currentTime);
    lfoGain.gain.setValueAtTime(240, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    // 柔和脉冲包络调制（赋予声画呼吸律动感）
    const pulseLfo = ctx.createOscillator();
    const pulseDepth = ctx.createGain();
    pulseLfo.frequency.setValueAtTime(0.72, ctx.currentTime);
    pulseDepth.gain.setValueAtTime(0.14, ctx.currentTime);
    pulseLfo.connect(pulseDepth);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    filter.connect(analyserGain);
    analyserGain.connect(analyser);

    masterGainRef.current = masterGain;
    analyserGainRef.current = analyserGain;

    // Dm9 梦幻深空和弦 (D2, A2, F3, C4, E4, A4)
    const freqs = [73.42, 110.0, 174.61, 261.63, 329.63, 440.0];
    const created: OscillatorNode[] = [lfo, pulseLfo];

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.detune.setValueAtTime((idx - 2.5) * 4.5, ctx.currentTime);
      oscGain.gain.setValueAtTime(idx < 2 ? 0.34 : idx < 4 ? 0.18 : 0.11, ctx.currentTime);
      if (idx === 1 || idx === 3) {
        pulseDepth.connect(oscGain.gain);
      }
      osc.connect(oscGain);
      oscGain.connect(filter);
      osc.start();
      created.push(osc);
    });
    pulseLfo.start();

    oscsRef.current = created;
    playingRef.current = true;
    setPlaying(true);
  }, []);

  const toggle = useCallback(() => {
    if (playingRef.current) {
      stop();
    } else {
      start();
    }
  }, [start, stop]);

  /** 读取平滑归一化音频总能量 [0, 1]（零 GC 分配，供 Three.js rAF 循环直接调用） */
  const getAudioEnergy = useCallback((): number => {
    if (!playingRef.current) return 0;
    const analyser = analyserRef.current;
    const buf = freqDataRef.current;
    if (!analyser || !buf) return 0;
    analyser.getByteFrequencyData(buf);
    let sum = 0;
    const bins = Math.min(20, buf.length);
    for (let i = 0; i < bins; i++) {
      sum += buf[i];
    }
    return Math.min(1, sum / (bins * 255) * 1.45);
  }, []);

  /** 读取 24 根实时频谱柱归一化高度 [0.16, 1.0]，返回整体能量 */
  const sampleFrequencyBars = useCallback((out: Float32Array): number => {
    const count = out.length;
    if (!playingRef.current) {
      for (let i = 0; i < count; i++) out[i] = 0.28;
      return 0;
    }
    const analyser = analyserRef.current;
    const buf = freqDataRef.current;
    if (!analyser || !buf) {
      for (let i = 0; i < count; i++) out[i] = 0.32;
      return 0;
    }
    analyser.getByteFrequencyData(buf);
    const maxBin = Math.min(34, buf.length);
    let sum = 0;
    for (let i = 0; i < count; i++) {
      // 对称镜像映射低频居中、泛音向两侧铺展，呈现优雅的声波雕塑曲线
      const distFromCenter = Math.abs(i - (count - 1) / 2) / ((count - 1) / 2);
      const binIdx = Math.min(maxBin - 1, Math.floor(distFromCenter * (maxBin - 2)));
      const raw = (buf[binIdx] + buf[Math.min(maxBin - 1, binIdx + 1)]) * 0.5 / 255;
      const shaped = Math.min(1, 0.2 + Math.pow(raw, 0.85) * 0.92);
      out[i] = shaped;
      sum += raw;
    }
    return Math.min(1, (sum / count) * 1.4);
  }, []);

  useEffect(() => {
    return () => {
      oscsRef.current.forEach((o) => {
        try {
          o.stop();
        } catch {
          // ignore
        }
      });
      void ctxRef.current?.close();
    };
  }, []);

  return { playing, toggle, getAudioEnergy, sampleFrequencyBars };
}
