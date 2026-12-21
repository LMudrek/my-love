import { test, expect } from '@playwright/test';

/** Código aleatório válido (8 caracteres do alfabeto sem 0/O/1/I). */
function randomCode(): string {
  // Mesmo alfabeto do app (sem 0/O/1/I/L): código com L é inválido
  // na UI e o botão nem habilita — flake real visto no CI da fase
  // Observability (código sorteado com L, timeout de 30 s no clique).
  const charset = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += charset[Math.floor(Math.random() * charset.length)];
  }
  return code;
}

test('Código de convite inexistente', async ({ page }) => {
  // Código aleatório por execução: à prova de re-runs no mesmo IP/janela.
  const code = randomCode();
  await page.goto('/');

  await page.getByLabel('Júlia', { exact: true }).check();
  await page.getByRole('button', { name: 'Já tenho um código' }).click();
  await page.getByLabel('Código de convite').fill(code);
  await page.getByRole('button', { name: 'Entrar com código' }).click();

  await expect(page.getByRole('alert')).toHaveText(
    'Não encontrei essa central. Confira o código e tente de novo.',
  );
  await page.getByRole('button', { name: 'Criar uma central' }).click();
  await expect(page.getByRole('button', { name: 'Criar nossa central' })).toBeVisible();

  // Sem sessão salva.
  const session = await page.evaluate(() =>
    localStorage.getItem('central-do-casal-couple-v1'),
  );
  expect(session).toBeNull();
});

test('Código errado muitas vezes mostra rate limit 429', async ({ page }) => {
  // 11 requests reais ao Worker: o timeout padrão de 30 s estourava
  // com o botão ainda desabilitado (busy) no meio do loop.
  test.setTimeout(90_000);
  const code = randomCode();
  await page.goto('/');

  await page.getByLabel('Júlia', { exact: true }).check();
  for (let attempt = 1; attempt <= 11; attempt++) {
    await page.getByRole('button', { name: 'Já tenho um código' }).click();
    await page.getByLabel('Código de convite').fill(code);
    const joinButton = page.getByRole('button', { name: 'Entrar com código' });
    await expect(joinButton).toBeEnabled();
    const responded = page.waitForResponse(
      (res) => res.url().includes('/api/couple/join'),
      { timeout: 15_000 },
    );
    await joinButton.click();
    await responded;
    if (attempt < 11) {
      await expect(page.getByRole('alert')).toHaveText(
        'Não encontrei essa central. Confira o código e tente de novo.',
      );
    } else {
      await expect(page.getByRole('alert')).toHaveText(
        'Muitas tentativas — aguarde alguns minutos e tente de novo.',
      );
    }
  }
});
