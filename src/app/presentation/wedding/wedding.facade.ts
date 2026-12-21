import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { CLOCK } from '@presentation/state/ports.tokens';
import { todayString, upcomingEvents } from '@domain/modules/agenda';
import {
  effectiveWeddingDate,
  estimateSummary,
  NewVendor,
  paidByPersonSummary,
  vendorDeadlines,
  weddingDaysRemaining,
  weddingSummary,
} from '@domain/modules/wedding';

/** Facade do Casamento (F3): contagem em dias, fornecedores, resumo e
 * prazos derivados; compromissos tipo Casamento vêm da Agenda. */
@Injectable({ providedIn: 'root' })
export class WeddingFacade {
  private readonly store = inject(StoreService);
  private readonly clock = inject(CLOCK);

  readonly vendors = this.store.vendors;
  readonly today = computed(() => todayString(new Date(this.clock.now())));
  readonly date = computed(() => effectiveWeddingDate(this.store.wedding()[0]));
  readonly daysRemaining = computed(() => weddingDaysRemaining(this.date(), this.today()));
  readonly summary = computed(() => weddingSummary(this.vendors()));
  readonly paidBy = computed(() => paidByPersonSummary(this.vendors()));
  readonly estimatedTotal = computed(
    () => this.store.wedding()[0]?.estimatedTotalBRL ?? null,
  );
  readonly estimate = computed(() => estimateSummary(this.vendors(), this.estimatedTotal()));
  readonly deadlines = computed(() => vendorDeadlines(this.vendors(), this.today()));
  /** Compromissos de casamento ainda por vir (aniversário não entra). */
  readonly appointments = computed(() =>
    upcomingEvents(
      this.store.agenda().filter((item) => item.type === 'casamento'),
      [],
      this.today(),
    ),
  );
  readonly sortedVendors = computed(() =>
    [...this.vendors()].sort(
      (a, b) =>
        (a.status === b.status ? 0 : a.status === 'fechado' ? -1 : 1) ||
        a.name.localeCompare(b.name),
    ),
  );

  setDate(date: string): void {
    this.store.setWeddingDate(date);
  }

  setEstimate(estimatedTotalBRL: number | null): void {
    this.store.setWeddingEstimate(estimatedTotalBRL);
  }

  addVendor(data: NewVendor): void {
    this.store.addVendor(data);
  }

  editVendor(id: string, data: NewVendor): void {
    this.store.editVendor(id, data);
  }

  advanceStatus(id: string): void {
    this.store.advanceVendorStatus(id);
  }

  removeVendor(id: string): void {
    this.store.removeVendor(id);
  }
}
