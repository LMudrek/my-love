import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { NewIncome, sortIncomes } from '@domain/modules/finance';

/** Facade de Renda (F5): um registro por mês (upsert), sem cálculos. */
@Injectable({ providedIn: 'root' })
export class IncomeFacade {
  private readonly store = inject(StoreService);
  readonly items = this.store.incomes;
  readonly sorted = computed(() => sortIncomes(this.items()));
  save(data: NewIncome): void { this.store.saveIncome(data); }
  remove(id: string): void { this.store.removeIncome(id); }
}
