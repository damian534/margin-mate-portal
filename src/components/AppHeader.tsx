import { Logo } from './Logo';
import { PreviewBanner } from './PreviewBanner';
import { GlobalClientSearch } from './GlobalClientSearch';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/hooks/useAuth';
import { useNavigate } from 'react-router-dom';

/** The top bar: brand, client search for staff, and Sign In when signed out. Signed-in navigation lives in the side menu. */
export function AppHeader({ compact = false }: { compact?: boolean }) {
  const { user, isPreviewMode, isBrokerOrAdmin } = useAuth();
  const navigate = useNavigate();

  return (
    <>
      <PreviewBanner />
      <header className={`border-b border-border bg-card ${compact ? 'py-2' : 'py-3'}`}>
        <div className="flex items-center gap-4 justify-between px-4 sm:px-6 lg:px-8">
          <Button variant="ghost" aria-label="Home" onClick={() => navigate(`/${isPreviewMode ? '?preview=true' : ''}`)} className="flex items-center gap-3 shrink-0 h-auto p-0 hover:bg-transparent">
            <Logo className={compact ? 'h-10' : 'h-12'} />
            <span className="ff-head hidden sm:inline text-base font-bold tracking-tight text-foreground">Margin <span className="text-primary">Connect</span></span>
          </Button>
          {user && isBrokerOrAdmin && (
            <div className="hidden md:block flex-1 max-w-md">
              <GlobalClientSearch />
            </div>
          )}
          <nav className="flex items-center gap-2">
            {!user && <Button size="sm" onClick={() => navigate('/login')}>Sign In</Button>}
          </nav>
        </div>
      </header>
    </>
  );
}
