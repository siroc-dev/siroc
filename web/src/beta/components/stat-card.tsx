import type { LucideIcon } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/beta/components/ui/card";
import { Progress } from "@/beta/components/ui/progress";

export function StatCard({
  label,
  value,
  sub,
  percent,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  percent?: number;
  icon: LucideIcon;
  tone?: "destructive";
}) {
  return (
    <Card>
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          <Icon className="size-4" />
          {label}
        </CardDescription>
        <CardTitle
          className={
            tone === "destructive"
              ? "text-2xl text-destructive tabular-nums"
              : "text-2xl tabular-nums"
          }
        >
          {value}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {percent !== undefined ? <Progress value={percent} /> : null}
        {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}
