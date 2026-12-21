/**
 * Erro HTTP tipado (T12). A classe mora no domínio
 * (domain/sync/join-flow) porque a classificação de falha de join
 * depende dela; aqui só re-exporta para o adaptador e quem consome
 * a infraestrutura — mesma identidade, instanceof continua valendo.
 */
export { HttpError, getHttpStatus } from '../../domain/sync/join-flow';
