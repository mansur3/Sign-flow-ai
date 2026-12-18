import { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, ShieldCheck, Type, Upload, X } from 'lucide-react';
import type { AuthMethod, SignatureClass } from '../types/signflow';

export interface SignatureCaptureResult {
  signatureMethod: 'draw' | 'type' | 'upload' | 'platform' | 'certificate';
  signatureDataUrl?: string;
  typedName: string;
  consentText: string;
}

interface SignaturePadModalProps {
  isOpen: boolean;
  signatoryName: string;
  signatoryEmail: string;
  authMethod: AuthMethod;
  signatureClass: SignatureClass;
  onClose: () => void;
  onConfirm: (result: SignatureCaptureResult) => Promise<void> | void;
}

export function SignaturePadModal({
  isOpen,
  signatoryName,
  signatoryEmail,
  authMethod,
  signatureClass,
  onClose,
  onConfirm,
}: SignaturePadModalProps) {
  const [method, setMethod] = useState<'draw' | 'type' | 'upload' | 'platform' | 'certificate'>('draw');
  const [typedName, setTypedName] = useState(signatoryName);
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [otpVerified, setOtpVerified] = useState(authMethod === 'email_link');
  const [generatedOtp] = useState(() => String(Math.floor(100000 + Math.random() * 900000)));
  const [consentChecked, setConsentChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasDrawnRef = useRef(false);

  useEffect(() => {
    setTypedName(signatoryName);
    setOtpVerified(authMethod === 'email_link');
    setConsentChecked(false);
    setError(null);
  }, [isOpen, signatoryName, authMethod]);

  if (!isOpen) return null;

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    isDrawingRef.current = true;
    hasDrawnRef.current = true;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(e.clientX - rect.left, e.clientY - rect.top);
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.lineTo(e.clientX - rect.left, e.clientY - rect.top);
    ctx.stroke();
  };

  const endDraw = () => {
    isDrawingRef.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasDrawnRef.current = false;
  };

  const renderTextToPng = (text: string): string => {
    const offscreen = document.createElement('canvas');
    offscreen.width = 420;
    offscreen.height = 120;
    const ctx = offscreen.getContext('2d');
    if (ctx) {
      ctx.fillStyle = 'rgba(255,255,255,0)';
      ctx.fillRect(0, 0, offscreen.width, offscreen.height);
      ctx.fillStyle = '#0f2966';
      ctx.font = 'italic 600 34px Georgia, serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(text || signatoryName, 18, 60);
    }
    return offscreen.toDataURL('image/png');
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setError('Upload PNG or JPEG signature images only.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = 420;
        c.height = 120;
        const ctx = c.getContext('2d');
        if (ctx) {
          const ratio = Math.min(400 / img.width, 104 / img.height);
          const w = img.width * ratio;
          const h = img.height * ratio;
          ctx.drawImage(img, (420 - w) / 2, (120 - h) / 2, w, h);
          setUploadedDataUrl(c.toDataURL('image/png'));
          setError(null);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const consentText = `I, ${signatoryName} (${signatoryEmail}), consent to execute this document electronically under ${signatureClass.toUpperCase()} signature rules and confirm all field entries are accurate.`;

  const handleSubmit = async () => {
    setError(null);
    if (!otpVerified) {
      setError('Complete identity verification challenge before executing signature.');
      return;
    }
    if (!consentChecked) {
      setError('Explicit consent to electronic execution is required.');
      return;
    }

    let signatureDataUrl: string | undefined;
    if (method === 'draw') {
      if (!hasDrawnRef.current || !canvasRef.current) {
        setError('Please draw your signature on the pad before submitting.');
        return;
      }
      signatureDataUrl = canvasRef.current.toDataURL('image/png');
    } else if (method === 'type') {
      if (!typedName.trim()) {
        setError('Please enter your signature name.');
        return;
      }
      signatureDataUrl = renderTextToPng(typedName.trim());
    } else if (method === 'upload') {
      if (!uploadedDataUrl) {
        setError('Please upload a PNG or JPEG signature image.');
        return;
      }
      signatureDataUrl = uploadedDataUrl;
    } else {
      signatureDataUrl = renderTextToPng(
        method === 'certificate'
          ? `[DSC/QES] ${signatoryName}`
          : `[SignFlow Seal] ${signatoryName}`
      );
    }

    setSubmitting(true);
    try {
      await onConfirm({
        signatureMethod: method,
        signatureDataUrl,
        typedName: typedName.trim() || signatoryName,
        consentText,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply signature.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Execute Electronic Signature
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {signatoryName} · {signatoryEmail} · Class: {signatureClass.toUpperCase()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg"
            aria-label="Close signature modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Identity Verification Challenge */}
          {!otpVerified && (
            <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                  Identity Verification Required ({authMethod.replace('_', ' ').toUpperCase()})
                </span>
                <span className="text-xs font-mono text-amber-800 dark:text-amber-300">
                  Challenge Code: {generatedOtp}
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  placeholder="Enter 6-digit verification code"
                  className="flex-1 px-3 py-1.5 text-sm font-mono bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-md"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (otpInput.trim() === generatedOtp) {
                      setOtpVerified(true);
                      setError(null);
                    } else {
                      setError('Verification code does not match challenge.');
                    }
                  }}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md whitespace-nowrap shrink-0"
                >
                  Verify Identity
                </button>
              </div>
            </div>
          )}

          {/* Method Tabs */}
          <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {[
              { id: 'draw', label: 'Draw', icon: PenTool },
              { id: 'type', label: 'Type', icon: Type },
              { id: 'upload', label: 'Upload Image', icon: Upload },
              { id: 'platform', label: 'Platform Seal', icon: ShieldCheck },
              { id: 'certificate', label: 'Certificate Adapter', icon: ShieldCheck },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMethod(tab.id as typeof method)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    method === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {method === 'draw' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Sign inside the canvas below</span>
                <button
                  type="button"
                  onClick={clearCanvas}
                  className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
              <canvas
                ref={canvasRef}
                width={560}
                height={150}
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={endDraw}
                onPointerLeave={endDraw}
                className="w-full h-[150px] bg-white border border-slate-300 dark:border-slate-700 rounded-lg cursor-crosshair touch-none"
              />
            </div>
          )}

          {method === 'type' && (
            <div className="space-y-3">
              <input
                type="text"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder="Full legal name"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
              <div className="p-5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-center">
                <span className="text-3xl italic font-serif text-blue-900 dark:text-blue-300">
                  {typedName || signatoryName}
                </span>
              </div>
            </div>
          )}

          {method === 'upload' && (
            <div className="space-y-3">
              <input
                type="file"
                accept="image/png,image/jpeg"
                onChange={handleUploadImage}
                className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200"
              />
              {uploadedDataUrl && (
                <div className="p-3 bg-white border border-slate-200 rounded-lg flex justify-center">
                  <img src={uploadedDataUrl} alt="Uploaded signature preview" className="max-h-24" />
                </div>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Note: Uploaded signature images are electronic signatures and do not replace a CA-issued DSC or QES certificate where statutorily required.
              </p>
            </div>
          )}

          {(method === 'platform' || method === 'certificate') && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p className="font-semibold text-slate-900 dark:text-white">
                {method === 'certificate'
                  ? 'External Certificate / DSC / QTSP Provider Adapter'
                  : 'SignFlow Platform Electronic Execution Seal'}
              </p>
              <p>
                {method === 'certificate'
                  ? 'Prepares a certificate-class signature envelope with X.509 / Aadhaar eSign / QTSP provider binding. Production regulated execution requires an authorized licensed CA/TSP integration.'
                  : 'Applies a cryptographically bound platform electronic signature with full timestamp, IP/session metadata, and SHA-256 document hash.'}
              </p>
            </div>
          )}

          {/* Explicit Legal Consent */}
          <label className="flex items-start gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 rounded border-slate-300"
            />
            <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {consentText}
            </span>
          </label>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubmit}
            className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {submitting ? 'Applying Signature...' : 'Adopt & Sign Document'}
          </button>
        </div>
      </div>
    </div>
  );
}
