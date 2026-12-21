import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { from, Observable } from 'rxjs';
import { searchTitles } from '../../application/search/search-titles';
import { TitleSearchResult } from '../../domain/catalog/title';
import { TitleSearchPort } from '../../domain/ports/title-search.port';
import { FallbackSearchAdapter } from '../../infrastructure/search/fallback-search.adapter';
import { TvMazeSearchAdapter } from '../../infrastructure/search/tvmaze-search.adapter';
import { TelemetryService } from '../observability/telemetry.service';

/**
 * Casca fina sobre o caso de uso search-titles (T15) + porta
 * TitleSearchPort (T13): a busca com fallback entre provedores mora no
 * FallbackSearchAdapter. Ordem atual: TVMaze (sem chave) — o TMDB entra
 * na lista quando houver chave (T25), antes do TVMaze.
 * Se todos os provedores falharem, o erro propaga para a UI, que mostra
 * o role="alert" e oferece o cadastro manual (REQ-09, REQ-13).
 */
@Injectable({ providedIn: 'root' })
export class TitleSearchService {
  private readonly http = inject(HttpClient);
  private readonly telemetry = inject(TelemetryService);

  private readonly searchPort: TitleSearchPort = new FallbackSearchAdapter([
    new TvMazeSearchAdapter(this.http),
  ]);

  search(query: string, kind: 'filme' | 'serie' | 'todos' = 'todos'): Observable<TitleSearchResult[]> {
    return from(
      searchTitles(
        {
          searchPort: this.searchPort,
          // O gancho só registra a telemetria — o erro continua
          // propagando para a UI (REQ-13).
          onError: (err) =>
            this.telemetry.record(
              'search_failed',
              err instanceof Error ? err.message : 'busca externa falhou',
            ),
        },
        query,
        kind,
      ),
    );
  }
}
