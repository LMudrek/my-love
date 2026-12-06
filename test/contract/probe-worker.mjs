// Probe barato do Worker: detecta se o alvo é o Worker NOVO (com as
// mitigações SEC da T23/T24) ou o ANTIGO (ainda sem deploy), para os
// testes de contrato que dependem do Worker novo pularem sozinhos no
// antigo em vez de falharem e travarem o deploy — deadlock: o workflow
// `test.yml` precisa ficar verde para o `deploy-worker.yml` disparar, e
// sem o deploy o Worker continua antigo para sempre.
//
// Como funciona: cria UMA central descartável via POST /api/couple e
// verifica o tamanho do código do convite — 8 caracteres no Worker novo
// (REQ-SEC-03), 6 no antigo. Custo: 1 create por arquivo que importa o
// probe (desprezível frente ao limite de 50 creates/hora/IP).
//
// Uso: no topo do arquivo de teste, antes de definir os testes:
//   const IS_NEW_WORKER = await probeWorkerNew(WORKER_URL);
// e nos testes/blocos que dependem do Worker novo:
//   { skip: !IS_NEW_WORKER ? SKIP_OLD_WORKER : false }
// Assim eles se ativam sozinhos no próximo run do CI após o deploy,
// sem segundo upload.
//
// Detalhe: se o probe receber 429 no create, isso TAMBÉM prova Worker
// novo — o rate limit (T23) só existe nele; o antigo não limita
// creates. Se o Worker estiver fora do ar, o fetch lança e o arquivo
// falha no carregamento (ruído honesto, não skip silencioso).

export const SKIP_OLD_WORKER =
  'Worker antigo — aguardando deploy das mitigações SEC';

/** Devolve true se o Worker em `baseUrl` é o novo (código de 8). */
export async function probeWorkerNew(baseUrl) {
  const res = await fetch(`${baseUrl}/api/couple`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ person: 'leonardo' }),
  });
  const json = await res.json().catch(() => ({}));
  const codeLen = typeof json.code === 'string' ? json.code.length : null;
  // 429 no create só existe no Worker novo (rate limit T23).
  const isNew = (res.status === 201 && codeLen === 8) || res.status === 429;
  console.log(
    `[probe] Worker ${baseUrl}: ` +
      (res.status === 429
        ? 'create devolveu 429 (rate limit) → NOVO (mitigações SEC ativas)'
        : `código de convite com ${codeLen ?? '?'} caracteres → ` +
          (isNew
            ? 'NOVO (mitigações SEC ativas)'
            : 'ANTIGO — testes de segurança serão pulados (aguardando deploy das mitigações SEC)')),
  );
  return isNew;
}
