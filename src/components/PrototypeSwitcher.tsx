'use client';

// PROTOTYPE — floating bar to flip between UI prototype variants via `?variant=`.
// Never rendered in production builds.

import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import './PrototypeSwitcher.css';

export interface PrototypeVariant {
  key: string;
  name: string;
}

export function PrototypeSwitcher({
  variants,
  current,
}: {
  variants: PrototypeVariant[];
  current: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const index = Math.max(
    0,
    variants.findIndex((v) => v.key === current),
  );

  const goTo = (i: number) => {
    const next = variants[(i + variants.length) % variants.length];
    const params = new URLSearchParams(searchParams.toString());
    params.set('variant', next.key);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.closest('input, textarea, select, [contenteditable="true"]') || t.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') goTo(index - 1);
      if (e.key === 'ArrowRight') goTo(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (process.env.NODE_ENV === 'production') return null;

  const v = variants[index];
  return (
    <div className="prototype-switcher" role="toolbar" aria-label="Variantes del prototipo">
      <button type="button" aria-label="Variante anterior" onClick={() => goTo(index - 1)}>
        ←
      </button>
      <span>
        <strong>{v.key}</strong> ({v.name}) · {index + 1}/{variants.length}
      </span>
      <button type="button" aria-label="Variante siguiente" onClick={() => goTo(index + 1)}>
        →
      </button>
    </div>
  );
}
