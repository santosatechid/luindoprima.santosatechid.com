export type Role = "ADMIN" | "DIREKTUR" | "LEADER";

export type RequestStatus =
  "PENDING_ADMIN" | "PENDING_DIRECTOR" | "APPROVED" | "REJECTED" | "COMPLETED";

export type DeliveryStatus = "ISSUED" | "CONFIRMED" | "COMPLETED";
export type TurnoverStatus = "DRAFT" | "SUBMITTED" | "VERIFIED";

export type RequestMethod = "RT" | "NDT";
export type ItemKind = "CONSUMABLE" | "EQUIPMENT";
export type TestMethod = "RT" | "UT" | "PT" | "MT" | "OTHER";

export type ItemCategoryRef = { id: string; code: string; name: string };

export type ItemCategory = ItemCategoryRef & {
  lastNumber: number;
  isActive: boolean;
  _count?: { items: number };
};

export type Item = {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  brand: string | null;
  size: string | null;
  unit: string;
  serialNo: string | null;
  expireAt: string | null;
  stockGudang: number;
  stockOperasional: number;
  onRequest: number;
  minStock: number;
  supplierId: string | null;
  kind: string;
  method: string | null;
  isActive: boolean;
  supplier?: { id: string; name: string } | null;
  category?: ItemCategoryRef;
};

export type Customer = {
  id: string;
  code: string;
  name: string;
  company: string | null;
  contact: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  note: string | null;
  isActive: boolean;
  createdAt: string;
  _count?: { requests: number };
};

export type CustomerRef = {
  id: string;
  code: string;
  name: string;
  company: string | null;
};

/// Roster personel yang dikelola Admin, dipakai Leader di surat tugas.
export type Personnel = {
  id: string;
  name: string;
  position: string;
  isActive: boolean;
  createdAt: string;
};

/// Salinan personel yang dibekukan di request saat surat tugas dibuat.
export type RequestPersonnel = {
  name: string;
  position: string;
  note?: string | null;
  personnelId?: string | null;
};

export type Supplier = {
  id: string;
  name: string;
  contact: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  isActive: boolean;
  _count?: { items: number };
};

export type IncomingItem = {
  id: string;
  itemId: string;
  qty: number;
  item: Item;
};

export type Incoming = {
  id: string;
  number: string;
  receivedAt: string;
  supplierId: string;
  documentNo: string | null;
  note: string | null;
  supplier: Supplier;
  createdBy: { name: string };
  items: IncomingItem[];
};

export type RequestItem = {
  id: string;
  itemId: string;
  qty: number;
  serialNo: string | null;
  checked: boolean;
  note: string | null;
  item: Item;
};

export type InventoryRequest = {
  id: string;
  number: string;
  poNo: string;
  site: string;
  customer: CustomerRef | null;
  neededAt: string;
  estimatedDoneAt: string | null;
  note: string | null;
  personnel: RequestPersonnel[] | null;
  method: RequestMethod;
  letterNo: string | null;
  letterDate: string | null;
  location: string | null;
  project: string | null;
  crew?: RequestPersonnel[];
  status: RequestStatus;
  adminNote: string | null;
  directorNote: string | null;
  createdAt: string;
  leader: { id: string; name: string };
  admin: { name: string } | null;
  director: { name: string } | null;
  items: RequestItem[];
  delivery: { id: string; number: string; status: DeliveryStatus } | null;
};

export type DeliveryNoteItem = {
  id: string;
  itemId: string;
  qty: number;
  boxes: string | null;
  item: Item;
};

export type DeliveryNote = {
  id: string;
  number: string;
  status: DeliveryStatus;
  vehicle: string | null;
  issuedAt: string;
  confirmedAt: string | null;
  request: {
    id: string;
    number: string;
    poNo: string;
    site: string;
    customer: CustomerRef | null;
    leader: { name: string };
    crew?: RequestPersonnel[];
    method?: RequestMethod;
    letterNo?: string | null;
    letterDate?: string | null;
    location?: string | null;
    project?: string | null;
    neededAt?: string | null;
    createdAt?: string;
  };
  createdBy: { name: string };
  items: DeliveryNoteItem[];
  turnover: { id: string; status: TurnoverStatus } | null;
};

export type TurnoverItem = {
  id: string;
  itemId: string;
  brought: number;
  used: number;
  returned: number;
  damaged: number;
  item: Item;
};

export type TurnoverActivity = {
  id: string;
  date: string;
  activities: string[];
  note: string | null;
  customer: {
    id: string;
    code: string;
    name: string;
    company: string | null;
  } | null;
  timesheet: { personnel: { name: string } };
};

export type Turnover = {
  id: string;
  status: TurnoverStatus;
  note: string | null;
  submittedAt: string | null;
  verifiedAt: string | null;
  deliveryNote: DeliveryNote;
  submittedBy: { name: string };
  verifiedBy: { name: string } | null;
  items: TurnoverItem[];
  timesheetEntries?: TurnoverActivity[];
};

export type OnSiteNote = {
  id: string;
  number: string;
  status: DeliveryStatus;
  issuedAt: string;
  confirmedAt: string | null;
  request: {
    number: string;
    poNo: string;
    site: string;
    customer: CustomerRef | null;
    leader: { name: string };
  };
  items: { id: string; qty: number; item: Item }[];
};

export type ItemUsage = {
  itemId: string;
  name: string;
  unit: string;
  qty: number;
};

export type ItemUsageGroup = {
  leader: string;
  customer: string;
  qty: number;
};

export type ItemUsageBreakdown = ItemUsage & {
  groups: ItemUsageGroup[];
};

export type DashboardData = {
  itemCount: number;
  stockGudang: number;
  stockOperasional: number;
  lowStock: Item[];
  pendingApprovals: number;
  pendingDirector: number;
  pendingTurnover: number;
  incomingThisMonth: number;
  outgoingThisMonth: number;
  onSite: OnSiteNote[];
  topItems: ItemUsage[];
  usageByLeaderCustomer: ItemUsageBreakdown[];
  chart: { month: string; masuk: number; keluar: number }[];
  pipeline: {
    pendingAdmin: number;
    pendingDirector: number;
    readyToShip: number;
    onSite: number;
    completed: number;
  };
};

export type AppUser = {
  id: string;
  employeeNo: string | null;
  name: string;
  email: string;
  phone: string | null;
  role: Role;
  banned: boolean | null;
  createdAt: string;
};

export type NotificationLog = {
  id: string;
  target: string;
  targetName: string | null;
  role: string | null;
  subject: string;
  message: string;
  status: string;
  error: string | null;
  entity: string | null;
  entityId: string | null;
  createdAt: string;
};
