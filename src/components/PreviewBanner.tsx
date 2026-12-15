import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { Eye } from 'lucide-react';
import { getBrandPreview, onBrandPreviewChange } from '@/lib/brandPreview';

/**
 * Shown only in demo mode (?preview=true). Everything on screen is sample data —
 * no live client records are ever loaded.
 */
export function PreviewBanner() {
  const { isPreviewMode } = useAuth();
  const [brand, setBrand] = useState(getBrandPreview());

  useEffect(() => onBrandPreviewChange(() => setBrand(getBrandPreview())), []);

  if (!isPreviewMode) return null;

  return (
    <div className="bg-primary text-primary-foreground px-4 py-2 text-center text-sm flex items-center justify-center gap-3 flex-wrap">
      <Eye className="w-4 h-4" />
      <span className="font-medium">
        {brand?.name ? `${brand.name} — demo` : 'Demo mode'}
      </span>
      <span className="text-primary-foreground/80 text-xs">Sample data only</span>
    </div>
  );
}
