import type React from 'react';

export type ToolCategory = 'industrial' | 'dev' | 'design' | 'focus';

export type ToolIconId = 'cpu' | 'braces' | 'image' | 'palette' | 'clock' | 'timer' | 'book' | 'pen';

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
  /** 每个工具独立按需懒加载，首页不产生额外首屏负担 */
  component: React.LazyExoticComponent<React.ComponentType<ToolPanelProps>>;
}
