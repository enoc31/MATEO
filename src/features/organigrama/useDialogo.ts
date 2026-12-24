import { useEffect, useRef, useState, type RefObject } from 'react';

const ENFOCABLES =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * A modal dialog for the keyboard: Escape runs `onEscape` (usually closing it),
 * Tab stays inside it, and on closing the focus goes back to whatever opened it.
 */
export function useDialogo(dialogo: RefObject<HTMLElement | null>, onEscape: () => void): void {
  const alEscape = useRef(onEscape);
  // Read before anything inside the dialog takes the focus.
  const [abridor] = useState(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  useEffect(() => {
    alEscape.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        alEscape.current();
        return;
      }
      if (e.key !== 'Tab' || !dialogo.current) return;
      // What a hidden tab panel holds cannot take the focus: it is not part of the loop.
      const enfocables = [...dialogo.current.querySelectorAll<HTMLElement>(ENFOCABLES)].filter(
        (el) => !el.closest('[hidden]'),
      );
      if (enfocables.length === 0) return;
      const primero = enfocables[0];
      const ultimo = enfocables[enfocables.length - 1];
      const dentro = dialogo.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === primero || !dentro)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && (document.activeElement === ultimo || !dentro)) {
        e.preventDefault();
        primero.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      // The chart must not scroll to the box that gets the focus back.
      if (abridor?.isConnected) abridor.focus({ preventScroll: true });
    };
  }, [dialogo, abridor]);
}
