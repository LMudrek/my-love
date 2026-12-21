import { test, expect } from '@playwright/test';
import { createCentral, joinCentral, syncNow, twoContexts } from './helpers/central';
import { acceptNextDialog, dismissNextDialog } from './helpers/dialogs';
import { cardIn, listGroup } from './helpers/lists';
import { makeTitle, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

test('Entrar com dados locais pede confirmação e migra', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await pageA.goto('/');
  const code = await createCentral(pageA, 'leonardo');

  await seedState(pageB, {
    titles: [makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['julia'] })],
  });
  await pageB.goto('/');
  await openTab(pageB, 'Filmes e séries');
  await expect(cardIn(listGroup(pageB, 'Só a Júlia quer'), 'Duna 2')).toBeVisible();

  const dialogText = acceptNextDialog(pageB);
  await pageB.getByLabel('Júlia', { exact: true }).check();
  await pageB.getByRole('button', { name: 'Já tenho um código' }).click();
  await pageB.getByLabel('Código de convite').fill(code);
  await pageB.getByRole('button', { name: 'Entrar com código' }).click();
  expect(await dialogText).toContain(
    'Você já tem itens neste aparelho. Eles serão enviados para esta central e vão aparecer para os dois. Continuar?',
  );
  await expect(pageB.locator('section.couple p.status')).toContainText('Conectado à central');
  await expect(pageB.locator('footer')).toContainText('sincronizado na nossa central');

  // A recebe o título local de B depois do sync.
  await syncNow(pageA);
  await openTab(pageA, 'Filmes e séries');
  await expect(cardIn(listGroup(pageA, 'Só a Júlia quer'), 'Duna 2')).toBeVisible();
});

test('Sair da central mantém os dados e para de sincronizar', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await seedState(pageA, {
    titles: [makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['leonardo'] })],
  });
  await pageA.goto('/');
  await pageB.goto('/');

  const code = await createCentral(pageA, 'leonardo');
  await joinCentral(pageB, code, 'julia');
  await openTab(pageA, 'Filmes e séries');
  await openTab(pageB, 'Filmes e séries');
  await expect(cardIn(listGroup(pageB, 'Só o Leo quer'), 'Duna 2')).toBeVisible();

  const dialogText = acceptNextDialog(pageB);
  await pageB.getByText('Gerenciar esta central').click();
  await pageB.getByRole('button', { name: 'Sair da central neste aparelho' }).click();
  expect(await dialogText).toContain(
    'Sair da central neste aparelho? Os dados continuam aqui, mas param de sincronizar com o outro aparelho.',
  );
  await expect(pageB.locator('footer')).toContainText('Os dados ficam só neste navegador');
  await expect(pageB.getByRole('button', { name: 'Criar nossa central' })).toBeVisible();
  await expect(cardIn(listGroup(pageB, 'Só o Leo quer'), 'Duna 2')).toBeVisible();

  // A muda algo e sincroniza; B não recebe (polling parado — um ciclo
  // inteiro de 15 s passa sem nada chegar).
  await cardIn(listGroup(pageA, 'Só o Leo quer'), 'Duna 2')
    .getByRole('button', { name: 'Júlia quer ver' })
    .click();
  await syncNow(pageA);
  await pageB.waitForTimeout(20_000);
  await expect(cardIn(listGroup(pageB, 'Ver juntos'), 'Duna 2')).toHaveCount(0);
  await expect(cardIn(listGroup(pageB, 'Só o Leo quer'), 'Duna 2')).toBeVisible();
});

test('Recusar entrar com dados locais não entra', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await pageA.goto('/');
  const code = await createCentral(pageA, 'leonardo');

  await seedState(pageB, {
    titles: [makeTitle({ title: 'Duna 2', kind: 'filme', wantedBy: ['julia'] })],
  });
  await pageB.goto('/');
  await openTab(pageB, 'Filmes e séries');

  const dialogText = dismissNextDialog(pageB);
  await pageB.getByLabel('Júlia', { exact: true }).check();
  await pageB.getByRole('button', { name: 'Já tenho um código' }).click();
  await pageB.getByLabel('Código de convite').fill(code);
  await pageB.getByRole('button', { name: 'Entrar com código' }).click();
  expect(await dialogText).toContain('Você já tem itens neste aparelho.');
  await pageB.getByRole('button', { name: 'Criar uma central' }).click();
  await expect(pageB.getByRole('button', { name: 'Criar nossa central' })).toBeVisible();
  await expect(pageB.locator('footer')).toContainText('Os dados ficam só neste navegador');
  await expect(cardIn(listGroup(pageB, 'Só a Júlia quer'), 'Duna 2')).toBeVisible();
});
