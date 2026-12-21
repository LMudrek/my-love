import { CurrencyPipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EmptyStateComponent } from '@presentation/shared/empty-state/empty-state.component';
import { ModuleHeaderComponent } from '@presentation/shared/module-header/module-header.component';
import { WeddingFacade } from './wedding.facade';
import { AgendaCardComponent } from '@presentation/shared/agenda-card/agenda-card.component';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { VendorCardComponent } from '@presentation/shared/vendor-card/vendor-card.component';
import { formatDateBR, formatDateLong } from '@domain/modules/agenda';
import { VendorItem, VENDOR_STATUSES, VENDOR_STATUS_LABELS, VendorStatus } from '@domain/modules/wedding';

/**
 * Casamento (F3): contagem regressiva só em dias, data editável salva
 * como configuração, compromissos tipo Casamento (da Agenda),
 * fornecedores manuais com resumo e prazos. Sem planilha, sem tarefas.
 */
@Component({
  selector: 'app-wedding',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, CurrencyPipe, DecimalPipe, AgendaCardComponent, VendorCardComponent, ModuleHeaderComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="wedding-heading">
      <app-module-header
        headingId="wedding-heading"
        title="Casamento"
        purpose="Acompanhem a contagem, os compromissos e os fornecedores do grande dia."
      />
      @if (feedback()) {
        <p class="feedback" role="status">{{ feedback() }}</p>
      }

      <div class="countdown">
        <p class="date">{{ dateLong() }}</p>
        @if (facade.daysRemaining() > 0) {
          <p class="days">{{ facade.daysRemaining() }} dias</p>
        } @else if (facade.daysRemaining() === 0) {
          <p class="days">É hoje!</p>
        } @else {
          <p class="days">Casados!</p>
        }
        <form class="date-form" (submit)="saveDate(); $event.preventDefault()">
          <label>
            Data do casamento
            <input type="date" [(ngModel)]="dateInput" name="weddingDate" required />
          </label>
          <button type="submit" class="primary" [disabled]="!dateInput()">Salvar data</button>
        </form>
      </div>

      <h3 class="list-title">Compromissos do casamento</h3>
      @if (facade.appointments().length === 0) {
        <app-empty-state title="Nenhum compromisso do casamento" description="Cadastre na Agenda com o tipo Casamento para ele aparecer aqui e no Início." />
      } @else {
        <div class="cards">
          @for (event of facade.appointments(); track event.id) {
            <app-agenda-card [event]="event" />
          }
        </div>
      }

      <h3 class="list-title">Fornecedores</h3>
      @if (facade.sortedVendors().length > 0) {
        <div class="summary" aria-label="Resumo dos fornecedores fechados">
          <p>Valor total <strong>{{ facade.summary().totalBRL | currency: 'BRL' }}</strong></p>
          <p>Já pago <strong>{{ facade.summary().paidBRL | currency: 'BRL' }}</strong></p>
          <p>Falta pagar <strong>{{ facade.summary().remainingBRL | currency: 'BRL' }}</strong></p>
        </div>
      }
      @if (facade.sortedVendors().length > 0) {
        <div class="estimate" aria-label="Estimativa e realidade">
          <h4>Estimativa x realidade</h4>
          @if (facade.estimate().estimatedTotalBRL !== null) {
            <p class="estimate-line">
              Vocês estimaram <strong>{{ facade.estimate().estimatedTotalBRL | currency: 'BRL' }}</strong>
              para tudo. Já fecharam <strong>{{ facade.estimate().closedBRL | currency: 'BRL' }}</strong>
              @if (facade.estimate().closedPercent !== null) {
                ({{ facade.estimate().closedPercent | number: '1.0-0' }}% do estimado)
              }
              e pagaram <strong>{{ facade.estimate().paidBRL | currency: 'BRL' }}</strong>.
              @if (facade.estimate().stillToCloseBRL !== null) {
                Ainda falta fechar cerca de
                <strong>{{ facade.estimate().stillToCloseBRL | currency: 'BRL' }}</strong>
                do que foi estimado.
              }
            </p>
          } @else {
            <p class="estimate-line">Guardem aqui quanto vocês estimaram para o casamento inteiro e comparem com o que já fecharam.</p>
          }
          <form class="estimate-form" (submit)="saveEstimate(); $event.preventDefault()">
            <label>
              Estimativa de tudo (R$)
              <input type="number" [(ngModel)]="estimateInput" name="estimateTotal" min="0" step="0.01" />
            </label>
            <button type="submit" class="link" [disabled]="estimateInput() !== null && estimateInput()! < 0">Salvar estimativa</button>
          </form>
        </div>
        <div class="paid-by-summary" aria-label="Quem já pagou">
          <h4>Quem já pagou</h4>
          @if (facade.paidBy().hasData) {
            <div
              class="paid-bar"
              role="img"
              [attr.aria-label]="
                'Leonardo pagou ' +
                (facade.paidBy().leonardoBRL | currency: 'BRL') +
                ' e Júlia pagou ' +
                (facade.paidBy().juliaBRL | currency: 'BRL')
              "
            >
              <span class="paid-leonardo" [style.width.%]="leonardoShare()"></span>
              <span class="paid-julia" [style.width.%]="juliaShare()"></span>
            </div>
            <p class="paid-labels">
              <span><span class="dot dot-leonardo" aria-hidden="true"></span>Leonardo <strong>{{ facade.paidBy().leonardoBRL | currency: 'BRL' }}</strong></span>
              <span><span class="dot dot-julia" aria-hidden="true"></span>Júlia <strong>{{ facade.paidBy().juliaBRL | currency: 'BRL' }}</strong></span>
            </p>
          } @else {
            <p class="paid-empty">Ainda não registraram quem pagou. Ao editar um fornecedor, preencham quanto saiu de cada um.</p>
          }
        </div>
      }
      @if (facade.deadlines().length > 0) {
        <div class="deadlines">
          <h4>Prazos de pagamento</h4>
          <ul>
            @for (deadline of facade.deadlines(); track deadline.vendor.id) {
              <li [class.overdue]="deadline.overdue">
                {{ deadline.vendor.name }} — {{ formatDate(deadline.dueDate) }} ·
                falta {{ deadline.remainingBRL | currency: 'BRL' }}
                @if (deadline.overdue) {
                  (vencido)
                }
              </li>
            }
          </ul>
        </div>
      }

      <form class="form" (submit)="saveVendor(); $event.preventDefault()">
        <label>
          Fornecedor
          <input type="text" [(ngModel)]="name" name="name" placeholder="Ex.: Fer e André Fotografia" required />
        </label>
        <div class="row">
          <label>
            Serviço (opcional)
            <input type="text" [(ngModel)]="service" name="service" placeholder="Ex.: Fotografia" />
          </label>
          <label>
            Contato (opcional)
            <input type="text" [(ngModel)]="contact" name="contact" placeholder="Ex.: e-mail ou telefone" />
          </label>
        </div>
        <div class="row">
          <label>
            Valor total em R$ (opcional)
            <input type="number" [(ngModel)]="total" name="total" min="0" step="0.01" />
          </label>
          <label>
            Já pago em R$ (opcional)
            <input type="number" [(ngModel)]="paid" name="paid" min="0" step="0.01" />
          </label>
        </div>
        <label>
          Quanto tínhamos estimado (R$) (opcional)
          <input type="number" [(ngModel)]="estimated" name="estimated" min="0" step="0.01" />
        </label>
        <div class="row">
          <label>
            Pago pelo Leonardo (R$) (opcional)
            <input type="number" [(ngModel)]="paidByLeonardo" name="paidByLeonardo" min="0" step="0.01" />
          </label>
          <label>
            Pago pela Júlia (R$) (opcional)
            <input type="number" [(ngModel)]="paidByJulia" name="paidByJulia" min="0" step="0.01" />
          </label>
        </div>
        <div class="row">
          <label>
            Próximo prazo (opcional)
            <input type="date" [(ngModel)]="dueDate" name="dueDate" />
          </label>
          <label>
            Estado
            <select [(ngModel)]="status" name="status">
              @for (s of vendorStatuses; track s) {
                <option [value]="s">{{ statusLabels[s] }}</option>
              }
            </select>
          </label>
        </div>
        <label>
          Observação (opcional)
          <input type="text" [(ngModel)]="notes" name="notes" placeholder="Ex.: saldo na semana do evento" />
        </label>
        <div class="form-actions">
          <button type="submit" class="primary" [disabled]="!canSaveVendor()">
            {{ editing() ? 'Salvar fornecedor' : 'Adicionar fornecedor' }}
          </button>
          @if (editing()) {
            <button type="button" class="link" (click)="cancelEdit()">Cancelar edição</button>
          }
        </div>
        @if (!canSaveVendor()) {
          <p class="hint">{{ vendorHint() }}</p>
        }
      </form>

      @if (facade.sortedVendors().length === 0) {
        <app-empty-state title="Nenhum fornecedor cadastrado" description="Adicione quem já foi contratado ou quem vocês estão avaliando, com valor e prazo quando souberem." actionLabel="Preencher fornecedor" (action)="focusFirstField()" />
      } @else {
        <div class="cards">
          @for (vendor of facade.sortedVendors(); track vendor.id) {
            <app-vendor-card
              [item]="vendor"
              [today]="facade.today()"
              (advanceStatus)="facade.advanceStatus(vendor.id)"
              (edit)="startEdit(vendor)"
              (remove)="removeVendor(vendor)"
            />
          }
        </div>
      }
    </section>
  `,
  styles: [
    `
      .feedback { border: 1px solid var(--beige); border-radius: 8px; background: var(--warm-white); color: var(--navy); padding: 12px 16px; margin: 0 0 16px; }

      h2 {
        font-size: 30px;
        margin: 8px 0 16px;
      }
      .countdown {
        text-align: center;
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 24px 16px;
        margin-bottom: 8px;
      }
      .date {
        font-style: italic;
        color: var(--blue-ink);
        margin: 0;
        text-transform: capitalize;
      }
      .days {
        font-family: 'Cormorant Garamond', serif;
        font-size: clamp(40px, 10vw, 64px);
        line-height: 1.1;
        margin: 4px 0 16px;
        color: var(--navy);
      }
      .date-form {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        justify-content: center;
        align-items: end;
      }
      .list-title {
        font-size: 20px;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: var(--navy);
        border-bottom: 1px solid var(--beige);
        padding-bottom: 6px;
        margin-top: 28px;
      }
      .summary {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 12px;
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 16px;
        margin-bottom: 12px;
        text-align: center;
      }
      .summary p {
        margin: 0;
        color: var(--blue-ink);
        font-size: 15px;
      }
      .summary strong {
        display: block;
        color: var(--navy);
        font-size: 19px;
      }
      .estimate {
        margin-bottom: 16px;
      }
      .estimate h4 {
        margin: 0 0 8px;
        font-size: 18px;
      }
      .estimate-line {
        margin: 0 0 8px;
        color: var(--blue-ink);
        font-size: 16px;
        line-height: 1.5;
      }
      .estimate-line strong {
        color: var(--navy);
      }
      .estimate-form {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: end;
      }
      .estimate-form label {
        flex: 1 1 200px;
      }
      .paid-by-summary {
        margin-bottom: 16px;
      }
      .paid-by-summary h4 {
        margin: 0 0 8px;
        font-size: 18px;
      }
      .paid-bar {
        display: flex;
        height: 14px;
        border-radius: 999px;
        overflow: hidden;
        border: 1px solid var(--beige);
      }
      .paid-leonardo {
        background: var(--navy);
      }
      .paid-julia {
        background: var(--gold);
      }
      .paid-labels {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 24px;
        margin: 8px 0 0;
        color: var(--blue-ink);
        font-size: 15px;
      }
      .paid-labels strong {
        color: var(--navy);
      }
      .paid-empty {
        margin: 0;
        color: var(--blue-ink);
        font-style: italic;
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
      .deadlines {
        margin-bottom: 16px;
      }
      .deadlines h4 {
        margin: 0 0 8px;
        font-size: 18px;
      }
      .deadlines ul {
        margin: 0;
        padding-left: 20px;
        color: var(--blue-ink);
      }
      .deadlines .overdue {
        color: #8c3b2e;
        font-weight: 600;
      }
      .form {
        display: grid;
        gap: 12px;
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 16px;
        margin-bottom: 16px;
      }
      .row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }
      label {
        display: block;
        font-size: 14px;
        color: var(--blue-ink);
        text-align: left;
      }
      input,
      select {
        display: block;
        width: 100%;
        margin-top: 4px;
        padding: 12px;
        font-family: inherit;
        font-size: 16px;
        border: 1px solid var(--beige);
        border-radius: 6px;
        background: var(--warm-white);
        color: var(--navy);
      }
      .form-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .primary {
        min-height: 44px;
        padding: 10px 20px;
        border-radius: 999px;
        border: 1.5px solid var(--gold);
        background: var(--gold);
        color: var(--navy);
        font-family: 'EB Garamond', serif;
        font-style: italic;
        font-size: 19px;
        font-weight: 700;
        cursor: pointer;
      }
      .primary:hover:not(:disabled) {
        background: var(--gold);
        color: var(--navy);
      }
      .primary:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .hint,
      .empty {
        color: var(--blue-ink);
        font-style: italic;
      }
      .hint {
        font-size: 14px;
        margin: 0;
      }
      .cards {
        display: grid;
        gap: 12px;
        margin-top: 12px;
      }
      .link {
        background: none;
        border: none;
        color: var(--navy);
        text-decoration: underline;
        cursor: pointer;
        font: inherit;
        min-height: 44px;
        padding: 0 8px;
      }
      @media (max-width: 520px) {
        .row,
        .summary {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class WeddingComponent {
  protected readonly feedback = signal('');
  protected readonly facade = inject(WeddingFacade);
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly vendorStatuses = VENDOR_STATUSES;
  protected readonly statusLabels = VENDOR_STATUS_LABELS;

  protected readonly dateLong = computed(() => formatDateLong(this.facade.date()));
  protected readonly dateInput = signal(this.facade.date());

  protected readonly name = signal('');
  protected readonly service = signal('');
  protected readonly contact = signal('');
  protected readonly total = signal<number | null>(null);
  protected readonly paid = signal<number | null>(null);
  protected readonly paidByLeonardo = signal<number | null>(null);
  protected readonly paidByJulia = signal<number | null>(null);
  protected readonly estimated = signal<number | null>(null);
  protected readonly estimateInput = signal<number | null>(null);
  protected readonly dueDate = signal('');
  protected readonly notes = signal('');
  protected readonly status = signal<VendorStatus>('cotando');
  protected readonly editing = signal<VendorItem | null>(null);

  private readonly splitExceedsPaid = computed(
    () =>
      this.paid() !== null &&
      this.paidByLeonardo() !== null &&
      this.paidByJulia() !== null &&
      this.paidByLeonardo()! + this.paidByJulia()! > this.paid()!,
  );
  protected readonly canSaveVendor = computed(
    () =>
      this.name().trim().length > 0 &&
      (this.total() === null || this.total()! >= 0) &&
      (this.paid() === null || this.paid()! >= 0) &&
      (this.paidByLeonardo() === null || this.paidByLeonardo()! >= 0) &&
      (this.paidByJulia() === null || this.paidByJulia()! >= 0) &&
      (this.estimated() === null || this.estimated()! >= 0) &&
      !this.splitExceedsPaid(),
  );
  protected readonly vendorHint = computed(() =>
    this.name().trim().length === 0
      ? 'Dê o nome do fornecedor para salvar.'
      : this.splitExceedsPaid()
        ? 'A soma do que cada um pagou não pode passar do já pago. Confira os valores.'
        : 'Valores não podem ser negativos.',
  );
  protected readonly leonardoShare = computed(() => {
    const { leonardoBRL, juliaBRL } = this.facade.paidBy();
    const total = leonardoBRL + juliaBRL;
    return total > 0 ? (leonardoBRL / total) * 100 : 0;
  });
  protected readonly juliaShare = computed(() => 100 - this.leonardoShare());

  constructor() {
    // A data salva pode chegar pelo sync depois da tela abrir.
    effect(() => {
      this.dateInput.set(this.facade.date());
    });
    effect(() => {
      this.estimateInput.set(this.facade.estimatedTotal());
    });
  }

  protected formatDate(date: string): string {
    return formatDateBR(date);
  }

  protected saveDate(): void {
    if (!this.dateInput()) return;
    this.facade.setDate(this.dateInput());
    this.feedback.set('Data do casamento salva. A contagem já foi atualizada.');
  }

  protected saveEstimate(): void {
    this.facade.setEstimate(this.estimateInput());
    this.feedback.set('Estimativa salva. A comparação já foi atualizada.');
  }

  protected saveVendor(): void {
    if (!this.canSaveVendor()) return;
    const data = {
      name: this.name().trim(),
      service: this.service(),
      contact: this.contact(),
      totalBRL: this.total(),
      paidBRL: this.paid(),
      paidByLeonardoBRL: this.paidByLeonardo(),
      paidByJuliaBRL: this.paidByJulia(),
      estimatedBRL: this.estimated(),
      dueDate: this.dueDate() || null,
      notes: this.notes(),
      status: this.status(),
    };
    const editing = this.editing();
    if (editing) {
      this.facade.editVendor(editing.id, data);
    } else {
      this.facade.addVendor(data);
    }
    this.feedback.set(editing ? `Fornecedor “${data.name}” atualizado.` : `Fornecedor “${data.name}” adicionado.`);
    this.resetForm();
  }

  protected startEdit(vendor: VendorItem): void {
    this.editing.set(vendor);
    this.name.set(vendor.name);
    this.service.set(vendor.service);
    this.contact.set(vendor.contact);
    this.total.set(vendor.totalBRL);
    this.paid.set(vendor.paidBRL);
    this.paidByLeonardo.set(vendor.paidByLeonardoBRL ?? null);
    this.paidByJulia.set(vendor.paidByJuliaBRL ?? null);
    this.estimated.set(vendor.estimatedBRL ?? null);
    this.dueDate.set(vendor.dueDate ?? '');
    this.notes.set(vendor.notes);
    this.status.set(vendor.status);
  }

  protected cancelEdit(): void {
    this.resetForm();
  }

  protected async removeVendor(vendor: VendorItem): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(`Apagar o fornecedor "${vendor.name}"?`);
    if (confirmed) {
      this.facade.removeVendor(vendor.id);
      this.feedback.set(`Fornecedor “${vendor.name}” apagado.`);
      if (this.editing()?.id === vendor.id) this.resetForm();
    }
  }

  private resetForm(): void {
    this.editing.set(null);
    this.name.set('');
    this.service.set('');
    this.contact.set('');
    this.total.set(null);
    this.paid.set(null);
    this.paidByLeonardo.set(null);
    this.paidByJulia.set(null);
    this.estimated.set(null);
    this.dueDate.set('');
    this.notes.set('');
    this.status.set('cotando');
  }

  protected focusFirstField(): void {
    document.querySelector<HTMLInputElement>('app-wedding input[name=name]')?.focus();
  }
}
