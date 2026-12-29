import { supabase } from '@/integrations/supabase/client';

/** Opens (or downloads) a client's file through a one-minute private link, made with the signed-in person's own access. */
export async function openClientFile(file: { file_name: string; file_path?: string | null }, options: { download?: boolean; sample?: boolean } = {}): Promise<boolean> {
  const go = (href: string) => {
    if (!options.download) { window.open(href, '_blank', 'noopener,noreferrer'); return; }
    const a = document.createElement('a'); a.href = href; a.download = file.file_name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  };
  // Sample mode holds no client files: a file picked on this screen opens as itself, a made-up one as a labelled page.
  if (options.sample) { go(file.file_path?.startsWith('blob:') ? file.file_path : URL.createObjectURL(new Blob([`Sample document — ${file.file_name}\nMade up for testing. No client file is behind this.`], { type: 'text/plain;charset=utf-8' }))); return true; }
  if (!file.file_path) return false;
  const { data, error } = await supabase.storage.from('client-documents').createSignedUrl(file.file_path, 60, options.download ? { download: file.file_name } : undefined);
  if (error || !data?.signedUrl) return false;
  go(data.signedUrl);
  return true;
}
