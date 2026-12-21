import { computed, inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { NewTitle } from '../../application/catalog/title-use-cases';
import { StoreService } from '../../core/services/store.service';
import { TitleSearchService } from '../../core/services/title-search.service';
import { PersonId } from '../../domain/catalog/person';
import { TitleSearchResult, TitleStatus } from '../../domain/catalog/title';

/**
 * Facade de Filmes e Séries (T16): o componente e o card falam só com
 * ela; ela expõe os signals derivados e traduz intenções em chamadas à
 * casca de estado / caso de uso de busca. Root porque TitlesComponent e
 * TitleCardComponent leem o mesmo estado.
 */
@Injectable({ providedIn: 'root' })
export class TitlesFacade {
  private readonly store = inject(StoreService);
  private readonly searchService = inject(TitleSearchService);

  readonly titles = this.store.titles;
  readonly lists = this.store.titleLists;

  /** Grupos da lista na ordem da tela (T18: computed, não método). */
  readonly groups = computed(() => {
    const lists = this.lists();
    return [
      {
        key: 'unmarked',
        label: 'Ainda sem marcação',
        items: lists.unmarked,
        empty: 'Nada sem marcação por aqui.',
      },
      {
        key: 'together',
        label: 'Ver juntos',
        items: lists.together,
        empty: 'Quando os dois marcarem o mesmo título, ele aparece aqui.',
      },
      {
        key: 'leo',
        label: 'Só o Leo quer',
        items: lists.onlyLeonardo,
        empty: 'Nada só do Leo por aqui.',
      },
      {
        key: 'julia',
        label: 'Só a Júlia quer',
        items: lists.onlyJulia,
        empty: 'Nada só da Júlia por aqui.',
      },
      {
        key: 'watching',
        label: 'Assistindo',
        items: lists.watching,
        empty: 'Nada em andamento.',
      },
      {
        key: 'watched',
        label: 'Já vimos',
        items: lists.watched,
        empty: 'Nada assistido ainda — e as notas de 1 a 5 aparecem aqui.',
      },
    ];
  });

  search(query: string): Observable<TitleSearchResult[]> {
    return this.searchService.search(query, 'serie');
  }

  addTitle(data: NewTitle): void {
    this.store.addTitle(data);
  }

  toggleWanted(id: string, person: PersonId): void {
    this.store.toggleTitleWanted(id, person);
  }

  setStatus(id: string, status: TitleStatus): void {
    this.store.setTitleStatus(id, status);
  }

  setRating(id: string, person: PersonId, stars: number): void {
    this.store.setTitleRating(id, person, stars);
  }

  setWhereToWatch(id: string, whereToWatch: string): void {
    this.store.setTitleWhereToWatch(id, whereToWatch);
  }

  remove(id: string): void {
    this.store.removeTitle(id);
  }

  loadExamples(): void {
    this.store.loadExamples();
  }
}
