import { useState } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/beta/components/ui/tabs";

import { UpdatesTab } from "./tools/UpdatesTab";
import { OsTab } from "./tools/OsTab";
import { HostsTab } from "./tools/HostsTab";
import { NfsTab } from "./tools/NfsTab";
import { DiskTab } from "./tools/DiskTab";
import { ThreatsTab } from "./tools/ThreatsTab";
import { ServiceStatusTab } from "./tools/ServiceStatusTab";

const TABS = [
  { value: "updates", label: "Updates" },
  { value: "os", label: "OS" },
  { value: "hosts", label: "Hosts" },
  { value: "nfs", label: "NFS" },
  { value: "disk", label: "Disk" },
  { value: "threats", label: "Threats" },
  { value: "svc", label: "Service Status" },
] as const;

export function ToolsPage() {
  const [tab, setTab] = useState<string>("updates");

  return (
    <div className="flex flex-col gap-4">
      <Tabs value={tab} onValueChange={(v) => setTab(v as string)}>
        <TabsList>
          {TABS.map((t) => (
            <TabsTrigger key={t.value} value={t.value}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="updates">
          <UpdatesTab />
        </TabsContent>
        <TabsContent value="os">
          <OsTab />
        </TabsContent>
        <TabsContent value="hosts">
          <HostsTab />
        </TabsContent>
        <TabsContent value="nfs">
          <NfsTab />
        </TabsContent>
        <TabsContent value="disk">
          <DiskTab />
        </TabsContent>
        <TabsContent value="threats">
          <ThreatsTab />
        </TabsContent>
        <TabsContent value="svc">
          <ServiceStatusTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
