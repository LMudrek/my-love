import { test, expect } from '@playwright/test';
import { createCentral, joinCentral, syncBoth, twoContexts } from './helpers/central';
import { cardIn, listGroup } from './helpers/lists';
import { makeTitle, seedState } from './helpers/state';
import { openTab } from './helpers/navigation';

test('Nota 1–5 aparece só quando o status é Já vimos', async ({ page }) => {
  await seedState(page, {
    titles: [
      makeTitle({
        title: 'Duna 2',
        kind: 'filme',
        status: 'assistido',
        wantedBy: ['leonardo', 'julia'],
      }),
      makeTitle({ title: 'Interestelar', kind: 'filme', status: 'quero', wantedBy: ['leonardo'] }),
    ],
  });
  await page.goto('/');
  await openTab(page, 'Filmes e séries');

  const watched = cardIn(listGroup(page, 'Já vimos'), 'Duna 2');
  const leoRating = watched.getByRole('radiogroup', { name: 'Nota do Leonardo' });
  const juliaRating = watched.getByRole('radiogroup', { name: 'Nota da Júlia' });
  await expect(leoRating).toBeVisible();
  await expect(juliaRating).toBeVisible();

  await leoRating.getByRole('radio', { name: '4 de 5 estrelas' }).click();
  await expect(leoRating.getByRole('radio', { name: '4 de 5 estrelas' })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  // As notas são independentes: a da Júlia não muda com a do Leo.
  await juliaRating.getByRole('radio', { name: '5 de 5 estrelas' }).click();
  await expect(juliaRating.getByRole('radio', { name: '5 de 5 estrelas' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(leoRating.getByRole('radio', { name: '4 de 5 estrelas' })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  // Recarrega: as duas notas persistem.
  await page.reload();
  // Recarregar volta para o Início (abertura padrão).
  await openTab(page, 'Filmes e séries');
  const watchedAfter = cardIn(listGroup(page, 'Já vimos'), 'Duna 2');
  await expect(
    watchedAfter
      .getByRole('radiogroup', { name: 'Nota do Leonardo' })
      .getByRole('radio', { name: '4 de 5 estrelas' }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    watchedAfter
      .getByRole('radiogroup', { name: 'Nota da Júlia' })
      .getByRole('radio', { name: '5 de 5 estrelas' }),
  ).toHaveAttribute('aria-checked', 'true');

  // Título com status "quero" não mostra nota.
  const quero = cardIn(listGroup(page, 'Só o Leo quer'), 'Interestelar');
  await expect(quero.getByRole('radiogroup', { name: 'Nota do Leonardo' })).toHaveCount(0);
  await expect(quero.getByRole('radiogroup', { name: 'Nota da Júlia' })).toHaveCount(0);
});

test('Limpar onde assistir propaga na volta (F1)', async ({ browser }) => {
  const { pageA, pageB } = await twoContexts(browser);
  await seedState(pageA, {
    titles: [
      makeTitle({ title: 'Duna 2', kind: 'filme', whereToWatch: 'Netflix', wantedBy: ['leonardo'] }),
    ],
  });
  await pageA.goto('/');
  await pageB.goto('/');

  const code = await createCentral(pageA, 'leonardo');
  await joinCentral(pageB, code, 'julia');
  await openTab(pageA, 'Filmes e séries');
  await openTab(pageB, 'Filmes e séries');

  // B recebeu o título com o valor antigo.
  const cardB = cardIn(listGroup(pageB, 'Só o Leo quer'), 'Duna 2');
  await expect(cardB.getByLabel('Onde assistir')).toHaveValue('Netflix');

  // A limpa o campo (salva por tecla) e sincroniza; B sincroniza depois.
  const cardA = cardIn(listGroup(pageA, 'Só o Leo quer'), 'Duna 2');
  await cardA.getByLabel('Onde assistir').fill('');
  await syncBoth(pageA, pageB);

  // B vê o campo vazio — o valor antigo não volta.
  await expect(cardB.getByLabel('Onde assistir')).toHaveValue('', { timeout: 20_000 });
});
