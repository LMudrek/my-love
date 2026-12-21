import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { NewTrip, sortTrips } from '@domain/modules/trips';

/** Facade de Viagens (F4): lista ordenada por estado/data + CRUD via store. */
@Injectable({ providedIn: 'root' })
export class TripsFacade {
  private readonly store = inject(StoreService);
  readonly items = this.store.trips;
  readonly sorted = computed(() => sortTrips(this.items()));
  add(data: NewTrip): void { this.store.addTrip(data); }
  edit(id: string, data: NewTrip): void { this.store.editTrip(id, data); }
  advanceStatus(id: string): void { this.store.advanceTripStatus(id); }
  remove(id: string): void { this.store.removeTrip(id); }
}
