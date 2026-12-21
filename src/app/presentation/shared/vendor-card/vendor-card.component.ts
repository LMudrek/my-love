import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { formatDateBR } from '@domain/modules/agenda';
import {
  VendorItem,
  VENDOR_STATUS_LABELS,
  vendorAlignment,
  vendorEstimateVariance,
  vendorPaidBy,
  vendorPaidPercent,
  vendorRemaining,
} from '@domain/modules/wedding';

/**
 * Um fornecedor do casamento. Card burro (T17): só input/output.
 * Vista principal enxuta (feedback 21/12/2026): título, valor, barra
 * pago/total, alinhamento com a estimativa e selo quem-pagou. Contato,
 * prazo, divisão completa, observação e ações só ao expandir.
 */
@Component({
  selector: 'app-vendor-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CurrencyPipe, DecimalPipe],
  template: `
    <article class="card">
      <div class="head">
        <div class="titles">
          <h3>{{ item().name }}</h3>
          @if (item().service) {
            <p class="service">{{ item().service }}</p>
          }
        </div>
        @if (item().totalBRL !== null) {
          <p class="total">{{ item().totalBRL | currency: 'BRL' }}</p>
        }
      </div>

      @if (paidPercent() !== null) {
        <div
          class="bar"
          role="img"
          [attr.aria-label]="
            'Já pago ' +
            ((item().paidBRL ?? 0) | currency: 'BRL') +
            ' de ' +
            (item().totalBRL | currency: 'BRL') +
            ', falta ' +
            (remaining() | currency: 'BRL')
          "
        >
          <span class="bar-fill" [style.width.%]="paidPercent()"></span>
        </div>
        <p class="bar-label">
          pago {{ (item().paidBRL ?? 0) | currency: 'BRL' }} · falta
          {{ remaining() | currency: 'BRL' }}
        </p>
      }

      <div class="badges">
        @switch (alignment()) {
          @case ('dentro') {
            <span class="badge ok">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
              dentro do estimado
            </span>
          }
          @case ('acima') {
            <span class="badge above">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M4 6.5 8 2.5l4 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
              +{{ variance() | number: '1.0-0' }}% do estimado
            </span>
          }
        }
        @switch (paidBy().kind) {
          @case ('leonardo') {
            <span class="badge paid-by"><span class="dot dot-leonardo" aria-hidden="true"></span>pago pelo Leonardo</span>
          }
          @case ('julia') {
            <span class="badge paid-by"><span class="dot dot-julia" aria-hidden="true"></span>pago pela Júlia</span>
          }
          @case ('split') {
            <span class="badge paid-by">
              <span class="dot dot-leonardo" aria-hidden="true"></span>Léo {{ splitLeonardo() | currency: 'BRL' }} ·
              <span class="dot dot-julia" aria-hidden="true"></span>Ju {{ splitJulia() | currency: 'BRL' }}
            </span>
          }
        }
        @if (overdue()) {
          <span class="badge overdue-badge">prazo vencido</span>
        }
      </div>

      <button
        type="button"
        class="toggle"
        [attr.aria-expanded]="expanded()"
        (click)="expanded.set(!expanded())"
      >
        {{ expanded() ? 'Menos detalhes' : 'Mais detalhes' }}
        <svg class="chevron" [class.open]="expanded()" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>

      @if (expanded()) {
        <div class="details">
          @if (item().estimatedBRL !== null && item().estimatedBRL !== undefined) {
            <p class="detail estimate-line">
              Estimado {{ item().estimatedBRL | currency: 'BRL' }}
              @if (alignment() === 'acima') {
                · fechado {{ item().totalBRL | currency: 'BRL' }} (+{{ variance() | number: '1.0-0' }}%)
              } @else if (alignment() === 'dentro') {
                · dentro do estimado
              }
            </p>
          }
          @if (item().contact) {
            <p class="detail">{{ item().contact }}</p>
          }
          @if (item().dueDate) {
            <p class="detail" [class.overdue]="overdue()">
              Próximo prazo: {{ dueLabel() }}
              @if (overdue()) {
                (vencido)
              }
            </p>
          }
          @if (item().notes) {
            <p class="detail notes">{{ item().notes }}</p>
          }
          <div class="actions">
            <button type="button" class="status" (click)="advanceStatus.emit()">
              {{ statusLabel() }} →
            </button>
            <button type="button" class="link" (click)="edit.emit()">Editar</button>
            <button type="button" class="link" (click)="remove.emit()">Apagar</button>
          </div>
        </div>
      }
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
      .head {
        display: flex;
        justify-content: space-between;
        align-items: start;
        gap: 16px;
      }
      .titles {
        min-width: 0;
      }
      h3 {
        margin: 0;
        font-size: 22px;
        overflow-wrap: anywhere;
      }
      .service {
        margin: 2px 0 0;
        color: var(--blue-ink);
        font-size: 15px;
      }
      .total {
        margin: 0;
        font-size: 20px;
        font-weight: 700;
        color: var(--navy);
        white-space: nowrap;
      }
      .bar {
        height: 8px;
        border-radius: 999px;
        background: var(--cream);
        border: 1px solid var(--beige);
        overflow: hidden;
        margin-top: 12px;
      }
      .bar-fill {
        display: block;
        height: 100%;
        background: var(--gold);
      }
      .bar-label {
        margin: 6px 0 0;
        color: var(--blue-ink);
        font-size: 15px;
      }
      .badges {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 10px;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        border: 1px solid var(--beige);
        border-radius: 999px;
        padding: 4px 12px;
        font-size: 15px;
        color: var(--navy);
        background: var(--cream);
      }
      .badge svg {
        width: 14px;
        height: 14px;
        flex-shrink: 0;
      }
      .badge.ok {
        color: #2e5b34;
      }
      .badge.above,
      .badge.overdue-badge {
        color: #8c3b2e;
        font-weight: 600;
      }
      .dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      .dot-leonardo {
        background: var(--navy);
      }
      .dot-julia {
        background: var(--gold);
      }
      .toggle {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 44px;
        margin-top: 6px;
        padding: 0 8px;
        background: none;
        border: none;
        color: var(--navy);
        font: inherit;
        font-size: 15px;
        font-weight: 600;
        cursor: pointer;
      }
      .chevron {
        width: 14px;
        height: 14px;
      }
      .chevron.open {
        transform: rotate(180deg);
      }
      .details {
        border-top: 1px solid var(--beige);
        margin-top: 4px;
        padding-top: 12px;
      }
      .detail {
        color: var(--blue-ink);
        margin: 0 0 8px;
        font-size: 15px;
        overflow-wrap: anywhere;
      }
      .estimate-line {
        font-style: italic;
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

  protected readonly expanded = signal(false);
  protected readonly remaining = computed(() => vendorRemaining(this.item()));
  protected readonly paidPercent = computed(() => vendorPaidPercent(this.item()));
  protected readonly alignment = computed(() => vendorAlignment(this.item()));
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
