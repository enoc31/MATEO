import { useRef, type KeyboardEvent } from 'react';

/**
 * Tabs for the keyboard: the arrows, Home and End move between them, and the
 * tab chosen takes the focus. Give each tab `refDe(pestana)` as its ref and
 * the tablist `onKeyDown`.
 */
export function usePestanas<P extends string>(
  pestanas: readonly P[],
  actual: P,
  elegir: (pestana: P) => void,
) {
  const botones = useRef(new Map<P, HTMLButtonElement>());

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const i = pestanas.indexOf(actual);
    const destinos: Record<string, P | undefined> = {
      ArrowRight: pestanas[(i + 1) % pestanas.length],
      ArrowLeft: pestanas[(i - 1 + pestanas.length) % pestanas.length],
      Home: pestanas[0],
      End: pestanas[pestanas.length - 1],
    };
    const destino = destinos[e.key];
    if (!destino) return;
    e.preventDefault();
    elegir(destino);
    botones.current.get(destino)?.focus();
  };

  const refDe = (pestana: P) => (boton: HTMLButtonElement | null) => {
    if (boton) botones.current.set(pestana, boton);
    else botones.current.delete(pestana);
  };

  return { onKeyDown, refDe };
}
