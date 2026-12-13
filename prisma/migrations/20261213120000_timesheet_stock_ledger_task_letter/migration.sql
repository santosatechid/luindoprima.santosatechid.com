-- AlterTable
ALTER TABLE "item" ADD COLUMN     "expireAt" TIMESTAMP(3),
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'CONSUMABLE',
ADD COLUMN     "method" TEXT,
ADD COLUMN     "serialNo" TEXT;

-- AlterTable
ALTER TABLE "personnel" ADD COLUMN     "level" TEXT,
ADD COLUMN     "userId" TEXT;

-- AlterTable
ALTER TABLE "request" ADD COLUMN     "letterDate" TIMESTAMP(3),
ADD COLUMN     "letterNo" TEXT,
ADD COLUMN     "location" TEXT,
ADD COLUMN     "method" TEXT NOT NULL DEFAULT 'RT',
ADD COLUMN     "project" TEXT;

-- AlterTable
ALTER TABLE "request_item" ADD COLUMN     "checked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "serialNo" TEXT;

-- CreateTable
CREATE TABLE "request_personnel" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "personnelId" TEXT,
    "name" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "note" TEXT,

    CONSTRAINT "request_personnel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timesheet" (
    "id" TEXT NOT NULL,
    "personnelId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "submittedAt" TIMESTAMP(3),
    "checkedById" TEXT,
    "checkedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "timesheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timesheet_entry" (
    "id" TEXT NOT NULL,
    "timesheetId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "customerId" TEXT,
    "activities" TEXT[],
    "note" TEXT,
    "turnoverId" TEXT,
    "leaderId" TEXT,

    CONSTRAINT "timesheet_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_ledger" (
    "id" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "holderId" TEXT,
    "customerId" TEXT,
    "requestId" TEXT,
    "deliveryNoteId" TEXT,
    "turnoverId" TEXT,
    "idempotencyKey" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "request_personnel_requestId_idx" ON "request_personnel"("requestId");

-- CreateIndex
CREATE INDEX "request_personnel_personnelId_idx" ON "request_personnel"("personnelId");

-- CreateIndex
CREATE INDEX "timesheet_status_idx" ON "timesheet"("status");

-- CreateIndex
CREATE INDEX "timesheet_year_month_idx" ON "timesheet"("year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "timesheet_personnelId_year_month_key" ON "timesheet"("personnelId", "year", "month");

-- CreateIndex
CREATE INDEX "timesheet_entry_customerId_idx" ON "timesheet_entry"("customerId");

-- CreateIndex
CREATE INDEX "timesheet_entry_turnoverId_idx" ON "timesheet_entry"("turnoverId");

-- CreateIndex
CREATE INDEX "timesheet_entry_leaderId_idx" ON "timesheet_entry"("leaderId");

-- CreateIndex
CREATE UNIQUE INDEX "timesheet_entry_timesheetId_date_key" ON "timesheet_entry"("timesheetId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "stock_ledger_idempotencyKey_key" ON "stock_ledger"("idempotencyKey");

-- CreateIndex
CREATE INDEX "stock_ledger_itemId_occurredAt_idx" ON "stock_ledger"("itemId", "occurredAt");

-- CreateIndex
CREATE INDEX "stock_ledger_holderId_idx" ON "stock_ledger"("holderId");

-- CreateIndex
CREATE INDEX "stock_ledger_customerId_idx" ON "stock_ledger"("customerId");

-- CreateIndex
CREATE INDEX "stock_ledger_type_idx" ON "stock_ledger"("type");

-- CreateIndex
CREATE UNIQUE INDEX "item_serialNo_key" ON "item"("serialNo");

-- CreateIndex
CREATE UNIQUE INDEX "personnel_userId_key" ON "personnel"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "request_letterNo_key" ON "request"("letterNo");

-- AddForeignKey
ALTER TABLE "personnel" ADD CONSTRAINT "personnel_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_personnel" ADD CONSTRAINT "request_personnel_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_personnel" ADD CONSTRAINT "request_personnel_personnelId_fkey" FOREIGN KEY ("personnelId") REFERENCES "personnel"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet" ADD CONSTRAINT "timesheet_personnelId_fkey" FOREIGN KEY ("personnelId") REFERENCES "personnel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet" ADD CONSTRAINT "timesheet_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet" ADD CONSTRAINT "timesheet_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet" ADD CONSTRAINT "timesheet_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet_entry" ADD CONSTRAINT "timesheet_entry_timesheetId_fkey" FOREIGN KEY ("timesheetId") REFERENCES "timesheet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet_entry" ADD CONSTRAINT "timesheet_entry_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet_entry" ADD CONSTRAINT "timesheet_entry_turnoverId_fkey" FOREIGN KEY ("turnoverId") REFERENCES "turnover"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timesheet_entry" ADD CONSTRAINT "timesheet_entry_leaderId_fkey" FOREIGN KEY ("leaderId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "item"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_deliveryNoteId_fkey" FOREIGN KEY ("deliveryNoteId") REFERENCES "delivery_note"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_turnoverId_fkey" FOREIGN KEY ("turnoverId") REFERENCES "turnover"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

