import { useState, useEffect } from 'react';

function getCollectionColumns(width) {
  if (width <= 768) return 2;
  if (width <= 860) return 3;
  if (width <= 1120) return 4;
  return 5;
}

/**
 * Keeps multi-column collection grids aligned to full rows across mobile, tablet, and desktop.
 */
export function useCollectionPageSize() {
  const [cols, setCols] = useState(() =>
    typeof window !== 'undefined' ? getCollectionColumns(window.innerWidth) : 5
  );

  useEffect(() => {
    const handleResize = () => {
      const next = getCollectionColumns(window.innerWidth);
      setCols((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // 2 full rows on desktop/tablet (10, 8, 6) and 4 full rows on mobile (8)
  const initialCount = cols === 2 ? 8 : cols * 2;
  return { cols, initialCount };
}
