/** An error whose message is written for the person using the studio. */
export class UserError extends Error {
  readonly status: number;
  readonly fix: string;
  readonly extra: Record<string, unknown>;
  constructor(status: number, message: string, fix = '', extra: Record<string, unknown> = {}) { super(message); this.status = status; this.fix = fix; this.extra = extra; }
}
