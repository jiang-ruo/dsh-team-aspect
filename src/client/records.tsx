// 会话上方的「审查」标签页（同 jmemory 的会话标签页做法）：
// 注册到 `conversation.view`，拿到本会话的 sessionId，列出本会话的审查记录。
//
// 记录口径：每次工具调用都有一条兜底记录（kind: 'tool-call'）；
// 其中真的走了判定的，另有一条判定记录（含提示词与模型原始返回）。

import { loadRecords } from './api.ts';
import type { ReviewRecord } from './api.ts';
import { h, getReact } from './runtime.ts';
import type { ReactNode } from 'react';

/** 结论标签：把宿主侧的 verdict / status 折成一句人话。 */
function verdictOf(record: ReviewRecord): { label: string; tone: string } {
  if (record.kind === 'stage-one') return { label: '阶段一', tone: 'dta-tone-muted' };
  if (record.kind === 'tool-call') {
    // 兜底记录：没跑判定的说明原因，跑了的说明最终决定。
    if (!record.reviewed) {
      const why =
        record.stage === 'no-match'
          ? '未命中审查员'
          : record.stage === 'no-candidates'
            ? '本会话无生效审查员'
            : record.stage === 'no-route'
              ? '无路由未审查'
              : record.stage === 'dead'
                ? '已判死'
                : '闸门异常';
      return { label: why, tone: record.decision === 'deny' ? 'dta-tone-deny' : 'dta-tone-muted' };
    }
    return record.decision === 'deny'
      ? { label: '已审查 · 拒绝', tone: 'dta-tone-deny' }
      : { label: '已审查 · 放行', tone: 'dta-tone-ok' };
  }
  if (record.status && record.status !== 'ok') {
    return { label: record.status, tone: 'dta-tone-warn' };
  }
  if (record.mode === 'review') {
    return record.verdict === 'allow'
      ? { label: '复审放行', tone: 'dta-tone-ok' }
      : { label: '复审拒绝', tone: 'dta-tone-deny' };
  }
  if (record.verdict === 'deny') return { label: '拒绝', tone: 'dta-tone-deny' };
  if (record.verdict === 'ask') return { label: '先拒（要求解释）', tone: 'dta-tone-warn' };
  if (record.verdict === 'allow') return { label: '放行', tone: 'dta-tone-ok' };
  return { label: '未知', tone: 'dta-tone-muted' };
}

function clock(at: string | undefined): string {
  if (!at) return '';
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return at;
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** 一段可折叠的长文本（提示词 / 模型原始返回）。 */
function Block({ title, text }: { title: string; text: string | undefined }) {
  if (!text) return null;
  return (
    <details className="dta-rec-block">
      <summary className="dta-rec-block-head">
        {title}
        <span className="dta-rec-block-meta">{text.length} 字</span>
      </summary>
      <pre className="dta-rec-pre">{text}</pre>
    </details>
  );
}

function RecordItem({ record }: { record: ReviewRecord }) {
  const verdict = verdictOf(record);
  const tool = record.call?.name ?? (record.kind === 'stage-one' ? '阶段一事件' : '(未知工具)');
  const results = record.results ?? [];
  const reviewers = (record.reviewers ?? []).map((entry) => entry.id).filter((id): id is string => Boolean(id));

  const body: ReactNode[] = [];

  if (reviewers.length > 0) {
    body.push(
      <div className="dta-rec-line" key="reviewers">
        <span className="dta-rec-label">审查员</span>
        <span>{reviewers.join('、')}</span>
      </div>,
    );
  }

  if (results.length > 0) {
    body.push(
      <div className="dta-rec-line" key="results">
        <span className="dta-rec-label">逐条结论</span>
        <span>
          {results
            .map((item) => `${item.reviewerId ?? '?'}：${item.verdict ?? '?'}${item.reason ? `（${item.reason}）` : ''}`)
            .join('\n')}
        </span>
      </div>,
    );
  }

  if (record.error) {
    body.push(
      <div className="dta-rec-line" key="error">
        <span className="dta-rec-label">错误</span>
        <span>{record.error}</span>
      </div>,
    );
  }

  body.push(<Block key="prompt-system" title="提示词 · system" text={record.prompt?.system} />);
  body.push(<Block key="prompt-user" title="提示词 · user" text={record.prompt?.user} />);
  body.push(<Block key="raw" title="模型原始返回" text={record.raw} />);

  const args = record.call?.arguments;

  return (
    <details className="dta-rec-item">
      <summary className="dta-rec-head">
        <span className="dta-rec-time">{clock(record.at)}</span>
        <span className={`dta-rec-tag ${verdict.tone}`}>{verdict.label}</span>
        <span className="dta-rec-tool">{tool}</span>
        {record.elapsedMs !== undefined ? <span className="dta-rec-ms">{record.elapsedMs}ms</span> : null}
      </summary>
      <div className="dta-rec-body">
        {body}
        <Block title="本次调用入参" text={args} />
      </div>
    </details>
  );
}

/** 会话视图组件：props 由 slot 注入，含 sessionId。 */
export function SessionRecordsView(props: { sessionId?: string }) {
  const { useState, useEffect, useCallback } = getReact();
  const sessionId = props.sessionId ?? '';

  const [records, setRecords] = useState<ReviewRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const list = await loadRecords(sessionId);
      // 最新的排在最上面
      setRecords([...list].reverse());
      setError('');
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <div className="dta-rec-page">
      <header className="dta-rec-top">
        <span className="dta-rec-title">审查记录</span>
        <span className="dta-section-meta">{records.length} 条</span>
        <button className="dta-add" type="button" onClick={() => void reload()}>
          刷新
        </button>
      </header>

      <div className="dta-rec-list">
        {loading ? (
          <div className="dta-empty dta-empty-center">加载中…</div>
        ) : error ? (
          <div className="dta-empty dta-error">{error}</div>
        ) : records.length === 0 ? (
          <div className="dta-empty dta-empty-center">本会话还没有审查记录</div>
        ) : (
          records.map((record, index) => <RecordItem key={`${record.at ?? ''}-${index}`} record={record} />)
        )}
      </div>
    </div>
  );
}
