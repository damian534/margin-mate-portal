import { Link, Navigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Logo } from '@/components/Logo';
import { Button } from '@/components/ui/button';
import { landingFor } from '@/lib/staffAccess';

/** The homepage: a staff sign-in landing. Nothing here invites anyone to register. */
export default function Index() {
  const { user, role, loading, isPreviewMode, signOut } = useAuth();
  const landing = user && !loading ? landingFor(role) : null;
  if (landing) return <Navigate to={`${landing}${isPreviewMode ? '?preview=true' : ''}`} replace />;

  return (
    <div className="ff-paper min-h-screen flex flex-col">
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="ff-card w-full max-w-md p-8 sm:p-10 text-center space-y-5 shadow-[inset_0_-3px_0_hsl(var(--primary))]">
          <div className="flex justify-center"><Logo className="h-16" /></div>
          <p className="ff-eyebrow">Margin staff</p>
          <h1 className="text-4xl font-bold leading-tight">Margin <span className="text-primary">Connect</span></h1>
          <p className="text-sm text-muted-foreground">Making every connection count</p>
          {user && !loading ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Your account has not been given staff access yet. Please ask your Margin administrator.</p>
              <Button variant="outline" className="h-11 w-full" onClick={() => void signOut()}>Sign out</Button>
            </div>
          ) : (
            <Button asChild className="h-11 w-full"><Link to="/login">Sign In <ArrowRight className="w-4 h-4" /></Link></Button>
          )}
        </div>
      </main>
      <footer className="border-t border-border py-4 text-center text-xs text-muted-foreground">© {new Date().getFullYear()} Margin Finance</footer>
    </div>
  );
}
