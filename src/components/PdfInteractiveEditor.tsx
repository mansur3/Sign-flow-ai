import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Calendar,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  PenTool,
  Trash2,
  Type,
  User,
  Building2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { base64ToUint8Array, generateId } from '../lib/crypto-client';
import type { DocumentField, FieldType, SignatoryItem } from '../types/signflow';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfInteractiveEditorProps {
  pdfBase64: string;
  fields: DocumentField[];
  signatories: SignatoryItem[];
  onChangeFields?: (fields: DocumentField[]) => void;
  readOnly?: boolean;
}

const FIELD_PALETTE: { type: FieldType; label: string; wPct: number; hPct: number; icon: any }[] = [
  { type: 'signature', label: 'Signature', wPct: 0.24, hPct: 0.065, icon: PenTool },
  { type: 'initials', label: 'Initials', wPct: 0.12, hPct: 0.055, icon: PenTool },
  { type: 'date', label: 'Date Signed', wPct: 0.17, hPct: 0.04, icon: Calendar },
  { type: 'name', label: 'Full Name', wPct: 0.22, hPct: 0.04, icon: User },
  { type: 'company', label: 'Company', wPct: 0.22, hPct: 0.04, icon: Building2 },
  { type: 'text', label: 'Text Input', wPct: 0.24, hPct: 0.045, icon: Type },
  { type: 'checkbox', label: 'Checkbox', wPct: 0.14, hPct: 0.038, icon: CheckSquare },
  { type: 'custom', label: 'Custom Field', wPct: 0.22, hPct: 0.045, icon: Type },
];

const SIGNER_COLORS = [
  'border-blue-600 bg-blue-50/90 text-blue-900',
  'border-emerald-600 bg-emerald-50/90 text-emerald-900',
  'border-amber-600 bg-amber-50/90 text-amber-900',
  'border-indigo-600 bg-indigo-50/90 text-indigo-900',
];

export function PdfInteractiveEditor({
  pdfBase64,
  fields,
  signatories,
  onChangeFields,
  readOnly = false,
}: PdfInteractiveEditorProps) {
  const [numPages, setNumPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  const [scale, setScale] = useState(1.1);
  const [selectedSignerEmail, setSelectedSignerEmail] = useState<string>(
    signatories[0]?.email || ''
  );
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<FieldType | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const dragStateRef = useRef<{
    fieldId: string;
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
  } | null>(null);

  useEffect(() => {
    if (!selectedSignerEmail && signatories[0]?.email) {
      setSelectedSignerEmail(signatories[0].email);
    }
  }, [signatories, selectedSignerEmail]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setRenderError(null);
        const bytes = base64ToUint8Array(pdfBase64);
        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        const pdf = await loadingTask.promise;
        if (cancelled) return;
        pdfDocRef.current = pdf;
        setNumPages(pdf.numPages);
        setCurrentPage((p) => Math.min(p, pdf.numPages));
      } catch (err) {
        if (!cancelled) {
          setRenderError(err instanceof Error ? err.message : 'Unable to render PDF document.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfBase64]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const pdf = pdfDocRef.current;
      const canvas = canvasRef.current;
      if (!pdf || !canvas) return;
      try {
        const page = await pdf.getPage(currentPage);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      } catch {
        // Ignore rapid re-render cancellation
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentPage, scale, numPages, pdfBase64]);

  const placeFieldAt = (type: FieldType, xPct: number, yPct: number) => {
    if (readOnly || !onChangeFields) return;
    const spec = FIELD_PALETTE.find((p) => p.type === type) || FIELD_PALETTE[0];
    const assigned =
      selectedSignerEmail || signatories[0]?.email || 'unassigned@organization.local';
    const signer = signatories.find((s) => s.email === assigned);

    const newField: DocumentField = {
      id: generateId('fld'),
      type,
      label: spec.label,
      page: currentPage,
      xPct: Math.min(Math.max(xPct, 0.02), 1 - spec.wPct - 0.02),
      yPct: Math.min(Math.max(yPct, 0.02), 1 - spec.hPct - 0.02),
      wPct: spec.wPct,
      hPct: spec.hPct,
      assignedEmail: assigned,
      required: true,
      stepOrder: signer?.stepOrder || 1,
    };
    onChangeFields([...fields, newField]);
    setSelectedFieldId(newField.id);
    setActiveTool(null);
  };

  const handleOverlayDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (readOnly || !overlayRef.current) return;
    const type = e.dataTransfer.getData('text/plain') as FieldType;
    if (!type) return;
    const rect = overlayRef.current.getBoundingClientRect();
    const xPct = (e.clientX - rect.left) / rect.width;
    const yPct = (e.clientY - rect.top) / rect.height;
    placeFieldAt(type, xPct, yPct);
  };

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly || !activeTool || !overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    const xPct = (e.clientX - rect.left) / rect.width;
    const yPct = (e.clientY - rect.top) / rect.height;
    placeFieldAt(activeTool, xPct, yPct);
  };

  const handleFieldPointerDown = (e: React.PointerEvent, field: DocumentField) => {
    e.stopPropagation();
    setSelectedFieldId(field.id);
    if (readOnly) return;
    dragStateRef.current = {
      fieldId: field.id,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: field.xPct,
      origYPct: field.yPct,
    };
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || !overlayRef.current || !onChangeFields || readOnly) return;
    const rect = overlayRef.current.getBoundingClientRect();
    const dxPct = (e.clientX - drag.startX) / rect.width;
    const dyPct = (e.clientY - drag.startY) / rect.height;

    onChangeFields(
      fields.map((f) => {
        if (f.id !== drag.fieldId) return f;
        return {
          ...f,
          xPct: Math.min(Math.max(drag.origXPct + dxPct, 0.01), 0.99 - f.wPct),
          yPct: Math.min(Math.max(drag.origYPct + dyPct, 0.01), 0.99 - f.hPct),
        };
      })
    );
  };

  const handleOverlayPointerUp = () => {
    dragStateRef.current = null;
  };

  const selectedField = fields.find((f) => f.id === selectedFieldId) || null;
  const pageFields = fields.filter((f) => f.page === currentPage);

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:opacity-40"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono text-slate-700 dark:text-slate-300">
            Page {currentPage} / {numPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= numPages}
            onClick={() => setCurrentPage((p) => Math.min(numPages, p + 1))}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 disabled:opacity-40"
            aria-label="Next page"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.7, +(s - 0.15).toFixed(2)))}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono w-12 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(1.8, +(s + 0.15).toFixed(2)))}
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Field Palette for Editor Mode */}
      {!readOnly && (
        <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Drag or click a field, then click on the PDF page to place
            </span>
            {signatories.length > 0 && (
              <select
                value={selectedSignerEmail}
                onChange={(e) => setSelectedSignerEmail(e.target.value)}
                className="px-2.5 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md"
              >
                {signatories.map((s) => (
                  <option key={s.id} value={s.email}>
                    Assign to: {s.name} ({s.email})
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FIELD_PALETTE.map((item) => {
              const Icon = item.icon;
              const isSelected = activeTool === item.type;
              return (
                <button
                  key={item.type}
                  type="button"
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', item.type)}
                  onClick={() => setActiveTool(isSelected ? null : item.type)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* PDF Canvas & Interactive Field Overlay */}
      <div className="overflow-auto bg-slate-200/70 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex justify-center max-h-[680px]">
        {renderError ? (
          <div className="p-8 text-xs text-red-600">{renderError}</div>
        ) : (
          <div
            ref={overlayRef}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleOverlayDrop}
            onClick={handleOverlayClick}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={handleOverlayPointerUp}
            className={`relative inline-block shadow-sm bg-white ${
              activeTool ? 'cursor-crosshair' : 'cursor-default'
            }`}
          >
            <canvas ref={canvasRef} className="block" />
            {pageFields.map((field) => {
              const signerIndex = Math.max(
                0,
                signatories.findIndex((s) => s.email === field.assignedEmail)
              );
              const colorClass = SIGNER_COLORS[signerIndex % SIGNER_COLORS.length];
              const isSelected = selectedFieldId === field.id;
              return (
                <div
                  key={field.id}
                  onPointerDown={(e) => handleFieldPointerDown(e, field)}
                  style={{
                    left: `${field.xPct * 100}%`,
                    top: `${field.yPct * 100}%`,
                    width: `${field.wPct * 100}%`,
                    height: `${field.hPct * 100}%`,
                  }}
                  className={`absolute border-2 rounded px-1.5 py-0.5 text-[10px] font-medium flex flex-col justify-center overflow-hidden select-none ${colorClass} ${
                    isSelected ? 'ring-2 ring-slate-900 dark:ring-white' : ''
                  } ${readOnly ? 'cursor-default' : 'cursor-move'}`}
                >
                  <div className="truncate font-semibold leading-tight">
                    {field.label}
                    {field.required ? ' *' : ''}
                  </div>
                  <div className="truncate text-[9px] opacity-80 leading-tight">
                    {field.value || field.assignedEmail}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Field Inspector */}
      {!readOnly && selectedField && onChangeFields && (
        <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-wrap items-center gap-3 text-xs">
          <input
            type="text"
            value={selectedField.label}
            onChange={(e) =>
              onChangeFields(
                fields.map((f) =>
                  f.id === selectedField.id ? { ...f, label: e.target.value } : f
                )
              )
            }
            className="px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md"
            placeholder="Field label"
          />
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={selectedField.required}
              onChange={(e) =>
                onChangeFields(
                  fields.map((f) =>
                    f.id === selectedField.id ? { ...f, required: e.target.checked } : f
                  )
                )
              }
            />
            Required
          </label>
          <span className="font-mono text-slate-500">
            X:{Math.round(selectedField.xPct * 100)}% Y:{Math.round(selectedField.yPct * 100)}%
          </span>
          <button
            type="button"
            onClick={() => {
              onChangeFields(fields.filter((f) => f.id !== selectedField.id));
              setSelectedFieldId(null);
            }}
            className="ml-auto inline-flex items-center gap-1 text-red-600 hover:text-red-700 font-medium"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove Field
          </button>
        </div>
      )}
    </div>
  );
}
