// Security Rules Test Suite for SignFlow Enterprise (Dirty Dozen Invariants)
// Documents expected ALLOW / PERMISSION_DENIED behavior across all collections.

export const DIRTY_DOZEN_TEST_CASES = [
  {
    name: '1. Cross-tenant document read denied',
    actor: { uid: 'user_org_a', email: 'a@orga.com', email_verified: true },
    operation: 'GET /organizations/org_b/documents/doc_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Shadow field injection on organization create denied',
    actor: { uid: 'user_1', email: 'u1@acme.com', email_verified: true },
    operation: 'CREATE /organizations/org_x with extra key isEnterpriseFreeForever',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Unverified email spoofing as super admin denied',
    actor: { uid: 'spoof_uid', email: 'mansurdewan26@gmail.com', email_verified: false },
    operation: 'LIST /organizations',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Path ID poisoning with oversized or invalid chars denied',
    actor: { uid: 'user_1', email: 'u1@acme.com', email_verified: true },
    operation: 'CREATE /organizations/org_a/documents/bad..id',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Employee self-privilege escalation to org_owner denied',
    actor: { uid: 'emp_uid', email: 'emp@acme.com', email_verified: true },
    operation: 'UPDATE /organizations/org_a/members/emp_uid { role: "org_owner" }',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Audit event modification or deletion denied',
    actor: { uid: 'owner_uid', email: 'owner@acme.com', email_verified: true },
    operation: 'DELETE /organizations/org_a/auditEvents/evt_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Post-completion document tampering denied',
    actor: { uid: 'creator_uid', email: 'creator@acme.com', email_verified: true },
    operation: 'UPDATE /organizations/org_a/documents/completed_doc { finalSha256: "tampered" }',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Blanket user PII list query denied',
    actor: { uid: 'user_1', email: 'u1@acme.com', email_verified: true },
    operation: 'LIST /users',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Signing invite collection enumeration denied',
    actor: null,
    operation: 'LIST /signingInvites',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Signing invite replay attack after submission denied',
    actor: null,
    operation: 'UPDATE /signingInvites/hash_1 (already submitted) { status: "submitted" }',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Oversized string denial-of-wallet denied',
    actor: { uid: 'creator_uid', email: 'creator@acme.com', email_verified: true },
    operation: 'CREATE /organizations/org_a/documents/doc_2 { title: <2MB string> }',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Auditor write attempt on documents denied',
    actor: { uid: 'auditor_uid', email: 'audit@acme.com', email_verified: true },
    operation: 'CREATE /organizations/org_a/documents/doc_3',
    expected: 'PERMISSION_DENIED',
  },
];
