import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  BarChart3,
  Building2,
  CheckCircle2,
  Code2,
  Copy,
  CreditCard,
  Download,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderOpen,
  GitBranch,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PenTool,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import {
  downloadBase64File,
  downloadTextFile,
  formatUtcDate,
  generateId,
  uint8ArrayToBase64,
} from '../lib/crypto-client';
import { evaluateDocumentEligibility, JURISDICTION_FRAMEWORKS } from '../lib/compliance-matrix';
import {
  addOrgMember,
  appendAuditEvent,
  archiveOrDeleteDocument,
  changeSubscriptionPlan,
  createDepartment,
  createOrganizationWorkspace,
  createPdfDocumentRecord,
  createTemplateRecord,
  createWebhookSubscription,
  dispatchSigningInvitations,
  loadOrgWorkspaceData,
  recordInternalSignatoryExecution,
  saveDocumentEditorState,
  setOrganizationSuspension,
  syncExternalInvitesForDocument,
  updateApprovalDecision,
  updateOrganizationSettings,
  updateOrgMemberRole,
  verifyAuditChainIntegrity,
} from '../lib/signflow-service';
import { DashboardAnalytics } from './DashboardAnalytics';
import { PdfInteractiveEditor } from './PdfInteractiveEditor';
import { RichLegalDocEditor, type VisualDocumentPayload } from './RichLegalDocEditor';
import { SignaturePadModal, type SignatureCaptureResult } from './SignaturePadModal';
import { VerificationPortal } from './VerificationPortal';
import type {
  ApprovalStep,
  AuditEvent,
  BillingTransaction,
  Department,
  DocumentField,
  DocumentRecord,
  JurisdictionCode,
  NavSection,
  NotificationLog,
  OrgMember,
  Organization,
  SignatoryItem,
  SigningMode,
  SigningPolicy,
  SubscriptionPlan,
  TemplateRecord,
  UserRole,
  WebhookConfig,
} from '../types/signflow';

interface MainWorkspaceProps {
  user: { uid: string; email: string; displayName: string };
  isSuperAdmin: boolean;
  organizations: Organization[];
  activeOrg: Organization;
  onSelectOrg: (org: Organization) => void;
  onOrgsUpdated: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onOpenExternalToken: (token: string) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string; icon: any }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'documents', label: 'Documents', icon: FolderOpen },
  { id: 'create', label: 'Create Document', icon: FilePlus2 },
  { id: 'templates', label: 'Templates', icon: Layers },
  { id: 'requests', label: 'Signing Requests', icon: Send },
  { id: 'approvals', label: 'Approvals', icon: GitBranch },
  { id: 'employees', label: 'Employees', icon: Users },
  { id: 'departments', label: 'Departments', icon: Building2 },
  { id: 'verification', label: 'Verification', icon: FileCheck2 },
  { id: 'audit', label: 'Audit Logs', icon: ShieldCheck },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'integrations', label: 'Integrations', icon: Code2 },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const ROLE_AVATARS: Record<string, string> = {
  org_owner: '/src/assets/images/avatar_org_owner_1797605510018.jpg',
  org_admin: '/src/assets/images/avatar_hr_director_1797605508564.jpg',
  auditor: '/src/assets/images/avatar_legal_counsel_1797605510298.jpg',
};

export function MainWorkspace({
  user,
  isSuperAdmin,
  organizations,
  activeOrg,
  onSelectOrg,
  onOrgsUpdated,
  onSignOut,
  onOpenExternalToken,
  isDark,
  onToggleTheme,
}: MainWorkspaceProps) {
  const [section, setSection] = useState<NavSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Workspace Data
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookConfig[]>([]);
  const [billing, setBilling] = useState<BillingTransaction[]>([]);

  // Active Document Editor Workbench
  const [selectedDoc, setSelectedDoc] = useState<DocumentRecord | null>(null);
  const [editorTab, setEditorTab] = useState<'pdf' | 'signatories' | 'approvals' | 'evidence'>('pdf');
  const [editFields, setEditFields] = useState<DocumentField[]>([]);
  const [editSignatories, setEditSignatories] = useState<SignatoryItem[]>([]);
  const [editApprovals, setEditApprovals] = useState<ApprovalStep[]>([]);
  const [editSigningMode, setEditSigningMode] = useState<SigningMode>('sequential');
  const [activeSignModalSigner, setActiveSignModalSigner] = useState<SignatoryItem | null>(null);

  // Document Filters
  const [docSearch, setDocSearch] = useState('');
  const [docStatusFilter, setDocStatusFilter] = useState<string>('all');

  // Create Document Form
  const [createTitle, setCreateTitle] = useState('');
  const [createCategory, setCreateCategory] = useState('Employment Agreement');
  const [createJurisdiction, setCreateJurisdiction] = useState<JurisdictionCode>(activeOrg.jurisdiction);
  const [createFolder, setCreateFolder] = useState('Contracts');
  const [createSigningMode, setCreateSigningMode] = useState<SigningMode>('sequential');
  const [createDepartmentId, setCreateDepartmentId] = useState('');
  const [createBody, setCreateBody] = useState('');
  const [visualDocPayload, setVisualDocPayload] = useState<VisualDocumentPayload | null>(null);
  const [createSourceMode, setCreateSourceMode] = useState<'author' | 'pdf' | 'docx'>('author');
  const [uploadedFileBase64, setUploadedFileBase64] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [creatingDoc, setCreatingDoc] = useState(false);

  // Signatory Add Form
  const [newSignerName, setNewSignerName] = useState('');
  const [newSignerEmail, setNewSignerEmail] = useState('');
  const [newSignerRole, setNewSignerRole] = useState('External Counterparty');
  const [newSignerStep, setNewSignerStep] = useState(1);
  const [newSignerAuth, setNewSignerAuth] = useState<'email_link' | 'email_otp' | 'mfa' | 'certificate'>('email_otp');
  const [newSignerClass, setNewSignerClass] = useState<'electronic' | 'advanced' | 'qualified' | 'certificate'>('electronic');

  // Approval Add Form
  const [newApproverEmail, setNewApproverEmail] = useState('');
  const [newApproverRole, setNewApproverRole] = useState('Legal Counsel');

  // Templates Form
  const [tplTitle, setTplTitle] = useState('');
  const [tplCategory, setTplCategory] = useState('Non-Disclosure Agreement');
  const [tplBody, setTplBody] = useState('');
  const [tplJurisdiction, setTplJurisdiction] = useState<JurisdictionCode>('GLOBAL');

  // Team / Dept / Webhook / Org forms
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('doc_creator');
  const [inviteDept, setInviteDept] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptLead, setDeptLead] = useState('');
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whTestResult, setWhTestResult] = useState<string | null>(null);
  const [openApiSpec, setOpenApiSpec] = useState<string | null>(null);

  // Settings & New Org
  const [orgNameEdit, setOrgNameEdit] = useState(activeOrg.name);
  const [orgJurisdictionEdit, setOrgJurisdictionEdit] = useState<JurisdictionCode>(activeOrg.jurisdiction);
  const [orgPolicyEdit, setOrgPolicyEdit] = useState<SigningPolicy>(activeOrg.signingPolicy || 'otp_required');
  const [orgRetentionEdit, setOrgRetentionEdit] = useState(activeOrg.retentionDays || 2555);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgJurisdiction, setNewOrgJurisdiction] = useState<JurisdictionCode>('US');

  // Audit Chain Verification
  const [chainVerification, setChainVerification] = useState<{
    valid: boolean;
    checkedCount: number;
    brokenAtId?: string;
  } | null>(null);

  const currentMember = members.find((m) => m.uid === user.uid);
  const currentRole: UserRole =
    currentMember?.role || (activeOrg.ownerUid === user.uid ? 'org_owner' : 'employee');

  const notify = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 4500);
  };

  const refreshWorkspace = async () => {
    setLoading(true);
    try {
      const data = await loadOrgWorkspaceData(activeOrg.id, isSuperAdmin ? 'org_owner' : currentMember?.role);
      setMembers(data.members);
      setDepartments(data.departments);
      setDocuments(data.documents);
      setTemplates(data.templates);
      setAuditEvents(data.auditEvents);
      setNotifications(data.notifications);
      setWebhooks(data.webhooks);
      setBilling(data.billing);
      if (selectedDoc) {
        const refreshedDoc = data.documents.find((d) => d.id === selectedDoc.id);
        if (refreshedDoc) openDocumentWorkbench(refreshedDoc);
      }
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to load workspace data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedDoc(null);
    setOrgNameEdit(activeOrg.name);
    setOrgJurisdictionEdit(activeOrg.jurisdiction);
    setOrgPolicyEdit(activeOrg.signingPolicy || 'otp_required');
    setOrgRetentionEdit(activeOrg.retentionDays || 2555);
    setCreateJurisdiction(activeOrg.jurisdiction);
    refreshWorkspace();
  }, [activeOrg.id]);

  const openDocumentWorkbench = (docItem: DocumentRecord) => {
    setSelectedDoc(docItem);
    setEditFields(docItem.fieldsJson ? JSON.parse(docItem.fieldsJson) : []);
    setEditSignatories(docItem.signatoriesJson ? JSON.parse(docItem.signatoriesJson) : []);
    setEditApprovals(docItem.approvalsJson ? JSON.parse(docItem.approvalsJson) : []);
    setEditSigningMode(docItem.signingMode);
    setEditorTab('pdf');
  };

  const filteredDocuments = useMemo(() => {
    return documents.filter((d) => {
      const matchesStatus = docStatusFilter === 'all' || d.status === docStatusFilter;
      const q = docSearch.trim().toLowerCase();
      const matchesQuery =
        !q ||
        d.title.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q) ||
        (d.verificationId || '').toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        d.creatorEmail.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [documents, docSearch, docStatusFilter]);

  const handleUploadSourceFile = (e: React.ChangeEvent<HTMLInputElement>, expected: 'pdf' | 'docx') => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 520_000) {
      notify('err', 'Please choose a file under 500 KB for embedded workspace processing.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const arr = new Uint8Array(reader.result as ArrayBuffer);
      setUploadedFileBase64(uint8ArrayToBase64(arr));
      setUploadedFileName(file.name);
      if (!createTitle.trim()) {
        setCreateTitle(file.name.replace(/\.(pdf|docx?)$/i, ''));
      }
      setCreateSourceMode(expected);
    };
    reader.readAsArrayBuffer(file);
  };

  const handleCreateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createTitle.trim()) {
      notify('err', 'Document title is required.');
      return;
    }
    setCreatingDoc(true);
    try {
      const created = await createPdfDocumentRecord({
        org: activeOrg,
        actor: user,
        title: createTitle,
        folder: createFolder,
        category: createCategory,
        jurisdiction: createJurisdiction,
        signingMode: createSigningMode,
        departmentId: createDepartmentId || undefined,
        bodyText: (createSourceMode === 'author' ? visualDocPayload?.plainText : undefined) || createBody || undefined,
        visualDoc: createSourceMode === 'author' ? (visualDocPayload || undefined) : undefined,
        uploadedPdfBase64: createSourceMode === 'pdf' ? uploadedFileBase64 : undefined,
        uploadedDocxBase64: createSourceMode === 'docx' ? uploadedFileBase64 : undefined,
        uploadedDocxName: createSourceMode === 'docx' ? uploadedFileName : undefined,
      });
      notify('ok', `Created "${created.title}" (${created.pageCount} pages, SHA-256 hashed).`);
      setCreateTitle('');
      setCreateBody('');
      setVisualDocPayload(null);
      setUploadedFileBase64('');
      setUploadedFileName('');
      await refreshWorkspace();
      openDocumentWorkbench(created);
      setSection('documents');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not create document.');
    } finally {
      setCreatingDoc(false);
    }
  };

  const handleSaveEditor = async () => {
    if (!selectedDoc) return;
    try {
      await saveDocumentEditorState({
        orgId: activeOrg.id,
        docId: selectedDoc.id,
        fields: editFields,
        signatories: editSignatories,
        approvals: editApprovals,
        signingMode: editSigningMode,
        actor: user,
      });
      notify('ok', 'Document fields, signatories, and workflow saved.');
      await refreshWorkspace();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to save document.');
    }
  };

  const handleDispatchWorkflow = async () => {
    if (!selectedDoc) return;
    if (editSignatories.length === 0) {
      notify('err', 'Add at least one signatory before dispatching.');
      return;
    }
    try {
      await dispatchSigningInvitations({
        org: activeOrg,
        docRecord: { ...selectedDoc, signingMode: editSigningMode },
        fields: editFields,
        signatories: editSignatories,
        approvals: editApprovals,
        actor: user,
      });
      notify('ok', 'Workflow dispatched and unique invitation tokens generated.');
      await refreshWorkspace();
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Failed to dispatch workflow.');
    }
  };

  const handleConfirmInternalSignature = async (result: SignatureCaptureResult) => {
    if (!selectedDoc || !activeSignModalSigner) return;
    const res = await recordInternalSignatoryExecution({
      org: activeOrg,
      docRecord: selectedDoc,
      signatoryId: activeSignModalSigner.id,
      signatureMethod: result.signatureMethod,
      signatureDataUrl: result.signatureDataUrl,
      typedName: result.typedName,
      consentText: result.consentText,
      fieldValues: {},
      actor: user,
    });
    setActiveSignModalSigner(null);
    if (res.finalized) {
      notify('ok', `Document finalized! Verification ID: ${res.verificationId}`);
    } else {
      notify('ok', 'Signature recorded. Workflow advanced to next pending signatory.');
    }
    await refreshWorkspace();
  };

  const handleDownloadEvidenceZip = async (docItem: DocumentRecord) => {
    const pdfBase64 = docItem.finalPdfBase64 || docItem.pdfPayloadBase64;
    if (!pdfBase64) {
      notify('err', 'No PDF binary available for this document.');
      return;
    }
    try {
      const docAudit = auditEvents.filter((e) => e.documentId === docItem.id);
      const res = await authFetch('/api/evidence/package', {
        method: 'POST',
        body: JSON.stringify({
          documentId: docItem.id,
          documentTitle: docItem.title,
          organizationName: activeOrg.name,
          jurisdiction: docItem.jurisdiction,
          originalSha256: docItem.originalSha256,
          finalSha256: docItem.finalSha256 || docItem.originalSha256,
          verificationId: docItem.verificationId || 'PENDING_COMPLETION',
          pdfBase64,
          signatories: docItem.signatoriesJson ? JSON.parse(docItem.signatoriesJson) : [],
          auditEvents: docAudit,
        }),
      });
      if (!res.ok) throw new Error('Failed to assemble evidence archive.');
      const data = await res.json();
      downloadBase64File(data.zipBase64, data.fileName, 'application/zip');
      await appendAuditEvent({
        orgId: activeOrg.id,
        documentId: docItem.id,
        actorUid: user.uid,
        actorEmail: user.email,
        eventType: 'evidence.downloaded',
        summary: `Downloaded verifiable Legal Evidence Package (${data.fileName}).`,
      });
      notify('ok', `Downloaded ${data.fileName}`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Evidence export failed.');
    }
  };

  const handleExportCsvReport = async () => {
    const rows = [
      ['Document ID', 'Title', 'Category', 'Jurisdiction', 'Status', 'Signing Mode', 'Verification ID', 'Original SHA-256', 'Final SHA-256', 'Created UTC'],
      ...documents.map((d) => [
        d.id,
        `"${d.title.replace(/"/g, '""')}"`,
        d.category,
        d.jurisdiction,
        d.status,
        d.signingMode,
        d.verificationId || '',
        d.originalSha256,
        d.finalSha256 || '',
        d.createdAt,
      ]),
    ];
    downloadTextFile(rows.map((r) => r.join(',')).join('\n'), `${activeOrg.slug}-compliance-report.csv`);
    await appendAuditEvent({
      orgId: activeOrg.id,
      actorUid: user.uid,
      actorEmail: user.email,
      eventType: 'report.exported',
      summary: `Exported CSV compliance report (${documents.length} records).`,
    });
    notify('ok', 'Exported CSV compliance report.');
  };

  const eligibilityPreview = evaluateDocumentEligibility(createCategory, createJurisdiction);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-base font-bold font-display tracking-tight whitespace-nowrap shrink-0">
            SignFlow Enterprise
          </span>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1 text-slate-500"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tenant Switcher */}
        <div className="p-3 border-b border-slate-200 dark:border-slate-800">
          <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
            Isolated Workspace
          </label>
          <select
            value={activeOrg.id}
            onChange={(e) => {
              const found = organizations.find((o) => o.id === e.target.value);
              if (found) onSelectOrg(found);
            }}
            className="w-full px-2.5 py-1.5 text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.jurisdiction})
              </option>
            ))}
          </select>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id && !selectedDoc;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedDoc(null);
                  setSection(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                setSelectedDoc(null);
                setSection('super_admin');
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 mt-2 ${
                section === 'super_admin' && !selectedDoc
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Shield className="w-4 h-4 shrink-0" />
              Super Admin
            </button>
          )}
        </nav>

        {/* User Profile Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <img
            src={ROLE_AVATARS[currentRole] || ROLE_AVATARS.org_owner}
            alt={user.displayName}
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold truncate">{user.displayName}</p>
            <p className="text-[11px] text-slate-500 truncate">
              {currentRole.replace('_', ' ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            title="Sign Out"
            className="p-1.5 text-slate-500 hover:text-red-600 rounded-lg"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract */}
        <header className="flex items-center justify-between gap-6 px-6 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              <span>{activeOrg.name}</span>
              <span className="mx-2">/</span>
              <span className="font-semibold text-slate-900 dark:text-white capitalize">
                {selectedDoc ? selectedDoc.title : section.replace('_', ' ')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              aria-label="Toggle color theme"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={refreshWorkspace}
              className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              aria-label="Refresh workspace"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {currentRole !== 'auditor' && (
              <button
                type="button"
                onClick={() => {
                  setSelectedDoc(null);
                  setSection('create');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                New Document
              </button>
            )}
          </div>
        </header>

        {/* Toast Banner */}
        {toast && (
          <div
            className={`mx-6 mt-4 px-4 py-2.5 rounded-lg border text-xs font-medium flex items-center justify-between ${
              toast.kind === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
            }`}
          >
            <span>{toast.text}</span>
            <button type="button" onClick={() => setToast(null)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Viewport Body */}
        <main className="flex-1 p-6 max-w-[1400px] w-full mx-auto space-y-6">
          {/* DOCUMENT PREPARATION & WORKFLOW WORKBENCH */}
          {selectedDoc ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <button
                      type="button"
                      onClick={() => setSelectedDoc(null)}
                      className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                    >
                      Documents
                    </button>
                    <span>/</span>
                    <span className="font-mono">{selectedDoc.id}</span>
                    <span>·</span>
                    <span className="font-mono uppercase">{selectedDoc.status.replace('_', ' ')}</span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                    {selectedDoc.title}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedDoc.status !== 'completed' && currentRole !== 'auditor' && (
                    <>
                      <button
                        type="button"
                        onClick={handleSaveEditor}
                        className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
                      >
                        Save Draft
                      </button>
                      <button
                        type="button"
                        onClick={handleDispatchWorkflow}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Dispatch Workflow
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const b64 = selectedDoc.finalPdfBase64 || selectedDoc.pdfPayloadBase64;
                      if (b64) {
                        downloadBase64File(b64, `${selectedDoc.id}.pdf`, 'application/pdf');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadEvidenceZip(selectedDoc)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    Evidence Package (.zip)
                  </button>
                </div>
              </div>

              {/* Workbench Tabs */}
              <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
                {[
                  { id: 'pdf', label: '1. PDF & Field Placement' },
                  { id: 'signatories', label: `2. Signatories & Workflow (${editSignatories.length})` },
                  { id: 'approvals', label: `3. Internal Approvals (${editApprovals.length})` },
                  { id: 'evidence', label: '4. Integrity & Evidence' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setEditorTab(t.id as typeof editorTab)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      editorTab === t.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {editorTab === 'pdf' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                  {selectedDoc.finalPdfBase64 || selectedDoc.pdfPayloadBase64 ? (
                    <PdfInteractiveEditor
                      pdfBase64={selectedDoc.finalPdfBase64 || selectedDoc.pdfPayloadBase64 || ''}
                      fields={editFields}
                      signatories={editSignatories}
                      onChangeFields={setEditFields}
                      readOnly={selectedDoc.status === 'completed' || currentRole === 'auditor'}
                    />
                  ) : (
                    <p className="text-sm text-slate-500">PDF payload missing.</p>
                  )}
                </div>
              )}

              {editorTab === 'signatories' && (
                <div className="grid lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                    <h3 className="text-sm font-semibold">Workflow Mode & Add Signatory</h3>
                    <div className="space-y-1">
                      <label className="block text-xs text-slate-500">Signing Sequence Mode</label>
                      <select
                        value={editSigningMode}
                        disabled={selectedDoc.status === 'completed'}
                        onChange={(e) => setEditSigningMode(e.target.value as SigningMode)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      >
                        <option value="sequential">Sequential (Step 1 → Step 2 → Step 3)</option>
                        <option value="parallel">Parallel (All Signatories Simultaneously)</option>
                        <option value="hybrid">Hybrid (Grouped Sequential + Parallel)</option>
                        <option value="conditional">Conditional (Approval-Gated Routing)</option>
                      </select>
                    </div>

                    {selectedDoc.status !== 'completed' && currentRole !== 'auditor' && (
                      <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                        <input
                          type="text"
                          value={newSignerName}
                          onChange={(e) => setNewSignerName(e.target.value)}
                          placeholder="Signatory full name"
                          className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                        />
                        <input
                          type="email"
                          value={newSignerEmail}
                          onChange={(e) => setNewSignerEmail(e.target.value)}
                          placeholder="Signatory email"
                          className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={newSignerRole}
                            onChange={(e) => setNewSignerRole(e.target.value)}
                            placeholder="Role title (e.g. HR Manager)"
                            className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                          />
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={newSignerStep}
                            onChange={(e) => setNewSignerStep(Number(e.target.value) || 1)}
                            placeholder="Step #"
                            className="px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <select
                            value={newSignerAuth}
                            onChange={(e) => setNewSignerAuth(e.target.value as any)}
                            className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                          >
                            <option value="email_link">Auth: Email Link</option>
                            <option value="email_otp">Auth: Email OTP</option>
                            <option value="mfa">Auth: MFA Challenge</option>
                            <option value="certificate">Auth: Certificate / DSC</option>
                          </select>
                          <select
                            value={newSignerClass}
                            onChange={(e) => setNewSignerClass(e.target.value as any)}
                            className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                          >
                            <option value="electronic">Electronic (SES)</option>
                            <option value="advanced">Advanced (AdES)</option>
                            <option value="qualified">Qualified (QES)</option>
                            <option value="certificate">Certificate (DSC)</option>
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (!newSignerName.trim() || !newSignerEmail.trim()) return;
                            const added: SignatoryItem = {
                              id: generateId('sig'),
                              name: newSignerName.trim(),
                              email: newSignerEmail.trim().toLowerCase(),
                              roleTitle: newSignerRole.trim() || 'Signatory',
                              stepOrder: newSignerStep,
                              isInternal: members.some(
                                (m) => m.email.toLowerCase() === newSignerEmail.trim().toLowerCase()
                              ),
                              authMethod: newSignerAuth,
                              signatureClass: newSignerClass,
                              status: 'pending',
                            };
                            setEditSignatories((prev) => [...prev, added]);
                            setNewSignerName('');
                            setNewSignerEmail('');
                            setNewSignerStep((s) => s + 1);
                          }}
                          className="w-full py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                        >
                          Add Signatory to Workflow
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold">Assigned Signatories</h3>
                      <button
                        type="button"
                        onClick={async () => {
                          const synced = await syncExternalInvitesForDocument(activeOrg, selectedDoc, user);
                          if (synced) {
                            notify('ok', 'Synced completed external signatory submissions.');
                            await refreshWorkspace();
                          } else {
                            notify('ok', 'No new external submissions found.');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 rounded-lg"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Sync External Signatures
                      </button>
                    </div>

                    {editSignatories.length === 0 ? (
                      <p className="text-xs text-slate-500 py-8 text-center">
                        No signatories added yet. Add internal or external signatories on the left.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800">
                        {editSignatories
                          .slice()
                          .sort((a, b) => a.stepOrder - b.stepOrder)
                          .map((s) => (
                            <div key={s.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                              <div>
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  Step {s.stepOrder} · {s.name} ({s.roleTitle})
                                </div>
                                <div className="text-slate-500">
                                  {s.email} · {s.signatureClass.toUpperCase()} · {s.authMethod} · Status:{' '}
                                  <span className="font-mono font-semibold">{s.status}</span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {s.inviteLink && s.status !== 'signed' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        navigator.clipboard?.writeText(s.inviteLink!);
                                        notify('ok', 'Signing link copied to clipboard.');
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 rounded-md font-medium"
                                    >
                                      <Copy className="w-3 h-3" />
                                      Copy Link
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const m = s.inviteLink!.match(/sign=([a-zA-Z0-9]+)/);
                                        if (m) onOpenExternalToken(m[1]);
                                      }}
                                      className="px-2.5 py-1.5 bg-slate-900 dark:bg-slate-700 text-white rounded-md font-medium"
                                    >
                                      Open Signing Room
                                    </button>
                                  </>
                                )}
                                {s.status !== 'signed' && selectedDoc.status !== 'completed' && currentRole !== 'auditor' && (
                                  <button
                                    type="button"
                                    onClick={() => setActiveSignModalSigner(s)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md font-semibold"
                                  >
                                    <PenTool className="w-3 h-3" />
                                    Execute Sign
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {editorTab === 'approvals' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">Pre-Signature Internal Approval Chain</h3>
                      <p className="text-xs text-slate-500">
                        Separate internal approval history before external signatory dispatch.
                      </p>
                    </div>
                  </div>
                  {selectedDoc.status !== 'completed' && currentRole !== 'auditor' && (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="email"
                        value={newApproverEmail}
                        onChange={(e) => setNewApproverEmail(e.target.value)}
                        placeholder="Approver email (e.g. legal@company.com)"
                        className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                      <input
                        type="text"
                        value={newApproverRole}
                        onChange={(e) => setNewApproverRole(e.target.value)}
                        placeholder="Department / Role"
                        className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newApproverEmail.trim()) return;
                          setEditApprovals((prev) => [
                            ...prev,
                            {
                              id: generateId('apr'),
                              stepOrder: prev.length + 1,
                              approverEmail: newApproverEmail.trim().toLowerCase(),
                              approverRole: newApproverRole.trim() || 'Approver',
                              status: 'pending',
                            },
                          ]);
                          setNewApproverEmail('');
                        }}
                        className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                      >
                        Add Approver
                      </button>
                    </div>
                  )}

                  {editApprovals.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6">No internal approval gates configured.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {editApprovals.map((apr) => (
                        <div key={apr.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-semibold">
                              Step {apr.stepOrder} · {apr.approverRole} ({apr.approverEmail})
                            </p>
                            <p className="text-slate-500 font-mono">
                              Status: {apr.status.toUpperCase()} {apr.comment ? `· "${apr.comment}"` : ''}
                            </p>
                          </div>
                          {apr.status === 'pending' && currentRole !== 'auditor' && (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  await updateApprovalDecision({
                                    org: activeOrg,
                                    docRecord: selectedDoc,
                                    approvalId: apr.id,
                                    decision: 'approved',
                                    comment: 'Approved for execution',
                                    actor: user,
                                  });
                                  notify('ok', 'Approval recorded.');
                                  await refreshWorkspace();
                                }}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await updateApprovalDecision({
                                    org: activeOrg,
                                    docRecord: selectedDoc,
                                    approvalId: apr.id,
                                    decision: 'rejected',
                                    comment: 'Requires legal revision',
                                    actor: user,
                                  });
                                  notify('ok', 'Approval rejected.');
                                  await refreshWorkspace();
                                }}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {editorTab === 'evidence' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-slate-500">Original Uploaded SHA-256</p>
                      <p className="font-mono break-all mt-1">{selectedDoc.originalSha256}</p>
                    </div>
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <p className="text-slate-500">Finalized Signed SHA-256</p>
                      <p className="font-mono break-all mt-1">
                        {selectedDoc.finalSha256 || 'Pending finalization'}
                      </p>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-slate-500">Public Verification ID</p>
                      <p className="font-mono font-semibold text-sm mt-0.5">
                        {selectedDoc.verificationId || 'Issued upon final execution'}
                      </p>
                    </div>
                    {selectedDoc.verificationId && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDoc(null);
                          setSection('verification');
                        }}
                        className="px-3.5 py-2 font-semibold text-white bg-blue-600 rounded-lg"
                      >
                        Open Verification Registry
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : section === 'dashboard' ? (
            <DashboardAnalytics
              org={activeOrg}
              role={currentRole}
              isSuperAdmin={isSuperAdmin}
              documents={documents}
              members={members}
              departments={departments}
              auditEvents={auditEvents}
              onNavigate={setSection}
              onOpenDocument={openDocumentWorkbench}
            />
          ) : section === 'documents' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold">Document Repository</h1>
                  <p className="text-xs text-slate-500">
                    Immutable version-controlled contracts, workflows, and executed archives.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      value={docSearch}
                      onChange={(e) => setDocSearch(e.target.value)}
                      placeholder="Search title, ID, Verification ID..."
                      className="pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-64"
                    />
                  </div>
                  <select
                    value={docStatusFilter}
                    onChange={(e) => setDocStatusFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="all">All Statuses</option>
                    <option value="preparing">Preparing</option>
                    <option value="pending_approval">Pending Approval</option>
                    <option value="pending_signature">Pending Signature</option>
                    <option value="partially_signed">Partially Signed</option>
                    <option value="completed">Completed</option>
                    <option value="declined">Declined</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {filteredDocuments.length === 0 ? (
                  <div className="p-10 text-center space-y-2 text-xs text-slate-500">
                    <FileText className="w-8 h-8 mx-auto text-slate-400" />
                    <p>No matching documents found.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="px-4 py-3 font-medium">Document & Folder</th>
                          <th className="px-4 py-3 font-medium">Status</th>
                          <th className="px-4 py-3 font-medium">Jurisdiction</th>
                          <th className="px-4 py-3 font-medium">Verification ID</th>
                          <th className="px-4 py-3 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {filteredDocuments.map((d) => (
                          <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td
                              onClick={() => openDocumentWorkbench(d)}
                              className="px-4 py-3 cursor-pointer"
                            >
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {d.title}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {d.folder || 'General'} · {d.category} · v{d.version} · {d.pageCount}p
                              </div>
                            </td>
                            <td className="px-4 py-3 font-mono">{d.status.replace('_', ' ')}</td>
                            <td className="px-4 py-3 font-mono">{d.jurisdiction}</td>
                            <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">
                              {d.verificationId || '—'}
                            </td>
                            <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openDocumentWorkbench(d)}
                                className="text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                              >
                                Open
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadEvidenceZip(d)}
                                className="text-slate-600 dark:text-slate-300 hover:underline"
                              >
                                Evidence
                              </button>
                              {(currentRole === 'org_owner' || currentRole === 'org_admin') && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await archiveOrDeleteDocument({
                                      orgId: activeOrg.id,
                                      docRecord: d,
                                      action: d.status === 'completed' ? 'archive' : 'delete',
                                      actor: user,
                                    });
                                    notify('ok', d.status === 'completed' ? 'Archived document.' : 'Deleted draft document.');
                                    await refreshWorkspace();
                                  }}
                                  className="text-red-600 hover:underline"
                                >
                                  {d.status === 'completed' ? <Archive className="w-3.5 h-3.5 inline" /> : <Trash2 className="w-3.5 h-3.5 inline" />}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : section === 'create' ? (
            <form
              onSubmit={handleCreateDocument}
              className="grid lg:grid-cols-12 gap-6 items-start"
            >
              <div className="lg:col-span-9 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h1 className="text-xl font-bold">Create or Upload Document</h1>
                  {createSourceMode === 'author' && templates.length > 0 && (
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-slate-500 whitespace-nowrap">Starter Template:</label>
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const tpl = templates.find((t) => t.id === e.target.value);
                          if (!tpl) return;
                          if (!createTitle.trim()) setCreateTitle(tpl.title);
                          setCreateCategory(tpl.category);
                          setCreateJurisdiction(tpl.jurisdiction);
                          setCreateSigningMode(tpl.defaultSigningMode);
                          setCreateBody(
                            tpl.bodyText.replace(/\{\{organization_name\}\}/g, activeOrg.name)
                          );
                        }}
                        className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                      >
                        <option value="">Load legal template...</option>
                        {templates.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.title} ({tpl.jurisdiction})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
                  {[
                    { id: 'author', label: 'Visual Document Studio -> PDF' },
                    { id: 'pdf', label: 'Upload Existing PDF' },
                    { id: 'docx', label: 'Upload DOCX -> Convert to PDF' },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setCreateSourceMode(mode.id as any)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                        createSourceMode === mode.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Document Title *</label>
                    <input
                      type="text"
                      required
                      value={createTitle}
                      onChange={(e) => setCreateTitle(e.target.value)}
                      placeholder="e.g. Executive Employment Agreement — Q4"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Folder</label>
                    <input
                      type="text"
                      value={createFolder}
                      onChange={(e) => setCreateFolder(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Document Category</label>
                    <select
                      value={createCategory}
                      onChange={(e) => setCreateCategory(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      <option>Employment Agreement</option>
                      <option>Non-Disclosure Agreement</option>
                      <option>Offer Letter</option>
                      <option>Vendor & Service Agreement</option>
                      <option>Board Resolution</option>
                      <option>Real Estate & Conveyance Deed</option>
                      <option>Power of Attorney / Will</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Jurisdiction Policy</label>
                    <select
                      value={createJurisdiction}
                      onChange={(e) => setCreateJurisdiction(e.target.value as JurisdictionCode)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      <option value="US">United States (ESIGN / UETA)</option>
                      <option value="EU">European Union (eIDAS / GDPR)</option>
                      <option value="UK">United Kingdom (ECA / UK GDPR)</option>
                      <option value="IN">India (IT Act 2000 / BSA / DPDP)</option>
                      <option value="GLOBAL">Global Multi-Jurisdiction</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Signing Mode</label>
                    <select
                      value={createSigningMode}
                      onChange={(e) => setCreateSigningMode(e.target.value as SigningMode)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      <option value="sequential">Sequential</option>
                      <option value="parallel">Parallel</option>
                      <option value="hybrid">Hybrid</option>
                      <option value="conditional">Conditional</option>
                    </select>
                  </div>
                </div>

                {departments.length > 0 && (
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Department</label>
                    <select
                      value={createDepartmentId}
                      onChange={(e) => setCreateDepartmentId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      <option value="">Unassigned</option>
                      {departments.map((dept) => (
                        <option key={dept.id} value={dept.id}>
                          {dept.name} ({dept.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {createSourceMode === 'author' ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-medium">
                        Visual Legal Document Editor (A4 Print Layout, Formatting &amp; Logo Placement)
                      </label>
                    </div>
                    <RichLegalDocEditor
                      organizationName={activeOrg.name}
                      title={createTitle}
                      initialText={createBody}
                      onChange={setVisualDocPayload}
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="block text-xs font-medium">
                      Upload {createSourceMode.toUpperCase()} File (max 500 KB)
                    </label>
                    <input
                      type="file"
                      accept={createSourceMode === 'pdf' ? '.pdf,application/pdf' : '.docx'}
                      onChange={(e) => handleUploadSourceFile(e, createSourceMode)}
                      className="block w-full text-xs"
                    />
                    {uploadedFileName && (
                      <p className="text-xs text-emerald-600 font-medium">
                        Ready: {uploadedFileName}
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={creatingDoc}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
                >
                  {creatingDoc ? 'Processing & Hashing PDF...' : 'Generate PDF & Open Field Editor'}
                </button>
              </div>

              {/* Legal Eligibility Sidebar */}
              <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <ShieldAlert className="w-4 h-4 text-blue-600" />
                  Legal & Regulatory Eligibility
                </div>
                <div
                  className={`p-3.5 rounded-lg border ${
                    eligibilityPreview.severity === 'restricted'
                      ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                      : eligibilityPreview.severity === 'warning'
                      ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                      : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  }`}
                >
                  <p className="font-semibold">{eligibilityPreview.statusLabel}</p>
                  <p className="mt-1 leading-relaxed">{eligibilityPreview.guidance}</p>
                </div>

                <div className="space-y-1.5 border-t border-slate-200 dark:border-slate-800 pt-3">
                  <p className="font-semibold text-slate-700 dark:text-slate-300">
                    Applicable Statutes ({JURISDICTION_FRAMEWORKS[createJurisdiction].name})
                  </p>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-400 list-disc pl-4">
                    {JURISDICTION_FRAMEWORKS[createJurisdiction].statutes.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </form>
          ) : section === 'templates' ? (
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-3">
                <h1 className="text-xl font-bold">Reusable Agreement Templates</h1>
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="text-sm font-bold">{tpl.title}</h3>
                        <p className="text-xs text-slate-500">
                          {tpl.category} · {tpl.jurisdiction} · {tpl.defaultSigningMode} · v{tpl.version}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCreateTitle(tpl.title);
                          setCreateCategory(tpl.category);
                          setCreateJurisdiction(tpl.jurisdiction);
                          setCreateSigningMode(tpl.defaultSigningMode);
                          setCreateBody(
                            tpl.bodyText.replace(/\{\{organization_name\}\}/g, activeOrg.name)
                          );
                          setCreateSourceMode('author');
                          setSection('create');
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
                      >
                        Use Template
                      </button>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{tpl.description}</p>
                  </div>
                ))}
              </div>

              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-semibold">Create Organization Template</h2>
                <input
                  type="text"
                  value={tplTitle}
                  onChange={(e) => setTplTitle(e.target.value)}
                  placeholder="Template title"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={tplCategory}
                    onChange={(e) => setTplCategory(e.target.value)}
                    placeholder="Category"
                    className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                  <select
                    value={tplJurisdiction}
                    onChange={(e) => setTplJurisdiction(e.target.value as JurisdictionCode)}
                    className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="GLOBAL">GLOBAL</option>
                    <option value="US">US</option>
                    <option value="EU">EU</option>
                    <option value="UK">UK</option>
                    <option value="IN">IN</option>
                  </select>
                </div>
                <textarea
                  rows={6}
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  placeholder="Template body with {{placeholders}}..."
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!tplTitle.trim() || !tplBody.trim()) return;
                    await createTemplateRecord({
                      orgId: activeOrg.id,
                      title: tplTitle,
                      category: tplCategory,
                      jurisdiction: tplJurisdiction,
                      description: 'Custom enterprise template',
                      bodyText: tplBody,
                      defaultSigningMode: 'sequential',
                      approvalRequired: false,
                      actor: user,
                    });
                    setTplTitle('');
                    setTplBody('');
                    notify('ok', 'Template saved.');
                    await refreshWorkspace();
                  }}
                  className="w-full py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                >
                  Save Template
                </button>
              </div>
            </div>
          ) : section === 'requests' ? (
            <div className="space-y-4">
              <h1 className="text-xl font-bold">Active Signing Requests & Notifications</h1>
              <div className="grid lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                  {documents
                    .filter((d) => ['pending_signature', 'partially_signed', 'pending_approval'].includes(d.status))
                    .map((d) => (
                      <div key={d.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                        <div>
                          <p className="font-semibold text-sm text-slate-900 dark:text-white">{d.title}</p>
                          <p className="text-slate-500">
                            {d.signingMode} · {d.status.replace('_', ' ')} · Expires {formatUtcDate(d.expiresAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openDocumentWorkbench(d)}
                          className="px-3.5 py-1.5 font-semibold text-white bg-blue-600 rounded-lg whitespace-nowrap shrink-0"
                        >
                          Manage & Sign
                        </button>
                      </div>
                    ))}
                  {documents.filter((d) => ['pending_signature', 'partially_signed', 'pending_approval'].includes(d.status)).length === 0 && (
                    <p className="p-8 text-center text-xs text-slate-500">
                      No active signing requests pending.
                    </p>
                  )}
                </div>

                <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <h2 className="text-sm font-semibold">Notification Delivery Log</h2>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {notifications.slice(0, 8).map((n) => (
                      <div key={n.id} className="py-2.5 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium">{n.recipient}</span>
                          <span className="font-mono text-emerald-600">{n.status}</span>
                        </div>
                        <p className="text-slate-500">{n.subject}</p>
                      </div>
                    ))}
                    {notifications.length === 0 && (
                      <p className="text-xs text-slate-500 py-4">No notifications sent yet.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : section === 'approvals' ? (
            <div className="space-y-4">
              <h1 className="text-xl font-bold">Internal Approval Queue</h1>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {documents
                  .filter((d) => d.approvalsJson && JSON.parse(d.approvalsJson).length > 0)
                  .map((d) => {
                    const aprs: ApprovalStep[] = JSON.parse(d.approvalsJson!);
                    return (
                      <div key={d.id} className="p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
                        <div>
                          <p className="text-sm font-bold">{d.title}</p>
                          <p className="text-slate-500">
                            {aprs.filter((a) => a.status === 'approved').length}/{aprs.length} approvals completed · Status: {d.status}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            openDocumentWorkbench(d);
                            setEditorTab('approvals');
                          }}
                          className="px-3.5 py-2 font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                        >
                          Review Approvals
                        </button>
                      </div>
                    );
                  })}
                {documents.filter((d) => d.approvalsJson && JSON.parse(d.approvalsJson).length > 0).length === 0 && (
                  <p className="p-8 text-center text-xs text-slate-500">No documents currently require internal approval.</p>
                )}
              </div>
            </div>
          ) : section === 'employees' ? (
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h1 className="text-base font-bold">Employees & Role-Based Access Control</h1>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Member</th>
                      <th className="px-4 py-2.5">Role</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {members.map((m) => (
                      <tr key={m.uid}>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold">{m.displayName}</div>
                          <div className="text-slate-500">{m.email}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            value={m.role}
                            disabled={m.uid === activeOrg.ownerUid || currentRole !== 'org_owner'}
                            onChange={async (e) => {
                              await updateOrgMemberRole(activeOrg.id, m.uid, { role: e.target.value as UserRole }, user);
                              notify('ok', 'Member role updated.');
                              await refreshWorkspace();
                            }}
                            className="px-2 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded"
                          >
                            <option value="org_owner">org_owner</option>
                            <option value="org_admin">org_admin</option>
                            <option value="doc_creator">doc_creator</option>
                            <option value="employee">employee</option>
                            <option value="auditor">auditor</option>
                          </select>
                        </td>
                        <td className="px-4 py-2.5 font-mono">{m.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-semibold">Invite Employee</h2>
                <input
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Full name"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Corporate email"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="org_admin">Organization Administrator</option>
                  <option value="doc_creator">Document Creator</option>
                  <option value="employee">Employee / Signatory</option>
                  <option value="auditor">Auditor / Compliance Officer</option>
                </select>
                {departments.length > 0 && (
                  <select
                    value={inviteDept}
                    onChange={(e) => setInviteDept(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="">No department</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    if (!inviteName.trim() || !inviteEmail.trim()) return;
                    await addOrgMember({
                      orgId: activeOrg.id,
                      email: inviteEmail,
                      displayName: inviteName,
                      role: inviteRole,
                      departmentId: inviteDept || undefined,
                      actor: user,
                    });
                    setInviteName('');
                    setInviteEmail('');
                    notify('ok', 'Employee invitation recorded.');
                    await refreshWorkspace();
                  }}
                  className="w-full py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg"
                >
                  Send Invitation
                </button>
              </div>
            </div>
          ) : section === 'departments' ? (
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {departments.map((dept) => (
                  <div key={dept.id} className="p-4 flex items-center justify-between text-xs">
                    <div>
                      <p className="text-sm font-bold">{dept.name}</p>
                      <p className="text-slate-500 font-mono">
                        Code: {dept.code} · Lead: {dept.leadEmail || 'Unassigned'}
                      </p>
                    </div>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      {documents.filter((d) => d.departmentId === dept.id).length} documents
                    </span>
                  </div>
                ))}
              </div>
              <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-semibold">Create Department</h2>
                <input
                  type="text"
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                  placeholder="Department name"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <input
                  type="text"
                  value={deptCode}
                  onChange={(e) => setDeptCode(e.target.value)}
                  placeholder="Short code (e.g. FIN)"
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <input
                  type="email"
                  value={deptLead}
                  onChange={(e) => setDeptLead(e.target.value)}
                  placeholder="Department lead email"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!deptName.trim() || !deptCode.trim()) return;
                    await createDepartment({
                      orgId: activeOrg.id,
                      name: deptName,
                      code: deptCode,
                      leadEmail: deptLead || undefined,
                      actor: user,
                    });
                    setDeptName('');
                    setDeptCode('');
                    setDeptLead('');
                    notify('ok', 'Department created.');
                    await refreshWorkspace();
                  }}
                  className="w-full py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg"
                >
                  Create Department
                </button>
              </div>
            </div>
          ) : section === 'verification' ? (
            <VerificationPortal />
          ) : section === 'audit' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold">Cryptographically Chained Audit Ledger</h1>
                  <p className="text-xs text-slate-500">
                    Append-only event log linked via previousHash → currentHash SHA-256 chain.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await verifyAuditChainIntegrity(auditEvents);
                      setChainVerification(res);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    Verify Chain Integrity
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        JSON.stringify(auditEvents, null, 2),
                        `${activeOrg.slug}-audit-chain.json`,
                        'application/json'
                      )
                    }
                    className="px-4 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    Export JSON
                  </button>
                </div>
              </div>

              {chainVerification && (
                <div
                  className={`p-3.5 rounded-lg border text-xs flex items-center gap-2 ${
                    chainVerification.valid
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                      : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {chainVerification.valid
                      ? `Chain Verified: All ${chainVerification.checkedCount} audit records passed SHA-256 cryptographic linkage.`
                      : `Chain Tamper Detected at event ${chainVerification.brokenAtId}.`}
                  </span>
                </div>
              )}

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">UTC Timestamp</th>
                        <th className="px-4 py-2.5">Event</th>
                        <th className="px-4 py-2.5">Actor</th>
                        <th className="px-4 py-2.5">Summary</th>
                        <th className="px-4 py-2.5">Current SHA-256</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {auditEvents.map((evt) => (
                        <tr key={evt.id}>
                          <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap">
                            {formatUtcDate(evt.createdAt)}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-semibold text-blue-700 dark:text-blue-400">
                            {evt.eventType}
                          </td>
                          <td className="px-4 py-2.5">{evt.actorEmail}</td>
                          <td className="px-4 py-2.5">{evt.summary}</td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500">
                            {evt.currentHash.slice(0, 16)}...
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : section === 'reports' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold">Executive & Compliance Reports</h1>
                  <p className="text-xs text-slate-500">
                    Permission-checked export of organizational signing metrics and cryptographic references.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportCsvReport}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg"
                >
                  <Download className="w-4 h-4" />
                  Export CSV Report
                </button>
              </div>
              <div className="grid sm:grid-cols-3 gap-4 text-xs">
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500">Total Envelopes</p>
                  <p className="text-2xl font-bold font-mono mt-1">{documents.length}</p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500">Executed & Verified</p>
                  <p className="text-2xl font-bold font-mono mt-1">
                    {documents.filter((d) => d.status === 'completed').length}
                  </p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-slate-500">Chained Audit Records</p>
                  <p className="text-2xl font-bold font-mono mt-1">{auditEvents.length}</p>
                </div>
              </div>
            </div>
          ) : section === 'integrations' ? (
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <h2 className="text-base font-bold">Webhooks & HMAC-SHA256 Signing</h2>
                <div className="space-y-2">
                  <input
                    type="text"
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                    placeholder="Integration name (e.g. Workday HRMS Sync)"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                  <input
                    type="url"
                    value={whUrl}
                    onChange={(e) => setWhUrl(e.target.value)}
                    placeholder="https://api.enterprise.example/webhooks/signflow"
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!whName.trim() || !whUrl.trim()) return;
                        await createWebhookSubscription({
                          orgId: activeOrg.id,
                          name: whName,
                          endpointUrl: whUrl,
                          events: ['workflow.completed', 'signature.applied'],
                          actor: user,
                        });
                        setWhName('');
                        setWhUrl('');
                        notify('ok', 'Webhook subscription registered.');
                        await refreshWorkspace();
                      }}
                      className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg"
                    >
                      Register Webhook
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await authFetch('/api/webhooks/test-dispatch', {
                          method: 'POST',
                          body: JSON.stringify({
                            endpointUrl: whUrl || 'https://api.example.com/webhooks/signflow',
                            eventType: 'workflow.completed',
                            documentId: documents[0]?.id || 'doc_sample',
                            orgId: activeOrg.id,
                          }),
                        });
                        const data = await res.json();
                        setWhTestResult(JSON.stringify(data, null, 2));
                      }}
                      className="px-4 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 rounded-lg"
                    >
                      Test HMAC Signature
                    </button>
                  </div>
                </div>
                {whTestResult && (
                  <pre className="p-3 text-[11px] font-mono bg-slate-950 text-slate-100 rounded-lg overflow-auto max-h-48">
                    {whTestResult}
                  </pre>
                )}
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {webhooks.map((w) => (
                    <div key={w.id} className="py-2.5 text-xs flex justify-between">
                      <div>
                        <p className="font-semibold">{w.name}</p>
                        <p className="font-mono text-slate-500">{w.endpointUrl}</p>
                      </div>
                      <span className="font-mono text-slate-500">{w.secretHint}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">OpenAPI 3.1 & ERP/CRM Integration</h2>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch('/api/openapi.json');
                      setOpenApiSpec(JSON.stringify(await res.json(), null, 2));
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                  >
                    Load OpenAPI Spec
                  </button>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Integrate HRMS offer letters, CRM sales contracts, and ERP vendor MSAs using Firebase Bearer authentication and Idempotency-Key headers.
                </p>
                <pre className="p-3 text-[11px] font-mono bg-slate-950 text-slate-100 rounded-lg overflow-auto max-h-72">
                  {openApiSpec ||
`// Example HRMS Offer Letter Dispatch via SignFlow REST API
POST /api/pdf/create
Authorization: Bearer <FIREBASE_ID_TOKEN>
Content-Type: application/json

{
  "title": "Offer Letter — Senior Engineer",
  "organizationName": "${activeOrg.name}",
  "jurisdiction": "${activeOrg.jurisdiction}",
  "category": "Offer Letter",
  "documentId": "doc_hrms_901",
  "bodyText": "Offer terms and confidentiality clauses..."
}`}
                </pre>
              </div>
            </div>
          ) : section === 'billing' ? (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold">Subscription Plans & Isolated Billing Ledger</h1>
                <p className="text-xs text-slate-500">
                  Current Plan: <span className="font-mono font-semibold uppercase">{activeOrg.subscriptionPlan}</span>
                </p>
              </div>
              <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { id: 'free', name: 'Free', price: 0, limit: '15 docs/mo · 3 users', audience: 'For evaluation' },
                  { id: 'professional', name: 'Professional', price: 49, limit: '250 docs/mo · Templates · OTP', audience: 'For growing teams' },
                  { id: 'business', name: 'Business', price: 149, limit: 'Unlimited docs · Departments · Audit ZIP', audience: 'For scaling operations' },
                  { id: 'enterprise', name: 'Enterprise', price: 499, limit: 'SSO · Custom Retention · QES/DSC', audience: 'For regulated orgs' },
                ].map((plan) => (
                  <div
                    key={plan.id}
                    className={`bg-white dark:bg-slate-900 border rounded-xl p-5 flex flex-col justify-between space-y-4 ${
                      activeOrg.subscriptionPlan === plan.id
                        ? 'border-blue-600 ring-1 ring-blue-600'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <p className="text-xs text-slate-500">{plan.audience}</p>
                      <h3 className="text-base font-bold">{plan.name}</h3>
                      <p className="text-2xl font-bold font-mono">${plan.price}/mo</p>
                      <p className="text-xs text-slate-600 dark:text-slate-400">{plan.limit}</p>
                    </div>
                    <button
                      type="button"
                      disabled={activeOrg.subscriptionPlan === plan.id}
                      onClick={async () => {
                        await changeSubscriptionPlan({
                          orgId: activeOrg.id,
                          plan: plan.id as SubscriptionPlan,
                          amountUsd: plan.price,
                          actor: user,
                        });
                        await onOrgsUpdated();
                        await refreshWorkspace();
                        notify('ok', `Switched to ${plan.name} plan.`);
                      }}
                      className="w-full py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-40"
                    >
                      {activeOrg.subscriptionPlan === plan.id ? 'Current Plan' : `Select ${plan.name}`}
                    </button>
                  </div>
                ))}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-sm font-semibold">Invoice History</h2>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Invoice #</th>
                      <th className="px-4 py-2.5">Plan</th>
                      <th className="px-4 py-2.5">Amount</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {billing.map((tx) => (
                      <tr key={tx.id}>
                        <td className="px-4 py-2.5 font-mono">{tx.invoiceNumber}</td>
                        <td className="px-4 py-2.5 uppercase font-mono">{tx.plan}</td>
                        <td className="px-4 py-2.5 font-mono">${tx.amountUsd}</td>
                        <td className="px-4 py-2.5 font-mono text-emerald-600">{tx.status}</td>
                        <td className="px-4 py-2.5 font-mono text-right">{formatUtcDate(tx.createdAt)}</td>
                      </tr>
                    ))}
                    {billing.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                          No billing transactions recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : section === 'settings' ? (
            <div className="grid lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <h1 className="text-lg font-bold">Organization Policy & Retention Settings</h1>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Organization Name</label>
                  <input
                    type="text"
                    value={orgNameEdit}
                    onChange={(e) => setOrgNameEdit(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Default Jurisdiction</label>
                    <select
                      value={orgJurisdictionEdit}
                      onChange={(e) => setOrgJurisdictionEdit(e.target.value as JurisdictionCode)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      <option value="US">United States</option>
                      <option value="EU">European Union</option>
                      <option value="UK">United Kingdom</option>
                      <option value="IN">India</option>
                      <option value="GLOBAL">Global</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Signing Authentication Policy</label>
                    <select
                      value={orgPolicyEdit}
                      onChange={(e) => setOrgPolicyEdit(e.target.value as SigningPolicy)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      <option value="standard">Standard Email Verification</option>
                      <option value="otp_required">Email OTP Required</option>
                      <option value="strict_mfa_qualified">Strict MFA + Qualified/Certificate</option>
                    </select>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium">Document Retention Policy (Days)</label>
                  <input
                    type="number"
                    min={30}
                    max={3650}
                    value={orgRetentionEdit}
                    onChange={(e) => setOrgRetentionEdit(Number(e.target.value) || 2555)}
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await updateOrganizationSettings(
                      activeOrg.id,
                      {
                        name: orgNameEdit,
                        jurisdiction: orgJurisdictionEdit,
                        signingPolicy: orgPolicyEdit,
                        retentionDays: orgRetentionEdit,
                      },
                      user
                    );
                    await onOrgsUpdated();
                    notify('ok', 'Organization settings updated.');
                  }}
                  className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg"
                >
                  Save Organization Policy
                </button>
              </div>

              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <h2 className="text-sm font-bold">Create Additional Isolated Tenant</h2>
                <input
                  type="text"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="New subsidiary or entity name"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <select
                  value={newOrgJurisdiction}
                  onChange={(e) => setNewOrgJurisdiction(e.target.value as JurisdictionCode)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="US">US</option>
                  <option value="EU">EU</option>
                  <option value="UK">UK</option>
                  <option value="IN">India</option>
                  <option value="GLOBAL">Global</option>
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    if (!newOrgName.trim()) return;
                    const created = await createOrganizationWorkspace({
                      ownerUid: user.uid,
                      ownerEmail: user.email,
                      ownerName: user.displayName,
                      name: newOrgName,
                      jurisdiction: newOrgJurisdiction,
                    });
                    setNewOrgName('');
                    await onOrgsUpdated();
                    onSelectOrg(created);
                    notify('ok', `Provisioned isolated workspace "${created.name}".`);
                  }}
                  className="w-full py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg"
                >
                  Provision Isolated Workspace
                </button>
              </div>
            </div>
          ) : section === 'super_admin' && isSuperAdmin ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h1 className="text-base font-bold">Super Administrator · Multi-Tenant Control Plane</h1>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Organization</th>
                    <th className="px-4 py-2.5">Jurisdiction</th>
                    <th className="px-4 py-2.5">Plan</th>
                    <th className="px-4 py-2.5">State</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {organizations.map((o) => (
                    <tr key={o.id}>
                      <td className="px-4 py-2.5 font-semibold">{o.name}</td>
                      <td className="px-4 py-2.5 font-mono">{o.jurisdiction}</td>
                      <td className="px-4 py-2.5 font-mono uppercase">{o.subscriptionPlan}</td>
                      <td className="px-4 py-2.5 font-mono">
                        {o.suspended ? 'SUSPENDED' : 'ACTIVE'}
                      </td>
                      <td className="px-4 py-2.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => onSelectOrg(o)}
                          className="text-blue-600 hover:underline font-medium"
                        >
                          Switch
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await setOrganizationSuspension(o.id, !o.suspended);
                            await onOrgsUpdated();
                            notify('ok', `Tenant ${o.name} ${!o.suspended ? 'suspended' : 'reactivated'}.`);
                          }}
                          className="text-amber-600 hover:underline font-medium"
                        >
                          {o.suspended ? 'Activate' : 'Suspend'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </main>
      </div>

      {activeSignModalSigner && (
        <SignaturePadModal
          isOpen={true}
          signatoryName={activeSignModalSigner.name}
          signatoryEmail={activeSignModalSigner.email}
          authMethod={activeSignModalSigner.authMethod}
          signatureClass={activeSignModalSigner.signatureClass}
          onClose={() => setActiveSignModalSigner(null)}
          onConfirm={handleConfirmInternalSignature}
        />
      )}
    </div>
  );
}
