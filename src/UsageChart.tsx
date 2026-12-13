import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardContent } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { t } from "@/locale";

export default function UsageChart({ days, formatBytes }: {
  days: { date: string; up: number; down: number }[];
  formatBytes: (bytes: number) => string;
}) {
  const config = {
    down: { label: t("下载", "Download"), color: "var(--color-download)" },
    up: { label: t("上传", "Upload"), color: "var(--color-upload)" },
  } satisfies ChartConfig;

  return (
    <Card className="py-2">
      <CardContent className="px-2">
        <ChartContainer config={config} className="h-40 w-full">
          <BarChart accessibilityLayer data={days} maxBarSize={24} margin={{ top: 12, right: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={14} tick={{ fill: "var(--color-muted)" }}
              interval="preserveStartEnd" tickFormatter={date => date.slice(5).replace("-", "/")} />
            <YAxis width={76} tickLine={false} axisLine={false} tick={{ fill: "var(--color-muted)", fontSize: 12 }}
              tickFormatter={value => formatBytes(value).replace(" ", "\u00a0")} />
            <ChartTooltip cursor={false} content={<ChartTooltipContent
              formatter={(value, name) => (
                <div className="flex w-full justify-between gap-3">
                  <span className="text-muted-foreground">{name}</span>
                  <span className="tabular-nums">{formatBytes(Number(value))}</span>
                </div>
              )}
            />} />
            <Bar dataKey="down" name={config.down.label} stackId="traffic" fill="var(--color-down)" isAnimationActive={false} />
            <Bar dataKey="up" name={config.up.label} stackId="traffic" fill="var(--color-up)" isAnimationActive={false} />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
