import type { JurisdictionCode, SignatureClass } from '../types/signflow';

export interface JurisdictionFramework {
  code: JurisdictionCode;
  name: string;
  statutes: string[];
  recommendedSignatureClass: SignatureClass;
  dataProtection: string;
  retentionNote: string;
  complianceGuidance: string;
}

export const JURISDICTION_FRAMEWORKS: Record<JurisdictionCode, JurisdictionFramework> = {
  IN: {
    code: 'IN',
    name: 'India',
    statutes: [
      'Information Technology Act, 2000 (Sec. 3 & 3A)',
      'Bharatiya Sakshya Adhiniyam, 2023 (Electronic Evidence)',
      'Digital Personal Data Protection Act, 2023 (DPDP)',
      'CERT-In Cyber Security Directions (Log Retention)',
    ],
    recommendedSignatureClass: 'certificate',
    dataProtection: 'DPDP Act 2023 consent & purpose limitation; minimal PII retention',
    retentionNote: 'Minimum 7–8 years for corporate & tax records; CERT-In 180-day security log window',
    complianceGuidance:
      'Regulated instruments (immovable property conveyance, wills, trusts, powers of attorney, negotiable instruments) are excluded under the First Schedule of the IT Act, 2000 or require licensed CA DSC / Aadhaar eSign via authorized ASP.',
  },
  EU: {
    code: 'EU',
    name: 'European Union',
    statutes: [
      'eIDAS Regulation (EU) No 910/2014 & eIDAS 2.0',
      'General Data Protection Regulation (GDPR)',
    ],
    recommendedSignatureClass: 'qualified',
    dataProtection: 'GDPR Art. 5/6 lawful basis, EU data minimization, right to erasure boundaries',
    retentionNote: 'Statutory commercial retention balanced with GDPR storage limitation',
    complianceGuidance:
      'Standard Electronic Signatures (SES) are admissible; however, Qualified Electronic Signatures (QES) backed by a Qualified Trust Service Provider (QTSP) carry equivalent legal effect to handwritten signatures across Member States.',
  },
  UK: {
    code: 'UK',
    name: 'United Kingdom',
    statutes: [
      'Electronic Communications Act 2000',
      'UK eIDAS & UK GDPR',
      'Law Commission Guidance on Electronic Execution of Deeds',
    ],
    recommendedSignatureClass: 'advanced',
    dataProtection: 'UK GDPR & Data Protection Act 2018',
    retentionNote: '6 years statutory limitation for simple contracts; 12 years for deeds',
    complianceGuidance:
      'Deeds require witnessing formalities where the witness must be physically present at signing or executed via an approved qualified framework.',
  },
  US: {
    code: 'US',
    name: 'United States',
    statutes: [
      'ESIGN Act (15 U.S.C. ch. 96)',
      'Uniform Electronic Transactions Act (UETA)',
    ],
    recommendedSignatureClass: 'electronic',
    dataProtection: 'State privacy laws (CCPA/CPRA) & SOC 2 / HIPAA / SOX where applicable',
    retentionNote: 'Accurate reproducible record retention accessible to all entitled parties',
    complianceGuidance:
      'Requires affirmative consumer/signatory consent to transact electronically and clear attribution. Certain notices (eviction, utility termination, wills, family law) remain excluded.',
  },
  GLOBAL: {
    code: 'GLOBAL',
    name: 'Multi-Jurisdiction Standard',
    statutes: [
      'UNCITRAL Model Law on Electronic Signatures',
      'Cross-Border Mutual Recognition Baseline',
    ],
    recommendedSignatureClass: 'advanced',
    dataProtection: 'Strictest-common-denominator PII encryption and explicit consent capture',
    retentionNote: 'Configurable tenant retention policy (default 7 years)',
    complianceGuidance:
      'Enforces multi-factor authentication, explicit consent capture, and SHA-256 evidence manifests. Consult local counsel before cross-border execution of regulated instruments.',
  },
};

export interface DocumentEligibilityRule {
  category: string;
  eligibility: 'eligible_electronic' | 'qualified_or_dsc_recommended' | 'legal_review_required';
  requiresWitnessOrNotary: boolean;
  note: string;
}

export const DOCUMENT_ELIGIBILITY_MATRIX: DocumentEligibilityRule[] = [
  {
    category: 'Non-Disclosure Agreement',
    eligibility: 'eligible_electronic',
    requiresWitnessOrNotary: false,
    note: 'Standard electronic signature with audit trail and consent record is broadly enforceable.',
  },
  {
    category: 'Employment Agreement',
    eligibility: 'eligible_electronic',
    requiresWitnessOrNotary: false,
    note: 'Enforceable via electronic or advanced signature; retain immutable signed copy for HR compliance.',
  },
  {
    category: 'Offer Letter',
    eligibility: 'eligible_electronic',
    requiresWitnessOrNotary: false,
    note: 'Eligible for standard electronic execution across US, EU, UK, and India.',
  },
  {
    category: 'Vendor & Service Agreement',
    eligibility: 'eligible_electronic',
    requiresWitnessOrNotary: false,
    note: 'Eligible for electronic execution; high-value contracts should require Email OTP or MFA.',
  },
  {
    category: 'Board Resolution',
    eligibility: 'qualified_or_dsc_recommended',
    requiresWitnessOrNotary: false,
    note: 'Corporate secretarial filings may require Advanced/Qualified or licensed DSC certificate signing.',
  },
  {
    category: 'Real Estate & Conveyance Deed',
    eligibility: 'legal_review_required',
    requiresWitnessOrNotary: true,
    note: 'Excluded from standard e-signatures in India (IT Act First Schedule) and several jurisdictions; requires stamp duty, notarization, or statutory registration.',
  },
  {
    category: 'Power of Attorney / Will',
    eligibility: 'legal_review_required',
    requiresWitnessOrNotary: true,
    note: 'Requires physical execution, witnesses, or notarization in most jurisdictions. Legal review mandatory.',
  },
];

export function evaluateDocumentEligibility(category: string, jurisdiction: JurisdictionCode): {
  statusLabel: string;
  severity: 'nominal' | 'warning' | 'restricted';
  guidance: string;
} {
  const match = DOCUMENT_ELIGIBILITY_MATRIX.find(
    (r) => r.category.toLowerCase() === category.toLowerCase()
  );
  if (match?.eligibility === 'legal_review_required') {
    return {
      statusLabel: 'Legal Review & Statutory Formalities Required',
      severity: 'restricted',
      guidance: `${match.note} (${JURISDICTION_FRAMEWORKS[jurisdiction].name} policy)`,
    };
  }
  if (match?.eligibility === 'qualified_or_dsc_recommended') {
    return {
      statusLabel: 'Certificate / Qualified Signature Recommended',
      severity: 'warning',
      guidance: `${match.note} Recommended class: ${JURISDICTION_FRAMEWORKS[jurisdiction].recommendedSignatureClass.toUpperCase()}.`,
    };
  }
  return {
    statusLabel: 'Eligible for Electronic Execution',
    severity: 'nominal',
    guidance: match?.note || JURISDICTION_FRAMEWORKS[jurisdiction].complianceGuidance,
  };
}
