'use client';

// PROTOTYPE — throwaway, lives only on branch `prototype/organigrama`.
// Plan: four structurally different variants of the "Estructura y Ministerios" screen
// (Organigrama + Unidad detail + assign-Cargo flow), switchable via `?variant=A|B|C|D`
// on the existing /app/jornadas route, with in-memory fake data.
// Question it answers: how should the Organigrama look and be navigated/edited?

import { useSearchParams } from 'next/navigation';
import { PrototypeSwitcher } from '../../../components/PrototypeSwitcher';
import { OrgProvider } from './orgStore';
import { PrototypeChrome } from './shared';
import { VariantA, name as nameA } from './VariantA';
import { VariantB, name as nameB } from './VariantB';
import { VariantC, name as nameC } from './VariantC';
import { VariantD, name as nameD } from './VariantD';
import './prototype.css';

const VARIANTS = [
  { key: 'A', name: nameA },
  { key: 'B', name: nameB },
  { key: 'C', name: nameC },
  { key: 'D', name: nameD },
];

export function OrganigramaPrototype() {
  const searchParams = useSearchParams();
  const raw = (searchParams.get('variant') ?? 'A').toUpperCase();
  const variant = VARIANTS.some((v) => v.key === raw) ? raw : 'A';
  return (
    <OrgProvider>
      <div className="orgp-root">
        {variant === 'A' && <VariantA />}
        {variant === 'B' && <VariantB />}
        {variant === 'C' && <VariantC />}
        {variant === 'D' && <VariantD />}
      </div>
      <PrototypeChrome />
      <PrototypeSwitcher variants={VARIANTS} current={variant} />
    </OrgProvider>
  );
}
