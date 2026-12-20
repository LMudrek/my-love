import { inject, Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';
import { TitleSearchResult } from '../models';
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
    // Sem catchError de propósito: o erro propaga para o componente
    // (role="alert", REQ-13). A busca externa atual (TVMaze) só cobre
    // séries: filmes voltam vazios e a UI orienta o cadastro manual.
    return provider.search(q);
  }
}
