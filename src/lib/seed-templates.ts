import type { JurisdictionCode, SigningMode } from '../types/signflow';

export interface StarterTemplateSeed {
  title: string;
  category: string;
  jurisdiction: JurisdictionCode;
  description: string;
  defaultSigningMode: SigningMode;
  approvalRequired: boolean;
  bodyText: string;
}

export const STARTER_TEMPLATES: StarterTemplateSeed[] = [
  {
    title: 'Executive Employment Agreement',
    category: 'Employment Agreement',
    jurisdiction: 'US',
    description: 'Standard full-time employment contract with confidentiality, IP assignment, and multi-party HR/Director execution.',
    defaultSigningMode: 'sequential',
    approvalRequired: true,
    bodyText: `EMPLOYMENT AGREEMENT

This Employment Agreement ("Agreement") is entered into as of {{effective_date}}, by and between {{organization_name}} ("Company") and {{employee_name}} ("Employee").

1. POSITION AND DUTIES
Employee shall serve as {{role_title}} in the {{department_name}} department, reporting to Company leadership. Employee agrees to perform assigned duties faithfully and in compliance with Company policies.

2. COMPENSATION AND BENEFITS
Company shall pay Employee a base annualized salary of {{compensation}}, payable in accordance with standard payroll schedules, subject to applicable statutory withholdings.

3. CONFIDENTIALITY AND INTELLECTUAL PROPERTY
Employee acknowledges that all proprietary code, trade secrets, customer data, and inventions conceived within the scope of employment remain the sole property of the Company.

4. TERM AND AT-WILL STATUS
This Agreement commences on {{effective_date}} and continues until terminated by either party in accordance with applicable law and written notice provisions.

5. ELECTRONIC EXECUTION
The parties expressly consent to execute this Agreement electronically. A verifiable cryptographic SHA-256 record and execution certificate shall be bound to this document upon completion.`,
  },
  {
    title: 'Mutual Non-Disclosure Agreement (NDA)',
    category: 'Non-Disclosure Agreement',
    jurisdiction: 'GLOBAL',
    description: 'Bilateral confidentiality agreement protecting proprietary commercial, technical, and financial disclosures.',
    defaultSigningMode: 'parallel',
    approvalRequired: false,
    bodyText: `MUTUAL NON-DISCLOSURE AGREEMENT

This Mutual Non-Disclosure Agreement ("NDA") is entered into on {{effective_date}} between {{organization_name}} and {{counterparty_name}} ("Recipient/Discloser").

1. DEFINITION OF CONFIDENTIAL INFORMATION
"Confidential Information" includes all non-public business plans, source code, security architecture, pricing, and customer records disclosed in written, electronic, or oral form.

2. OBLIGATIONS OF NON-USE AND NON-DISCLOSURE
Each party agrees to hold the other party's Confidential Information in strict confidence using at least the same degree of care it uses to protect its own confidential material, and no less than reasonable care.

3. TERM
Confidentiality obligations under this Agreement shall survive for a period of three (3) years from the date of disclosure.

4. COUNTERPARTS AND ELECTRONIC SIGNATURES
This NDA may be executed in counterparts via authenticated electronic signatures, each of which constitutes an original legal instrument.`,
  },
  {
    title: 'Enterprise Vendor Master Services Agreement',
    category: 'Vendor & Service Agreement',
    jurisdiction: 'EU',
    description: 'GDPR/eIDAS-aligned MSA with SLA commitments, DPAs, and sequential legal + procurement sign-off.',
    defaultSigningMode: 'hybrid',
    approvalRequired: true,
    bodyText: `MASTER SERVICES AGREEMENT (EU / eIDAS ALIGNED)

This Master Services Agreement ("MSA") is made effective {{effective_date}} by and between {{organization_name}} ("Customer") and {{vendor_name}} ("Service Provider").

1. SCOPE OF SERVICES
Service Provider shall deliver the enterprise software and professional services described in applicable Statements of Work in compliance with agreed Service Level Objectives.

2. DATA PROTECTION AND GDPR COMPLIANCE
Where Service Provider processes personal data on behalf of Customer, the parties agree to comply with Regulation (EU) 2016/679 (GDPR) and execute standard contractual safeguards.

3. FEES AND INVOICING
Undisputed invoices are payable net thirty (30) days from receipt. All fees are exclusive of applicable VAT or statutory levies.

4. ELECTRONIC EXECUTION UNDER eIDAS
The parties acknowledge electronic execution via Advanced or Qualified Electronic Signatures where specified by organizational policy.`,
  },
  {
    title: 'India Corporate Offer Letter & Confidentiality',
    category: 'Offer Letter',
    jurisdiction: 'IN',
    description: 'IT Act 2000 & DPDP Act 2023 aligned candidate offer letter with OTP identity verification.',
    defaultSigningMode: 'sequential',
    approvalRequired: false,
    bodyText: `OFFER OF EMPLOYMENT (INDIA)

Date: {{effective_date}}
To: {{candidate_name}}

Dear {{candidate_name}},

We are pleased to offer you the position of {{role_title}} with {{organization_name}}, based in {{location}}, effective {{effective_date}}.

1. REMUNERATION
Your total Cost to Company (CTC) will be {{compensation}} per annum, structured in accordance with Company compensation policy and statutory PF/gratuity regulations.

2. DATA PRIVACY NOTICE (DPDP ACT 2023)
Personal data collected during onboarding and electronic execution is processed solely for employment administration and statutory compliance.

3. ACCEPTANCE
Please indicate your acceptance by completing OTP verification and affixing your electronic signature below.`,
  },
];
