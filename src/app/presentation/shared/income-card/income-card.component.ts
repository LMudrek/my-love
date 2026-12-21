import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { formatMonthLong, IncomeItem } from '@domain/modules/finance';

/** Renda de um mês. Card burro; sem cálculo derivado/divisão. */
@Component({
  selector: 'app-income-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe],
  template: `
    <article class="card">
      <h3>{{ monthLabel() }}</h3>
      @if (item().incomeJuliaBRL !== null) {
        <p class="money">Renda da Júlia {{ item().incomeJuliaBRL | currency: 'BRL' }}</p>
      }
      @if (item().incomeLeonardoBRL !== null) {
        <p class="money">Renda do Leonardo {{ item().incomeLeonardoBRL | currency: 'BRL' }}</p>
      }
      @if (item().savedTogetherBRL !== null) {
        <p class="money">Guardado juntos {{ item().savedTogetherBRL | currency: 'BRL' }}</p>
      }
      <div class="actions">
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
export class IncomeCardComponent {
  readonly item = input.required<IncomeItem>();
  readonly edit = output<void>();
  readonly remove = output<void>();
  protected readonly monthLabel = computed(() => formatMonthLong(this.item().month));
}
