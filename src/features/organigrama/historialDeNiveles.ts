import { useEffect, useRef } from 'react';
import { urlDeUnidad } from '../../services/organizacion';

/*
 * The browser's history of «Por niveles» (#106). Each level is an entry that
 * knows which Unidad it was opened from. While a sheet holds something that
 * would be lost, one more entry sits on top of its level, so Back takes that
 * one and the level stays.
 */
interface Entrada {
  /** The Unidad of the entry before this one. */
  orgDesde?: string;
  /** This entry only holds a sheet open. */
  orgHoja?: boolean;
}

const actual = () => (window.history.state ?? {}) as Entrada;

/** The move through the history this module started and has not finished yet. */
let enCurso: Promise<void> | null = null;

/** How long a move may take: when it clashes with another one, its popstate never comes. */
const LIMITE_MS = 500;

function recorrer(pasos: number): Promise<void> {
  enCurso = new Promise((listo) => {
    const alLlegar = () => {
      clearTimeout(limite);
      window.removeEventListener('popstate', alLlegar);
      enCurso = null;
      listo();
    };
    const limite = setTimeout(alLlegar, LIMITE_MS);
    window.addEventListener('popstate', alLlegar);
  });
  window.history.go(pasos);
  return enCurso;
}

/** Leaves the entry that holds the sheet, if it is the current one. */
async function soltar(): Promise<void> {
  if (enCurso) await enCurso;
  if (actual().orgHoja) await recorrer(-1);
}

export function abrirNivel(unidadId: string, desdeId: string): void {
  const abrir = () => window.history.pushState({ orgDesde: desdeId }, '', urlDeUnidad(unidadId));
  if (enCurso) void enCurso.then(abrir);
  else abrir();
}

/** Goes on at another Unidad and leaves no way back to this level, nor two equal entries. */
export async function cambiarNivelPor(unidadId: string): Promise<void> {
  await soltar();
  const { orgDesde } = actual();
  if (orgDesde === unidadId) await recorrer(-1);
  else window.history.replaceState({ orgDesde }, '', urlDeUnidad(unidadId));
}

/** While `retenida`, Back does not leave the level: it calls `alAtras` instead. */
export function useRetenerAtras(retenida: boolean, alAtras: () => void): void {
  const avisar = useRef(alAtras);
  useEffect(() => {
    avisar.current = alAtras;
  }, [alAtras]);

  useEffect(() => {
    if (!retenida) return;
    // Already there after a reload, or on going Forward to a sheet that closed.
    if (!actual().orgHoja) window.history.pushState({ ...actual(), orgHoja: true }, '');
    const direccion = window.location.href;
    const alMoverse = () => {
      // Not this module's own moves, nor a jump further than this level.
      if (enCurso || actual().orgHoja || window.location.href !== direccion) return;
      // Forward to the entry just left; a new one could be skipped by the browser.
      void recorrer(1);
      avisar.current();
    };
    window.addEventListener('popstate', alMoverse);
    return () => {
      window.removeEventListener('popstate', alMoverse);
      void soltar();
    };
  }, [retenida]);
}
