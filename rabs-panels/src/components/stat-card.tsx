export function StatCard(props: { title: string; value: string; hint?: string; icon?: React.ReactNode }) {
  const { title, value, hint, icon } = props;
  return (
    <div className="group relative h-full rounded-2xl border border-border bg-card p-5 shadow-card transition-all duration-200 hover:border-zaam-500/25 hover:shadow-elev-2">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[13px] font-medium text-muted-foreground">{title}</div>
        {icon && (
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-muted/50 text-muted-foreground transition-colors duration-200 group-hover:border-zaam-500/20 group-hover:bg-zaam-50 group-hover:text-primary [&>svg]:h-4 [&>svg]:w-4">
            {icon}
          </div>
        )}
      </div>
      <div className="mt-3 font-display text-[28px] font-semibold leading-none tracking-tight text-foreground tabular-nums">{value}</div>
      {hint && <div className="mt-2.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
