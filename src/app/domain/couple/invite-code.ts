/**
 * Código de convite da central (T5): gerar, normalizar e validar.
 * Domínio puro — sem Angular, sem DOM, sem fetch. O código que vale é o
 * gerado pelo Worker; este módulo é a regra compartilhada de formato.
 */

export const INVITE_CHARSET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem 0/O, 1/I/l

export function generateInviteCode(random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += INVITE_CHARSET[Math.floor(random() * INVITE_CHARSET.length)];
  }
  return code;
}

/** Códigos novos têm 8 caracteres; os antigos de 6 continuam válidos até expirarem (T23). */
export function isValidInviteCode(code: string): boolean {
  return (
    (/^[A-Z2-9]{6}$/.test(code) || /^[A-Z2-9]{8}$/.test(code)) &&
    [...code].every((c) => INVITE_CHARSET.includes(c))
  );
}

/** Normaliza o código digitado (REQ-03): tira espaços e põe em maiúsculas. */
export function normalizeInviteCode(code: string): string {
  return code.trim().toUpperCase();
}
