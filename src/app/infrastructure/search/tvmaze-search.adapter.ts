import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { TitleSearchResult } from '../../domain/catalog/title';
import { TitleSearchPort } from '../../domain/ports/title-search.port';

interface TvMazeSearchItem {
  show: {
    id: number;
    name: string;
    premiered?: string;
    image?: { medium?: string; original?: string };
    summary?: string;
  };
}

/**
 * TVMaze — https://api.tvmaze.com (adaptador da porta TitleSearchPort, T13)
 * Grátis, sem chave e sem cadastro. Limite: no mínimo 20 requisições a
 * cada 10 segundos por IP (429 acima disso). Licença CC BY-SA — creditar
 * a TVMaze ao exibir os dados. Cobre SÉRIES apenas, não filmes.
 * Falha propaga (sem catchError): o fallback tenta o próximo provedor
 * e, sem nenhum, a UI mostra o role="alert" (REQ-13).
 */
export class TvMazeSearchAdapter implements TitleSearchPort {
  readonly name = 'TVMaze';
  readonly kinds = ['serie'] as const;

  private static readonly BASE_URL = 'https://api.tvmaze.com';

  constructor(private readonly http: HttpClient) {}

  async search(query: string): Promise<TitleSearchResult[]> {
    const q = query.trim();
    if (!q) return [];
    const items = await firstValueFrom(
      this.http.get<TvMazeSearchItem[]>(`${TvMazeSearchAdapter.BASE_URL}/search/shows`, {
        params: { q },
      }),
    );
    return items.map((item) => {
      const show = item.show;
      return {
        externalId: `tvmaze:${show.id}`,
        title: show.name,
        kind: 'serie' as const,
        year: show.premiered ? Number(show.premiered.slice(0, 4)) : undefined,
        posterUrl: show.image?.medium ?? show.image?.original,
        synopsis: stripHtml(show.summary),
        source: 'tvmaze' as const,
      } satisfies TitleSearchResult;
    });
  }
}

function stripHtml(html?: string): string | undefined {
  if (!html) return undefined;
  const text = html.replace(/<[^>]*>/g, '').trim();
  return text || undefined;
}
