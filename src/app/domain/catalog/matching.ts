import { RoleItem } from './role';
import { TitleItem } from './title';

/** Derivações puras de lista (T5) — a regra de match mora aqui, não na UI.
 * "Ver juntos"/"Ir juntos" = os dois marcaram; a lista é derivada,
 * nunca guardada à mão. */

export interface TitleLists {
  unmarked: TitleItem[];
  onlyLeonardo: TitleItem[];
  onlyJulia: TitleItem[];
  together: TitleItem[];
  watching: TitleItem[];
  watched: TitleItem[];
}

export function deriveTitleLists(titles: TitleItem[]): TitleLists {
  const quero = titles.filter((t) => t.status === 'quero');
  return {
    // Sem marcação, o item não cai em nenhuma lista de voto — sem este
    // grupo ele some da tela e não há como marcá-lo (bug achado pelo E2E).
    unmarked: quero.filter((t) => t.wantedBy.length === 0),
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
  unmarked: RoleItem[];
  onlyLeonardo: RoleItem[];
  onlyJulia: RoleItem[];
  together: RoleItem[];
  doing: RoleItem[];
  done: RoleItem[];
}

export function deriveRoleLists(roles: RoleItem[]): RoleLists {
  const ideias = roles.filter((r) => r.status === 'ideia');
  return {
    // Idem ao de títulos: sem este grupo, o rolê recém-criado some da tela.
    unmarked: ideias.filter((r) => r.wantedBy.length === 0),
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
