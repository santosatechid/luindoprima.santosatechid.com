import { prisma } from "@/services/prisma";

/**
 * Setiap leader wajib punya record personel untuk mengisi timesheet dirinya
 * sendiri. Link yang ada dipakai; kalau belum ada, cocokkan nama dulu (kata
 * utuh), kalau tetap tidak ada baru buat record baru.
 */
export async function ensureLeaderPersonnel(leaderId: string) {
  const linked = await prisma.personnel.findFirst({
    where: { userId: leaderId },
    select: { id: true, name: true, position: true },
  });
  if (linked) return linked;

  const user = await prisma.user.findUnique({
    where: { id: leaderId },
    select: { name: true },
  });
  if (!user) return null;

  const candidates = await prisma.personnel.findMany({
    where: {
      userId: null,
      isActive: true,
      name: { contains: user.name, mode: "insensitive" },
    },
    select: { id: true, name: true, position: true },
    take: 2,
  });
  if (candidates.length === 1) {
    const [match] = candidates;
    await prisma.personnel.update({
      where: { id: match.id },
      data: { userId: leaderId },
    });
    return match;
  }

  return prisma.personnel.create({
    data: {
      name: user.name,
      position: "Leader",
      isActive: true,
      userId: leaderId,
    },
    select: { id: true, name: true, position: true },
  });
}
