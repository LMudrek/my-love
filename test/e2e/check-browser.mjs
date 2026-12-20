// Guard CI-only (AD-011): o E2E roda no GitHub Actions, onde o Chromium é
// instalado pelo workflow. Nesta máquina não há navegador e NENHUM script
// do projeto baixa um sozinho — se não houver binário, este script falha
// com a mensagem clara e o `npm run test:e2e` para aqui.
import fs from 'node:fs';

let executable = null;
try {
  const { chromium } = await import('@playwright/test');
  executable = chromium.executablePath();
} catch {
  executable = null;
}

if (!executable || !fs.existsSync(executable)) {
  console.error(
    'Os testes E2E rodam no GitHub Actions. Nesta máquina não há Chromium instalado e nenhum download é feito automaticamente. Para rodar localmente: `npx playwright install chromium`.',
  );
  process.exit(1);
}
