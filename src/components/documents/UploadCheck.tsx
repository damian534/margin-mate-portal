import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { clientNote, type Asked, type ClientNote, type FileChecks } from '../../../supabase/functions/_shared/documentChecks';
import { scanFile } from '@/lib/documentScan';

type Ready = { file: File; checks: FileChecks | null };
type Answer = { again: File } | 'anyway' | 'close';
/**
 * Looks at a file before a client sends it. Says something only when it is clear, always with “Submit anyway”, and hands back
 * the file to send with what was noticed for the broker. Null: they closed it, so nothing is sent.
 */
export function useUploadCheck() {
  const [asking, setAsking] = useState<{ note: ClientNote; answer: (answer: Answer) => void } | null>(null); const shown = useRef<ClientNote | null>(null); if (asking) shown.current = asking.note; const input = useRef<HTMLInputElement>(null);
  const review = async (file: File, asked: Asked & { multiple?: boolean }): Promise<Ready | null> => {
    for (let current = file; ;) {
      const checks = await scanFile(current, asked); const note = clientNote(asked, checks); if (!note) return { file: current, checks };
      const answer = await new Promise<Answer>(resolve => setAsking({ note, answer: resolve })); setAsking(null);
      if (answer === 'close') return null; if (answer === 'anyway') return { file: current, checks }; current = answer.again;
    }
  };
  const dialog = <Dialog open={!!asking} onOpenChange={open => { if (!open) asking?.answer('close'); }}><DialogContent className="ff-paper max-w-[calc(100vw-2rem)] rounded-xl sm:max-w-sm" data-testid="upload-check">
    <DialogHeader className="text-left"><DialogTitle>{shown.current?.title}</DialogTitle><DialogDescription className="text-[15px] leading-6">{shown.current?.body}</DialogDescription></DialogHeader>
    <input ref={input} type="file" className="hidden" aria-label="Choose another file" onChange={event => { const again = event.target.files?.[0]; event.target.value = ''; if (again) asking?.answer({ again }); }} />
    <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0"><Button className="h-12 w-full text-base" onClick={() => input.current?.click()}>Try again</Button><Button variant="ghost" className="h-12 w-full text-base" onClick={() => asking?.answer('anyway')}>Submit anyway</Button></DialogFooter>
  </DialogContent></Dialog>;
  return { review, dialog };
}
