import initSqlJs, { Database, Statement } from "sql.js";

export const MAX_QUERY_ROWS = 1000;

export interface QueryResult {
  columns: string[];
  values: any[][];
  truncated?: boolean;
  rowLimit?: number;
  error?: string;
}

export interface ExecuteQueryOptions {
  maxRows?: number;
}

function normalizeRowLimit(maxRows?: number): number {
  const rawLimit = maxRows ?? MAX_QUERY_ROWS;
  return Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.floor(rawLimit)
    : MAX_QUERY_ROWS;
}

export function executeCappedQuery(
  database: Database,
  sql: string,
  maxRows: number = MAX_QUERY_ROWS,
): QueryResult {
  const effectiveLimit = normalizeRowLimit(maxRows);
  const iterator = database.iterateStatements(sql);
  let firstResult: QueryResult | null = null;
  let activeStmt: Statement | null = null;

  try {
    for (const stmt of iterator) {
      activeStmt = stmt;
      if (firstResult !== null) {
        if (stmt.getColumnNames().length === 0) {
          stmt.step();
        }
        activeStmt = null;
        continue;
      }

      const values: any[][] = [];
      let columns: string[] | null = null;
      let truncated = false;

      while (stmt.step()) {
        if (columns === null) {
          columns = stmt.getColumnNames();
        }
        if (values.length < effectiveLimit) {
          values.push(stmt.get());
        } else {
          truncated = true;
          break;
        }
      }

      if (columns !== null) {
        firstResult = {
          columns,
          values,
          truncated,
          rowLimit: effectiveLimit,
        };
      }

      activeStmt = null;
    }

    if (firstResult === null) {
      return {
        columns: [],
        values: [],
        truncated: false,
        rowLimit: effectiveLimit,
      };
    }

    return firstResult;
  } catch (error) {
    if (activeStmt) {
      try {
        activeStmt.free();
      } catch {
        // Ignore if statement was already freed by the iterator
      }
    }
    try {
      if (iterator.getRemainingSQL().trim() === "") {
        iterator.next();
      }
    } catch {
      // Ignore iterator cleanup errors
    }
    throw error;
  }
}

class DatabaseService {
  private static instance: DatabaseService;
  private db: Database | null = null;
  private SQL: any;
  private initialized = false;
  private currentCaseId: string | null = null;
  private currentLocale: string | null = null;

  private constructor() {}

  static getInstance(): DatabaseService {
    if (!DatabaseService.instance) {
      DatabaseService.instance = new DatabaseService();
    }
    return DatabaseService.instance;
  }

  static async loadCaseSchema(
    caseId: string,
    locale: string = "en",
  ): Promise<string[]> {
    if (locale !== "en") {
      try {
        const caseSchema: any = await import(
          `../cases/schemas/${locale}/${caseId}.ts`
        );
        return caseSchema.default;
      } catch {
        // Fall back to English schema if locale-specific one doesn't exist
      }
    }
    const caseSchema: any = await import(`../cases/schemas/${caseId}.ts`);
    return caseSchema.default;
  }

  async initialize(
    locateFile: (file: string) => string = (file) => `/${file}`,
  ): Promise<void> {
    if (this.initialized) return;

    try {
      this.SQL = await initSqlJs({
        locateFile,
      });
      this.initialized = true;
    } catch (error) {
      console.error("Failed to initialize SQL.js:", error);
      throw error;
    }
  }

  async loadCaseDatabase(
    caseId: string,
    locale: string = "en",
  ): Promise<void> {
    if (!this.initialized) {
      throw new Error("SQL.js not initialized");
    }

    if (
      this.currentCaseId === caseId &&
      this.currentLocale === locale &&
      this.db
    ) {
      return; // Database for this case+locale is already loaded
    }

    // Close existing database if any
    if (this.db) {
      this.db.close();
      this.db = null;
    }

    // Get case schema data
    const caseSchema = await DatabaseService.loadCaseSchema(caseId, locale);
    if (!caseSchema) {
      throw new Error(`No case found with ID ${caseId}`);
    }

    // Initialize case-specific database
    this.db = new this.SQL.Database();

    try {
      // Execute all schema statements
      caseSchema.forEach((statement: string) => {
        this.db!.run(statement);
      });
      this.currentCaseId = caseId;
      this.currentLocale = locale;
    } catch (error) {
      console.error("Error loading case database:", error);
      throw error;
    }
  }

  async executeQuery(
    sql: string,
    options?: ExecuteQueryOptions,
  ): Promise<QueryResult> {
    if (!this.db) {
      throw new Error("Database not initialized");
    }

    try {
      return executeCappedQuery(this.db, sql, options?.maxRows);
    } catch (error) {
      console.error("Query execution error:", error);
      return {
        columns: [],
        values: [],
        error:
          error instanceof Error ? error.message : "Unknown error occurred",
      };
    }
  }
}

export const db = DatabaseService.getInstance();
