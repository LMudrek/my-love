import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { NewWish, sortWishes } from '@domain/modules/wishes';

/** Facade de Desejos (F4): quero antes de adquirido + CRUD via store. */
@Injectable({ providedIn: 'root' })
export class WishesFacade {
  private readonly store = inject(StoreService);
  readonly items = this.store.wishes;
  readonly sorted = computed(() => sortWishes(this.items()));
  add(data: NewWish): void { this.store.addWish(data); }
  edit(id: string, data: NewWish): void { this.store.editWish(id, data); }
  advanceStatus(id: string): void { this.store.advanceWishStatus(id); }
  remove(id: string): void { this.store.removeWish(id); }
}
