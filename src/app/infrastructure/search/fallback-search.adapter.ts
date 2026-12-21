import { TitleSearchResult } from '../../domain/catalog/title';
import { TitleSearchKind, TitleSearchPort } from '../../domain/ports/title-search.port';

/**
 * Busca com fallback de verdade (T13): tenta os provedores em ordem
 * (só os que cobrem o tipo pedido); o primeiro que responde vale,
 * inclusive [] (sem resultado não é falha). Se todos falharem,
 * relança o último erro — a UI mostra o role="alert" e oferece o
 * cadastro manual (REQ-13), em vez de fingir "nada encontrado".
 * Sem provedor para o tipo (ex.: filme sem TMDB), devolve [] e a UI
 * orienta o manual, como hoje.
 */
export class FallbackSearchAdapter implements TitleSearchPort {
  readonly name = 'fallback';
  readonly kinds = ['filme', 'serie'] as const;

  constructor(private readonly providers: TitleSearchPort[]) {}

  async search(query: string, kind: TitleSearchKind = 'todos'): Promise<TitleSearchResult[]> {
    const candidates = this.providers.filter(
      (p) => kind === 'todos' || (p.kinds as readonly string[]).includes(kind),
    );
    let lastError: unknown = null;
    for (const provider of candidates) {
      try {
        return await provider.search(query, kind);
      } catch (err) {
        lastError = err;
      }
    }
    if (lastError !== null) throw lastError;
    return [];
  }
}
