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
import { IncomeFacade } from './income.facade';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { IncomeCardComponent } from '@presentation/shared/income-card/income-card.component';
import { formatMonthLong, IncomeItem } from '@domain/modules/finance';
import { isValidMonth } from '@domain/modules/field';

/**
 * Renda (F5): um registro por mês — mês, renda da Júlia, renda do
 * Leonardo e guardado juntos. Salvar o mesmo mês edita o mesmo
 * registro (id determinístico). Sem cálculo de divisão.
 */
@Component({
  selector: 'app-income',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, IncomeCardComponent, ModuleHeaderComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="income-heading">
      <app-module-header
        headingId="income-heading"
        eyebrow="Dinheiro"
        title="Renda"
        purpose="Registrem a renda de cada mês e quanto conseguiram guardar juntos."
        nextStep="escolha o mês e preencha os valores que já sabem."
      />
      @if (feedback()) {
        <p class="feedback" role="status">{{ feedback() }}</p>
      }

      <form class="form" (submit)="save(); $event.preventDefault()">
        <label>
          Mês
          <input type="month" [(ngModel)]="month" name="month" required />
        </label>
        <div class="row">
          <label>
            Renda da Júlia em R$ (opcional)
            <input type="number" [(ngModel)]="incomeJulia" name="incomeJulia" min="0" step="0.01" />
          </label>
          <label>
            Renda do Leonardo em R$ (opcional)
            <input
              type="number"
              [(ngModel)]="incomeLeonardo"
              name="incomeLeonardo"
              min="0"
              step="0.01"
            />
          </label>
        </div>
        <label>
          Guardado juntos em R$ (opcional)
          <input type="number" [(ngModel)]="savedTogether" name="savedTogether" min="0" step="0.01" />
        </label>
        <div class="form-actions">
          <button type="submit" class="primary" [disabled]="!canSave()">
            {{ editing() ? 'Salvar renda' : 'Adicionar renda' }}
          </button>
          @if (editing()) {
            <button type="button" class="link" (click)="cancelEdit()">Cancelar edição</button>
          }
        </div>
        @if (!canSave()) {
          <p class="hint">{{ hint() }}</p>
        } @else if (existingMonth()) {
          <p class="hint">Já existe renda de {{ monthLabel() }} — salvar atualiza esse registro.</p>
        }
      </form>

      @if (facade.sorted().length === 0) {
        <app-empty-state title="Nenhuma renda registrada" description="Comece pelo mês atual. Salvar o mesmo mês de novo atualiza o registro, sem duplicar." actionLabel="Registrar renda do mês" (action)="focusFirstField()" />
      } @else {
        <div class="cards">
          @for (item of facade.sorted(); track item.id) {
            <app-income-card [item]="item" (edit)="startEdit(item)" (remove)="remove(item)" />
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
export class IncomeComponent {
  protected readonly feedback = signal('');
  protected readonly facade = inject(IncomeFacade);
  private readonly confirmDialog = inject(ConfirmDialogService);

  protected readonly month = signal('');
  protected readonly incomeJulia = signal<number | null>(null);
  protected readonly incomeLeonardo = signal<number | null>(null);
  protected readonly savedTogether = signal<number | null>(null);
  protected readonly editing = signal<IncomeItem | null>(null);

  private readonly valuesOk = computed(() =>
    [this.incomeJulia(), this.incomeLeonardo(), this.savedTogether()].every(
      (value) => value === null || value >= 0,
    ),
  );
  protected readonly canSave = computed(() => isValidMonth(this.month()) && this.valuesOk());
  protected readonly hint = computed(() =>
    !isValidMonth(this.month())
      ? 'Escolha o mês da renda para salvar.'
      : 'Valores da renda não podem ser negativos.',
  );
  protected readonly existingMonth = computed(
    () =>
      !this.editing() &&
      isValidMonth(this.month()) &&
      this.facade.items().some((item) => item.month === this.month()),
  );
  protected readonly monthLabel = computed(() =>
    isValidMonth(this.month()) ? formatMonthLong(this.month()) : '',
  );

  protected save(): void {
    if (!this.canSave()) return;
    this.facade.save({
      month: this.month(),
      incomeJuliaBRL: this.incomeJulia(),
      incomeLeonardoBRL: this.incomeLeonardo(),
      savedTogetherBRL: this.savedTogether(),
    });
    this.feedback.set(`Renda de ${formatMonthLong(this.month())} salva.`);
    this.resetForm();
  }

  protected startEdit(item: IncomeItem): void {
    this.editing.set(item);
    this.month.set(item.month);
    this.incomeJulia.set(item.incomeJuliaBRL);
    this.incomeLeonardo.set(item.incomeLeonardoBRL);
    this.savedTogether.set(item.savedTogetherBRL);
  }

  protected cancelEdit(): void {
    this.resetForm();
  }

  protected async remove(item: IncomeItem): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(
      `Apagar a renda de ${formatMonthLong(item.month)}?`,
    );
    if (confirmed) {
      this.facade.remove(item.id);
      this.feedback.set(`Renda de ${formatMonthLong(item.month)} apagada.`);
      if (this.editing()?.id === item.id) this.resetForm();
    }
  }

  private resetForm(): void {
    this.editing.set(null);
    this.month.set('');
    this.incomeJulia.set(null);
    this.incomeLeonardo.set(null);
    this.savedTogether.set(null);
  }

  protected focusFirstField(): void {
    document.querySelector<HTMLInputElement>('app-income input[name=month]')?.focus();
  }
}
