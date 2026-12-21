import { computed, inject, Injectable } from '@angular/core';
import { StoreService } from '@presentation/state/store.service';
import { CLOCK } from '@presentation/state/ports.tokens';
import {
  AgendaEvent,
  AgendaItem,
  calendarGrid,
  CalendarDay,
  eventsInMonth,
  NewAgenda,
  todayString,
  upcomingEvents,
} from '@domain/modules/agenda';

/** Facade da Agenda (F3): calendário mensal derivado + CRUD via store. */
@Injectable({ providedIn: 'root' })
export class AgendaFacade {
  private readonly store = inject(StoreService);
  private readonly clock = inject(CLOCK);

  readonly items = this.store.agenda;
  readonly trips = this.store.trips;
  readonly today = computed(() => todayString(new Date(this.clock.now())));
  readonly upcoming = computed(() =>
    upcomingEvents(this.items(), this.trips(), this.today(), 10),
  );

  eventsInMonth(year: number, month: number): AgendaEvent[] {
    return eventsInMonth(this.items(), this.trips(), year, month);
  }

  grid(year: number, month: number): CalendarDay[][] {
    const eventDates = new Set(this.eventsInMonth(year, month).map((event) => event.date));
    return calendarGrid(year, month, this.today(), eventDates);
  }

  add(data: NewAgenda): void {
    this.store.addAgenda(data);
  }

  edit(id: string, data: NewAgenda): void {
    this.store.editAgenda(id, data);
  }

  remove(id: string): void {
    this.store.removeAgenda(id);
  }

  itemById(id: string): AgendaItem | undefined {
    return this.items().find((item) => item.id === id);
  }
}
