import { describe, it, expect } from 'vitest';
import {
  ADMIN_ROLES,
  EKKLESIA_FINANCE_VIEW_ROLES,
  FINANCE_VIEW_ROLES,
  formatCategoriaAporte,
  generateConfirmationCode,
  getRoleLabel,
  hasAnyRole,
  hasRole,
  isMinistryLeaderOnly,
  maskPersonName,
  resolveUserRoles,
  rolesOrDefault,
  slugifyCategoriaAporte,
} from './rolePermissions';

describe('resolveUserRoles: the set of Roles de sistema of a Usuario', () => {
  it('uses the rows of the role table, without repeating the single role', () => {
    expect(
      resolveUserRoles('secretario', [{ rol: 'secretario' }, { rol: 'lider_ministerio' }]),
    ).toEqual(['secretario', 'lider_ministerio']);
  });

  it('falls back to the single role when the role table could not be read or is empty', () => {
    expect(resolveUserRoles('tesorero', null)).toEqual(['tesorero']);
    expect(resolveUserRoles('tesorero', undefined)).toEqual(['tesorero']);
    expect(resolveUserRoles('tesorero', [])).toEqual(['tesorero']);
  });

  it('always keeps the single role while it exists, even before the table catches up', () => {
    expect(resolveUserRoles('super_admin', [{ rol: 'coordinador' }])).toEqual([
      'super_admin',
      'coordinador',
    ]);
  });
});

describe('hasAnyRole: does this Usuario hold any of these Roles de sistema?', () => {
  it('is true when the Usuario holds one of the roles, whichever it is', () => {
    const secretarioYLider = { roles: ['secretario', 'lider_ministerio'] };
    expect(hasAnyRole(secretarioYLider, ['pastor', 'lider_ministerio'])).toBe(true);
    expect(hasAnyRole(secretarioYLider, new Set(['secretario']))).toBe(true);
  });

  it('is false when the Usuario holds none of the roles', () => {
    expect(hasAnyRole({ roles: ['secretario', 'lider_ministerio'] }, FINANCE_VIEW_ROLES)).toBe(
      false,
    );
  });

  it('is false when there is no Usuario yet', () => {
    expect(hasAnyRole(null, ADMIN_ROLES)).toBe(false);
    expect(hasAnyRole(undefined, ADMIN_ROLES)).toBe(false);
  });
});

describe('hasRole: does this Usuario hold this Rol de sistema?', () => {
  it('looks at every role of the Usuario, not only the first one', () => {
    const secretarioYLider = { roles: ['secretario', 'lider_ministerio'] };
    expect(hasRole(secretarioYLider, 'lider_ministerio')).toBe(true);
    expect(hasRole(secretarioYLider, 'tesorero')).toBe(false);
  });

  it('is false when there is no Usuario yet', () => {
    expect(hasRole(null, 'super_admin')).toBe(false);
  });
});

describe('rolesOrDefault: the roles of an actor, or a fallback role', () => {
  it('keeps the given roles and falls back only when there are none', () => {
    expect(rolesOrDefault(['pastor', 'lider_ministerio'], 'tesorero').roles).toEqual([
      'pastor',
      'lider_ministerio',
    ]);
    expect(rolesOrDefault([], 'tesorero').roles).toEqual(['tesorero']);
    expect(rolesOrDefault(null, 'tesorero').roles).toEqual(['tesorero']);
  });
});

describe('isMinistryLeaderOnly: does this Usuario act as a Líder de ministerio?', () => {
  it('is true for a Líder de ministerio alone or with roles that do not manage expenses', () => {
    expect(isMinistryLeaderOnly({ roles: ['lider_ministerio'] })).toBe(true);
    expect(isMinistryLeaderOnly({ roles: ['secretario', 'lider_ministerio'] })).toBe(true);
  });

  it('is false when the Usuario also manages expenses, or is not a Líder', () => {
    expect(isMinistryLeaderOnly({ roles: ['lider_ministerio', 'tesorero'] })).toBe(false);
    expect(isMinistryLeaderOnly({ roles: ['pastor'] })).toBe(false);
    expect(isMinistryLeaderOnly(null)).toBe(false);
  });

  it('on finance screens, any role that sees them lifts the Líder view', () => {
    const pastorYLider = { roles: ['pastor', 'lider_ministerio'] };
    expect(isMinistryLeaderOnly(pastorYLider)).toBe(true);
    expect(isMinistryLeaderOnly(pastorYLider, EKKLESIA_FINANCE_VIEW_ROLES)).toBe(false);
    expect(
      isMinistryLeaderOnly(
        { roles: ['secretario', 'lider_ministerio'] },
        EKKLESIA_FINANCE_VIEW_ROLES,
      ),
    ).toBe(true);
  });
});

describe('rolePermissions helpers', () => {
  it('masks member first and last name without exposing full directory', () => {
    expect(maskPersonName('María', 'González')).toBe('M**** G*****');
    expect(maskPersonName('Ana', 'Li')).toBe('A** L**');
  });

  it('generates confirmation code with APO- prefix', () => {
    const code = generateConfirmationCode();
    expect(code).toMatch(/^APO-[A-Z0-9]{6}$/);
  });

  it('returns dedicated Ekklesia labels when tipoOrganizacion is ekklesia', () => {
    expect(getRoleLabel('tesorero', 'ekklesia')).toBe('Tesorero');
    expect(getRoleLabel('admin_iglesia', 'ekklesia')).toBe('Administrador de Iglesia');
    expect(getRoleLabel('lider_ministerio', 'ekklesia')).toBe('Líder de Ministerio');
    expect(getRoleLabel('coordinador', 'ong')).toBe('Coordinador');
    expect(getRoleLabel('lider_ministerio')).toBe('Líder de Ministerio');
    expect(getRoleLabel('administrador', 'ekklesia')).toBe('Administrador General');
  });

  it('formats contribution categories cleanly including custom categories', () => {
    expect(formatCategoriaAporte('diezmo')).toBe('Diezmo');
    expect(formatCategoriaAporte('pro_templo')).toBe('Pro-Templo');
    expect(
      formatCategoriaAporte('fondo_juvenil', [{ value: 'fondo_juvenil', label: 'Fondo Juvenil' }]),
    ).toBe('Fondo Juvenil');
    expect(formatCategoriaAporte('retiro_anual')).toBe('Retiro Anual');
    expect(slugifyCategoriaAporte('Construcción Templo 2026')).toBe('construccion_templo_2026');
  });
});
