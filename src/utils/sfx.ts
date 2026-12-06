import { useSyncExternalStore } from 'react';
import { loadUserPrefs, saveUserPrefs } from './userPrefs';

const SFX_STORAGE_KEY = 'stopless_sfx_enabled_v1';

let sfxEnabled = false;
if (typeof window !== 'undefined') {
  sfxEnabled = loadUserPrefs().sfxEnabled;
}

const listeners = new Set<() => void>();
let sharedCtx: AudioContext | null = null;

function notify() {
  listeners.forEach((fn) => fn());
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx) {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function getSfxEnabled(): boolean {
  return sfxEnabled;
}

export function setSfxEnabled(next: boolean): void {
  if (sfxEnabled === next) return;
  sfxEnabled = next;
  saveUserPrefs({ sfxEnabled: next });
  try {
    window.localStorage.setItem(SFX_STORAGE_KEY, next ? '1' : '0');
  } catch {
    // ignore storage quota errors
  }
  notify();
  if (next) {
    playTone({ freqStart: 780, freqEnd: 1180, duration: 0.045, gain: 0.04, type: 'sine' });
  }
}

export function toggleSfx(): boolean {
  const next = !sfxEnabled;
  setSfxEnabled(next);
  return next;
}

export function useSfxEnabled(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => sfxEnabled,
    () => false,
  );
}

interface ToneSpec {
  freqStart: number;
  freqEnd: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
  delay?: number;
}

function playTone({
  freqStart,
  freqEnd,
  duration,
  gain,
  type = 'sine',
  delay = 0,
}: ToneSpec): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const amp = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2600, now);

  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(gain, now + 0.004);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.015);
}

/**
 * 陶瓷微触觉程序化音效引擎（0 KB 外部音频，纯 WebAudio 实时合成，默认静音）
 */
export const sfx = {
  /** 极轻微陶瓷按键轻嗒 */
  tap() {
    if (!sfxEnabled) return;
    playTone({ freqStart: 1080, freqEnd: 560, duration: 0.026, gain: 0.032, type: 'triangle' });
  },

  /** 选项卡 / 模式切换双微音 */
  switch() {
    if (!sfxEnabled) return;
    playTone({ freqStart: 820, freqEnd: 1120, duration: 0.032, gain: 0.032, type: 'sine' });
  },

  /** 弹窗展开 / FSM 触发弹簧轻弹 */
  pop() {
    if (!sfxEnabled) return;
    playTone({ freqStart: 420, freqEnd: 780, duration: 0.048, gain: 0.038, type: 'sine' });
  },

  /** 复制成功 / 操作完成的温润双和声 */
  success() {
    if (!sfxEnabled) return;
    playTone({ freqStart: 784, freqEnd: 880, duration: 0.075, gain: 0.036, type: 'sine' });
    playTone({
      freqStart: 1174.66,
      freqEnd: 1318.5,
      duration: 0.13,
      gain: 0.034,
      type: 'sine',
      delay: 0.055,
    });
  },

  /** 能量脉冲点赞晶振音（连击时音高柔和递增） */
  pulse(combo = 0) {
    if (!sfxEnabled) return;
    const step = Math.min(combo, 10);
    const ratio = Math.pow(2, step / 14);
    playTone({
      freqStart: 660 * ratio,
      freqEnd: 990 * ratio,
      duration: 0.095,
      gain: 0.04,
      type: 'sine',
    });
    playTone({
      freqStart: 1320 * ratio,
      freqEnd: 1480 * ratio,
      duration: 0.11,
      gain: 0.02,
      type: 'triangle',
      delay: 0.02,
    });
  },

  /** 报警 / 联锁拦截低频提示 */
  guard() {
    if (!sfxEnabled) return;
    playTone({ freqStart: 260, freqEnd: 180, duration: 0.09, gain: 0.042, type: 'triangle' });
  },
};
