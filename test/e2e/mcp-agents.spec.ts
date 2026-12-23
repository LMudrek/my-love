import { test, expect } from '@playwright/test';
import { createCentral } from './helpers/central';

// Ciclo do token MCP pela UI (REQ-HARD-28/29): emitir atrás da faixa
// Central → usar no /mcp → revogar → 401, em central descartável.
// O E2E fala com o Worker live: antes do deploy do endurecimento a
// rota de gestão ainda não existe e o teste pula (mesmo padrão de
// probe do contrato); depois do deploy ele prova o ciclo inteiro.
// Worker local via proxy do serve.mjs (zero produção no E2E).
const WORKER = 'http://localhost:4200';

async function mcpResumo(token: string): Promise<number> {
  const res = await fetch(`${WORKER}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'central-do-casal-e2e/1.0',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'central_resumo', arguments: {} },
    }),
  });
  return res.status;
}

test('Agentes (MCP): emitir, usar, revogar e o token morre', async ({ page }) => {
  await page.goto('/');
  await createCentral(page, 'leonardo');

  // Probe: gestão de token já está no Worker live?
  const memberToken = await page.evaluate(() => {
    const raw = localStorage.getItem('central-do-casal-couple-v1');
    return raw ? (JSON.parse(raw) as { memberToken: string }).memberToken : '';
  });
  const probe = await fetch(`${WORKER}/api/mcp-tokens`, {
    headers: { Authorization: `Bearer ${memberToken}` },
  });
  test.skip(probe.status === 404, 'Worker live ainda sem gestão de token MCP');

  // Recarrega para a faixa compacta (a faixa não cresce com a seção).
  await page.reload();
  const compactBar = page.locator('.compact-bar');
  await expect(compactBar).toBeVisible();
  const barHeight = (await compactBar.boundingBox())?.height ?? 0;
  expect(barHeight).toBeLessThan(90);

  await page.getByText('Central', { exact: true }).click();
  await page.getByText('Agentes (MCP)', { exact: true }).click();

  const label = `Agente <b>E2E</b> ${Date.now()}`;
  await page.getByLabel('Nome do agente').fill(label);
  await page.getByLabel('Só olhar (leitura)').check();
  await page.getByRole('button', { name: 'Emitir token para agente' }).click();

  const tokenValue = page.locator('.token-value');
  await expect(tokenValue).toBeVisible();
  const token = (await tokenValue.textContent())?.trim() ?? '';
  expect(token).toMatch(/^mcp_[A-Za-z0-9_-]{43}$/);
  await expect(page.getByText('não aparece de novo')).toBeVisible();

  // O valor não persiste: nada no localStorage contém o token.
  const stored = await page.evaluate(() =>
    Object.values(localStorage).join('\n'),
  );
  expect(stored).not.toContain(token);

  // Listagem mostra o token ativo, sem o valor.
  const item = page.locator('.token-item', { hasText: label });
  await expect(item).toBeVisible();
  await expect(item).toContainText('só olha');
  await expect(item).toContainText('ativo');
  await expect(item).not.toContainText(token);
  // Label com HTML renderiza escapado, nunca como marcação.
  await expect(item.locator('b')).toHaveCount(0);

  // Usar: o token funciona no /mcp.
  expect(await mcpResumo(token)).toBe(200);

  // Esconder apaga o valor da tela.
  await page.getByRole('button', { name: 'Já guardei, esconder' }).click();
  await expect(page.locator('.token-value')).toHaveCount(0);

  // Revogar com o diálogo próprio do app.
  await page.getByRole('button', { name: `Revogar token ${label}` }).click();
  await page.getByRole('button', { name: 'Revogar token', exact: true }).click();
  await expect(item).toContainText('revogado');

  // Revogado morre na hora.
  expect(await mcpResumo(token)).toBe(401);
});
