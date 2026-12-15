import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { STAFF_ONLY_BODY, STAFF_ONLY_TITLE } from '@/lib/staffAccess';

/** Shown to a partner-only account: no CRM screen, and the session is ended. */
export default function StaffOnly() {
  const { user, signOut } = useAuth();
  useEffect(() => { if (user) void signOut(); }, [user, signOut]);

  return (
    <div className="ff-paper min-h-screen flex items-center justify-center p-4">
      <div className="ff-card w-full max-w-md p-8 text-center space-y-4" data-testid="staff-only">
        <div className="flex justify-center"><Logo className="h-14" /></div>
        <p className="ff-eyebrow">Margin Connect</p>
        <h1 className="text-2xl font-bold leading-tight">{STAFF_ONLY_TITLE}</h1>
        <p className="text-sm text-muted-foreground">{STAFF_ONLY_BODY}</p>
        <Button asChild variant="outline" className="h-11"><Link to="/login">Staff sign in</Link></Button>
      </div>
    </div>
  );
}
