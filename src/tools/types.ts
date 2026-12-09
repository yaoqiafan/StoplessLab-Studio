import type React from 'react';

export type ToolCategory = 'industrial' | 'dev' | 'design' | 'focus';

export type ToolIconId =
  | 'cpu'
  | 'braces'
  | 'image'
  | 'palette'
  | 'clock'
  | 'timer'
  | 'book'
  | 'pen'
  | 'reader'
  | 'waves';

export interface ToolPanelProps {
  onNotify: (msg: string) => void;
}

export interface ToolDefinition {
  id: string;
  category: ToolCategory;
  icon: ToolIconId;
  badge: string;
  name: string;
  nameEn: string;
  shortDesc: string;
  shortDescEn: string;
  keywords: string[];
  /** 紧凑留白：工作台内边距从 24px 缩到 12px（编辑器类工具，把空间留给内容） */
  dense?: boolean;
  /** 每个工具独立按需懒加载，首页不产生额外首屏负担 */
  component: React.LazyExoticComponent<React.ComponentType<ToolPanelProps>>;
}
