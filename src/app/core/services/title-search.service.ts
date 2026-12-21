import { inject, Injectable } from '@angular/core';
import { catchError, Observable, of, throwError } from 'rxjs';
import { TelemetryService } from '../observability/telemetry.service';
import { TitleSearchResult } from '../../domain/catalog/title';
import { TitleProvider } from '../providers/title-provider';
import { TvMazeProvider } from '../providers/tvmaze.provider';

/**
 * Orquestra os provedores de busca, sem fixar nenhum deles.
 * Ordem atual: TVMaze (sem chave) — o TMDB entra aqui quando houver
 * chave, bastando registrá-lo na lista `providers`.
 * Se o provedor falhar, o erro propaga para a UI, que mostra o
 * role="alert" e oferece o cadastro manual (REQ-09, REQ-13).
 */
@Injectable({ providedIn: 'root' })
export class TitleSearchService {
  private readonly tvMaze = inject(TvMazeProvider);
  private readonly telemetry = inject(TelemetryService);

  // Para ligar o TMDB: injetar TmdbProvider com a chave de
  // src/environments/environment.ts e incluí-lo aqui, antes do TVMaze.
  private get providers(): TitleProvider[] {
    return [this.tvMaze];
  }

  search(query: string, kind: 'filme' | 'serie' | 'todos' = 'todos'): Observable<TitleSearchResult[]> {
    const q = query.trim();
    if (q.length < 2) return of([]);
    const provider = this.providers.find((p) =>
      kind === 'todos' ? true : (p.kinds as readonly string[]).includes(kind),
    );
    if (!provider) return of([]);
    // O erro propaga para o componente (role="alert", REQ-13); o
    // catchError aqui só registra a telemetria e relança — a busca
    // externa atual (TVMaze) só cobre séries: filmes voltam vazios e a
    // UI orienta o cadastro manual.
    return provider.search(q).pipe(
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
