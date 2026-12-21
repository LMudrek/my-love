// Módulo puro do token MCP (T1, REQ-HARD-01/03/12/13/23): formato,
// validação da emissão, escopos fail-closed, matriz tool × escopo e
// decisão de confirmação.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FINANCIAL_FIELDS,
  editRequiresConfirmation,
  generateMcpToken,
  hasScope,
  isMcpTokenFormat,
  looksLikeMcpToken,
  parseStoredScopes,
  requiredScopeForTool,
  validateMcpTokenInput,
} from '../../worker/src/mcp-token.ts';
import { TOOLS, SERVER_INSTRUCTIONS } from '../../worker/src/mcp-catalog.ts';

describe('formato do token MCP (REQ-HARD-01)', () => {
  it('mcp_ + 43 caracteres base64url de 32 bytes', () => {
    const token = generateMcpToken();
    assert.match(token, /^mcp_[A-Za-z0-9_-]{43}$/);
    assert.equal(isMcpTokenFormat(token), true);
    assert.notEqual(generateMcpToken(), generateMcpToken());
  });

  it('bytes determinísticos provam o base64url sem padding', () => {
    const zeros = generateMcpToken(() => new Uint8Array(32));
    assert.equal(zeros, `mcp_${'A'.repeat(43)}`);
    const full = generateMcpToken(() => new Uint8Array(32).fill(0xff));
    assert.equal(full, `mcp_${'_'.repeat(42)}8`);
  });

  it('fora do formato não é token MCP; prefixo roteia', () => {
    for (const bad of [
      'mcp_curto',
      `mcp_${'A'.repeat(42)}`,
      `mcp_${'A'.repeat(44)}`,
      `mcp_${'A'.repeat(42)}+`,
      `mcp_${'A'.repeat(42)}=`,
      'tok-de-membro',
      '',
      null,
      42,
    ]) {
      assert.equal(isMcpTokenFormat(bad), false, String(bad));
    }
    assert.equal(looksLikeMcpToken('mcp_qualquer'), true);
    assert.equal(looksLikeMcpToken('uuid-uuid'), false);
  });
});

describe('validação da emissão (REQ-HARD-03)', () => {
  it('aceita label, escopos e validade; padrão 30 dias', () => {
    const ok = validateMcpTokenInput({ label: ' Muse do Leo ', scopes: ['leitura'] });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.value, {
      label: 'Muse do Leo',
      scopes: ['leitura'],
      validityDays: 30,
    });
    const both = validateMcpTokenInput({
      label: 'Agente',
      scopes: ['escrita', 'leitura'],
      validityDays: 90,
    });
    assert.deepEqual(both.value.scopes, ['leitura', 'escrita']);
    assert.equal(both.value.validityDays, 90);
    assert.equal(
      validateMcpTokenInput({ label: 'A', scopes: ['escrita'], validityDays: 1 }).ok,
      true,
    );
  });

  it('recusa nomeando o campo: label, scopes, validityDays', () => {
    const cases = [
      [{ scopes: ['leitura'] }, 'label'],
      [{ label: '   ', scopes: ['leitura'] }, 'label'],
      [{ label: 'x'.repeat(61), scopes: ['leitura'] }, 'label'],
      [{ label: 'A' }, 'scopes'],
      [{ label: 'A', scopes: [] }, 'scopes'],
      [{ label: 'A', scopes: ['admin'] }, 'scopes'],
      [{ label: 'A', scopes: ['leitura', 'leitura'] }, 'scopes'],
      [{ label: 'A', scopes: 'leitura' }, 'scopes'],
      [{ label: 'A', scopes: ['leitura'], validityDays: 0 }, 'validityDays'],
      [{ label: 'A', scopes: ['leitura'], validityDays: 91 }, 'validityDays'],
      [{ label: 'A', scopes: ['leitura'], validityDays: 1.5 }, 'validityDays'],
      [{ label: 'A', scopes: ['leitura'], validityDays: '30' }, 'validityDays'],
      [null, 'label'],
      ['texto', 'label'],
    ];
    for (const [body, field] of cases) {
      const result = validateMcpTokenInput(body);
      assert.equal(result.ok, false, JSON.stringify(body));
      assert.equal(result.field, field, JSON.stringify(body));
      assert.match(result.message, new RegExp(`"${field}"`));
    }
  });

  it('person/coupleId no corpo são ignorados, nunca obedecidos', () => {
    const ok = validateMcpTokenInput({
      label: 'Agente',
      scopes: ['leitura'],
      person: 'julia',
      coupleId: 'outra-central',
    });
    assert.equal(ok.ok, true);
    assert.ok(!('person' in ok.value));
    assert.ok(!('coupleId' in ok.value));
  });
});

describe('escopos gravados fail-closed (REQ-HARD-10/12)', () => {
  it('parse da lista gravada', () => {
    assert.deepEqual([...parseStoredScopes('leitura')], ['leitura']);
    assert.deepEqual([...parseStoredScopes('leitura,escrita')].sort(), [
      'escrita',
      'leitura',
    ]);
    assert.deepEqual([...parseStoredScopes('escrita')], ['escrita']);
  });

  it('desconhecido, vazio ou nulo = nenhum escopo', () => {
    for (const stored of ['', 'admin', 'leitura,admin', 'LEITURA', ' leitura', null, undefined]) {
      assert.equal(parseStoredScopes(stored).size, 0, String(stored));
    }
  });

  it('escrita implica leitura; leitura não escreve', () => {
    assert.equal(hasScope(new Set(['escrita']), 'leitura'), true);
    assert.equal(hasScope(new Set(['escrita']), 'escrita'), true);
    assert.equal(hasScope(new Set(['leitura']), 'leitura'), true);
    assert.equal(hasScope(new Set(['leitura']), 'escrita'), false);
    assert.equal(hasScope(new Set(), 'leitura'), false);
  });
});

describe('matriz tool × escopo (REQ-HARD-13/14)', () => {
  it('leitura, escrita, member-only e bootstrap', () => {
    for (const tool of ['central_resumo', 'colecao_listar', 'casamento_resumo']) {
      assert.equal(requiredScopeForTool(tool), 'leitura', tool);
    }
    for (const tool of ['item_adicionar', 'item_editar', 'item_remover']) {
      assert.equal(requiredScopeForTool(tool), 'escrita', tool);
    }
    assert.equal(requiredScopeForTool('central_codigo_novo'), 'member-only');
    assert.equal(requiredScopeForTool('central_criar'), null);
    assert.equal(requiredScopeForTool('central_entrar'), null);
    assert.equal(requiredScopeForTool('tool_inventada'), 'member-only');
    // A matriz cobre exatamente as 9 tools do catálogo.
    for (const tool of TOOLS) {
      assert.notEqual(requiredScopeForTool(tool.name), undefined, tool.name);
    }
  });

  it('schemas expõem mcpToken e confirmado; descrições são honestas', () => {
    for (const tool of TOOLS) {
      assert.ok('mcpToken' in tool.inputSchema.properties, tool.name);
    }
    const remover = TOOLS.find((t) => t.name === 'item_remover');
    assert.ok('confirmado' in remover.inputSchema.properties);
    assert.ok('simular' in remover.inputSchema.properties);
    assert.ok('esperadoAtualizadoEm' in remover.inputSchema.properties);
    assert.match(remover.description, /não prova que um humano confirmou/);
    assert.match(SERVER_INSTRUCTIONS, /revogável/);
    assert.match(SERVER_INSTRUCTIONS, /legado em deprecação/);
    const criar = TOOLS.find((t) => t.name === 'central_criar');
    assert.ok('mcpToken' in criar.outputSchema.properties);
    assert.ok(criar.outputSchema.required.includes('mcpToken'));
  });
});

describe('confirmação exigida na edição (REQ-HARD-23)', () => {
  it('campo financeiro da lista fechada exige', () => {
    assert.deepEqual(FINANCIAL_FIELDS.vendors, [
      'totalBRL',
      'paidBRL',
      'paidByLeonardoBRL',
      'paidByJuliaBRL',
      'estimatedBRL',
    ]);
    assert.equal(editRequiresConfirmation('vendors', { paidBRL: 10 }), true);
    assert.equal(editRequiresConfirmation('expenses', { amountBRL: 10 }), true);
    assert.equal(editRequiresConfirmation('incomes', { savedTogetherBRL: 10 }), true);
    assert.equal(editRequiresConfirmation('wedding', { estimatedTotalBRL: 10 }), true);
    assert.equal(editRequiresConfirmation('roles', { costBRL: 10 }), true);
    assert.equal(editRequiresConfirmation('wishes', { priceBRL: 10 }), true);
    assert.deepEqual(FINANCIAL_FIELDS.trips, ['budgetBRL']);
    assert.equal(editRequiresConfirmation('trips', { budgetBRL: 10 }), true);
  });

  it('limpar campo exige; edição comum não', () => {
    assert.equal(editRequiresConfirmation('titles', { posterUrl: null }), true);
    assert.equal(editRequiresConfirmation('vendors', { notes: '' }), true);
    assert.equal(editRequiresConfirmation('titles', {}), false);
    assert.equal(editRequiresConfirmation('titles', { title: 'Duna' }), false);
    assert.equal(editRequiresConfirmation('vendors', { name: 'Foto' }), false);
    
  });
});
