import { test, expect } from '@playwright/test';
import { createCentral, joinCentral, syncNow, twoContexts } from './helpers/central';

test('Mesma pessoa em 2 contextos não invalida o 1º (B5)', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await pageA.goto('/');
  await pageB.goto('/');

  const code = await createCentral(pageA, 'leonardo');
  // Leonardo entra no 2º contexto com o MESMO person.
  await joinCentral(pageB, code, 'leonardo');

  // Os dois sincronizam sem mensagem de sessão expirada.
  await syncNow(pageA);
  await syncNow(pageB);
  await expect(pageA.getByRole('alert')).toHaveCount(0);
  await expect(pageB.getByRole('alert')).toHaveCount(0);
  await expect(pageA.locator('section.couple p.status')).toContainText('Conectado à central');
  await expect(pageB.locator('section.couple p.status')).toContainText('Conectado à central');
});
