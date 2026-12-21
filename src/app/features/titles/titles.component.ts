import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TitleKind, TitleSearchResult } from '../../domain/catalog/title';
import { StoreService } from '../../core/services/store.service';
import { TitleSearchService } from '../../core/services/title-search.service';
import { TitleCardComponent } from '../../shared/title-card/title-card.component';

/**
 * Filmes e Séries (REQ-01 a 05, 09, 10).
 * Busca externa via TVMaze (séries, sem chave) + cadastro manual.
 * A busca externa não cobre filmes ainda — o TMDB entra quando houver
 * chave; até lá, filmes entram pelo cadastro manual.
 */
@Component({
  selector: 'app-titles',
  imports: [FormsModule, TitleCardComponent],
  template: `
    <section aria-labelledby="titles-heading">
      <h2 id="titles-heading">Filmes e séries</h2>
      <p class="intro">
        Busque uma série, marque quem quer ver. Quando os dois marcarem, ela vai para
        “Ver juntos”.
      </p>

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
        <button type="submit" class="primary" [disabled]="loading() || query().trim().length < 2">
          {{ loading() ? 'Buscando…' : 'Buscar' }}
        </button>
      </form>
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
          <button type="submit" class="primary" [disabled]="!manualTitle().trim()">
            Adicionar à lista
          </button>
        </form>
      </details>

      @for (group of groups(); track group.key) {
        <section class="list-group">
          <h3>{{ group.label }}</h3>
          @if (group.items.length === 0) {
            <p class="empty">{{ group.empty }}</p>
          } @else {
            <div class="cards">
              @for (item of group.items; track item.id) {
                <app-title-card [item]="item" />
              }
            </div>
          }
        </section>
      }

      @if (store.titles().length === 0) {
        <p class="empty">
          Nada por aqui ainda.
          <button type="button" class="link" (click)="store.loadExamples()">
            Ver com exemplos
          </button>
        </p>
      }
      <p class="credit">
        Dados de séries: TVMaze, licença CC BY-SA. Filme e série adicionados manual
        ficam só no seu navegador.
      </p>
    </section>
  `,
  styles: [
    `
      h2 {
        font-size: 30px;
        margin: 8px 0 4px;
      }
      .intro,
      .hint,
      .credit {
        color: #3d6d99;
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
        white-space: nowrap;
      }
      .primary:hover:not(:disabled) {
        background: #a9852f;
        color: #fffdf7;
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
        border: 1px solid #c9c0a6;
        border-radius: 6px;
        background: #fffdf7;
      }
      .state.error {
        border-color: #a9852f;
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
        background: #fffdf7;
        border: 1px solid #c9c0a6;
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
        color: #3d6d99;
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
        background: #fffdf7;
        border: 1px solid #c9c0a6;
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
  protected readonly store = inject(StoreService);
  private readonly searchService = inject(TitleSearchService);

  protected readonly query = signal('');
  protected readonly results = signal<TitleSearchResult[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal(false);
  protected readonly searched = signal(false);

  protected readonly manualTitle = signal('');
  protected readonly manualKind = signal<TitleKind>('filme');
  protected readonly manualYear = signal<number | undefined>(undefined);
  protected readonly manualWhere = signal('');

  protected groups = () => {
    const lists = this.store.titleLists();
    return [
      {
        key: 'unmarked',
        label: 'Ainda sem marcação',
        items: lists.unmarked,
        empty: 'Nada sem marcação por aqui.',
      },
      {
        key: 'together',
        label: 'Ver juntos',
        items: lists.together,
        empty: 'Quando os dois marcarem o mesmo título, ele aparece aqui.',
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
        key: 'watching',
        label: 'Assistindo',
        items: lists.watching,
        empty: 'Nada em andamento.',
      },
      {
        key: 'watched',
        label: 'Já vimos',
        items: lists.watched,
        empty: 'Nada assistido ainda — e as notas de 1 a 5 aparecem aqui.',
      },
    ];
  };

  protected search(): void {
    const q = this.query().trim();
    if (q.length < 2) return;
    this.loading.set(true);
    this.error.set(false);
    this.searchService.search(q, 'serie').subscribe({
      next: (results) => {
        this.results.set(results);
        this.searched.set(true);
        this.loading.set(false);
      },
      error: () => {
        this.results.set([]);
        this.error.set(true);
        this.searched.set(true);
        this.loading.set(false);
      },
    });
  }

  protected addFromSearch(r: TitleSearchResult): void {
    this.store.addTitle({
      title: r.title,
      kind: r.kind,
      year: r.year,
      posterUrl: r.posterUrl,
      synopsis: r.synopsis,
      source: r.source,
      externalId: r.externalId,
    });
    this.results.set(this.results().filter((x) => x.externalId !== r.externalId));
  }

  protected addManual(): void {
    const title = this.manualTitle().trim();
    if (!title) return;
    this.store.addTitle({
      title,
      kind: this.manualKind(),
      year: this.manualYear(),
      whereToWatch: this.manualWhere().trim(),
      source: 'manual',
    });
    this.manualTitle.set('');
    this.manualYear.set(undefined);
    this.manualWhere.set('');
  }
}
