import { PDFDocument, StandardFonts, rgb } from 'https://esm.sh/pdf-lib@1.17.1';
import { factFindPack, sydneyDateTime } from '../_shared/factFindPack.ts';

// The built-in PDF fonts only hold Western characters; anything else is swapped so a name can never stop the pack being made.
const plain = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/·/g, '|').replace(/…/g, '...').replace(/✓/g, '').replace(/\s+/g, ' ').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?').trim();

/** Draws the answer pack as an A4 PDF and returns its bytes. */
export async function renderPack({ business, applicantName, dealName, role, sections }: { business: string; applicantName: string; dealName: string; role: string; sections: ReturnType<typeof factFindPack> }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(); const regular = await pdf.embedFont(StandardFonts.Helvetica); const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 50, LABEL = 150, VALUE_X = M + LABEL + 10, VALUE_W = W - M - VALUE_X;
  const grey = rgb(0.42, 0.42, 0.42), ink = rgb(0.1, 0.1, 0.1), red = rgb(0.84, 0.18, 0.15), line = rgb(0.88, 0.88, 0.88);
  let page = pdf.addPage([W, H]); let y = H - M;
  const need = (space: number) => { if (y - space < M + 24) { page = pdf.addPage([W, H]); y = H - M; } };
  const wrap = (text: string, font: typeof regular, size: number, width: number) => {
    const out: string[] = []; let current = '';
    for (const word of plain(text).split(' ')) {
      let piece = word;
      // A single very long word (an email, a link) is cut so it cannot run off the page.
      while (font.widthOfTextAtSize(piece, size) > width) { let cut = piece.length - 1; while (cut > 1 && font.widthOfTextAtSize(piece.slice(0, cut), size) > width) cut--; if (current) { out.push(current); current = ''; } out.push(piece.slice(0, cut)); piece = piece.slice(cut); }
      const next = current ? `${current} ${piece}` : piece;
      if (font.widthOfTextAtSize(next, size) > width && current) { out.push(current); current = piece; } else current = next;
    }
    if (current) out.push(current);
    return out.length ? out : ['-'];
  };
  page.drawText(plain(business), { x: M, y, size: 12, font: bold, color: red }); y -= 26;
  page.drawText('Client fact find', { x: M, y, size: 22, font: bold, color: ink }); y -= 22;
  for (const text of wrap(`${applicantName} | ${role}${dealName && dealName !== applicantName ? ` | Deal: ${dealName}` : ''}`, regular, 11, W - 2 * M)) { page.drawText(text, { x: M, y, size: 11, font: regular, color: grey }); y -= 15; }
  y -= 8;
  for (const section of sections) {
    need(60); y -= 10;
    page.drawText(plain(section.title), { x: M, y, size: 13, font: bold, color: ink }); y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.7, color: line }); y -= 16;
    for (const [label, value] of section.rows) {
      const labels = wrap(label, regular, 9.5, LABEL); const values = wrap(value, regular, 10.5, VALUE_W);
      const rows = Math.max(labels.length, values.length); need(rows * 14 + 6);
      labels.forEach((text, i) => page.drawText(text, { x: M, y: y - i * 14, size: 9.5, font: regular, color: grey }));
      values.forEach((text, i) => page.drawText(text, { x: VALUE_X, y: y - i * 14, size: 10.5, font: regular, color: ink }));
      y -= rows * 14 + 6;
    }
  }
  const pages = pdf.getPages(); const stamp = plain(`Generated ${sydneyDateTime(new Date().toISOString())}`);
  pages.forEach((p, i) => { p.drawText(stamp, { x: M, y: 28, size: 8, font: regular, color: grey }); const text = `Page ${i + 1} of ${pages.length}`; p.drawText(text, { x: W - M - regular.widthOfTextAtSize(text, 8), y: 28, size: 8, font: regular, color: grey }); });
  pdf.setTitle(plain(`Fact find - ${applicantName}`)); pdf.setAuthor(plain(business));
  return await pdf.save();
}
