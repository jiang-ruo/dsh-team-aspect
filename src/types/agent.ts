// agent / session 的最小形状（只声明本插件用到的字段）。

export interface SessionEventLike {
  type: string;
  data?: unknown;
}

export interface SessionLike {
  header?: { id?: unknown; cwd?: unknown; origin?: unknown; parentSession?: unknown };
  readEvents?: () => Promise<readonly SessionEventLike[]>;
  requestHeader?: () => { config?: { provider?: unknown; model?: unknown } } | undefined;
}

export interface AgentLike {
  id?: unknown;
  session?: SessionLike;
}
