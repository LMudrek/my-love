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
import { WishesFacade } from './wishes.facade';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import { WishCardComponent } from '@presentation/shared/wish-card/wish-card.component';
import { WHO_LABELS, WHO_VALUES, Who } from '@domain/modules/finance';
import {
  isValidLink,
  WishItem,
  WISH_STATUSES,
  WISH_STATUS_LABELS,
  WishStatus,
} from '@domain/modules/wishes';

/**
 * Desejos (F4): desejo, de quem (Júlia/Leonardo/Casal), preço e link
 * http/https; estados quero → adquirido. Sem categoria.
 */
@Component({
  selector: 'app-wishes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, WishCardComponent, ModuleHeaderComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="wishes-heading">
      <app-module-header
        headingId="wishes-heading"
        eyebrow="Vida a dois"
        title="Desejos"
        purpose="Reúnam o que cada um quer e o que é desejo do casal, com preço e link quando houver."
        nextStep="adicione um desejo e diga de quem ele é."
      />
      @if (feedback()) {
        <p class="feedback" role="status">{{ feedback() }}</p>
      }

      <form class="form" (submit)="save(); $event.preventDefault()">
        <label>
          Desejo
          <input
            type="text"
            [(ngModel)]="title"
            name="title"
            placeholder="Ex.: Kindle Paperwhite"
            required
          />
        </label>
        <div class="row">
          <label>
            De quem
            <select [(ngModel)]="who" name="who">
              @for (w of whoValues; track w) {
                <option [value]="w">{{ whoLabels[w] }}</option>
              }
            </select>
          </label>
          <label>
            Preço em R$ (opcional)
            <input type="number" [(ngModel)]="price" name="price" min="0" step="0.01" />
          </label>
        </div>
        <div class="row">
          <label>
            Link (opcional)
            <input
              type="url"
              [(ngModel)]="link"
              name="link"
              placeholder="https://…"
            />
          </label>
          <label>
            Estado
            <select [(ngModel)]="status" name="status">
              @for (s of statuses; track s) {
                <option [value]="s">{{ statusLabels[s] }}</option>
              }
            </select>
          </label>
        </div>
        <div class="form-actions">
          <button type="submit" class="primary" [disabled]="!canSave()">
            {{ editing() ? 'Salvar desejo' : 'Adicionar desejo' }}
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
        <app-empty-state title="Nenhum desejo ainda" description="Adicione algo que um de vocês quer ou um desejo dos dois para não perder a ideia." actionLabel="Adicionar primeiro desejo" (action)="focusFirstField()" />
      } @else {
        <div class="cards">
          @for (wish of facade.sorted(); track wish.id) {
            <app-wish-card
              [item]="wish"
              (advanceStatus)="facade.advanceStatus(wish.id)"
              (edit)="startEdit(wish)"
              (remove)="remove(wish)"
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
export class WishesComponent {
  protected readonly feedback = signal('');
  protected readonly facade = inject(WishesFacade);
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly statuses = WISH_STATUSES;
  protected readonly statusLabels = WISH_STATUS_LABELS;
  protected readonly whoValues = WHO_VALUES;
  protected readonly whoLabels = WHO_LABELS;

  protected readonly title = signal('');
  protected readonly who = signal<Who>('casal');
  protected readonly price = signal<number | null>(null);
  protected readonly link = signal('');
  protected readonly status = signal<WishStatus>('quero');
  protected readonly editing = signal<WishItem | null>(null);

  protected readonly canSave = computed(
    () =>
      this.title().trim().length > 0 &&
      (this.price() === null || this.price()! >= 0) &&
      isValidLink(this.link().trim()),
  );
  protected readonly hint = computed(() => {
    if (this.title().trim().length === 0) return 'Dê o nome do desejo para salvar.';
    if (this.price() !== null && this.price()! < 0) return 'Preço não pode ser negativo.';
    return 'Link precisa começar com http:// ou https://.';
  });

  protected save(): void {
    if (!this.canSave()) return;
    const data = {
      title: this.title().trim(),
      who: this.who(),
      priceBRL: this.price(),
      link: this.link().trim(),
      status: this.status(),
    };
    const editing = this.editing();
    if (editing) this.facade.edit(editing.id, data);
    else this.facade.add(data);
    this.feedback.set(editing ? `Desejo “${data.title}” atualizado.` : `Desejo “${data.title}” adicionado.`);
    this.resetForm();
  }

  protected startEdit(wish: WishItem): void {
    this.editing.set(wish);
    this.title.set(wish.title);
    this.who.set(wish.who);
    this.price.set(wish.priceBRL);
    this.link.set(wish.link);
    this.status.set(wish.status);
  }

  protected cancelEdit(): void {
    this.resetForm();
  }

  protected async remove(wish: WishItem): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(`Apagar o desejo "${wish.title}"?`);
    if (confirmed) {
      this.facade.remove(wish.id);
      this.feedback.set(`Desejo “${wish.title}” apagado.`);
      if (this.editing()?.id === wish.id) this.resetForm();
    }
  }

  private resetForm(): void {
    this.editing.set(null);
    this.title.set('');
    this.who.set('casal');
    this.price.set(null);
    this.link.set('');
    this.status.set('quero');
  }

  protected focusFirstField(): void {
    document.querySelector<HTMLInputElement>('app-wishes input[name=title]')?.focus();
  }
}
