"use client";

import { useQuery } from "@tanstack/react-query";

import { apiGet } from "@/lib/http/apiClient";

export type DashboardTaskType =
  | "TURNOVER_PENDING"
  | "TIMESHEET_DRAFT"
  | "TIMESHEET_SUBMIT"
  | "EQUIPMENT_RETURN"
  | "EQUIPMENT_OVERDUE";

export type DashboardTask = {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  ageDays: number;
  overdue: boolean;
};

export type DashboardTaskGroup = {
  type: DashboardTaskType;
  label: string;
  count: number;
  totalCount: number;
  items: DashboardTask[];
};

export type DashboardTasksData = { groups: DashboardTaskGroup[] };

export const useDashboardTasks = (enabled = true) =>
  useQuery({
    queryKey: ["dashboard-tasks"],
    queryFn: async () =>
      (await apiGet<DashboardTasksData>("/api/dashboard/tasks")).data,
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
    enabled,
  });
