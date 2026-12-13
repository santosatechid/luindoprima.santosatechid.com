"use client";

import { ArrowRight, Clock } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import {
  useDashboardTasks,
  type DashboardTaskGroup,
  type DashboardTaskType,
} from "@/hooks/inventory/useDashboardTasks";
import { cn } from "@/lib/shadcn/utils";

const GROUP_HREF: Record<DashboardTaskType, string> = {
  TURNOVER_PENDING: "/turnover",
  TIMESHEET_DRAFT: "/timesheets",
  TIMESHEET_SUBMIT: "/timesheets",
  EQUIPMENT_RETURN: "/returns",
  EQUIPMENT_OVERDUE: "/returns",
};

const GROUP_LINK_LABEL: Record<DashboardTaskType, string> = {
  TURNOVER_PENDING: "Buka Turnover",
  TIMESHEET_DRAFT: "Buka Timesheet",
  TIMESHEET_SUBMIT: "Kirim Timesheet",
  EQUIPMENT_RETURN: "Buka Pengembalian",
  EQUIPMENT_OVERDUE: "Buka Pengembalian",
};

function ageLabel(days: number) {
  if (days <= 0) return "Hari ini";
  if (days === 1) return "1 hari";
  return `${days} hari`;
}

function TaskGroupCard({ group }: { group: DashboardTaskGroup }) {
  return (
    <div className="bg-muted/40 border-border flex min-w-0 flex-col gap-2 rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[12.5px] leading-snug font-semibold">
          {group.label}
        </p>
        <Badge
          variant={
            group.type === "EQUIPMENT_OVERDUE" ? "destructive" : "outline"
          }
          className="shrink-0 px-2 text-[10.5px]"
        >
          {group.totalCount}
        </Badge>
      </div>

      <div className="flex flex-col gap-0.5">
        {group.items.map((task) => (
          <Link
            key={task.id}
            href={task.href}
            className="hover:bg-secondary -mx-1 flex min-w-0 items-start justify-between gap-2 rounded-md px-1.5 py-1.5 transition-colors"
          >
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-[11.5px] font-medium">
                {task.title}
              </span>
              <span className="text-muted-foreground truncate text-[10.5px]">
                {task.subtitle}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5">
              <span
                className={cn(
                  "flex items-center gap-1 text-[10px] whitespace-nowrap",
                  task.overdue
                    ? "text-destructive-strong font-medium"
                    : "text-muted-foreground",
                )}
              >
                <Clock className="size-3" />
                {ageLabel(task.ageDays)}
              </span>
              {task.overdue ? (
                <span className="bg-destructive-surface text-destructive-strong rounded-full px-1.5 py-px text-[9.5px] font-medium">
                  Terlambat
                </span>
              ) : null}
            </span>
          </Link>
        ))}
        {group.totalCount > group.items.length ? (
          <span className="text-muted-foreground px-1.5 pt-0.5 text-[10.5px]">
            +{group.totalCount - group.items.length} tugas lain
          </span>
        ) : null}
      </div>

      <Link
        href={GROUP_HREF[group.type]}
        className="text-primary mt-auto flex items-center gap-1 text-[11px] font-medium hover:underline"
      >
        {GROUP_LINK_LABEL[group.type]}
        <ArrowRight className="size-3" />
      </Link>
    </div>
  );
}

export function TaskList() {
  const { data, isLoading } = useDashboardTasks();
  const groups = (data?.groups ?? []).filter((group) => group.totalCount > 0);

  if (isLoading || groups.length === 0) return null;

  const total = groups.reduce((sum, group) => sum + group.totalCount, 0);

  return (
    <section
      aria-label="Tugas saya"
      className="bg-card border-border flex flex-col gap-3 rounded-xl border p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-medium tracking-[0.4px] uppercase">
            Tugas Saya
          </p>
          <p className="text-muted-foreground text-[11.5px]">
            {total} hal menunggu tindakan Anda
          </p>
        </div>
        <span className="bg-warning-surface text-warning shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
          {total} tugas
        </span>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {groups.map((group) => (
          <TaskGroupCard key={group.type} group={group} />
        ))}
      </div>
    </section>
  );
}
