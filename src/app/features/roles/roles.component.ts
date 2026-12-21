import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ROLE_TYPES, RoleType } from '../../domain/catalog/role';
import { RolesFacade } from '../../presentation/roles/roles.facade';
import { RoleCardComponent } from '../../shared/role-card/role-card.component';

/** Rolês (REQ-06 a 08, 10): ideia → juntos → feito, com tipo, lugar, custo e data. */
@Component({
  selector: 'app-roles',
  imports: [FormsModule, RoleCardComponent],
  template: `
    <section aria-labelledby="roles-heading">
      <h2 id="roles-heading">Rolês</h2>
      <p class="intro">
        Uma ideia de passeio. Marque quem quer ir. Quando os dois marcarem, o rolê vai
        para “Ir juntos”.
      </p>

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
        <button type="submit" class="primary" [disabled]="!title().trim()">
          Adicionar rolê
        </button>
      </form>

      @for (group of groups(); track group.key) {
        <section class="list-group">
          <h3>{{ group.label }}</h3>
          @if (group.items.length === 0) {
            <p class="empty">{{ group.empty }}</p>
          } @else {
            <div class="cards">
              @for (item of group.items; track item.id) {
                <app-role-card [item]="item" />
              }
            </div>
          }
        </section>
      }

      @if (facade.roles().length === 0) {
        <p class="empty">
          Nenhum rolê ainda.
          <button type="button" class="link" (click)="facade.loadExamples()">
            Ver com exemplos
          </button>
        </p>
      }
    </section>
  `,
  styles: [
    `
      h2 {
        font-size: 30px;
        margin: 8px 0 4px;
      }
      .intro {
        color: #3d6d99;
        margin: 0 0 16px;
        font-style: italic;
      }
      .form {
        display: grid;
        gap: 12px;
        background: #fffdf7;
        border: 1px solid #c9c0a6;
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
        color: #3d6d99;
      }
      input,
      select {
        display: block;
        width: 100%;
        margin-top: 4px;
        padding: 12px;
        font-family: inherit;
        font-size: 16px;
        border: 1px solid #c9c0a6;
        border-radius: 6px;
        background: #fffdf7;
        color: #1b3a5c;
      }
      .primary {
        min-height: 44px;
        padding: 10px 20px;
        border-radius: 999px;
        border: 1.5px solid #a9852f;
        background: transparent;
        color: #a9852f;
        font-family: 'EB Garamond', serif;
        font-style: italic;
        font-size: 17px;
        cursor: pointer;
      }
      .primary:hover:not(:disabled) {
        background: #a9852f;
        color: #fffdf7;
      }
      .primary:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .list-group {
        margin-top: 24px;
      }
      .list-group h3 {
        font-size: 20px;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: #a9852f;
        border-bottom: 1px solid #c9c0a6;
        padding-bottom: 6px;
      }
      .cards {
        display: grid;
        gap: 16px;
        margin-top: 12px;
      }
      .empty {
        color: #3d6d99;
        font-style: italic;
      }
      .link {
        background: none;
        border: none;
        color: #a9852f;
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
  protected readonly facade = inject(RolesFacade);
  protected readonly roleTypes = ROLE_TYPES;

  protected readonly title = signal('');
  protected readonly type = signal<RoleType>('jantar');
  protected readonly place = signal('');
  protected readonly cost = signal<number | undefined>(undefined);
  protected readonly date = signal('');

  protected groups = () => {
    const lists = this.facade.lists();
    return [
      {
        key: 'unmarked',
        label: 'Ainda sem marcação',
        items: lists.unmarked,
        empty: 'Nada sem marcação por aqui.',
      },
      {
        key: 'together',
        label: 'Ir juntos',
        items: lists.together,
        empty: 'Quando os dois marcarem o mesmo rolê, ele aparece aqui.',
      },
      {
        key: 'leo',
        label: 'Só o Leo quer',
        items: lists.onlyLeonardo,
        empty: 'Nada só do Leo por aqui.',
      },
      {
        key: 'julia',
        label: 'Só a Júlia quer',
        items: lists.onlyJulia,
        empty: 'Nada só da Júlia por aqui.',
      },
      {
        key: 'doing',
        label: 'Fazendo',
        items: lists.doing,
        empty: 'Nada em andamento.',
      },
      {
        key: 'done',
        label: 'Já fomos',
        items: lists.done,
        empty: 'Nenhum rolê feito ainda.',
      },
    ];
  };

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
  }
}
