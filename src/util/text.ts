// 参数转文本（只用于「同一次调用」的判定键与日志展示，不做任何裁剪）。

export function argumentsText(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value ?? '');
  } catch {
    return String(value);
  }
}
