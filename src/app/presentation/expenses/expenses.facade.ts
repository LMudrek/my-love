import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { CLOCK } from '@presentation/state/ports.tokens';
import { todayString } from '@domain/modules/agenda';
import { NewExpense, sortExpenses } from '@domain/modules/finance';

/** Facade de Gastos (F5): lista por data desc; hoje p/ data padrão. */
@Injectable({ providedIn: 'root' })
export class ExpensesFacade {
  private readonly store = inject(StoreService);
  private readonly clock = inject(CLOCK);
  readonly items = this.store.expenses;
  readonly sorted = computed(() => sortExpenses(this.items()));
  readonly today = computed(() => todayString(new Date(this.clock.now())));
  add(data: NewExpense): void { this.store.addExpense(data); }
  edit(id: string, data: NewExpense): void { this.store.editExpense(id, data); }
  remove(id: string): void { this.store.removeExpense(id); }
}
