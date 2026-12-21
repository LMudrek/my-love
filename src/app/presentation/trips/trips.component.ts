import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EmptyStateComponent } from '@presentation/shared/empty-state/empty-state.component';
import { ModuleHeaderComponent } from '@presentation/shared/module-header/module-header.component';
import { TripsFacade } from './trips.facade';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { TripCardComponent } from '@presentation/shared/trip-card/trip-card.component';
import {
  TripItem,
  TRIP_STATUSES,
  TRIP_STATUS_LABELS,
  TripStatus,
} from '@domain/modules/trips';

/**
 * Viagens (F4): destino, país, data e orçamento; estados
 * desejada → planejada → feita. Viagem com data aparece na Agenda;
 * feita alimenta os países visitados do Início.
 */
@Component({
  selector: 'app-trips',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TripCardComponent, ModuleHeaderComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="trips-heading">
      <app-module-header
        headingId="trips-heading"
        eyebrow="Vida a dois"
        title="Viagens"
        purpose="Guardem destinos desejados, planejados e já vividos pelos dois."
        nextStep="adicione um destino, mesmo sem data fechada."
      />
      @if (feedback()) {
        <p class="feedback" role="status">{{ feedback() }}</p>
      }

      <form class="form" (submit)="save(); $event.preventDefault()">
        <label>
          Destino
          <input
            type="text"
            [(ngModel)]="destination"
            name="destination"
            placeholder="Ex.: Foz do Iguaçu"
            required
          />
        </label>
        <div class="row">
          <label>
            País (opcional)
            <input type="text" [(ngModel)]="country" name="country" placeholder="Ex.: Brasil" />
          </label>
          <label>
            Data (opcional)
            <input type="date" [(ngModel)]="date" name="date" />
          </label>
        </div>
        <div class="row">
          <label>
            Orçamento em R$ (opcional)
            <input type="number" [(ngModel)]="budget" name="budget" min="0" step="0.01" />
          </label>
          <label>
            Estado
            <select [(ngModel)]="status" name="status">
              @for (s of statuses; track s) {
                <option [value]="s">{{ statusLabels[s] }}</option>
              }
            </select>
          </label>
        </div>
        <div class="form-actions">
          <button type="submit" class="primary" [disabled]="!canSave()">
            {{ editing() ? 'Salvar viagem' : 'Adicionar viagem' }}
          </button>
          @if (editing()) {
            <button type="button" class="link" (click)="cancelEdit()">Cancelar edição</button>
          }
        </div>
        @if (!canSave()) {
          <p class="hint">{{ hint() }}</p>
        }
      </form>

      @if (facade.sorted().length === 0) {
        <app-empty-state title="Nenhuma viagem ainda" description="Comece por um destino que vocês querem conhecer. Data e orçamento podem entrar depois." actionLabel="Adicionar primeira viagem" (action)="focusFirstField()" />
      } @else {
        <div class="cards">
          @for (trip of facade.sorted(); track trip.id) {
            <app-trip-card
              [item]="trip"
              (advanceStatus)="facade.advanceStatus(trip.id)"
              (edit)="startEdit(trip)"
              (remove)="remove(trip)"
            />
          }
        </div>
      }
    </section>
  `,
  styles: [
    `
      .feedback { border-left: 3px solid var(--gold); background: var(--warm-white); color: var(--navy); padding: 12px 16px; margin: 0 0 16px; }

      h2 { font-size: 30px; margin: 8px 0 16px; }
      .form { display: grid; gap: 12px; background: var(--warm-white); border: 1px solid var(--beige); border-radius: 6px; padding: 16px; margin-bottom: 16px; }
      .row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      label { display: block; font-size: 14px; color: var(--blue-ink); text-align: left; }
      input, select { display: block; width: 100%; margin-top: 4px; padding: 12px; font-family: inherit; font-size: 16px; border: 1px solid var(--beige); border-radius: 6px; background: var(--warm-white); color: var(--navy); }
      .form-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .primary { min-height: 44px; padding: 10px 20px; border-radius: 999px; border: 1.5px solid var(--gold-ink); background: var(--gold-ink); color: var(--warm-white); font-family: 'EB Garamond', serif; font-style: italic; font-size: 17px; cursor: pointer; }
      .primary:hover:not(:disabled) { background: var(--gold-ink); color: var(--warm-white); }
      .primary:disabled { opacity: 0.5; cursor: default; }
      .hint, .empty { color: var(--blue-ink); font-style: italic; }
      .hint { font-size: 14px; margin: 0; }
      .cards { display: grid; gap: 12px; margin-top: 12px; }
      .link { background: none; border: none; color: var(--gold-ink); text-decoration: underline; cursor: pointer; font: inherit; min-height: 44px; padding: 0 8px; }
      @media (max-width: 520px) { .row { grid-template-columns: 1fr; } }
    `,
  ],
})
export class TripsComponent {
  protected readonly feedback = signal('');
  protected readonly facade = inject(TripsFacade);
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly statuses = TRIP_STATUSES;
  protected readonly statusLabels = TRIP_STATUS_LABELS;

  protected readonly destination = signal('');
  protected readonly country = signal('');
  protected readonly date = signal('');
  protected readonly budget = signal<number | null>(null);
  protected readonly status = signal<TripStatus>('desejada');
  protected readonly editing = signal<TripItem | null>(null);

  protected readonly canSave = computed(
    () =>
      this.destination().trim().length > 0 &&
      (this.budget() === null || this.budget()! >= 0),
  );
  protected readonly hint = computed(() =>
    this.destination().trim().length === 0
      ? 'Dê o destino da viagem para salvar.'
      : 'Orçamento não pode ser negativo.',
  );

  protected save(): void {
    if (!this.canSave()) return;
    const data = {
      destination: this.destination().trim(),
      country: this.country(),
      date: this.date() || null,
      budgetBRL: this.budget(),
      status: this.status(),
    };
    const editing = this.editing();
    if (editing) this.facade.edit(editing.id, data);
    else this.facade.add(data);
    this.feedback.set(editing ? `Viagem para ${data.destination} atualizada.` : `Viagem para ${data.destination} adicionada.`);
    this.resetForm();
  }

  protected startEdit(trip: TripItem): void {
    this.editing.set(trip);
    this.destination.set(trip.destination);
    this.country.set(trip.country);
    this.date.set(trip.date ?? '');
    this.budget.set(trip.budgetBRL);
    this.status.set(trip.status);
  }

  protected cancelEdit(): void {
    this.resetForm();
  }

  protected async remove(trip: TripItem): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(`Apagar a viagem "${trip.destination}"?`);
    if (confirmed) {
      this.facade.remove(trip.id);
      this.feedback.set(`Viagem para ${trip.destination} apagada.`);
      if (this.editing()?.id === trip.id) this.resetForm();
    }
  }

  private resetForm(): void {
    this.editing.set(null);
    this.destination.set('');
    this.country.set('');
    this.date.set('');
    this.budget.set(null);
    this.status.set('desejada');
  }

  protected focusFirstField(): void {
    document.querySelector<HTMLInputElement>('app-trips input[name=destination]')?.focus();
  }
}
