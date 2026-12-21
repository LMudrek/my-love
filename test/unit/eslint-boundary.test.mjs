// Teste negativo de fronteira (T1/Fase 0 de lints): import proibido
// faz o lint falhar; import permitido passa. Roda o ESLint de verdade
// (API Linter, flat config do repo) sobre código em memória — sem
// criar arquivo proibido no projeto.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Linter } from 'eslint';
import config from '../../eslint.config.mjs';

const linter = new Linter();

function lint(code, filename) {
  return linter.verify(code, config, { filename });
}

function boundaryErrors(messages) {
  return messages.filter(
    (m) => m.severity === 2 && m.ruleId === 'no-restricted-imports',
  );
}

describe('fronteiras hexagonais no lint', () => {
  it('domain/ importando infrastructure/ falha', () => {
    const messages = lint(
      "import { x } from '../../infrastructure/http/worker-sync.adapter';\nexport { x };\n",
      'src/app/domain/sync/exemplo.ts',
    );
    assert.equal(boundaryErrors(messages).length, 1);
  });

  it('domain/ importando @angular/core falha', () => {
    const messages = lint(
      "import { Injectable } from '@angular/core';\nexport { Injectable };\n",
      'src/app/domain/catalog/exemplo.ts',
    );
    assert.equal(boundaryErrors(messages).length, 1);
  });

  it('domain/ usando localStorage falha', () => {
    const messages = lint(
      "export const v = localStorage.getItem('k');\n",
      'src/app/domain/sync/exemplo.ts',
    );
    assert.ok(messages.some((m) => m.severity === 2 && m.ruleId === 'no-restricted-globals'));
  });

  it('domain/ importando outro módulo de domain/ passa', () => {
    const messages = lint(
      "import { PersonId } from '../catalog/person';\nexport type P = PersonId;\n",
      'src/app/domain/sync/exemplo.ts',
    );
    assert.equal(boundaryErrors(messages).length, 0);
  });

  it('presentation/ importando infrastructure/ falha (relativo e alias)', () => {
    for (const code of [
      "import { x } from '../../infrastructure/http/worker-sync.adapter';\nexport { x };\n",
      "import { x } from '@infrastructure/http/worker-sync.adapter';\nexport { x };\n",
    ]) {
      const messages = lint(code, 'src/app/presentation/titles/exemplo.ts');
      assert.equal(boundaryErrors(messages).length, 1);
    }
  });

  it('componente importando presentation/state falha (T16)', () => {
    const messages = lint(
      "import { StoreService } from '@presentation/state/store.service';\nexport { StoreService };\n",
      'src/app/presentation/titles/titles.component.ts',
    );
    assert.equal(boundaryErrors(messages).length, 1);
  });

  it('infrastructure/ importando presentation/ falha', () => {
    const messages = lint(
      "import { TitlesFacade } from '@presentation/titles/titles.facade';\nexport { TitlesFacade };\n",
      'src/app/infrastructure/http/exemplo.ts',
    );
    assert.equal(boundaryErrors(messages).length, 1);
  });
});
