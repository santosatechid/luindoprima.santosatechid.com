"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { CACHE_STRATEGIES } from "@/app/providers";
import { apiGet, apiPatch, apiPost } from "@/lib/http/apiClient";

export const TIMESHEET_ACTIVITIES = [
  "RT",
  "PT",
  "FIN",
  "MPT",
  "UT",
  "OTHER",
] as const;

export type TimesheetActivity = (typeof TIMESHEET_ACTIVITIES)[number];

export const TIMESHEET_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Diajukan",
  CHECKED: "Diperiksa",
  APPROVED: "Disetujui",
};

export type TimesheetEntry = {
  id: string;
  date: string;
  customerId: string | null;
  customer: {
    id: string;
    code: string;
    name: string;
    company: string | null;
  } | null;
  activities: TimesheetActivity[];
  note: string | null;
  turnoverId: string | null;
  leaderId: string | null;
  turnover: { deliveryNote: { number: string } | null } | null;
};

export type Timesheet = {
  id: string;
  personnelId: string;
  year: number;
  month: number;
  status: string;
  note: string | null;
  createdById: string;
  submittedAt: string | null;
  checkedAt: string | null;
  approvedAt: string | null;
  personnel: {
    id: string;
    name: string;
    position: string;
    userId?: string | null;
  };
  createdBy: { id: string; name: string };
  checkedBy: { name: string } | null;
  approvedBy: { name: string } | null;
  entries: TimesheetEntry[];
  days?: number;
  totals?: Record<string, number>;
};

export type PersonnelOption = {
  id: string;
  name: string;
  position: string;
};

export function roleFromSession(session: unknown) {
  if (!session || typeof session !== "object" || !("user" in session)) {
    return undefined;
  }
  const user = session.user;
  if (!user || typeof user !== "object" || !("role" in user)) {
    return undefined;
  }
  return typeof user.role === "string" ? user.role : undefined;
}

export type TimesheetFilters = {
  year?: number;
  month?: number;
  personnelId?: string;
  status?: string;
};

export type TimesheetEntryInput = {
  date: string;
  customerId: string | null;
  activities: TimesheetActivity[];
  note: string | null;
};

export const useTimesheets = (filters: TimesheetFilters = {}) =>
  useQuery({
    queryKey: ["timesheets", filters],
    queryFn: async () => {
      const params: Record<string, string | number> = {};
      if (filters.year) params.year = filters.year;
      if (filters.month) params.month = filters.month;
      if (filters.personnelId) params.personnelId = filters.personnelId;
      if (filters.status) params.status = filters.status;
      return (await apiGet<Timesheet[]>("/api/timesheets", { params })).data;
    },
    ...CACHE_STRATEGIES.dynamic,
  });

export const useTimesheet = (id: string) =>
  useQuery({
    queryKey: ["timesheets", id],
    queryFn: async () =>
      (await apiGet<Timesheet>(`/api/timesheets/${id}`)).data,
    enabled: Boolean(id),
    ...CACHE_STRATEGIES.dynamic,
  });

export const useTimesheetPersonnelOptions = () =>
  useQuery({
    queryKey: ["timesheets", "personnel-options"],
    queryFn: async () =>
      (
        await apiGet<{ personnel: PersonnelOption[] }>("/api/timesheets", {
          params: { options: 1 },
        })
      ).data.personnel,
    ...CACHE_STRATEGIES.dynamic,
  });

export const useCreateTimesheet = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: {
      personnelId: string;
      year: number;
      month: number;
      note?: string;
    }) => (await apiPost<Timesheet>("/api/timesheets", data)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["timesheets"] });
    },
  });
};

export const useUpdateTimesheet = (id: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      data: { entries: TimesheetEntryInput[] } | { action: string },
    ) => (await apiPatch<Timesheet>(`/api/timesheets/${id}`, data)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["timesheets"] });
      queryClient.invalidateQueries({ queryKey: ["timesheets", id] });
    },
  });
};
