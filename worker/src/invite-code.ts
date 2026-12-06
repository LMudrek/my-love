/**
 * Código de convite da central (T23 — REQ-SEC-03, REQ-SEC-07).
 * Códigos NOVOS têm 8 caracteres (~40 bits); códigos antigos de 6
 * continuam válidos até expirarem (`code_expires_at`, 7 dias). O mesmo
 * charset nos dois tamanhos: sem 0/O, 1/I/l (nada ambíguo ao ditar).
 * Espelho da validação do front (`sync-logic.ts`): as duas têm que
 * concordar — o front aceita o que o Worker aceita.
 */

export const INVITE_CHARSET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 8;
export const INVITE_CODE_LEGACY_LENGTH = 6;
/** Vida útil de um código: 7 dias a partir da criação/regeneração. */
export const INVITE_CODE_TTL_MS = 7 * 24 * 3600 * 1000;

export function generateInviteCode(length: number = INVITE_CODE_LENGTH): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => INVITE_CHARSET[b % INVITE_CHARSET.length]).join('');
}

/** Aceita códigos novos (8) e antigos (6, até expirarem). */
export function isValidInviteCode(code: string): boolean {
  return /^[A-Z2-9]{6}$/.test(code) || /^[A-Z2-9]{8}$/.test(code);
}

export function normalizeInviteCode(code: string): string {
  return code.trim().toUpperCase();
}
