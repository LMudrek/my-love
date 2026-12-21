import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { HomeFacade } from './home.facade';
import { AgendaCardComponent } from '@presentation/shared/agenda-card/agenda-card.component';
import { formatDateLong } from '@domain/modules/agenda';

export type HomeTab = 'titles' | 'roles' | 'agenda' | 'wedding' | 'wishes' | 'market';

/**
 * Início (F3): saudação, países visitados, grade de resumos navegáveis
 * e próximos compromissos. Sem sortear, sem prévia de mercado (não
 * existem no artefato). Desejos (quero) e Mercado (para comprar)
 * entraram no resumo na F4.
 */
@Component({
  selector: 'app-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AgendaCardComponent],
  template: `
    <section aria-labelledby="home-heading">
      <h2 id="home-heading">Olá, Júlia &amp; Leo</h2>
      <p class="today">{{ facade.todayLong() }}</p>

      <div class="countries">
        <p class="countries-title">Por onde vocês já passaram</p>
        @if (facade.summary().visitedCountries.length === 0) {
          <p class="countries-empty">Nenhum país visitado ainda — a primeira viagem vem aí.</p>
        } @else {
          <p class="countries-count">
            {{ facade.summary().visitedCountries.length }}
            {{ facade.summary().visitedCountries.length === 1 ? 'país visitado' : 'países visitados' }}
          </p>
          <p class="countries-list">{{ facade.summary().visitedCountries.join(' · ') }}</p>
        }
      </div>

      <nav class="summary-grid" aria-label="Resumo dos módulos">
        <button type="button" class="summary-card" (click)="navigate.emit('agenda')">
          <span class="summary-label">Agenda</span>
          <span class="summary-value">{{ facade.summary().agendaNextThreeWeeks }}</span>
          <span class="summary-detail">nas próximas 3 semanas</span>
        </button>
        <button type="button" class="summary-card" (click)="navigate.emit('wedding')">
          <span class="summary-label">Casamento</span>
          <span class="summary-value">{{ weddingValue() }}</span>
          <span class="summary-detail">{{ weddingDetail() }}</span>
        </button>
        <button type="button" class="summary-card" (click)="navigate.emit('roles')">
          <span class="summary-label">Rolês</span>
          <span class="summary-value">{{ facade.summary().roleIdeas }}</span>
          <span class="summary-detail">ideias para fazer</span>
        </button>
        <button type="button" class="summary-card" (click)="navigate.emit('titles')">
          <span class="summary-label">Para ver juntos</span>
          <span class="summary-value">{{ facade.summary().togetherUnwatched }}</span>
          <span class="summary-detail">não vistos</span>
        </button>
        <button type="button" class="summary-card" (click)="navigate.emit('wishes')">
          <span class="summary-label">Desejos</span>
          <span class="summary-value">{{ facade.summary().wishesQuero }}</span>
          <span class="summary-detail">na lista de quero</span>
        </button>
        <button type="button" class="summary-card" (click)="navigate.emit('market')">
          <span class="summary-label">Mercado</span>
          <span class="summary-value">{{ facade.summary().marketToBuy }}</span>
          <span class="summary-detail">para comprar</span>
        </button>
      </nav>

      <h3 class="list-title">Próximos compromissos</h3>
      @if (facade.summary().upcoming.length === 0) {
        <p class="empty">Nada por aqui ainda.</p>
      } @else {
        <div class="cards">
          @for (event of facade.summary().upcoming; track event.id + event.date) {
            <app-agenda-card [event]="event" />
          }
        </div>
      }
    </section>
  `,
  styles: [
    `
      h2 {
        font-size: 32px;
        margin: 8px 0 4px;
      }
      .today {
        color: #3d6d99;
        font-style: italic;
        margin: 0 0 20px;
        text-transform: capitalize;
      }
      .countries {
        text-align: center;
        background: #fffdf7;
        border: 1px solid #c9c0a6;
        border-radius: 6px;
        padding: 20px 16px;
        margin-bottom: 16px;
      }
      .countries-title {
        font-style: italic;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        font-size: 13px;
        color: #a9852f;
        margin: 0 0 8px;
      }
      .countries-count {
        font-family: 'Cormorant Garamond', serif;
        font-size: 36px;
        margin: 0;
        color: #1b3a5c;
      }
      .countries-list,
      .countries-empty {
        color: #3d6d99;
        font-style: italic;
        margin: 4px 0 0;
      }
      .summary-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }
      .summary-card {
        display: grid;
        gap: 2px;
        text-align: left;
        background: #fffdf7;
        border: 1px solid #c9c0a6;
        border-radius: 6px;
        padding: 16px;
        cursor: pointer;
        font: inherit;
        min-height: 44px;
      }
      .summary-card:hover {
        border-color: #a9852f;
      }
      .summary-label {
        font-size: 14px;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: #a9852f;
      }
      .summary-value {
        font-family: 'Cormorant Garamond', serif;
        font-size: 34px;
        line-height: 1.1;
        color: #1b3a5c;
      }
      .summary-detail {
        color: #3d6d99;
        font-style: italic;
        font-size: 15px;
      }
      .list-title {
        font-size: 20px;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: #a9852f;
        border-bottom: 1px solid #c9c0a6;
        padding-bottom: 6px;
        margin-top: 28px;
      }
      .cards {
        display: grid;
        gap: 12px;
        margin-top: 12px;
      }
      .empty {
        color: #3d6d99;
        font-style: italic;
      }
      @media (max-width: 520px) {
        .summary-grid {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class HomeComponent {
  protected readonly facade = inject(HomeFacade);
  readonly navigate = output<HomeTab>();

  protected readonly weddingValue = computed(() => {
    const days = this.facade.summary().weddingDays;
    if (days > 0) return `${days} dias`;
    return days === 0 ? 'É hoje!' : 'Casados!';
  });
  protected readonly weddingDetail = computed(() =>
    formatDateLong(this.facade.summary().weddingDate),
  );
}
