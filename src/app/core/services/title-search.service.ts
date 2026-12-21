import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, from, Observable, of, throwError } from 'rxjs';
import { TitleSearchResult } from '../../domain/catalog/title';
import { TitleSearchPort } from '../../domain/ports/title-search.port';
import { FallbackSearchAdapter } from '../../infrastructure/search/fallback-search.adapter';
import { TvMazeSearchAdapter } from '../../infrastructure/search/tvmaze-search.adapter';
import { TelemetryService } from '../observability/telemetry.service';

/**
 * Casca fina sobre a porta TitleSearchPort (T13): a busca com
 * fallback entre provedores mora no FallbackSearchAdapter.
 * Ordem atual: TVMaze (sem chave) — o TMDB entra na lista quando
 * houver chave (T25), antes do TVMaze.
 * Se todos os provedores falharem, o erro propaga para a UI, que
 * mostra o role="alert" e oferece o cadastro manual (REQ-09, REQ-13).
 */
@Injectable({ providedIn: 'root' })
export class TitleSearchService {
  private readonly http = inject(HttpClient);
  private readonly telemetry = inject(TelemetryService);

  private readonly searchPort: TitleSearchPort = new FallbackSearchAdapter([
    new TvMazeSearchAdapter(this.http),
  ]);

  search(query: string, kind: 'filme' | 'serie' | 'todos' = 'todos'): Observable<TitleSearchResult[]> {
    const q = query.trim();
    if (q.length < 2) return of([]);
    // O catchError só registra a telemetria e relança — a busca externa
    // atual (TVMaze) só cobre séries: filmes voltam vazios e a UI
    // orienta o cadastro manual.
    return from(this.searchPort.search(q, kind)).pipe(
      catchError((err: unknown) => {
        this.telemetry.record(
          'search_failed',
          err instanceof Error ? err.message : 'busca externa falhou',
        );
        return throwError(() => err);
      }),
    );
  }
}
