import { NextResponse } from "next/server";

import { guard } from "@/lib/authGuard";
import { prisma } from "@/services/prisma";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const g = await guard();
  if (g.error) return g.error;

  const { id } = await params;
  const row = await prisma.request.findUnique({
    where: { id },
    include: {
      customer: {
        select: { id: true, code: true, name: true, company: true },
      },
      leader: { select: { id: true, name: true } },
      admin: { select: { name: true } },
      director: { select: { name: true } },
      items: { include: { item: true } },
      crew: {
        select: {
          id: true,
          personnelId: true,
          name: true,
          position: true,
          note: true,
        },
      },
      delivery: { select: { id: true, number: true, status: true } },
    },
  });

  if (!row) {
    return NextResponse.json(
      { message: "Request tidak ditemukan." },
      { status: 404 },
    );
  }
  if (g.user.role === "LEADER" && row.leaderId !== g.user.id) {
    return NextResponse.json(
      { message: "Anda tidak memiliki akses." },
      { status: 403 },
    );
  }

  return NextResponse.json(row);
}
