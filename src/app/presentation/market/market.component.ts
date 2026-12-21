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
import { MarketFacade } from './market.facade';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { MarketCardComponent } from '@presentation/shared/market-card/market-card.component';
import {
  MarketItem,
  MARKET_STATUSES,
  MARKET_STATUS_LABELS,
  MarketStatus,
} from '@domain/modules/market';

/**
 * Mercado (F4): item, quantidade (texto livre) e corredor/observação;
 * estados para comprar → no carrinho. "Concluir compra" apaga os itens
 * do carrinho com confirmação e tombstones (propaga no sync).
 */
@Component({
  selector: 'app-market',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MarketCardComponent, ModuleHeaderComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="market-heading">
      <app-module-header
        headingId="market-heading"
        eyebrow="Vida a dois"
        title="Mercado"
        purpose="Uma lista só para saber o que falta comprar e o que já está no carrinho."
        nextStep="adicione o primeiro item que está faltando."
      />
      @if (feedback()) {
        <p class="feedback" role="status">{{ feedback() }}</p>
      }

      <form class="form" (submit)="save(); $event.preventDefault()">
        <label>
          O que falta comprar?
          <input
            type="text"
            [(ngModel)]="title"
            name="title"
            placeholder="Ex.: Café"
            required
          />
        </label>
        <div class="row">
          <label>
            Quantidade (opcional)
            <input type="text" [(ngModel)]="quantity" name="quantity" placeholder="Ex.: 2 pacotes" />
          </label>
          <label>
            Corredor ou observação (opcional)
            <input type="text" [(ngModel)]="note" name="note" placeholder="Ex.: corredor 3" />
          </label>
        </div>
        <label>
          Estado
          <select [(ngModel)]="status" name="status">
            @for (s of statuses; track s) {
              <option [value]="s">{{ statusLabels[s] }}</option>
            }
          </select>
        </label>
        <div class="form-actions">
          <button type="submit" class="primary" [disabled]="!canSave()">
            {{ editing() ? 'Salvar item' : 'Adicionar item' }}
          </button>
          @if (editing()) {
            <button type="button" class="link" (click)="cancelEdit()">Cancelar edição</button>
          }
        </div>
        @if (!canSave()) {
          <p class="hint">Dê o nome do item para salvar.</p>
        }
      </form>

      @if (facade.inCartCount() > 0) {
        <div class="complete">
          <button type="button" class="primary" (click)="completePurchase()">
            Concluir compra ({{ facade.inCartCount() }}
            {{ facade.inCartCount() === 1 ? 'item' : 'itens' }} no carrinho)
          </button>
        </div>
      }

      @if (facade.sorted().length === 0) {
        <app-empty-state title="Lista de mercado vazia" description="Adicione o que está faltando em casa. No mercado, marquem o que já entrou no carrinho." actionLabel="Adicionar primeiro item" (action)="focusFirstField()" />
      } @else {
        <div class="cards">
          @for (item of facade.sorted(); track item.id) {
            <app-market-card
              [item]="item"
              (advanceStatus)="facade.advanceStatus(item.id)"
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
      .form-actions, .complete { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .complete { margin-bottom: 16px; }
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
export class MarketComponent {
  protected readonly feedback = signal('');
  protected readonly facade = inject(MarketFacade);
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly statuses = MARKET_STATUSES;
  protected readonly statusLabels = MARKET_STATUS_LABELS;

  protected readonly title = signal('');
  protected readonly quantity = signal('');
  protected readonly note = signal('');
  protected readonly status = signal<MarketStatus>('para-comprar');
  protected readonly editing = signal<MarketItem | null>(null);

  protected readonly canSave = computed(() => this.title().trim().length > 0);

  protected save(): void {
    if (!this.canSave()) return;
    const data = {
      title: this.title().trim(),
      quantity: this.quantity(),
      note: this.note(),
      status: this.status(),
    };
    const editing = this.editing();
    if (editing) this.facade.edit(editing.id, data);
    else this.facade.add(data);
    this.feedback.set(editing ? `Item “${data.title}” atualizado.` : `Item “${data.title}” entrou na lista.`);
    this.resetForm();
  }

  protected startEdit(item: MarketItem): void {
    this.editing.set(item);
    this.title.set(item.title);
    this.quantity.set(item.quantity);
    this.note.set(item.note);
    this.status.set(item.status);
  }

  protected cancelEdit(): void {
    this.resetForm();
  }

  protected async remove(item: MarketItem): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(`Apagar "${item.title}" da lista?`);
    if (confirmed) {
      this.facade.remove(item.id);
      this.feedback.set(`Item “${item.title}” removido da lista.`);
      if (this.editing()?.id === item.id) this.resetForm();
    }
  }

  protected async completePurchase(): Promise<void> {
    const count = this.facade.inCartCount();
    if (count === 0) return;
    const confirmed = await this.confirmDialog.confirm(
      `Concluir a compra e apagar ${count} ${count === 1 ? 'item' : 'itens'} do carrinho?`,
    );
    if (confirmed) {
      this.facade.completePurchase();
      this.feedback.set(`Compra concluída: ${count} ${count === 1 ? 'item saiu' : 'itens saíram'} da lista.`);
      if (this.editing()?.status === 'no-carrinho') this.resetForm();
    }
  }

  private resetForm(): void {
    this.editing.set(null);
    this.title.set('');
    this.quantity.set('');
    this.note.set('');
    this.status.set('para-comprar');
  }

  protected focusFirstField(): void {
    document.querySelector<HTMLInputElement>('app-market input[name=title]')?.focus();
  }
}
