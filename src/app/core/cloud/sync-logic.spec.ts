import { emptySyncState, generateInviteCode, isValidInviteCode, mergeSyncStates } from './sync-logic';
import { RoleItem, TitleItem } from '../models';

function title(partial: Partial<TitleItem>): TitleItem {
  return {
    id: 't1',
    title: 'Exemplo',
    kind: 'serie',
    source: 'manual',
    wantedBy: [],
    status: 'quero',
    createdAt: 100,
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
    createdAt: 100,
    ...partial,
  };
}

describe('generateInviteCode', () => {
  it('gera 6 caracteres sem ambíguos', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateInviteCode();
      expect(code.length).toBe(6);
      expect(isValidInviteCode(code)).toBe(true);
      expect(code).not.toMatch(/[01IOl]/);
    }
  });
  it('rejeita códigos fora do formato', () => {
    expect(isValidInviteCode('ABC123')).toBe(false); // tem 1
    expect(isValidInviteCode('ABCDE')).toBe(false);
    expect(isValidInviteCode('abcdef')).toBe(false);
    expect(isValidInviteCode('ABCD2F')).toBe(true);
  });
});

describe('mergeSyncStates', () => {
  it('une itens dos dois lados sem duplicar', () => {
    const merged = mergeSyncStates(
      { ...emptySyncState(), titles: [title({ id: 'a' })] },
      { ...emptySyncState(), titles: [title({ id: 'b' })] },
    );
    expect(merged.titles.map((t) => t.id).sort()).toEqual(['a', 'b']);
  });
  it('last-write-wins: vence a versão com maior updatedAt', () => {
    const merged = mergeSyncStates(
      { ...emptySyncState(), titles: [title({ id: 'a', status: 'quero', updatedAt: 200 })] },
      { ...emptySyncState(), titles: [title({ id: 'a', status: 'assistido', updatedAt: 300 })] },
    );
    expect(merged.titles[0].status).toBe('assistido');
  });
  it('tombstone: item apagado depois da edição some dos dois lados', () => {
    const merged = mergeSyncStates(
      {
        ...emptySyncState(),
        titles: [title({ id: 'a', updatedAt: 200 })],
        deleted: [{ id: 'a', kind: 'title' as const, deletedAt: 400 }],
      },
      { ...emptySyncState(), titles: [title({ id: 'a', updatedAt: 300 })] },
    );
    expect(merged.titles).toEqual([]);
  });
  it('tombstone antigo não apaga edição mais recente', () => {
    const merged = mergeSyncStates(
      {
        ...emptySyncState(),
        titles: [title({ id: 'a', updatedAt: 500 })],
        deleted: [{ id: 'a', kind: 'title' as const, deletedAt: 400 }],
      },
      emptySyncState(),
    );
    expect(merged.titles.map((t) => t.id)).toEqual(['a']);
  });
  it('roles seguem a mesma regra de merge', () => {
    const merged = mergeSyncStates(
      { ...emptySyncState(), roles: [role({ id: 'r1', status: 'ideia', updatedAt: 100 })] },
      { ...emptySyncState(), roles: [role({ id: 'r1', status: 'feito', updatedAt: 200 })] },
    );
    expect(merged.roles[0].status).toBe('feito');
  });
});
