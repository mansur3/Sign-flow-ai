import { useState } from 'react';
import { ArrowRight, CheckCircle2, FileCheck2, Lock, ShieldCheck } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';

interface AuthPortalProps {
  onOpenVerifier: () => void;
  onOpenInviteToken: (token: string) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function AuthPortal({
  onOpenVerifier,
  onOpenInviteToken,
  isDark,
  onToggleTheme,
}: AuthPortalProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteInput, setInviteInput] = useState('');

  const handleGoogleSignIn = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in was cancelled or blocked.');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar Contract: 3 zones */}
      <header className="flex items-center justify-between gap-8 px-6 lg:px-10 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <span className="text-lg font-bold tracking-tight font-display whitespace-nowrap shrink-0">
          SignFlow Enterprise
        </span>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={onOpenVerifier}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Verify Document
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            {isDark ? 'Light Mode' : 'Dark Mode'}
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={signingIn}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {signingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </div>
      </header>

      {/* Main Split Portal */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 lg:py-16 grid lg:grid-cols-12 gap-10 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-between space-y-8">
          <div className="space-y-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Enterprise Document Management · Electronic Signature Verification
            </p>
            <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              Isolated multi-tenant signing with cryptographic proof.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              Prepare PDFs and DOCX agreements, place exact signature coordinates, orchestrate sequential or parallel approvals, and issue SHA-256 verified legal evidence packages.
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-2.5 px-5 py-3 text-sm font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4" />
                {signingIn ? 'Authenticating...' : 'Continue with Google Workspace'}
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onOpenVerifier}
                className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <FileCheck2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Verify Signed PDF
              </button>
            </div>

            {error && (
              <p className="text-sm text-red-600 dark:text-red-400 pt-1">{error}</p>
            )}
          </div>

          {/* External Signatory Token Access */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-6 space-y-3">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              External Signatory Invitation Token
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value)}
                placeholder="Paste invitation token or signing URL"
                className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="button"
                onClick={() => {
                  const trimmed = inviteInput.trim();
                  if (!trimmed) return;
                  const match = trimmed.match(/sign=([a-zA-Z0-9]+)/);
                  onOpenInviteToken(match ? match[1] : trimmed);
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-900 dark:text-white bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Open Envelope
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-slate-200 dark:border-slate-800 pt-6 text-xs text-slate-600 dark:text-slate-400">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-200">
                <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Tenant Isolation
              </div>
              <p>Rule-enforced organization boundaries</p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                SHA-256 Chain
              </div>
              <p>Append-only tamper-evident audit log</p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-200">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                Jurisdiction Rules
              </div>
              <p>US ESIGN · EU eIDAS · India IT Act</p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 flex">
          <div className="relative w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900 min-h-[360px]">
            <img
              src="/src/assets/images/auth_hero_workspace_1797605510272.jpg"
              alt="Architectural enterprise legal signing room"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent flex flex-col justify-end p-6 text-white">
              <p className="text-xs font-mono text-slate-200">
                CRYPTOGRAPHIC EVIDENCE · PDF/A FLATTENING · MULTI-PARTY WORKFLOWS
              </p>
              <p className="text-lg font-semibold mt-1">
                Every signature bound to identity, consent, timestamp, and document hash.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
