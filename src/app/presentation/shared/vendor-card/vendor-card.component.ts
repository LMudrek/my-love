import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { formatDateBR } from '@domain/modules/agenda';
import { VendorItem, VENDOR_STATUS_LABELS, vendorEstimateVariance, vendorPaidBy, vendorRemaining } from '@domain/modules/wedding';

/** Um fornecedor do casamento. Card burro (T17): só input/output;
 * o botão de estado avança cotando → fechado (cíclico). */
@Component({
  selector: 'app-vendor-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, DecimalPipe],
  template: `
    <article class="card">
      <h3>{{ item().name }}</h3>
      <p class="meta">
        @if (item().service) {
          {{ item().service }}
        }
        @if (item().contact) {
          · {{ item().contact }}
        }
      </p>
      @if (item().totalBRL !== null || item().paidBRL !== null) {
        <p class="money">
          @if (item().totalBRL !== null) {
            Total {{ item().totalBRL | currency: 'BRL' }}
          }
          @if (item().paidBRL !== null) {
            · já pago {{ item().paidBRL | currency: 'BRL' }}
          }
          · falta {{ remaining() | currency: 'BRL' }}
        </p>
      }
      @if (item().estimatedBRL !== null && item().estimatedBRL !== undefined) {
        <p class="estimate-line">
          estimado {{ item().estimatedBRL | currency: 'BRL' }}
          @if (variance() !== null && variance()! > 0.05) {
            · fechado {{ item().totalBRL | currency: 'BRL' }} (+{{ variance() | number: '1.0-0' }}%)
          } @else if (variance() !== null) {
            · dentro do estimado
          }
        </p>
      }
      @switch (paidBy().kind) {
        @case ('leonardo') {
          <p class="paid-by"><span class="dot dot-leonardo" aria-hidden="true"></span>pago pelo Leonardo</p>
        }
        @case ('julia') {
          <p class="paid-by"><span class="dot dot-julia" aria-hidden="true"></span>pago pela Júlia</p>
        }
        @case ('split') {
          <p class="paid-by">
            <span class="dot dot-leonardo" aria-hidden="true"></span>Léo
            {{ splitLeonardo() | currency: 'BRL' }} ·
            <span class="dot dot-julia" aria-hidden="true"></span>Ju
            {{ splitJulia() | currency: 'BRL' }}
          </p>
        }
      }
      @if (item().dueDate) {
        <p class="meta" [class.overdue]="overdue()">
          Próximo prazo: {{ dueLabel() }}
          @if (overdue()) {
            (vencido)
          }
        </p>
      }
      @if (item().notes) {
        <p class="notes">{{ item().notes }}</p>
      }
      <div class="actions">
        <button type="button" class="status" (click)="advanceStatus.emit()">
          {{ statusLabel() }} →
        </button>
        <button type="button" class="link" (click)="edit.emit()">Editar</button>
        <button type="button" class="link" (click)="remove.emit()">Apagar</button>
      </div>
    </article>
  `,
  styles: [
    `
      .card {
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 16px;
      }
      h3 {
        margin: 0 0 4px;
        font-size: 22px;
      }
      .meta,
      .money,
      .notes {
        color: var(--blue-ink);
        margin: 0 0 8px;
        font-size: 15px;
      }
      .money {
        color: var(--navy);
      }
      .estimate-line {
        color: var(--blue-ink);
        margin: 0 0 8px;
        font-size: 15px;
        font-style: italic;
      }
      .paid-by {
        color: var(--blue-ink);
        margin: 0 0 8px;
        font-size: 15px;
      }
      .dot {
        display: inline-block;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        margin-right: 6px;
      }
      .dot-leonardo {
        background: var(--navy);
      }
      .dot-julia {
        background: var(--gold);
      }
      .overdue {
        color: #8c3b2e;
        font-weight: 600;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .status {
        min-height: 44px;
        padding: 8px 16px;
        border-radius: 999px;
        border: 1.5px solid var(--gold);
        background: transparent;
        color: var(--navy);
        font-family: 'EB Garamond', serif;
        font-style: italic;
        font-size: 16px;
        cursor: pointer;
      }
      .link {
        background: none;
        border: none;
        color: var(--navy);
        cursor: pointer;
        min-height: 44px;
        padding: 0 8px;
        font: inherit;
        font-size: 15px;
        text-decoration: underline;
      }
    `,
  ],
})
export class VendorCardComponent {
  readonly item = input.required<VendorItem>();
  readonly today = input.required<string>();
  readonly advanceStatus = output<void>();
  readonly edit = output<void>();
  readonly remove = output<void>();

  protected readonly remaining = computed(() => vendorRemaining(this.item()));
  protected readonly paidBy = computed(() => vendorPaidBy(this.item()));
  protected readonly variance = computed(() => vendorEstimateVariance(this.item()));
  protected readonly splitLeonardo = computed(() => {
    const paidBy = this.paidBy();
    return paidBy.kind === 'split' ? paidBy.leonardoBRL : 0;
  });
  protected readonly splitJulia = computed(() => {
    const paidBy = this.paidBy();
    return paidBy.kind === 'split' ? paidBy.juliaBRL : 0;
  });
  protected readonly statusLabel = computed(() => VENDOR_STATUS_LABELS[this.item().status]);
  protected readonly dueLabel = computed(() =>
    this.item().dueDate ? formatDateBR(this.item().dueDate as string) : '',
  );
  protected readonly overdue = computed(() => {
    const due = this.item().dueDate;
    return (
      this.item().status === 'fechado' &&
      due !== null &&
      due < this.today() &&
      this.remaining() > 0
    );
  });
}
