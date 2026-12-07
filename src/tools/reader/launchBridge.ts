/**
 * PWA File Handling API (window.launchQueue) 桥接层
 * - 当用户将本站安装为本地 PWA 并设为默认应用后，双击系统文件会通过 launchQueue 传入 FileSystemFileHandle[]
 * - 由于阅读器组件按需懒加载，本桥接层在 App 顶层常驻监听，先缓冲句柄并唤起阅读器，挂载后无缝消费
 */

export interface ReaderFileHandle {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable?: () => Promise<{
    write: (data: Blob | BufferSource | string) => Promise<void>;
    close: () => Promise<void>;
  }>;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

export interface ReaderDirectoryHandle {
  kind: 'directory';
  name: string;
  values: () => AsyncIterable<ReaderFileHandle | ReaderDirectoryHandle>;
}

interface LaunchParams {
  targetURL?: string;
  files?: ReadonlyArray<ReaderFileHandle>;
}

interface LaunchQueue {
  setConsumer: (consumer: (launchParams: LaunchParams) => void | Promise<void>) => void;
}

declare global {
  interface Window {
    launchQueue?: LaunchQueue;
    showOpenFilePicker?: (options?: {
      multiple?: boolean;
      excludeAcceptAllOption?: boolean;
      types?: Array<{ description?: string; accept: Record<string, string[]> }>;
    }) => Promise<ReaderFileHandle[]>;
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: Array<{ description?: string; accept: Record<string, string[]> }>;
    }) => Promise<ReaderFileHandle>;
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<ReaderDirectoryHandle>;
  }
}

type LaunchListener = (handles: ReaderFileHandle[]) => void;

const pendingQueue: ReaderFileHandle[] = [];
const listeners = new Set<LaunchListener>();
let bridgeInitialized = false;

export function isPwaFileHandlingSupported(): boolean {
  return typeof window !== 'undefined' && 'launchQueue' in window;
}

export function isFileSystemPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
}

export function enqueueLaunchedHandles(handles: ReaderFileHandle[]): void {
  if (!handles.length) return;
  if (listeners.size > 0) {
    listeners.forEach((fn) => fn(handles));
  } else {
    pendingQueue.push(...handles);
  }
}

/**
 * 在 App 启动阶段注册一次，监听系统通过「打开方式 / 双击默认应用」传入的文件句柄
 */
export function initPwaFileLaunchBridge(onOpenReader: () => void): void {
  if (bridgeInitialized || typeof window === 'undefined') return;
  bridgeInitialized = true;

  if (!window.launchQueue?.setConsumer) return;
  window.launchQueue.setConsumer((launchParams) => {
    const files = launchParams?.files ? Array.from(launchParams.files) : [];
    if (files.length === 0) return;
    onOpenReader();
    enqueueLaunchedHandles(files);
  });
}

/**
 * 阅读器面板挂载时订阅：立刻消费启动期暂存的文件句柄，并持续监听后续 focus-existing 传入的新文件
 */
export function subscribeLaunchedFiles(listener: LaunchListener): () => void {
  listeners.add(listener);
  if (pendingQueue.length > 0) {
    const batch = pendingQueue.splice(0, pendingQueue.length);
    window.setTimeout(() => listener(batch), 0);
  }
  return () => {
    listeners.delete(listener);
  };
}
