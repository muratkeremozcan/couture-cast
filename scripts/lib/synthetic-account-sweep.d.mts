export declare const SWEEP_GRACE_MINUTES: number
export declare const COMMUNITY_LATE_WRITE_WINDOW_HOURS: number
export declare const SIGNED_UPLOAD_LIFETIME_HOURS: number
export declare const WARDROBE_BUCKET: 'wardrobe-images'
export declare const COMMUNITY_BUCKET: 'community-images'
export declare const WARDROBE_FOLDERS: readonly string[]
export declare const SWEEP_USAGE: string

export declare class SweepRefusal extends Error {
  readonly variable: string
  constructor(variable: string, message: string)
}

export interface SweepQueryResult {
  rows: Record<string, unknown>[]
  rowCount?: number | null
}

export interface SweepDb {
  query(text: string, values?: unknown[]): Promise<SweepQueryResult>
}

export interface SweepStorage {
  /** Removes the paths; a thrown error or an `{ error }` result fails the sweep. */
  remove(bucket: string, paths: string[]): Promise<unknown>
}

export interface SweepOptions {
  apply: boolean
  includeRecent: boolean
  storage: boolean
  help: boolean
}

export interface SweepTargets {
  databaseUrl: string
  supabaseUrl: string | null
  serviceRoleKey: string | null
}

export interface SweepTableCount {
  table: string
  column: string
  action: 'cascade' | 'set null' | 'set default' | 'restrict'
  rows: number
}

export interface SweepDeferral {
  id: string
  reason: string
}

export interface SweepPlan {
  includeRecent: boolean
  graceMinutes: number
  /** Naive UTC timestamp text from the database clock; nothing created at or after it is swept. */
  cutoff: string
  accounts: string[]
  recentAccounts: string[]
  deferred: SweepDeferral[]
  tables: SweepTableCount[]
  wardrobeFolders: string[]
  storageBacked: boolean
  buckets: Record<string, string[]> | null
  communityPaths: string[]
  communityPathsKept: number
  /** auth.users ids (text) in the namespace and older than the cutoff. */
  authCandidates: string[]
  authUsers: number | null
  authHasCreatedAt: boolean | null
}

export interface SweepResult {
  removed: Record<string, number> | null
  deleted: Record<string, number>
  deferred: SweepDeferral[]
  authDeleted: number | null
  authKept: number
}

export interface PgConnectionConfig {
  host: string
  port: number
  user: string | undefined
  password: string | undefined
  database: string | undefined
}

export declare function namespacePredicate(column: string, domainParam: number): string
export declare function parseSweepArgs(argv: string[]): SweepOptions
export declare function assertLocalTargets(options: {
  env: Record<string, string | undefined>
  apply: boolean
  storage: boolean
}): SweepTargets
export declare function pgConnectionConfig(databaseUrl: string): PgConnectionConfig
export declare function originBoundFetch(
  origin: string,
  fetchImpl: typeof fetch
): typeof fetch
export declare function memberSubjects(
  db: SweepDb,
  ids: string[]
): Promise<{ members: string[]; posts: string[] }>
export declare function classifyAccounts(
  db: SweepDb,
  ids: string[]
): Promise<{ eligible: string[]; deferred: SweepDeferral[] }>
export declare function wardrobeFolders(ids: string[]): string[]
export declare function planSweep(options: {
  db: SweepDb
  includeRecent?: boolean
  graceMinutes?: number
}): Promise<SweepPlan>
export declare function executeSweep(options: {
  db: SweepDb
  storage?: SweepStorage | null
  plan: SweepPlan
}): Promise<SweepResult>
export declare function describePlan(plan: SweepPlan): string[]
export declare function describeResult(result: SweepResult): string[]
export declare function runSweep(options: {
  argv: string[]
  env: Record<string, string | undefined>
  connect: (databaseUrl: string) => Promise<SweepDb & { end(): Promise<void> }>
  createStorage: (supabaseUrl: string, serviceRoleKey: string) => SweepStorage
  log?: (line: string) => void
  error?: (line: string) => void
}): Promise<number>
