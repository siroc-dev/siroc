import { CircleCheck, CircleSlash, CircleX } from "lucide-react";

import { Badge } from "@/beta/components/ui/badge";

export type RedisState = "running" | "down" | "off";

export function StatusBadge({ state }: { state: RedisState }) {
  if (state === "running") {
    return (
      <Badge>
        <CircleCheck data-icon="inline-start" />
        Running
      </Badge>
    );
  }
  if (state === "down") {
    return (
      <Badge variant="destructive">
        <CircleX data-icon="inline-start" />
        Down
      </Badge>
    );
  }
  return (
    <Badge variant="outline">
      <CircleSlash data-icon="inline-start" />
      Off
    </Badge>
  );
}
