import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, map, Observable, of, throwError } from 'rxjs';
import { TitleSearchResult } from '../../domain/catalog/title';
import { TitleProvider } from './title-provider';

/**
 * TMDB — https://www.themoviedb.org
 * DESATIVADO por enquanto: precisa de uma chave gratuita (conta em
 * themoviedb.org → Settings → API). NÃO inventar chave: sem chave, este
 * provedor não é registrado e a busca usa só TVMaze + cadastro manual.
 *
 * Para ligar depois:
 *  1. Criar a conta gratuita do TMDB e copiar a chave (API Key v3, ou o
 *     token de leitura v4).
 *  2. Definir a chave em `src/environments/environment.ts`
 *     (campo `tmdbApiKey`) — nunca commitar chave em repositório público
 *     sem revisar; para GitHub Pages, preferir o token de leitura v4.
 *  3. Registrar o TmdbProvider no TitleSearchService.
 *
 * Grátis para uso não comercial, com atribuição ao TMDB.
 * Limite aproximado: 40 requisições por segundo. Filmes + séries, com
 * sinopse em pt-BR e pôster.
 */
@Injectable({ providedIn: 'root' })
export class TmdbProvider implements TitleProvider {
  readonly name = 'TMDB';
  readonly kinds = ['filme', 'serie'] as const;

  private readonly http = inject(HttpClient);
  private static readonly BASE_URL = 'https://api.themoviedb.org/3';

  /** Definir antes de usar: provider.setApiKey(environment.tmdbApiKey). */
  private apiKey = '';

  setApiKey(key: string): void {
    this.apiKey = key.trim();
  }

  search(query: string): Observable<TitleSearchResult[]> {
    if (!this.apiKey) {
      return throwError(() => new Error('TMDB sem chave configurada.'));
    }
    const q = query.trim();
    if (!q) return of([]);
    return this.http
      .get<{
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
      }>(`${TmdbProvider.BASE_URL}/search/multi`, {
        params: { api_key: this.apiKey, query: q, language: 'pt-BR', include_adult: 'false' },
      })
      .pipe(
        map((res) =>
          res.results
            .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
            .map((r) => {
              const date = r.release_date ?? r.first_air_date;
              return {
                externalId: `tmdb:${r.id}`,
                title: r.title ?? r.name ?? '',
                kind: r.media_type === 'movie' ? ('filme' as const) : ('serie' as const),
                year: date ? Number(date.slice(0, 4)) : undefined,
                posterUrl: r.poster_path
                  ? `https://image.tmdb.org/t/p/w342${r.poster_path}`
                  : undefined,
                synopsis: r.overview || undefined,
                source: 'tmdb' as const,
              } satisfies TitleSearchResult;
            }),
        ),
        catchError(() => of([])),
      );
  }
}
