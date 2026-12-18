import { useEffect, useState } from 'react';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { CheckCircle2, FileText, PenTool, ShieldCheck, XCircle } from 'lucide-react';
import { db } from '../lib/firebase';
import { sha256Hex } from '../lib/crypto-client';
import { SignaturePadModal, type SignatureCaptureResult } from './SignaturePadModal';
import { PdfInteractiveEditor } from './PdfInteractiveEditor';
import type { DocumentField, SigningInvite } from '../types/signflow';

interface ExternalSigningViewProps {
  rawToken: string;
  onExit: () => void;
}

export function ExternalSigningView({ rawToken, onExit }: ExternalSigningViewProps) {
  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState<SigningInvite | null>(null);
  const [tokenHash, setTokenHash] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [showSignModal, setShowSignModal] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [showDeclineBox, setShowDeclineBox] = useState(false);
  const [completedMessage, setCompletedMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const hash = await sha256Hex(rawToken.trim());
        if (!active) return;
        setTokenHash(hash);
        const snap = await getDoc(doc(db, 'signingInvites', hash));
        if (!snap.exists()) {
          setError('Invalid or expired signing invitation token.');
          return;
        }
        const data = snap.data() as SigningInvite;
        if (new Date(data.expiresAt).getTime() < Date.now()) {
          setError('This signing invitation has expired.');
          return;
        }
        setInvite(data);
        if (data.status === 'submitted') {
          setCompletedMessage('Your electronic signature has already been recorded for this envelope.');
        } else if (data.status === 'declined') {
          setCompletedMessage('This signing invitation was declined.');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load signing envelope.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [rawToken]);

  const fields: DocumentField[] = invite?.fieldsJson ? JSON.parse(invite.fieldsJson) : [];

  const handleConfirmSignature = async (result: SignatureCaptureResult) => {
    if (!invite || !tokenHash) return;
    const missingRequired = fields.filter(
      (f) => f.required && f.type !== 'signature' && f.type !== 'initials' && f.type !== 'date' && !fieldValues[f.id]?.trim()
    );
    if (missingRequired.length > 0) {
      throw new Error(`Please fill required field: ${missingRequired[0].label}`);
    }
    const payload = {
      ...result,
      fieldValues,
      submittedAt: new Date().toISOString(),
    };
    await updateDoc(doc(db, 'signingInvites', tokenHash), {
      status: 'submitted',
      submittedPayloadJson: JSON.stringify(payload),
    });
    setInvite({ ...invite, status: 'submitted' });
    setShowSignModal(false);
    setCompletedMessage(
      'Signature executed and cryptographically locked. The document owner has been notified to finalize the completed PDF.'
    );
  };

  const handleDecline = async () => {
    if (!invite || !tokenHash || !declineReason.trim()) return;
    await updateDoc(doc(db, 'signingInvites', tokenHash), {
      status: 'declined',
      submittedPayloadJson: JSON.stringify({
        declineReason: declineReason.trim(),
        declinedAt: new Date().toISOString(),
      }),
    });
    setInvite({ ...invite, status: 'declined' });
    setShowDeclineBox(false);
    setCompletedMessage('Document signing declined. Reason recorded in audit trail.');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <span className="text-base font-bold font-display whitespace-nowrap shrink-0">
          SignFlow Enterprise · Signing Room
        </span>
        <button
          type="button"
          onClick={onExit}
          className="px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
        >
          Exit Signing Room
        </button>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-6 space-y-6">
        {loading ? (
          <div className="p-12 text-center text-sm text-slate-500">
            Validating cryptographic signing token...
          </div>
        ) : error ? (
          <div className="max-w-lg mx-auto bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 rounded-xl p-6 space-y-3 text-center">
            <XCircle className="w-8 h-8 text-red-600 mx-auto" />
            <h2 className="text-base font-semibold">Envelope Unavailable</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{error}</p>
          </div>
        ) : invite ? (
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              {invite.pdfPayloadBase64 ? (
                <PdfInteractiveEditor
                  pdfBase64={invite.pdfPayloadBase64}
                  fields={fields}
                  signatories={[
                    {
                      id: invite.signatoryId,
                      name: invite.signatoryName,
                      email: invite.signatoryEmail,
                      roleTitle: 'Signatory',
                      stepOrder: 1,
                      isInternal: false,
                      authMethod: invite.authPolicy || 'email_link',
                      signatureClass: invite.signatureClass || 'electronic',
                      status: invite.status === 'submitted' ? 'signed' : 'pending',
                    },
                  ]}
                  readOnly
                />
              ) : (
                <div className="p-12 text-center text-sm text-slate-500">
                  <FileText className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                  Document preview unavailable.
                </div>
              )}
            </div>

            <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{invite.orgName}</p>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                  {invite.documentTitle}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  Signatory: {invite.signatoryName} ({invite.signatoryEmail})
                </p>
              </div>

              {completedMessage ? (
                <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-2">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    Execution Recorded
                  </div>
                  <p>{completedMessage}</p>
                </div>
              ) : (
                <>
                  {fields.filter((f) => f.type !== 'signature' && f.type !== 'initials').length > 0 && (
                    <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Assigned Input Fields
                      </p>
                      {fields
                        .filter((f) => f.type !== 'signature' && f.type !== 'initials')
                        .map((f) => (
                          <div key={f.id} className="space-y-1">
                            <label className="block text-xs text-slate-600 dark:text-slate-400">
                              {f.label} {f.required ? '*' : ''}
                            </label>
                            {f.type === 'checkbox' ? (
                              <label className="flex items-center gap-2 text-xs">
                                <input
                                  type="checkbox"
                                  checked={fieldValues[f.id] === 'Confirmed'}
                                  onChange={(e) =>
                                    setFieldValues((prev) => ({
                                      ...prev,
                                      [f.id]: e.target.checked ? 'Confirmed' : '',
                                    }))
                                  }
                                />
                                Confirm {f.label}
                              </label>
                            ) : (
                              <input
                                type={f.type === 'date' ? 'date' : 'text'}
                                value={fieldValues[f.id] || ''}
                                onChange={(e) =>
                                  setFieldValues((prev) => ({ ...prev, [f.id]: e.target.value }))
                                }
                                className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                              />
                            )}
                          </div>
                        ))}
                    </div>
                  )}

                  <div className="space-y-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowSignModal(true)}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
                    >
                      <PenTool className="w-4 h-4" />
                      Review Consent & Sign
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowDeclineBox((v) => !v)}
                      className="w-full px-4 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg"
                    >
                      Decline to Sign
                    </button>
                  </div>

                  {showDeclineBox && (
                    <div className="p-3 rounded-lg border border-red-200 dark:border-red-800 space-y-2">
                      <textarea
                        rows={2}
                        value={declineReason}
                        onChange={(e) => setDeclineReason(e.target.value)}
                        placeholder="Provide reason for declining..."
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
                      />
                      <button
                        type="button"
                        onClick={handleDecline}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
                      >
                        Confirm Decline
                      </button>
                    </div>
                  )}
                </>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-500">
                <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                <span>Idempotent token-bound signing session · SHA-256 verifiable</span>
              </div>
            </div>
          </div>
        ) : null}
      </main>

      {invite && (
        <SignaturePadModal
          isOpen={showSignModal}
          signatoryName={invite.signatoryName}
          signatoryEmail={invite.signatoryEmail}
          authMethod={invite.authPolicy || 'email_link'}
          signatureClass={invite.signatureClass || 'electronic'}
          onClose={() => setShowSignModal(false)}
          onConfirm={handleConfirmSignature}
        />
      )}
    </div>
  );
}
