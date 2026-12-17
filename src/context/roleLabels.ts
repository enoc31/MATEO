import { createContext, useContext } from 'react';
import type { RoleLabels } from '../services/roleLabelsApi';
import { getRoleLabel } from '../utils/rolePermissions';

export interface RoleLabelsValue {
  /** The active Iglesia's own labels, by role. Empty for ONGs. */
  labels: RoleLabels;
  /** Why the own labels could not be loaded; the default labels show meanwhile. */
  loadError: string | null;
  /**
   * The label the active Iglesia shows for a role: its own label if it has one,
   * otherwise `defaultLabel`, otherwise the default label of the role.
   */
  labelFor: (rol: string, defaultLabel?: string) => string;
  /** Reads the labels again, after an Administrador changes one. */
  refresh: () => Promise<void>;
}

export const NO_ROLE_LABELS: RoleLabels = {};

export const RoleLabelsContext = createContext<RoleLabelsValue>({
  labels: NO_ROLE_LABELS,
  loadError: null,
  labelFor: (rol, defaultLabel) => defaultLabel ?? getRoleLabel(rol),
  refresh: async () => undefined,
});

/** The active Iglesia's role labels (#90). Without a provider, every role shows its default label. */
export function useRoleLabels(): RoleLabelsValue {
  return useContext(RoleLabelsContext);
}
