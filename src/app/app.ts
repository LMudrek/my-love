import { Component, inject, signal } from '@angular/core';
import { syncFooterText } from './domain/sync/sync-decision';
import { StoreService } from './core/services/store.service';
import { SyncService } from './core/services/sync.service';
import { CoupleComponent } from './features/couple/couple.component';
import { RolesComponent } from './features/roles/roles.component';
import { TitlesComponent } from './features/titles/titles.component';

type Tab = 'titles' | 'roles';

/** Central do Casal — MVP 1: Vamos fazer juntos. Sem conta, sem senha. */
@Component({
  selector: 'app-root',
  imports: [TitlesComponent, RolesComponent, CoupleComponent],
  template: `
    <div class="awning" aria-hidden="true"></div>
    <header class="hero">
      <p class="eyebrow">Central do Casal</p>
      <h1>Vamos fazer juntos</h1>
      <p class="subtitle">de Leo e Júlia, aos poucos</p>
      <p class="people">
        <span class="person leo">● Leonardo</span>
        <span class="person julia">● Júlia</span>
      </p>
    </header>

    <nav class="tabs" aria-label="Seções do MVP 1">
      <button
        type="button"
        [class.active]="tab() === 'titles'"
        [attr.aria-current]="tab() === 'titles' ? 'page' : null"
        (click)="tab.set('titles')"
      >
        Filmes e séries
      </button>
      <button
        type="button"
        [class.active]="tab() === 'roles'"
        [attr.aria-current]="tab() === 'roles' ? 'page' : null"
        (click)="tab.set('roles')"
      >
        Rolês
      </button>
    </nav>

    <main>
      <app-couple />
      @if (tab() === 'titles') {
        <app-titles />
      } @else {
        <app-roles />
      }
    </main>

    <footer>
      <p>
        Feito com o tempo, juntos ·
        {{ syncFooterText(sync.mode(), sync.status(), sync.lastSyncAt()) }}
      </p>
      <button type="button" class="link" (click)="exportData()">Exportar meus dados</button>
      <button type="button" class="link danger" (click)="clear()">Apagar tudo</button>
    </footer>
  `,
  styles: [
    `
      .awning {
        height: 26px;
        background: repeating-linear-gradient(
          90deg,
          #fffdf7 0 40px,
          #1b3a5c 40px 80px
        );
        border-bottom: 1px solid #c9c0a6;
      }
      .hero {
        text-align: center;
        padding: 32px 16px 8px;
      }
      .eyebrow {
        font-style: italic;
        letter-spacing: 0.28em;
        text-transform: uppercase;
        font-size: 12px;
        color: #3d6d99;
        margin: 0 0 8px;
      }
      h1 {
        font-family: 'Cormorant Garamond', serif;
        font-weight: 500;
        font-size: clamp(34px, 8vw, 58px);
        line-height: 1.05;
        margin: 0;
      }
      .subtitle {
        font-style: italic;
        color: #3d6d99;
        font-size: 19px;
        margin: 8px 0 12px;
      }
      .people {
        display: flex;
        justify-content: center;
        gap: 16px;
        margin: 0;
        font-size: 16px;
      }
      .person.leo {
        color: #1b3a5c;
      }
      .person.julia {
        color: #a9852f;
      }
      .tabs {
        display: flex;
        gap: 8px;
        justify-content: center;
        margin: 20px 0 8px;
        padding: 0 16px;
      }
      .tabs button {
        flex: 1;
        max-width: 220px;
        min-height: 48px;
        border-radius: 999px;
        border: 1.5px solid #a9852f;
        background: transparent;
        color: #a9852f;
        font-family: 'EB Garamond', serif;
        font-style: italic;
        font-size: 18px;
        cursor: pointer;
      }
      .tabs button.active {
        background: #a9852f;
        color: #fffdf7;
      }
      main {
        max-width: 640px;
        margin: 0 auto;
        padding: 16px 16px 40px;
      }
      footer {
        text-align: center;
        padding: 0 16px 48px;
        color: #3d6d99;
        font-size: 14px;
      }
      footer p {
        text-transform: uppercase;
        letter-spacing: 0.12em;
        font-size: 12px;
        opacity: 0.7;
      }
      .link {
        background: none;
        border: none;
        color: #a9852f;
        text-decoration: underline;
        cursor: pointer;
        font: inherit;
        min-height: 44px;
        padding: 0 8px;
      }
      .link.danger {
        color: #3d6d99;
      }
    `,
  ],
})
export class App {
  protected readonly tab = signal<Tab>('titles');
  private readonly store = inject(StoreService);
  /** Instancia o SyncService (providedIn root é lazy — sem isso ele nunca liga). */
  protected readonly sync = inject(SyncService);
  protected readonly syncFooterText = syncFooterText;

  protected exportData(): void {
    // Inclui os tombstones (B10): sem eles, reimportar o JSON ressuscita
    // itens apagados. exportState já traz {titles, roles, deleted}.
    const data = JSON.stringify(this.store.exportState(), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'central-do-casal-mvp1.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  protected clear(): void {
    if (confirm('Apagar todos os títulos e rolês salvos neste navegador?')) {
      this.store.clearAll();
      // Garante o push dos tombstones (H2): o effect do SyncService
      // também dispara, mas o push não pode depender só dele.
      this.sync.notifyLocalChange();
    }
  }
}
