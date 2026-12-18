import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { authFetch, db, handleFirestoreError, OperationType } from './firebase';
import {
  computeAuditChainHash,
  generateId,
  generateSecretToken,
  sha256Hex,
} from './crypto-client';
import { STARTER_TEMPLATES } from './seed-templates';
import type { VisualDocumentPayload } from '../components/RichLegalDocEditor';
import type {
  ApprovalStep,
  AuditEvent,
  BillingTransaction,
  Department,
  DocumentField,
  DocumentRecord,
  DocumentStatus,
  JurisdictionCode,
  NotificationLog,
  OrgMember,
  Organization,
  SignatoryItem,
  SigningInvite,
  SigningMode,
  SigningPolicy,
  SubscriptionPlan,
  TemplateRecord,
  UserProfile,
  UserRole,
  VerificationRecord,
  WebhookConfig,
} from '../types/signflow';

export const SUPER_ADMIN_EMAIL = 'mansurdewan26@gmail.com';

export async function getOrCreateUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<UserProfile> {
  const path = `users/${params.uid}`;
  try {
    const ref = doc(db, 'users', params.uid);
    const snap = await getDoc(ref);
    const now = new Date().toISOString();
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: UserProfile = {
      uid: params.uid,
      email: params.email,
      displayName: params.displayName || params.email.split('@')[0],
      mfaEnabled: false,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(ref, profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserActiveOrg(uid: string, activeOrgId: string, mfaEnabled?: boolean) {
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      activeOrgId,
      updatedAt: new Date().toISOString(),
    };
    if (typeof mfaEnabled === 'boolean') {
      payload.mfaEnabled = mfaEnabled;
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listUserOrganizations(uid: string, isSuperAdmin: boolean): Promise<Organization[]> {
  const path = 'organizations';
  try {
    const q = isSuperAdmin
      ? query(collection(db, 'organizations'), limit(50))
      : query(collection(db, 'organizations'), where('ownerUid', '==', uid), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Organization);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createOrganizationWorkspace(params: {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  name: string;
  jurisdiction: JurisdictionCode;
  subscriptionPlan?: SubscriptionPlan;
}): Promise<Organization> {
  const orgId = generateId('org');
  const now = new Date().toISOString();
  const slug =
    params.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 60) || orgId;

  const org: Organization = {
    id: orgId,
    name: params.name.trim(),
    slug,
    jurisdiction: params.jurisdiction,
    subscriptionPlan: params.subscriptionPlan || 'professional',
    brandColor: '#1d4ed8',
    signingPolicy: 'otp_required',
    retentionDays: 2555,
    ownerUid: params.ownerUid,
    suspended: false,
    createdAt: now,
    updatedAt: now,
  };

  const member: OrgMember = {
    uid: params.ownerUid,
    orgId,
    email: params.ownerEmail,
    displayName: params.ownerName || params.ownerEmail.split('@')[0],
    role: 'org_owner',
    status: 'active',
    createdAt: now,
  };

  const deptLegalId = generateId('dept');
  const deptHrId = generateId('dept');
  const deptLegal: Department = {
    id: deptLegalId,
    orgId,
    name: 'Legal & Compliance',
    code: 'LGL',
    leadEmail: params.ownerEmail,
    createdBy: params.ownerUid,
    createdAt: now,
  };
  const deptHr: Department = {
    id: deptHrId,
    orgId,
    name: 'People & HR Operations',
    code: 'HR',
    leadEmail: params.ownerEmail,
    createdBy: params.ownerUid,
    createdAt: now,
  };

  const auditId = generateId('evt');
  const genesis = '0'.repeat(64);
  const currentHash = await computeAuditChainHash({
    previousHash: genesis,
    orgId,
    actorUid: params.ownerUid,
    eventType: 'organization.created',
    summary: `Workspace "${org.name}" provisioned under ${org.jurisdiction} compliance policy.`,
    createdAt: now,
  });

  const auditEvt: AuditEvent = {
    id: auditId,
    orgId,
    actorUid: params.ownerUid,
    actorEmail: params.ownerEmail,
    eventType: 'organization.created',
    summary: `Workspace "${org.name}" provisioned under ${org.jurisdiction} compliance policy.`,
    previousHash: genesis,
    currentHash,
    createdAt: now,
  };

  const path = `organizations/${orgId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'organizations', orgId), org);
    batch.set(doc(db, 'organizations', orgId, 'members', params.ownerUid), member);
    batch.set(doc(db, 'organizations', orgId, 'departments', deptLegalId), deptLegal);
    batch.set(doc(db, 'organizations', orgId, 'departments', deptHrId), deptHr);
    batch.set(doc(db, 'organizations', orgId, 'auditEvents', auditId), auditEvt);

    for (const tpl of STARTER_TEMPLATES) {
      const tplId = generateId('tpl');
      const templateDoc: TemplateRecord = {
        id: tplId,
        orgId,
        title: tpl.title,
        category: tpl.category,
        jurisdiction: tpl.jurisdiction,
        description: tpl.description,
        bodyText: tpl.bodyText,
        defaultSigningMode: tpl.defaultSigningMode,
        approvalRequired: tpl.approvalRequired,
        version: 1,
        createdBy: params.ownerUid,
        createdAt: now,
      };
      batch.set(doc(db, 'organizations', orgId, 'templates', tplId), templateDoc);
    }

    await batch.commit();
    await updateUserActiveOrg(params.ownerUid, orgId);
    return org;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateOrganizationSettings(
  orgId: string,
  updates: Partial<Pick<Organization, 'name' | 'jurisdiction' | 'subscriptionPlan' | 'brandColor' | 'signingPolicy' | 'retentionDays'>>,
  actor: { uid: string; email: string }
) {
  const path = `organizations/${orgId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId), {
      ...updates,
      updatedAt: new Date().toISOString(),
    });
    await appendAuditEvent({
      orgId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      eventType: 'organization.updated',
      summary: `Updated workspace configuration (${Object.keys(updates).join(', ')}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setOrganizationSuspension(orgId: string, suspended: boolean) {
  const path = `organizations/${orgId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId), {
      suspended,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function appendAuditEvent(params: {
  orgId: string;
  documentId?: string;
  actorUid: string;
  actorEmail: string;
  eventType: string;
  summary: string;
  metadataSummary?: string;
}): Promise<AuditEvent> {
  const path = `organizations/${params.orgId}/auditEvents`;
  try {
    const q = query(
      collection(db, 'organizations', params.orgId, 'auditEvents'),
      orderBy('createdAt', 'desc'),
      limit(1)
    );
    const snap = await getDocs(q);
    const previousHash = snap.empty
      ? '0'.repeat(64)
      : (snap.docs[0].data() as AuditEvent).currentHash;

    const now = new Date().toISOString();
    const id = generateId('evt');
    const currentHash = await computeAuditChainHash({
      previousHash,
      orgId: params.orgId,
      documentId: params.documentId,
      actorUid: params.actorUid,
      eventType: params.eventType,
      summary: params.summary,
      createdAt: now,
    });

    const evt: AuditEvent = {
      id,
      orgId: params.orgId,
      ...(params.documentId ? { documentId: params.documentId } : {}),
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      eventType: params.eventType,
      summary: params.summary.slice(0, 400),
      previousHash,
      currentHash,
      ...(params.metadataSummary ? { metadataSummary: params.metadataSummary.slice(0, 1000) } : {}),
      createdAt: now,
    };

    await setDoc(doc(db, 'organizations', params.orgId, 'auditEvents', id), evt);
    return evt;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadOrgWorkspaceData(orgId: string, role?: UserRole) {
  try {
    const canSeeAdminCollections = !role || role === 'org_owner' || role === 'org_admin';
    const [membersSnap, deptsSnap, docsSnap, tplsSnap, auditSnap, notifSnap, webhooksSnap, billingSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'organizations', orgId, 'members'), limit(100))),
        getDocs(query(collection(db, 'organizations', orgId, 'departments'), limit(50))),
        getDocs(
          query(
            collection(db, 'organizations', orgId, 'documents'),
            orderBy('createdAt', 'desc'),
            limit(60)
          )
        ),
        getDocs(
          query(
            collection(db, 'organizations', orgId, 'templates'),
            orderBy('createdAt', 'desc'),
            limit(50)
          )
        ),
        getDocs(
          query(
            collection(db, 'organizations', orgId, 'auditEvents'),
            orderBy('createdAt', 'desc'),
            limit(100)
          )
        ),
        getDocs(
          query(
            collection(db, 'organizations', orgId, 'notifications'),
            orderBy('createdAt', 'desc'),
            limit(50)
          )
        ),
        canSeeAdminCollections
          ? getDocs(query(collection(db, 'organizations', orgId, 'webhooks'), limit(30)))
          : Promise.resolve(null),
        canSeeAdminCollections
          ? getDocs(
              query(
                collection(db, 'organizations', orgId, 'billing'),
                orderBy('createdAt', 'desc'),
                limit(30)
              )
            )
          : Promise.resolve(null),
      ]);

    return {
      members: membersSnap.docs.map((d) => d.data() as OrgMember),
      departments: deptsSnap.docs.map((d) => d.data() as Department),
      documents: docsSnap.docs.map((d) => d.data() as DocumentRecord),
      templates: tplsSnap.docs.map((d) => d.data() as TemplateRecord),
      auditEvents: auditSnap.docs.map((d) => d.data() as AuditEvent),
      notifications: notifSnap.docs.map((d) => d.data() as NotificationLog),
      webhooks: webhooksSnap ? webhooksSnap.docs.map((d) => d.data() as WebhookConfig) : [],
      billing: billingSnap ? billingSnap.docs.map((d) => d.data() as BillingTransaction) : [],
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `organizations/${orgId}`);
  }
}

export async function addOrgMember(params: {
  orgId: string;
  email: string;
  displayName: string;
  role: UserRole;
  departmentId?: string;
  actor: { uid: string; email: string };
}): Promise<OrgMember> {
  const memberUid = generateId('usr');
  const now = new Date().toISOString();
  const member: OrgMember = {
    uid: memberUid,
    orgId: params.orgId,
    email: params.email.trim().toLowerCase(),
    displayName: params.displayName.trim(),
    role: params.role,
    ...(params.departmentId ? { departmentId: params.departmentId } : {}),
    status: 'invited',
    createdAt: now,
  };
  const path = `organizations/${params.orgId}/members/${memberUid}`;
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'members', memberUid), member);
    await appendAuditEvent({
      orgId: params.orgId,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      eventType: 'member.invited',
      summary: `Invited ${member.email} as ${member.role}.`,
    });
    return member;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateOrgMemberRole(
  orgId: string,
  memberUid: string,
  updates: { role?: UserRole; departmentId?: string; status?: 'active' | 'invited' | 'suspended' },
  actor: { uid: string; email: string }
) {
  const path = `organizations/${orgId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'members', memberUid), updates);
    await appendAuditEvent({
      orgId,
      actorUid: actor.uid,
      actorEmail: actor.email,
      eventType: 'member.updated',
      summary: `Updated member ${memberUid} (${Object.keys(updates).join(', ')}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createDepartment(params: {
  orgId: string;
  name: string;
  code: string;
  leadEmail?: string;
  actor: { uid: string; email: string };
}): Promise<Department> {
  const id = generateId('dept');
  const now = new Date().toISOString();
  const dept: Department = {
    id,
    orgId: params.orgId,
    name: params.name.trim(),
    code: params.code.trim().toUpperCase().slice(0, 24),
    ...(params.leadEmail ? { leadEmail: params.leadEmail.trim() } : {}),
    createdBy: params.actor.uid,
    createdAt: now,
  };
  const path = `organizations/${params.orgId}/departments/${id}`;
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'departments', id), dept);
    await appendAuditEvent({
      orgId: params.orgId,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      eventType: 'department.created',
      summary: `Created department ${dept.name} (${dept.code}).`,
    });
    return dept;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createPdfDocumentRecord(params: {
  org: Organization;
  actor: { uid: string; email: string };
  title: string;
  description?: string;
  folder?: string;
  category: string;
  jurisdiction: JurisdictionCode;
  signingMode: SigningMode;
  departmentId?: string;
  tags?: string[];
  bodyText?: string;
  visualDoc?: VisualDocumentPayload;
  uploadedPdfBase64?: string;
  uploadedDocxBase64?: string;
  uploadedDocxName?: string;
  initialApprovals?: ApprovalStep[];
}): Promise<DocumentRecord> {
  const docId = generateId('doc');
  const now = new Date().toISOString();

  let pdfBase64 = '';
  let originalSha256 = '';
  let pageCount = 1;

  if (params.uploadedPdfBase64) {
    const res = await authFetch('/api/pdf/hash', {
      method: 'POST',
      body: JSON.stringify({ pdfBase64: params.uploadedPdfBase64 }),
    });
    if (!res.ok) throw new Error('Failed to validate uploaded PDF.');
    const data = await res.json();
    pdfBase64 = params.uploadedPdfBase64;
    originalSha256 = data.sha256;
    pageCount = data.pageCount || 1;
  } else if (params.uploadedDocxBase64) {
    const res = await authFetch('/api/pdf/convert-docx', {
      method: 'POST',
      body: JSON.stringify({
        fileBase64: params.uploadedDocxBase64,
        fileName: params.uploadedDocxName || `${params.title}.docx`,
        organizationName: params.org.name,
        jurisdiction: params.jurisdiction,
        category: params.category,
        documentId: docId,
      }),
    });
    if (!res.ok) throw new Error('Failed to convert DOCX file into PDF.');
    const data = await res.json();
    pdfBase64 = data.pdfBase64;
    originalSha256 = data.sha256;
    pageCount = data.pageCount || 1;
  } else {
    const fallbackBody =
      (params.visualDoc?.plainText && params.visualDoc.plainText.trim()) ||
      (params.bodyText && params.bodyText.trim()) ||
      `${params.title}\n\nPrepared inside ${params.org.name}.`;
    const res = await authFetch('/api/pdf/create', {
      method: 'POST',
      body: JSON.stringify({
        title: params.title,
        bodyText: fallbackBody,
        organizationName: params.org.name,
        jurisdiction: params.jurisdiction,
        category: params.category,
        documentId: docId,
        blocks: params.visualDoc?.blocks,
        fontFamily: params.visualDoc?.fontFamily,
        fontSizePt: params.visualDoc?.fontSizePt,
        margins: params.visualDoc?.margins,
        logo: params.visualDoc?.logo
          ? {
              dataUrl: params.visualDoc.logo.dataUrl,
              alignment: params.visualDoc.logo.alignment,
              widthPx: params.visualDoc.logo.widthPx,
              position: params.visualDoc.logo.position,
            }
          : null,
        showHeaderMeta: params.visualDoc?.showHeaderMeta,
      }),
    });
    if (!res.ok) throw new Error('Failed to generate PDF document.');
    const data = await res.json();
    pdfBase64 = data.pdfBase64;
    originalSha256 = data.sha256;
    pageCount = data.pageCount || 1;
  }

  const record: DocumentRecord = {
    id: docId,
    orgId: params.org.id,
    title: params.title.trim(),
    ...(params.description ? { description: params.description.trim() } : {}),
    folder: params.folder || 'General',
    category: params.category,
    jurisdiction: params.jurisdiction,
    status: 'preparing',
    signingMode: params.signingMode,
    version: 1,
    pageCount,
    originalSha256,
    creatorUid: params.actor.uid,
    creatorEmail: params.actor.email,
    ...(params.departmentId ? { departmentId: params.departmentId } : {}),
    tags: (params.tags || []).slice(0, 10),
    fieldsJson: JSON.stringify([]),
    signatoriesJson: JSON.stringify([]),
    approvalsJson: JSON.stringify(params.initialApprovals || []),
    pdfPayloadBase64: pdfBase64,
    createdAt: now,
    updatedAt: now,
  };

  const path = `organizations/${params.org.id}/documents/${docId}`;
  try {
    await setDoc(doc(db, 'organizations', params.org.id, 'documents', docId), record);
    await appendAuditEvent({
      orgId: params.org.id,
      documentId: docId,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      eventType: 'document.created',
      summary: `Created "${record.title}" (${pageCount} pages, SHA-256 ${originalSha256.slice(0, 12)}...).`,
    });
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveDocumentEditorState(params: {
  orgId: string;
  docId: string;
  fields: DocumentField[];
  signatories: SignatoryItem[];
  approvals: ApprovalStep[];
  signingMode: SigningMode;
  status?: DocumentStatus;
  expiresAt?: string;
  actor: { uid: string; email: string };
}) {
  const path = `organizations/${params.orgId}/documents/${params.docId}`;
  try {
    const payload: Record<string, unknown> = {
      fieldsJson: JSON.stringify(params.fields),
      signatoriesJson: JSON.stringify(params.signatories),
      approvalsJson: JSON.stringify(params.approvals),
      signingMode: params.signingMode,
      updatedAt: new Date().toISOString(),
    };
    if (params.status) payload.status = params.status;
    if (params.expiresAt) payload.expiresAt = params.expiresAt;

    await updateDoc(doc(db, 'organizations', params.orgId, 'documents', params.docId), payload);
    await appendAuditEvent({
      orgId: params.orgId,
      documentId: params.docId,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      eventType: 'document.modified',
      summary: `Saved ${params.fields.length} fields and ${params.signatories.length} signatories (${params.signingMode}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function dispatchSigningInvitations(params: {
  org: Organization;
  docRecord: DocumentRecord;
  fields: DocumentField[];
  signatories: SignatoryItem[];
  approvals: ApprovalStep[];
  actor: { uid: string; email: string };
}): Promise<SignatoryItem[]> {
  const pendingApprovals = params.approvals.some((a) => a.status !== 'approved');
  const targetStatus: DocumentStatus = pendingApprovals ? 'pending_approval' : 'pending_signature';

  const now = new Date().toISOString();
  const expiresAt =
    params.docRecord.expiresAt || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  // Determine which signatories are active now based on signing mode
  const minPendingStep = Math.min(
    ...params.signatories.filter((s) => s.status !== 'signed').map((s) => s.stepOrder),
    1
  );

  const updatedSignatories: SignatoryItem[] = [];

  for (const s of params.signatories) {
    const shouldNotifyNow =
      !pendingApprovals &&
      (params.docRecord.signingMode === 'parallel' ||
        s.stepOrder === minPendingStep);

    if (shouldNotifyNow && !s.inviteTokenHash) {
      const rawToken = generateSecretToken();
      const tokenHash = await sha256Hex(rawToken);
      const inviteLink = `${window.location.origin}/?sign=${rawToken}`;
      const invite: SigningInvite = {
        tokenHash,
        orgId: params.org.id,
        orgName: params.org.name,
        documentId: params.docRecord.id,
        documentTitle: params.docRecord.title,
        signatoryId: s.id,
        signatoryEmail: s.email,
        signatoryName: s.name,
        authPolicy: s.authMethod,
        signatureClass: s.signatureClass,
        status: 'pending',
        fieldsJson: JSON.stringify(
          params.fields.filter((f) => f.assignedEmail.toLowerCase() === s.email.toLowerCase())
        ),
        ...(params.docRecord.pdfPayloadBase64
          ? { pdfPayloadBase64: params.docRecord.pdfPayloadBase64 }
          : {}),
        expiresAt,
        createdBy: params.actor.uid,
        createdAt: now,
      };
      await setDoc(doc(db, 'signingInvites', tokenHash), invite);

      const notifId = generateId('ntf');
      const notif: NotificationLog = {
        id: notifId,
        orgId: params.org.id,
        documentId: params.docRecord.id,
        recipient: s.email,
        channel: 'email',
        eventType: 'signatory.invited',
        subject: `Signature requested: ${params.docRecord.title}`,
        status: 'delivered',
        createdBy: params.actor.uid,
        createdAt: now,
      };
      await setDoc(doc(db, 'organizations', params.org.id, 'notifications', notifId), notif);

      updatedSignatories.push({
        ...s,
        status: 'notified',
        inviteTokenHash: tokenHash,
        inviteLink,
      });
    } else {
      updatedSignatories.push(s);
    }
  }

  await updateDoc(doc(db, 'organizations', params.org.id, 'documents', params.docRecord.id), {
    status: targetStatus,
    fieldsJson: JSON.stringify(params.fields),
    signatoriesJson: JSON.stringify(updatedSignatories),
    approvalsJson: JSON.stringify(params.approvals),
    expiresAt,
    updatedAt: now,
  });

  await appendAuditEvent({
    orgId: params.org.id,
    documentId: params.docRecord.id,
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    eventType: pendingApprovals ? 'workflow.approval_requested' : 'workflow.dispatched',
    summary: pendingApprovals
      ? `Routed "${params.docRecord.title}" for internal approval before signing.`
      : `Dispatched signing invitations (${params.docRecord.signingMode}) for "${params.docRecord.title}".`,
  });

  return updatedSignatories;
}

export async function recordInternalSignatoryExecution(params: {
  org: Organization;
  docRecord: DocumentRecord;
  signatoryId: string;
  signatureMethod: 'draw' | 'type' | 'upload' | 'platform' | 'certificate';
  signatureDataUrl?: string;
  typedName?: string;
  consentText: string;
  fieldValues: Record<string, string>;
  actor: { uid: string; email: string };
}): Promise<{ finalized: boolean; verificationId?: string; finalSha256?: string }> {
  const fields: DocumentField[] = params.docRecord.fieldsJson
    ? JSON.parse(params.docRecord.fieldsJson)
    : [];
  const signatories: SignatoryItem[] = params.docRecord.signatoriesJson
    ? JSON.parse(params.docRecord.signatoriesJson)
    : [];

  const target = signatories.find((s) => s.id === params.signatoryId);
  if (!target) throw new Error('Signatory not found in workflow.');
  if (target.status === 'signed') throw new Error('Duplicate signature prevented: signatory already executed.');

  const now = new Date().toISOString();
  const updatedFields = fields.map((f) =>
    f.assignedEmail.toLowerCase() === target.email.toLowerCase()
      ? {
          ...f,
          value: params.fieldValues[f.id] ?? f.value ?? (f.type === 'date' ? now.slice(0, 10) : ''),
          signedAt: now,
        }
      : f
  );

  const updatedSignatories: SignatoryItem[] = signatories.map((s) =>
    s.id === params.signatoryId
      ? {
          ...s,
          status: 'signed',
          signedAt: now,
          signatureMethod: params.signatureMethod,
          signatureDataUrl: params.signatureDataUrl,
          typedName: params.typedName,
          consentText: params.consentText,
          consentAcceptedAt: now,
          verificationResult: `Verified (${s.authMethod})`,
          deviceMeta: navigator.userAgent.slice(0, 90),
        }
      : s
  );

  const allSigned =
    updatedSignatories.length > 0 && updatedSignatories.every((s) => s.status === 'signed');

  if (!allSigned) {
    // Advance sequential next signer if needed
    const remainingSteps = updatedSignatories.filter((s) => s.status !== 'signed').map((s) => s.stepOrder);
    const nextMinStep = Math.min(...remainingSteps);
    for (let i = 0; i < updatedSignatories.length; i++) {
      const s = updatedSignatories[i];
      if (s.status === 'pending' && s.stepOrder === nextMinStep && !s.inviteTokenHash) {
        const rawToken = generateSecretToken();
        const tokenHash = await sha256Hex(rawToken);
        const invite: SigningInvite = {
          tokenHash,
          orgId: params.org.id,
          orgName: params.org.name,
          documentId: params.docRecord.id,
          documentTitle: params.docRecord.title,
          signatoryId: s.id,
          signatoryEmail: s.email,
          signatoryName: s.name,
          authPolicy: s.authMethod,
          signatureClass: s.signatureClass,
          status: 'pending',
          fieldsJson: JSON.stringify(
            updatedFields.filter((f) => f.assignedEmail.toLowerCase() === s.email.toLowerCase())
          ),
          ...(params.docRecord.pdfPayloadBase64
            ? { pdfPayloadBase64: params.docRecord.pdfPayloadBase64 }
            : {}),
          expiresAt:
            params.docRecord.expiresAt ||
            new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
          createdBy: params.actor.uid,
          createdAt: now,
        };
        await setDoc(doc(db, 'signingInvites', tokenHash), invite);
        updatedSignatories[i] = {
          ...s,
          status: 'notified',
          inviteTokenHash: tokenHash,
          inviteLink: `${window.location.origin}/?sign=${rawToken}`,
        };
      }
    }

    await updateDoc(doc(db, 'organizations', params.org.id, 'documents', params.docRecord.id), {
      status: 'partially_signed',
      fieldsJson: JSON.stringify(updatedFields),
      signatoriesJson: JSON.stringify(updatedSignatories),
      updatedAt: now,
    });

    await appendAuditEvent({
      orgId: params.org.id,
      documentId: params.docRecord.id,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      eventType: 'signature.applied',
      summary: `${target.name} (${target.email}) signed via ${params.signatureMethod} (${target.signatureClass}).`,
    });

    return { finalized: false };
  }

  // Finalize full PDF via backend cryptographic engine
  const verificationId = `VER-${generateId('sf').toUpperCase()}`;
  const finalizeRes = await authFetch('/api/pdf/finalize', {
    method: 'POST',
    body: JSON.stringify({
      pdfBase64: params.docRecord.pdfPayloadBase64 || '',
      documentId: params.docRecord.id,
      documentTitle: params.docRecord.title,
      organizationName: params.org.name,
      jurisdiction: params.docRecord.jurisdiction,
      originalSha256: params.docRecord.originalSha256,
      verificationId,
      fields: updatedFields,
      signatories: updatedSignatories,
    }),
  });

  if (!finalizeRes.ok) {
    throw new Error('Failed to flatten final signed PDF.');
  }

  const finalData = await finalizeRes.json();

  await updateDoc(doc(db, 'organizations', params.org.id, 'documents', params.docRecord.id), {
    status: 'completed',
    fieldsJson: JSON.stringify(updatedFields),
    signatoriesJson: JSON.stringify(updatedSignatories),
    finalPdfBase64: finalData.finalPdfBase64,
    finalSha256: finalData.finalSha256,
    verificationId,
    finalizedAt: now,
    updatedAt: now,
  });

  const verificationRecord: VerificationRecord = {
    verificationId,
    orgId: params.org.id,
    orgName: params.org.name,
    documentId: params.docRecord.id,
    documentTitle: params.docRecord.title,
    jurisdiction: params.docRecord.jurisdiction,
    originalSha256: params.docRecord.originalSha256,
    finalSha256: finalData.finalSha256,
    requiredSignatories: updatedSignatories.length,
    completedSignatures: updatedSignatories.length,
    signatureClass: updatedSignatories[0]?.signatureClass || 'electronic',
    manifestJson: JSON.stringify({
      signatories: updatedSignatories.map((s) => ({
        name: s.name,
        email: s.email,
        signedAt: s.signedAt,
        signatureClass: s.signatureClass,
        authMethod: s.authMethod,
      })),
    }),
    finalizedAt: now,
    createdBy: params.actor.uid,
  };
  await setDoc(doc(db, 'verifications', verificationId), verificationRecord);

  await appendAuditEvent({
    orgId: params.org.id,
    documentId: params.docRecord.id,
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    eventType: 'workflow.completed',
    summary: `All ${updatedSignatories.length} signatures completed. Registered Verification ID ${verificationId} (SHA-256 ${finalData.finalSha256.slice(0, 12)}...).`,
  });

  return { finalized: true, verificationId, finalSha256: finalData.finalSha256 };
}

export async function syncExternalInvitesForDocument(
  org: Organization,
  docRecord: DocumentRecord,
  actor: { uid: string; email: string }
): Promise<boolean> {
  const signatories: SignatoryItem[] = docRecord.signatoriesJson
    ? JSON.parse(docRecord.signatoriesJson)
    : [];
  let changed = false;

  for (const s of signatories) {
    if (s.inviteTokenHash && s.status !== 'signed' && s.status !== 'declined') {
      const snap = await getDoc(doc(db, 'signingInvites', s.inviteTokenHash));
      if (!snap.exists()) continue;
      const invite = snap.data() as SigningInvite;
      if (invite.status === 'submitted' && invite.submittedPayloadJson) {
        const sub = JSON.parse(invite.submittedPayloadJson);
        await recordInternalSignatoryExecution({
          org,
          docRecord,
          signatoryId: s.id,
          signatureMethod: sub.signatureMethod || 'draw',
          signatureDataUrl: sub.signatureDataUrl,
          typedName: sub.typedName,
          consentText: sub.consentText || 'Electronic execution consented via external link.',
          fieldValues: sub.fieldValues || {},
          actor,
        });
        changed = true;
      } else if (invite.status === 'declined') {
        const sub = invite.submittedPayloadJson ? JSON.parse(invite.submittedPayloadJson) : {};
        const updated = signatories.map((item) =>
          item.id === s.id
            ? { ...item, status: 'declined' as const, declineReason: sub.declineReason || 'Declined by signatory' }
            : item
        );
        await updateDoc(doc(db, 'organizations', org.id, 'documents', docRecord.id), {
          status: 'declined',
          signatoriesJson: JSON.stringify(updated),
          updatedAt: new Date().toISOString(),
        });
        changed = true;
      }
    }
  }
  return changed;
}

export async function lookupVerificationById(verificationId: string): Promise<VerificationRecord | null> {
  const cleanId = verificationId.trim();
  if (!cleanId) return null;
  const path = `verifications/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'verifications', cleanId));
    return snap.exists() ? (snap.data() as VerificationRecord) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createTemplateRecord(params: {
  orgId: string;
  title: string;
  category: string;
  jurisdiction: JurisdictionCode;
  description: string;
  bodyText: string;
  defaultSigningMode: SigningMode;
  approvalRequired: boolean;
  actor: { uid: string; email: string };
}): Promise<TemplateRecord> {
  const id = generateId('tpl');
  const now = new Date().toISOString();
  const tpl: TemplateRecord = {
    id,
    orgId: params.orgId,
    title: params.title.trim(),
    category: params.category,
    jurisdiction: params.jurisdiction,
    description: params.description.trim(),
    bodyText: params.bodyText,
    defaultSigningMode: params.defaultSigningMode,
    approvalRequired: params.approvalRequired,
    version: 1,
    createdBy: params.actor.uid,
    createdAt: now,
  };
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'templates', id), tpl);
    await appendAuditEvent({
      orgId: params.orgId,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      eventType: 'template.created',
      summary: `Created reusable template "${tpl.title}" (${tpl.jurisdiction}).`,
    });
    return tpl;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `organizations/${params.orgId}/templates/${id}`);
  }
}

export async function updateApprovalDecision(params: {
  org: Organization;
  docRecord: DocumentRecord;
  approvalId: string;
  decision: 'approved' | 'rejected';
  comment: string;
  actor: { uid: string; email: string };
}) {
  const approvals: ApprovalStep[] = params.docRecord.approvalsJson
    ? JSON.parse(params.docRecord.approvalsJson)
    : [];
  const now = new Date().toISOString();
  const updated = approvals.map((a) =>
    a.id === params.approvalId ? { ...a, status: params.decision, comment: params.comment, decidedAt: now } : a
  );
  const allApproved = updated.every((a) => a.status === 'approved');
  const anyRejected = updated.some((a) => a.status === 'rejected');

  const nextStatus: DocumentStatus = anyRejected
    ? 'rejected'
    : allApproved
    ? 'pending_signature'
    : 'pending_approval';

  await updateDoc(doc(db, 'organizations', params.org.id, 'documents', params.docRecord.id), {
    approvalsJson: JSON.stringify(updated),
    status: nextStatus,
    updatedAt: now,
  });

  await appendAuditEvent({
    orgId: params.org.id,
    documentId: params.docRecord.id,
    actorUid: params.actor.uid,
    actorEmail: params.actor.email,
    eventType: `approval.${params.decision}`,
    summary: `Internal approval ${params.decision} on "${params.docRecord.title}"${params.comment ? `: ${params.comment}` : ''}.`,
  });

  if (allApproved) {
    const fields: DocumentField[] = params.docRecord.fieldsJson ? JSON.parse(params.docRecord.fieldsJson) : [];
    const signatories: SignatoryItem[] = params.docRecord.signatoriesJson ? JSON.parse(params.docRecord.signatoriesJson) : [];
    if (signatories.length > 0) {
      await dispatchSigningInvitations({
        org: params.org,
        docRecord: { ...params.docRecord, status: 'pending_signature' },
        fields,
        signatories,
        approvals: updated,
        actor: params.actor,
      });
    }
  }
}

export async function archiveOrDeleteDocument(params: {
  orgId: string;
  docRecord: DocumentRecord;
  action: 'archive' | 'delete' | 'cancel';
  actor: { uid: string; email: string };
}) {
  const path = `organizations/${params.orgId}/documents/${params.docRecord.id}`;
  try {
    if (params.action === 'delete') {
      if (params.docRecord.status === 'completed') {
        throw new Error('Completed executed documents are immutable and cannot be deleted; archive them according to retention policy.');
      }
      await deleteDoc(doc(db, 'organizations', params.orgId, 'documents', params.docRecord.id));
    } else {
      await updateDoc(doc(db, 'organizations', params.orgId, 'documents', params.docRecord.id), {
        status: params.action === 'archive' ? 'archived' : 'cancelled',
        updatedAt: new Date().toISOString(),
      });
    }
    await appendAuditEvent({
      orgId: params.orgId,
      documentId: params.docRecord.id,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      eventType: `document.${params.action}`,
      summary: `${params.action.toUpperCase()} executed on "${params.docRecord.title}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createWebhookSubscription(params: {
  orgId: string;
  name: string;
  endpointUrl: string;
  events: string[];
  actor: { uid: string; email: string };
}): Promise<WebhookConfig> {
  const id = generateId('wh');
  const now = new Date().toISOString();
  const wh: WebhookConfig = {
    id,
    orgId: params.orgId,
    name: params.name.trim(),
    endpointUrl: params.endpointUrl.trim(),
    events: params.events,
    secretHint: `whsec_${generateId('k').slice(-8)}`,
    active: true,
    createdBy: params.actor.uid,
    createdAt: now,
  };
  try {
    await setDoc(doc(db, 'organizations', params.orgId, 'webhooks', id), wh);
    await appendAuditEvent({
      orgId: params.orgId,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      eventType: 'webhook.created',
      summary: `Registered webhook "${wh.name}" (${wh.endpointUrl}).`,
    });
    return wh;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `organizations/${params.orgId}/webhooks/${id}`);
  }
}

export async function changeSubscriptionPlan(params: {
  orgId: string;
  plan: SubscriptionPlan;
  amountUsd: number;
  actor: { uid: string; email: string };
}): Promise<BillingTransaction> {
  const txId = generateId('inv');
  const now = new Date().toISOString();
  const tx: BillingTransaction = {
    id: txId,
    orgId: params.orgId,
    plan: params.plan,
    amountUsd: params.amountUsd,
    invoiceNumber: `INV-${now.slice(0, 7).replace('-', '')}-${txId.slice(-4).toUpperCase()}`,
    status: 'paid',
    createdBy: params.actor.uid,
    createdAt: now,
  };
  try {
    await updateDoc(doc(db, 'organizations', params.orgId), {
      subscriptionPlan: params.plan,
      updatedAt: now,
    });
    await setDoc(doc(db, 'organizations', params.orgId, 'billing', txId), tx);
    await appendAuditEvent({
      orgId: params.orgId,
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      eventType: 'billing.plan_changed',
      summary: `Subscription updated to ${params.plan.toUpperCase()} (${tx.invoiceNumber}).`,
    });
    return tx;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `organizations/${params.orgId}/billing/${txId}`);
  }
}

export async function verifyAuditChainIntegrity(events: AuditEvent[]): Promise<{
  valid: boolean;
  checkedCount: number;
  brokenAtId?: string;
}> {
  const chronological = [...events].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (let i = 0; i < chronological.length; i++) {
    const evt = chronological[i];
    const expectedPrev = i === 0 ? '0'.repeat(64) : chronological[i - 1].currentHash;
    if (evt.previousHash !== expectedPrev) {
      return { valid: false, checkedCount: i + 1, brokenAtId: evt.id };
    }
    const recomputed = await computeAuditChainHash({
      previousHash: evt.previousHash,
      orgId: evt.orgId,
      documentId: evt.documentId,
      actorUid: evt.actorUid,
      eventType: evt.eventType,
      summary: evt.summary,
      createdAt: evt.createdAt,
    });
    if (recomputed !== evt.currentHash) {
      return { valid: false, checkedCount: i + 1, brokenAtId: evt.id };
    }
  }
  return { valid: true, checkedCount: chronological.length };
}
