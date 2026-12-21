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
import { ExpensesFacade } from './expenses.facade';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { ExpenseCardComponent } from '@presentation/shared/expense-card/expense-card.component';
import {
  ExpenseItem,
  WHO_LABELS,
  WHO_VALUES,
  Who,
} from '@domain/modules/finance';
import { isValidDate } from '@domain/modules/field';

/**
 * Gastos (F5): descrição, valor, data (padrão hoje) e de quem
 * (Júlia/Leonardo/Casal). Sem categoria, sem fixo, sem totais/divisão.
 */
@Component({
  selector: 'app-expenses',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ExpenseCardComponent, ModuleHeaderComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="expenses-heading">
      <app-module-header
        headingId="expenses-heading"
        eyebrow="Dinheiro"
        title="Gastos"
        purpose="Anotem os gastos do casal e de cada um para enxergar para onde o dinheiro foi."
        nextStep="descreva o gasto, o valor e de quem ele é."
      />
      @if (feedback()) {
        <p class="feedback" role="status">{{ feedback() }}</p>
      }

      <form class="form" (submit)="save(); $event.preventDefault()">
        <label>
          Descrição
          <input
            type="text"
            [(ngModel)]="title"
            name="title"
            placeholder="Ex.: Mercado do mês"
            required
          />
        </label>
        <div class="row">
          <label>
            Valor em R$
            <input type="number" [(ngModel)]="amount" name="amount" min="0" step="0.01" required />
          </label>
          <label>
            Data
            <input type="date" [(ngModel)]="date" name="date" required />
          </label>
        </div>
        <label>
          De quem
          <select [(ngModel)]="who" name="who">
            @for (w of whoValues; track w) {
              <option [value]="w">{{ whoLabels[w] }}</option>
            }
          </select>
        </label>
        <div class="form-actions">
          <button type="submit" class="primary" [disabled]="!canSave()">
            {{ editing() ? 'Salvar gasto' : 'Adicionar gasto' }}
          </button>
          @if (editing()) {
            <button type="button" class="link" (click)="cancelEdit()">Cancelar edição</button>
          }
        </div>
        @if (!canSave()) {
          <p class="hint">{{ hint() }}</p>
        }
      </form>

      @if (facade.sorted().length === 0) {
        <app-empty-state title="Nenhum gasto anotado" description="Comece pelo gasto mais recente. A data já vem preenchida com hoje." actionLabel="Anotar primeiro gasto" (action)="focusFirstField()" />
      } @else {
        <div class="cards">
          @for (item of facade.sorted(); track item.id) {
            <app-expense-card
              [item]="item"
              (edit)="startEdit(item)"
              (remove)="remove(item)"
            />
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
export class ExpensesComponent {
  protected readonly feedback = signal('');
  protected readonly facade = inject(ExpensesFacade);
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly whoValues = WHO_VALUES;
  protected readonly whoLabels = WHO_LABELS;

  protected readonly title = signal('');
  protected readonly amount = signal<number | null>(null);
  protected readonly date = signal(this.facade.today());
  protected readonly who = signal<Who>('casal');
  protected readonly editing = signal<ExpenseItem | null>(null);

  protected readonly canSave = computed(
    () =>
      this.title().trim().length > 0 &&
      this.amount() !== null &&
      this.amount()! > 0 &&
      isValidDate(this.date()),
  );
  protected readonly hint = computed(() => {
    if (this.title().trim().length === 0) return 'Descreva o gasto para salvar.';
    if (this.amount() === null || this.amount()! <= 0)
      return 'Valor do gasto precisa ser maior que zero.';
    return 'Escolha uma data válida.';
  });

  protected save(): void {
    if (!this.canSave()) return;
    const data = {
      title: this.title().trim(),
      amountBRL: this.amount() as number,
      date: this.date(),
      who: this.who(),
    };
    const editing = this.editing();
    if (editing) this.facade.edit(editing.id, data);
    else this.facade.add(data);
    this.feedback.set(editing ? `Gasto “${data.title}” atualizado.` : `Gasto “${data.title}” anotado.`);
    this.resetForm();
  }

  protected startEdit(item: ExpenseItem): void {
    this.editing.set(item);
    this.title.set(item.title);
    this.amount.set(item.amountBRL);
    this.date.set(item.date);
    this.who.set(item.who);
  }

  protected cancelEdit(): void {
    this.resetForm();
  }

  protected async remove(item: ExpenseItem): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(`Apagar o gasto "${item.title}"?`);
    if (confirmed) {
      this.facade.remove(item.id);
      this.feedback.set(`Gasto “${item.title}” apagado.`);
      if (this.editing()?.id === item.id) this.resetForm();
    }
  }

  private resetForm(): void {
    this.editing.set(null);
    this.title.set('');
    this.amount.set(null);
    this.date.set(this.facade.today());
    this.who.set('casal');
  }

  protected focusFirstField(): void {
    document.querySelector<HTMLInputElement>('app-expenses input[name=title]')?.focus();
  }
}
