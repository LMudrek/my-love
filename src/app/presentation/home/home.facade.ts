import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { CLOCK } from '@presentation/state/ports.tokens';
import { todayString } from '@domain/modules/agenda';
import { formatTodayLong, homeSummary } from '@domain/modules/home';

/** Facade do Início (F3): resumo derivado de todos os módulos. */
@Injectable({ providedIn: 'root' })
export class HomeFacade {
  private readonly store = inject(StoreService);
  private readonly clock = inject(CLOCK);

  readonly today = computed(() => todayString(new Date(this.clock.now())));
  readonly todayLong = computed(() => formatTodayLong(this.today()));
  readonly summary = computed(() =>
    homeSummary(
      {
        titles: this.store.titles(),
        roles: this.store.roles(),
        agenda: this.store.agenda(),
        wedding: this.store.wedding(),
        trips: this.store.trips(),
        wishes: this.store.wishes(),
        market: this.store.market(),
      },
      this.today(),
    ),
  );
}
