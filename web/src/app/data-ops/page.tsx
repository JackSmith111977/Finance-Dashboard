export default function DataOpsPage() {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
      <h1 className="text-xl font-semibold">数据中心（Slice 1 第二阶段）</h1>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">
        将用于观测关注池同步任务状态、AKShare 限流/退避日志与手动触发数据刷新。
      </p>
    </div>
  );
}
