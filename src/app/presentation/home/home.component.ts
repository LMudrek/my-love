import { ChangeDetectionStrategy, Component, computed, inject, output } from '@angular/core';
import { HomeFacade } from './home.facade';
import { AgendaCardComponent } from '@presentation/shared/agenda-card/agenda-card.component';
import { EmptyStateComponent } from '@presentation/shared/empty-state/empty-state.component';
import { formatDateLong } from '@domain/modules/agenda';

export type HomeTab = 'titles' | 'roles' | 'agenda' | 'wedding' | 'trips' | 'wishes' | 'market';

/**
 * Início (F3): saudação, países visitados, grade de resumos navegáveis
 * e próximos compromissos. Sem sortear, sem prévia de mercado (não
 * existem no artefato). Desejos (quero) e Mercado (para comprar)
 * entraram no resumo na F4.
 */
@Component({
  selector: 'app-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AgendaCardComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="home-heading">
      <p class="eyebrow">Início</p>
      <h2 id="home-heading">Olá, Júlia &amp; Leo</h2>
      <p class="today">{{ facade.todayLong() }}</p>
      <p class="purpose">
        Aqui vocês veem o que pede atenção e escolhem o próximo passo sem procurar aba por aba.
      </p>

      <section class="next-action" aria-labelledby="next-action-heading">
        <div>
          <h3 id="next-action-heading">{{ nextAction().title }}</h3>
          <p>{{ nextAction().description }}</p>
        </div>
        <button type="button" class="primary" (click)="navigate.emit(nextAction().tab)">
          {{ nextAction().action }}
        </button>
      </section>

      <div class="countries">
        <p class="countries-title">Por onde vocês já passaram</p>
        @if (facade.summary().visitedCountries.length === 0) {
          <p class="countries-empty">
              Nenhum país visitado ainda. Quando uma viagem for marcada como feita, ela aparece aqui.
            </p>
            <button type="button" class="text-action" (click)="navigate.emit('trips')">
              Planejar uma viagem
            </button>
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
          <span class="summary-detail">ideias esperando vocês</span>
        </button>
        <button type="button" class="summary-card" (click)="navigate.emit('titles')">
          <span class="summary-label">Para ver juntos</span>
          <span class="summary-value">{{ facade.summary().togetherUnwatched }}</span>
          <span class="summary-detail">para escolher hoje</span>
        </button>
        <button type="button" class="summary-card" (click)="navigate.emit('wishes')">
          <span class="summary-label">Desejos</span>
          <span class="summary-value">{{ facade.summary().wishesQuero }}</span>
          <span class="summary-detail">desejos em aberto</span>
        </button>
        <button type="button" class="summary-card" (click)="navigate.emit('market')">
          <span class="summary-label">Mercado</span>
          <span class="summary-value">{{ facade.summary().marketToBuy }}</span>
          <span class="summary-detail">itens para comprar</span>
        </button>
      </nav>

      <h3 class="list-title">Próximos compromissos</h3>
      @if (facade.summary().upcoming.length === 0) {
        <app-empty-state
          title="Nenhum compromisso próximo"
          description="Adicione um aniversário, uma viagem ou um compromisso do casamento para ele aparecer aqui."
          actionLabel="Adicionar compromisso"
          (action)="navigate.emit('agenda')"
        />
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
      .eyebrow {
        margin: 8px 0 4px;
        color: var(--gold-ink);
        font-size: 14px;
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
      }
      h2 {
        font-size: 36px;
        margin: 0 0 4px;
      }
      .purpose {
        color: var(--blue-ink);
        font-size: 19px;
        margin: 0 0 20px;
      }
      .next-action {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 16px;
        border-left: 3px solid var(--gold);
        background: var(--warm-white);
        padding: 18px;
        margin-bottom: 16px;
      }
      .next-action h3 {
        margin: 0 0 4px;
        font-size: 26px;
      }
      .next-action p {
        margin: 0;
        color: var(--blue-ink);
      }
      .primary {
        flex: 0 0 auto;
        min-height: 48px;
        padding: 10px 18px;
        border: 1.5px solid var(--gold-ink);
        border-radius: 999px;
        background: var(--gold-ink);
        color: var(--warm-white);
        font: inherit;
        font-weight: 700;
        cursor: pointer;
      }
      .text-action {
        min-height: 44px;
        margin-top: 8px;
        border: 0;
        background: none;
        color: var(--gold-ink);
        font: inherit;
        font-weight: 700;
        text-decoration: underline;
        text-underline-offset: 3px;
        cursor: pointer;
      }
      .today {
        color: var(--blue-ink);
        font-style: italic;
        margin: 0 0 20px;
        text-transform: capitalize;
      }
      .countries {
        text-align: center;
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 20px 16px;
        margin-bottom: 16px;
      }
      .countries-title {
        font-style: italic;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        font-size: 14px;
        color: var(--gold-ink);
        margin: 0 0 8px;
      }
      .countries-count {
        font-family: 'Cormorant Garamond', serif;
        font-size: 36px;
        margin: 0;
        color: var(--navy);
      }
      .countries-list,
      .countries-empty {
        color: var(--blue-ink);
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
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 16px;
        cursor: pointer;
        font: inherit;
        min-height: 44px;
      }
      .summary-card:hover {
        border-color: var(--gold-ink);
      }
      .summary-label {
        font-size: 15px;
        font-weight: 700;
        color: var(--gold-ink);
      }
      .summary-value {
        font-family: 'Cormorant Garamond', serif;
        font-size: 34px;
        line-height: 1.1;
        color: var(--navy);
      }
      .summary-detail {
        color: var(--blue-ink);
        font-style: italic;
        font-size: 15px;
      }
      .list-title {
        font-size: 26px;
        color: var(--gold-ink);
        border-bottom: 1px solid var(--beige);
        padding-bottom: 6px;
        margin-top: 28px;
      }
      .cards {
        display: grid;
        gap: 12px;
        margin-top: 12px;
      }
      .empty {
        color: var(--blue-ink);
        font-style: italic;
      }
      @media (max-width: 560px) {
        .next-action {
          display: grid;
        }
        .next-action .primary {
          width: 100%;
        }
        .summary-grid {
          grid-template-columns: 1fr 1fr;
        }
      }
    `,
  ],
})
export class HomeComponent {
  protected readonly facade = inject(HomeFacade);
  readonly navigate = output<HomeTab>();

  protected readonly nextAction = computed(() => {
    const summary = this.facade.summary();
    if (summary.togetherUnwatched > 0) {
      return {
        tab: 'titles' as const,
        title: 'Tem algo para ver juntos',
        description: `${summary.togetherUnwatched} título(s) já têm o voto dos dois ou estão em andamento.`,
        action: 'Ver filmes e séries',
      };
    }
    if (summary.upcoming.length > 0) {
      return {
        tab: 'agenda' as const,
        title: 'O próximo compromisso já está no caminho',
        description: 'Confira a data e veja se falta combinar alguma coisa.',
        action: 'Abrir agenda',
      };
    }
    if (summary.marketToBuy > 0) {
      return {
        tab: 'market' as const,
        title: 'A lista de mercado está esperando',
        description: `${summary.marketToBuy} item(ns) ainda estão para comprar.`,
        action: 'Abrir mercado',
      };
    }
    if (summary.roleIdeas > 0) {
      return {
        tab: 'roles' as const,
        title: 'Que tal tirar um rolê do papel?',
        description: `${summary.roleIdeas} ideia(s) estão esperando o voto dos dois.`,
        action: 'Ver rolês',
      };
    }
    return {
      tab: 'titles' as const,
      title: 'Comecem por uma escolha simples',
      description: 'Busquem uma série ou adicionem um filme e marquem quem quer ver.',
      action: 'Escolher um filme',
    };
  });

  protected readonly weddingValue = computed(() => {
    const days = this.facade.summary().weddingDays;
    if (days > 0) return `${days} dias`;
    return days === 0 ? 'É hoje!' : 'Casados!';
  });
  protected readonly weddingDetail = computed(() =>
    formatDateLong(this.facade.summary().weddingDate),
  );
}
