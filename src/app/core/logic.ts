import { RoleItem, TitleItem } from './models';

/** Pure list derivations — the matching rule lives here, not in the UI. */

export interface TitleLists {
  onlyLeonardo: TitleItem[];
  onlyJulia: TitleItem[];
  together: TitleItem[];
  watching: TitleItem[];
  watched: TitleItem[];
}

export function deriveTitleLists(titles: TitleItem[]): TitleLists {
  const quero = titles.filter((t) => t.status === 'quero');
  return {
    onlyLeonardo: quero.filter(
      (t) => t.wantedBy.includes('leonardo') && !t.wantedBy.includes('julia'),
    ),
    onlyJulia: quero.filter(
      (t) => t.wantedBy.includes('julia') && !t.wantedBy.includes('leonardo'),
    ),
    together: quero.filter(
      (t) => t.wantedBy.includes('leonardo') && t.wantedBy.includes('julia'),
    ),
    watching: titles.filter((t) => t.status === 'assistindo'),
    watched: titles.filter((t) => t.status === 'assistido'),
  };
}

export interface RoleLists {
  onlyLeonardo: RoleItem[];
  onlyJulia: RoleItem[];
  together: RoleItem[];
  doing: RoleItem[];
  done: RoleItem[];
}

export function deriveRoleLists(roles: RoleItem[]): RoleLists {
  const ideias = roles.filter((r) => r.status === 'ideia');
  return {
    onlyLeonardo: ideias.filter(
      (r) => r.wantedBy.includes('leonardo') && !r.wantedBy.includes('julia'),
    ),
    onlyJulia: ideias.filter(
      (r) => r.wantedBy.includes('julia') && !r.wantedBy.includes('leonardo'),
    ),
    together: ideias.filter(
      (r) => r.wantedBy.includes('leonardo') && r.wantedBy.includes('julia'),
    ),
    doing: roles.filter((r) => r.status === 'fazendo'),
    done: roles.filter((r) => r.status === 'feito'),
  };
}
