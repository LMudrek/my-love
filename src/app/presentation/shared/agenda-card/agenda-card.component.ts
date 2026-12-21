import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AgendaEvent, AGENDA_TYPE_LABELS, formatDateBR } from '@domain/modules/agenda';

/** Um evento da agenda na lista. Card burro (T17): só input/output.
 * Evento de viagem é derivado (sem editar/apagar por aqui). */
@Component({
  selector: 'app-agenda-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="card">
      <div class="body">
        <h3>{{ event().title }}</h3>
        <p class="meta">
          {{ dateLabel() }}
          @if (event().time) {
            · {{ event().time }}
          }
          · {{ typeLabel() }}
        </p>
      </div>
      @if (event().source === 'agenda') {
        <div class="actions">
          <button type="button" class="link" (click)="edit.emit()">Editar</button>
          <button type="button" class="link" (click)="remove.emit()">Apagar</button>
        </div>
      }
    </article>
  `,
  styles: [
    `
      .card {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 14px 16px;
      }
      h3 {
        margin: 0 0 4px;
        font-size: 21px;
      }
      .meta {
        color: var(--blue-ink);
        margin: 0;
        font-size: 15px;
      }
      .actions {
        display: flex;
        flex-direction: column;
        align-items: end;
      }
      .link {
        background: none;
        border: none;
        color: var(--gold-ink);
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
export class AgendaCardComponent {
  readonly event = input.required<AgendaEvent>();
  readonly edit = output<void>();
  readonly remove = output<void>();

  protected readonly dateLabel = computed(() => formatDateBR(this.event().date));
  protected readonly typeLabel = computed(() => AGENDA_TYPE_LABELS[this.event().type]);
}
