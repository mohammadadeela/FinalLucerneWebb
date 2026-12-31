import { copyText } from "@/lib/copy-text";
import { useState } from "react";
import { format } from "date-fns";
import { useQuery, useMutation } from "@tanstack/react-query";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useLanguage, tx } from "@/i18n";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Plus, Trash2, Pencil, X, Check, Copy, ToggleLeft, ToggleRight, Search, ChevronDown, TicketPercent, Mail, Send, Loader2, Crown, Users, UserCheck, MessageSquare } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { RowsInSight } from "@/components/InSight";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { DiscountCode } from "@shared/schema";

type AdminUserMinimal = {
  id: number;
  email: string;
  fullName: string | null;
  phone: string | null;
  role: string;
  isBlocked: boolean | null;
  deliveredCount: number;
  orderCount: number;
};

export default function DiscountCodes() {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { toast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [codeFilter, setCodeFilter] = useState<"all" | "active" | "inactive" | "expired">("all");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [showCatPicker, setShowCatPicker] = useState(false);
  const [showSubCatPicker, setShowSubCatPicker] = useState(false);
  const [showCatExcludePicker, setShowCatExcludePicker] = useState(false);
  const [showSubCatExcludePicker, setShowSubCatExcludePicker] = useState(false);

  const [form, setForm] = useState({
    code: "",
    discountPercent: "",
    maxUses: "",
    maxUsesPerUser: "",
    expiresAt: "",
    isActive: true,
    categoryIds: [] as number[],
    subcategoryIds: [] as number[],
    categoryExcludeIds: [] as number[],
    subcategoryExcludeIds: [] as number[],
  });

  const { data: codes = [], isLoading } = useQuery<DiscountCode[]>({
    queryKey: ["/api/admin/discount-codes"],
  });
  const { data: categories = [] } = useQuery<any[]>({ queryKey: ["/api/categories"] });
  const { data: allSubcategories = [] } = useQuery<any[]>({ queryKey: ["/api/subcategories"] });

  const availableSubcategories = form.categoryIds.length > 0
    ? allSubcategories.filter((s: any) => form.categoryIds.includes(s.categoryId))
    : allSubcategories;

  const toggleCategory = (id: number) => {
    setForm(prev => {
      const has = prev.categoryIds.includes(id);
      const next = has ? prev.categoryIds.filter(x => x !== id) : [...prev.categoryIds, id];
      const nextSubs = prev.subcategoryIds.filter(sid => {
        const sub = allSubcategories.find((s: any) => s.id === sid);
        return sub && next.includes(sub.categoryId);
      });
      return { ...prev, categoryIds: next, subcategoryIds: nextSubs };
    });
  };

  const toggleSubcategory = (id: number) => {
    setForm(prev => {
      const has = prev.subcategoryIds.includes(id);
      return { ...prev, subcategoryIds: has ? prev.subcategoryIds.filter(x => x !== id) : [...prev.subcategoryIds, id] };
    });
  };

  const toggleCategoryExclude = (id: number) => {
    setForm(prev => {
      const has = prev.categoryExcludeIds.includes(id);
      return { ...prev, categoryExcludeIds: has ? prev.categoryExcludeIds.filter(x => x !== id) : [...prev.categoryExcludeIds, id] };
    });
  };

  const toggleSubcategoryExclude = (id: number) => {
    setForm(prev => {
      const has = prev.subcategoryExcludeIds.includes(id);
      return { ...prev, subcategoryExcludeIds: has ? prev.subcategoryExcludeIds.filter(x => x !== id) : [...prev.subcategoryExcludeIds, id] };
    });
  };

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest("POST", "/api/admin/discount-codes", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      resetForm();
      toast({ title: ar ? "تم إنشاء كود الخصم" : "Discount code created" });
    },
    onError: (err: any) => {
      toast({ title: err.message || (ar ? "فشل الإنشاء" : "Failed to create"), variant: "destructive" });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {
      const res = await apiRequest("PATCH", `/api/admin/discount-codes/${id}`, data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      resetForm();
      toast({ title: ar ? "تم تحديث كود الخصم" : "Discount code updated" });
    },
    onError: (err: any) => {
      toast({ title: err.message || (ar ? "فشل التحديث" : "Failed to update"), variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/admin/discount-codes/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      toast({ title: ar ? "تم حذف كود الخصم" : "Discount code deleted" });
    },
  });

  const [emailDialogCode, setEmailDialogCode] = useState<DiscountCode | null>(null);
  const [emailSelectedIds, setEmailSelectedIds] = useState<Set<number>>(new Set());
  const [emailUserSearch, setEmailUserSearch] = useState("");

  const { data: allUsers = [] } = useQuery<AdminUserMinimal[]>({
    queryKey: ["/api/admin/users"],
    enabled: !!emailDialogCode,
  });

  const eligibleUsers = allUsers
    .filter((u) => u.role !== "admin" && !u.isBlocked)
    .sort((a, b) => b.deliveredCount - a.deliveredCount);

  const filteredEmailUsers = eligibleUsers.filter((u) => {
    const q = emailUserSearch.toLowerCase();
    if (!q) return true;
    return (
      (u.fullName && u.fullName.toLowerCase().includes(q)) ||
      u.email.toLowerCase().includes(q)
    );
  });

  const emailAllSelected =
    filteredEmailUsers.length > 0 &&
    filteredEmailUsers.every((u) => emailSelectedIds.has(u.id));

  const toggleEmailUser = (id: number) => {
    setEmailSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleEmailSelectAll = () => {
    if (emailAllSelected) {
      setEmailSelectedIds(new Set());
    } else {
      setEmailSelectedIds(new Set(filteredEmailUsers.map((u) => u.id)));
    }
  };

  const openEmailDialog = (code: DiscountCode) => {
    setEmailDialogCode(code);
    setEmailSelectedIds(new Set());
    setEmailUserSearch("");
  };

  const closeEmailDialog = () => {
    setEmailDialogCode(null);
    setEmailSelectedIds(new Set());
    setEmailUserSearch("");
  };

  const sendEmailMutation = useMutation({
    mutationFn: async ({ discountCodeId, userIds }: { discountCodeId: number; userIds?: number[] }) => {
      const res = await apiRequest("POST", "/api/admin/send-discount-code-email", {
        discountCodeId,
        userIds: userIds && userIds.length > 0 ? userIds : undefined,
      });
      return res.json();
    },
    onSuccess: (data) => {
      closeEmailDialog();
      toast({
        title: ar
          ? `تم إرسال البريد إلى ${data.recipientCount} زبون ✓`
          : `Email sent to ${data.recipientCount} customer(s) ✓`,
      });
    },
    onError: (err: any) => {
      toast({ title: err.message || (ar ? "فشل إرسال البريد" : "Failed to send email"), variant: "destructive" });
    },
  });

  // ── WhatsApp dialog state ──────────────────────────────────────────────────
  const [waDialogCode, setWaDialogCode] = useState<DiscountCode | null>(null);
  const [waSelectedIds, setWaSelectedIds] = useState<Set<number>>(new Set());
  const [waUserSearch, setWaUserSearch] = useState("");

  const { data: allUsersForWa = [] } = useQuery<AdminUserMinimal[]>({
    queryKey: ["/api/admin/users"],
    enabled: !!waDialogCode,
  });

  const eligibleWaUsers = allUsersForWa
    .filter((u) => u.role !== "admin" && !u.isBlocked && !!u.phone)
    .sort((a, b) => b.deliveredCount - a.deliveredCount);

  const filteredWaUsers = eligibleWaUsers.filter((u) => {
    const q = waUserSearch.toLowerCase();
    if (!q) return true;
    return (
      (u.fullName && u.fullName.toLowerCase().includes(q)) ||
      u.phone?.includes(q) ||
      u.email.toLowerCase().includes(q)
    );
  });

  const waAllSelected = filteredWaUsers.length > 0 && filteredWaUsers.every((u) => waSelectedIds.has(u.id));

  const toggleWaUser = (id: number) => {
    setWaSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleWaSelectAll = () => {
    if (waAllSelected) setWaSelectedIds(new Set());
    else setWaSelectedIds(new Set(filteredWaUsers.map((u) => u.id)));
  };

  const openWaDialog = (code: DiscountCode) => {
    setWaDialogCode(code);
    setWaSelectedIds(new Set());
    setWaUserSearch("");
  };

  const closeWaDialog = () => {
    setWaDialogCode(null);
    setWaSelectedIds(new Set());
    setWaUserSearch("");
  };

  const sendWAMutation = useMutation({
    mutationFn: async ({ discountCodeId, userIds }: { discountCodeId: number; userIds?: number[] }) => {
      const res = await apiRequest("POST", "/api/admin/send-discount-code-whatsapp", {
        discountCodeId,
        userIds: userIds && userIds.length > 0 ? userIds : undefined,
      });
      return res.json();
    },
    onSuccess: (data) => {
      closeWaDialog();
      toast({
        title: ar
          ? `تم إرسال واتساب إلى ${data.recipientCount} زبون ✓`
          : `WhatsApp sent to ${data.recipientCount} customer(s) ✓`,
      });
    },
    onError: (err: any) => {
      toast({ title: err.message || (ar ? "فشل إرسال واتساب" : "Failed to send WhatsApp"), variant: "destructive" });
    },
  });

  const [bulkLoading, setBulkLoading] = useState(false);

  // What is about to be deleted, once she says yes: one code, or the ticked ones.
  const [askDelete, setAskDelete] = useState<DiscountCode[] | null>(null);

  const handleBulkDelete = async (ids: number[]) => {
    if (ids.length === 0) return;
    setBulkLoading(true);
    try {
      for (const id of ids) {
        await apiRequest("DELETE", `/api/admin/discount-codes/${id}`);
      }
      toast({ title: ar ? `تم حذف ${ids.length} كود` : `Deleted ${ids.length} code(s)` });
      setSelectedIds(new Set());
    } catch {
      toast({ title: ar ? "فشل الحذف" : "Delete failed", description: ar ? "يرجى المحاولة مرة أخرى." : "Please try again.", variant: "destructive" });
    }
    queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
    setBulkLoading(false);
  };

  const handleBulkToggle = async (activate: boolean) => {
    if (selectedIds.size === 0) return;
    setBulkLoading(true);
    try {
      for (const id of selectedIds) {
        await apiRequest("PATCH", `/api/admin/discount-codes/${id}`, { isActive: activate });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      toast({
        title: activate
          ? (ar ? `تم تفعيل ${selectedIds.size} كود` : `Activated ${selectedIds.size} code(s)`)
          : (ar ? `تم تعطيل ${selectedIds.size} كود` : `Deactivated ${selectedIds.size} code(s)`),
      });
      setSelectedIds(new Set());
    } catch {
      toast({ title: ar ? "فشلت العملية" : "Operation failed", variant: "destructive" });
    }
    setBulkLoading(false);
  };

  const toggleSelect = (id: number) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredCodes.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredCodes.map(d => d.id)));
    }
  };

  const resetForm = () => {
    setForm({
      code: "",
      discountPercent: "",
      maxUses: "",
      maxUsesPerUser: "",
      expiresAt: "",
      isActive: true,
      categoryIds: [],
      subcategoryIds: [],
      categoryExcludeIds: [],
      subcategoryExcludeIds: [],
    });
    setShowForm(false);
    setEditingId(null);
    setShowCatPicker(false);
    setShowSubCatPicker(false);
    setShowCatExcludePicker(false);
    setShowSubCatExcludePicker(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const data = {
      code: form.code.toUpperCase().trim(),
      discountPercent: Number(form.discountPercent),
      maxUses: form.maxUses ? Number(form.maxUses) : null,
      maxUsesPerUser: form.maxUsesPerUser ? Number(form.maxUsesPerUser) : null,
      expiresAt: form.expiresAt || null,
      isActive: form.isActive,
      categoryIds: form.categoryIds.length > 0 ? form.categoryIds : [],
      subcategoryIds: form.subcategoryIds.length > 0 ? form.subcategoryIds : [],
      categoryExcludeIds: form.categoryExcludeIds.length > 0 ? form.categoryExcludeIds : [],
      subcategoryExcludeIds: form.subcategoryExcludeIds.length > 0 ? form.subcategoryExcludeIds : [],
    };
    if (!data.code || !data.discountPercent || data.discountPercent < 1 || data.discountPercent > 100) {
      toast({ title: ar ? "يرجى إدخال بيانات صحيحة" : "Please enter valid data", variant: "destructive" });
      return;
    }
    if (editingId) {
      updateMutation.mutate({ id: editingId, data });
    } else {
      createMutation.mutate(data);
    }
  };

  const startEdit = (code: DiscountCode) => {
    setForm({
      code: code.code,
      discountPercent: code.discountPercent.toString(),
      maxUses: code.maxUses?.toString() || "",
      maxUsesPerUser: (code as any).maxUsesPerUser?.toString() || "",
      expiresAt: code.expiresAt ? new Date(code.expiresAt).toISOString().slice(0, 16) : "",
      isActive: code.isActive ?? true,
      categoryIds: (code as any).categoryIds || [],
      subcategoryIds: (code as any).subcategoryIds || [],
      categoryExcludeIds: (code as any).categoryExcludeIds || [],
      subcategoryExcludeIds: (code as any).subcategoryExcludeIds || [],
    });
    setEditingId(code.id);
    setShowForm(true);
    setShowCatPicker(false);
    setShowSubCatPicker(false);
    setShowCatExcludePicker(false);
    setShowSubCatExcludePicker(false);
  };

  const copyCode = (code: string) => {
    void copyText(code);
    toast({ title: ar ? "تم نسخ الكود" : "Code copied" });
  };

  const isExpired = (d: DiscountCode) => d.expiresAt && new Date(d.expiresAt) < new Date();
  const isMaxedOut = (d: DiscountCode) => d.maxUses && d.usedCount !== null && d.usedCount >= d.maxUses;

  const getCodeStatus = (d: DiscountCode) => {
    if (isExpired(d)) return "expired";
    if (isMaxedOut(d)) return "inactive";
    if (!d.isActive) return "inactive";
    return "active";
  };

  const activeCodes = codes.filter(d => getCodeStatus(d) === "active");
  const inactiveCodes = codes.filter(d => getCodeStatus(d) === "inactive");
  const expiredCodes = codes.filter(d => getCodeStatus(d) === "expired");

  const filteredCodes = codes.filter(d => {
    if (codeFilter !== "all" && getCodeStatus(d) !== codeFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return d.code.toLowerCase().includes(q) || String(d.discountPercent).includes(q);
    }
    return true;
  });

  const allSelected = filteredCodes.length > 0 && selectedIds.size === filteredCodes.length;

  const getCatLabel = (d: any) => {
    const catIds: number[] = d.categoryIds || [];
    const subIds: number[] = d.subcategoryIds || [];
    const catExcludeIds: number[] = d.categoryExcludeIds || [];
    const subExcludeIds: number[] = d.subcategoryExcludeIds || [];
    if (catIds.length === 0 && subIds.length === 0 && catExcludeIds.length === 0 && subExcludeIds.length === 0) return null;
    const catNames = catIds.map((id: number) => categories.find((c: any) => c.id === id)?.[ar ? "nameAr" : "name"] || `#${id}`);
    const subNames = subIds.map((id: number) => allSubcategories.find((s: any) => s.id === id)?.[ar ? "nameAr" : "name"] || `#${id}`);
    const excludedCatNames = catExcludeIds.map((id: number) => `− ${categories.find((c: any) => c.id === id)?.[ar ? "nameAr" : "name"] || `#${id}`}`);
    const excludedSubNames = subExcludeIds.map((id: number) => `− ${allSubcategories.find((s: any) => s.id === id)?.[ar ? "nameAr" : "name"] || `#${id}`}`);
    return [...catNames, ...subNames, ...excludedCatNames, ...excludedSubNames];
  };

  return (
    <AdminLayout>
      <AdminPageHeader
        title={ar ? "أكواد الخصم" : "Discount Codes"}
        description={ar ? "إدارة أكواد الخصم وحالتها" : "Create and manage promotional discount codes"}
        icon={TicketPercent}
        iconGradient="from-pink-500 to-rose-600"
        testId="text-discount-codes-title"
        actions={!showForm ? (
          <Button onClick={() => { resetForm(); setShowForm(true); }} data-testid="button-add-discount">
            <Plus className="w-4 h-4 me-1" /> {ar ? "إضافة كود" : "Add Code"}
          </Button>
        ) : undefined}
      />

      {codes.length > 0 && (
        <div className="relative mb-4">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={ar ? "ابحث عن كود..." : "Search codes..."}
            className="h-11 rounded-xl ps-9 sm:h-10 sm:max-w-xs"
            enterKeyHint="search"
            autoComplete="off"
            data-testid="input-search-codes"
          />
        </div>
      )}

      {codes.length > 0 && (
        <div className="flex items-center gap-2 mb-6 flex-wrap">
          <button data-testid="filter-all-codes" onClick={() => { setCodeFilter("all"); setSelectedIds(new Set()); }} className={`text-xs px-3 py-1.5 rounded-full transition-colors cursor-pointer ${codeFilter === "all" ? "bg-foreground text-background font-semibold" : "text-muted-foreground bg-muted/50 hover:bg-muted"}`}>
            {ar ? "الكل" : "All"} ({codes.length})
          </button>
          <button data-testid="filter-active-codes" onClick={() => { setCodeFilter("active"); setSelectedIds(new Set()); }} className={`text-xs px-3 py-1.5 rounded-full transition-colors cursor-pointer ${codeFilter === "active" ? "bg-green-700 text-white font-semibold" : "text-green-700 bg-green-50 hover:bg-green-100"}`}>
            {ar ? "مفعّل" : "Active"} ({activeCodes.length})
          </button>
          <button data-testid="filter-inactive-codes" onClick={() => { setCodeFilter("inactive"); setSelectedIds(new Set()); }} className={`text-xs px-3 py-1.5 rounded-full transition-colors cursor-pointer ${codeFilter === "inactive" ? "bg-red-700 text-white font-semibold" : "text-red-700 bg-red-50 hover:bg-red-100"}`}>
            {ar ? "معطّل" : "Inactive"} ({inactiveCodes.length})
          </button>
          {expiredCodes.length > 0 && (
            <button data-testid="filter-expired-codes" onClick={() => { setCodeFilter("expired"); setSelectedIds(new Set()); }} className={`text-xs px-3 py-1.5 rounded-full transition-colors cursor-pointer ${codeFilter === "expired" ? "bg-orange-700 text-white font-semibold" : "text-orange-700 bg-orange-50 hover:bg-orange-100"}`}>
              {ar ? "منتهي" : "Expired"} ({expiredCodes.length})
            </button>
          )}
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-950/30" data-testid="bulk-actions-bar">
          <span className="text-sm font-medium">{ar ? `تم تحديد ${selectedIds.size} كود` : `${selectedIds.size} selected`}</span>
          <div className="flex flex-wrap items-center gap-2 sm:ms-auto">
            <Button size="sm" variant="outline" className="rounded-none text-green-700 border-green-300 hover:bg-green-50 dark:hover:bg-green-950/30 h-8 text-xs" onClick={() => handleBulkToggle(true)} disabled={bulkLoading} data-testid="button-bulk-activate">
              <ToggleRight className="w-3.5 h-3.5 me-1" />{ar ? "تفعيل" : "Activate"}
            </Button>
            <Button size="sm" variant="outline" className="rounded-none text-orange-700 border-orange-300 hover:bg-orange-50 dark:hover:bg-orange-950/30 h-8 text-xs" onClick={() => handleBulkToggle(false)} disabled={bulkLoading} data-testid="button-bulk-deactivate">
              <ToggleLeft className="w-3.5 h-3.5 me-1" />{ar ? "تعطيل" : "Deactivate"}
            </Button>
            <Button size="sm" variant="destructive" className="dark-red-zone rounded-none h-8 text-xs" onClick={() => setAskDelete(codes.filter((c) => selectedIds.has(c.id)))} disabled={bulkLoading} data-testid="button-bulk-delete-codes">
              <Trash2 className="w-3.5 h-3.5 me-1" />{ar ? "حذف المحدد" : "Delete Selected"}
            </Button>
          </div>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="border border-border rounded-xl p-4 mb-8 space-y-5 bg-card shadow-sm sm:p-6" data-testid="form-discount-code">
          <div className="flex items-center justify-between mb-1 pb-3 border-b border-border">
            <h2 className="font-semibold text-lg flex items-center gap-2">
              <span className="w-7 h-7 rounded-md bg-gradient-to-br from-pink-500 to-rose-600 text-white flex items-center justify-center text-xs font-bold">%</span>
              {editingId ? (ar ? "تعديل كود الخصم" : "Edit Discount Code") : (ar ? "كود خصم جديد" : "New Discount Code")}
            </h2>
            <Button type="button" variant="ghost" size="icon" onClick={resetForm} data-testid="button-cancel-discount"><X className="w-4 h-4" /></Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">{ar ? "الكود" : "Code"}</Label>
              <Input value={form.code} onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder={ar ? "مثال: SUMMER20" : "e.g. SUMMER20"} className="h-10 uppercase tracking-wider font-mono" required data-testid="input-discount-code" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">{ar ? "نسبة الخصم (%)" : "Discount Percent (%)"}</Label>
              <Input type="number" min={1} max={100} value={form.discountPercent} onChange={e => setForm({ ...form, discountPercent: e.target.value })} placeholder="20" className="h-10" required data-testid="input-discount-percent" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">{ar ? "الحد الأقصى للاستخدام (اختياري)" : "Max Uses (optional)"}</Label>
              <Input type="number" min={1} value={form.maxUses} onChange={e => setForm({ ...form, maxUses: e.target.value })} placeholder={ar ? "اتركه فارغاً لاستخدام غير محدود" : "Leave empty for unlimited"} className="h-10" data-testid="input-discount-max-uses" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">{ar ? "الحد الأقصى للاستخدام لكل زبون (اختياري)" : "Max Uses Per Customer (optional)"}</Label>
              <Input type="number" min={1} value={form.maxUsesPerUser} onChange={e => setForm({ ...form, maxUsesPerUser: e.target.value })} placeholder={ar ? "مثال: 1 لجعله لمرة واحدة لكل زبون" : "e.g. 1 to make it one-time per customer"} className="h-10" data-testid="input-discount-max-uses-per-user" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">{ar ? "تاريخ ووقت الانتهاء (اختياري)" : "Expiry Date & Time (optional)"}</Label>
              <Input type="datetime-local" value={form.expiresAt} onChange={e => setForm({ ...form, expiresAt: e.target.value })} className="h-10" data-testid="input-discount-expires" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>{ar ? "تقييد الأقسام (اختياري، يمكن اختيار أكثر من قسم)" : "Category Restriction (optional, select multiple)"}</Label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setShowCatPicker(p => !p); setShowSubCatPicker(false); }}
                  className="w-full border border-input bg-background px-3 py-2 text-sm rounded-none flex items-center justify-between"
                  data-testid="button-toggle-cat-picker"
                >
                  <span className="truncate">
                    {form.categoryIds.length === 0
                      ? (ar ? "كل الأقسام" : "All categories")
                      : form.categoryIds.map(id => categories.find((c: any) => c.id === id)?.[ar ? "nameAr" : "name"] || `#${id}`).join(tx("، ", ", "))}
                  </span>
                  <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-transform ${showCatPicker ? "rotate-180" : ""}`} />
                </button>
                {showCatPicker && (
                  <div className="absolute z-50 top-full start-0 end-0 border border-input bg-background shadow-md max-h-52 overflow-y-auto">
                    <label className="flex items-center gap-2 px-3 py-2 hover:bg-muted cursor-pointer border-b border-border text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={form.categoryIds.length === 0}
                        onChange={() => setForm(prev => ({ ...prev, categoryIds: [], subcategoryIds: [] }))}
                        className="w-3.5 h-3.5"
                      />
                      {ar ? "كل الأقسام (بدون تقييد)" : "All categories (no restriction)"}
                    </label>
                    {categories.map((c: any) => (
                      <label key={c.id} className="flex items-center gap-2 px-3 py-2 hover:bg-muted cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.categoryIds.includes(c.id)}
                          onChange={() => toggleCategory(c.id)}
                          className="w-3.5 h-3.5"
                        />
                        <span className="text-sm">{ar ? c.nameAr || c.name : c.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label>{ar ? "تقييد الفئات الفرعية (اختياري، يمكن اختيار أكثر من فئة)" : "Subcategory Restriction (optional, select multiple)"}</Label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setShowSubCatPicker(p => !p); setShowCatPicker(false); }}
                  className="w-full border border-input bg-background px-3 py-2 text-sm rounded-none flex items-center justify-between"
                  data-testid="button-toggle-subcat-picker"
                >
                  <span className="truncate">
                    {form.subcategoryIds.length === 0
                      ? (ar ? "كل الفئات الفرعية" : "All subcategories")
                      : form.subcategoryIds.map(id => allSubcategories.find((s: any) => s.id === id)?.[ar ? "nameAr" : "name"] || `#${id}`).join(tx("، ", ", "))}
                  </span>
                  <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-transform ${showSubCatPicker ? "rotate-180" : ""}`} />
                </button>
                {showSubCatPicker && (
                  <div className="absolute z-50 top-full start-0 end-0 border border-input bg-background shadow-md max-h-52 overflow-y-auto">
                    <label className="flex items-center gap-2 px-3 py-2 hover:bg-muted cursor-pointer border-b border-border text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={form.subcategoryIds.length === 0}
                        onChange={() => setForm(prev => ({ ...prev, subcategoryIds: [] }))}
                        className="w-3.5 h-3.5"
                      />
                      {ar ? "كل الفئات الفرعية (بدون تقييد)" : "All subcategories (no restriction)"}
                    </label>
                    {availableSubcategories.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-muted-foreground">{ar ? "لا توجد فئات فرعية" : "No subcategories"}</p>
                    ) : availableSubcategories.map((s: any) => (
                      <label key={s.id} className="flex items-center gap-2 px-3 py-2 hover:bg-muted cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.subcategoryIds.includes(s.id)}
                          onChange={() => toggleSubcategory(s.id)}
                          className="w-3.5 h-3.5"
                        />
                        <span className="text-sm">{ar ? s.nameAr || s.name : s.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>{ar ? "استثناء الأقسام (اختياري)" : "Exclude Categories (optional)"}</Label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setShowCatExcludePicker(p => !p); setShowCatPicker(false); setShowSubCatPicker(false); setShowSubCatExcludePicker(false); }}
                  className="w-full border border-input bg-background px-3 py-2 text-sm rounded-none flex items-center justify-between"
                  data-testid="button-toggle-cat-exclude-picker"
                >
                  <span className="truncate">
                    {form.categoryExcludeIds.length === 0
                      ? (ar ? "كل الأقسام مشمولة" : "All categories included")
                      : form.categoryExcludeIds.map(id => categories.find((c: any) => c.id === id)?.[ar ? "nameAr" : "name"] || `#${id}`).join(tx("، ", ", "))}
                  </span>
                  <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-transform ${showCatExcludePicker ? "rotate-180" : ""}`} />
                </button>
                {showCatExcludePicker && (
                  <div className="absolute z-50 top-full start-0 end-0 border border-input bg-background shadow-md max-h-52 overflow-y-auto">
                    <label className="flex items-center gap-2 px-3 py-2 hover:bg-muted cursor-pointer border-b border-border text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={form.categoryExcludeIds.length === 0}
                        onChange={() => setForm(prev => ({ ...prev, categoryExcludeIds: [] }))}
                        className="w-3.5 h-3.5"
                      />
                      {ar ? "كل الأقسام مشمولة" : "Include all categories"}
                    </label>
                    {categories.map((c: any) => (
                      <label key={c.id} className="flex items-center gap-2 px-3 py-2 hover:bg-muted cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.categoryExcludeIds.includes(c.id)}
                          onChange={() => toggleCategoryExclude(c.id)}
                          className="w-3.5 h-3.5"
                        />
                        <span className="text-sm">{ar ? c.nameAr || c.name : c.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label>{ar ? "استثناء الفئات الفرعية (اختياري)" : "Exclude Subcategories (optional)"}</Label>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setShowSubCatExcludePicker(p => !p); setShowCatPicker(false); setShowSubCatPicker(false); setShowCatExcludePicker(false); }}
                  className="w-full border border-input bg-background px-3 py-2 text-sm rounded-none flex items-center justify-between"
                  data-testid="button-toggle-subcat-exclude-picker"
                >
                  <span className="truncate">
                    {form.subcategoryExcludeIds.length === 0
                      ? (ar ? "كل الفئات الفرعية مشمولة" : "All subcategories included")
                      : form.subcategoryExcludeIds.map(id => allSubcategories.find((s: any) => s.id === id)?.[ar ? "nameAr" : "name"] || `#${id}`).join(tx("، ", ", "))}
                  </span>
                  <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-transform ${showSubCatExcludePicker ? "rotate-180" : ""}`} />
                </button>
                {showSubCatExcludePicker && (
                  <div className="absolute z-50 top-full start-0 end-0 border border-input bg-background shadow-md max-h-52 overflow-y-auto">
                    <label className="flex items-center gap-2 px-3 py-2 hover:bg-muted cursor-pointer border-b border-border text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={form.subcategoryExcludeIds.length === 0}
                        onChange={() => setForm(prev => ({ ...prev, subcategoryExcludeIds: [] }))}
                        className="w-3.5 h-3.5"
                      />
                      {ar ? "كل الفئات الفرعية مشمولة" : "Include all subcategories"}
                    </label>
                    {allSubcategories.length === 0 ? (
                      <p className="px-3 py-2 text-xs text-muted-foreground">{ar ? "لا توجد فئات فرعية" : "No subcategories"}</p>
                    ) : allSubcategories.map((s: any) => (
                      <label key={s.id} className="flex items-center gap-2 px-3 py-2 hover:bg-muted cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.subcategoryExcludeIds.includes(s.id)}
                          onChange={() => toggleSubcategoryExclude(s.id)}
                          className="w-3.5 h-3.5"
                        />
                        <span className="text-sm">{ar ? s.nameAr || s.name : s.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {(form.categoryIds.length > 0 || form.subcategoryIds.length > 0 || form.categoryExcludeIds.length > 0 || form.subcategoryExcludeIds.length > 0) && (
            <p className="text-xs text-muted-foreground">
              {ar
                ? "سيُطبَّق الخصم على المنتجات المطابقة للتقييد، مع استثناء الأقسام والفئات الفرعية المحددة."
                : "Discount applies to matching restrictions, excluding the selected categories and subcategories."}
            </p>
          )}

          <div className="flex items-center gap-3">
            <input id="discount-active" type="checkbox" checked={form.isActive} onChange={e => setForm({ ...form, isActive: e.target.checked })} className="w-4 h-4" data-testid="checkbox-discount-active" />
            <Label htmlFor="discount-active" className="cursor-pointer">{ar ? "مفعّل" : "Active"}</Label>
          </div>
          <Button type="submit" disabled={createMutation.isPending || updateMutation.isPending} data-testid="button-save-discount">
            <Check className="w-4 h-4 me-1" /> {editingId ? (ar ? "تحديث" : "Update") : (ar ? "إنشاء" : "Create")}
          </Button>
        </form>
      )}

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 rounded-full border-2 border-foreground/20 border-t-foreground animate-spin" />
        </div>
      ) : codes.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground" data-testid="text-no-discount-codes">
          {ar ? "لا توجد أكواد خصم بعد" : "No discount codes yet"}
        </div>
      ) : (
        /* On a phone each code is a card: the code and its percent, how it stands, then its buttons. */
        <div className="md:overflow-x-auto">
          <table className="w-full text-sm max-md:block" data-testid="table-discount-codes">
            <thead className="max-md:block">
              <tr className="border-b border-border text-muted-foreground max-md:block max-md:border-0 max-md:[&>th:not(:first-child)]:hidden">
                <th className="py-3 px-2 w-10 max-md:block max-md:w-full max-md:px-0 max-md:text-start">
                  <label className="inline-flex cursor-pointer items-center gap-3">
                    <input type="checkbox" aria-label={ar ? "اختيار الكل" : "Select all"} checked={allSelected} onChange={toggleSelectAll} className="h-5 w-5 cursor-pointer md:h-4 md:w-4" data-testid="checkbox-select-all-codes" />
                    <span className="font-medium md:hidden">{ar ? "تحديد الكل" : "Select all"}</span>
                  </label>
                </th>
                <th className="text-start py-3 px-2 font-medium">{ar ? "الكود" : "Code"}</th>
                <th className="text-start py-3 px-2 font-medium">{ar ? "الخصم" : "Discount"}</th>
                <th className="text-start py-3 px-2 font-medium">{ar ? "التقييد" : "Restriction"}</th>
                <th className="text-start py-3 px-2 font-medium">{ar ? "الاستخدام" : "Uses"}</th>
                <th className="text-start py-3 px-2 font-medium">{ar ? "الانتهاء" : "Expires"}</th>
                <th className="text-start py-3 px-2 font-medium">{ar ? "الحالة" : "Status"}</th>
                <th className="text-start py-3 px-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="max-md:block max-md:space-y-3">
              {filteredCodes.length === 0 && (
                <tr className="max-md:block">
                  <td colSpan={8} className="max-md:block text-center py-8 text-muted-foreground text-sm">
                    {ar ? "لا توجد أكواد تطابق الفلتر" : "No codes match this filter"}
                  </td>
                </tr>
              )}
              {filteredCodes.map((d) => {
                const expired = isExpired(d);
                const maxed = isMaxedOut(d);
                const active = d.isActive && !expired && !maxed;
                const isSelected = selectedIds.has(d.id);
                const restrictions = getCatLabel(d);
                return (
                  <tr key={d.id} className={`border-b border-border/50 hover:bg-muted/50 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-3 max-md:rounded-2xl max-md:border max-md:bg-card max-md:p-4 max-md:[&>td]:p-0 ${isSelected ? "bg-muted/30" : ""}`} data-testid={`row-discount-${d.id}`}>
                    <td className="py-3 px-2">
                      <input type="checkbox" aria-label={ar ? `اختيار ${d.code}` : `Select ${d.code}`} checked={isSelected} onChange={() => toggleSelect(d.id)} className="block h-5 w-5 cursor-pointer md:h-4 md:w-4" data-testid={`checkbox-select-code-${d.id}`} />
                    </td>
                    <td className="py-3 px-2 max-md:min-w-0 max-md:flex-1 max-md:basis-[calc(100%-6.25rem)]">
                      <div className="flex items-center gap-2">
                        <code className="min-w-0 truncate rounded bg-muted px-2 py-0.5 font-mono text-sm font-bold tracking-widest md:text-xs">{d.code}</code>
                        <button onClick={() => copyCode(d.code)} aria-label={ar ? "نسخ الكود" : "Copy code"} className="-m-2.5 shrink-0 p-2.5 text-muted-foreground hover:text-foreground" data-testid={`button-copy-${d.id}`}>
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-2 font-semibold max-md:text-xl max-md:font-bold"><span className="ltr-num">{d.discountPercent}%</span></td>
                    <td className="py-3 px-2 text-xs max-w-[180px] max-md:order-3 max-md:max-w-none">
                      {restrictions && restrictions.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {restrictions.map((name, i) => (
                            <span key={i} className="bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400 px-2 py-0.5 rounded-full whitespace-nowrap">
                              {name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground"><span className="md:hidden">{ar ? "كل الأقسام" : "All categories"}</span><span className="max-md:hidden">{ar ? "الكل" : "All"}</span></span>
                      )}
                    </td>
                    <td className="py-3 px-2 max-md:order-2 max-md:flex max-md:items-baseline max-md:gap-1.5 max-md:text-xs">
                      <span className="text-muted-foreground md:hidden">{ar ? "الاستخدام" : "Used"}</span>
                      <span className="ltr-num">{d.maxUses ? `${d.usedCount || 0} / ${d.maxUses}` : `${d.usedCount || 0} / ∞`}</span>
                      {(d as any).maxUsesPerUser ? (
                        <div className="text-[10px] text-muted-foreground whitespace-nowrap">
                          {ar
                            ? `${(d as any).maxUsesPerUser} لكل زبون`
                            : `${(d as any).maxUsesPerUser} per customer`}
                        </div>
                      ) : null}
                    </td>
                    <td className={`py-3 px-2 text-xs max-md:order-4 ${d.expiresAt ? "" : "max-md:hidden"}`}>
                      <span className="me-1.5 text-muted-foreground md:hidden">{ar ? "الانتهاء" : "Expires"}</span>
                      {d.expiresAt ? (
                        <span className={expired ? "text-red-500" : ""}>
                          {format(new Date(d.expiresAt), "yyyy-MM-dd · h:mm aa")}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="py-3 px-2 max-md:order-1">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${active ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" : expired ? "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400" : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"}`}>
                        {active ? (ar ? "مفعّل" : "Active") : expired ? (ar ? "منتهي" : "Expired") : (ar ? "معطّل" : "Inactive")}
                      </span>
                    </td>
                    <td className="py-3 px-2 max-md:order-5 max-md:basis-full">
                      <div className="flex items-center gap-1 max-md:justify-around max-md:rounded-xl max-md:bg-muted/50 max-md:[&>button]:flex max-md:[&>button]:h-11 max-md:[&>button]:w-14 max-md:[&>button]:items-center max-md:[&>button]:justify-center">
                        <button onClick={() => startEdit(d)} aria-label={ar ? "تعديل" : "Edit"} title={ar ? "تعديل" : "Edit"} className="p-1.5 hover:bg-muted rounded" data-testid={`button-edit-${d.id}`}><Pencil className="w-3.5 h-3.5" /></button>
                        <button onClick={() => setAskDelete([d])} aria-label={ar ? "حذف" : "Delete"} title={ar ? "حذف" : "Delete"} className="p-1.5 hover:bg-muted rounded text-destructive" data-testid={`button-delete-${d.id}`}><Trash2 className="w-3.5 h-3.5" /></button>
                        <button
                          onClick={() => openEmailDialog(d)}
                          className="p-1.5 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded text-blue-600 dark:text-blue-400"
                          title={ar ? "إرسال بريد إلكتروني للزبائن" : "Email this code to customers"}
                          data-testid={`button-email-${d.id}`}
                        >
                          <Mail className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openWaDialog(d)}
                          className="p-1.5 hover:bg-green-50 dark:hover:bg-green-950/40 rounded text-green-600 dark:text-green-400"
                          title={ar ? "إرسال كود عبر واتساب" : "Send code via WhatsApp"}
                          data-testid={`button-whatsapp-${d.id}`}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {/* Email User Picker Dialog */}
      <Dialog open={!!emailDialogCode} onOpenChange={(o) => !o && closeEmailDialog()}>
        <DialogContent className="w-[calc(100%-1rem)] sm:max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-blue-600" />
              {ar ? "إرسال كود الخصم" : "Send Discount Code"}
              {emailDialogCode && (
                <code className="bg-muted px-2 py-0.5 text-xs font-mono font-bold tracking-widest ms-1">
                  {emailDialogCode.code}
                </code>
              )}
            </DialogTitle>
          </DialogHeader>

          <div className="shrink-0 pb-3 border-b border-border space-y-3">
            <p className="text-xs text-muted-foreground">
              {ar
                ? "اختر الزبائن الذين تريد إرسال الكود إليهم. أفضل الزبائن في الأعلى."
                : "Choose which customers to send this code to. Best customers appear first."}
            </p>
            <div className="relative">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <input
                type="text"
                value={emailUserSearch}
                onChange={(e) => setEmailUserSearch(e.target.value)}
                placeholder={ar ? "ابحث عن زبون..." : "Search customers..."}
                className="w-full border border-border bg-background ps-9 pe-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                enterKeyHint="search"
                autoComplete="off"
                data-testid="input-email-user-search"
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={emailAllSelected}
                  onChange={toggleEmailSelectAll}
                  className="w-3.5 h-3.5"
                  data-testid="checkbox-email-select-all"
                />
                <span className="text-muted-foreground">
                  {ar ? "تحديد الكل" : "Select all"} ({filteredEmailUsers.length})
                </span>
              </label>
              <span className="text-muted-foreground">
                {emailSelectedIds.size > 0
                  ? (ar ? `${emailSelectedIds.size} محدد` : `${emailSelectedIds.size} selected`)
                  : (ar ? "سيتم الإرسال للكل" : "Will send to all")}
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto min-h-0 py-1">
            {eligibleUsers.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground text-sm">
                {ar ? "لا يوجد زبائن" : "No customers found"}
              </div>
            ) : filteredEmailUsers.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground text-sm">
                {ar ? "لا توجد نتائج" : "No results"}
              </div>
            ) : (
              <RowsInSight rows={filteredEmailUsers} keyOf={(u) => u.id} guess={61}>
              {(u) => {
                const isBest = u.deliveredCount >= 2;
                const initials = u.fullName
                  ? u.fullName.trim().split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()
                  : u.email[0].toUpperCase();
                return (
                  <label
                    key={u.id}
                    className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer border-b border-border/40 last:border-0 hover:bg-muted/50 transition-colors ${
                      emailSelectedIds.has(u.id) ? "bg-primary/5" : isBest ? "bg-yellow-50/30 dark:bg-yellow-950/10" : ""
                    }`}
                    data-testid={`label-email-user-${u.id}`}
                  >
                    <input
                      type="checkbox"
                      checked={emailSelectedIds.has(u.id)}
                      onChange={() => toggleEmailUser(u.id)}
                      className="w-4 h-4 flex-shrink-0"
                      data-testid={`checkbox-email-user-${u.id}`}
                    />
                    <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
                      {initials}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-sm truncate">{u.fullName || u.email}</span>
                        {isBest && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-yellow-700 bg-yellow-100 dark:bg-yellow-900/30 dark:text-yellow-400 px-1.5 py-0.5 rounded-full flex-shrink-0">
                            <Crown className="w-2.5 h-2.5" />
                            {ar ? "مميز" : "VIP"}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{u.email}</p>
                    </div>
                    <div className="text-right flex-shrink-0 text-xs">
                      <div className="text-green-700 font-semibold">
                        {u.deliveredCount} {ar ? "تسليم" : "delivered"}
                      </div>
                      <div className="text-muted-foreground">
                        {u.orderCount} {ar ? "طلب" : "orders"}
                      </div>
                    </div>
                  </label>
                );
              }}
              </RowsInSight>
            )}
          </div>

          <div className="shrink-0 pt-3 border-t border-border flex items-center justify-between gap-3">
            <Button
              variant="outline"
              onClick={closeEmailDialog}
              disabled={sendEmailMutation.isPending}
              data-testid="button-cancel-email-dialog"
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() =>
                sendEmailMutation.mutate({
                  discountCodeId: emailDialogCode!.id,
                  userIds: emailSelectedIds.size > 0 ? Array.from(emailSelectedIds) : undefined,
                })
              }
              disabled={sendEmailMutation.isPending || !emailDialogCode}
              className="gap-2"
              data-testid="button-send-email-dialog"
            >
              {sendEmailMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {emailSelectedIds.size > 0
                ? (ar ? `إرسال إلى ${emailSelectedIds.size} زبون` : `Send to ${emailSelectedIds.size} customer(s)`)
                : (ar ? `إرسال للكل (${eligibleUsers.length})` : `Send to all (${eligibleUsers.length})`)}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {/* WhatsApp User Picker Dialog */}
      <Dialog open={!!waDialogCode} onOpenChange={(o) => !o && closeWaDialog()}>
        <DialogContent className="w-[calc(100%-1rem)] sm:max-w-lg max-h-[85vh] flex flex-col overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-green-600" />
              {ar ? "إرسال عبر واتساب" : "Send via WhatsApp"}
              {waDialogCode && (
                <code className="bg-muted px-2 py-0.5 text-xs font-mono font-bold tracking-widest ms-1">
                  {waDialogCode.code}
                </code>
              )}
            </DialogTitle>
          </DialogHeader>

          <div className="shrink-0 pb-3 border-b border-border space-y-3">
            <p className="text-xs text-muted-foreground">
              {ar
                ? "سيتم الإرسال فقط للزبائن الذين لديهم أرقام هاتف مسجلة."
                : "Only customers with registered phone numbers will receive this."}
            </p>
            <div className="relative">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
              <input
                type="text"
                value={waUserSearch}
                onChange={(e) => setWaUserSearch(e.target.value)}
                placeholder={ar ? "ابحث باسم أو هاتف..." : "Search by name or phone..."}
                className="w-full border border-border bg-background ps-9 pe-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                enterKeyHint="search"
                autoComplete="off"
                data-testid="input-wa-user-search"
              />
            </div>
            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={waAllSelected}
                  onChange={toggleWaSelectAll}
                  className="w-3.5 h-3.5"
                  data-testid="checkbox-wa-select-all"
                />
                <span className="text-muted-foreground">
                  {ar ? "تحديد الكل" : "Select all"} ({filteredWaUsers.length})
                </span>
              </label>
              <span className="text-muted-foreground">
                {waSelectedIds.size > 0
                  ? (ar ? `${waSelectedIds.size} محدد` : `${waSelectedIds.size} selected`)
                  : (ar ? "سيتم الإرسال للكل" : "Will send to all")}
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto min-h-0 py-1">
            {eligibleWaUsers.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground text-sm">
                {ar ? "لا يوجد زبائن بأرقام هاتف" : "No customers with phone numbers"}
              </div>
            ) : filteredWaUsers.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground text-sm">
                {ar ? "لا توجد نتائج" : "No results"}
              </div>
            ) : (
              <RowsInSight rows={filteredWaUsers} keyOf={(u) => u.id} guess={61}>
              {(u) => {
                const isBest = u.deliveredCount >= 2;
                const initials = u.fullName
                  ? u.fullName.trim().split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase()
                  : (u.phone || u.email)[0].toUpperCase();
                return (
                  <label
                    key={u.id}
                    className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer border-b border-border/40 last:border-0 hover:bg-muted/50 transition-colors ${
                      waSelectedIds.has(u.id) ? "bg-green-50/50 dark:bg-green-950/20" : isBest ? "bg-yellow-50/30 dark:bg-yellow-950/10" : ""
                    }`}
                    data-testid={`label-wa-user-${u.id}`}
                  >
                    <input
                      type="checkbox"
                      checked={waSelectedIds.has(u.id)}
                      onChange={() => toggleWaUser(u.id)}
                      className="w-4 h-4 flex-shrink-0 accent-green-600"
                      data-testid={`checkbox-wa-user-${u.id}`}
                    />
                    <div className="w-8 h-8 rounded-full bg-green-100 dark:bg-green-900/30 flex items-center justify-center text-xs font-bold text-green-700 dark:text-green-400 flex-shrink-0">
                      {initials}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-sm truncate">{u.fullName || u.phone}</span>
                        {isBest && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-yellow-700 bg-yellow-100 dark:bg-yellow-900/30 dark:text-yellow-400 px-1.5 py-0.5 rounded-full flex-shrink-0">
                            <Crown className="w-2.5 h-2.5" />
                            {ar ? "مميز" : "VIP"}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{u.phone ? (u.phone.startsWith("+") ? u.phone : `+${u.phone}`) : ""}</p>
                    </div>
                    <div className="text-right flex-shrink-0 text-xs">
                      <div className="text-green-700 dark:text-green-400 font-semibold">
                        {u.deliveredCount} {ar ? "تسليم" : "delivered"}
                      </div>
                    </div>
                  </label>
                );
              }}
              </RowsInSight>
            )}
          </div>

          <div className="shrink-0 pt-3 border-t border-border flex items-center justify-between gap-3">
            <Button
              variant="outline"
              onClick={closeWaDialog}
              disabled={sendWAMutation.isPending}
              data-testid="button-cancel-wa-dialog"
            >
              {ar ? "إلغاء" : "Cancel"}
            </Button>
            <Button
              onClick={() =>
                sendWAMutation.mutate({
                  discountCodeId: waDialogCode!.id,
                  userIds: waSelectedIds.size > 0 ? Array.from(waSelectedIds) : undefined,
                })
              }
              disabled={sendWAMutation.isPending || !waDialogCode || eligibleWaUsers.length === 0}
              className="gap-2 bg-green-600 hover:bg-green-700 text-white"
              data-testid="button-send-wa-dialog"
            >
              {sendWAMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <MessageSquare className="w-4 h-4" />
              )}
              {waSelectedIds.size > 0
                ? (ar ? `إرسال إلى ${waSelectedIds.size} زبون` : `Send to ${waSelectedIds.size} customer(s)`)
                : (ar ? `إرسال للكل (${eligibleWaUsers.length})` : `Send to all (${eligibleWaUsers.length})`)}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!askDelete} onOpenChange={(open) => !open && setAskDelete(null)}>
        <AlertDialogContent data-testid="dialog-delete-codes">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {(askDelete?.length ?? 0) > 1
                ? (ar ? `حذف ${askDelete!.length} أكواد؟` : `Delete ${askDelete!.length} codes?`)
                : (ar ? "حذف الكود " : "Delete the code ")}
              {askDelete?.length === 1 && <bdi className="font-mono">{askDelete[0].code}</bdi>}
              {askDelete?.length === 1 && (ar ? "؟" : "?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {ar
                ? "لن يتمكن الزبائن الذين لديهم الكود من استخدامه بعد ذلك. لإيقافه مؤقتاً فقط، عدّله وألغِ خيار «مفعّل»."
                : "Customers who have it can't use it any more. To pause it instead, edit it and untick “Active”."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-keep-codes">{ar ? "إلغاء" : "Cancel"}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700"
              onClick={() => { if (askDelete?.length === 1 && !selectedIds.has(askDelete[0].id)) deleteMutation.mutate(askDelete[0].id); else void handleBulkDelete((askDelete || []).map((c) => c.id)); }}
              data-testid="button-confirm-delete-codes"
            >
              {ar ? "حذف" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
