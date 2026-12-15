import { useLocation, Link } from "react-router-dom";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="ff-paper flex min-h-screen items-center justify-center p-4">
      <div className="ff-card w-full max-w-md p-8 text-center space-y-3">
        <p className="ff-eyebrow">Margin Connect</p>
        <h1 className="text-4xl font-bold">404</h1>
        <p className="text-sm text-muted-foreground">That page does not exist.</p>
        <Button asChild variant="outline" className="h-11"><Link to="/">Back to sign in</Link></Button>
      </div>
    </div>
  );
};

export default NotFound;
