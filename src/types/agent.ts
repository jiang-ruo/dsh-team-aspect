// agent / session 的最小形状（只声明本插件用到的字段）。

export interface SessionEventLike {
  type: string;
  data?: unknown;
}

export interface SessionLike {
  header: {
    id: string;
    cwd?: string;
    /** 'subagent' 表示子会话；普通会话没有这个字段。 */
    origin?: string;
    parentSession?: string;
  };
  readEvents: () => Promise<readonly SessionEventLike[]>;
  /** 第一个模型请求之前没有请求头，返回 undefined 是正常状态。 */
  requestHeader: () => { config: { provider: string; model: string } } | undefined;
}

export interface AgentLike {
  id: string;
  session: SessionLike;
}
