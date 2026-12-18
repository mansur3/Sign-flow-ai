export type UserRole =
  | 'org_owner'
  | 'org_admin'
  | 'doc_creator'
  | 'employee'
  | 'auditor';

export type JurisdictionCode = 'US' | 'EU' | 'UK' | 'IN' | 'GLOBAL';

export type SubscriptionPlan = 'free' | 'professional' | 'business' | 'enterprise';

export type SigningPolicy = 'standard' | 'otp_required' | 'strict_mfa_qualified';

export type DocumentStatus =
  | 'draft'
  | 'preparing'
  | 'pending_approval'
  | 'pending_signature'
  | 'partially_signed'
  | 'completed'
  | 'rejected'
  | 'declined'
  | 'expired'
  | 'cancelled'
  | 'archived';

export type SigningMode = 'sequential' | 'parallel' | 'hybrid' | 'conditional';

export type FieldType =
  | 'signature'
  | 'initials'
  | 'date'
  | 'text'
  | 'checkbox'
  | 'name'
  | 'company'
  | 'custom';

export type SignatureClass = 'electronic' | 'advanced' | 'qualified' | 'certificate';

export type AuthMethod = 'email_link' | 'email_otp' | 'mfa' | 'certificate';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  activeOrgId?: string;
  mfaEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  jurisdiction: JurisdictionCode;
  subscriptionPlan: SubscriptionPlan;
  brandColor?: string;
  signingPolicy?: SigningPolicy;
  retentionDays?: number;
  ownerUid: string;
  suspended: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrgMember {
  uid: string;
  orgId: string;
  email: string;
  displayName: string;
  role: UserRole;
  departmentId?: string;
  status: 'active' | 'invited' | 'suspended';
  createdAt: string;
}

export interface Department {
  id: string;
  orgId: string;
  name: string;
  code: string;
  leadEmail?: string;
  createdBy: string;
  createdAt: string;
}

export interface DocumentField {
  id: string;
  type: FieldType;
  label: string;
  page: number; // 1-indexed
  xPct: number; // 0..1 normalized from left
  yPct: number; // 0..1 normalized from top
  wPct: number; // 0..1 normalized width
  hPct: number; // 0..1 normalized height
  assignedEmail: string;
  required: boolean;
  stepOrder: number;
  validationRegex?: string;
  value?: string;
  signedAt?: string;
}

export interface SignatoryItem {
  id: string;
  name: string;
  email: string;
  roleTitle: string;
  stepOrder: number;
  parallelGroup?: string;
  isInternal: boolean;
  authMethod: AuthMethod;
  signatureClass: SignatureClass;
  status: 'pending' | 'notified' | 'viewed' | 'authenticated' | 'signed' | 'declined' | 'reassigned';
  inviteTokenHash?: string;
  inviteLink?: string;
  signedAt?: string;
  declineReason?: string;
  signatureMethod?: 'draw' | 'type' | 'upload' | 'platform' | 'certificate';
  signatureDataUrl?: string;
  typedName?: string;
  consentText?: string;
  consentAcceptedAt?: string;
  verificationResult?: string;
  deviceMeta?: string;
}

export interface ApprovalStep {
  id: string;
  stepOrder: number;
  approverEmail: string;
  approverRole: string;
  status: 'pending' | 'approved' | 'rejected' | 'escalated';
  comment?: string;
  decidedAt?: string;
}

export interface DocumentRecord {
  id: string;
  orgId: string;
  title: string;
  description?: string;
  folder?: string;
  category: string;
  jurisdiction: JurisdictionCode;
  status: DocumentStatus;
  signingMode: SigningMode;
  version: number;
  pageCount: number;
  originalSha256: string;
  finalSha256?: string;
  verificationId?: string;
  creatorUid: string;
  creatorEmail: string;
  departmentId?: string;
  tags?: string[];
  fieldsJson?: string;
  signatoriesJson?: string;
  approvalsJson?: string;
  pdfPayloadBase64?: string;
  finalPdfBase64?: string;
  expiresAt?: string;
  finalizedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateRecord {
  id: string;
  orgId: string;
  title: string;
  category: string;
  jurisdiction: JurisdictionCode;
  description?: string;
  bodyText: string;
  defaultSigningMode: SigningMode;
  approvalRequired?: boolean;
  version: number;
  createdBy: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  orgId: string;
  documentId?: string;
  actorUid: string;
  actorEmail: string;
  eventType: string;
  summary: string;
  previousHash: string;
  currentHash: string;
  metadataSummary?: string;
  createdAt: string;
}

export interface WebhookConfig {
  id: string;
  orgId: string;
  name: string;
  endpointUrl: string;
  events?: string[];
  secretHint?: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
}

export interface NotificationLog {
  id: string;
  orgId: string;
  documentId?: string;
  recipient: string;
  channel: 'email' | 'sms' | 'webhook';
  eventType: string;
  subject: string;
  status: 'delivered' | 'queued' | 'retrying' | 'failed';
  createdBy: string;
  createdAt: string;
}

export interface BillingTransaction {
  id: string;
  orgId: string;
  plan: SubscriptionPlan;
  amountUsd: number;
  invoiceNumber: string;
  status: 'paid' | 'pending' | 'failed';
  createdBy: string;
  createdAt: string;
}

export interface SigningInvite {
  tokenHash: string;
  orgId: string;
  orgName: string;
  documentId: string;
  documentTitle: string;
  signatoryId: string;
  signatoryEmail: string;
  signatoryName: string;
  authPolicy?: AuthMethod;
  signatureClass?: SignatureClass;
  status: 'pending' | 'submitted' | 'declined' | 'expired';
  fieldsJson?: string;
  pdfPayloadBase64?: string;
  submittedPayloadJson?: string;
  expiresAt: string;
  createdBy: string;
  createdAt: string;
}

export interface VerificationRecord {
  verificationId: string;
  orgId: string;
  orgName: string;
  documentId: string;
  documentTitle: string;
  jurisdiction?: string;
  originalSha256: string;
  finalSha256: string;
  requiredSignatories: number;
  completedSignatures: number;
  signatureClass?: string;
  manifestJson?: string;
  finalizedAt: string;
  createdBy: string;
}

export type NavSection =
  | 'dashboard'
  | 'documents'
  | 'create'
  | 'templates'
  | 'requests'
  | 'approvals'
  | 'employees'
  | 'departments'
  | 'verification'
  | 'audit'
  | 'reports'
  | 'integrations'
  | 'billing'
  | 'settings'
  | 'super_admin';
