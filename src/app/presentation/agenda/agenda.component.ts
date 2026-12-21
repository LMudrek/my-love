import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EmptyStateComponent } from '@presentation/shared/empty-state/empty-state.component';
import { ModuleHeaderComponent } from '@presentation/shared/module-header/module-header.component';
import { AgendaFacade } from './agenda.facade';
import { AgendaCardComponent } from '@presentation/shared/agenda-card/agenda-card.component';
import { ConfirmDialogService } from '@presentation/shared/confirm-dialog/confirm-dialog.service';
import {
  AgendaEvent,
  AgendaItem,
  AGENDA_TYPES,
  AGENDA_TYPE_LABELS,
  AgendaType,
  formatMonthYear,
} from '@domain/modules/agenda';

/**
 * Agenda (F3): calendário mensal navegável + compromissos do mês.
 * Aniversários casam por mês-dia (recorrência anual derivada) e
 * viagens com data aparecem como evento. CRUD com diálogo próprio
 * para apagar; editar reusa o formulário.
 */
@Component({
  selector: 'app-agenda',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, AgendaCardComponent, ModuleHeaderComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="agenda-heading">
      <app-module-header
        headingId="agenda-heading"
        eyebrow="Juntos"
        title="Agenda"
        purpose="Veja os compromissos dos dois mês a mês, sem perder aniversários e datas importantes."
        nextStep="adicione o próximo compromisso com nome e data."
      />
      @if (feedback()) {
        <p class="feedback" role="status">{{ feedback() }}</p>
      }

      <div class="calendar" aria-label="Calendário mensal">
        <div class="calendar-head">
          <button type="button" class="nav" aria-label="Mês anterior" (click)="moveMonth(-1)">
            ‹
          </button>
          <h3 class="month">{{ monthLabel() }}</h3>
          <button type="button" class="nav" aria-label="Próximo mês" (click)="moveMonth(1)">
            ›
          </button>
        </div>
        <table>
          <thead>
            <tr>
              <th scope="col">D</th>
              <th scope="col">S</th>
              <th scope="col">T</th>
              <th scope="col">Q</th>
              <th scope="col">Q</th>
              <th scope="col">S</th>
              <th scope="col">S</th>
            </tr>
          </thead>
          <tbody>
            @for (week of grid(); track $index) {
              <tr>
                @for (day of week; track day.date) {
                  <td
                    [class.outside]="!day.inMonth"
                    [class.today]="day.isToday"
                    [class.has-event]="day.hasEvent"
                    [attr.aria-current]="day.isToday ? 'date' : null"
                  >
                    {{ day.day }}
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>

      <form class="form" (submit)="save(); $event.preventDefault()">
        <label>
          Compromisso
          <input
            type="text"
            [(ngModel)]="title"
            name="title"
            placeholder="Ex.: Dentista"
            required
          />
        </label>
        <div class="row">
          <label>
            Data
            <input type="date" [(ngModel)]="date" name="date" required />
          </label>
          <label>
            Hora (opcional)
            <input type="time" [(ngModel)]="time" name="time" />
          </label>
        </div>
        <label>
          Tipo
          <select [(ngModel)]="type" name="type">
            @for (t of agendaTypes; track t) {
              <option [value]="t">{{ typeLabels[t] }}</option>
            }
          </select>
        </label>
        <div class="form-actions">
          <button type="submit" class="primary" [disabled]="!canSave()">
            {{ editing() ? 'Salvar compromisso' : 'Adicionar compromisso' }}
          </button>
          @if (editing()) {
            <button type="button" class="link" (click)="cancelEdit()">Cancelar edição</button>
          }
        </div>
        @if (!canSave()) {
          <p class="hint">Dê um nome e uma data ao compromisso para salvar.</p>
        }
      </form>

      <h3 class="list-title">Compromissos de {{ monthLabel() }}</h3>
      @if (monthEvents().length === 0) {
        <app-empty-state title="Nenhum compromisso neste mês" description="Adicione um compromisso acima ou navegue para outro mês para ver o que vem depois." actionLabel="Preencher compromisso" (action)="focusFirstField()" />
      } @else {
        <div class="cards">
          @for (event of monthEvents(); track event.id + event.date) {
            <app-agenda-card
              [event]="event"
              (edit)="startEdit(event)"
              (remove)="remove(event)"
            />
          }
        </div>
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
      .calendar {
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 16px;
        margin-bottom: 16px;
      }
      .calendar-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
      }
      .month {
        margin: 0;
        font-size: 22px;
        text-transform: capitalize;
      }
      .nav {
        min-width: 44px;
        min-height: 44px;
        border-radius: 999px;
        border: 1.5px solid var(--gold-ink);
        background: var(--gold-ink);
        color: var(--warm-white);
        font-size: 22px;
        cursor: pointer;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        text-align: center;
      }
      th {
        color: var(--blue-ink);
        font-size: 13px;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        padding: 6px 0;
      }
      td {
        padding: 9px 0;
        border-radius: 999px;
        color: var(--navy);
      }
      td.outside {
        color: var(--beige);
      }
      td.has-event {
        background: #f0e4c3;
        font-weight: 700;
      }
      td.today {
        outline: 2px solid var(--gold-ink);
        outline-offset: -2px;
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
      .hint,
      .empty {
        color: var(--blue-ink);
        font-style: italic;
      }
      .hint {
        font-size: 14px;
        margin: 0;
      }
      .list-title {
        font-size: 20px;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: var(--gold-ink);
        border-bottom: 1px solid var(--beige);
        padding-bottom: 6px;
        margin-top: 24px;
      }
      .cards {
        display: grid;
        gap: 12px;
        margin-top: 12px;
      }
      .link {
        background: none;
        border: none;
        color: var(--gold-ink);
        text-decoration: underline;
        cursor: pointer;
        font: inherit;
        min-height: 44px;
        padding: 0 8px;
      }
      @media (max-width: 520px) {
        .row {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class AgendaComponent {
  protected readonly feedback = signal('');
  protected readonly facade = inject(AgendaFacade);
  private readonly confirmDialog = inject(ConfirmDialogService);
  protected readonly agendaTypes = AGENDA_TYPES;
  protected readonly typeLabels = AGENDA_TYPE_LABELS;

  private readonly initial = new Date();
  protected readonly year = signal(this.initial.getFullYear());
  protected readonly month = signal(this.initial.getMonth() + 1);

  protected readonly monthLabel = computed(() => formatMonthYear(this.year(), this.month()));
  protected readonly monthEvents = computed(() =>
    this.facade.eventsInMonth(this.year(), this.month()),
  );
  protected readonly grid = computed(() => this.facade.grid(this.year(), this.month()));

  protected readonly title = signal('');
  protected readonly date = signal('');
  protected readonly time = signal('');
  protected readonly type = signal<AgendaType>('compromisso');
  protected readonly editing = signal<AgendaItem | null>(null);

  protected readonly canSave = computed(
    () => this.title().trim().length > 0 && this.date().length > 0,
  );

  protected moveMonth(delta: number): void {
    const next = new Date(Date.UTC(this.year(), this.month() - 1 + delta, 1));
    this.year.set(next.getUTCFullYear());
    this.month.set(next.getUTCMonth() + 1);
  }

  protected save(): void {
    if (!this.canSave()) return;
    const data = {
      title: this.title().trim(),
      date: this.date(),
      time: this.time() || null,
      type: this.type(),
    };
    const editing = this.editing();
    if (editing) {
      this.facade.edit(editing.id, data);
    } else {
      this.facade.add(data);
    }
    this.feedback.set(editing ? `Compromisso “${data.title}” atualizado.` : `Compromisso “${data.title}” adicionado à agenda.`);
    this.resetForm();
  }

  protected startEdit(event: AgendaEvent): void {
    const item = this.facade.itemById(event.id);
    if (!item) return;
    this.editing.set(item);
    this.title.set(item.title);
    this.date.set(item.date);
    this.time.set(item.time ?? '');
    this.type.set(item.type);
  }

  protected cancelEdit(): void {
    this.resetForm();
  }

  protected async remove(event: AgendaEvent): Promise<void> {
    const confirmed = await this.confirmDialog.confirm(
      `Apagar o compromisso "${event.title}"?`,
    );
    if (confirmed) {
      this.facade.remove(event.id);
      this.feedback.set(`Compromisso “${event.title}” apagado.`);
      if (this.editing()?.id === event.id) this.resetForm();
    }
  }

  private resetForm(): void {
    this.editing.set(null);
    this.title.set('');
    this.date.set('');
    this.time.set('');
    this.type.set('compromisso');
  }

  protected focusFirstField(): void {
    document.querySelector<HTMLInputElement>('app-agenda input[name=title]')?.focus();
  }
}
