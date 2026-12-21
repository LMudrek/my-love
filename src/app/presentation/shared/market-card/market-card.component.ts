import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MarketItem, MARKET_STATUS_LABELS } from '@domain/modules/market';

/** Um item de mercado. Card burro: só input/output. */
@Component({
  selector: 'app-market-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="card" [class.done]="item().status === 'no-carrinho'">
      <h3>{{ item().title }}</h3>
      @if (item().quantity || item().note) {
        <p class="meta">
          @if (item().quantity) {
            {{ item().quantity }}
          }
          @if (item().note) { · {{ item().note }} }
        </p>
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
export class MarketCardComponent {
  readonly item = input.required<MarketItem>();
  readonly advanceStatus = output<void>();
  readonly edit = output<void>();
  readonly remove = output<void>();
  protected readonly statusLabel = computed(() => MARKET_STATUS_LABELS[this.item().status]);
}
