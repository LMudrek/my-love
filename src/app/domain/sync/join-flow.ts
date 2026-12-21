import { PersonId } from '../catalog/person';

/**
 * Fluxo de entrar na central (T8): classificação de falha por estágio e
 * orquestração pura do join. Domínio puro — as dependências (HTTP,
 * sessão, sync) entram por parâmetro; quem liga é o adaptador/serviço.
 */

/**
 * Erro HTTP com status — o `call()` do SyncService lança este em vez de
 * um Error genérico, para o erro não perder o status no caminho (H3).
 */
export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message?: string) {
    super(message ?? `HTTP ${status}`);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** Extrai o status HTTP de um erro, se ele tiver um. */
export function getHttpStatus(error: unknown): number | undefined {
  if (error instanceof HttpError) return error.status;
  if (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof (error as { status: unknown }).status === 'number'
  ) {
    return (error as { status: number }).status;
  }
  return undefined;
}

export type JoinStage = 'join' | 'sync';
export type JoinFailureKind =
  | 'not-found'
  | 'rate-limited'
  | 'offline'
  | 'timeout'
  | 'server'
  | 'sync-failed'
  | 'unknown';

export interface JoinFailure {
  kind: JoinFailureKind;
  message: string;
  /** false = nenhuma sessão foi salva; true = o join deu certo e a sessão fica. */
  keepSession: boolean;
}

/**
 * Classifica a falha do fluxo de entrar na central (REQ-09, H3).
 * O ESTÁGIO decide: falha no `join` em si → "central não encontrada"
 * (ou rate-limit/timeout/offline); falha no pull/push DEPOIS do join OK
 * → erro de sincronização com a sessão mantida — nunca a mensagem de
 * central não encontrada.
 */
export function classifyJoinFailure(stage: JoinStage, error: unknown): JoinFailure {
  if (stage === 'sync') {
    const offline =
      error instanceof TypeError ||
      (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'));
    return {
      kind: 'sync-failed',
      message: offline
        ? 'Você entrou na central, mas estou sem conexão para sincronizar. Assim que a internet voltar, toque em "Sincronizar agora".'
        : 'Você entrou na central, mas a sincronização falhou. Confira a conexão e toque em "Sincronizar agora".',
      keepSession: true,
    };
  }
  const status = getHttpStatus(error);
  if (status === 404) {
    return {
      kind: 'not-found',
      message: 'Não encontrei essa central. Confira o código e tente de novo.',
      keepSession: false,
    };
  }
  if (status === 429) {
    return {
      kind: 'rate-limited',
      message: 'Muitas tentativas — aguarde alguns minutos e tente de novo.',
      keepSession: false,
    };
  }
  if (status !== undefined && status >= 500) {
    return {
      kind: 'server',
      message: 'O servidor falhou — tente de novo em instantes.',
      keepSession: false,
    };
  }
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return {
      kind: 'timeout',
      message: 'A conexão demorou demais — confira a internet e tente de novo.',
      keepSession: false,
    };
  }
  if (error instanceof TypeError) {
    return {
      kind: 'offline',
      message: 'Sem conexão — confira a internet e tente de novo.',
      keepSession: false,
    };
  }
  return {
    kind: 'unknown',
    message: 'Não consegui entrar na central. Confira a conexão e tente de novo.',
    keepSession: false,
  };
}

export function isJoinFailure(error: unknown): error is JoinFailure {
  return (
    typeof error === 'object' &&
    error !== null &&
    'kind' in error &&
    'message' in error &&
    'keepSession' in error &&
    typeof (error as JoinFailure).message === 'string' &&
    typeof (error as JoinFailure).keepSession === 'boolean'
  );
}

export interface JoinSession {
  coupleId: string;
  memberToken: string;
  person: PersonId;
  code: string;
}

export interface AttemptJoinDeps {
  callJoin: () => Promise<{ coupleId: string; memberToken: string }>;
  saveSession: (session: JoinSession) => void;
  /** Roda após salvar a sessão, antes do sync (ex.: resetar o dedup). */
  onJoined?: () => void;
  /** O sync logo após o join; devolve false quando falha. */
  syncAfterJoin: () => Promise<boolean>;
  lastSyncError: () => unknown;
}

/**
 * Orquestração pura de entrar na central (REQ-09, H3), em dois estágios:
 * 1. o join em si — falha aqui é "central não encontrada" (ou 429,
 *    timeout, offline) e NENHUMA sessão é salva;
 * 2. o sync logo após o join OK — falha aqui mantém a sessão salva e é
 *    erro de sincronização, nunca "central não encontrada".
 * O SyncService delega para cá; o componente só exibe failure.message.
 */
export async function attemptJoin(
  deps: AttemptJoinDeps,
  code: string,
  person: PersonId,
): Promise<{ ok: true } | { ok: false; failure: JoinFailure }> {
  let data: { coupleId: string; memberToken: string };
  try {
    data = await deps.callJoin();
  } catch (err) {
    return { ok: false, failure: classifyJoinFailure('join', err) };
  }
  deps.saveSession({ coupleId: data.coupleId, memberToken: data.memberToken, person, code });
  deps.onJoined?.();
  const synced = await deps.syncAfterJoin();
  if (!synced) {
    return { ok: false, failure: classifyJoinFailure('sync', deps.lastSyncError()) };
  }
  return { ok: true };
}
