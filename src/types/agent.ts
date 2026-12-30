// agent / session 的最小形状（只声明本插件用到的字段）。

export interface SessionEventLike {
  type: string;
  data?: unknown;
}

export interface SessionLike {
  header: {
    id: string;
    cwd?: string;
    /**
     * 会话来源：普通会话（主会话）**没有**这个字段；
     * 有值的都在本插件里按「非主会话」处理——'subagent' 子会话、
     * 'side' 侧边栏会话、'rewind' 撤回后接管的新会话，以及将来新增的类别。
     */
    origin?: string;
    parentSession?: string;
    /** 委派深度：主会话没有该字段，子会话为父级 +1。 */
    delegationDepth?: number;
    /** 该会话由哪个 agent preset 组合而来（部署按会话组装的才有）。 */
    agentPreset?: string;
    /** 是否带 fork 继承的事件前缀。 */
    isSeeded?: boolean;
    /** 会话创建时间（epoch 毫秒）。 */
    createdAt?: number;
  };
  readEvents: () => Promise<readonly SessionEventLike[]>;
  /** 第一个模型请求之前没有请求头，返回 undefined 是正常状态。 */
  requestHeader: () => { config: { provider: string; model: string } } | undefined;
}

export interface AgentLike {
  id: string;
  session: SessionLike;
}
