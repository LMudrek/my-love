import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable, of } from 'rxjs';
import { TitleSearchResult } from '../../domain/catalog/title';
import { TitleProvider } from './title-provider';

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
 * TVMaze — https://api.tvmaze.com
 * Grátis, sem chave e sem cadastro. Limite: no mínimo 20 requisições a
 * cada 10 segundos por IP (429 acima disso). Licença CC BY-SA — creditar
 * a TVMaze ao exibir os dados. Cobre SÉRIES apenas, não filmes.
 */
@Injectable({ providedIn: 'root' })
export class TvMazeProvider implements TitleProvider {
  readonly name = 'TVMaze';
  readonly kinds = ['serie'] as const;

  private readonly http = inject(HttpClient);
  private static readonly BASE_URL = 'https://api.tvmaze.com';

  search(query: string): Observable<TitleSearchResult[]> {
    const q = query.trim();
    if (!q) return of([]);
    return this.http
      .get<TvMazeSearchItem[]>(`${TvMazeProvider.BASE_URL}/search/shows`, {
        params: { q },
      })
      .pipe(
        map((items) =>
          items.map((item) => {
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
          }),
        ),
        // Sem catchError de propósito: se a TVMaze falhar, o erro chega
        // ao componente, que mostra o role="alert" (REQ-13). Engolir o
        // erro aqui faria a UI dizer "Nada encontrado", mentindo.
      );
  }
}

function stripHtml(html?: string): string | undefined {
  if (!html) return undefined;
  const text = html.replace(/<[^>]*>/g, '').trim();
  return text || undefined;
}
