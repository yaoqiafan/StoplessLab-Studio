import React from 'react';
import {
  BookMarked,
  Braces,
  Clock,
  Cpu,
  FileCode2,
  Image as ImageIcon,
  Palette,
  PenTool,
  Timer,
  Waves,
} from 'lucide-react';
import type { ToolCategory, ToolIconId } from './types';

export const ToolIcon: React.FC<{ icon: ToolIconId; className?: string }> = ({
  icon,
  className = 'h-4 w-4',
}) => {
  switch (icon) {
    case 'cpu':
      return <Cpu className={className} />;
    case 'braces':
      return <Braces className={className} />;
    case 'image':
      return <ImageIcon className={className} />;
    case 'palette':
      return <Palette className={className} />;
    case 'clock':
      return <Clock className={className} />;
    case 'timer':
      return <Timer className={className} />;
    case 'book':
      return <BookMarked className={className} />;
    case 'pen':
      return <PenTool className={className} />;
    case 'reader':
      return <FileCode2 className={className} />;
    case 'waves':
      return <Waves className={className} />;
  }
};

export function getCategoryAccent(category: ToolCategory): {
  iconBox: string;
  badge: string;
} {
  switch (category) {
    case 'industrial':
      return {
        iconBox: 'border-sky-400/30 bg-sky-500/12 text-sky-300',
        badge: 'border-sky-400/25 bg-sky-500/10 text-sky-200',
      };
    case 'dev':
      return {
        iconBox: 'border-indigo-400/30 bg-indigo-500/12 text-indigo-300',
        badge: 'border-indigo-400/25 bg-indigo-500/10 text-indigo-200',
      };
    case 'design':
      return {
        iconBox: 'border-violet-400/30 bg-violet-500/12 text-violet-300',
        badge: 'border-violet-400/25 bg-violet-500/10 text-violet-200',
      };
    case 'focus':
      return {
        iconBox: 'border-emerald-400/30 bg-emerald-500/12 text-emerald-300',
        badge: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
      };
  }
}
