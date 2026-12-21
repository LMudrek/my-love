import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PersonId } from '../../domain/catalog/person';
import { isValidInviteCode, normalizeInviteCode } from '../../domain/couple/invite-code';
import { classifyJoinFailure, isJoinFailure } from '../../domain/sync/join-flow';
import { hasLocalData } from '../../domain/sync/sync-decision';
import { parseImport } from '../../domain/sync/validation';
import { StoreService } from '../../core/services/store.service';
import { SyncService } from '../../core/services/sync.service';

/**
 * Nossa central — criar ou entrar com código de convite.
 * Só aparece quando o Worker está configurado (environment.workerUrl).
 * Sem Worker, o app é o MVP 1 puro e esta seção nem é renderizada.
 */
@Component({
  selector: 'app-couple',
  imports: [FormsModule],
  template: `
    @if (sync.enabled) {
      <section class="couple" aria-labelledby="couple-heading">
        <h2 id="couple-heading">Nossa central</h2>

        @if (sync.mode() === 'cloud' && sync.session()) {
          <p class="status">
            Conectado à central · código <strong>{{ sync.session()!.code }}</strong>
            · {{ sync.status() === 'offline' ? 'sem conexão — guardando local' : sync.status() === 'error' ? 'erro de sincronização — tentando de novo' : sync.status() === 'syncing' ? 'sincronizando…' : 'sincronizado' }}
          </p>
          <p class="hint">Compartilhe o código com o outro — só vocês dois veem esta central.</p>
          <div class="row">
            <button type="button" class="primary" (click)="syncNow()">Sincronizar agora</button>
            <button type="button" class="link" (click)="regenerateCode()" [disabled]="busy()">
              {{ busy() ? 'Gerando…' : 'Gerar novo código' }}
            </button>
            <button type="button" class="link" (click)="leave()">Sair da central</button>
          </div>
          @if (regenerated()) {
            <p class="state" role="status">{{ regenerated() }}</p>
          }
        } @else {
          <p class="intro">
            Crie a central ou entre com o código do outro. Depois disso, o que
            um marcar aparece para o outro em até 15 segundos.
          </p>
          @if (error()) {
            <p class="state error" role="alert">{{ error() }}</p>
          }
          @if (sync.sessionExpired()) {
            <p class="state error" role="alert">
              Sua sessão expirou — entre de novo com o código da central.
            </p>
          }
          <label>
            Quem é você aqui?
            <select [(ngModel)]="person" name="person">
              <option value="leonardo">Leonardo</option>
              <option value="julia">Júlia</option>
            </select>
          </label>
          <div class="row">
            <button type="button" class="primary" (click)="create()" [disabled]="busy()">
              {{ busy() ? 'Criando…' : 'Criar nossa central' }}
            </button>
          </div>
          <form class="join" (submit)="join(); $event.preventDefault()">
            <label>
              Código de convite
              <input
                type="text"
                [(ngModel)]="code"
                name="code"
                maxlength="8"
                placeholder="Ex.: K7M2QX9A"
                autocomplete="off"
              />
            </label>
            <button
              type="submit"
              class="primary"
              [disabled]="busy() || !codeValid()"
            >
              Entrar com código
            </button>
          </form>
          <label class="import">
            Migrar dados antigos (JSON exportado do MVP 1)
            <input type="file" accept="application/json" (change)="importFile($event)" />
          </label>
          @if (imported()) {
            <p class="state" role="status">{{ imported() }}</p>
          }
        }
      </section>
    }
  `,
  styles: [
    `
      .couple {
        background: #fffdf7;
        border: 1px solid #c9c0a6;
        border-radius: 6px;
        padding: 16px;
        margin: 16px 16px 0;
      }
      h2 {
        font-size: 22px;
        margin: 0 0 8px;
      }
      .intro,
      .hint,
      .status {
        color: #3d6d99;
      }
      label {
        display: block;
        font-size: 14px;
        color: #3d6d99;
        margin: 12px 0;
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
      .row {
        display: flex;
        gap: 12px;
        flex-wrap: wrap;
        align-items: center;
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
      .state {
        padding: 12px;
        border: 1px solid #c9c0a6;
        border-radius: 6px;
        background: #fffdf7;
      }
      .state.error {
        border-color: #a9852f;
      }
      .import input {
        border: none;
        padding: 8px 0;
      }
    `,
  ],
})
export class CoupleComponent {
  protected readonly sync = inject(SyncService);
  private readonly store = inject(StoreService);

  protected readonly person = signal<PersonId>('leonardo');
  protected readonly code = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly imported = signal('');
  protected readonly regenerated = signal('');

  protected codeValid(): boolean {
    return isValidInviteCode(normalizeInviteCode(this.code()));
  }

  protected async create(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      const code = await this.sync.createCouple(this.person());
      this.imported.set(`Central criada! Código: ${code} — compartilhe com o outro.`);
    } catch {
      this.error.set('Não consegui criar a central. Confira a conexão e tente de novo.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async join(): Promise<void> {
    const code = normalizeInviteCode(this.code());
    if (!isValidInviteCode(code)) {
      this.error.set('Código inválido — são 8 letras/números, sem 0, O, 1 ou I (códigos antigos de 6 ainda valem).');
      return;
    }
    // B7: entrar numa central mistura os dados locais com a central nova —
    // avisa antes, para não ser surpresa.
    if (
      hasLocalData(this.store.exportState()) &&
      !confirm(
        'Você já tem títulos e rolês neste aparelho. Eles serão enviados para esta central. Continuar?',
      )
    ) {
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.sync.joinCouple(code, this.person());
      this.code.set('');
    } catch (err) {
      // H3: o erro já vem classificado por estágio (attemptJoin) — a
      // mensagem diz o que realmente falhou, nunca "não encontrei essa
      // central" quando o join deu certo e o sync falhou.
      const failure = isJoinFailure(err) ? err : classifyJoinFailure('join', err);
      this.error.set(failure.message);
    } finally {
      this.busy.set(false);
    }
  }

  protected syncNow(): void {
    void this.sync.pullThenPush();
  }

  /** Gera um novo código de convite (o anterior deixa de valer — T23/REQ-SEC-07). */
  protected async regenerateCode(): Promise<void> {
    this.busy.set(true);
    this.regenerated.set('');
    try {
      const code = await this.sync.regenerateCode();
      this.regenerated.set(`Novo código: ${code} — o anterior deixou de valer. Compartilhe o novo com o outro.`);
    } catch {
      this.regenerated.set('Não consegui gerar o novo código. Confira a conexão e tente de novo.');
    } finally {
      this.busy.set(false);
    }
  }

  protected leave(): void {
    if (confirm('Sair da central? Os dados continuam neste aparelho, só param de sincronizar.')) {
      this.sync.leaveCouple();
    }
  }

  protected importFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        // Validação de forma na borda (T9): forma, allowlist e limites
        // (1 MB / teto de itens) antes de importar qualquer coisa.
        const data = parseImport(String(reader.result));
        const added = this.store.importJson(data);
        this.imported.set(
          `Importado: ${added.titles} título(s) e ${added.roles} rolê(s) novo(s).`,
        );
        this.sync.notifyLocalChange();
      } catch {
        this.error.set('Esse arquivo não é um JSON válido do app.');
      }
    };
    reader.readAsText(file);
    input.value = '';
  }
}
