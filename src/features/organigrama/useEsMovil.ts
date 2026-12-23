import { useSyncExternalStore } from 'react';

/** Under 900 px the Organigrama goes by levels (#106). */
const CONSULTA_MOVIL = '(max-width: 899.98px)';

function suscribir(avisar: () => void): () => void {
  const consulta = window.matchMedia(CONSULTA_MOVIL);
  consulta.addEventListener('change', avisar);
  return () => consulta.removeEventListener('change', avisar);
}

/** Whether the screen is narrower than 900 px; on the server, the desktop. */
export function useEsMovil(): boolean {
  return useSyncExternalStore(
    suscribir,
    () => window.matchMedia(CONSULTA_MOVIL).matches,
    () => false,
  );
}
