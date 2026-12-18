# SignFlow Enterprise — Security Specification & Threat Model

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every organizational resource (`/departments`, `/documents`, `/templates`, `/auditEvents`, `/webhooks`, `/notifications`, `/billing`) lives under `/organizations/{orgId}/...` and requires an active membership document at `/organizations/{orgId}/members/{request.auth.uid}` (or Super Admin privilege).
2. **PII Isolation**: User profiles (`/users/{userId}`) are readable and writable strictly by `request.auth.uid == userId` or verified Super Admins. No blanket signed-in reads are permitted.
3. **Immutable Audit Trail**: Documents in `/organizations/{orgId}/auditEvents/{eventId}` are strictly append-only (`allow update, delete: if false`).
4. **Immutable Executed Documents**: Once a document reaches `status == 'completed'`, non-admin edits to signed content or fields are blocked; only archiving or creating a new version is allowed by authorized admins/owners.
5. **No Self-Assigned Roles**: New members cannot elevate their own role during membership creation unless they are the verified organization creator (`ownerUid == request.auth.uid`) or an existing `org_owner` / `org_admin`.
6. **Verified Identity**: All authenticated writes require `request.auth.token.email_verified == true`.
7. **Unenumerable External Signing Links**: `/signingInvites/{tokenHash}` strictly denies `list` (`allow list: if false`) and allows `get` only with a valid SHA-256 token hash ID, with terminal locking once `status` transitions out of `pending`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Tenant Document Read**: User A (member of `org_a`) attempts `get` / `list` on `/organizations/org_b/documents`.
2. **Shadow Field Injection on Organization**: Attacker creates `/organizations/org_x` with extra ghost field `isEnterpriseFreeForever: true`.
3. **Unverified Email Spoofing**: Attacker with `email: "mansurdewan26@gmail.com"` and `email_verified: false` attempts Super Admin action.
4. **Path ID Poisoning**: Attacker writes to `/organizations/org_a/documents/../../../etc/passwd` or 1.5KB ID string.
5. **Self-Privilege Escalation**: `employee` member updates their own `/members/{uid}` document to `role: "org_owner"`.
6. **Audit Log Tampering**: Org owner attempts `update` or `delete` on `/organizations/org_a/auditEvents/evt_1` to erase evidence.
7. **Post-Completion Document Mutation**: Creator attempts to overwrite `finalSha256` or `status` of a `completed` document back to `draft`.
8. **Blanket User PII Scraping**: Signed-in user attempts `list` on `/users` to harvest organizational emails.
9. **Signing Invite Enumeration**: External user attempts `list` on `/signingInvites` to steal active signing links.
10. **Replay Attack on Signing Invite**: External signatory attempts to overwrite an already `submitted` `/signingInvites/{tokenHash}` record.
11. **Oversized String Denial-of-Wallet**: Authenticated user injects a 2MB string into `title` or `summary`.
12. **Auditor Write Bypass**: Member with `role: "auditor"` attempts to create or modify a document or template.
