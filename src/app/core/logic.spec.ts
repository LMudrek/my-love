import { deriveRoleLists, deriveTitleLists } from './logic';
import { RoleItem, TitleItem, toggleWanted } from './models';

function title(partial: Partial<TitleItem>): TitleItem {
  return {
    id: 't1',
    title: 'Exemplo',
    kind: 'serie',
    source: 'manual',
    wantedBy: [],
    status: 'quero',
    createdAt: 1,
    ...partial,
  };
}

function role(partial: Partial<RoleItem>): RoleItem {
  return {
    id: 'r1',
    title: 'Jantar',
    type: 'jantar',
    wantedBy: [],
    status: 'ideia',
    createdAt: 1,
    ...partial,
  };
}

describe('toggleWanted', () => {
  it('adds a person who had not marked it', () => {
    expect(toggleWanted([], 'leonardo')).toEqual(['leonardo']);
  });
  it('removes a person who had marked it', () => {
    expect(toggleWanted(['leonardo', 'julia'], 'julia')).toEqual(['leonardo']);
  });
});

describe('deriveTitleLists', () => {
  it('moves a title to "together" only when both marked it', () => {
    const lists = deriveTitleLists([
      title({ id: 'a', wantedBy: ['leonardo'] }),
      title({ id: 'b', wantedBy: ['leonardo', 'julia'] }),
      title({ id: 'c', wantedBy: ['julia'], status: 'assistido' }),
    ]);
    expect(lists.onlyLeonardo.map((t) => t.id)).toEqual(['a']);
    expect(lists.together.map((t) => t.id)).toEqual(['b']);
    expect(lists.watched.map((t) => t.id)).toEqual(['c']);
    expect(lists.onlyJulia).toEqual([]);
  });
});

describe('deriveRoleLists', () => {
  it('moves a rolê to "together" only when both marked it, and done rolês leave the idea lists', () => {
    const lists = deriveRoleLists([
      role({ id: 'a', wantedBy: ['julia'] }),
      role({ id: 'b', wantedBy: ['leonardo', 'julia'] }),
      role({ id: 'c', wantedBy: ['leonardo', 'julia'], status: 'feito' }),
    ]);
    expect(lists.onlyJulia.map((r) => r.id)).toEqual(['a']);
    expect(lists.together.map((r) => r.id)).toEqual(['b']);
    expect(lists.done.map((r) => r.id)).toEqual(['c']);
  });
});
