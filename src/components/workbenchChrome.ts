/**
 * 工具工作台与工具之间的排版约定：
 * - focus：专注模式（隐藏工作台标题栏、右侧工具列表和四周留白，工具铺满窗口）
 * 不在工作台里渲染时 context 为 null，工具应隐藏相关按钮。
 */
import { createContext, useContext } from 'react';

export interface WorkbenchChrome {
  focus: boolean;
  setFocus: (next: boolean | ((prev: boolean) => boolean)) => void;
}

export const WorkbenchChromeContext = createContext<WorkbenchChrome | null>(null);

export const useWorkbenchChrome = (): WorkbenchChrome | null => useContext(WorkbenchChromeContext);
