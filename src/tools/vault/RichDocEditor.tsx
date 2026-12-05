import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import CodeBlock from '@tiptap/extension-code-block';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import {
  EditorContent,
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  type Editor,
  type NodeViewProps,
} from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  CheckSquare,
  Code,
  Code2,
  Columns3,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  Redo2,
  RotateCcw,
  Rows3,
  Strikethrough,
  Table2,
  Trash2,
  Undo2,
  Workflow,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MermaidDiagram } from '../../components/MermaidDiagram';
import { useLocale } from '../../i18n/LocaleContext';
import {
  markdownToEditorHtml,
  normalizeMarkdownForCompare,
  tiptapJsonToMarkdown,
  type EditorJsonNode,
} from './markdownBridge';
import type { VaultNote, VaultProject } from './types';

export interface InsertedLocalImage {
  alt: string;
  vaultSrc: string;
  blobUrl: string;
}

interface RichDocEditorProps {
  noteId: string;
  markdown: string;
  assetUrls: Record<string, string>;
  resolveImageSrc: (rawSrc: string) => string | null;
  allNotes: VaultNote[];
  projects: VaultProject[];
  insertingImg: boolean;
  onChangeMarkdown: (nextMarkdown: string) => void;
  onUploadLocalImages: (files: FileList | File[]) => Promise<InsertedLocalImage[]>;
  /** 笔记含文档模式无法无损保留的格式时，提示用户切换到 Markdown 源码模式 */
  onRequestMarkdownMode?: () => void;
}

/** 输入法（中文拼音等）正在组字时的按键不应触发菜单选择 */
function isImeComposing(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

/** 扩展图片节点：保留 data-vault-src 相对路径，预览显示本地 blob URL，保存时还原为 ../_assets/xxx.webp */
const VaultImageExtension = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      vaultSrc: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-vault-src'),
        renderHTML: (attrs) =>
          attrs.vaultSrc ? { 'data-vault-src': String(attrs.vaultSrc) } : {},
      },
    };
  },
});

/** 代码块可视化视图：普通代码显示语言标签，mermaid 块实时渲染可视化流程图并支持展开改源码 */
const VaultCodeBlockView: React.FC<NodeViewProps> = ({ node, updateAttributes }) => {
  const { pick } = useLocale();
  const lang = String(node.attrs.language ?? '');
  const isMermaid = lang.toLowerCase() === 'mermaid';
  const [editingMermaid, setEditingMermaid] = useState(false);

  return (
    <NodeViewWrapper className="my-3 overflow-hidden rounded-2xl border border-white/12 bg-[#040712]">
      <div
        contentEditable={false}
        className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] text-slate-300"
      >
        <div className="flex items-center gap-2">
          {isMermaid ? (
            <Workflow className="h-3.5 w-3.5 text-sky-300" />
          ) : (
            <Code2 className="h-3.5 w-3.5 text-indigo-300" />
          )}
          <select
            value={lang}
            onChange={(e) => updateAttributes({ language: e.target.value })}
            aria-label={pick('代码语言', 'Code language')}
            className="rounded border border-white/10 bg-black/50 px-1.5 py-0.5 font-mono-tabular text-[11px] text-sky-200 outline-none"
          >
            <option value="">plain</option>
            <option value="mermaid">mermaid (流程图)</option>
            <option value="csharp">csharp</option>
            <option value="typescript">typescript</option>
            <option value="javascript">javascript</option>
            <option value="python">python</option>
            <option value="json">json</option>
            <option value="sql">sql</option>
            <option value="bash">bash</option>
          </select>
        </div>

        {isMermaid && (
          <button
            type="button"
            onClick={() => setEditingMermaid((v) => !v)}
            className="rounded-lg border border-indigo-400/30 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-100 hover:bg-indigo-500/25 cursor-pointer"
          >
            {editingMermaid ? pick('收起源码', 'Hide Code') : pick('编辑图表源码', 'Edit Source')}
          </button>
        )}
      </div>

      {isMermaid && (
        <div contentEditable={false} className="p-2.5">
          <MermaidDiagram code={node.textContent} />
        </div>
      )}

      <pre
        className={`overflow-x-auto p-3.5 font-mono-tabular text-xs leading-relaxed text-sky-100 ${
          isMermaid && !editingMermaid ? 'hidden' : 'block'
        }`}
      >
        <NodeViewContent className="block font-mono-tabular" />
      </pre>
    </NodeViewWrapper>
  );
};

const VaultCodeBlockExtension = CodeBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(VaultCodeBlockView);
  },
});

interface SlashItem {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export const RichDocEditor: React.FC<RichDocEditorProps> = ({
  noteId,
  markdown,
  assetUrls,
  resolveImageSrc,
  allNotes,
  projects,
  insertingImg,
  onChangeMarkdown,
  onUploadLocalImages,
  onRequestMarkdownMode,
}) => {
  const { pick } = useLocale();
  const imageInputRef = useRef<HTMLInputElement>(null);
  const lastEmittedMdRef = useRef<string>(markdown);
  const lastNoteIdRef = useRef<string>(noteId);
  const resolveImageSrcRef = useRef(resolveImageSrc);
  resolveImageSrcRef.current = resolveImageSrc;
  const uploadHandlerRef = useRef(onUploadLocalImages);
  uploadHandlerRef.current = onUploadLocalImages;

  const [slashMenu, setSlashMenu] = useState<{
    query: string;
    from: number;
    to: number;
    activeIdx: number;
  } | null>(null);
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [, setSelectionTick] = useState(0);
  // 无损校验未通过（含无法保留的格式）时为 true：编辑器转为只读，绝不回写 Markdown
  const [lossy, setLossy] = useState(false);
  const lossyRef = useRef(false);
  const [slashPos, setSlashPos] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);

  /** 校验「Markdown -> 文档 -> Markdown」是否只存在纯排版差异 */
  const verifyLossless = useCallback((ed: Editor, md: string) => {
    const roundTrip = tiptapJsonToMarkdown(ed.getJSON() as EditorJsonNode);
    const ok = normalizeMarkdownForCompare(roundTrip) === normalizeMarkdownForCompare(md);
    lossyRef.current = !ok;
    setLossy(!ok);
    if (ed.isEditable !== ok) ed.setEditable(ok, false);
  }, []);

  const slashMenuRef = useRef(slashMenu);
  slashMenuRef.current = slashMenu;
  const editorRef = useRef<Editor | null>(null);

  const insertUploadedImagesIntoEditor = useCallback(
    (ed: Editor | null, imgs: InsertedLocalImage[]) => {
      if (!ed || imgs.length === 0) return;
      const chain = ed.chain().focus();
      for (const img of imgs) {
        chain.insertContent({
          type: 'image',
          attrs: {
            src: img.blobUrl,
            alt: img.alt,
            vaultSrc: img.vaultSrc,
          },
        });
      }
      chain.run();
    },
    [],
  );

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        // 下划线无标准 Markdown 语法，禁用以免保存时静默丢失
        underline: false,
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: { openOnClick: false },
      }),
      VaultCodeBlockExtension,
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({
        table: { resizable: false },
      }),
      VaultImageExtension.configure({
        allowBase64: true,
        inline: false,
      }),
      Placeholder.configure({
        placeholder: pick(
          '像 Word / 飞书文档一样直接写内容，输入 / 呼出快捷菜单，或按 Ctrl+V 粘贴截图...',
          'Write visually like a doc, type / for quick insert menu, or press Ctrl+V to paste screenshots...',
        ),
      }),
    ],
    content: markdownToEditorHtml(markdown, resolveImageSrc),
    onCreate: ({ editor: ed }) => {
      verifyLossless(ed, markdown);
    },
    onSelectionUpdate: () => {
      setSelectionTick((n) => n + 1);
    },
    onUpdate: ({ editor: ed }) => {
      if (lossyRef.current) return;
      const nextMd = tiptapJsonToMarkdown(ed.getJSON() as EditorJsonNode);
      if (nextMd !== lastEmittedMdRef.current) {
        lastEmittedMdRef.current = nextMd;
        onChangeMarkdown(nextMd);
      }

      // 检测是否正在输入 / 斜杠快捷菜单
      if (ed.isActive('codeBlock')) {
        setSlashMenu(null);
        return;
      }
      const { from, empty } = ed.state.selection;
      if (!empty) {
        setSlashMenu(null);
        return;
      }
      const $pos = ed.state.doc.resolve(from);
      const textBefore = $pos.parent.textBetween(0, $pos.parentOffset, '\0', '\0');
      const match = textBefore.match(/(?:^|\s)\/([^\s/]{0,16})$/);
      if (match) {
        const slashOffset = match[0].startsWith('/') ? match[0].length : match[0].length - 1;
        setSlashMenu((prev) => ({
          query: match[1] ?? '',
          from: from - slashOffset,
          to: from,
          activeIdx: prev && prev.query === (match[1] ?? '') ? prev.activeIdx : 0,
        }));
      } else {
        setSlashMenu(null);
      }
    },
    editorProps: {
      handlePaste: (_view, event) => {
        const items = event.clipboardData?.items;
        if (!items) return false;
        const imgFiles: File[] = [];
        for (const item of Array.from(items)) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) imgFiles.push(file);
          }
        }
        if (imgFiles.length === 0) return false;
        event.preventDefault();
        void uploadHandlerRef.current(imgFiles).then((inserted) => {
          insertUploadedImagesIntoEditor(editorRef.current, inserted);
        });
        return true;
      },
      handleDrop: (_view, event) => {
        const files = event.dataTransfer?.files;
        if (!files || files.length === 0) return false;
        const imgs = Array.from(files).filter((f) => f.type.startsWith('image/'));
        if (imgs.length === 0) return false;
        event.preventDefault();
        void uploadHandlerRef.current(imgs).then((inserted) => {
          insertUploadedImagesIntoEditor(editorRef.current, inserted);
        });
        return true;
      },
      handleClickOn: (_view, _pos, node) => {
        if (node.type.name === 'image') {
          const src = String(node.attrs.src ?? '');
          const alt = String(node.attrs.alt ?? '');
          if (src) {
            setZoom(1);
            setLightbox({ src, alt });
            return true;
          }
        }
        return false;
      },
    },
  });
  editorRef.current = editor;

  // 当切换笔记或外部改动了 Markdown（例如汇总页勾待办、快照回滚、源码模式编辑）时同步刷新文档视图
  useEffect(() => {
    if (!editor) return;
    const switchedNote = lastNoteIdRef.current !== noteId;
    if (switchedNote || markdown !== lastEmittedMdRef.current) {
      lastNoteIdRef.current = noteId;
      lastEmittedMdRef.current = markdown;
      const html = markdownToEditorHtml(markdown, resolveImageSrcRef.current);
      editor.commands.setContent(html, { emitUpdate: false });
      verifyLossless(editor, markdown);
      setSlashMenu(null);
    }
  }, [editor, markdown, noteId, verifyLossless]);

  // 本地图片 blob URL 异步就绪后，刷新文档中尚未显示的图片节点
  useEffect(() => {
    if (!editor) return;
    let changed = false;
    const tr = editor.state.tr;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'image' && node.attrs.vaultSrc) {
        const resolved = resolveImageSrcRef.current(String(node.attrs.vaultSrc));
        if (resolved && node.attrs.src !== resolved) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: resolved });
          changed = true;
        }
      }
    });
    if (changed) {
      tr.setMeta('addToHistory', false);
      // 仅刷新显示用的 blob 地址，不算用户编辑，不触发回写
      tr.setMeta('preventUpdate', true);
      editor.view.dispatch(tr);
    }
  }, [assetUrls, editor]);

  // 图片灯箱 Esc 独占捕获
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setLightbox(null);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)));
      } else if (e.key === '0') {
        setZoom(1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [lightbox]);

  const handleFileInputChange = async (files: FileList | null) => {
    if (!files || files.length === 0 || !editor) return;
    const inserted = await onUploadLocalImages(files);
    insertUploadedImagesIntoEditor(editor, inserted);
    if (imageInputRef.current) imageInputRef.current.value = '';
  };

  const slashItems = useMemo<SlashItem[]>(() => {
    if (!editor) return [];
    const clearTrigger = () => {
      const sm = slashMenuRef.current;
      if (sm) {
        editor.chain().focus().deleteRange({ from: sm.from, to: sm.to }).run();
      }
      setSlashMenu(null);
    };

    return [
      {
        id: 'h1',
        label: pick('大标题 (H1)', 'Heading 1'),
        hint: pick('主标题', 'Large title'),
        keywords: 'h1 biaoti 标题 大标题 heading',
        icon: Heading1,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleHeading({ level: 1 }).run();
        },
      },
      {
        id: 'h2',
        label: pick('章节标题 (H2)', 'Heading 2'),
        hint: pick('分节标题', 'Section title'),
        keywords: 'h2 zhangjie 章节 标题 heading',
        icon: Heading2,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleHeading({ level: 2 }).run();
        },
      },
      {
        id: 'h3',
        label: pick('小标题 (H3)', 'Heading 3'),
        hint: pick('子标题', 'Subheading'),
        keywords: 'h3 xiaobiaoti 小标题 heading',
        icon: Heading3,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleHeading({ level: 3 }).run();
        },
      },
      {
        id: 'task',
        label: pick('待办清单', 'Task Checklist'),
        hint: pick('可点击打勾，自动进汇总', 'Syncs to Rollup'),
        keywords: 'todo task daiban 待办 清单 复选框',
        icon: CheckSquare,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleTaskList().run();
        },
      },
      {
        id: 'table',
        label: pick('可视化表格 (3×3)', 'Visual Table (3×3)'),
        hint: pick('直接点格子填内容', 'Editable grid'),
        keywords: 'table biaoge 表格 点表 excel',
        icon: Table2,
        run: () => {
          clearTrigger();
          editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
        },
      },
      {
        id: 'image',
        label: pick('插入本地图片', 'Insert Local Image'),
        hint: pick('自动压 WebP · 0 上云', 'Local WebP'),
        keywords: 'img image tupian 图片 插图 截图',
        icon: ImagePlus,
        run: () => {
          clearTrigger();
          imageInputRef.current?.click();
        },
      },
      {
        id: 'bullet',
        label: pick('无序列表', 'Bullet List'),
        hint: pick('要点罗列', 'Bullets'),
        keywords: 'ul list liebiao 列表 无序',
        icon: List,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleBulletList().run();
        },
      },
      {
        id: 'ordered',
        label: pick('有序步骤列表', 'Numbered List'),
        hint: pick('1. 2. 3. 步骤', 'Steps'),
        keywords: 'ol number buzhou 有序 步骤 编号',
        icon: ListOrdered,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleOrderedList().run();
        },
      },
      {
        id: 'quote',
        label: pick('引用高亮块', 'Quote Callout'),
        hint: pick('重点提示与结论', 'Highlight note'),
        keywords: 'quote yinyong 引用 提示 结论',
        icon: Quote,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleBlockquote().run();
        },
      },
      {
        id: 'code',
        label: pick('代码块', 'Code Block'),
        hint: pick('C# / TS / JSON 等', 'Code snippet'),
        keywords: 'code daima 代码',
        icon: Code2,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleCodeBlock({ language: 'csharp' }).run();
        },
      },
      {
        id: 'mermaid',
        label: pick('Mermaid 流程图', 'Mermaid Diagram'),
        hint: pick('工艺流程 / 通讯时序图', 'Flowchart'),
        keywords: 'mermaid flow liucheng 流程图 时序图',
        icon: Workflow,
        run: () => {
          clearTrigger();
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'codeBlock',
              attrs: { language: 'mermaid' },
              content: [
                {
                  type: 'text',
                  text: 'flowchart LR\n  A[上电自检] --> B{心跳正常?}\n  B -->|是| C[运行工位]\n  B -->|否| D[报警停机]',
                },
              ],
            })
            .run();
        },
      },
      {
        id: 'hr',
        label: pick('分割线', 'Divider'),
        hint: pick('内容区块分隔', 'Horizontal rule'),
        keywords: 'hr divider fengexian 分割线',
        icon: Minus,
        run: () => {
          clearTrigger();
          editor.chain().focus().setHorizontalRule().run();
        },
      },
    ];
  }, [editor, pick]);

  const filteredSlashItems = useMemo(() => {
    if (!slashMenu) return [];
    const q = slashMenu.query.trim().toLowerCase();
    if (!q) return slashItems;
    return slashItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q),
    );
  }, [slashItems, slashMenu]);

  // 键盘上下选择 / 斜杠菜单（捕获阶段拦截 Esc 防止关闭外层工具箱）
  useEffect(() => {
    if (!slashMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setSlashMenu(null);
      } else if (e.key === 'ArrowDown' && filteredSlashItems.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSlashMenu((prev) =>
          prev ? { ...prev, activeIdx: (prev.activeIdx + 1) % filteredSlashItems.length } : null,
        );
      } else if (e.key === 'ArrowUp' && filteredSlashItems.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        setSlashMenu((prev) =>
          prev
            ? {
                ...prev,
                activeIdx:
                  (prev.activeIdx - 1 + filteredSlashItems.length) % filteredSlashItems.length,
              }
            : null,
        );
      } else if (e.key === 'Enter' && filteredSlashItems[slashMenu.activeIdx]) {
        // 捕获阶段阻断，避免编辑器再处理一次回车而多插入空行
        e.preventDefault();
        e.stopPropagation();
        filteredSlashItems[slashMenu.activeIdx].run();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [filteredSlashItems, slashMenu]);

  // 斜杠菜单跟随光标浮动定位（兼容手机软键盘弹出后的可视区域）
  useEffect(() => {
    if (!slashMenu || !editor) {
      setSlashPos(null);
      return;
    }
    const place = () => {
      let coords: { top: number; bottom: number; left: number };
      try {
        coords = editor.view.coordsAtPos(slashMenu.to);
      } catch {
        return;
      }
      const vv = window.visualViewport;
      const viewTop = vv?.offsetTop ?? 0;
      const viewHeight = vv?.height ?? window.innerHeight;
      const viewWidth = vv?.width ?? window.innerWidth;
      const width = Math.min(440, viewWidth - 16);
      const left = Math.max(8, Math.min(coords.left, viewWidth - width - 8));
      const spaceBelow = viewTop + viewHeight - coords.bottom - 8;
      const spaceAbove = coords.top - viewTop - 8;
      if (spaceBelow >= 220 || spaceBelow >= spaceAbove) {
        setSlashPos({ left, width, top: coords.bottom + 6, maxHeight: Math.max(140, spaceBelow - 6) });
      } else {
        setSlashPos({
          left,
          width,
          bottom: window.innerHeight - coords.top + 6,
          maxHeight: Math.max(140, spaceAbove - 6),
        });
      }
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [editor, slashMenu]);

  const projMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const linkableNotes = useMemo(
    () => allNotes.filter((n) => n.id !== noteId).slice(0, 10),
    [allNotes, noteId],
  );

  if (!editor) return null;

  const inTable = editor.isActive('table');
  const toolBtnCls = (active?: boolean) =>
    `inline-flex min-h-9 min-w-9 items-center justify-center md:min-h-0 md:min-w-0 rounded-lg p-1.5 cursor-pointer transition-colors ${
      active
        ? 'bg-indigo-400/25 text-white ring-1 ring-indigo-300/50'
        : 'text-slate-300 hover:bg-white/10 hover:text-white'
    }`;

  return (
    <div className="vault-rich-doc">
      {/* 隐藏本地选图输入 */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => void handleFileInputChange(e.target.files)}
        className="hidden"
      />

      {/* 所见即所得 Word / 飞书风格格式栏 */}
      <div
        aria-disabled={lossy}
        className={`flex flex-wrap items-center gap-1 border-b border-white/10 bg-white/[0.02] px-3 py-2 ${lossy ? 'pointer-events-none opacity-40' : ''}`}
      >
        <button
          type="button"
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!editor.can().undo()}
          title={pick('撤销 (Ctrl+Z)', 'Undo')}
          className="inline-flex min-h-9 min-w-9 items-center justify-center md:min-h-0 md:min-w-0 rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-30 cursor-pointer"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!editor.can().redo()}
          title={pick('重做 (Ctrl+Y)', 'Redo')}
          className="inline-flex min-h-9 min-w-9 items-center justify-center md:min-h-0 md:min-w-0 rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-30 cursor-pointer"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-white/10" />

        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          title={pick('大标题 H1', 'Heading 1')}
          className={toolBtnCls(editor.isActive('heading', { level: 1 }))}
        >
          <Heading1 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          title={pick('章节标题 H2', 'Heading 2')}
          className={toolBtnCls(editor.isActive('heading', { level: 2 }))}
        >
          <Heading2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          title={pick('小标题 H3', 'Heading 3')}
          className={toolBtnCls(editor.isActive('heading', { level: 3 }))}
        >
          <Heading3 className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-white/10" />

        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBold().run()}
          title={pick('加粗 (Ctrl+B)', 'Bold')}
          className={toolBtnCls(editor.isActive('bold'))}
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleItalic().run()}
          title={pick('斜体 (Ctrl+I)', 'Italic')}
          className={toolBtnCls(editor.isActive('italic'))}
        >
          <Italic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleStrike().run()}
          title={pick('删除线', 'Strikethrough')}
          className={toolBtnCls(editor.isActive('strike'))}
        >
          <Strikethrough className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleCode().run()}
          title={pick('行内代码', 'Inline Code')}
          className={toolBtnCls(editor.isActive('code'))}
        >
          <Code className="h-3.5 w-3.5" />
        </button>

        <span className="mx-0.5 h-4 w-px bg-white/10" />

        <button
          type="button"
          onClick={() => editor.chain().focus().toggleTaskList().run()}
          title={pick('插入可点击待办清单', 'Task Checklist')}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer transition-colors ${
            editor.isActive('taskList')
              ? 'border-emerald-300/60 bg-emerald-500/25 text-emerald-100 font-semibold'
              : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
          }`}
        >
          <CheckSquare className="h-3 w-3" />
          <span>{pick('待办', 'Task')}</span>
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          title={pick('无序列表', 'Bullet List')}
          className={toolBtnCls(editor.isActive('bulletList'))}
        >
          <List className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          title={pick('有序列表', 'Ordered List')}
          className={toolBtnCls(editor.isActive('orderedList'))}
        >
          <ListOrdered className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          title={pick('引用说明', 'Quote')}
          className={toolBtnCls(editor.isActive('blockquote'))}
        >
          <Quote className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => editor.chain().focus().toggleCodeBlock({ language: 'csharp' }).run()}
          title={pick('插入代码块', 'Code Block')}
          className={toolBtnCls(editor.isActive('codeBlock'))}
        >
          <Code2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() =>
            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          }
          title={pick('插入可视化表格（支持增删行列）', 'Insert visual table')}
          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] cursor-pointer transition-colors ${
            inTable
              ? 'border-sky-300/60 bg-sky-500/25 text-white font-semibold'
              : 'border-white/12 bg-white/5 text-slate-200 hover:bg-white/12'
          }`}
        >
          <Table2 className="h-3 w-3" />
          <span>{pick('表格', 'Table')}</span>
        </button>
        <button
          type="button"
          onClick={() =>
            editor
              .chain()
              .focus()
              .insertContent({
                type: 'codeBlock',
                attrs: { language: 'mermaid' },
                content: [
                  {
                    type: 'text',
                    text: 'flowchart LR\n  A[上电自检] --> B{心跳正常?}\n  B -->|是| C[运行工位]\n  B -->|否| D[报警停机]',
                  },
                ],
              })
              .run()
          }
          title={pick('插入 Mermaid 流程图', 'Insert Mermaid diagram')}
          className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/25 bg-indigo-500/10 px-2 py-1 text-[11px] text-indigo-200 hover:bg-indigo-500/20 cursor-pointer"
        >
          <Workflow className="h-3 w-3" />
          <span>{pick('流程图', 'Flow')}</span>
        </button>
        <button
          type="button"
          onClick={() => setShowLinkPicker((v) => !v)}
          title={pick('关联其他笔记 [[双链]]', 'Link another note')}
          className={toolBtnCls(showLinkPicker)}
        >
          <Link2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={insertingImg}
          onClick={() => imageInputRef.current?.click()}
          title={pick('插入本地图片（也支持直接 Ctrl+V 贴截图）', 'Insert local image')}
          className="inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-sky-500/10 px-2 py-1 text-[11px] text-sky-200 hover:bg-sky-500/20 disabled:opacity-50 cursor-pointer"
        >
          <ImagePlus className="h-3 w-3" />
          <span>{insertingImg ? pick('处理中...', 'Adding...') : pick('插图', 'Image')}</span>
        </button>
      </div>

      {/* 光标位于表格内时自动浮现：Excel 式可视行列操作条 */}
      {inTable && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-sky-400/25 bg-sky-500/[0.08] px-3 py-1.5 text-[11px]">
          <span className="font-semibold text-sky-200 mr-1">
            {pick('表格编辑：', 'Table:')}
          </span>
          <button
            type="button"
            onClick={() => editor.chain().focus().addRowAfter().run()}
            className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-black/40 px-2 py-0.5 text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <Plus className="h-3 w-3 text-emerald-300" />
            <Rows3 className="h-3 w-3" />
            <span>{pick('加一行', '+Row')}</span>
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().addColumnAfter().run()}
            className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-black/40 px-2 py-0.5 text-slate-200 hover:bg-white/10 cursor-pointer"
          >
            <Plus className="h-3 w-3 text-emerald-300" />
            <Columns3 className="h-3 w-3" />
            <span>{pick('加一列', '+Col')}</span>
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().deleteRow().run()}
            className="rounded-md border border-white/12 bg-black/40 px-2 py-0.5 text-amber-200 hover:bg-white/10 cursor-pointer"
          >
            {pick('删当前行', 'Del Row')}
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().deleteColumn().run()}
            className="rounded-md border border-white/12 bg-black/40 px-2 py-0.5 text-amber-200 hover:bg-white/10 cursor-pointer"
          >
            {pick('删当前列', 'Del Col')}
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().deleteTable().run()}
            className="ml-auto inline-flex items-center gap-1 rounded-md border border-rose-400/30 bg-rose-500/15 px-2 py-0.5 text-rose-200 hover:bg-rose-500/25 cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
            <span>{pick('删除表格', 'Delete Table')}</span>
          </button>
        </div>
      )}

      {/* 文档模式快捷关联笔记选择条 */}
      {showLinkPicker && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-indigo-400/25 bg-indigo-500/10 px-3 py-2 text-xs">
          <span className="text-[11px] font-medium text-indigo-200">
            {pick('点击插入关联笔记：', 'Insert note link:')}
          </span>
          {linkableNotes.length === 0 ? (
            <span className="text-[11px] text-slate-400">
              {pick('暂无其他笔记可关联', 'No other notes to link')}
            </span>
          ) : (
            linkableNotes.map((n) => {
              const p = projMap.get(n.projectId);
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    editor.chain().focus().insertContent(`[[${n.title}]] `).run();
                    setShowLinkPicker(false);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-black/45 px-2 py-1 text-[11px] text-slate-100 hover:border-sky-300/60 cursor-pointer"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: p?.color ?? '#818CF8' }}
                  />
                  <span className="max-w-[160px] truncate">{n.title}</span>
                </button>
              );
            })
          )}
          <button
            type="button"
            onClick={() => setShowLinkPicker(false)}
            className="ml-auto text-[11px] text-slate-400 hover:text-white cursor-pointer"
          >
            {pick('关闭', 'Close')}
          </button>
        </div>
      )}

      {/* / 斜杠快捷插入菜单（类似飞书 / Notion，跟随光标浮动） */}
      {slashMenu && slashPos && typeof document !== 'undefined' && createPortal(
        <div
          onMouseDown={(e) => e.preventDefault()}
          style={{
            position: 'fixed',
            left: slashPos.left,
            width: slashPos.width,
            top: slashPos.top,
            bottom: slashPos.bottom,
            maxHeight: Math.min(slashPos.maxHeight, 340),
          }}
          className="z-[210] overflow-y-auto overscroll-contain rounded-2xl border border-sky-400/30 bg-[#0b1124]/98 px-3 py-2.5 shadow-[0_18px_50px_rgba(0,0,0,0.7)] backdrop-blur-md"
        >
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-sky-200">
              {pick('快捷插入菜单（/）', 'Quick Insert (/)')}
              {slashMenu.query && (
                <span className="ml-1.5 font-mono-tabular text-slate-400">
                  /{slashMenu.query}
                </span>
              )}
            </span>
            <span className="text-[10px] text-slate-500">
              {pick('↑↓ 选择 · Enter 插入 · Esc 取消', '↑↓ · Enter · Esc')}
            </span>
          </div>
          {filteredSlashItems.length === 0 ? (
            <p className="py-1 text-xs text-slate-500">
              {pick('没有匹配的插入项，按 Esc 关闭', 'No matching command')}
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
              {filteredSlashItems.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === slashMenu.activeIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      item.run();
                    }}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left cursor-pointer transition-colors ${
                      active
                        ? 'border-sky-300/70 bg-sky-500/20 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.08]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-sky-300" />
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-semibold">{item.label}</p>
                      <p className="truncate text-[9px] text-slate-400">{item.hint}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>,
        document.body,
      )}

      {lossy && (
        <div className="flex flex-wrap items-center gap-2 border-b border-amber-400/30 bg-amber-500/10 px-3.5 py-2 text-[11px] text-amber-100">
          <span className="min-w-0 flex-1">
            {pick(
              '此笔记包含文档模式无法无损保留的 Markdown 格式，为防止改坏原文已切换为只读预览。',
              'This note contains Markdown that Doc mode cannot preserve losslessly; shown read-only to protect the source.',
            )}
          </span>
          {onRequestMarkdownMode && (
            <button
              type="button"
              onClick={onRequestMarkdownMode}
              className="shrink-0 rounded-lg border border-amber-300/50 bg-amber-400/20 px-2.5 py-1.5 font-semibold text-amber-50 hover:bg-amber-400/30 cursor-pointer"
            >
              {pick('改用 Markdown 模式编辑', 'Edit in Markdown mode')}
            </button>
          )}
        </div>
      )}

      {/* 可视化所见即所得文档正文画布（手机端不再嵌套滚动，随外层整体滚动） */}
      <div className="bg-[#070a14]/75 px-4 py-4 sm:px-5 md:max-h-[460px] md:overflow-y-auto">
        <EditorContent editor={editor} />
      </div>

      {/* 底部轻提示条 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 bg-white/[0.015] px-3.5 py-1.5 text-[10px] text-slate-500">
        <span>
          {pick(
            '零语法文档模式：输入 / 呼出插入菜单 · 点复选框直接打勾 · 底层实时保存为标准 .md',
            'Visual Doc Mode: type / to insert blocks · click checkboxes · auto-saved as standard .md',
          )}
        </span>
        <span className="font-mono-tabular">Ctrl+B / Ctrl+I / Ctrl+V</span>
      </div>

      {/* 点击图片弹出全屏缩放灯箱 */}
      {lightbox &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={lightbox.alt || pick('图片全屏预览', 'Image preview')}
            onClick={() => setLightbox(null)}
            className="fixed inset-0 z-[200] flex flex-col bg-black/90 backdrop-blur-md"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center justify-between gap-2 border-b border-white/10 bg-black/60 px-4 py-3 text-xs text-slate-200"
            >
              <span className="truncate font-medium text-white">
                {lightbox.alt || pick('图片预览', 'Image Preview')}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                  className="rounded-lg border border-white/15 bg-white/8 p-1.5 hover:bg-white/15 cursor-pointer"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="font-mono-tabular w-12 text-center text-[11px] text-sky-200">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                  className="rounded-lg border border-white/15 bg-white/8 p-1.5 hover:bg-white/15 cursor-pointer"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="rounded-lg border border-white/15 bg-white/8 p-1.5 hover:bg-white/15 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="ml-1 rounded-lg border border-white/15 bg-white/10 p-1.5 text-white hover:bg-rose-500/30 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto p-4 sm:p-8">
              <img
                src={lightbox.src}
                alt={lightbox.alt}
                onClick={(e) => {
                  e.stopPropagation();
                  setZoom((z) => (z >= 2 ? 1 : +(z + 0.5).toFixed(2)));
                }}
                style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
                className="max-h-[82vh] max-w-[92vw] cursor-pointer rounded-xl object-contain shadow-[0_24px_80px_rgba(0,0,0,0.8)] transition-transform duration-150"
              />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
