import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { formatDateBR } from '@domain/modules/agenda';
import { TripItem, TRIP_STATUS_LABELS } from '@domain/modules/trips';

/** Uma viagem. Card burro: só input/output; estado avança pelo botão. */
@Component({
  selector: 'app-trip-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe],
  template: `
    <article class="card" [class.done]="item().status === 'feita'">
      <h3>{{ item().destination }}</h3>
      <p class="meta">
        @if (item().country) {
          {{ item().country }}
        }
        @if (item().date) { · {{ dateLabel() }} }
      </p>
      @if (item().budgetBRL !== null) {
        <p class="money">Orçamento {{ item().budgetBRL | currency: 'BRL' }}</p>
      }
      <div class="actions">
        <button type="button" class="status" (click)="advanceStatus.emit()">{{ statusLabel() }} →</button>
        <button type="button" class="link" (click)="edit.emit()">Editar</button>
        <button type="button" class="link" (click)="remove.emit()">Apagar</button>
      </div>
    </article>
  `,
  styles: [`
      .card { background: var(--warm-white); border: 1px solid var(--beige); border-radius: 6px; padding: 16px; }
      .card.done { opacity: 0.65; }
      .card.done h3 { text-decoration: line-through; }
      h3 { margin: 0 0 4px; font-size: 22px; }
      .meta, .money { color: var(--blue-ink); margin: 0 0 8px; font-size: 15px; }
      .money { color: var(--navy); }
      .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .status { min-height: 44px; padding: 8px 16px; border-radius: 999px; border: 1.5px solid var(--gold-ink); background: transparent; color: var(--gold-ink); font-family: 'EB Garamond', serif; font-style: italic; font-size: 16px; cursor: pointer; }
      .link { background: none; border: none; color: var(--gold-ink); cursor: pointer; min-height: 44px; padding: 0 8px; font: inherit; font-size: 15px; text-decoration: underline; }
`],
})
export class TripCardComponent {
  readonly item = input.required<TripItem>();
  readonly advanceStatus = output<void>();
  readonly edit = output<void>();
  readonly remove = output<void>();
  protected readonly statusLabel = computed(() => TRIP_STATUS_LABELS[this.item().status]);
  protected readonly dateLabel = computed(() =>
    this.item().date ? formatDateBR(this.item().date as string) : '',
  );
}
