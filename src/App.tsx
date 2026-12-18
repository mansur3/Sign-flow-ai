import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Building2, ShieldCheck } from 'lucide-react';
import { auth, logOut, testConnection } from './lib/firebase';
import {
  createOrganizationWorkspace,
  getOrCreateUserProfile,
  listUserOrganizations,
  SUPER_ADMIN_EMAIL,
  updateUserActiveOrg,
} from './lib/signflow-service';
import { AuthPortal } from './components/AuthPortal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExternalSigningView } from './components/ExternalSigningView';
import { MainWorkspace } from './components/MainWorkspace';
import { VerificationPortal } from './components/VerificationPortal';
import type { JurisdictionCode, Organization } from './types/signflow';

function SignFlowAppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrg, setActiveOrg] = useState<Organization | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  // Public / Token Routes
  const [externalToken, setExternalToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('sign');
  });
  const [publicVerifierMode, setPublicVerifierMode] = useState(false);

  // Onboarding Form State
  const [orgName, setOrgName] = useState('');
  const [orgJurisdiction, setOrgJurisdiction] = useState<JurisdictionCode>('US');
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);

  // Theme
  const [isDark, setIsDark] = useState<boolean>(() => {
    return localStorage.getItem('signflow_theme') === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('signflow_theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  useEffect(() => {
    testConnection();
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const isSuperAdmin =
    Boolean(firebaseUser?.emailVerified) &&
    firebaseUser?.email?.toLowerCase() === SUPER_ADMIN_EMAIL;

  const hydrateOrganizations = async (u: User) => {
    setLoadingWorkspace(true);
    try {
      const profile = await getOrCreateUserProfile({
        uid: u.uid,
        email: u.email || '',
        displayName: u.displayName || u.email?.split('@')[0] || 'Enterprise User',
      });
      const orgs = await listUserOrganizations(
        u.uid,
        Boolean(u.emailVerified && u.email?.toLowerCase() === SUPER_ADMIN_EMAIL)
      );
      setOrganizations(orgs);
      if (orgs.length > 0) {
        const preferred =
          orgs.find((o) => o.id === profile.activeOrgId) || orgs[0];
        setActiveOrg(preferred);
      } else {
        setActiveOrg(null);
      }
    } finally {
      setLoadingWorkspace(false);
    }
  };

  useEffect(() => {
    if (authReady && firebaseUser) {
      hydrateOrganizations(firebaseUser);
    } else if (authReady && !firebaseUser) {
      setOrganizations([]);
      setActiveOrg(null);
    }
  }, [authReady, firebaseUser?.uid]);

  if (externalToken) {
    return (
      <ExternalSigningView
        rawToken={externalToken}
        onExit={() => {
          setExternalToken(null);
          window.history.replaceState({}, '', window.location.pathname);
        }}
      />
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500">
        Initializing SignFlow Enterprise...
      </div>
    );
  }

  if (!firebaseUser) {
    if (publicVerifierMode) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-6 lg:p-10 max-w-6xl mx-auto">
          <VerificationPortal onBack={() => setPublicVerifierMode(false)} />
        </div>
      );
    }
    return (
      <AuthPortal
        onOpenVerifier={() => setPublicVerifierMode(true)}
        onOpenInviteToken={(tok) => setExternalToken(tok)}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
      />
    );
  }

  if (loadingWorkspace) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500">
        Loading isolated tenant workspace...
      </div>
    );
  }

  if (!activeOrg) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-6">
        <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Building2 className="w-5 h-5 text-blue-600" />
              <h1 className="text-lg font-bold">Provision Organization Workspace</h1>
            </div>
            <button
              type="button"
              onClick={() => logOut()}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
            >
              Sign Out
            </button>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Signed in as <span className="font-semibold">{firebaseUser.email}</span>. Create your isolated enterprise tenant with default departments, starter legal templates, and cryptographic audit chain.
          </p>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!orgName.trim()) return;
              setCreatingOrg(true);
              setOnboardingError(null);
              try {
                const org = await createOrganizationWorkspace({
                  ownerUid: firebaseUser.uid,
                  ownerEmail: firebaseUser.email || '',
                  ownerName:
                    firebaseUser.displayName ||
                    firebaseUser.email?.split('@')[0] ||
                    'Owner',
                  name: orgName,
                  jurisdiction: orgJurisdiction,
                });
                setOrganizations([org]);
                setActiveOrg(org);
              } catch (err) {
                setOnboardingError(
                  err instanceof Error ? err.message : 'Workspace creation failed.'
                );
              } finally {
                setCreatingOrg(false);
              }
            }}
            className="space-y-4"
          >
            <div className="space-y-1">
              <label className="block text-xs font-medium">Organization / Legal Entity Name</label>
              <input
                type="text"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="e.g. Acme Holdings Inc."
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium">Primary Regulatory Jurisdiction</label>
              <select
                value={orgJurisdiction}
                onChange={(e) => setOrgJurisdiction(e.target.value as JurisdictionCode)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="US">United States (ESIGN / UETA)</option>
                <option value="EU">European Union (eIDAS / GDPR)</option>
                <option value="UK">United Kingdom (ECA 2000 / UK GDPR)</option>
                <option value="IN">India (IT Act 2000 / BSA 2023 / DPDP)</option>
                <option value="GLOBAL">Global Multi-Jurisdiction Standard</option>
              </select>
            </div>
            {onboardingError && (
              <p className="text-xs text-red-600 dark:text-red-400">{onboardingError}</p>
            )}
            <button
              type="submit"
              disabled={creatingOrg}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {creatingOrg ? 'Provisioning Isolated Tenant...' : 'Create Isolated Workspace'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <MainWorkspace
      user={{
        uid: firebaseUser.uid,
        email: firebaseUser.email || '',
        displayName:
          firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'User',
      }}
      isSuperAdmin={isSuperAdmin}
      organizations={organizations}
      activeOrg={activeOrg}
      onSelectOrg={async (org) => {
        setActiveOrg(org);
        await updateUserActiveOrg(firebaseUser.uid, org.id);
      }}
      onOrgsUpdated={async () => {
        await hydrateOrganizations(firebaseUser);
      }}
      onSignOut={() => logOut()}
      onOpenExternalToken={(tok) => setExternalToken(tok)}
      isDark={isDark}
      onToggleTheme={() => setIsDark((d) => !d)}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SignFlowAppShell />
    </ErrorBoundary>
  );
}
