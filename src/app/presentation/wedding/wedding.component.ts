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
import {
  budgetAlignment,
  VendorItem,
  VENDOR_STATUSES,
  VENDOR_STATUS_LABELS,
  VendorStatus,
} from '@domain/modules/wedding';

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
        <button
          type="button"
          class="gear"
          aria-label="Configurar casamento"
          [attr.aria-expanded]="settingsOpen()"
          (click)="settingsOpen.set(!settingsOpen())"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="3.2" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.51 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.24.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z" /></svg>
        </button>
        <p class="date">{{ dateLong() }}</p>
        @if (facade.daysRemaining() > 0) {
          <p class="days">{{ facade.daysRemaining() }} dias</p>
        } @else if (facade.daysRemaining() === 0) {
          <p class="days">É hoje!</p>
        } @else {
          <p class="days">Casados!</p>
        }
        @if (settingsOpen()) {
          <div class="settings">
            <form class="sform" (submit)="saveDate(); $event.preventDefault()">
              <label>
                Data do casamento
                <input type="date" [(ngModel)]="dateInput" name="weddingDate" required />
              </label>
              <button type="submit" class="primary" [disabled]="!dateInput()">Salvar data</button>
            </form>
            <form class="sform" (submit)="saveEstimate(); $event.preventDefault()">
              <label>
                Estimativa de tudo (R$)
                <input type="number" [(ngModel)]="estimateInput" name="estimateTotal" min="0" step="0.01" />
              </label>
              <button type="submit" class="primary" [disabled]="estimateInput() !== null && estimateInput()! < 0">Salvar estimativa</button>
            </form>
          </div>
        }
      </div>

      <h3 class="ltitle">Compromissos do casamento</h3>
      @if (facade.appointments().length === 0) {
        <app-empty-state title="Nenhum compromisso do casamento" description="Cadastre na Agenda com o tipo Casamento para ele aparecer aqui e no Início." />
      } @else {
        <div class="cards">
          @for (event of facade.appointments(); track event.id) {
            <app-agenda-card [event]="event" />
          }
        </div>
      }

      <h3 class="ltitle">Fornecedores</h3>
      @if (facade.sortedVendors().length > 0) {
        <div class="panel" aria-label="Resumo do orçamento do casamento">
          <div class="ptop">
            @if (facade.estimate().closedPercent !== null) {
              <div
                class="ring"
                role="img"
                [attr.aria-label]="
                  'Já fecharam ' +
                  (facade.estimate().closedPercent | number: '1.0-0') +
                  '% do estimado de ' +
                  (facade.estimate().estimatedTotalBRL | currency: 'BRL')
                "
              >
                <svg viewBox="0 0 84 84" aria-hidden="true">
                  <circle class="rtrack" cx="42" cy="42" r="34" />
                  <circle
                    class="rfill"
                    cx="42"
                    cy="42"
                    r="34"
                    [attr.stroke-dasharray]="ringCircumference"
                    [attr.stroke-dashoffset]="ringOffset()"
                  />
                </svg>
                <span class="rvalue">{{ facade.estimate().closedPercent | number: '1.0-0' }}%</span>
              </div>
            }
            <div class="pnums">
              <p class="big">{{ facade.summary().totalBRL | currency: 'BRL' }}</p>
              <p class="blabel">
                fechado
                @if (facade.estimate().estimatedTotalBRL !== null) {
                  de {{ facade.estimate().estimatedTotalBRL | currency: 'BRL' }} estimados
                }
              </p>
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
                    +{{ facade.estimate().variancePercent | number: '1.0-0' }}% acima do estimado
                  </span>
                }
              }
            </div>
          </div>

          <div
            class="bar"
            role="img"
            [attr.aria-label]="
              'Já pago ' +
              (facade.summary().paidBRL | currency: 'BRL') +
              ' de ' +
              (facade.summary().totalBRL | currency: 'BRL') +
              ' fechados'
            "
          >
            <span class="bfill" [style.width.%]="paidBarPercent()"></span>
          </div>
          <div class="grid">
            <p><span class="num">{{ facade.summary().paidBRL | currency: 'BRL' }}</span><span class="cap">já pago</span></p>
            <p><span class="num">{{ facade.summary().remainingBRL | currency: 'BRL' }}</span><span class="cap">falta pagar</span></p>
            @if (facade.estimate().stillToCloseBRL !== null) {
              <p><span class="num">{{ facade.estimate().stillToCloseBRL | currency: 'BRL' }}</span><span class="cap">ainda falta fechar</span></p>
            }
          </div>

          <div class="paid-by-summary" aria-label="Quem já pagou">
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
              <p class="plabels">
                <span><span class="dot dl" aria-hidden="true"></span>Leonardo <strong>{{ facade.paidBy().leonardoBRL | currency: 'BRL' }}</strong></span>
                <span><span class="dot dj" aria-hidden="true"></span>Júlia <strong>{{ facade.paidBy().juliaBRL | currency: 'BRL' }}</strong></span>
              </p>
            } @else {
              <p class="pempty">Quem já pagou: ainda não registraram. Ao editar um fornecedor, preencham quanto saiu de cada um.</p>
            }
          </div>
        </div>
      }
      @if (facade.deadlines().length > 0) {
        <div class="dlines">
          <h4>Prazos de pagamento</h4>
          <ul>
            @for (deadline of facade.deadlines(); track deadline.vendor.id) {
              <li [class.overdue]="deadline.overdue">
                {{ deadline.vendor.name }} · {{ formatDate(deadline.dueDate) }} ·
                {{ deadline.remainingBRL | currency: 'BRL' }}
                @if (deadline.overdue) {
                  (vencido)
                }
              </li>
            }
          </ul>
        </div>
      }

      @if (!formOpen() && !editing()) {
        <button type="button" class="primary add-vendor" (click)="openForm()">Adicionar fornecedor</button>
      } @else {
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
        <div class="factions">
          <button type="submit" class="primary" [disabled]="!canSaveVendor()">
            {{ editing() ? 'Salvar fornecedor' : 'Adicionar fornecedor' }}
          </button>
          <button type="button" class="link" (click)="cancelEdit()">
            {{ editing() ? 'Cancelar edição' : 'Cancelar' }}
          </button>
        </div>
        @if (!canSaveVendor()) {
          <p class="hint">{{ vendorHint() }}</p>
        }
      </form>
      }

      @if (facade.sortedVendors().length === 0) {
        <app-empty-state title="Nenhum fornecedor cadastrado" description="Adicione quem já foi contratado ou quem vocês estão avaliando, com valor e prazo quando souberem." actionLabel="Preencher fornecedor" (action)="openForm()" />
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
  styles: [`.feedback{border:1px solid var(--beige);border-radius:8px;background:var(--warm-white);padding:12px 16px;margin:0 0 16px}.countdown{position:relative;text-align:center;background:var(--warm-white);border:1px solid var(--beige);border-radius:6px;padding:24px 16px}.gear{position:absolute;top:8px;right:8px;display:grid;place-items:center;width:44px;height:44px;border:none;border-radius:999px;background:none;color:var(--navy)}.gear svg{width:24px}.date{font-style:italic;color:var(--blue-ink);margin:0;text-transform:capitalize;padding:0 44px}.days{font-family:'Cormorant Garamond',serif;font-size:clamp(40px,10vw,64px);line-height:1.1;margin:4px 0 0;color:var(--navy)}.settings{display:grid;gap:16px;margin-top:20px;padding-top:16px;border-top:1px solid var(--beige)}.sform{display:flex;flex-wrap:wrap;gap:12px}.sform label{flex:1 1 200px;min-width:0}.ltitle{font-size:20px;text-transform:uppercase;letter-spacing:0.12em;color:var(--navy);border-bottom:1px solid var(--beige);padding-bottom:6px;margin-top:28px}.panel{background:var(--warm-white);border:1px solid var(--beige);border-radius:6px;padding:16px;margin-bottom:16px}.ptop{display:flex;align-items:center;gap:16px;flex-wrap:wrap}.ring{position:relative;width:84px;height:84px;flex-shrink:0}.ring svg{width:84px;transform:rotate(-90deg)}.rtrack{fill:none;stroke:var(--cream);stroke-width:9}.rfill{fill:none;stroke:var(--gold);stroke-width:9;stroke-linecap:round}.rvalue{position:absolute;inset:0;display:grid;place-items:center;font-size:20px;font-weight:700;color:var(--navy)}.big{margin:0;font-size:clamp(28px,7vw,36px);font-weight:700;line-height:1.1;color:var(--navy)}.blabel{margin:0 0 8px;color:var(--blue-ink)}.badge{display:inline-flex;gap:6px;border:1px solid var(--beige);border-radius:999px;padding:4px 12px;font-size:15px;background:var(--cream)}.badge svg{width:14px}.badge.ok{color:#2e5b34}.badge.above{color:#8c3b2e;font-weight:600}.bar,.paid-bar{border-radius:999px;background:var(--cream);border:1px solid var(--beige);overflow:hidden}.bar{height:10px;margin-top:16px}.bfill{display:block;height:100%;background:var(--gold)}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:12px;text-align:center}.grid p{margin:0;min-width:0}.grid .num{display:block;font-size:19px;font-weight:700;color:var(--navy);overflow-wrap:anywhere}.grid .cap{display:block;color:var(--blue-ink)}.paid-by-summary{margin-top:16px;padding-top:14px;border-top:1px solid var(--beige)}.paid-bar{display:flex;height:14px}.paid-leonardo{display:block;height:100%;background:var(--navy)}.paid-julia{display:block;height:100%;background:var(--gold)}.plabels{display:flex;flex-wrap:wrap;gap:8px 24px;margin:8px 0 0;color:var(--blue-ink);font-size:15px}.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px}.dlines{margin-bottom:0}.add-vendor{display:block;margin:16px 0}.dlines h4{margin:0 0 8px}.dlines ul{margin:0;padding-left:20px;color:var(--blue-ink)}.dlines .overdue{color:#8c3b2e;font-weight:600}.form{display:grid;gap:12px;background:var(--warm-white);border:1px solid var(--beige);border-radius:6px;padding:16px;margin:16px 0}.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}label{display:block;font-size:14px;color:var(--blue-ink)}input,select{display:block;width:100%;margin-top:4px;padding:12px;font-size:16px;border:1px solid var(--beige);border-radius:6px;background:var(--warm-white);color:var(--navy)}.factions{display:flex;flex-wrap:wrap;gap:8px}.primary{min-height:44px;padding:10px 20px;border-radius:999px;border:1.5px solid var(--gold);background:var(--gold);color:var(--navy);font-style:italic;font-size:19px;font-weight:700}.primary:disabled{opacity:0.5;cursor:default}.hint,.pempty{color:var(--blue-ink);font-style:italic;margin:0}.cards{display:grid;gap:12px}.link{background:none;border:none;color:var(--navy);text-decoration:underline;cursor:pointer;min-height:44px;padding:0 8px}@media (max-width:520px){.row{grid-template-columns:1fr}.grid{grid-template-columns:1fr 1fr}}`],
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
  protected readonly settingsOpen = signal(false);
  protected readonly formOpen = signal(false);
  protected readonly ringCircumference = 2 * Math.PI * 34;
  protected readonly alignment = computed(() => budgetAlignment(this.facade.estimate()));
  protected readonly ringOffset = computed(() => {
    const percent = Math.min(100, Math.max(0, this.facade.estimate().closedPercent ?? 0));
    return this.ringCircumference * (1 - percent / 100);
  });
  protected readonly paidBarPercent = computed(() =>
    Math.min(100, Math.max(0, this.facade.estimate().paidPercent ?? 0)),
  );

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

  protected openForm(): void {
    this.formOpen.set(true);
    this.focusFirstField();
  }

  protected startEdit(vendor: VendorItem): void {
    this.formOpen.set(true);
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
    this.formOpen.set(false);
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
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>('app-wedding input[name=name]')?.focus(),
    );
  }
}
