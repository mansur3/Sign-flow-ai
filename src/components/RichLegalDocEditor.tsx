import { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  FilePlus2,
  Highlighter,
  ImagePlus,
  Indent,
  Italic,
  List,
  ListOrdered,
  Minus,
  Outdent,
  Redo2,
  Scale,
  Strikethrough,
  Table,
  Trash2,
  Underline,
  Undo2,
} from 'lucide-react';

export interface LogoPlacement {
  dataUrl: string;
  fileName: string;
  alignment: 'left' | 'center' | 'right';
  widthPx: number; // 48..260
  position: 'header' | 'footer';
}

export interface RichBlock {
  kind: 'heading1' | 'heading2' | 'heading3' | 'paragraph' | 'bullet' | 'numbered' | 'hr' | 'pagebreak' | 'table' | 'blockquote';
  text?: string;
  align?: 'left' | 'center' | 'right' | 'justify';
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  rows?: string[][];
}

export interface VisualDocumentPayload {
  html: string;
  plainText: string;
  blocks: RichBlock[];
  fontFamily: 'sans' | 'serif' | 'mono';
  fontSizePt: number;
  margins: 'normal' | 'narrow' | 'wide';
  logo: LogoPlacement | null;
  showHeaderMeta: boolean;
}

interface RichLegalDocEditorProps {
  organizationName: string;
  title: string;
  initialText?: string;
  onChange: (payload: VisualDocumentPayload) => void;
}

const ALLOWED_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'DIV',
  'SPAN',
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'S',
  'STRIKE',
  'UL',
  'OL',
  'LI',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'TH',
  'TD',
  'HR',
  'BR',
  'BLOCKQUOTE',
  'FONT',
]);

const LEGAL_CLAUSES: { label: string; heading: string; body: string }[] = [
  {
    label: 'Confidentiality Clause',
    heading: 'CONFIDENTIALITY AND NON-DISCLOSURE',
    body: 'Each party shall keep strictly confidential all non-public technical, commercial, financial, and personal information disclosed in connection with this Agreement and shall not disclose such information to any third party without prior written consent.',
  },
  {
    label: 'Governing Law & Jurisdiction',
    heading: 'GOVERNING LAW AND DISPUTE RESOLUTION',
    body: 'This Agreement shall be governed by and construed in accordance with the laws of {{jurisdiction}}. Any dispute arising out of or in connection with this Agreement shall be subject to the exclusive jurisdiction of the competent courts.',
  },
  {
    label: 'Indemnification',
    heading: 'INDEMNIFICATION',
    body: 'Each party agrees to indemnify, defend, and hold harmless the other party and its officers, directors, and employees from any third-party claims, damages, or liabilities arising from breach of this Agreement or willful misconduct.',
  },
  {
    label: 'Electronic Execution Consent',
    heading: 'ELECTRONIC SIGNATURES AND COUNTERPARTS',
    body: 'The parties agree that this Agreement may be executed electronically and in counterparts. Electronic signatures affixed via SignFlow Enterprise carry full legal validity and cryptographic SHA-256 integrity verification.',
  },
  {
    label: 'Signature Block',
    heading: 'IN WITNESS WHEREOF',
    body: 'The parties hereto have caused this Agreement to be duly executed by their authorized representatives as of the Effective Date.\n\nParty A Authorized Signatory: _______________________   Date: _______________\nParty B Authorized Signatory: _______________________   Date: _______________',
  },
];

const PLACEHOLDERS = [
  '{{effective_date}}',
  '{{organization_name}}',
  '{{counterparty_name}}',
  '{{employee_name}}',
  '{{role_title}}',
  '{{compensation}}',
  '{{jurisdiction}}',
];

function sanitizeNodeTree(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  const toRemove: Element[] = [];
  let node = walker.nextNode();
  while (node) {
    const el = node as HTMLElement;
    if (!ALLOWED_TAGS.has(el.tagName)) {
      toRemove.push(el);
    } else {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || name === 'src' || name === 'href') {
          el.removeAttribute(attr.name);
        } else if (name === 'style') {
          // Allow safe inline formatting styles only
          const safeStyles: string[] = [];
          if (el.style.textAlign) safeStyles.push(`text-align: ${el.style.textAlign}`);
          if (el.style.color) safeStyles.push(`color: ${el.style.color}`);
          if (el.style.backgroundColor) safeStyles.push(`background-color: ${el.style.backgroundColor}`);
          if (el.style.fontWeight) safeStyles.push(`font-weight: ${el.style.fontWeight}`);
          if (el.style.fontStyle) safeStyles.push(`font-style: ${el.style.fontStyle}`);
          if (el.style.textDecoration) safeStyles.push(`text-decoration: ${el.style.textDecoration}`);
          el.setAttribute('style', safeStyles.join('; '));
        } else if (name !== 'data-pagebreak' && name !== 'class') {
          el.removeAttribute(attr.name);
        }
      }
    }
    node = walker.nextNode();
  }
  for (const el of toRemove) {
    el.remove();
  }
}

function extractBlocksFromEditor(root: HTMLElement): RichBlock[] {
  const blocks: RichBlock[] = [];

  const getAlign = (el: HTMLElement): RichBlock['align'] => {
    const a = el.style.textAlign;
    if (a === 'center' || a === 'right' || a === 'justify' || a === 'left') return a;
    return 'left';
  };

  const processChildren = (parent: HTMLElement) => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const txt = (child.textContent || '').trim();
        if (txt) {
          blocks.push({ kind: 'paragraph', text: txt, align: 'left' });
        }
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as HTMLElement;
      const tag = el.tagName;

      if (el.dataset.pagebreak === 'true') {
        blocks.push({ kind: 'pagebreak' });
        continue;
      }
      if (tag === 'HR') {
        blocks.push({ kind: 'hr' });
        continue;
      }
      if (tag === 'H1') {
        blocks.push({ kind: 'heading1', text: (el.innerText || '').trim(), align: getAlign(el), bold: true });
        continue;
      }
      if (tag === 'H2') {
        blocks.push({ kind: 'heading2', text: (el.innerText || '').trim(), align: getAlign(el), bold: true });
        continue;
      }
      if (tag === 'H3') {
        blocks.push({ kind: 'heading3', text: (el.innerText || '').trim(), align: getAlign(el), bold: true });
        continue;
      }
      if (tag === 'BLOCKQUOTE') {
        blocks.push({ kind: 'blockquote', text: (el.innerText || '').trim(), align: getAlign(el), italic: true });
        continue;
      }
      if (tag === 'UL') {
        for (const li of Array.from(el.querySelectorAll(':scope > li'))) {
          blocks.push({ kind: 'bullet', text: ((li as HTMLElement).innerText || '').trim(), align: getAlign(li as HTMLElement) });
        }
        continue;
      }
      if (tag === 'OL') {
        for (const li of Array.from(el.querySelectorAll(':scope > li'))) {
          blocks.push({ kind: 'numbered', text: ((li as HTMLElement).innerText || '').trim(), align: getAlign(li as HTMLElement) });
        }
        continue;
      }
      if (tag === 'TABLE') {
        const rows: string[][] = [];
        for (const tr of Array.from(el.querySelectorAll('tr'))) {
          const cells = Array.from(tr.querySelectorAll('th, td')).map((c) => (c as HTMLElement).innerText.trim());
          if (cells.length > 0) rows.push(cells);
        }
        if (rows.length > 0) {
          blocks.push({ kind: 'table', rows });
        }
        continue;
      }

      // P or DIV
      if (el.querySelector('table, ul, ol, h1, h2, h3, hr')) {
        processChildren(el);
      } else {
        const text = (el.innerText || '').replace(/\u00A0/g, ' ').trim();
        if (text === '') {
          blocks.push({ kind: 'paragraph', text: '' });
        } else {
          const hasBold = Boolean(el.querySelector('b, strong')) || el.style.fontWeight === 'bold' || el.style.fontWeight === '700';
          const hasItalic = Boolean(el.querySelector('i, em')) || el.style.fontStyle === 'italic';
          const hasUnderline = Boolean(el.querySelector('u')) || el.style.textDecoration.includes('underline');
          blocks.push({
            kind: 'paragraph',
            text,
            align: getAlign(el),
            bold: hasBold,
            italic: hasItalic,
            underline: hasUnderline,
          });
        }
      }
    }
  };

  processChildren(root);
  return blocks;
}

function buildInitialDomFromText(root: HTMLElement, text: string) {
  root.replaceChildren();
  const lines = (text || '').split('\n');
  if (lines.length === 0 || (lines.length === 1 && !lines[0].trim())) {
    const p = document.createElement('p');
    p.appendChild(document.createElement('br'));
    root.appendChild(p);
    return;
  }
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      const p = document.createElement('p');
      p.appendChild(document.createElement('br'));
      root.appendChild(p);
    } else if (/^[0-9]+\.\s+[A-Z]/.test(trimmed) || (trimmed === trimmed.toUpperCase() && trimmed.length > 4 && trimmed.length < 70)) {
      const h2 = document.createElement('h2');
      h2.textContent = trimmed;
      root.appendChild(h2);
    } else {
      const p = document.createElement('p');
      p.textContent = line;
      root.appendChild(p);
    }
  }
}

export function RichLegalDocEditor({
  organizationName,
  title,
  initialText = '',
  onChange,
}: RichLegalDocEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastLoadedTextRef = useRef<string>('');

  const [fontFamily, setFontFamily] = useState<'sans' | 'serif' | 'mono'>('serif');
  const [fontSizePt, setFontSizePt] = useState<number>(11);
  const [margins, setMargins] = useState<'normal' | 'narrow' | 'wide'>('normal');
  const [logo, setLogo] = useState<LogoPlacement | null>(null);
  const [showHeaderMeta, setShowHeaderMeta] = useState<boolean>(true);
  const [blockFormat, setBlockFormat] = useState<string>('P');
  const [wordCount, setWordCount] = useState<number>(0);
  const [charCount, setCharCount] = useState<number>(0);
  const [showTablePicker, setShowTablePicker] = useState(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [showClauseMenu, setShowClauseMenu] = useState(false);

  const emitChange = (
    overrideLogo?: LogoPlacement | null,
    overrideFont?: 'sans' | 'serif' | 'mono',
    overrideSize?: number,
    overrideMargins?: 'normal' | 'narrow' | 'wide',
    overrideHeader?: boolean
  ) => {
    const el = editorRef.current;
    if (!el) return;
    sanitizeNodeTree(el);
    const plain = (el.innerText || '').trim();
    const words = plain ? plain.split(/\s+/).length : 0;
    setWordCount(words);
    setCharCount(plain.length);

    onChange({
      html: el.innerHTML,
      plainText: plain,
      blocks: extractBlocksFromEditor(el),
      fontFamily: overrideFont ?? fontFamily,
      fontSizePt: overrideSize ?? fontSizePt,
      margins: overrideMargins ?? margins,
      logo: overrideLogo !== undefined ? overrideLogo : logo,
      showHeaderMeta: overrideHeader !== undefined ? overrideHeader : showHeaderMeta,
    });
  };

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (initialText !== lastLoadedTextRef.current) {
      lastLoadedTextRef.current = initialText;
      buildInitialDomFromText(el, initialText);
      emitChange();
    }
  }, [initialText]);

  const exec = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    emitChange();
  };

  const applyBlockTag = (tag: string) => {
    setBlockFormat(tag);
    editorRef.current?.focus();
    document.execCommand('formatBlock', false, tag);
    emitChange();
  };

  const insertPlainParagraphs = (heading: string, body: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const h = document.createElement('h2');
    h.textContent = heading;
    el.appendChild(h);
    for (const part of body.split('\n')) {
      const p = document.createElement('p');
      if (part.trim()) p.textContent = part;
      else p.appendChild(document.createElement('br'));
      el.appendChild(p);
    }
    setShowClauseMenu(false);
    emitChange();
  };

  const insertTable = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const table = document.createElement('table');
    table.className = 'w-full border-collapse my-3 text-xs';
    const tbody = document.createElement('tbody');
    for (let r = 0; r < tableRows; r++) {
      const tr = document.createElement('tr');
      for (let c = 0; c < tableCols; c++) {
        const cell = document.createElement(r === 0 ? 'th' : 'td');
        cell.className =
          r === 0
            ? 'border border-slate-300 bg-slate-100 px-2.5 py-1.5 font-semibold text-left'
            : 'border border-slate-300 px-2.5 py-1.5';
        cell.textContent = r === 0 ? `Column ${c + 1}` : 'Enter value';
        tr.appendChild(cell);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    el.appendChild(table);
    const spacer = document.createElement('p');
    spacer.appendChild(document.createElement('br'));
    el.appendChild(spacer);
    setShowTablePicker(false);
    emitChange();
  };

  const insertPageBreak = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const marker = document.createElement('div');
    marker.dataset.pagebreak = 'true';
    marker.contentEditable = 'false';
    marker.className =
      'my-4 border-t-2 border-dashed border-blue-400 text-center text-[10px] font-mono text-blue-600 py-1 select-none';
    marker.textContent = '--- PAGE BREAK ---';
    el.appendChild(marker);
    const p = document.createElement('p');
    p.appendChild(document.createElement('br'));
    el.appendChild(p);
    emitChange();
  };

  const insertPlaceholder = (token: string) => {
    editorRef.current?.focus();
    document.execCommand('insertText', false, token);
    emitChange();
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.type)) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Normalize any image/SVG/WebP cleanly into crisp PNG for pdf-lib embedding
        const maxW = 480;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const pngUrl = canvas.toDataURL('image/png');
          const nextLogo: LogoPlacement = {
            dataUrl: pngUrl,
            fileName: file.name,
            alignment: logo?.alignment || 'left',
            widthPx: logo?.widthPx || 130,
            position: logo?.position || 'header',
          };
          setLogo(nextLogo);
          emitChange(nextLogo);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const fontClass =
    fontFamily === 'serif'
      ? 'font-serif'
      : fontFamily === 'mono'
      ? 'font-mono'
      : 'font-sans';

  const paddingClass =
    margins === 'narrow'
      ? 'px-8 py-7'
      : margins === 'wide'
      ? 'px-16 py-12'
      : 'px-12 py-10';

  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-950">
      {/* Top Google Docs / Word Formatting Ribbon */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 p-2 space-y-2">
        {/* Row 1: History, Styles, Font, Format, Align, Lists */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => exec('undo')}
            title="Undo"
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => exec('redo')}
            title="Redo"
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

          <select
            value={blockFormat}
            onChange={(e) => applyBlockTag(e.target.value)}
            aria-label="Text style"
            className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded"
          >
            <option value="P">Normal text</option>
            <option value="H1">Title / Heading 1</option>
            <option value="H2">Section Heading 2</option>
            <option value="H3">Subheading 3</option>
            <option value="BLOCKQUOTE">Legal Callout</option>
          </select>

          <select
            value={fontFamily}
            onChange={(e) => {
              const v = e.target.value as 'sans' | 'serif' | 'mono';
              setFontFamily(v);
              emitChange(undefined, v);
            }}
            aria-label="Font family"
            className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded"
          >
            <option value="serif">Legal Serif (Times)</option>
            <option value="sans">Modern Sans (Helvetica)</option>
            <option value="mono">Monospace (Courier)</option>
          </select>

          <select
            value={fontSizePt}
            onChange={(e) => {
              const s = Number(e.target.value);
              setFontSizePt(s);
              emitChange(undefined, undefined, s);
            }}
            aria-label="Font size"
            className="px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded"
          >
            {[9, 10, 11, 12, 14, 16].map((sz) => (
              <option key={sz} value={sz}>
                {sz} pt
              </option>
            ))}
          </select>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

          <button
            type="button"
            onClick={() => exec('bold')}
            title="Bold"
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => exec('italic')}
            title="Italic"
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => exec('underline')}
            title="Underline"
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Underline className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => exec('strikeThrough')}
            title="Strikethrough"
            className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </button>

          <label title="Text color" className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center">
            <span className="text-[11px] font-bold px-1 border-b-2 border-slate-900 dark:border-white">A</span>
            <input
              type="color"
              defaultValue="#0f172a"
              onChange={(e) => exec('foreColor', e.target.value)}
              className="sr-only"
            />
          </label>
          <label title="Highlight color" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
            <Highlighter className="w-3.5 h-3.5" />
            <input
              type="color"
              defaultValue="#fef08a"
              onChange={(e) => exec('hiliteColor', e.target.value)}
              className="sr-only"
            />
          </label>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

          <button type="button" onClick={() => exec('justifyLeft')} title="Align left" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => exec('justifyCenter')} title="Align center" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => exec('justifyRight')} title="Align right" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => exec('justifyFull')} title="Justify" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <AlignJustify className="w-3.5 h-3.5" />
          </button>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1" />

          <button type="button" onClick={() => exec('insertUnorderedList')} title="Bullet list" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <List className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => exec('insertOrderedList')} title="Numbered list" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <ListOrdered className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => exec('outdent')} title="Decrease indent" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <Outdent className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={() => exec('indent')} title="Increase indent" className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800">
            <Indent className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Row 2: Logo Upload & Placement, Tables, Legal Clauses, Page Setup */}
        <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-xs">
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-md font-medium cursor-pointer hover:bg-blue-100 dark:hover:bg-blue-900/50 whitespace-nowrap shrink-0">
            <ImagePlus className="w-3.5 h-3.5" />
            {logo ? 'Replace Logo' : 'Upload & Place Logo'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              onChange={handleLogoUpload}
              className="hidden"
            />
          </label>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowTablePicker((v) => !v);
                setShowClauseMenu(false);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md font-medium whitespace-nowrap shrink-0"
            >
              <Table className="w-3.5 h-3.5" />
              Insert Table
            </button>
            {showTablePicker && (
              <div className="absolute left-0 top-8 z-30 w-56 p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span>Rows</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={tableRows}
                    onChange={(e) => setTableRows(Math.max(1, Number(e.target.value) || 2))}
                    className="w-16 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span>Columns</span>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={tableCols}
                    onChange={(e) => setTableCols(Math.max(1, Number(e.target.value) || 2))}
                    className="w-16 px-2 py-1 border border-slate-200 dark:border-slate-700 rounded bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={insertTable}
                  className="w-full py-1.5 text-xs font-semibold text-white bg-blue-600 rounded"
                >
                  Add {tableRows}×{tableCols} Table
                </button>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowClauseMenu((v) => !v);
                setShowTablePicker(false);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md font-medium whitespace-nowrap shrink-0"
            >
              <Scale className="w-3.5 h-3.5 text-blue-600" />
              Insert Legal Clause
            </button>
            {showClauseMenu && (
              <div className="absolute left-0 top-8 z-30 w-64 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg">
                {LEGAL_CLAUSES.map((clause) => (
                  <button
                    key={clause.label}
                    type="button"
                    onClick={() => insertPlainParagraphs(clause.heading, clause.body)}
                    className="w-full text-left px-3 py-2 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {clause.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => exec('insertHorizontalRule')}
            className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md font-medium whitespace-nowrap shrink-0"
          >
            <Minus className="w-3.5 h-3.5" />
            Divider
          </button>

          <button
            type="button"
            onClick={insertPageBreak}
            className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md font-medium whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Page Break
          </button>

          <select
            value=""
            onChange={(e) => {
              if (e.target.value) insertPlaceholder(e.target.value);
            }}
            className="px-2 py-1 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="">+ Insert Placeholder</option>
            {PLACEHOLDERS.map((ph) => (
              <option key={ph} value={ph}>
                {ph}
              </option>
            ))}
          </select>

          <select
            value={margins}
            onChange={(e) => {
              const m = e.target.value as 'normal' | 'narrow' | 'wide';
              setMargins(m);
              emitChange(undefined, undefined, undefined, m);
            }}
            aria-label="Page margins"
            className="ml-auto px-2 py-1 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
          >
            <option value="normal">Margins: Normal</option>
            <option value="narrow">Margins: Narrow</option>
            <option value="wide">Margins: Wide</option>
          </select>
        </div>

        {/* Logo Placement & Resize Strip (shown whenever a logo is uploaded) */}
        {logo && (
          <div className="flex flex-wrap items-center gap-3 px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Logo Placement:
            </span>
            <div className="flex gap-1">
              {(['left', 'center', 'right'] as const).map((al) => (
                <button
                  key={al}
                  type="button"
                  onClick={() => {
                    const next = { ...logo, alignment: al };
                    setLogo(next);
                    emitChange(next);
                  }}
                  className={`px-2.5 py-1 rounded capitalize ${
                    logo.alignment === al
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {al}
                </button>
              ))}
            </div>
            <div className="flex gap-1">
              {(['header', 'footer'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => {
                    const next = { ...logo, position: pos };
                    setLogo(next);
                    emitChange(next);
                  }}
                  className={`px-2.5 py-1 rounded capitalize ${
                    logo.position === pos
                      ? 'bg-slate-900 dark:bg-slate-700 text-white font-semibold'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2">
              <span className="text-slate-500">Width ({logo.widthPx}px)</span>
              <input
                type="range"
                min={56}
                max={260}
                value={logo.widthPx}
                onChange={(e) => {
                  const next = { ...logo, widthPx: Number(e.target.value) };
                  setLogo(next);
                  emitChange(next);
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setLogo(null);
                emitChange(null);
              }}
              className="ml-auto inline-flex items-center gap-1 text-red-600 hover:underline font-medium"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove Logo
            </button>
          </div>
        )}
      </div>

      {/* Visual A4 Page Sheet */}
      <div className="p-4 sm:p-6 overflow-auto max-h-[640px] flex justify-center">
        <div
          className={`w-full max-w-[794px] min-h-[720px] bg-white text-slate-900 border border-slate-200 shadow-sm rounded-sm flex flex-col ${paddingClass} ${fontClass}`}
        >
          {/* Optional Header Logo Zone */}
          {logo && logo.position === 'header' && (
            <div
              className={`mb-5 flex ${
                logo.alignment === 'center'
                  ? 'justify-center'
                  : logo.alignment === 'right'
                  ? 'justify-end'
                  : 'justify-start'
              }`}
            >
              <img
                src={logo.dataUrl}
                alt="Organization document logo"
                style={{ width: `${logo.widthPx}px` }}
                className="h-auto object-contain max-h-28"
              />
            </div>
          )}

          {/* Document Letterhead Title Bar */}
          <div className="mb-5 pb-3 border-b border-slate-200 flex items-start justify-between gap-4">
            <div>
              <p className="text-[11px] font-sans font-semibold tracking-wide text-slate-500 uppercase">
                {organizationName}
              </p>
              <p className="text-lg font-bold text-slate-900 mt-0.5">
                {title || 'Untitled Legal Agreement'}
              </p>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] font-sans text-slate-500 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={showHeaderMeta}
                onChange={(e) => {
                  setShowHeaderMeta(e.target.checked);
                  emitChange(undefined, undefined, undefined, undefined, e.target.checked);
                }}
              />
              Letterhead banner
            </label>
          </div>

          {/* Interactive Google Docs / Word Canvas */}
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={() => emitChange()}
            style={{ fontSize: `${fontSizePt}pt`, lineHeight: 1.55 }}
            className="flex-1 outline-none space-y-2.5 [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mt-3 [&_h2]:text-base [&_h2]:font-bold [&_h2]:mt-3 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:mt-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_blockquote]:border-l-2 [&_blockquote]:border-slate-300 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-slate-700 [&_hr]:my-3 [&_hr]:border-slate-300"
          />

          {/* Optional Footer Logo Zone */}
          {logo && logo.position === 'footer' && (
            <div
              className={`mt-6 pt-3 border-t border-slate-200 flex ${
                logo.alignment === 'center'
                  ? 'justify-center'
                  : logo.alignment === 'right'
                  ? 'justify-end'
                  : 'justify-start'
              }`}
            >
              <img
                src={logo.dataUrl}
                alt="Document footer logo"
                style={{ width: `${logo.widthPx}px` }}
                className="h-auto object-contain max-h-24"
              />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Document Status Bar */}
      <div className="px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>
          A4 Visual Legal Editor · {fontFamily.toUpperCase()} {fontSizePt}pt · Margins: {margins}
        </span>
        <span className="font-mono">
          {wordCount} words · {charCount} chars
        </span>
      </div>
    </div>
  );
}
