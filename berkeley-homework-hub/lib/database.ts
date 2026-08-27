import { neon } from '@neondatabase/serverless';

type QueryResult<T> = { results: T[] };

class PreparedQuery {
  private parameters: unknown[] = [];

  constructor(
    private readonly query: ReturnType<typeof neon>,
    private readonly statement: string,
  ) {}

  bind(...parameters: unknown[]) {
    this.parameters = parameters;
    return this;
  }

  private postgresStatement() {
    let index = 0;
    return this.statement
      .replace(/\?/g, () => `$${++index}`)
      .replace(/\bAS\s+([a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*)\b/g, 'AS "$1"');
  }

  queryResult() {
    return this.query.query(this.postgresStatement(), this.parameters);
  }

  async rows<T>() {
    return this.queryResult() as Promise<T[]>;
  }

  async first<T>(): Promise<T | null> {
    return (await this.rows<T>())[0] ?? null;
  }

  async all<T>(): Promise<QueryResult<T>> {
    return { results: await this.rows<T>() };
  }

  async run() {
    await this.rows();
    return { success: true };
  }
}

class CourseflowDatabase {
  private readonly query: ReturnType<typeof neon>;

  constructor(databaseUrl: string) {
    this.query = neon(databaseUrl);
  }

  prepare(statement: string) {
    return new PreparedQuery(this.query, statement);
  }

  async batch(statements: PreparedQuery[]) {
    const results = [];
    for (const statement of statements) results.push(await statement.rows());
    return results;
  }

  // Use a real transaction for imports: never leave half-reconciled assignments behind.
  async transaction(statements: PreparedQuery[]) {
    return this.query.transaction(statements.map(statement => statement.queryResult()));
  }
}

let client: CourseflowDatabase | null = null;

export function database() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not configured. Add a Neon Postgres database in Vercel.');
  client ??= new CourseflowDatabase(databaseUrl);
  return client;
}
