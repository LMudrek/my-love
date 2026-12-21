// Catálogo MCP (T2): paridade catálogo × sanitizador × domínio e
// schemas gerados. Módulos TS puros importados direto (type stripping).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  COLLECTIONS,
  COLLECTION_KEYS,
  FIELDS,
  TOOLS,
  publicToolDef,
  validateCampos,
} from '../../worker/src/mcp-catalog.ts';
import {
  COLLECTION_LIMITS,
  SANITIZERS,
  TOMBSTONE_KINDS,
} from '../../worker/src/validation.ts';
import { COLLECTIONS as DOMAIN_COLLECTIONS } from '../../src/app/domain/sync/collections.ts';

function sampleValue(def) {
  switch (def.kind) {
    case 'text':
      return def.name === 'title' || def.name === 'name' || def.name === 'destination'
        ? 'Exemplo'
        : 'texto';
    case 'link':
      return 'https://exemplo.com/item';
    case 'money':
      return 123.45;
    case 'date':
      return '2028-08-19';
    case 'time':
      return '18:30';
    case 'month':
      return '2026-12';
    case 'enum':
      return def.enumValues[def.enumValues.length - 1];
    case 'year':
      return 2024;
    default:
      return 'x';
  }
}

describe('paridade catálogo × domínio × sanitizador', () => {
  it('coleções, kinds e tetos batem com o domínio e com validation.ts', () => {
    assert.deepEqual(
      COLLECTIONS.map((c) => [c.key, c.kind, c.limit]),
      DOMAIN_COLLECTIONS.map((c) => [c.key, c.kind, c.limit]),
    );
    for (const def of COLLECTIONS) {
      assert.equal(COLLECTION_LIMITS[def.key], def.limit, def.key);
      assert.ok(TOMBSTONE_KINDS.includes(def.kind), def.kind);
    }
    assert.deepEqual([...COLLECTION_KEYS], DOMAIN_COLLECTIONS.map((c) => c.key));
  });

  it('todo campo que o catálogo aceita o sanitizador preserva', () => {
    for (const key of COLLECTION_KEYS) {
      const campos = {};
      for (const def of FIELDS[key]) campos[def.name] = sampleValue(def);
      const validated = validateCampos(key, campos, 'create');
      assert.equal(validated.error, undefined, `${key}: ${validated.error}`);
      const id =
        key === 'wedding' ? 'casamento-data' : key === 'incomes' ? 'renda-2026-12' : 'item-1';
      const clean = SANITIZERS[key]({
        id,
        createdAt: 1000,
        updatedAt: 1000,
        wantedBy: [],
        ...validated.values,
      });
      assert.ok(clean, `${key}: sanitizador descartou item válido do catálogo`);
      for (const def of FIELDS[key]) {
        assert.deepEqual(clean[def.name], campos[def.name], `${key}.${def.name}`);
      }
    }
  });

  it('enum inválido é erro estrito nomeando o campo (o PUT repararia)', () => {
    for (const key of COLLECTION_KEYS) {
      for (const def of FIELDS[key].filter((f) => f.kind === 'enum')) {
        const result = validateCampos(key, { [def.name]: 'valor-que-nao-existe' }, 'edit');
        assert.match(result.error, new RegExp(`"${def.name}"`), `${key}.${def.name}`);
      }
    }
  });

  it('campo fora da allowlist, id/carimbo e voto alheio são recusados', () => {
    for (const forbidden of ['id', 'createdAt', 'updatedAt', 'fieldAt', 'wantedBy', 'wantedAt', 'ratingJulia', '__proto__', 'constructor']) {
      const result = validateCampos('titles', { title: 'Duna', [forbidden]: 1 }, 'create');
      assert.match(result.error, /não é aceito/, forbidden);
    }
  });

  it('obrigatório ausente, tipo errado e data impossível nomeiam o campo', () => {
    assert.match(validateCampos('expenses', { title: 'Mercado' }, 'create').error, /"amountBRL"/);
    assert.match(
      validateCampos('expenses', { title: 'Mercado', amountBRL: '10', date: '2026-12-21', who: 'casal' }, 'create').error,
      /"amountBRL"/,
    );
    assert.match(
      validateCampos('agenda', { title: 'Dentista', date: '2026-02-30', type: 'compromisso' }, 'create').error,
      /"date"/,
    );
    assert.match(
      validateCampos('expenses', { title: 'Mercado', amountBRL: 0, date: '2026-12-21', who: 'casal' }, 'create').error,
      /"amountBRL"/,
    );
    assert.match(
      validateCampos('wishes', { title: 'Livro', who: 'julia', link: 'javascript:alert(1)', status: 'quero' }, 'create').error,
      /"link"/,
    );
  });

  it('padrões de criação e limpeza seguem a semântica do front', () => {
    const vendor = validateCampos('vendors', { name: 'Foto', status: 'cotando' }, 'create');
    assert.equal(vendor.values.service, '');
    assert.equal(vendor.values.totalBRL, null);
    assert.equal(vendor.values.dueDate, null);
    const title = validateCampos('titles', { title: 'Duna' }, 'create');
    assert.equal(title.values.kind, 'filme');
    assert.equal(title.values.status, 'quero');
    assert.ok(!('posterUrl' in title.values));
    const cleared = validateCampos('titles', { posterUrl: null, year: '' }, 'edit');
    assert.deepEqual(cleared.removeKeys.sort(), ['posterUrl', 'year']);
    const clearedVendor = validateCampos('vendors', { totalBRL: '', notes: null }, 'edit');
    assert.equal(clearedVendor.values.totalBRL, null);
    assert.equal(clearedVendor.values.notes, '');
  });
});

describe('tools do catálogo', () => {
  it('são 9, em ordem determinística, com schema fechado e anotações', () => {
    assert.deepEqual(
      TOOLS.map((t) => t.name),
      [
        'central_criar',
        'central_entrar',
        'central_codigo_novo',
        'central_resumo',
        'colecao_listar',
        'item_adicionar',
        'item_editar',
        'item_remover',
        'casamento_resumo',
      ],
    );
    for (const tool of TOOLS) {
      const pub = publicToolDef(tool);
      assert.equal(pub.inputSchema.type, 'object', tool.name);
      assert.equal(pub.inputSchema.additionalProperties, false, tool.name);
      assert.equal(pub.outputSchema.type, 'object', tool.name);
      assert.equal(pub.outputSchema.additionalProperties, false, tool.name);
      assert.equal(pub.annotations.openWorldHint, false, tool.name);
      assert.equal(typeof pub.annotations.readOnlyHint, 'boolean', tool.name);
      assert.equal(typeof pub.annotations.destructiveHint, 'boolean', tool.name);
      assert.equal(typeof pub.annotations.idempotentHint, 'boolean', tool.name);
      assert.ok(pub.title.length > 0 && pub.description.length > 20, tool.name);
    }
    const readOnly = TOOLS.filter((t) => t.annotations.readOnlyHint).map((t) => t.name);
    assert.deepEqual(readOnly, ['central_resumo', 'colecao_listar', 'casamento_resumo']);
  });

  it('schema de item tem ramo por coleção com os campos dela', () => {
    const add = TOOLS.find((t) => t.name === 'item_adicionar');
    assert.equal(add.inputSchema.oneOf.length, 10);
    const expenses = add.inputSchema.oneOf.find(
      (branch) => branch.properties.collection.const === 'expenses',
    );
    assert.deepEqual(expenses.properties.campos.required, ['title', 'amountBRL', 'date', 'who']);
    assert.equal(expenses.properties.campos.additionalProperties, false);
    assert.ok(!('wantedBy' in expenses.properties.campos.properties));
  });

  it('item_adicionar declara confirmado/simular (gate do upsert) em args e schemas', () => {
    const add = TOOLS.find((t) => t.name === 'item_adicionar');
    assert.ok(add.args.includes('confirmado'));
    assert.ok(add.args.includes('simular'));
    assert.ok('confirmado' in add.inputSchema.properties);
    assert.ok('simular' in add.inputSchema.properties);
    assert.ok('simulacao' in add.outputSchema.properties);
    assert.ok('preview' in add.outputSchema.properties);
    assert.match(add.description, /upsert sobre registro existente/);
    assert.match(add.description, /confirmado: true/);
  });
});

// Validador JSON Schema mínimo e estrito (subconjunto usado nos
// schemas das tools), para provar que cliente estrito aceita chamada
// válida: o schema de topo de `campos` declarava
// additionalProperties:false sem properties e recusava qualquer campo
// válido antes da chamada (lote corretivo pré-merge).
function validateStrict(schema, value) {
  if (schema.const !== undefined) return value === schema.const;
  if (schema.enum) return schema.enum.includes(value);
  // Keywords combinam (E lógico), como num validador de verdade:
  // oneOf/anyOf não substituem type/properties/additionalProperties.
  if (
    schema.oneOf &&
    schema.oneOf.filter((branch) => validateStrict(branch, value)).length !== 1
  ) {
    return false;
  }
  if (schema.anyOf && !schema.anyOf.some((branch) => validateStrict(branch, value))) {
    return false;
  }
  switch (schema.type) {
    case 'object': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
      for (const key of schema.required ?? []) {
        if (!(key in value)) return false;
      }
      for (const [key, entry] of Object.entries(value)) {
        const propertySchema = schema.properties?.[key];
        if (propertySchema) {
          if (!validateStrict(propertySchema, entry)) return false;
        } else if (schema.additionalProperties === false) {
          return false;
        } else if (
          schema.additionalProperties &&
          typeof schema.additionalProperties === 'object' &&
          !validateStrict(schema.additionalProperties, entry)
        ) {
          return false;
        }
      }
      return true;
    }
    case 'array':
      return (
        Array.isArray(value) &&
        value.every((entry) => !schema.items || validateStrict(schema.items, entry))
      );
    case 'string':
      return (
        typeof value === 'string' &&
        (schema.maxLength === undefined || value.length <= schema.maxLength) &&
        (schema.pattern === undefined || new RegExp(schema.pattern).test(value))
      );
    case 'number':
    case 'integer': {
      if (typeof value !== 'number') return false;
      if (schema.type === 'integer' && !Number.isInteger(value)) return false;
      if (schema.minimum !== undefined && value < schema.minimum) return false;
      if (schema.maximum !== undefined && value > schema.maximum) return false;
      if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) return false;
      return true;
    }
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      return true;
  }
}

describe('schema aceito por cliente JSON Schema estrito (lote corretivo)', () => {
  const tool = (name) => TOOLS.find((t) => t.name === name);

  it('chamada válida de item_adicionar/item_editar passa no schema', () => {
    assert.equal(
      validateStrict(tool('item_adicionar').inputSchema, {
        collection: 'titles',
        campos: { title: 'Duna 2', status: 'assistido', year: 2024 },
        marcadoPorMim: true,
        minhaNota: 5,
      }),
      true,
    );
    assert.equal(
      validateStrict(tool('item_adicionar').inputSchema, {
        collection: 'vendors',
        campos: {
          name: 'Foto',
          status: 'fechado',
          totalBRL: 16000,
          paidBRL: null,
          paidByLeonardoBRL: 2400,
          dueDate: '2028-07-19',
        },
      }),
      true,
    );
    assert.equal(
      validateStrict(tool('item_adicionar').inputSchema, {
        collection: 'expenses',
        campos: { title: 'Mercado', amountBRL: 10, date: '2026-12-21', who: 'casal' },
      }),
      true,
    );
    assert.equal(
      validateStrict(tool('item_editar').inputSchema, {
        collection: 'market',
        id: 'abc',
        campos: { status: 'no-carrinho' },
      }),
      true,
    );
    assert.equal(
      validateStrict(tool('item_editar').inputSchema, {
        collection: 'wedding',
        campos: { date: null },
      }),
      true,
    );
  });

  it('campo fora da allowlist e obrigatório ausente continuam recusados pelo schema', () => {
    assert.equal(
      validateStrict(tool('item_adicionar').inputSchema, {
        collection: 'titles',
        campos: { title: 'Duna', wantedBy: ['julia'] },
      }),
      false,
    );
    assert.equal(
      validateStrict(tool('item_adicionar').inputSchema, {
        collection: 'expenses',
        campos: { title: 'Mercado' },
      }),
      false,
    );
    assert.equal(
      validateStrict(tool('item_adicionar').inputSchema, {
        collection: 'titles',
        campos: { title: 'Duna' },
        coupleId: 'outra-central',
      }),
      false,
    );
  });

  it('schemas das demais tools aceitam chamada válida', () => {
    assert.equal(validateStrict(tool('central_criar').inputSchema, { person: 'julia' }), true);
    assert.equal(
      validateStrict(tool('central_entrar').inputSchema, { code: 'ABCD2345', person: 'julia' }),
      true,
    );
    assert.equal(validateStrict(tool('central_resumo').inputSchema, {}), true);
    assert.equal(
      validateStrict(tool('colecao_listar').inputSchema, { collection: 'market', limite: 10 }),
      true,
    );
    assert.equal(
      validateStrict(tool('item_remover').inputSchema, { collection: 'market', id: 'abc' }),
      true,
    );
  });
});
