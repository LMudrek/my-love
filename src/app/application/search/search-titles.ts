import { TitleKind, TitleSearchResult } from '../../domain/catalog/title';
import { TitleSearchPort } from '../../domain/ports/title-search.port';

/**
 * Caso de uso de busca de títulos (T15): normaliza a consulta e delega
 * à porta (fallback entre provedores mora no adaptador, T13). Se todos
 * os provedores falharem, o erro propaga — a UI mostra o role="alert" e
 * oferece o cadastro manual (REQ-09, REQ-13); o gancho onError só
 * registra telemetria, nunca engole o erro.
 */
export interface SearchTitlesDeps {
  searchPort: TitleSearchPort;
  onError?: (error: unknown) => void;
}

export async function searchTitles(
  deps: SearchTitlesDeps,
  query: string,
  kind: TitleKind | 'todos' = 'todos',
): Promise<TitleSearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  try {
    return await deps.searchPort.search(q, kind);
  } catch (err) {
    deps.onError?.(err);
    throw err;
  }
}
