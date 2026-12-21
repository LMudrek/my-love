import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EmptyStateComponent } from '@presentation/shared/empty-state/empty-state.component';
import { ModuleHeaderComponent } from '@presentation/shared/module-header/module-header.component';
import { TitleKind, TitleSearchResult } from '@domain/catalog/title';
import { TitlesFacade } from './titles.facade';
import { TitleCardComponent } from '@presentation/shared/title-card/title-card.component';

/**
 * Filmes e Séries (REQ-01 a 05, 09, 10).
 * Busca externa via TVMaze (séries, sem chave) + cadastro manual.
 * A busca externa não cobre filmes ainda — o TMDB entra quando houver
 * chave; até lá, filmes entram pelo cadastro manual.
 */
@Component({
  selector: 'app-titles',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TitleCardComponent, ModuleHeaderComponent, EmptyStateComponent],
  template: `
    <section aria-labelledby="titles-heading">
      <app-module-header
        headingId="titles-heading"
        eyebrow="Juntos"
        title="Filmes e séries"
        purpose="Guardem o que cada um quer ver e descubram o que os dois querem ver juntos."
        nextStep="busque uma série ou adicione um filme manual e marque quem quer ver."
      />
      @if (feedback()) {
        <p class="feedback" role="status">{{ feedback() }}</p>
      }

      <form class="search" (submit)="search(); $event.preventDefault()">
        <label>
          Buscar série
          <input
            type="search"
            [(ngModel)]="query"
            name="query"
            placeholder="Ex.: The Last of Us"
            aria-label="Buscar série"
            autocomplete="off"
          />
        </label>
        <button type="submit" class="primary" [disabled]="loading() || !canSearch()">
          {{ loading() ? 'Buscando…' : 'Buscar' }}
        </button>
      </form>
      @if (query().trim().length === 1) {
        <p class="hint">Digite pelo menos 2 letras para buscar.</p>
      }
      <p class="hint">
        A busca externa é de séries, via TVMaze (grátis, sem chave). Filmes entram pelo
        cadastro manual abaixo — o TMDB, que cobre filmes, entra quando houver chave.
      </p>

      @if (loading()) {
        <p class="state" role="status">Buscando na TVMaze…</p>
      } @else if (error()) {
        <p class="state error" role="alert">
          Não consegui buscar agora. Tente de novo ou adicione manual.
        </p>
      } @else if (searched() && results().length === 0) {
        <p class="state">
          Nada encontrado com esse nome. Confira a grafia ou adicione manual.
        </p>
      }

      @if (results().length > 0) {
        <ul class="results">
          @for (r of results(); track r.externalId) {
            <li class="result">
              @if (r.posterUrl) {
                <img [src]="r.posterUrl" [alt]="'Pôster de ' + r.title" loading="lazy" />
              }
              <div>
                <strong>{{ r.title }}</strong>
                @if (r.year) {
                  <span> · {{ r.year }}</span>
                }
                <span class="source"> · Série · TVMaze</span>
                @if (r.synopsis) {
                  <p class="synopsis">{{ r.synopsis }}</p>
                }
              </div>
              <button type="button" class="primary" (click)="addFromSearch(r)">Adicionar</button>
            </li>
          }
        </ul>
      }

      <details class="manual">
        <summary>Adicionar manual (filme ou série)</summary>
        <form (submit)="addManual(); $event.preventDefault()">
          <label>
            Título
            <input type="text" [(ngModel)]="manualTitle" name="manualTitle" required />
          </label>
          <label>
            Tipo
            <select [(ngModel)]="manualKind" name="manualKind">
              <option value="filme">Filme</option>
              <option value="serie">Série</option>
            </select>
          </label>
          <label>
            Ano (opcional)
            <input type="number" [(ngModel)]="manualYear" name="manualYear" min="1900" max="2100" />
          </label>
          <label>
            Onde assistir (opcional)
            <input
              type="text"
              [(ngModel)]="manualWhere"
              name="manualWhere"
              placeholder="Ex.: Netflix"
            />
          </label>
          <button type="submit" class="primary" [disabled]="!canAddManual()">
            Adicionar à lista
          </button>
          @if (!canAddManual()) {
            <p class="hint">Dê um título para adicionar à lista.</p>
          }
        </form>
      </details>

      @for (group of facade.groups(); track group.key) {
        <section class="list-group">
          <h3>{{ group.label }}</h3>
          @if (group.items.length === 0) {
            <p class="empty">{{ group.empty }}</p>
          } @else {
            <div class="cards">
              @for (item of group.items; track item.id) {
                <app-title-card
                  [item]="item"
                  (toggleWanted)="facade.toggleWanted(item.id, $event)"
                  (statusChange)="facade.setStatus(item.id, $event)"
                  (ratingChange)="facade.setRating(item.id, $event.person, $event.stars)"
                  (whereToWatchChange)="facade.setWhereToWatch(item.id, $event)"
                  (remove)="facade.remove(item.id)"
                />
              }
            </div>
          }
        </section>
      }

      @if (facade.titles().length === 0) {
        <app-empty-state title="Nenhum filme ou série ainda" description="Busque uma série acima ou adicione um filme manual. Depois, cada um marca se quer ver." actionLabel="Adicionar primeiro título" (action)="focusFirstField()" />
        <p class="empty"><button type="button" class="link" (click)="facade.loadExamples()">
            Ver com exemplos
          </button></p>
      }
      <p class="credit">
        Dados de séries: TVMaze, licença CC BY-SA. Filme e série adicionados manual
        ficam só no seu navegador.
      </p>
    </section>
  `,
  styles: [
    `
      .feedback { border-left: 3px solid var(--gold); background: var(--warm-white); color: var(--navy); padding: 12px 16px; margin: 0 0 16px; }

      h2 {
        font-size: 30px;
        margin: 8px 0 4px;
      }
      .intro,
      .hint,
      .credit {
        color: var(--blue-ink);
      }
      .intro {
        margin: 0 0 16px;
        font-style: italic;
      }
      .search {
        display: flex;
        gap: 8px;
        align-items: end;
      }
      .search label {
        flex: 1;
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
        white-space: nowrap;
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
        font-size: 14px;
        margin: 8px 0 16px;
      }
      .state {
        padding: 12px;
        border: 1px solid var(--beige);
        border-radius: 6px;
        background: var(--warm-white);
      }
      .state.error {
        border-color: var(--gold-ink);
      }
      .results {
        list-style: none;
        padding: 0;
        margin: 0 0 16px;
        display: grid;
        gap: 8px;
      }
      .result {
        display: flex;
        gap: 12px;
        align-items: center;
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 12px;
      }
      .result img {
        width: 52px;
        height: 78px;
        object-fit: cover;
        border-radius: 4px;
      }
      .result > div {
        flex: 1;
        min-width: 0;
      }
      .source {
        color: var(--blue-ink);
        font-size: 14px;
      }
      .synopsis {
        margin: 4px 0 0;
        font-size: 14px;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .manual {
        background: var(--warm-white);
        border: 1px solid var(--beige);
        border-radius: 6px;
        padding: 12px 16px;
        margin-bottom: 24px;
      }
      .manual summary {
        cursor: pointer;
        font-size: 18px;
        min-height: 44px;
        display: flex;
        align-items: center;
      }
      .manual form {
        display: grid;
        gap: 12px;
        margin-top: 12px;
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
      .credit {
        font-size: 13px;
        margin-top: 24px;
      }
      @media (max-width: 520px) {
        .search {
          flex-direction: column;
          align-items: stretch;
        }
        .result {
          flex-wrap: wrap;
        }
      }
    `,
  ],
})
export class TitlesComponent {
  protected readonly feedback = signal('');
  protected readonly facade = inject(TitlesFacade);

  protected readonly query = signal('');
  protected readonly results = signal<TitleSearchResult[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal(false);
  protected readonly searched = signal(false);

  protected readonly manualTitle = signal('');
  protected readonly manualKind = signal<TitleKind>('filme');
  protected readonly manualYear = signal<number | undefined>(undefined);
  protected readonly manualWhere = signal('');

  protected readonly canSearch = computed(() => this.query().trim().length >= 2);
  protected readonly canAddManual = computed(() => this.manualTitle().trim().length > 0);

  protected async search(): Promise<void> {
    const q = this.query().trim();
    if (q.length < 2) return;
    this.loading.set(true);
    this.error.set(false);
    try {
      const results = await this.facade.search(q);
      // null = busca substituída por uma mais nova (T20): quem manda
      // na tela (e no loading) é a busca vigente, não esta.
      if (results === null) return;
      this.results.set(results);
      this.searched.set(true);
      this.loading.set(false);
    } catch {
      this.results.set([]);
      this.error.set(true);
      this.searched.set(true);
      this.loading.set(false);
    }
  }

  protected addFromSearch(r: TitleSearchResult): void {
    this.facade.addTitle({
      title: r.title,
      kind: r.kind,
      year: r.year,
      posterUrl: r.posterUrl,
      synopsis: r.synopsis,
      source: r.source,
      externalId: r.externalId,
    });
    this.results.set(this.results().filter((x) => x.externalId !== r.externalId));
    this.feedback.set(`“${r.title}” entrou na lista. Marquem quem quer ver.`);
  }

  protected addManual(): void {
    const title = this.manualTitle().trim();
    if (!title) return;
    this.facade.addTitle({
      title,
      kind: this.manualKind(),
      year: this.manualYear(),
      whereToWatch: this.manualWhere().trim(),
      source: 'manual',
    });
    this.manualTitle.set('');
    this.manualYear.set(undefined);
    this.manualWhere.set('');
    this.feedback.set(`“${title}” entrou na lista. Marquem quem quer ver.`);
  }

  protected focusFirstField(): void {
    document.querySelector<HTMLInputElement>('app-titles input[name=query]')?.focus();
  }
}
