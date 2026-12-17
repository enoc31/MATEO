import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  profile: null as null | { id: string; ong_id: string; rol: string; roles: string[] },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ profile: auth.profile, activeOng: null }),
}));
vi.mock('../../../components/Layout', () => ({
  LayoutContent: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../workspace-guard', () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('../../../App', () => ({
  AccessDenied: () => <p>Acceso denegado</p>,
}));
vi.mock('../../../features/tasas/TasasManager', () => ({
  TasasManager: () => <p>Tasas BCV</p>,
}));

import ModuleClient from './module-client';

const profileWith = (roles: string[]) => ({
  id: 'u-1',
  ong_id: 'ong-1',
  rol: roles[0],
  roles,
});

describe('ModuleClient: a module opens when any of the Usuario’s roles has access', () => {
  beforeEach(() => {
    auth.profile = null;
  });

  it('opens Tasas BCV for a Secretario who is also Tesorero', async () => {
    auth.profile = profileWith(['secretario', 'tesorero']);

    render(<ModuleClient section="tasas" />);

    expect(await screen.findByText('Tasas BCV')).toBeInTheDocument();
  });

  it('denies Tasas BCV when none of the Usuario’s roles has access', async () => {
    auth.profile = profileWith(['secretario', 'lider_ministerio']);

    render(<ModuleClient section="tasas" />);

    expect(await screen.findByText('Acceso denegado')).toBeInTheDocument();
    expect(screen.queryByText('Tasas BCV')).not.toBeInTheDocument();
  });

  it('keeps working for a Usuario with a single role', async () => {
    auth.profile = profileWith(['director']);

    render(<ModuleClient section="tasas" />);

    expect(await screen.findByText('Tasas BCV')).toBeInTheDocument();
  });
});
