"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { CACHE_STRATEGIES } from "@/app/providers";
import { apiGet, apiPost } from "@/lib/http/apiClient";

export type TraceType =
  | "INCOMING"
  | "HANDOVER"
  | "USAGE"
  | "RETURN"
  | "DAMAGE"
  | "TRANSFER"
  | "ADJUSTMENT";

export type TraceFilters = {
  itemId?: string;
  customerId?: string;
  holderId?: string;
  type?: TraceType | "";
  from?: string;
  to?: string;
  page?: number;
  size?: number;
};

export type TraceRef = {
  id: string;
  code?: string;
  name?: string;
  company?: string | null;
  unit?: string;
  kind?: string;
  number?: string;
  poNo?: string;
  site?: string;
  leaderId?: string;
  status?: string;
};

export type TraceRow = {
  id: string;
  occurredAt: string;
  type: TraceType;
  qty: number;
  note: string | null;
  balanceAfter: number;
  item: Required<Pick<TraceRef, "id" | "code" | "name" | "unit" | "kind">>;
  holder: Pick<TraceRef, "id" | "name"> | null;
  customer: (Pick<TraceRef, "id" | "code" | "name"> & {
    company: string | null;
  }) | null;
  request: Pick<TraceRef, "id" | "number" | "poNo" | "site" | "leaderId"> | null;
  deliveryNote: Pick<TraceRef, "id" | "number" | "status"> | null;
  turnover: Pick<TraceRef, "id" | "status"> | null;
};

export type TraceResponse = {
  rows: TraceRow[];
  page: number;
  size: number;
  total: number;
  hasMore: boolean;
  capped: boolean;
};

export type TraceCompareRow = {
  itemId: string;
  item: { id: string; code: string; name: string; unit: string };
  customerId: string | null;
  customer: { id: string; code: string; name: string; company: string | null } | null;
  holderId: string | null;
  holder: { id: string; name: string } | null;
  masuk: number;
  keluar: number;
  saldo: number;
};

export type TraceCompareResponse = {
  from: string;
  to: string;
  rows: TraceCompareRow[];
  totals: { masuk: number; keluar: number; saldo: number };
  totalsByCustomer: {
    customerId: string | null;
    customer: TraceCompareRow["customer"];
    masuk: number;
    keluar: number;
    saldo: number;
  }[];
  totalsByLeader: {
    holderId: string | null;
    holder: { id: string; name: string } | null;
    masuk: number;
    keluar: number;
    saldo: number;
  }[];
};

export type HeldEquipment = {
  itemId: string;
  qty: number;
  saldo: number;
  item: { id: string; code: string; name: string; unit: string; kind: string };
  customer: TraceCompareRow["customer"];
  lastOccurredAt: string | null;
};

export type ReturnInput = {
  items: {
    itemId: string;
    qty: number;
    damaged: number;
    note?: string;
  }[];
  note?: string;
};

export type TransferInput = {
  toLeaderId: string;
  items: { itemId: string; qty: number }[];
  note?: string;
};

function rangeParams(range: { from?: string; to?: string }) {
  const params: Record<string, string | number | boolean> = {};
  if (range.from) params.from = range.from;
  if (range.to) params.to = range.to;
  return params;
}

function buildParams(filters: TraceFilters) {
  const params: Record<string, string | number | boolean> = {};
  if (filters.itemId) params.itemId = filters.itemId;
  if (filters.customerId) params.customerId = filters.customerId;
  if (filters.holderId) params.holderId = filters.holderId;
  if (filters.type) params.type = filters.type;
  if (filters.from) params.from = filters.from;
  if (filters.to) params.to = filters.to;
  params.page = filters.page ?? 1;
  params.size = filters.size ?? 50;
  return params;
}

export const useTrace = (filters: TraceFilters = {}) =>
  useQuery({
    queryKey: ["trace", filters],
    queryFn: async () =>
      (
        await apiGet<TraceResponse>("/api/trace", {
          params: buildParams(filters),
        })
      ).data,
    ...CACHE_STRATEGIES.dynamic,
  });

export const useTraceCompare = (range: { from?: string; to?: string } = {}) =>
  useQuery({
    queryKey: ["trace-compare", range],
    queryFn: async () =>
      (
        await apiGet<TraceCompareResponse>("/api/trace/compare", {
          params: rangeParams(range),
        })
      ).data,
    ...CACHE_STRATEGIES.dynamic,
  });

export const useHeldEquipment = () =>
  useQuery({
    queryKey: ["returns", "held"],
    queryFn: async () => (await apiGet<HeldEquipment[]>("/api/returns")).data,
    ...CACHE_STRATEGIES.dynamic,
  });

export const useCreateReturn = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ReturnInput) =>
      (await apiPost<{ rows: unknown[] }>("/api/returns", data)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trace"] });
      queryClient.invalidateQueries({ queryKey: ["trace-compare"] });
      queryClient.invalidateQueries({ queryKey: ["returns"] });
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
};

export const useCreateTransfer = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: TransferInput) =>
      (await apiPost<{ rows: unknown[] }>("/api/transfers", data)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["trace"] });
      queryClient.invalidateQueries({ queryKey: ["trace-compare"] });
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
};
