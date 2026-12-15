import { useState, useEffect } from 'react';
import { useNavigate, Link, Navigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Logo } from '@/components/Logo';
import { toast } from 'sonner';
import { Loader2, Wand2, Eye, EyeOff } from 'lucide-react';
import { isStaffInvite } from '@/lib/staffAccess';

function generatePassword(length = 14) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;
  // Guarantee at least one of each category
  const pick = (s: string) => s[Math.floor(Math.random() * s.length)];
  const required = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  const rest = Array.from({ length: length - 4 }, () => pick(all));
  return [...required, ...rest].sort(() => Math.random() - 0.5).join('');
}

const normalizeInviteCode = (code: string) => code.trim().toUpperCase();

/**
 * Staff invite sign-up only. The address works with a valid staff (or broker) invite code and nothing else:
 * no code, a partner code or an expired code all go to staff sign-in, so nobody can register as a partner.
 */
export default function Register() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [invite, setInvite] = useState<'checking' | 'staff' | 'refused'>('checking');
  const [prefilled, setPrefilled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const code = normalizeInviteCode(searchParams.get('code') || '');

  useEffect(() => {
    let cancelled = false;
    if (!code) { setInvite('refused'); return; }
    (async () => {
      const { data: preview, error: previewErr } = await (supabase.rpc as any)('get_invite_preview', { _code: code });
      let row = Array.isArray(preview) ? preview[0] : preview;
      if (previewErr || !row?.is_valid) {
        const { data } = await (supabase.rpc as any)('validate_invite_code', { _code: code });
        row = Array.isArray(data) ? data[0] : data;
      }
      if (cancelled) return;
      if (!isStaffInvite(row?.target_role, !!row?.is_valid)) { setInvite('refused'); return; }
      if (row.email) { setEmail(row.email); setFullName(row.full_name || ''); setPrefilled(true); }
      setInvite('staff');
    })();
    return () => { cancelled = true; };
  }, [code]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (invite !== 'staff') return;
    if (password.length < 6) { toast.error('Password must be at least 6 characters'); return; }
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.origin, data: { full_name: fullName, company_name: '', invite_code: code } },
    });
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    toast.success('Account created. You can now sign in.');
    navigate('/login');
  };

  if (invite === 'refused') return <Navigate to="/login" replace />;
  if (invite === 'checking') return <div className="ff-paper min-h-screen flex items-center justify-center text-muted-foreground">Checking your invite…</div>;

  return (
    <div className="ff-paper min-h-screen flex items-center justify-center p-4">
      <div className="ff-card w-full max-w-md p-8 space-y-6 animate-fade-in">
        <div className="text-center space-y-2">
          <div className="flex justify-center"><Logo className="h-14" /></div>
          <p className="ff-eyebrow">Staff invite</p>
          <h1 className="text-2xl font-bold leading-tight">{prefilled && fullName ? `Welcome, ${fullName.split(' ')[0]}` : 'Set up your staff account'}</h1>
          <p className="text-sm text-muted-foreground">{prefilled ? 'Set a password to finish.' : 'Enter your details and choose a password.'}</p>
        </div>
        <form onSubmit={handleRegister} className="space-y-4">
          {prefilled ? (
            <div className="rounded-lg border bg-muted/40 p-3 space-y-1 text-sm">
              <div><span className="text-muted-foreground">Name:</span> <span className="font-medium">{fullName}</span></div>
              <div><span className="text-muted-foreground">Email:</span> <span className="font-medium">{email}</span></div>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="fullName">Full Name *</Label>
                <Input id="fullName" className="h-11" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="John Smith" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email *</Label>
                <Input id="email" type="email" className="h-11" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@margin.com.au" required />
              </div>
            </>
          )}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password *</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-auto py-0.5 px-2 text-xs text-muted-foreground"
                  onClick={() => {
                    const pw = generatePassword();
                    setPassword(pw);
                    setShowPassword(true);
                  }}
                >
                  <Wand2 className="w-3 h-3 mr-1" />
                  Suggest
                </Button>
              </div>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 6 characters"
                  required
                  minLength={6}
                  className="pr-10"
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" className="w-full h-11" disabled={loading}>
              {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {prefilled ? 'Set password and continue' : 'Create staff account'}
            </Button>
        </form>
        <p className="text-center text-sm text-muted-foreground">
          Already have an account?{' '}
          <Link to="/login" className="text-primary hover:underline font-medium">Sign In</Link>
        </p>
      </div>
    </div>
  );
}
