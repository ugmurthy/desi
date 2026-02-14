type InitDB = (dbPath: string, options: { force?: boolean }) => Promise<unknown>;
async function loadInitDB(): Promise<InitDB> {
  const mod = await import("@ugm/desiagent");
  return mod.initDB;
}

type InitDbResult = {
  success?: boolean;
  message?: string;
  tablesCreated?: number;
  viewsCreated?: number;
  agentsSeeded?: number;
  tables?: number[] | string[];
  views?: number[] | string[];
  agents?: number;
};

export type InitDbReport = {
  tables: number;
  views: number;
  agents: number;
};

function toCount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function countList(value: InitDbResult["tables"] | InitDbResult["views"]): number | undefined {
  return Array.isArray(value) ? value.length : undefined;
}

function parseInitDbResult(result: InitDbResult): InitDbReport {
  return {
    tables: toCount(result.tablesCreated) ?? countList(result.tables) ?? 0,
    views:
      toCount(result.viewsCreated) ?? countList(result.views) ?? toCount(result.views) ?? 0,
    agents: toCount(result.agentsSeeded) ?? toCount(result.agents) ?? 0,
  };
}

export async function initDatabase(
  databasePath: string,
  options: { force?: boolean },
): Promise<InitDbReport> {
  const initDB = await loadInitDB();
  const result = (await initDB(databasePath, options)) as InitDbResult;
  if (result?.success === false) {
    throw new Error(result.message || "Failed to initialize database");
  }
  return parseInitDbResult(result ?? {});
}
