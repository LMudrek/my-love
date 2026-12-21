import { PersonId } from '../../domain/catalog/person';
import { normalizeInviteCode } from '../../domain/couple/invite-code';
import { CouplePort } from '../../domain/ports/couple.port';
import { attemptJoin, JoinSession } from '../../domain/sync/join-flow';
import { SyncEngine } from '../sync/sync-engine';

/**
 * Casos de uso da central (T15): criar, entrar, sair, regenerar código.
 * A casca (SyncService) só fornece os ganchos de apresentação — salvar a
 * sessão nos sinais, ligar/desligar o polling — e exibe o resultado.
 * A regra de estágios do join (H3) continua no domínio (attemptJoin).
 */
export interface CoupleDeps {
  couplePort: CouplePort;
  engine: SyncEngine;
  /** Persiste a sessão (storage + sinal) ou limpa quando null. */
  saveSession: (session: JoinSession | null) => void;
  /** Entrou/criou a central: modo cloud, polling ligado. */
  onEnterCloud: () => void;
  /** Saiu da central (ou sessão inválida): polling desligado, modo local. */
  onLeaveCloud: () => void;
}

export async function createCouple(deps: CoupleDeps, person: PersonId): Promise<string> {
  const data = await deps.couplePort.create(person);
  deps.saveSession({
    coupleId: data.coupleId,
    memberToken: data.memberToken,
    person,
    code: data.code,
  });
  deps.engine.reset();
  deps.onEnterCloud();
  await deps.engine.push();
  return data.code;
}

export async function joinCouple(
  deps: CoupleDeps,
  code: string,
  person: PersonId,
): Promise<void> {
  const normalized = normalizeInviteCode(code);
  const result = await attemptJoin(
    {
      callJoin: () => deps.couplePort.join(normalized, person),
      saveSession: (session) => deps.saveSession(session),
      onJoined: () => {
        deps.engine.reset();
        deps.onEnterCloud();
      },
      syncAfterJoin: () => deps.engine.pullThenPush(),
      lastSyncError: () => deps.engine.lastError,
    },
    normalized,
    person,
  );
  if (!result.ok) throw result.failure;
}

/**
 * Sair da central: para o sync e apaga a sessão local. Os dados ficam no
 * aparelho. Por decisão do Leonardo (06/12/2026), sair NÃO revoga o
 * token no servidor — ele expira sozinho (90 dias deslizante).
 */
export function leaveCouple(deps: CoupleDeps): void {
  deps.onLeaveCloud();
  deps.engine.reset();
  deps.saveSession(null);
}

/** Gera um novo código de convite (T23/REQ-SEC-07): o anterior deixa de
 * valer. Atualiza a sessão local para a tela mostrar o código novo. */
export async function regenerateCode(
  deps: CoupleDeps,
  currentSession: JoinSession | null,
): Promise<string> {
  const data = await deps.couplePort.regenerateCode();
  if (currentSession) deps.saveSession({ ...currentSession, code: data.code });
  return data.code;
}
