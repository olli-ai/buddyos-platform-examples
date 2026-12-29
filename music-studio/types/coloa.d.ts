// Editor types for the Coloa function runtime (not needed at build time).
interface ColoaRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  params: Record<string, string>;
  body: string | null;
  json<T = any>(): Promise<T>;
  text(): Promise<string>;
}
interface ColoaQuery<T = any> extends PromiseLike<T> {
  select(columns?: string): ColoaQuery<T>;
  eq(column: string, value: unknown): ColoaQuery<T>;
  neq(column: string, value: unknown): ColoaQuery<T>;
  lt(column: string, value: unknown): ColoaQuery<T>;
  lte(column: string, value: unknown): ColoaQuery<T>;
  gt(column: string, value: unknown): ColoaQuery<T>;
  gte(column: string, value: unknown): ColoaQuery<T>;
  in(column: string, values: unknown[]): ColoaQuery<T>;
  like(column: string, pattern: string): ColoaQuery<T>;
  ilike(column: string, pattern: string): ColoaQuery<T>;
  isNull(column: string): ColoaQuery<T>;
  notNull(column: string): ColoaQuery<T>;
  order(column: string, opts?: { ascending?: boolean; desc?: boolean }): ColoaQuery<T>;
  limit(n: number): ColoaQuery<T>;
  range(from: number, to: number): ColoaQuery<T>;
  single(): ColoaQuery<any>;
  insert(rows: object | object[]): ColoaQuery<T>;
  update(values: object): ColoaQuery<T>;
  delete(): ColoaQuery<number>;
}
declare const db: { from(table: string): ColoaQuery<any[]> };
declare const auth: {
  user: string | null;
  role: string;
  email: string | null;
  /** In `functions/mcp.ts`: the serial number of the speaker or robot asking. */
  device: string | null;
  /** Its user, by your organization's own id. */
  device_user: string | null;
  /** The voice assistant's persona. */
  persona: string | null;
};
declare const env: Record<string, string>;
