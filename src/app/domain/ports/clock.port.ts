/** Porta de relógio (T10/T11): tempo é dependência, não global. */
export interface Clock {
  now(): number;
}
