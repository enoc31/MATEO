import { useEffect, useState } from 'react';
import { BUSQUEDA_MINIMA, type PersonaBuscada } from '../../services/cargos';

/** How long the search waits after the last key, so it does not run on every letter. */
export const ESPERA_DE_BUSQUEDA_MS = 250;

export type Busqueda =
  | { estado: 'corta' }
  | { estado: 'buscando' }
  | { estado: 'lista'; personas: PersonaBuscada[] }
  | { estado: 'error'; mensaje: string };

type Resultado = Extract<Busqueda, { estado: 'lista' | 'error' }>;

/**
 * Searches the Personas of the Iglesia as the Usuario types: from two letters,
 * a moment after the last one. `buscar` must keep its identity between renders.
 */
export function useBusquedaDePersonas(
  buscar: (texto: string) => Promise<PersonaBuscada[]>,
  texto: string,
): Busqueda {
  const limpio = texto.trim();
  const [hecha, setHecha] = useState<{ texto: string; resultado: Resultado } | null>(null);

  useEffect(() => {
    if (limpio.length < BUSQUEDA_MINIMA) return undefined;
    let vigente = true;
    const espera = setTimeout(() => {
      buscar(limpio).then(
        (personas) => {
          if (vigente) setHecha({ texto: limpio, resultado: { estado: 'lista', personas } });
        },
        (error: unknown) => {
          console.warn('No se pudo buscar Personas:', error);
          if (vigente) {
            const mensaje =
              error instanceof Error ? error.message : 'No se pudo buscar. Inténtalo de nuevo.';
            setHecha({ texto: limpio, resultado: { estado: 'error', mensaje } });
          }
        },
      );
    }, ESPERA_DE_BUSQUEDA_MS);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [buscar, limpio]);

  if (limpio.length < BUSQUEDA_MINIMA) return { estado: 'corta' };
  // Until the search for this text arrives, it is searching.
  return hecha?.texto === limpio ? hecha.resultado : { estado: 'buscando' };
}
