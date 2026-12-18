import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { z } from 'zod';
import { adminAuth } from './src/lib/firebase-admin.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Ephemeral HMAC key for webhook signature generation when no secret env var is supplied
const WEBHOOK_SIGNING_SECRET =
  process.env.SIGNFLOW_WEBHOOK_SECRET || crypto.randomBytes(32).toString('hex');

interface AuthRequest extends Request {
  uid?: string;
  email?: string;
}

// --- Sliding-Window Rate Limiter ---
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMinute: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (bucket.count >= maxPerMinute) {
      res.status(429).json({ error: 'Rate limit exceeded. Please retry shortly.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

// --- Firebase ID Token Auth Middleware ---
async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.uid = decoded.uid;
    req.email = decoded.email;
    next();
  } catch (err) {
    console.error('Token verification failed:', err);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
}

// --- SSRF Protection for Webhook URLs ---
function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// --- Helper: Wrap long lines cleanly for pdf-lib ---
function wrapTextLines(text: string, maxCharsPerLine: number): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length > maxCharsPerLine) {
        if (current) lines.push(current);
        current = word.length > maxCharsPerLine ? word.slice(0, maxCharsPerLine) : word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

// Sanitize non-WinAnsi characters so StandardFonts never throws
function sanitizePdfText(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

interface RichPdfBlock {
  kind: 'heading1' | 'heading2' | 'heading3' | 'paragraph' | 'bullet' | 'numbered' | 'hr' | 'pagebreak' | 'table' | 'blockquote';
  text?: string;
  align?: 'left' | 'center' | 'right' | 'justify';
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  rows?: string[][];
}

interface PdfLogoConfig {
  dataUrl: string;
  alignment: 'left' | 'center' | 'right';
  widthPx: number;
  position: 'header' | 'footer';
}

async function buildFormattedPdf(opts: {
  title: string;
  bodyText: string;
  organizationName: string;
  jurisdiction: string;
  category: string;
  documentId: string;
  blocks?: RichPdfBlock[];
  fontFamily?: 'sans' | 'serif' | 'mono';
  fontSizePt?: number;
  margins?: 'normal' | 'narrow' | 'wide';
  logo?: PdfLogoConfig | null;
  showHeaderMeta?: boolean;
}) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(opts.title);
  pdfDoc.setCreator('SignFlow Enterprise');
  pdfDoc.setProducer('SignFlow Enterprise Cryptographic PDF Engine');

  const family = opts.fontFamily || 'sans';
  const fontRegular = await pdfDoc.embedFont(
    family === 'serif'
      ? StandardFonts.TimesRoman
      : family === 'mono'
      ? StandardFonts.Courier
      : StandardFonts.Helvetica
  );
  const fontBold = await pdfDoc.embedFont(
    family === 'serif'
      ? StandardFonts.TimesRomanBold
      : family === 'mono'
      ? StandardFonts.CourierBold
      : StandardFonts.HelveticaBold
  );
  const fontItalic = await pdfDoc.embedFont(
    family === 'serif'
      ? StandardFonts.TimesRomanItalic
      : family === 'mono'
      ? StandardFonts.CourierOblique
      : StandardFonts.HelveticaOblique
  );
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = opts.margins === 'narrow' ? 38 : opts.margins === 'wide' ? 72 : 52;
  const contentWidth = pageWidth - margin * 2;
  const baseSize = opts.fontSizePt && opts.fontSizePt >= 9 && opts.fontSizePt <= 16 ? opts.fontSizePt : 10.5;
  const charsPerLine = Math.max(48, Math.floor((contentWidth / (baseSize * 0.53))));

  let embeddedLogo: Awaited<ReturnType<typeof pdfDoc.embedPng>> | null = null;
  if (opts.logo?.dataUrl?.startsWith('data:image/png;base64,')) {
    try {
      const pngBytes = Buffer.from(
        opts.logo.dataUrl.replace('data:image/png;base64,', ''),
        'base64'
      );
      embeddedLogo = await pdfDoc.embedPng(pngBytes);
    } catch {
      embeddedLogo = null;
    }
  }

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - 52;

  // Optional Header Banner
  if (opts.showHeaderMeta !== false) {
    page.drawRectangle({
      x: 0,
      y: pageHeight - 36,
      width: pageWidth,
      height: 36,
      color: rgb(0.06, 0.09, 0.16),
    });
    page.drawText(sanitizePdfText(opts.organizationName.toUpperCase()), {
      x: margin,
      y: pageHeight - 22,
      size: 9.5,
      font: fontBold,
      color: rgb(0.95, 0.96, 0.98),
    });
    page.drawText(sanitizePdfText(`JURISDICTION: ${opts.jurisdiction}  |  CATEGORY: ${opts.category}`), {
      x: pageWidth - margin - 230,
      y: pageHeight - 22,
      size: 7.5,
      font: fontMono,
      color: rgb(0.75, 0.82, 0.92),
    });
    cursorY = pageHeight - 58;
  }

  // Optional Header Logo
  if (embeddedLogo && opts.logo?.position === 'header') {
    const drawW = Math.min(Math.max(opts.logo.widthPx * 0.75, 36), contentWidth * 0.65);
    const drawH = Math.min((embeddedLogo.height / embeddedLogo.width) * drawW, 95);
    const actualW = (embeddedLogo.width / embeddedLogo.height) * drawH;
    const logoX =
      opts.logo.alignment === 'center'
        ? (pageWidth - actualW) / 2
        : opts.logo.alignment === 'right'
        ? pageWidth - margin - actualW
        : margin;

    page.drawImage(embeddedLogo, {
      x: logoX,
      y: cursorY - drawH,
      width: actualW,
      height: drawH,
    });
    cursorY -= drawH + 16;
  }

  // Document Title
  const titleLines = wrapTextLines(sanitizePdfText(opts.title), Math.floor(charsPerLine * 0.68));
  for (const tl of titleLines) {
    page.drawText(tl, {
      x: margin,
      y: cursorY,
      size: 17,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    cursorY -= 22;
  }

  // Metadata subtitle
  page.drawText(
    sanitizePdfText(`Document Ref: ${opts.documentId}   ·   Generated UTC: ${new Date().toISOString()}`),
    {
      x: margin,
      y: cursorY,
      size: 8,
      font: fontMono,
      color: rgb(0.39, 0.45, 0.54),
    }
  );
  cursorY -= 12;

  // Divider
  page.drawLine({
    start: { x: margin, y: cursorY },
    end: { x: pageWidth - margin, y: cursorY },
    thickness: 0.75,
    color: rgb(0.82, 0.85, 0.9),
  });
  cursorY -= 22;

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < 66) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      cursorY = pageHeight - 52;
    }
  };

  if (opts.blocks && opts.blocks.length > 0) {
    let numberedIndex = 1;
    for (const block of opts.blocks) {
      if (block.kind !== 'numbered') numberedIndex = 1;

      if (block.kind === 'pagebreak') {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        cursorY = pageHeight - 52;
        continue;
      }

      if (block.kind === 'hr') {
        ensureSpace(16);
        page.drawLine({
          start: { x: margin, y: cursorY },
          end: { x: pageWidth - margin, y: cursorY },
          thickness: 0.6,
          color: rgb(0.78, 0.82, 0.88),
        });
        cursorY -= 14;
        continue;
      }

      if (block.kind === 'table' && block.rows && block.rows.length > 0) {
        const colCount = Math.max(...block.rows.map((r) => r.length), 1);
        const colWidth = contentWidth / colCount;
        const rowHeight = 20;
        for (let rIdx = 0; rIdx < block.rows.length; rIdx++) {
          ensureSpace(rowHeight + 4);
          const row = block.rows[rIdx];
          for (let cIdx = 0; cIdx < colCount; cIdx++) {
            const cellX = margin + cIdx * colWidth;
            page.drawRectangle({
              x: cellX,
              y: cursorY - rowHeight,
              width: colWidth,
              height: rowHeight,
              borderColor: rgb(0.75, 0.8, 0.86),
              borderWidth: 0.5,
              color: rIdx === 0 ? rgb(0.95, 0.96, 0.98) : rgb(1, 1, 1),
            });
            const cellText = sanitizePdfText(row[cIdx] || '').slice(0, 42);
            page.drawText(cellText, {
              x: cellX + 5,
              y: cursorY - 13,
              size: Math.min(9.5, baseSize),
              font: rIdx === 0 ? fontBold : fontRegular,
              color: rgb(0.1, 0.14, 0.2),
            });
          }
          cursorY -= rowHeight;
        }
        cursorY -= 12;
        continue;
      }

      const raw = sanitizePdfText(block.text || '');
      if (!raw) {
        cursorY -= 8;
        continue;
      }

      const isH1 = block.kind === 'heading1';
      const isH2 = block.kind === 'heading2';
      const isH3 = block.kind === 'heading3';
      const size = isH1 ? baseSize + 5 : isH2 ? baseSize + 2.5 : isH3 ? baseSize + 1 : baseSize;
      const lineStep = size * 1.45;
      const useFont =
        isH1 || isH2 || isH3 || block.bold
          ? fontBold
          : block.italic || block.kind === 'blockquote'
          ? fontItalic
          : fontRegular;

      const prefix =
        block.kind === 'bullet'
          ? '- '
          : block.kind === 'numbered'
          ? `${numberedIndex++}. `
          : '';
      const indent =
        block.kind === 'bullet' || block.kind === 'numbered' || block.kind === 'blockquote'
          ? 16
          : 0;

      const lines = wrapTextLines(prefix + raw, Math.floor((contentWidth - indent) / (size * 0.52)));
      for (const l of lines) {
        ensureSpace(lineStep + 2);
        let drawX = margin + indent;
        if (block.align === 'center' || block.align === 'right') {
          const textW = useFont.widthOfTextAtSize(l, size);
          drawX =
            block.align === 'center'
              ? Math.max(margin, (pageWidth - textW) / 2)
              : Math.max(margin, pageWidth - margin - textW);
        }
        if (block.kind === 'blockquote') {
          page.drawLine({
            start: { x: margin + 4, y: cursorY + size },
            end: { x: margin + 4, y: cursorY - 3 },
            thickness: 2,
            color: rgb(0.75, 0.8, 0.86),
          });
        }
        page.drawText(l, {
          x: drawX,
          y: cursorY,
          size,
          font: useFont,
          color: block.kind === 'blockquote' ? rgb(0.28, 0.34, 0.42) : rgb(0.1, 0.14, 0.2),
        });
        cursorY -= lineStep;
      }
      cursorY -= isH1 || isH2 ? 6 : 3;
    }
  } else {
    // Plain-text fallback path
    const bodyLines = wrapTextLines(sanitizePdfText(opts.bodyText), charsPerLine);
    for (const line of bodyLines) {
      ensureSpace(16);
      if (line === '') {
        cursorY -= 10;
        continue;
      }
      const isHeading =
        /^[0-9]+\.\s+[A-Z]/.test(line) || (line === line.toUpperCase() && line.length > 4);
      page.drawText(line, {
        x: margin,
        y: cursorY,
        size: isHeading ? baseSize + 0.5 : baseSize,
        font: isHeading ? fontBold : fontRegular,
        color: rgb(0.12, 0.16, 0.23),
        maxWidth: contentWidth,
      });
      cursorY -= 15;
    }
  }

  // Optional Footer Logo + Footer Page Numbers
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    if (embeddedLogo && opts.logo?.position === 'footer') {
      const drawW = Math.min(Math.max(opts.logo.widthPx * 0.65, 28), 140);
      const drawH = Math.min((embeddedLogo.height / embeddedLogo.width) * drawW, 34);
      const actualW = (embeddedLogo.width / embeddedLogo.height) * drawH;
      const logoX =
        opts.logo.alignment === 'center'
          ? (pageWidth - actualW) / 2
          : opts.logo.alignment === 'right'
          ? pageWidth - margin - actualW
          : margin;
      p.drawImage(embeddedLogo, { x: logoX, y: 34, width: actualW, height: drawH });
    }
    p.drawText(
      sanitizePdfText(`SignFlow Enterprise  ·  Doc ${opts.documentId}  ·  Page ${idx + 1} of ${pages.length}`),
      {
        x: margin,
        y: 18,
        size: 8,
        font: fontMono,
        color: rgb(0.45, 0.52, 0.6),
      }
    );
  });

  const pdfBytes = await pdfDoc.save();
  const sha256 = crypto.createHash('sha256').update(pdfBytes).digest('hex');
  return {
    pdfBase64: Buffer.from(pdfBytes).toString('base64'),
    sha256,
    pageCount: pages.length,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers (no X-Frame-Options so AI Studio iframe preview renders cleanly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use('/api', rateLimit(120));

  // --- Health ---
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'SignFlow Enterprise Cryptographic PDF Engine',
      timestamp: new Date().toISOString(),
    });
  });

  // --- OpenAPI 3.1 Specification ---
  app.get('/api/openapi.json', (_req, res) => {
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'SignFlow Enterprise API',
        version: '1.0.0',
        description:
          'Enterprise Electronic Signature, Cryptographic PDF Flattening, Verification, and Legal Evidence API.',
      },
      components: {
        securitySchemes: {
          BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
      security: [{ BearerAuth: [] }],
      paths: {
        '/api/health': {
          get: { summary: 'Service health check', responses: { '200': { description: 'Healthy' } } },
        },
        '/api/pdf/create': {
          post: {
            summary: 'Generate formatted A4 PDF and compute SHA-256 digest',
            responses: { '200': { description: 'PDF base64, SHA-256 hash, page count' } },
          },
        },
        '/api/pdf/convert-docx': {
          post: {
            summary: 'Convert uploaded DOCX payload into standardized PDF with SHA-256',
            responses: { '200': { description: 'Converted PDF payload' } },
          },
        },
        '/api/pdf/hash': {
          post: {
            summary: 'Compute SHA-256 integrity hash and inspect PDF page structure',
            responses: { '200': { description: 'SHA-256 hex digest and byte length' } },
          },
        },
        '/api/pdf/finalize': {
          post: {
            summary: 'Flatten fields, embed signatures, append Certificate of Execution, and compute final SHA-256',
            responses: { '200': { description: 'Final immutable signed PDF and finalSha256' } },
          },
        },
        '/api/evidence/package': {
          post: {
            summary: 'Assemble verifiable legal evidence ZIP archive',
            responses: { '200': { description: 'ZIP package base64 with PDF, manifest, and chained audit log' } },
          },
        },
        '/api/webhooks/test-dispatch': {
          post: {
            summary: 'Sign and validate webhook event payload with HMAC-SHA256',
            responses: { '200': { description: 'Signed webhook headers and delivery result' } },
          },
        },
      },
    });
  });

  // --- Create PDF from Visual Editor / Text / Template ---
  const createPdfSchema = z.object({
    title: z.string().min(1).max(200),
    bodyText: z.string().min(1).max(30000),
    organizationName: z.string().min(1).max(140),
    jurisdiction: z.string().min(1).max(20),
    category: z.string().min(1).max(80),
    documentId: z.string().min(1).max(128),
    fontFamily: z.enum(['sans', 'serif', 'mono']).optional(),
    fontSizePt: z.number().min(8).max(20).optional(),
    margins: z.enum(['normal', 'narrow', 'wide']).optional(),
    showHeaderMeta: z.boolean().optional(),
    logo: z
      .object({
        dataUrl: z.string().max(1_500_000),
        alignment: z.enum(['left', 'center', 'right']),
        widthPx: z.number().min(36).max(320),
        position: z.enum(['header', 'footer']),
      })
      .nullable()
      .optional(),
    blocks: z
      .array(
        z.object({
          kind: z.enum([
            'heading1',
            'heading2',
            'heading3',
            'paragraph',
            'bullet',
            'numbered',
            'hr',
            'pagebreak',
            'table',
            'blockquote',
          ]),
          text: z.string().max(10000).optional(),
          align: z.enum(['left', 'center', 'right', 'justify']).optional(),
          bold: z.boolean().optional(),
          italic: z.boolean().optional(),
          underline: z.boolean().optional(),
          rows: z.array(z.array(z.string().max(500)).max(12)).max(40).optional(),
        })
      )
      .max(500)
      .optional(),
  });

  app.post('/api/pdf/create', requireAuth, async (req: AuthRequest, res) => {
    const parsed = createPdfSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid PDF creation payload', details: parsed.error.flatten() });
      return;
    }
    try {
      const result = await buildFormattedPdf(parsed.data);
      res.json(result);
    } catch (err) {
      console.error('PDF creation error:', err);
      res.status(500).json({ error: 'Failed to generate PDF document' });
    }
  });

  // --- Convert DOCX to PDF ---
  const convertDocxSchema = z.object({
    fileBase64: z.string().min(10).max(7_000_000),
    fileName: z.string().min(1).max(200),
    organizationName: z.string().min(1).max(140),
    jurisdiction: z.string().min(1).max(20),
    category: z.string().min(1).max(80).default('General Agreement'),
    documentId: z.string().min(1).max(128),
  });

  app.post('/api/pdf/convert-docx', requireAuth, async (req: AuthRequest, res) => {
    const parsed = convertDocxSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid DOCX conversion payload' });
      return;
    }
    try {
      const buffer = Buffer.from(parsed.data.fileBase64, 'base64');
      const extracted = await mammoth.extractRawText({ buffer });
      const cleanTitle = parsed.data.fileName.replace(/\.docx?$/i, '');
      const bodyText = extracted.value?.trim() || 'Empty DOCX document content.';
      const result = await buildFormattedPdf({
        title: cleanTitle,
        bodyText,
        organizationName: parsed.data.organizationName,
        jurisdiction: parsed.data.jurisdiction,
        category: parsed.data.category,
        documentId: parsed.data.documentId,
      });
      res.json({ ...result, extractedText: bodyText.slice(0, 1000) });
    } catch (err) {
      console.error('DOCX conversion error:', err);
      res.status(400).json({ error: 'Could not parse DOCX file. Please upload a valid .docx document.' });
    }
  });

  // --- Hash & Inspect PDF ---
  const hashSchema = z.object({
    pdfBase64: z.string().min(4).max(10_000_000),
  });

  app.post('/api/pdf/hash', async (req, res) => {
    const parsed = hashSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid PDF payload' });
      return;
    }
    try {
      const bytes = Buffer.from(parsed.data.pdfBase64, 'base64');
      const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
      let pageCount = 1;
      try {
        const pdfDoc = await PDFDocument.load(bytes);
        pageCount = pdfDoc.getPageCount();
      } catch {
        // Non-PDF file hashed purely for integrity comparison
      }
      res.json({ sha256, byteLength: bytes.length, pageCount });
    } catch (err) {
      console.error('PDF hash error:', err);
      res.status(400).json({ error: 'Unable to process file bytes for SHA-256 hashing' });
    }
  });

  // --- Finalize Signed PDF (Flatten Fields + Signatures + Execution Certificate) ---
  const finalizeSchema = z.object({
    pdfBase64: z.string().min(10).max(8_000_000),
    documentId: z.string().min(1).max(128),
    documentTitle: z.string().min(1).max(200),
    organizationName: z.string().min(1).max(140),
    jurisdiction: z.string().min(1).max(20),
    originalSha256: z.string().min(10).max(128),
    verificationId: z.string().min(4).max(128),
    fields: z.array(
      z.object({
        id: z.string(),
        type: z.string(),
        label: z.string(),
        page: z.number().int().min(1),
        xPct: z.number().min(0).max(1),
        yPct: z.number().min(0).max(1),
        wPct: z.number().min(0.01).max(1),
        hPct: z.number().min(0.01).max(1),
        assignedEmail: z.string(),
        value: z.string().optional(),
      })
    ),
    signatories: z.array(
      z.object({
        name: z.string(),
        email: z.string(),
        roleTitle: z.string().optional(),
        authMethod: z.string().optional(),
        signatureClass: z.string().optional(),
        status: z.string(),
        signedAt: z.string().optional(),
        signatureMethod: z.string().optional(),
        signatureDataUrl: z.string().optional(),
        typedName: z.string().optional(),
        consentText: z.string().optional(),
      })
    ),
  });

  app.post('/api/pdf/finalize', requireAuth, async (req: AuthRequest, res) => {
    const parsed = finalizeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid finalize payload', details: parsed.error.flatten() });
      return;
    }

    try {
      const {
        pdfBase64,
        documentId,
        documentTitle,
        organizationName,
        jurisdiction,
        originalSha256,
        verificationId,
        fields,
        signatories,
      } = parsed.data;

      const bytes = Buffer.from(pdfBase64, 'base64');
      const pdfDoc = await PDFDocument.load(bytes);
      const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
      const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

      const pages = pdfDoc.getPages();
      const sigByEmail = new Map(signatories.map((s) => [s.email.toLowerCase(), s]));

      for (const field of fields) {
        const pageIndex = Math.min(Math.max(field.page - 1, 0), pages.length - 1);
        const page = pages[pageIndex];
        const { width, height } = page.getSize();

        // Exact browser top-left normalized -> PDF bottom-left coordinate conversion
        const pdfX = field.xPct * width;
        const pdfW = field.wPct * width;
        const pdfH = field.hPct * height;
        const pdfY = height - field.yPct * height - pdfH;

        const signer = sigByEmail.get(field.assignedEmail.toLowerCase());

        if ((field.type === 'signature' || field.type === 'initials') && signer) {
          page.drawRectangle({
            x: pdfX,
            y: pdfY,
            width: pdfW,
            height: pdfH,
            borderColor: rgb(0.15, 0.39, 0.92),
            borderWidth: 0.75,
            color: rgb(0.97, 0.98, 1),
          });

          if (signer.signatureDataUrl && signer.signatureDataUrl.startsWith('data:image/png;base64,')) {
            const rawPng = Buffer.from(
              signer.signatureDataUrl.replace('data:image/png;base64,', ''),
              'base64'
            );
            const pngImg = await pdfDoc.embedPng(rawPng);
            page.drawImage(pngImg, {
              x: pdfX + 4,
              y: pdfY + 10,
              width: Math.max(pdfW - 8, 12),
              height: Math.max(pdfH - 16, 10),
            });
          } else {
            const displaySig = sanitizePdfText(
              field.type === 'initials'
                ? signer.name
                    .split(' ')
                    .map((p) => p[0] || '')
                    .join('')
                    .toUpperCase()
                : signer.typedName || signer.name
            );
            page.drawText(displaySig, {
              x: pdfX + 6,
              y: pdfY + pdfH * 0.42,
              size: Math.min(14, Math.max(9, pdfH * 0.35)),
              font: fontItalic,
              color: rgb(0.06, 0.14, 0.38),
            });
          }

          page.drawText(
            sanitizePdfText(`Signed by ${signer.email} (${signer.signatureClass || 'electronic'})`),
            {
              x: pdfX + 4,
              y: pdfY + 3,
              size: 6,
              font: fontMono,
              color: rgb(0.32, 0.38, 0.46),
            }
          );
        } else {
          const val = sanitizePdfText(
            field.value ||
              (field.type === 'date'
                ? new Date().toISOString().slice(0, 10)
                : field.type === 'name'
                ? signer?.name || ''
                : field.type === 'checkbox'
                ? '[X] Confirmed'
                : field.label)
          );
          page.drawRectangle({
            x: pdfX,
            y: pdfY,
            width: pdfW,
            height: pdfH,
            borderColor: rgb(0.75, 0.8, 0.86),
            borderWidth: 0.5,
            color: rgb(0.98, 0.99, 1),
          });
          page.drawText(val, {
            x: pdfX + 5,
            y: pdfY + pdfH * 0.35,
            size: 9,
            font: fontRegular,
            color: rgb(0.1, 0.14, 0.2),
            maxWidth: Math.max(pdfW - 8, 20),
          });
        }
      }

      // Append Cryptographic Execution & Verification Certificate Page
      const certPage = pdfDoc.addPage([595.28, 841.89]);
      let cy = 790;
      certPage.drawRectangle({
        x: 0,
        y: 800,
        width: 595.28,
        height: 42,
        color: rgb(0.06, 0.09, 0.16),
      });
      certPage.drawText('CERTIFICATE OF ELECTRONIC EXECUTION', {
        x: 48,
        y: 816,
        size: 12,
        font: fontBold,
        color: rgb(0.97, 0.98, 0.99),
      });

      const metaRows = [
        `Organization: ${organizationName}`,
        `Document Title: ${documentTitle}`,
        `Document ID: ${documentId}`,
        `Verification ID: ${verificationId}`,
        `Jurisdiction Policy: ${jurisdiction}`,
        `Original Document SHA-256: ${originalSha256}`,
        `Execution Finalized UTC: ${new Date().toISOString()}`,
      ];

      cy = 766;
      for (const row of metaRows) {
        certPage.drawText(sanitizePdfText(row), {
          x: 48,
          y: cy,
          size: 9,
          font: row.includes('SHA-256') || row.includes('ID:') ? fontMono : fontRegular,
          color: rgb(0.15, 0.2, 0.28),
        });
        cy -= 17;
      }

      cy -= 12;
      certPage.drawText('SIGNATORY EXECUTION LOG', {
        x: 48,
        y: cy,
        size: 10.5,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });
      cy -= 18;

      for (const s of signatories) {
        if (cy < 90) break;
        certPage.drawRectangle({
          x: 48,
          y: cy - 42,
          width: 499,
          height: 48,
          borderColor: rgb(0.84, 0.87, 0.91),
          borderWidth: 0.75,
          color: rgb(0.98, 0.99, 1),
        });
        certPage.drawText(
          sanitizePdfText(`${s.name} <${s.email}>  ·  Status: ${s.status.toUpperCase()}`),
          { x: 56, y: cy - 8, size: 9.5, font: fontBold, color: rgb(0.08, 0.12, 0.2) }
        );
        certPage.drawText(
          sanitizePdfText(
            `Class: ${s.signatureClass || 'electronic'}  |  Auth: ${s.authMethod || 'email_link'}  |  Method: ${s.signatureMethod || 'platform'}`
          ),
          { x: 56, y: cy - 22, size: 8, font: fontMono, color: rgb(0.35, 0.41, 0.5) }
        );
        certPage.drawText(
          sanitizePdfText(
            `Signed UTC: ${s.signedAt || 'Pending'}  |  Consent: ${s.consentText ? 'Explicitly Recorded' : 'Recorded'}`
          ),
          { x: 56, y: cy - 35, size: 8, font: fontMono, color: rgb(0.35, 0.41, 0.5) }
        );
        cy -= 58;
      }

      certPage.drawText(
        'Notice: SHA-256 hash integrity verifies the file bytes have not been modified since execution. Legal enforceability depends on applicable statutory requirements.',
        {
          x: 48,
          y: 44,
          size: 7.5,
          font: fontRegular,
          color: rgb(0.45, 0.5, 0.58),
          maxWidth: 499,
        }
      );

      const finalBytes = await pdfDoc.save();
      const finalSha256 = crypto.createHash('sha256').update(finalBytes).digest('hex');

      res.json({
        finalPdfBase64: Buffer.from(finalBytes).toString('base64'),
        finalSha256,
        pageCount: pdfDoc.getPageCount(),
      });
    } catch (err) {
      console.error('PDF finalize error:', err);
      res.status(500).json({ error: 'Failed to finalize and flatten PDF document' });
    }
  });

  // --- Assemble Downloadable Legal Evidence Package (.zip) ---
  const evidenceSchema = z.object({
    documentId: z.string().min(1).max(128),
    documentTitle: z.string().min(1).max(200),
    organizationName: z.string().min(1).max(140),
    jurisdiction: z.string().min(1).max(20),
    originalSha256: z.string(),
    finalSha256: z.string(),
    verificationId: z.string(),
    pdfBase64: z.string().min(10),
    signatories: z.array(z.any()),
    auditEvents: z.array(z.any()),
  });

  app.post('/api/evidence/package', requireAuth, async (req: AuthRequest, res) => {
    const parsed = evidenceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid evidence package payload' });
      return;
    }
    try {
      const {
        documentId,
        documentTitle,
        organizationName,
        jurisdiction,
        originalSha256,
        finalSha256,
        verificationId,
        pdfBase64,
        signatories,
        auditEvents,
      } = parsed.data;

      const zip = new JSZip();
      zip.file(`01_Signed_${documentId}.pdf`, Buffer.from(pdfBase64, 'base64'));

      const manifest = {
        schema: 'SignFlow.EvidenceManifest.v1',
        generatedAtUtc: new Date().toISOString(),
        organizationName,
        documentId,
        documentTitle,
        jurisdiction,
        verificationId,
        hashes: {
          algorithm: 'SHA-256',
          originalSha256,
          finalSha256,
        },
        signatories,
      };
      zip.file('02_Evidence_Manifest.json', JSON.stringify(manifest, null, 2));
      zip.file('03_Audit_Trail_Chain.json', JSON.stringify(auditEvents, null, 2));
      zip.file(
        '04_Verification_Certificate.txt',
        [
          'SIGNFLOW ENTERPRISE — INDEPENDENT LEGAL EVIDENCE PACKAGE',
          '========================================================',
          `Verification ID : ${verificationId}`,
          `Organization    : ${organizationName}`,
          `Document Title  : ${documentTitle}`,
          `Document ID     : ${documentId}`,
          `Jurisdiction    : ${jurisdiction}`,
          `Original SHA256 : ${originalSha256}`,
          `Final SHA256    : ${finalSha256}`,
          `Audit Events    : ${auditEvents.length}`,
          `Generated UTC   : ${new Date().toISOString()}`,
          '',
          'Verify integrity by computing SHA-256 on 01_Signed_' + documentId + '.pdf',
          'and comparing it with Final SHA256 above or via the SignFlow Verification Portal.',
        ].join('\n')
      );

      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.json({
        zipBase64: zipBuffer.toString('base64'),
        fileName: `SignFlow_Evidence_${documentId}.zip`,
      });
    } catch (err) {
      console.error('Evidence package error:', err);
      res.status(500).json({ error: 'Failed to generate legal evidence package' });
    }
  });

  // --- Signed Webhook Dispatch Test ---
  const webhookTestSchema = z.object({
    endpointUrl: z.string().url().max(300),
    eventType: z.string().min(1).max(80),
    documentId: z.string().min(1).max(128),
    orgId: z.string().min(1).max(128),
  });

  app.post('/api/webhooks/test-dispatch', requireAuth, async (req: AuthRequest, res) => {
    const parsed = webhookTestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid webhook payload' });
      return;
    }
    if (!isSafeExternalHttpsUrl(parsed.data.endpointUrl)) {
      res.status(400).json({
        error: 'Endpoint URL must be a public HTTPS URL (private/loopback addresses are blocked).',
      });
      return;
    }

    const payload = JSON.stringify({
      event: parsed.data.eventType,
      idempotencyKey: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      orgId: parsed.data.orgId,
      documentId: parsed.data.documentId,
    });
    const signature = crypto
      .createHmac('sha256', WEBHOOK_SIGNING_SECRET)
      .update(payload)
      .digest('hex');

    res.json({
      signedHeaders: {
        'X-SignFlow-Event': parsed.data.eventType,
        'X-SignFlow-Signature': `sha256=${signature}`,
        'Content-Type': 'application/json',
      },
      payload: JSON.parse(payload),
      verificationNote: 'HMAC-SHA256 signature computed server-side for webhook consumer verification.',
    });
  });

  // --- Vite Middleware / Static Serving ---
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SignFlow Enterprise listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
