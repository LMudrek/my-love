import { test, expect } from '@playwright/test';
import { createCentral, joinCentral, syncNow, twoContexts } from './helpers/central';
import { cardIn, listGroup } from './helpers/lists';
import { makeTitle, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

test('Offline mostra rodapé honesto e volta a sincronizar', async ({ browser }) => {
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

  // B fica offline: o rodapé diz a verdade na hora (evento `offline`).
  await pageB.context().setOffline(true);
  await expect(pageB.locator('footer')).toContainText('sem conexão — guardando local');

  // A marcação local continua funcionando offline.
  await cardIn(listGroup(pageB, 'Só o Leo quer'), 'Duna 2')
    .getByRole('button', { name: 'Júlia quer ver' })
    .click();
  await expect(cardIn(listGroup(pageB, 'Ver juntos'), 'Duna 2')).toBeVisible();

  // De volta online, o app empurra a marca sozinho (evento `online`).
  await pageB.context().setOffline(false);
  await expect(pageB.locator('footer')).toContainText('sincronizado na nossa central');

  await syncNow(pageA);
  await expect(cardIn(listGroup(pageA, 'Ver juntos'), 'Duna 2')).toBeVisible({
    timeout: 20_000,
  });
  // Sem duplicata: o título aparece uma só vez depois do offline + volta.
  await expect(cardIn(listGroup(pageA, 'Ver juntos'), 'Duna 2')).toHaveCount(1);
});

test('Polling adaptativo traz mudanças sem clique', async ({ browser }) => {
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

  // A marca, sem clicar em sincronizar: o push sai com debounce (1 s)
  // e o polling de B puxa (15 s com atividade recente, backoff até
  // 60 s parado — fase performance/quota). Nenhum clique de sync.
  await cardIn(listGroup(pageA, 'Só o Leo quer'), 'Duna 2')
    .getByRole('button', { name: 'Júlia quer ver' })
    .click();
  await expect(cardIn(listGroup(pageB, 'Ver juntos'), 'Duna 2')).toBeVisible({
    timeout: 75_000,
  });
});
