import { ArrowRight, CheckCircle2, Clock, FileCheck2, FileText, ShieldCheck, XCircle } from 'lucide-react';
import { formatUtcDate } from '../lib/crypto-client';
import type {
  AuditEvent,
  Department,
  DocumentRecord,
  NavSection,
  OrgMember,
  Organization,
  SignatoryItem,
  UserRole,
} from '../types/signflow';

interface DashboardAnalyticsProps {
  org: Organization;
  role: UserRole;
  isSuperAdmin: boolean;
  documents: DocumentRecord[];
  members: OrgMember[];
  departments: Department[];
  auditEvents: AuditEvent[];
  onNavigate: (section: NavSection) => void;
  onOpenDocument: (doc: DocumentRecord) => void;
}

export function DashboardAnalytics({
  org,
  role,
  isSuperAdmin,
  documents,
  members,
  departments,
  auditEvents,
  onNavigate,
  onOpenDocument,
}: DashboardAnalyticsProps) {
  const totalDocs = documents.length;
  const pendingSignatures = documents.filter((d) =>
    ['pending_signature', 'partially_signed', 'pending_approval'].includes(d.status)
  ).length;
  const completedDocs = documents.filter((d) => d.status === 'completed').length;
  const rejectedOrDeclined = documents.filter((d) =>
    ['rejected', 'declined', 'expired'].includes(d.status)
  ).length;

  const allSignatories: SignatoryItem[] = documents.flatMap((d) =>
    d.signatoriesJson ? JSON.parse(d.signatoriesJson) : []
  );
  const activeSignatories = new Set(
    allSignatories.filter((s) => s.status !== 'signed' && s.status !== 'declined').map((s) => s.email)
  ).size;

  const completedWithTime = documents.filter((d) => d.status === 'completed' && d.finalizedAt);
  const avgHours =
    completedWithTime.length > 0
      ? (
          completedWithTime.reduce((acc, d) => {
            const diff =
              (new Date(d.finalizedAt!).getTime() - new Date(d.createdAt).getTime()) / 3600000;
            return acc + Math.max(diff, 0.1);
          }, 0) / completedWithTime.length
        ).toFixed(1)
      : '—';

  const completionRate =
    totalDocs > 0 ? `${Math.round((completedDocs / totalDocs) * 100)}%` : '0%';

  const pipelineCounts = [
    { label: 'Draft / Preparing', count: documents.filter((d) => ['draft', 'preparing'].includes(d.status)).length, color: 'bg-slate-400' },
    { label: 'Pending Approval', count: documents.filter((d) => d.status === 'pending_approval').length, color: 'bg-amber-500' },
    { label: 'Pending Signature', count: documents.filter((d) => ['pending_signature', 'partially_signed'].includes(d.status)).length, color: 'bg-blue-600' },
    { label: 'Completed', count: completedDocs, color: 'bg-emerald-600' },
    { label: 'Declined / Rejected', count: rejectedOrDeclined, color: 'bg-red-600' },
  ];

  const roleHeadline = isSuperAdmin
    ? 'Super Administrator · Platform & Tenant Overview'
    : role === 'auditor'
    ? 'Compliance & Audit Officer View'
    : role === 'employee'
    ? 'Employee & Signatory Action Queue'
    : 'Organization Executive Overview';

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {roleHeadline} · {org.jurisdiction} Policy
          </p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight mt-0.5">
            {org.name}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {role !== 'auditor' && (
            <button
              type="button"
              onClick={() => onNavigate('create')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Create Document
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('verification')}
            className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0"
          >
            Verify PDF Hash
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800">
        {[
          { label: 'Total Documents', value: String(totalDocs), icon: FileText },
          { label: 'Pending Signatures', value: String(pendingSignatures), icon: Clock },
          { label: 'Completed', value: String(completedDocs), icon: CheckCircle2 },
          { label: 'Rejected / Expired', value: String(rejectedOrDeclined), icon: XCircle },
          { label: 'Active Signatories', value: String(activeSignatories), icon: ShieldCheck },
          { label: 'Completion Rate', value: `${completionRate} (${avgHours}h avg)`, icon: FileCheck2 },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate">{kpi.label}</span>
                <Icon className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              </div>
              <p className="text-xl font-bold font-mono text-slate-900 dark:text-white">
                {kpi.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Pipeline + Department Summary */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Signature Pipeline Distribution
            </h2>
            <span className="text-xs font-mono text-slate-500">{totalDocs} Total Envelopes</span>
          </div>
          <div className="space-y-3">
            {pipelineCounts.map((item) => {
              const pct = totalDocs > 0 ? Math.round((item.count / totalDocs) * 100) : 0;
              return (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{item.label}</span>
                    <span className="font-mono text-slate-600 dark:text-slate-400">
                      {item.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${item.color} transition-all`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Department Activity
            </h2>
            <span className="text-xs font-mono text-slate-500">
              {departments.length} Depts · {members.length} Members
            </span>
          </div>
          {departments.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No departments configured yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {departments.slice(0, 5).map((dept) => {
                const count = documents.filter((d) => d.departmentId === dept.id).length;
                const staff = members.filter((m) => m.departmentId === dept.id).length;
                return (
                  <div key={dept.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white">{dept.name}</p>
                      <p className="text-slate-500 font-mono">{dept.code} · {staff} assigned</p>
                    </div>
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {count} docs
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Pending Actions & Recent Chained Audit Trail */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent & Pending Documents
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              View All
            </button>
          </div>
          {documents.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No documents in this workspace yet.
              </p>
              {role !== 'auditor' && (
                <button
                  type="button"
                  onClick={() => onNavigate('create')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg"
                >
                  Create First Document
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Document</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Mode</th>
                    <th className="px-4 py-2.5 font-medium text-right">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {documents.slice(0, 6).map((docItem) => (
                    <tr
                      key={docItem.id}
                      onClick={() => onOpenDocument(docItem)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-white truncate max-w-[240px]">
                          {docItem.title}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {docItem.category} · {docItem.jurisdiction}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                        {docItem.status.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 capitalize">
                        {docItem.signingMode}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-right text-slate-500">
                        {formatUtcDate(docItem.updatedAt).slice(0, 10)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Tamper-Evident Audit Events
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Inspect Chain
            </button>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {auditEvents.slice(0, 5).map((evt) => (
              <div key={evt.id} className="px-4 py-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                    {evt.eventType}
                  </span>
                  <span className="font-mono text-slate-400 text-[11px]">
                    {evt.currentHash.slice(0, 10)}
                  </span>
                </div>
                <p className="text-slate-700 dark:text-slate-300 line-clamp-2">{evt.summary}</p>
                <p className="text-[11px] text-slate-500">
                  {evt.actorEmail} · {formatUtcDate(evt.createdAt)}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
