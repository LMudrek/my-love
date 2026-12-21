/** Porta de geração de ids de item (T10/T11). */
export interface IdGenerator {
  newId(): string;
}
