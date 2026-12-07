/**
 * Esc 层级：弹层（命令面板、下拉菜单等）打开时登记一层，按 Esc 只关闭「最后打开的那一层」，
 * 并阻止事件继续传播，不会穿透关掉下面的工作台 / 弹窗。
 *
 * 用一个共享的 window 捕获阶段监听器 + 栈，保证无论注册先后，总是最上层先响应。
 */
import { useEffect, useRef } from 'react';

type Layer = { close: () => void };
const stack: Layer[] = [];
let listening = false;

function onKeyDownCapture(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
  const top = stack[stack.length - 1];
  if (!top) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  top.close();
}

function push(layer: Layer): () => void {
  stack.push(layer);
  if (!listening && typeof window !== 'undefined') {
    window.addEventListener('keydown', onKeyDownCapture, true);
    listening = true;
  }
  return () => {
    const i = stack.lastIndexOf(layer);
    if (i >= 0) stack.splice(i, 1);
    if (stack.length === 0 && listening) {
      window.removeEventListener('keydown', onKeyDownCapture, true);
      listening = false;
    }
  };
}

/** active 为 true 期间，按 Esc 调用 onEscape（且只有最上层会收到） */
export function useEscapeLayer(active: boolean, onEscape: () => void): void {
  const ref = useRef(onEscape);
  ref.current = onEscape;
  useEffect(() => {
    if (!active) return;
    return push({ close: () => ref.current() });
  }, [active]);
}
