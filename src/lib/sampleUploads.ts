// Made-up files for the client test preview, drawn on this device, so the upload check can be seen without a real document.
export type SampleUpload = 'blurry' | 'clear' | 'old_payslip' | 'new_payslip';
export async function sampleUpload(kind: SampleUpload): Promise<File> {
  const day = new Date(Date.now() - (kind === 'old_payslip' ? 51 : 4) * 86_400_000).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
  const lines = kind.endsWith('payslip') ? ['SAMPLE PAYSLIP - made up', 'Sample Employer Pty Ltd', `Payment date: ${day}`, 'Gross 4,000.00   Tax 900.00', 'Net pay 3,100.00', 'Superannuation 480.00', 'Year to date 24,000.00'] : ['SAMPLE DOCUMENT - made up', 'Sample Person, 1 Sample Street', 'Reference 0000 0000', 'Nothing here is real.', 'For testing the upload check only.'];
  if (kind.endsWith('payslip')) { const { jsPDF } = await import('jspdf'); const pdf = new jsPDF(); lines.forEach((line, i) => pdf.text(line, 20, 30 + i * 12)); return new File([pdf.output('blob')], `sample-${kind.replace('_', '-')}.pdf`, { type: 'application/pdf' }); }
  const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 900; const pen = canvas.getContext('2d')!; pen.fillStyle = '#8a8378'; pen.fillRect(0, 0, 1200, 900); const page = document.createElement('canvas'); page.width = 1000; page.height = 700; const ink = page.getContext('2d')!; ink.fillStyle = '#fff'; ink.fillRect(0, 0, 1000, 700); ink.fillStyle = '#222'; ink.font = '36px sans-serif'; lines.forEach((line, i) => ink.fillText(line, 60, 110 + i * 90));
  pen.drawImage(page, 100, 100);
  // The whole picture is blurred by shrinking and stretching it, which every browser can do.
  if (kind === 'blurry') { const tiny = document.createElement('canvas'); tiny.width = 150; tiny.height = 112; const small = tiny.getContext('2d')!; small.imageSmoothingQuality = 'high'; small.drawImage(canvas, 0, 0, 150, 112); pen.drawImage(tiny, 0, 0, 1200, 900); }
  const blob = await new Promise<Blob>(done => canvas.toBlob(made => done(made!), 'image/jpeg', 0.9)); return new File([blob], `sample-${kind}.jpg`, { type: 'image/jpeg' });
}
