import { createContext } from 'react';

/** Told why a step was not saved, besides showing it: the step may no longer be on screen. */
export const FalloDelPaso = createContext<((mensaje: string) => void) | null>(null);
