import { RoleItem } from '../../domain/catalog/role';
import { TitleItem } from '../../domain/catalog/title';
import { CatalogDeps } from '../catalog/catalog-state';

/** Exemplos dos botões "Ver com exemplos" (T21: saiu do StoreService).
 * Só apresentação de vitrine — nenhum dado real nasce daqui. */
export function loadExamples(deps: CatalogDeps): void {
  const now = deps.clock.now();
  const titles: TitleItem[] = [
    {
      id: deps.ids.newId(),
      title: 'Exemplo: uma série que os dois querem ver',
      kind: 'serie',
      source: 'manual',
      wantedBy: ['leonardo', 'julia'],
      status: 'quero',
      createdAt: now,
    },
    {
      id: deps.ids.newId(),
      title: 'Exemplo: um filme só do Leo',
      kind: 'filme',
      source: 'manual',
      wantedBy: ['leonardo'],
      status: 'quero',
      createdAt: now,
    },
  ];
  const roles: RoleItem[] = [
    {
      id: deps.ids.newId(),
      title: 'Exemplo: jantar no nosso lugar favorito',
      type: 'jantar',
      place: 'A combinar',
      wantedBy: ['leonardo', 'julia'],
      status: 'ideia',
      createdAt: now,
    },
  ];
  const s = deps.state.get();
  deps.state.set({ ...s, titles: [...titles, ...s.titles], roles: [...roles, ...s.roles] });
}
