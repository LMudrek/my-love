import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { formatDateBR } from '@domain/modules/agenda';
import { ExpenseItem, WHO_LABELS } from '@domain/modules/finance';

/** Um gasto. Card burro; sem categoria/totais/divisão. */
@Component({
  selector: 'app-expense-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe],
  template: `
    <article class="card">
      <h3>{{ item().title }}</h3>
      <p class="money">{{ item().amountBRL | currency: 'BRL' }}</p>
      <p class="meta">{{ dateLabel() }} · {{ whoLabel() }}</p>
      <div class="actions">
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
`],
})
export class ExpenseCardComponent {
  readonly item = input.required<ExpenseItem>();
  readonly edit = output<void>();
  readonly remove = output<void>();
  protected readonly dateLabel = computed(() => formatDateBR(this.item().date));
  protected readonly whoLabel = computed(() => WHO_LABELS[this.item().who]);
}
