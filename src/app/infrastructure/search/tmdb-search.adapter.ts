import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { TitleSearchResult } from '../../domain/catalog/title';
import { TitleSearchPort } from '../../domain/ports/title-search.port';

/**
 * TMDB — https://www.themoviedb.org (adaptador da porta TitleSearchPort, T13)
 * DESATIVADO por enquanto: precisa de uma chave gratuita (conta em
 * themoviedb.org → Settings → API). NÃO inventar chave: sem chave, este
 * adaptador não é registrado e a busca usa só TVMaze + cadastro manual.
 * A T25 liga com token de leitura v4 no header quando houver chave.
 *
 * Grátis para uso não comercial, com atribuição ao TMDB.
 * Limite aproximado: 40 requisições por segundo. Filmes + séries, com
 * sinopse em pt-BR e pôster.
 */
export class TmdbSearchAdapter implements TitleSearchPort {
  readonly name = 'TMDB';
  readonly kinds = ['filme', 'serie'] as const;

  private static readonly BASE_URL = 'https://api.themoviedb.org/3';

  /** Definir antes de usar: adapter.setApiKey(environment.tmdbApiKey). */
  private apiKey = '';

  constructor(private readonly http: HttpClient) {}

  setApiKey(key: string): void {
    this.apiKey = key.trim();
  }

  async search(query: string): Promise<TitleSearchResult[]> {
    if (!this.apiKey) {
      throw new Error('TMDB sem chave configurada.');
    }
    const q = query.trim();
    if (!q) return [];
    const res = await firstValueFrom(
      this.http.get<{
        results: Array<{
          id: number;
          title?: string;
          name?: string;
          media_type: 'movie' | 'tv';
          release_date?: string;
          first_air_date?: string;
          poster_path?: string;
          overview?: string;
        }>;
      }>(`${TmdbSearchAdapter.BASE_URL}/search/multi`, {
        params: { api_key: this.apiKey, query: q, language: 'pt-BR', include_adult: 'false' },
      }),
    );
    return res.results
      .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
      .map((r) => {
        const date = r.release_date ?? r.first_air_date;
        return {
          externalId: `tmdb:${r.id}`,
          title: r.title ?? r.name ?? '',
          kind: r.media_type === 'movie' ? ('filme' as const) : ('serie' as const),
          year: date ? Number(date.slice(0, 4)) : undefined,
          posterUrl: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : undefined,
          synopsis: r.overview || undefined,
          source: 'tmdb' as const,
        } satisfies TitleSearchResult;
      });
  }
}
