import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
  /** Called with the newly created profile so callers can select it immediately. */
  onCreatedProfile?: (profile: { id: string; full_name: string | null; email: string | null }) => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function QuickAddPartnerDialog({ open, onOpenChange, onCreated, onCreatedProfile }: Props) {
  const { user, isPreviewMode } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => { setFullName(''); setEmail(''); setPhone(''); };

  const handleSave = async () => {
    const name = fullName.trim();
    const mail = email.trim().toLowerCase();
    if (!name || !mail) { toast.error('Name and email are required'); return; }
    if (!EMAIL_RE.test(mail)) { toast.error('Please enter a valid email address'); return; }
    if (isPreviewMode) { toast.success(`${name} added (preview)`); reset(); onOpenChange(false); return; }

    setSaving(true);
    try {
      const { data: existing } = await supabase.from('profiles').select('id').eq('email', mail).maybeSingle();
      if (existing) { toast.error('A referral source or user with this email already exists'); return; }

      const { data: profile, error } = await supabase.from('profiles').insert({
        user_id: null,
        email: mail,
        full_name: name,
        phone: phone.trim() || null,
        broker_id: user?.id || null,
        company_id: null,
        company_name: null,
      } as any).select('id').single();
      if (error || !profile) { console.error(error); toast.error('Could not add the referral source'); return; }

      toast.success(`${name} added as a referral source`);

      reset();
      onOpenChange(false);
      onCreated?.();
      onCreatedProfile?.({ id: profile.id, full_name: name, email: mail });
    } catch (e) {
      console.error(e);
      toast.error('Could not add the referral source');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add referral source</DialogTitle>
          <DialogDescription>A person who refers clients to Margin. Saved for source attribution only: no login and no email is sent.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Full name <span className="text-destructive">*</span></Label>
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Alex Briggs" />
          </div>
          <div className="space-y-1.5">
            <Label>Email <span className="text-destructive">*</span></Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="alex@example.com" />
          </div>
          <div className="space-y-1.5">
            <Label>Mobile</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0400 000 000" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
            Add referral source
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
