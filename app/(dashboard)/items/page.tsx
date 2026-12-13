"use client";

import {
  AlertTriangle,
  Download,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/shell/stat-card";
import { StatusBadge } from "@/components/shell/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alertDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  useCreateItem,
  useCreateItemCategory,
  useCreateSupplier,
  useDeleteItem,
  useDeleteItemCategory,
  useDeleteSupplier,
  useItemCategories,
  useItems,
  useSuppliers,
  useUpdateItem,
  useUpdateItemCategory,
} from "@/hooks/inventory/useItems";
import { useTurnovers } from "@/hooks/inventory/useTurnovers";
import { TableSkeleton } from "@/components/shell/loading-state";
import { formatDate } from "@/lib/format";
import { authClient } from "@/services/auth/authClients";
import type { Item } from "@/types/inventory";

const EMPTY_ITEM = {
  name: "",
  categoryId: "",
  brand: "",
  size: "",
  unit: "box",
  stockGudang: "0",
  minStock: "0",
  supplierId: "",
  kind: "CONSUMABLE",
  method: "",
  serialNo: "",
  expireAt: "",
};

const METHOD_OPTIONS = [
  { value: "NONE", label: "Tanpa metode (OTHER)" },
  { value: "RT", label: "RT · Radiography" },
  { value: "UT", label: "UT · Ultrasonic" },
  { value: "PT", label: "PT · Dye Penetrant" },
  { value: "MT", label: "MT · Magnetic Particle" },
  { value: "OTHER", label: "OTHER · Lain" },
];

function expiryState(value: string | null) {
  if (!value) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.floor(
    (new Date(value).getTime() - today.getTime()) / 86_400_000,
  );
  if (days < 0) return { label: "Expired", tone: "expired" as const };
  if (days <= 30) return { label: "Akan expired", tone: "warning" as const };
  return null;
}

function ExpiryBadge({ value }: { value: string | null }) {
  const state = expiryState(value);
  if (!state) return null;
  return (
    <Badge
      variant="outline"
      className={
        state.tone === "expired"
          ? "border-destructive-border bg-destructive-surface text-destructive-strong"
          : "border-warning-border bg-warning-surface text-warning"
      }
    >
      {state.label}
    </Badge>
  );
}

const EMPTY_CATEGORY = { code: "", name: "" };

const EMPTY_SUPPLIER = {
  name: "",
  contact: "",
  phone: "",
  email: "",
  address: "",
};

export default function ItemsPage() {
  const { data: session } = authClient.useSession();
  const isAdmin =
    (session?.user as { role?: string } | undefined)?.role === "ADMIN";
  const { data: items = [], isLoading } = useItems();
  const { data: suppliers = [] } = useSuppliers();
  const { data: categories = [] } = useItemCategories();
  const { data: turnovers = [], isLoading: turnoversLoading } =
    useTurnovers(true);
  const createItem = useCreateItem();
  const createCategory = useCreateItemCategory();
  const createSupplier = useCreateSupplier();
  const updateItem = useUpdateItem();
  const updateCategory = useUpdateItemCategory();
  const deleteItem = useDeleteItem();
  const deleteCategory = useDeleteItemCategory();
  const deleteSupplier = useDeleteSupplier();
  const [confirmTarget, setConfirmTarget] = useState<{
    kind: "item" | "category" | "supplier";
    id: string;
    label: string;
  } | null>(null);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");
  const [supplierFilter, setSupplierFilter] = useState("ALL");
  const [stockFilter, setStockFilter] = useState("ALL");
  const [supplierSearch, setSupplierSearch] = useState("");
  const [supplierStatus, setSupplierStatus] = useState("ALL");
  const [itemForm, setItemForm] = useState(EMPTY_ITEM);
  const [supplierForm, setSupplierForm] = useState(EMPTY_SUPPLIER);
  const [itemOpen, setItemOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categoryForm, setCategoryForm] = useState(EMPTY_CATEGORY);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(
    null,
  );
  const [categoryForItem, setCategoryForItem] = useState(false);
  const [minStock, setMinStock] = useState<Record<string, string>>({});

  const selectedCategory = categories.find(
    (row) => row.id === itemForm.categoryId,
  );
  const nextCode = selectedCategory
    ? `${selectedCategory.code}-${String(selectedCategory.lastNumber + 1).padStart(3, "0")}`
    : "Pilih kategori";

  const filtered = items.filter((item) => {
    const query = search.toLowerCase();
    const matchesSearch =
      item.name.toLowerCase().includes(query) ||
      item.code.toLowerCase().includes(query) ||
      (item.brand ?? "").toLowerCase().includes(query) ||
      (item.supplier?.name ?? "").toLowerCase().includes(query);
    const matchesSupplier =
      supplierFilter === "ALL" || item.supplierId === supplierFilter;
    const matchesStock =
      stockFilter === "ALL" ||
      (stockFilter === "EMPTY" && item.stockGudang === 0) ||
      (stockFilter === "LOW" &&
        item.stockGudang > 0 &&
        item.stockGudang <= item.minStock) ||
      (stockFilter === "SAFE" && item.stockGudang > item.minStock);
    return (
      matchesSearch &&
      matchesSupplier &&
      matchesStock &&
      (category === "ALL" || item.categoryId === category)
    );
  });

  const supplierQuery = supplierSearch.trim().toLowerCase();
  const filteredSuppliers = suppliers.filter(
    (supplier) =>
      (!supplierQuery ||
        supplier.name.toLowerCase().includes(supplierQuery) ||
        (supplier.contact ?? "").toLowerCase().includes(supplierQuery) ||
        (supplier.phone ?? "").toLowerCase().includes(supplierQuery) ||
        (supplier.email ?? "").toLowerCase().includes(supplierQuery)) &&
      (supplierStatus === "ALL" ||
        (supplierStatus === "ACTIVE" ? supplier.isActive : !supplier.isActive)),
  );

  const lowStock = items.filter((item) => item.stockGudang <= item.minStock);
  const damagedRows = turnovers.filter((row) =>
    row.items.some((item) => item.damaged > 0),
  );

  const closeItemDialog = () => {
    setItemForm(EMPTY_ITEM);
    setEditingItem(null);
    setItemOpen(false);
  };

  const openEditItem = (item: Item) => {
    setEditingItem(item);
    setItemForm({
      name: item.name,
      categoryId: item.categoryId,
      brand: item.brand ?? "",
      size: item.size ?? "",
      unit: item.unit,
      stockGudang: String(item.stockGudang),
      minStock: String(item.minStock),
      supplierId: item.supplierId ?? "",
      kind: item.kind ?? "CONSUMABLE",
      method: item.method ?? "",
      serialNo: item.serialNo ?? "",
      expireAt: item.expireAt ? item.expireAt.slice(0, 10) : "",
    });
    setItemOpen(true);
  };

  const submitItem = async () => {
    if (!itemForm.name || !itemForm.categoryId || !itemForm.unit) {
      toast.error("Nama, kategori, dan satuan wajib diisi.");
      return;
    }
    if (itemForm.kind === "EQUIPMENT" && !itemForm.serialNo.trim()) {
      toast.error("Serial number wajib diisi untuk item equipment.");
      return;
    }
    if (itemForm.kind === "EQUIPMENT" && !itemForm.expireAt) {
      toast.error("Tanggal expire wajib diisi untuk item equipment.");
      return;
    }
    const payload = {
      name: itemForm.name,
      categoryId: itemForm.categoryId,
      brand: itemForm.brand,
      size: itemForm.size,
      unit: itemForm.unit,
      minStock: Number(itemForm.minStock),
      supplierId: itemForm.supplierId || null,
      kind: itemForm.kind,
      method: itemForm.method || null,
      serialNo: itemForm.serialNo.trim() || null,
      expireAt: itemForm.expireAt || null,
    };
    try {
      if (editingItem) {
        await updateItem.mutateAsync({ id: editingItem.id, ...payload });
        toast.success("Item diperbarui.");
      } else {
        await createItem.mutateAsync({
          ...payload,
          stockGudang: Number(itemForm.stockGudang),
        });
        toast.success("Item ditambahkan.");
      }
      closeItemDialog();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Gagal menyimpan item.",
      );
    }
  };

  const openCategoryDialog = (row?: {
    id: string;
    code: string;
    name: string;
  }) => {
    setEditingCategoryId(row?.id ?? null);
    setCategoryForm(row ? { code: row.code, name: row.name } : EMPTY_CATEGORY);
    setCategoryOpen(true);
  };

  const submitCategory = async () => {
    const code = categoryForm.code.trim().toUpperCase();
    const name = categoryForm.name.trim();
    if (!code || !name) {
      toast.error("Kode dan nama kategori wajib diisi.");
      return;
    }
    if (editingCategoryId) {
      await updateCategory.mutateAsync({ id: editingCategoryId, code, name });
      toast.success("Kategori diperbarui.");
    } else {
      const created = await createCategory.mutateAsync({ code, name });
      toast.success("Kategori ditambahkan.");
      if (categoryForItem) {
        setItemForm((form) => ({ ...form, categoryId: created.id }));
      }
    }
    setCategoryOpen(false);
    setEditingCategoryId(null);
    setCategoryForm(EMPTY_CATEGORY);
    setCategoryForItem(false);
  };

  const submitSupplier = async () => {
    if (!supplierForm.name) {
      toast.error("Nama supplier wajib diisi.");
      return;
    }
    await createSupplier.mutateAsync(supplierForm);
    toast.success("Supplier ditambahkan.");
    setSupplierForm(EMPTY_SUPPLIER);
    setSupplierOpen(false);
  };

  const confirmDelete = async () => {
    if (!confirmTarget) return;
    try {
      if (confirmTarget.kind === "item") {
        await deleteItem.mutateAsync(confirmTarget.id);
      } else if (confirmTarget.kind === "category") {
        await deleteCategory.mutateAsync(confirmTarget.id);
      } else {
        await deleteSupplier.mutateAsync(confirmTarget.id);
      }
      toast.success("Data dihapus.");
      setConfirmTarget(null);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Gagal menghapus data.",
      );
    }
  };

  const saveAlerts = async () => {
    const changed = items.filter(
      (item) =>
        minStock[item.id] !== undefined &&
        Number(minStock[item.id]) !== item.minStock,
    );
    for (const item of changed) {
      await updateItem.mutateAsync({
        id: item.id,
        name: item.name,
        categoryId: item.categoryId,
        brand: item.brand ?? "",
        size: item.size ?? "",
        unit: item.unit,
        minStock: Number(minStock[item.id]),
        supplierId: item.supplierId,
      });
    }
    toast.success(`${changed.length} batas minimum diperbarui.`);
    setAlertOpen(false);
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Master Item & Supplier"
        description="Daftar consumable, kategori, dan supplier yang dipakai pekerjaan inspeksi."
        actions={
          isAdmin ? (
            <>
              <Dialog open={alertOpen} onOpenChange={setAlertOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" size="sm">
                    <SlidersHorizontal />
                    Atur Alert
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-xl">
                  <DialogHeader>
                    <DialogTitle>Atur batas stok minimum</DialogTitle>
                  </DialogHeader>
                  <div className="flex flex-col gap-2">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-3 rounded-lg border px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">
                            {item.name}
                          </p>
                          <p className="text-muted-foreground text-[10.5px]">
                            {item.code} · stok {item.stockGudang} {item.unit}
                          </p>
                        </div>
                        <Input
                          type="number"
                          min={0}
                          className="input-number h-8 w-24 px-2"
                          value={minStock[item.id] ?? String(item.minStock)}
                          onChange={(event) =>
                            setMinStock((current) => ({
                              ...current,
                              [item.id]: event.target.value,
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      onClick={() => setAlertOpen(false)}
                    >
                      Batal
                    </Button>
                    <Button
                      onClick={saveAlerts}
                      disabled={updateItem.isPending}
                    >
                      Simpan
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Dialog open={supplierOpen} onOpenChange={setSupplierOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" size="sm">
                    <Plus />
                    Tambah Supplier
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Tambah supplier</DialogTitle>
                  </DialogHeader>
                  <div className="grid gap-3">
                    <div className="grid gap-1.5">
                      <Label>Nama supplier</Label>
                      <Input
                        value={supplierForm.name}
                        onChange={(event) =>
                          setSupplierForm({
                            ...supplierForm,
                            name: event.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="grid gap-1.5">
                        <Label>Kontak</Label>
                        <Input
                          value={supplierForm.contact}
                          onChange={(event) =>
                            setSupplierForm({
                              ...supplierForm,
                              contact: event.target.value,
                            })
                          }
                        />
                      </div>
                      <div className="grid gap-1.5">
                        <Label>Telepon</Label>
                        <Input
                          value={supplierForm.phone}
                          onChange={(event) =>
                            setSupplierForm({
                              ...supplierForm,
                              phone: event.target.value,
                            })
                          }
                        />
                      </div>
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Email</Label>
                      <Input
                        type="email"
                        value={supplierForm.email}
                        onChange={(event) =>
                          setSupplierForm({
                            ...supplierForm,
                            email: event.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Alamat</Label>
                      <Textarea
                        rows={2}
                        value={supplierForm.address}
                        onChange={(event) =>
                          setSupplierForm({
                            ...supplierForm,
                            address: event.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      onClick={() => setSupplierOpen(false)}
                    >
                      Batal
                    </Button>
                    <Button
                      onClick={submitSupplier}
                      disabled={createSupplier.isPending}
                    >
                      Simpan Supplier
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Dialog
                open={itemOpen}
                onOpenChange={(open) => {
                  if (open) {
                    setEditingItem(null);
                    setItemForm(EMPTY_ITEM);
                  }
                  setItemOpen(open);
                }}
              >
                <DialogTrigger asChild>
                  <Button size="sm">
                    <Plus />
                    Tambah Item
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
                  <DialogHeader>
                    <DialogTitle>
                      {editingItem ? "Edit item" : "Tambah item / equipment"}
                    </DialogTitle>
                  </DialogHeader>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="grid gap-1.5">
                      <Label>Kode</Label>
                      <Input
                        readOnly
                        value={editingItem ? editingItem.code : nextCode}
                        className="bg-muted/50"
                      />
                      <p className="text-muted-foreground text-[10px]">
                        {editingItem
                          ? "Kode tetap saat edit."
                          : "Nomor urut naik otomatis dari kode kategori."}
                      </p>
                    </div>
                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between">
                        <Label>Kategori</Label>
                        <button
                          type="button"
                          className="text-[10.5px] font-medium underline"
                          onClick={() => {
                            setCategoryForItem(true);
                            openCategoryDialog();
                          }}
                        >
                          + Kategori baru
                        </button>
                      </div>
                      <SearchableSelect
                        value={itemForm.categoryId}
                        onValueChange={(value) =>
                          setItemForm({ ...itemForm, categoryId: value })
                        }
                        placeholder="Pilih kategori"
                        searchPlaceholder="Cari kategori…"
                        options={categories.map((row) => ({
                          value: row.id,
                          label: row.name,
                          hint: row.code,
                        }))}
                      />
                    </div>
                    <div className="grid gap-1.5 sm:col-span-2">
                      <Label>Nama item</Label>
                      <Input
                        value={itemForm.name}
                        onChange={(event) =>
                          setItemForm({ ...itemForm, name: event.target.value })
                        }
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Merek</Label>
                      <Input
                        value={itemForm.brand}
                        onChange={(event) =>
                          setItemForm({
                            ...itemForm,
                            brand: event.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Ukuran</Label>
                      <Input
                        value={itemForm.size}
                        placeholder="30x40 cm"
                        onChange={(event) =>
                          setItemForm({ ...itemForm, size: event.target.value })
                        }
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Satuan</Label>
                      <Input
                        value={itemForm.unit}
                        onChange={(event) =>
                          setItemForm({ ...itemForm, unit: event.target.value })
                        }
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Jenis item</Label>
                      <SearchableSelect
                        value={itemForm.kind}
                        onValueChange={(value) =>
                          setItemForm({ ...itemForm, kind: value })
                        }
                        placeholder="Pilih jenis"
                        searchPlaceholder="Cari jenis…"
                        options={[
                          { value: "CONSUMABLE", label: "Consumable / bahan" },
                          { value: "EQUIPMENT", label: "Equipment / alat" },
                        ]}
                        className="w-full"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Metode uji</Label>
                      <SearchableSelect
                        value={itemForm.method || "NONE"}
                        onValueChange={(value) =>
                          setItemForm({
                            ...itemForm,
                            method: value === "NONE" ? "" : value,
                          })
                        }
                        placeholder="Pilih metode"
                        searchPlaceholder="Cari metode…"
                        options={METHOD_OPTIONS}
                        className="w-full"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label>
                        Serial number
                        {itemForm.kind === "EQUIPMENT" ? " *" : ""}
                      </Label>
                      <Input
                        value={itemForm.serialNo}
                        placeholder="SN-00123"
                        onChange={(event) =>
                          setItemForm({
                            ...itemForm,
                            serialNo: event.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label>
                        Tanggal expire
                        {itemForm.kind === "EQUIPMENT" ? " *" : ""}
                      </Label>
                      <Input
                        type="date"
                        value={itemForm.expireAt}
                        onChange={(event) =>
                          setItemForm({
                            ...itemForm,
                            expireAt: event.target.value,
                          })
                        }
                      />
                      <p className="text-muted-foreground text-[10px]">
                        Wajib untuk equipment. Item kedaluwarsa ditolak saat
                        request.
                      </p>
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Supplier</Label>
                      <SearchableSelect
                        value={itemForm.supplierId || "NONE"}
                        onValueChange={(value) =>
                          setItemForm({
                            ...itemForm,
                            supplierId: value === "NONE" ? "" : value,
                          })
                        }
                        placeholder="Pilih supplier"
                        searchPlaceholder="Cari supplier…"
                        options={[
                          { value: "NONE", label: "Tanpa supplier" },
                          ...suppliers.map((supplier) => ({
                            value: supplier.id,
                            label: supplier.name,
                          })),
                        ]}
                        className="w-full"
                      />
                    </div>
                    {editingItem ? null : (
                      <div className="grid gap-1.5">
                        <Label>Stok awal</Label>
                        <Input
                          type="number"
                          min={0}
                          className="input-number px-3"
                          value={itemForm.stockGudang}
                          onChange={(event) =>
                            setItemForm({
                              ...itemForm,
                              stockGudang: event.target.value,
                            })
                          }
                        />
                        <p className="text-muted-foreground text-[10px]">
                          Hanya saat item dibuat. Stok berikutnya lewat Barang
                          Masuk.
                        </p>
                      </div>
                    )}
                    <div className="grid gap-1.5">
                      <Label>Stok minimum</Label>
                      <Input
                        type="number"
                        min={0}
                        className="input-number px-3"
                        value={itemForm.minStock}
                        onChange={(event) =>
                          setItemForm({
                            ...itemForm,
                            minStock: event.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="outline" onClick={closeItemDialog}>
                      Batal
                    </Button>
                    <Button
                      onClick={submitItem}
                      disabled={createItem.isPending || updateItem.isPending}
                    >
                      {editingItem ? "Simpan Perubahan" : "Simpan Item"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <Dialog
                open={categoryOpen}
                onOpenChange={(open) => {
                  setCategoryOpen(open);
                  if (!open) {
                    setCategoryForItem(false);
                    setEditingCategoryId(null);
                    setCategoryForm(EMPTY_CATEGORY);
                  }
                }}
              >
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>
                      {editingCategoryId ? "Edit kategori" : "Tambah kategori"}
                    </DialogTitle>
                  </DialogHeader>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="grid gap-1.5">
                      <Label>Kode kategori</Label>
                      <Input
                        value={categoryForm.code}
                        placeholder="FLM"
                        onChange={(event) =>
                          setCategoryForm({
                            ...categoryForm,
                            code: event.target.value,
                          })
                        }
                      />
                      <p className="text-muted-foreground text-[10px]">
                        Prefix kode item, mis. FLM → FLM-001.
                      </p>
                    </div>
                    <div className="grid gap-1.5">
                      <Label>Nama kategori</Label>
                      <Input
                        value={categoryForm.name}
                        onChange={(event) =>
                          setCategoryForm({
                            ...categoryForm,
                            name: event.target.value,
                          })
                        }
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setCategoryOpen(false);
                        setCategoryForItem(false);
                      }}
                    >
                      Batal
                    </Button>
                    <Button
                      onClick={submitCategory}
                      disabled={
                        createCategory.isPending || updateCategory.isPending
                      }
                    >
                      Simpan Kategori
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </>
          ) : null
        }
      />

      <AlertDialog
        open={confirmTarget !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus data ini?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmTarget?.label} akan dihapus dari daftar. Data transaksi
              lama tetap tersimpan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void confirmDelete();
              }}
              disabled={
                deleteItem.isPending ||
                deleteCategory.isPending ||
                deleteSupplier.isPending
              }
            >
              Hapus
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Tabs defaultValue="items" className="gap-4">
        <TabsList className="h-auto flex-wrap justify-start gap-1 rounded-none bg-transparent p-0">
          {[
            ["items", "Item", items.length],
            ["categories", "Kategori", categories.length],
            ["suppliers", "Supplier", suppliers.length],
            ["damage", "Laporan Rusak", damagedRows.length],
          ].map(([value, label, count]) => (
            <TabsTrigger
              key={String(value)}
              value={String(value)}
              className="data-[state=active]:text-foreground text-muted-foreground data-[state=active]:border-foreground rounded-none border-0 border-b-2 border-transparent px-1 pb-2.5 text-[12.5px] data-[state=active]:bg-transparent data-[state=active]:shadow-none"
            >
              {label}
              <span className="bg-muted text-muted-foreground rounded-full px-1.5 py-0.5 text-[10.5px]">
                {count}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="items" className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <div className="border-border flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border px-3">
              <Search className="text-muted-foreground size-3.5" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari nama, kode, merek, atau supplier item…"
                className="h-9 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
              />
            </div>
            <SearchableSelect
              value={category}
              onValueChange={setCategory}
              searchPlaceholder="Cari kategori…"
              options={[
                { value: "ALL", label: "Semua kategori" },
                ...categories.map((row) => ({
                  value: row.id,
                  label: row.name,
                  hint: row.code,
                })),
              ]}
              className="h-9 w-full text-xs sm:w-[170px]"
            />
            <SearchableSelect
              value={supplierFilter}
              onValueChange={setSupplierFilter}
              searchPlaceholder="Cari supplier…"
              options={[
                { value: "ALL", label: "Semua supplier" },
                ...suppliers.map((supplier) => ({
                  value: supplier.id,
                  label: supplier.name,
                })),
              ]}
              className="h-9 w-full text-xs sm:w-[170px]"
            />
            <SearchableSelect
              value={stockFilter}
              onValueChange={setStockFilter}
              searchPlaceholder="Cari status stok…"
              options={[
                { value: "ALL", label: "Semua stok" },
                { value: "SAFE", label: "Aman" },
                { value: "LOW", label: "Menipis" },
                { value: "EMPTY", label: "Habis" },
              ]}
              className="h-9 w-full text-xs sm:w-[150px]"
            />
          </div>

          {lowStock.length > 0 ? (
            <div className="bg-warning-surface border-warning-border flex items-center gap-3 rounded-lg border px-4 py-2.5">
              <AlertTriangle className="text-warning size-4 shrink-0" />
              <p className="text-warning text-[11.5px]">
                <span className="font-semibold">
                  {lowStock.length} item di bawah stok minimum
                </span>{" "}
                · {lowStock.filter((item) => item.stockGudang === 0).length}{" "}
                item habis. Alert otomatis muncul saat stok ≤ batas minimum.
              </p>
            </div>
          ) : null}

          <div className="bg-card border-border rounded-xl border">
            {isLoading ? (
              <TableSkeleton rows={8} columns={6} />
            ) : filtered.length === 0 ? (
              <EmptyState
                title="Tidak ada item"
                description="Ubah filter atau tambah item baru."
              />
            ) : (
              <>
                <div className="flex flex-col gap-2.5 p-2.5 md:hidden">
                  {filtered.map((item) => (
                    <div
                      key={item.id}
                      className="bg-card border-border rounded-lg border p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-muted-foreground text-[10.5px] font-medium">
                            {item.code}
                          </p>
                          <p className="text-[12.5px] leading-snug font-semibold">
                            {item.name}
                          </p>
                        </div>
                        <StatusBadge
                          status={
                            item.stockGudang === 0
                              ? "EMPTY"
                              : item.stockGudang <= item.minStock
                                ? "LOW"
                                : "SAFE"
                          }
                        />
                      </div>

                      {item.kind === "EQUIPMENT" || item.expireAt ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {item.kind === "EQUIPMENT" ? (
                            <Badge variant="outline">Equipment</Badge>
                          ) : null}
                          {item.kind === "EQUIPMENT" && item.method ? (
                            <Badge variant="outline">{item.method}</Badge>
                          ) : null}
                          <ExpiryBadge value={item.expireAt} />
                        </div>
                      ) : null}

                      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                        <div className="min-w-0">
                          <dt className="text-muted-foreground text-[10px]">
                            Kategori
                          </dt>
                          <dd className="truncate" title={item.category?.name}>
                            {item.category?.name ?? "—"}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-muted-foreground text-[10px]">
                            Merek / ukuran
                          </dt>
                          <dd
                            className="truncate"
                            title={`${item.brand ?? "—"} · ${item.size ?? "—"}`}
                          >
                            {item.brand ?? "—"} · {item.size ?? "—"}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-muted-foreground text-[10px]">
                            Supplier
                          </dt>
                          <dd
                            className="truncate"
                            title={item.supplier?.name ?? "Tanpa supplier"}
                          >
                            {item.supplier?.name ?? "Tanpa supplier"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground text-[10px]">
                            Satuan
                          </dt>
                          <dd>{item.unit}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground text-[10px]">
                            Stok gudang
                          </dt>
                          <dd className="font-medium">
                            {item.stockGudang} {item.unit}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground text-[10px]">
                            Stok operasional
                          </dt>
                          <dd>
                            {item.stockOperasional} {item.unit}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground text-[10px]">
                            Di request
                          </dt>
                          <dd>{item.onRequest}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground text-[10px]">
                            Tersedia
                          </dt>
                          <dd className="font-medium">
                            {item.stockGudang - item.onRequest} {item.unit}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground text-[10px]">
                            Minimum
                          </dt>
                          <dd>
                            {item.minStock} {item.unit}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-muted-foreground text-[10px]">
                            Serial
                          </dt>
                          <dd className="truncate" title={item.serialNo ?? "—"}>
                            {item.serialNo ?? "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground text-[10px]">
                            Expire
                          </dt>
                          <dd>
                            {item.expireAt ? formatDate(item.expireAt) : "—"}
                          </dd>
                        </div>
                      </dl>

                      {isAdmin ? (
                        <div className="mt-3 flex gap-1.5 border-t pt-2.5">
                          <Button
                            variant="ghost"
                            size="xs"
                            className="h-8"
                            onClick={() => openEditItem(item)}
                          >
                            <Pencil />
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            className="text-destructive hover:text-destructive h-8"
                            onClick={() =>
                              setConfirmTarget({
                                kind: "item",
                                id: item.id,
                                label: `${item.code} · ${item.name}`,
                              })
                            }
                          >
                            <Trash2 />
                            Hapus
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>

                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/60">
                        <TableHead className="px-3">Item</TableHead>
                        <TableHead className="hidden px-3 xl:table-cell">
                          Kategori
                        </TableHead>
                        <TableHead className="px-3">Stok</TableHead>
                        <TableHead className="hidden px-3 xl:table-cell">
                          Serial &amp; expired
                        </TableHead>
                        <TableHead className="px-3">Status</TableHead>
                        <TableHead className="px-3 text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filtered.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="px-3 py-2.5 whitespace-normal">
                            <p className="text-muted-foreground text-[10.5px] font-medium">
                              {item.code}
                            </p>
                            <p className="text-xs font-medium">{item.name}</p>
                            <p className="text-muted-foreground text-[10.5px]">
                              {item.brand ?? "—"} ·{" "}
                              {item.supplier?.name ?? "Tanpa supplier"}
                            </p>
                            {item.kind === "EQUIPMENT" ? (
                              <div className="mt-1 flex flex-wrap gap-1">
                                <Badge variant="outline">Equipment</Badge>
                                {item.method ? (
                                  <Badge variant="outline">{item.method}</Badge>
                                ) : null}
                              </div>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-muted-foreground hidden px-3 py-2.5 text-xs whitespace-normal xl:table-cell">
                            <p>{item.category?.name ?? "—"}</p>
                            <p className="text-[10.5px]">{item.size ?? "—"}</p>
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-xs whitespace-normal">
                            <p className="font-medium">
                              Gudang {item.stockGudang} {item.unit}
                            </p>
                            <p className="text-muted-foreground text-[10.5px]">
                              Req {item.onRequest} · Tersedia{" "}
                              {item.stockGudang - item.onRequest} · Min{" "}
                              {item.minStock} {item.unit}
                            </p>
                          </TableCell>
                          <TableCell className="hidden px-3 py-2.5 whitespace-normal xl:table-cell">
                            <p className="text-muted-foreground text-[10.5px]">
                              SN {item.serialNo ?? "—"}
                            </p>
                            {item.expireAt ? (
                              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                <span className="text-[10.5px]">
                                  {formatDate(item.expireAt)}
                                </span>
                                <ExpiryBadge value={item.expireAt} />
                              </div>
                            ) : (
                              <p className="text-muted-foreground text-[10.5px]">
                                Expire —
                              </p>
                            )}
                          </TableCell>
                          <TableCell className="px-3 py-2.5">
                            <StatusBadge
                              status={
                                item.stockGudang === 0
                                  ? "EMPTY"
                                  : item.stockGudang <= item.minStock
                                    ? "LOW"
                                    : "SAFE"
                              }
                            />
                          </TableCell>
                          <TableCell className="px-3 py-2.5 text-right">
                            {isAdmin ? (
                              <div className="flex justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  className="h-8"
                                  onClick={() => openEditItem(item)}
                                >
                                  <Pencil />
                                  Edit
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  className="text-destructive hover:text-destructive h-8"
                                  onClick={() =>
                                    setConfirmTarget({
                                      kind: "item",
                                      id: item.id,
                                      label: `${item.code} · ${item.name}`,
                                    })
                                  }
                                >
                                  <Trash2 />
                                  Hapus
                                </Button>
                              </div>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </div>
          <p className="text-muted-foreground text-[11.5px]">
            Menampilkan {filtered.length} dari {items.length} item.
          </p>
        </TabsContent>

        <TabsContent value="categories" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-muted-foreground text-[11.5px]">
              Kode kategori menjadi prefix kode item otomatis.
            </p>
            {isAdmin ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCategoryForItem(false);
                  openCategoryDialog();
                }}
              >
                <Plus />
                Tambah Kategori
              </Button>
            ) : null}
          </div>
          <div className="bg-card border-border rounded-xl border">
            <div className="flex flex-col gap-2.5 p-2.5 md:hidden">
              {categories.map((row) => (
                <div
                  key={row.id}
                  className="bg-card border-border rounded-lg border p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-muted-foreground text-[10.5px] font-medium">
                        {row.code}
                      </p>
                      <p className="text-[12.5px] leading-snug font-semibold">
                        {row.name}
                      </p>
                    </div>
                    <span className="text-muted-foreground text-[10.5px]">
                      {row._count?.items ?? 0} item
                    </span>
                  </div>
                  {isAdmin ? (
                    <div className="mt-3 flex gap-1.5 border-t pt-2.5">
                      <Button
                        variant="ghost"
                        size="xs"
                        className="h-8"
                        onClick={() => openCategoryDialog(row)}
                      >
                        <Pencil />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="text-destructive hover:text-destructive h-8"
                        onClick={() =>
                          setConfirmTarget({
                            kind: "category",
                            id: row.id,
                            label: `${row.code} · ${row.name}`,
                          })
                        }
                      >
                        <Trash2 />
                        Hapus
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/60">
                    <TableHead className="px-3">Kode</TableHead>
                    <TableHead className="px-3">Kategori</TableHead>
                    <TableHead className="px-3">Item</TableHead>
                    <TableHead className="px-3 text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {categories.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="px-3 text-xs font-medium">
                        {row.code}
                      </TableCell>
                      <TableCell className="px-3 text-xs whitespace-normal">
                        {row.name}
                      </TableCell>
                      <TableCell className="text-muted-foreground px-3 text-xs">
                        {row._count?.items ?? 0}
                      </TableCell>
                      <TableCell className="px-3 text-right">
                        {isAdmin ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="xs"
                              className="h-8"
                              onClick={() => openCategoryDialog(row)}
                            >
                              <Pencil />
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="xs"
                              className="text-destructive hover:text-destructive h-8"
                              onClick={() =>
                                setConfirmTarget({
                                  kind: "category",
                                  id: row.id,
                                  label: `${row.code} · ${row.name}`,
                                })
                              }
                            >
                              <Trash2 />
                              Hapus
                            </Button>
                          </div>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="suppliers" className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <div className="border-border flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border px-3">
              <Search className="text-muted-foreground size-3.5" />
              <Input
                value={supplierSearch}
                onChange={(event) => setSupplierSearch(event.target.value)}
                placeholder="Cari nama, kontak, telepon, atau email supplier…"
                className="h-9 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
              />
            </div>
            <SearchableSelect
              value={supplierStatus}
              onValueChange={setSupplierStatus}
              searchPlaceholder="Cari status…"
              options={[
                { value: "ALL", label: "Semua status" },
                { value: "ACTIVE", label: "Aktif" },
                { value: "INACTIVE", label: "Nonaktif" },
              ]}
              className="h-9 w-full text-xs sm:w-[150px]"
            />
          </div>

          {filteredSuppliers.length === 0 ? (
            <div className="bg-card border-border rounded-xl border">
              <EmptyState
                title="Tidak ada supplier"
                description="Ubah filter atau tambah supplier baru."
              />
            </div>
          ) : (
            <div className="bg-card border-border rounded-xl border">
              <div className="flex flex-col gap-2.5 p-2.5 md:hidden">
                {filteredSuppliers.map((supplier) => (
                  <div
                    key={supplier.id}
                    className="bg-card border-border rounded-lg border p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[12.5px] leading-snug font-semibold">
                          {supplier.name}
                        </p>
                        <p className="text-muted-foreground text-[10.5px]">
                          {supplier._count?.items ?? 0} item terdaftar
                        </p>
                      </div>
                      <StatusBadge
                        status={supplier.isActive ? "SAFE" : "DRAFT"}
                        label={supplier.isActive ? "Aktif" : "Nonaktif"}
                      />
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                      <div className="min-w-0">
                        <dt className="text-muted-foreground text-[10px]">
                          Kontak
                        </dt>
                        <dd
                          className="truncate"
                          title={supplier.contact ?? "—"}
                        >
                          {supplier.contact ?? "—"}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-muted-foreground text-[10px]">
                          Telepon
                        </dt>
                        <dd className="truncate" title={supplier.phone ?? "—"}>
                          {supplier.phone ?? "—"}
                        </dd>
                      </div>
                      <div className="col-span-2 min-w-0">
                        <dt className="text-muted-foreground text-[10px]">
                          Email
                        </dt>
                        <dd className="truncate" title={supplier.email ?? "—"}>
                          {supplier.email ?? "—"}
                        </dd>
                      </div>
                    </dl>
                    {isAdmin ? (
                      <div className="mt-3 flex border-t pt-2.5">
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-destructive hover:text-destructive h-8"
                          onClick={() =>
                            setConfirmTarget({
                              kind: "supplier",
                              id: supplier.id,
                              label: supplier.name,
                            })
                          }
                        >
                          <Trash2 />
                          Hapus
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/60">
                      <TableHead className="px-3">Supplier</TableHead>
                      <TableHead className="px-3">Item</TableHead>
                      <TableHead className="px-3">Status</TableHead>
                      <TableHead className="px-3 text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSuppliers.map((supplier) => (
                      <TableRow key={supplier.id}>
                        <TableCell className="px-3 break-words whitespace-normal">
                          <p className="text-xs font-medium">{supplier.name}</p>
                          <p className="text-muted-foreground text-[10.5px]">
                            {supplier.contact ?? "—"} · {supplier.phone ?? "—"}{" "}
                            · {supplier.email ?? "—"}
                          </p>
                        </TableCell>
                        <TableCell className="px-3 text-xs">
                          {supplier._count?.items ?? 0}
                        </TableCell>
                        <TableCell className="px-3">
                          <StatusBadge
                            status={supplier.isActive ? "SAFE" : "DRAFT"}
                            label={supplier.isActive ? "Aktif" : "Nonaktif"}
                          />
                        </TableCell>
                        <TableCell className="px-3 text-right">
                          {isAdmin ? (
                            <Button
                              variant="ghost"
                              size="xs"
                              className="text-destructive hover:text-destructive h-8"
                              onClick={() =>
                                setConfirmTarget({
                                  kind: "supplier",
                                  id: supplier.id,
                                  label: supplier.name,
                                })
                              }
                            >
                              <Trash2 />
                              Hapus
                            </Button>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="damage" className="flex flex-col gap-3">
          <div className="bg-warning-surface border-warning-border flex items-start gap-2.5 rounded-lg border px-4 py-3">
            <AlertTriangle className="text-warning mt-0.5 size-4 shrink-0" />
            <p className="text-warning text-[11.5px] leading-5">
              Barang rusak berasal dari laporan turnover Leader yang sudah
              diverifikasi Admin. Setiap laporan dapat diunduh sebagai berita
              acara resmi.
            </p>
          </div>

          <div className="bg-card border-border rounded-xl border">
            {turnoversLoading ? (
              <TableSkeleton rows={4} columns={5} />
            ) : damagedRows.length === 0 ? (
              <EmptyState
                title="Tidak ada barang rusak"
                description="Laporan rusak akan muncul setelah turnover berisi barang rusak diverifikasi."
              />
            ) : (
              <>
                <div className="flex flex-col gap-2.5 p-2.5 md:hidden">
                  {damagedRows.map((row) => {
                    const damaged = row.items.filter(
                      (item) => item.damaged > 0,
                    );
                    return (
                      <div
                        key={row.id}
                        className="bg-card border-border rounded-lg border p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[12.5px] leading-snug font-semibold">
                              {row.deliveryNote.number}
                            </p>
                            <p className="text-muted-foreground text-[10.5px]">
                              PO {row.deliveryNote.request.poNo} ·{" "}
                              {formatDate(row.submittedAt)}
                            </p>
                          </div>
                          <span className="text-destructive-strong text-[11px] font-medium tabular-nums">
                            {damaged.reduce(
                              (sum, item) => sum + item.damaged,
                              0,
                            )}{" "}
                            rusak
                          </span>
                        </div>
                        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                          <div className="min-w-0">
                            <dt className="text-muted-foreground text-[10px]">
                              Pelanggan
                            </dt>
                            <dd
                              className="truncate"
                              title={
                                row.deliveryNote.request.customer?.company ??
                                row.deliveryNote.request.customer?.name ??
                                "—"
                              }
                            >
                              {row.deliveryNote.request.customer?.company ??
                                row.deliveryNote.request.customer?.name ??
                                "—"}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-muted-foreground text-[10px]">
                              Leader
                            </dt>
                            <dd
                              className="truncate"
                              title={row.submittedBy.name}
                            >
                              {row.submittedBy.name}
                            </dd>
                          </div>
                        </dl>
                        <div className="mt-2">
                          <p className="text-muted-foreground text-[10px]">
                            Item &amp; supplier
                          </p>
                          {damaged.map((item) => (
                            <p key={item.id} className="text-[11px]">
                              {item.item.name} ·{" "}
                              <span className="text-muted-foreground">
                                {item.item.supplier?.name ?? "Tanpa supplier"}
                              </span>
                            </p>
                          ))}
                        </div>
                        <div className="mt-3 border-t pt-2.5">
                          <Button
                            asChild
                            variant="outline"
                            size="xs"
                            className="h-8"
                          >
                            <a
                              href={`/api/turnovers/${row.id}/pdf`}
                              download={`BA-Rusak-${row.deliveryNote.number}.pdf`}
                            >
                              <Download />
                              PDF
                            </a>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/60">
                        <TableHead className="px-3">Surat Jalan</TableHead>
                        <TableHead className="hidden px-3 xl:table-cell">
                          Pelanggan
                        </TableHead>
                        <TableHead className="px-3">
                          Item &amp; Supplier
                        </TableHead>
                        <TableHead className="px-3 text-right">Rusak</TableHead>
                        <TableHead className="px-3 text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {damagedRows.map((row) => {
                        const damaged = row.items.filter(
                          (item) => item.damaged > 0,
                        );
                        return (
                          <TableRow key={row.id}>
                            <TableCell className="px-3 whitespace-normal">
                              <p className="text-xs font-medium">
                                {row.deliveryNote.number}
                              </p>
                              <p className="text-muted-foreground text-[10.5px]">
                                PO {row.deliveryNote.request.poNo} ·{" "}
                                {formatDate(row.submittedAt)}
                              </p>
                            </TableCell>
                            <TableCell className="hidden px-3 text-xs whitespace-normal xl:table-cell">
                              <p>
                                {row.deliveryNote.request.customer?.company ??
                                  row.deliveryNote.request.customer?.name ??
                                  "—"}
                              </p>
                              <p className="text-muted-foreground text-[10.5px]">
                                {row.submittedBy.name}
                              </p>
                            </TableCell>
                            <TableCell className="px-3 whitespace-normal">
                              {damaged.map((item) => (
                                <p key={item.id} className="text-[11px]">
                                  {item.item.name} ·{" "}
                                  <span className="text-muted-foreground">
                                    {item.item.supplier?.name ??
                                      "Tanpa supplier"}
                                  </span>
                                </p>
                              ))}
                            </TableCell>
                            <TableCell className="px-3 text-right text-xs font-medium tabular-nums">
                              {damaged.reduce(
                                (sum, item) => sum + item.damaged,
                                0,
                              )}
                            </TableCell>
                            <TableCell className="px-3 text-right">
                              <Button
                                asChild
                                variant="outline"
                                size="xs"
                                className="h-8"
                              >
                                <a
                                  href={`/api/turnovers/${row.id}/pdf`}
                                  download={`BA-Rusak-${row.deliveryNote.number}.pdf`}
                                >
                                  <Download />
                                  PDF
                                </a>
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
