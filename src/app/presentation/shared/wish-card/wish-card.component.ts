import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { WHO_LABELS } from '@domain/modules/finance';
import { WishItem, WISH_STATUS_LABELS } from '@domain/modules/wishes';

/** Um desejo. Card burro: só input/output. Link externo só http/https
 * (validado no domínio), aberto em nova aba com rel seguro. */
@Component({
  selector: 'app-wish-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe],
  template: `
    <article class="card" [class.done]="item().status === 'adquirido'">
      <h3>{{ item().title }}</h3>
      <p class="meta">De {{ whoLabel() }}</p>
      @if (item().priceBRL !== null) {
        <p class="money">{{ item().priceBRL | currency: 'BRL' }}</p>
      }
      @if (item().link) {
        <p class="meta"><a [href]="item().link" target="_blank" rel="noopener noreferrer">Ver link</a></p>
      }
      <div class="actions">
        <button type="button" class="status" (click)="advanceStatus.emit()">{{ statusLabel() }} →</button>
        <button type="button" class="link" (click)="edit.emit()">Editar</button>
        <button type="button" class="link" (click)="remove.emit()">Apagar</button>
      </div>
    </article>
  `,
  styles: [`
      .card { background: #fffdf7; border: 1px solid #c9c0a6; border-radius: 6px; padding: 16px; }
      .card.done { opacity: 0.65; }
      .card.done h3 { text-decoration: line-through; }
      h3 { margin: 0 0 4px; font-size: 22px; }
      .meta, .money { color: #3d6d99; margin: 0 0 8px; font-size: 15px; }
      .money { color: #1b3a5c; }
      .actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .status { min-height: 44px; padding: 8px 16px; border-radius: 999px; border: 1.5px solid #a9852f; background: transparent; color: #a9852f; font-family: 'EB Garamond', serif; font-style: italic; font-size: 16px; cursor: pointer; }
      .link { background: none; border: none; color: #a9852f; cursor: pointer; min-height: 44px; padding: 0 8px; font: inherit; font-size: 15px; text-decoration: underline; }
 a { color: #a9852f; }`],
})
export class WishCardComponent {
  readonly item = input.required<WishItem>();
  readonly advanceStatus = output<void>();
  readonly edit = output<void>();
  readonly remove = output<void>();
  protected readonly statusLabel = computed(() => WISH_STATUS_LABELS[this.item().status]);
  protected readonly whoLabel = computed(() => WHO_LABELS[this.item().who]);
}
