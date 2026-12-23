import { test, expect, Page, TestInfo } from '@playwright/test';
import {
  makeAgenda,
  makeMarket,
  makeRole,
  makeTitle,
  makeTrip,
  makeVendor,
  makeWish,
  seedSession,
  seedState,
} from './helpers/state';

/**
 * Auditoria visual de layout (pedido de Leonardo, 21/12/2026): percorre
 * as 10 abas em desktop e mobile com dados realistas e estressantes
 * (nomes longos, valores com centavos, muitos itens, prazos vencidos),
 * fotografa cada aba e os estados expandidos, e falha se houver
 * overflow horizontal, botões sobrepostos, alvo <44px ou texto
 * estourando a própria caixa. Os prints sobem como artefato
 * `audit-screenshots` do CI — são a evidência, não a asserção.
 *
 * A sessão é uma central descartável criada na hora contra o Worker
 * live (mesmo caminho dos testes de central); a sessão real do casal
 * nunca é tocada.
 */

// Worker local via proxy do serve.mjs (zero produção no E2E).
const WORKER = 'http://localhost:4200';
const LONG =
  'Observação bem longa para estressar o card: confirmar horário de chegada, ' +
  'lista de equipamentos, quem leva o quê, condições de cancelamento, reajuste ' +
  'anual pelo índice combinado e contato de emergência no dia do evento.';

const TABS = [
  'Início',
  'Filmes e séries',
  'Rolês',
  'Agenda',
  'Casamento',
  'Viagens',
  'Desejos',
  'Mercado',
  'Renda',
  'Gastos',
] as const;

async function seedStress(page: Page): Promise<void> {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const vendor = (
    name: string,
    service: string,
    totalBRL: number,
    paidBRL: number | null,
    leo: number | null,
    ju: number | null,
    estimatedBRL: number,
    dueDate: string | null,
    status: string,
  ) =>
    makeVendor({
      name,
      service,
      contact: 'contato@fornecedor-exemplo.com.br',
      totalBRL,
      paidBRL,
      paidByLeonardoBRL: leo,
      paidByJuliaBRL: ju,
      estimatedBRL,
      dueDate,
      notes: LONG,
      status,
    });
  await seedState(page, {
    titles: [
      makeTitle({
        title: 'Um Filme Com Um Título Extremamente Comprido Que Não Cabe Em Uma Linha Só',
        kind: 'filme',
        synopsis: LONG,
        whereToWatch: 'Streaming Exemplo Premium',
        wantedBy: ['leonardo', 'julia'],
        status: 'quero',
      }),
      makeTitle({
        title: 'A Série Que Todo Mundo Recomendou Para Assistirmos Juntos',
        kind: 'serie',
        synopsis: LONG,
        wantedBy: ['leonardo', 'julia'],
        status: 'assistindo',
        ratingLeonardo: 5,
        ratingJulia: 4,
      }),
      makeTitle({
        title: 'Clássico Revisitado',
        kind: 'filme',
        wantedBy: ['leonardo'],
        status: 'assistido',
        ratingLeonardo: 4,
        ratingJulia: 5,
      }),
      makeTitle({
        title: 'Documentário Sobre Viagens Pelo Litoral Brasileiro Inteiro',
        kind: 'serie',
        wantedBy: ['julia'],
        status: 'quero',
      }),
    ],
    roles: [
      makeRole({
        title: 'Jantar naquele restaurante novo do centro com reserva antecipada',
        type: 'jantar',
        place: 'Restaurante Exemplo, Rua das Flores, 1234',
        costBRL: 450.9,
        date: '2026-12-27',
        wantedBy: ['leonardo', 'julia'],
        status: 'ideia',
      }),
      makeRole({
        title: 'Piquenique no parque ao pôr do sol com cesta completa',
        type: 'ao ar livre',
        place: 'Parque Exemplo',
        costBRL: 89.99,
        wantedBy: ['leonardo'],
        status: 'fazendo',
      }),
      makeRole({
        title: 'Noite de jogos de tabuleiro em casa com amigos próximos',
        type: 'em casa',
        place: 'Casa',
        costBRL: 0,
        date: '2026-12-20',
        wantedBy: ['leonardo', 'julia'],
        status: 'feito',
      }),
    ],
    agenda: [
      makeAgenda({
        title: 'Degustação do buffet com a cerimonialista e os pais dos dois',
        date: today,
        time: '19:30',
        type: 'casamento',
      }),
      makeAgenda({
        title: 'Aniversário da mãe da Júlia com almoço em família',
        date: today,
        time: '12:00',
        type: 'aniversario',
      }),
      makeAgenda({
        title: 'Reunião de alinhamento do casamento com todo o time',
        date: today,
        time: '09:00',
        type: 'casamento',
      }),
      makeAgenda({
        title: 'Prova do vestido com a mãe e as madrinhas convidadas',
        date: '2027-01-10',
        time: '15:00',
        type: 'casamento',
      }),
    ],
    wedding: [
      {
        id: 'casamento-data',
        date: '2028-08-19',
        estimatedTotalBRL: 246655,
        createdAt: now,
        updatedAt: now,
      },
    ],
    vendors: [
      vendor('Fotografia Aurora & Filhos Produções', 'Fotografia e ensaio completo', 18999.9, 5699.97, 2849.99, 2849.98, 13500, '2026-12-01', 'fechado'),
      vendor('Espaço Jardim das Hortênsias', 'Local da recepção, 120 convidados', 34500, 6900, 6900, 0, 28000, '2026-12-30', 'fechado'),
      vendor('Cerimonial Sonhos Compartilhados', 'Produção e cerimonial', 14725, 7362.5, 3681.25, 3681.25, 14725, '2028-07-19', 'fechado'),
      vendor('Vídeo Memória Viva', 'Filmagem', 13000, 6500, 6500, 0, 9000, '2028-07-20', 'fechado'),
      vendor('DJ Noite Inteira', 'DJ das 19h às 04h', 11970, 5985, 5985, 0, 11000, null, 'fechado'),
      vendor('Beleza da Noiva e Acompanhantes', 'Maquiagem e cabelo', 7120, 2135, 0, 2135, 6500, '2028-08-09', 'fechado'),
      vendor('Quarteto de Cordas da Cerimônia', 'Músicos da cerimônia', 3420, 1710, 1710, 0, 2600, '2028-08-09', 'fechado'),
      vendor('Igreja', 'Cerimônia', 3000, 3000, 3000, 0, 3000, null, 'fechado'),
      vendor('Buffet Sabor de Família Gastronomia para Eventos', 'Buffet completo', 21999.99, null, null, null, 15600, null, 'cotando'),
    ],
    trips: [
      makeTrip({ destination: 'Praia do Rosa e arredores do litoral catarinense', country: 'Brasil', date: '2027-04-02', budgetBRL: 4500.9, status: 'planejada' }),
      makeTrip({ destination: 'Foz do Iguaçu', country: 'Brasil', date: '2026-12-29', budgetBRL: 12345.67, status: 'planejada' }),
      makeTrip({ destination: 'Lisboa e Porto', country: 'Portugal', budgetBRL: 28999.99, status: 'desejada' }),
      makeTrip({ destination: 'Curitiba', country: 'Brasil', date: '2026-11-15', budgetBRL: 800, status: 'feita' }),
    ],
    wishes: [
      makeWish({ title: 'Bicicleta urbana para passearmos juntos nos fins de semana', who: 'casal', priceBRL: 3499.9, status: 'quero' }),
      makeWish({ title: 'Cafeteira espresso com vaporizador de leite profissional', who: 'casal', priceBRL: 1899.99, status: 'quero' }),
      makeWish({ title: 'Tênis de corrida novo para a meia maratona', who: 'leonardo', priceBRL: 899.9, status: 'quero' }),
      makeWish({ title: 'Vestido de festa para o casamento da prima', who: 'julia', priceBRL: 649.99, status: 'adquirido' }),
    ],
    market: [
      makeMarket({ title: 'Café em grãos torra média especial', quantity: '1 kg', note: 'O da embalagem marrom, não o preto', status: 'para-comprar' }),
      makeMarket({ title: 'Azeite de oliva extravirgem primeira prensagem a frio', quantity: '500 ml', note: 'Só se estiver em promoção', status: 'para-comprar' }),
      makeMarket({ title: 'Queijo parmesão ralado na hora', quantity: '300 g', note: 'Para o risoto de sexta', status: 'no-carrinho' }),
      makeMarket({ title: 'Papel higiênico folha dupla', quantity: '24 rolos', status: 'para-comprar' }),
    ],
    incomes: [10, 11, 12].map((m) => ({
      id: `renda-2026-${m}`,
      month: `2026-${m}`,
      incomeJuliaBRL: 9876.54,
      incomeLeonardoBRL: 15432.1,
      savedTogetherBRL: 3456.78,
      createdAt: now,
      updatedAt: now,
    })),
    expenses: [
      { id: 'g1', title: 'Mercado da semana com itens da ceia de Natal da família', amountBRL: 1234.56, date: today, who: 'casal', createdAt: now, updatedAt: now },
      { id: 'g2', title: 'Parcela do local do casamento vencendo dia trinta', amountBRL: 1120, date: today, who: 'leonardo', createdAt: now, updatedAt: now },
      { id: 'g3', title: 'Presentes de Natal para os pais e padrinhos dos dois', amountBRL: 876.54, date: today, who: 'julia', createdAt: now, updatedAt: now },
      { id: 'g4', title: 'Conta de luz e internet do apartamento somadas', amountBRL: 432.1, date: today, who: 'casal', createdAt: now, updatedAt: now },
    ],
  });
  void month;
}

async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1) {
      problems.push(
        `overflow horizontal da página: ${document.documentElement.scrollWidth} > ${window.innerWidth}`,
      );
    }
    const visible = (el: HTMLElement): boolean => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      return typeof el.checkVisibility === 'function'
        ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        : getComputedStyle(el).visibility !== 'hidden';
    };
    // Diálogo modal cobre a página por desenho: com alertdialog
    // aberto, sobreposição só conta entre controles dele.
    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]');
    const scope = dialog && visible(dialog) ? dialog : document;
    const controls = [...scope.querySelectorAll<HTMLElement>('button, summary, a')].filter(
      (el) => !el.classList.contains('skip-link') && visible(el),
    );
    for (const el of controls) {
      const rect = el.getBoundingClientRect();
      if (rect.height < 44) {
        problems.push(`alvo baixo (${Math.round(rect.height)}px): ${el.textContent?.trim().slice(0, 40)}`);
      }
    }
    for (let i = 0; i < controls.length; i++) {
      for (let j = i + 1; j < controls.length; j++) {
        const a = controls[i];
        const b = controls[j];
        if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const overlapX = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const overlapY = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (overlapX > 2 && overlapY > 2) {
          problems.push(
            `sobrepostos: "${a.textContent?.trim().slice(0, 30)}" x "${b.textContent?.trim().slice(0, 30)}"`,
          );
        }
      }
    }
    // Texto estourando a própria caixa (sem rolagem intencional):
    // ignora navegação de abas (rolagem horizontal por desenho),
    // sinopse com clamp e campos de formulário.
    const texts = [...document.querySelectorAll<HTMLElement>('h2, h3, h4, p, li, td, th, label, .badge')].filter(visible);
    for (const el of texts) {
      if (el.closest('.tabs') || el.classList.contains('synopsis')) continue;
      if (el.scrollWidth > el.clientWidth + 2) {
        problems.push(
          `texto estourando (${el.scrollWidth}>${el.clientWidth}): ${el.textContent?.trim().slice(0, 50)}`,
        );
      }
    }
    // Campo nunca estoura o pai nem a viewport (input date do iOS
    // Safari, print de Leonardo 21/12/2026).
    const fields = [...document.querySelectorAll<HTMLElement>('input, select, textarea')].filter(visible);
    for (const el of fields) {
      const rect = el.getBoundingClientRect();
      const parent = el.parentElement?.getBoundingClientRect();
      if (rect.right > window.innerWidth + 1 || rect.left < -1) {
        problems.push(`campo fora da viewport: ${el.getAttribute('name') ?? el.tagName}`);
      }
      if (parent && (rect.right > parent.right + 2 || rect.left < parent.left - 2)) {
        problems.push(`campo estourando o pai: ${el.getAttribute('name') ?? el.tagName}`);
      }
    }
    // Respiro mínimo entre blocos: formulário e botão de adicionar
    // solto nunca colados no vizinho (botão colado, 21/12/2026).
    const blocks = [...document.querySelectorAll<HTMLElement>('form.form, .add-vendor')].filter(visible);
    for (const el of blocks) {
      const rect = el.getBoundingClientRect();
      const prev = el.previousElementSibling as HTMLElement | null;
      const next = el.nextElementSibling as HTMLElement | null;
      if (prev && visible(prev)) {
        const gap = rect.top - prev.getBoundingClientRect().bottom;
        if (gap < 12) problems.push(`respiro acima de ${Math.round(gap)}px: ${el.className}`);
      }
      if (next && visible(next)) {
        const gap = next.getBoundingClientRect().top - rect.bottom;
        if (gap < 12) problems.push(`respiro abaixo de ${Math.round(gap)}px: ${el.className}`);
      }
    }
    return problems;
  });
}

async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  const path = `test-results/audit/${name}.png`;
  await page.screenshot({ path, fullPage: true });
  await info.attach(name, { path, contentType: 'image/png' });
}

for (const viewport of [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test(`Auditoria visual das 10 abas com dados estressantes (${viewport.name})`, async ({
    page,
    request,
  }, info) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    // Central descartável própria da auditoria (sessão real intocada).
    const created = await request.post(`${WORKER}/api/couple`, {
      headers: { Origin: 'http://localhost:4200' },
      data: { person: 'leonardo' },
    });
    expect(created.ok()).toBeTruthy();
    const couple = (await created.json()) as {
      coupleId: string;
      memberToken: string;
      code: string;
    };
    await seedSession(page, {
      coupleId: couple.coupleId,
      memberToken: couple.memberToken,
      person: 'leonardo',
      code: couple.code,
    });
    await seedStress(page);
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Início', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const slug = (tab: string) =>
      tab
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z]+/g, '-');

    for (const tab of TABS) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      await expect(page.getByRole('button', { name: tab, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await page.waitForTimeout(300);
      await shot(page, info, `${viewport.name}-${slug(tab)}`);
      const problems = await layoutProblems(page);
      expect(problems, `problemas de layout em ${tab} (${viewport.name})`).toEqual([]);
    }

    // Estados expandidos: painel Central aberto.
    await page.getByText('Central', { exact: true }).first().click();
    await page.waitForTimeout(300);
    await shot(page, info, `${viewport.name}-central-aberta`);
    expect(await layoutProblems(page), `layout com Central aberta (${viewport.name})`).toEqual([]);
    await page.getByText('Central', { exact: true }).first().click();

    // Casamento: engrenagem, card expandido, formulário e diálogo.
    await page.getByRole('button', { name: 'Casamento', exact: true }).click();
    await page.getByRole('button', { name: 'Configurar casamento' }).click();
    await page.waitForTimeout(300);
    await shot(page, info, `${viewport.name}-casamento-engrenagem`);
    expect(await layoutProblems(page), `layout engrenagem (${viewport.name})`).toEqual([]);
    await page.getByRole('button', { name: 'Configurar casamento' }).click();

    const firstCard = page.locator('app-vendor-card').first();
    await firstCard.getByRole('button', { name: /Mais detalhes/ }).click();
    await page.waitForTimeout(300);
    await shot(page, info, `${viewport.name}-casamento-card-expandido`);
    expect(await layoutProblems(page), `layout card expandido (${viewport.name})`).toEqual([]);

    await firstCard.getByRole('button', { name: 'Apagar', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, info, `${viewport.name}-casamento-dialogo-apagar`);
    expect(await layoutProblems(page), `layout diálogo apagar (${viewport.name})`).toEqual([]);
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();

    await page.getByRole('button', { name: 'Adicionar fornecedor' }).first().click();
    await page.waitForTimeout(300);
    await shot(page, info, `${viewport.name}-casamento-formulario`);
    expect(await layoutProblems(page), `layout formulário (${viewport.name})`).toEqual([]);
  });
}
