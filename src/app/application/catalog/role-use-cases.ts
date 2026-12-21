import { PersonId } from '../../domain/catalog/person';
import {
  RoleItem,
  RoleStatus,
  RoleType,
  setRoleStatus as applyRoleStatus,
  toggleRoleWanted as applyToggleWanted,
} from '../../domain/catalog/role';
import { CatalogDeps } from './catalog-state';

/** Casos de uso de rolês (T15), espelho dos de títulos. */

export interface NewRole {
  title: string;
  type: RoleType;
  place?: string;
  costBRL?: number;
  date?: string;
}

export function addRole(deps: CatalogDeps, data: NewRole): RoleItem {
  const item: RoleItem = {
    ...data,
    id: deps.ids.newId(),
    wantedBy: [],
    status: 'ideia',
    createdAt: deps.clock.now(),
  };
  const s = deps.state.get();
  deps.state.set({ ...s, roles: [item, ...s.roles] });
  return item;
}

function updateRole(deps: CatalogDeps, id: string, fn: (r: RoleItem) => RoleItem): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    roles: s.roles.map((r) => (r.id === id ? { ...fn(r), updatedAt: deps.clock.now() } : r)),
  });
}

export function toggleRoleWanted(deps: CatalogDeps, id: string, person: PersonId): void {
  updateRole(deps, id, (r) => applyToggleWanted(r, person, deps.clock.now()));
}

export function setRoleStatus(deps: CatalogDeps, id: string, status: RoleStatus): void {
  updateRole(deps, id, (r) => applyRoleStatus(r, status));
}

export function removeRole(deps: CatalogDeps, id: string): void {
  const s = deps.state.get();
  deps.state.set({
    ...s,
    roles: s.roles.filter((r) => r.id !== id),
    deleted: [...s.deleted, { id, kind: 'role' as const, deletedAt: deps.clock.now() }],
  });
}
