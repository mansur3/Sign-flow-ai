import { useState } from 'react';
import { AlertCircle, CheckCircle2, FileCheck2, Search, ShieldAlert, Upload } from 'lucide-react';
import { lookupVerificationById } from '../lib/signflow-service';
import { formatUtcDate, sha256Hex } from '../lib/crypto-client';
import type { VerificationRecord } from '../types/signflow';

interface VerificationPortalProps {
  initialVerificationId?: string;
  onBack?: () => void;
}

export function VerificationPortal({ initialVerificationId = '', onBack }: VerificationPortalProps) {
  const [verificationIdInput, setVerificationIdInput] = useState(initialVerificationId);
  const [record, setRecord] = useState<VerificationRecord | null>(null);
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [uploadedHash, setUploadedHash] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  const handleLookup = async (idOverride?: string) => {
    const targetId = (idOverride ?? verificationIdInput).trim();
    if (!targetId) return;
    setSearching(true);
    setLookupError(null);
    setRecord(null);
    try {
      const found = await lookupVerificationById(targetId);
      if (!found) {
        setLookupError(`No registered verification record found for ID "${targetId}".`);
      } else {
        setRecord(found);
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Verification lookup failed.');
    } finally {
      setSearching(false);
    }
  };

  const handleFileCompare = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const hex = await sha256Hex(buffer);
    setUploadedHash(hex);
    setUploadedFileName(file.name);
  };

  const hashMatches = Boolean(record && uploadedHash && record.finalSha256 === uploadedHash);
  const manifest = record?.manifestJson ? JSON.parse(record.manifestJson) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Cryptographic Document Verification Engine
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Verify finalized document integrity by Verification ID and SHA-256 byte comparison.
          </p>
        </div>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Back to Sign In
          </button>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              1. Lookup by Document Verification ID
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={verificationIdInput}
                onChange={(e) => setVerificationIdInput(e.target.value)}
                placeholder="e.g. VER-SF_A1B2C3D4"
                className="flex-1 px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
              <button
                type="button"
                disabled={searching}
                onClick={() => handleLookup()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Search className="w-3.5 h-3.5" />
                {searching ? 'Checking...' : 'Verify ID'}
              </button>
            </div>
            {lookupError && (
              <p className="text-xs text-red-600 dark:text-red-400">{lookupError}</p>
            )}
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              2. Upload Signed PDF to Verify File Integrity
            </label>
            <label className="flex flex-col items-center justify-center p-5 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-950 transition-colors">
              <Upload className="w-5 h-5 text-slate-400 mb-2" />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {uploadedFileName || 'Select PDF file to compute local SHA-256'}
              </span>
              <input type="file" accept=".pdf,application/pdf" onChange={handleFileCompare} className="hidden" />
            </label>
            {uploadedHash && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-[11px] text-slate-500">Computed File SHA-256</p>
                <p className="text-xs font-mono text-slate-900 dark:text-slate-100 break-all mt-0.5">
                  {uploadedHash}
                </p>
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            A matching SHA-256 digest confirms the uploaded file is byte-for-byte identical to the finalized record. It does not independently prove signer identity or statutory legal validity outside the registered authentication and consent evidence.
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          {!record ? (
            <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center space-y-2 text-slate-500 dark:text-slate-400">
              <FileCheck2 className="w-8 h-8 text-slate-400" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Enter a Verification ID to inspect execution integrity
              </p>
              <p className="text-xs max-w-md">
                Every completed document in SignFlow Enterprise registers an immutable Verification ID, SHA-256 digest, signatory count, and execution manifest.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <p className="text-xs font-mono text-slate-500">{record.verificationId}</p>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                    {record.documentTitle}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {record.orgName} · Jurisdiction: {record.jurisdiction || 'GLOBAL'} · Finalized {formatUtcDate(record.finalizedAt)}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  Fully Executed ({record.completedSignatures}/{record.requiredSignatories})
                </span>
              </div>

              {uploadedHash && (
                <div
                  className={`p-4 rounded-lg border flex items-start gap-3 ${
                    hashMatches
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                  }`}
                >
                  {hashMatches ? (
                    <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                  )}
                  <div className="text-xs space-y-1">
                    <p className="font-semibold text-sm">
                      {hashMatches
                        ? 'Authentic Match: Uploaded PDF matches registered finalized document.'
                        : 'Integrity Mismatch: Uploaded file does NOT match the registered finalized document.'}
                    </p>
                    <p className="font-mono break-all">Uploaded: {uploadedHash}</p>
                  </div>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500">Original Document SHA-256</p>
                  <p className="font-mono text-slate-900 dark:text-slate-100 break-all mt-1">
                    {record.originalSha256}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500">Finalized Signed PDF SHA-256</p>
                  <p className="font-mono text-slate-900 dark:text-slate-100 break-all mt-1">
                    {record.finalSha256}
                  </p>
                </div>
              </div>

              {manifest?.signatories && (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Recorded Signatories & Verification Evidence
                  </h4>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="px-3 py-2 font-medium">Signatory</th>
                          <th className="px-3 py-2 font-medium">Class / Auth</th>
                          <th className="px-3 py-2 font-medium text-right">Signed UTC</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {manifest.signatories.map((s: any, idx: number) => (
                          <tr key={idx}>
                            <td className="px-3 py-2.5">
                              <div className="font-medium text-slate-900 dark:text-white">{s.name}</div>
                              <div className="text-slate-500">{s.email}</div>
                            </td>
                            <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                              {s.signatureClass || 'electronic'} · {s.authMethod || 'email_link'}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-right text-slate-600 dark:text-slate-400">
                              {formatUtcDate(s.signedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {!uploadedHash && (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Upload the signed PDF on the left to verify its cryptographic byte integrity.</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
