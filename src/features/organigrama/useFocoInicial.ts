import { useEffect, useRef } from 'react';

/** Focuses the element once, when its step opens. */
export function useFocoInicial<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}
