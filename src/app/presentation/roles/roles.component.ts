import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EmptyStateComponent } from '@presentation/shared/empty-state/empty-state.component';
import { ModuleHeaderComponent } from '@presentation/shared/module-header/module-header.component';
import { ROLE_TYPES, RoleType } from '@domain/catalog/role';
import { RolesFacade } from './roles.facade';
import { RoleCardComponent } from '@presentation/shared/role-card/role-card.component';

/** Rolês (REQ-06 a 08, 10): ideia → juntos → feito, com tipo, lugar, custo e data. */
@Component({
  selector: 'app-roles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RoleCardComponent, ModuleHeaderComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="roles-heading">
      <app-module-header
        headingId="roles-heading"
        eyebrow="Juntos"
        title="Rolês"
        purpose="Transformem ideias de passeio em planos que os dois querem fazer."
        nextStep="adicione uma ideia e marquem quem quer ir."
      />
      @if (feedback()) {
        <p class="feedback" role="status">{{ feedback() }}</p>
      }

      <form class="form" (submit)="addRole(); $event.preventDefault()">
        <label>
          O que vamos fazer?
          <input
            type="text"
            [(ngModel)]="title"
            name="title"
            placeholder="Ex.: Jantar italiano"
            required
          />
        </label>
        <div class="row">
          <label>
            Tipo
            <select [(ngModel)]="type" name="type">
              @for (t of roleTypes; track t) {
                <option [value]="t">{{ t }}</option>
              }
            </select>
          </label>
          <label>
            Lugar (opcional)
            <input type="text" [(ngModel)]="place" name="place" placeholder="Ex.: Centro" />
          </label>
        </div>
        <div class="row">
          <label>
            Custo em R$ (opcional)
            <input type="number" [(ngModel)]="cost" name="cost" min="0" step="0.01" />
          </label>
          <label>
            Data (opcional)
            <input type="date" [(ngModel)]="date" name="date" />
          </label>
        </div>
        <button type="submit" class="primary" [disabled]="!canAdd()">
          Adicionar rolê
        </button>
        @if (!canAdd()) {
          <p class="hint">Dê um nome ao rolê para adicionar.</p>
        }
      </form>

      @for (group of facade.groups(); track group.key) {
        <section class="list-group">
          <h3>{{ group.label }}</h3>
          @if (group.items.length === 0) {
            <p class="empty">{{ group.empty }}</p>
          } @else {
            <div class="cards">
              @for (item of group.items; track item.id) {
                <app-role-card
                  [item]="item"
                  (toggleWanted)="facade.toggleWanted(item.id, $event)"
                  (statusChange)="facade.setStatus(item.id, $event)"
                  (remove)="facade.remove(item.id)"
                />
              }
            </div>
          }
        </section>
      }

      @if (facade.roles().length === 0) {
        <app-empty-state title="Nenhum rolê ainda" description="Adicione uma ideia simples, como um jantar ou uma caminhada, e marquem quem quer ir." actionLabel="Criar primeiro rolê" (action)="focusFirstField()" />
        <p class="empty"><button type="button" class="link" (click)="facade.loadExamples()">
            Ver com exemplos
          </button></p>
      }
    </section>
  `,
  styles: [
    `
      .feedback { border-left: 3px solid var(--gold); background: var(--warm-white); color: var(--navy); padding: 12px 16px; margin: 0 0 16px; }

      h2 {
        font-size: 30px;
        margin: 8px 0 4px;
      }
      .intro {
        color: var(--blue-ink);
        margin: 0 0 16px;
        font-style: italic;
      }
      .form {
        display: grid;
        gap: 12px;
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 16px;
        margin-bottom: 8px;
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
      .primary {
        min-height: 44px;
        padding: 10px 20px;
        border-radius: 999px;
        border: 1.5px solid var(--gold-ink);
        background: var(--gold-ink);
        color: var(--warm-white);
        font-family: 'EB Garamond', serif;
        font-style: italic;
        font-size: 17px;
        cursor: pointer;
      }
      .primary:hover:not(:disabled) {
        background: var(--gold-ink);
        color: var(--warm-white);
      }
      .primary:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .hint {
        color: var(--blue-ink);
        font-size: 14px;
        margin: 0;
        font-style: italic;
      }
      .list-group {
        margin-top: 24px;
      }
      .list-group h3 {
        font-size: 20px;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: var(--gold-ink);
        border-bottom: 1px solid var(--beige);
        padding-bottom: 6px;
      }
      .cards {
        display: grid;
        gap: 16px;
        margin-top: 12px;
      }
      .empty {
        color: var(--blue-ink);
        font-style: italic;
      }
      .link {
        background: none;
        border: none;
        color: var(--gold-ink);
        text-decoration: underline;
        cursor: pointer;
        font: inherit;
        min-height: 44px;
      }
      @media (max-width: 520px) {
        .row {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class RolesComponent {
  protected readonly feedback = signal('');
  protected readonly facade = inject(RolesFacade);
  protected readonly roleTypes = ROLE_TYPES;

  protected readonly title = signal('');
  protected readonly type = signal<RoleType>('jantar');
  protected readonly place = signal('');
  protected readonly cost = signal<number | undefined>(undefined);
  protected readonly date = signal('');

  protected readonly canAdd = computed(() => this.title().trim().length > 0);

  protected addRole(): void {
    const title = this.title().trim();
    if (!title) return;
    this.facade.addRole({
      title,
      type: this.type(),
      place: this.place().trim() || undefined,
      costBRL: this.cost(),
      date: this.date() || undefined,
    });
    this.title.set('');
    this.place.set('');
    this.cost.set(undefined);
    this.date.set('');
    this.feedback.set(`Rolê “${title}” adicionado. Marquem quem quer ir.`);
  }

  protected focusFirstField(): void {
    document.querySelector<HTMLInputElement>('app-roles input[name=title]')?.focus();
  }
}
