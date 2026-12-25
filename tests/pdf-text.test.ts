import { describe, expect, it } from 'vitest';
import { joinPageTexts, extractTextFromPdf } from '../src/core/pdf-text';

function buildMinimalPdf(lines: string[]): Uint8Array {
  const content = lines.map((line, i) => `BT /F1 12 Tf 72 ${720 - i * 16} Td (${line}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((obj, idx) => {
    offsets.push(pdf.length);
    pdf += `${idx + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

describe('joinPageTexts', () => {
  it('joins pages and collapses blank lines', () => {
    expect(joinPageTexts(['Alex Chen\nEngineer', 'Skills: TypeScript'])).toBe(
      'Alex Chen\nEngineer\n\nSkills: TypeScript',
    );
  });

  it('skips empty pages', () => {
    expect(joinPageTexts(['', '  ', 'Only page'])).toBe('Only page');
  });
});

describe('extractTextFromPdf', () => {
  it('extracts text from a real PDF file', async () => {
    const pdf = buildMinimalPdf(['Alex Chen', 'Software Engineer']);
    const text = await extractTextFromPdf(pdf.buffer as ArrayBuffer);
    expect(text).toContain('Alex Chen');
    expect(text).toContain('Software Engineer');
  });

  it('returns an empty string for a PDF with no text layer', async () => {
    const pdf = buildMinimalPdf([]);
    const text = await extractTextFromPdf(pdf.buffer as ArrayBuffer);
    expect(text.trim()).toBe('');
  });
});
