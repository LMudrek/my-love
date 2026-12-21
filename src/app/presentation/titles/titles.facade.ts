import { inject, Injectable } from '@angular/core';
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
