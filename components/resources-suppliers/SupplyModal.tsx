"use client";

import React, { useState, useMemo } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { Check, ChevronsUpDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import ModalWrapper from "./ModalWrapper";
import { ModalCloseButton } from "@/components/shared/ModalCloseContext";
import { ActionConfirmModal } from "@/components/shared/ActionConfirmModal";
import { SupplyItem, UomOption } from "./types";

interface Supplier {
  supplierId: number;
  companyName: string;
  supplierCode?: string;
}

export interface SupplyCategory {
  categoryId: number;
  categoryName: string;
  isActive?: boolean;
}

interface SupplyModalProps {
  open: boolean;
  editingItem: SupplyItem | null;
  existingSupplies?: SupplyItem[];
  suppliers?: Supplier[];
  categories?: SupplyCategory[];
  uoms?: UomOption[];
  onClose: () => void;
  onSave: (data: {
    itemName: string;
    categoryId: number;
    uomId: number;
    minStock: number;
    maxStock: number;
    isActive: boolean;
    supplierIds: number[];
  }) => Promise<void>;
}

export default function SupplyModal(props: SupplyModalProps) {
  return props.open ? <SupplyModalForm key={props.editingItem?.itemId ?? "new"} {...props} /> : null;
}

const DEFAULT_FALLBACK_UOMS: UomOption[] = [
  { uomId: 1, code: "kg", name: "Kilogram", abbreviation: "kg", uomType: "Weight", conversionFactor: 1 },
  { uomId: 2, code: "pcs", name: "Piece", abbreviation: "pcs", uomType: "Count", conversionFactor: 1 },
  { uomId: 3, code: "L", name: "Litre", abbreviation: "L", uomType: "Volume", conversionFactor: 1 },
  { uomId: 4, code: "m", name: "Meter", abbreviation: "m", uomType: "Length", conversionFactor: 1 },
  { uomId: 5, code: "g", name: "Gram", abbreviation: "g", uomType: "Weight", conversionFactor: 0.001 },
  { uomId: 6, code: "box", name: "Box", abbreviation: "box", uomType: "Count", conversionFactor: 1 },
  { uomId: 7, code: "pack", name: "Pack", abbreviation: "pack", uomType: "Count", conversionFactor: 1 },
  { uomId: 8, code: "roll", name: "Roll", abbreviation: "roll", uomType: "Count", conversionFactor: 1 },
  { uomId: 9, code: "bottle", name: "Bottle", abbreviation: "bottle", uomType: "Count", conversionFactor: 1 },
  { uomId: 10, code: "sack50", name: "Sack (50 kg)", abbreviation: "sack", uomType: "Weight", conversionFactor: 50 },
  { uomId: 11, code: "mL", name: "Millilitre", abbreviation: "mL", uomType: "Volume", conversionFactor: 0.001 },
];

const DEFAULT_FALLBACK_CATS: SupplyCategory[] = [
  { categoryId: 1, categoryName: "Raw Materials" },
  { categoryId: 2, categoryName: "Ingredients" },
  { categoryId: 3, categoryName: "Tools and Supplies" },
];

export function getRecommendedUoms(
  supplyName: string,
  availableUoms: UomOption[],
  categoryName?: string
): UomOption[] {
  const name = supplyName.trim().toLowerCase();
  if (!name) return [];

  const findByAbbrOrName = (keys: string[]): UomOption[] => {
    const matched: UomOption[] = [];
    for (const k of keys) {
      const lowerKey = k.toLowerCase();
      const found =
        availableUoms.find(
          (u) =>
            u.abbreviation.toLowerCase() === lowerKey ||
            u.code.toLowerCase() === lowerKey ||
            u.name.toLowerCase() === lowerKey
        ) ??
        (lowerKey.length > 2
          ? availableUoms.find((u) => u.name.toLowerCase().includes(lowerKey))
          : undefined);
      if (found && !matched.some((m) => m.uomId === found.uomId)) {
        matched.push(found);
      }
    }
    return matched;
  };

  // 1. Sack-specific
  if (/\bsack\b/.test(name)) {
    return findByAbbrOrName(["sack", "kg", "g"]);
  }

  // 2. Bottle-specific
  if (/\bbottle\b/.test(name)) {
    return findByAbbrOrName(["bottle", "L", "mL", "pcs", "box"]);
  }

  // 3. Liquids, milk, oils, extracts, syrups, water, cleaning liquids
  if (
    /\b(milk|evaporated|condensed|cream|water|oil|vanilla|extract|flavor|syrup|honey|vinegar|sauce|juice|liquid|alcohol|sanitizer|detergent|soap|bleach|disinfectant)\b/.test(
      name
    )
  ) {
    return findByAbbrOrName(["L", "mL", "bottle"]);
  }

  // 4. Rolls, wraps, films, foils, tapes, ribbons, length-based materials
  if (
    /\b(wrap|cling|foil|film|tape|ribbon|twine|string|cord|hose|cloth|fabric|roll|shrink|tissue)\b/.test(
      name
    )
  ) {
    return findByAbbrOrName(["roll", "m", "pack", "pcs"]);
  }

  // 5. Boxes, cartons, cases, crates
  if (/\b(box|boxes|carton|case|crate|corrugated)\b/.test(name)) {
    return findByAbbrOrName(["box", "pack", "pcs"]);
  }

  // 6. Packs, pouches, stickers, labels, bags, disposable PPE
  if (
    /\b(pack|pouch|bag|sachet|sticker|label|seal|plastic|glove|hairnet|mask|napkin|straw|liner|wrapper)\b/.test(
      name
    )
  ) {
    return findByAbbrOrName(["pack", "pcs", "box", "roll"]);
  }

  // 7. Solid produce, root crops (Ube, Gabi, etc.), sugar, flour, dairy solids, dry ingredients
  if (
    /\b(ube|halaya|yam|gabi|taro|camote|cassava|potato|sugar|flour|starch|cornstarch|powder|cocoa|salt|cheese|butter|margarine|shortening|latik|coconut|grated|bean|mongo|mung|peanut|nut|pili|cashew|macapuno|langka|jackfruit|saba|banana|fruit|meat|pork|chicken|beef|fish|vegetable|kangkong|patola|kondol|carrot|cabbage|onion|garlic|ginger|ice|wax|rice|corn|malagkit|glutinous)\b/.test(
      name
    )
  ) {
    return findByAbbrOrName(["kg", "g", "sack"]);
  }

  // 8. Containers, jars, lids, kitchen tools, equipment, individual items
  if (
    /\b(jar|lid|cap|container|tub|cup|tray|can|tin|spoon|fork|spatula|ladle|pan|pot|bowl|knife|peeler|strainer|scale|thermometer|apron|net|brush|sponge|towel|rag|mop|broom|bucket|pail|charger|tool|equipment|machine|burner|tank|lpg|egg)\b/.test(
      name
    )
  ) {
    return findByAbbrOrName(["pcs", "pack", "box"]);
  }

  // 9. Fallback recommendation based on selected category when a custom name is typed
  if (categoryName && /tool|suppl|packag/i.test(categoryName)) {
    return findByAbbrOrName(["pcs", "pack", "box"]);
  }

  return findByAbbrOrName(["kg", "g", "L", "pcs"]);
}

function SupplyModalForm({
  open,
  editingItem,
  existingSupplies = [],
  suppliers = [],
  categories,
  uoms = [],
  onClose,
  onSave,
}: SupplyModalProps) {
  const availableUoms = useMemo(() => {
    if (!uoms || uoms.length === 0) return DEFAULT_FALLBACK_UOMS;
    const merged = [...uoms];
    for (const fb of DEFAULT_FALLBACK_UOMS) {
      const exists = merged.some(
        (u) =>
          u.uomId === fb.uomId ||
          u.code.toLowerCase() === fb.code.toLowerCase() ||
          u.name.toLowerCase() === fb.name.toLowerCase()
      );
      if (!exists) merged.push(fb);
    }
    return merged;
  }, [uoms]);
  const rawCategories = categories !== undefined ? categories : DEFAULT_FALLBACK_CATS;
  const availableCategories = rawCategories.filter((c) => c.isActive !== false);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [itemName, setItemName] = useState(editingItem?.itemName ?? "");
  const [categoryId, setCategoryId] = useState(() => {
    if (editingItem?.categoryId && availableCategories.some((c) => c.categoryId === editingItem.categoryId)) {
      return editingItem.categoryId;
    }
    return availableCategories[0]?.categoryId ?? 0;
  });
  const [uomId, setUomId] = useState(editingItem?.uomId ?? availableUoms[0]?.uomId ?? 1);
  const [uomManuallySelected, setUomManuallySelected] = useState(Boolean(editingItem));

  const selectedCategoryName = availableCategories.find((c) => c.categoryId === categoryId)?.categoryName;
  const recommendedUoms = useMemo(
    () => getRecommendedUoms(itemName, availableUoms, selectedCategoryName),
    [itemName, availableUoms, selectedCategoryName]
  );
  const remainingUoms = useMemo(
    () =>
      recommendedUoms.length > 0
        ? availableUoms.filter((u) => !recommendedUoms.some((r) => r.uomId === u.uomId))
        : availableUoms,
    [availableUoms, recommendedUoms]
  );
  const [minStock, setMinStock] = useState(editingItem ? String(editingItem.minStockLevel) : "");
  const [maxStock, setMaxStock] = useState(editingItem ? String(editingItem.maxStockLevel) : "");
  const [supplyActive, setSupplyActive] = useState(editingItem?.isActive ?? true);
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<number[]>(editingItem?.supplierIds ?? []);
  const [openCombobox, setOpenCombobox] = useState(false);
  const [supplierError, setSupplierError] = useState("");

  const SUPPLY_NAME_MAX = 50;
  const [itemNameError, setItemNameError] = useState("");
  const [itemNameWarning, setItemNameWarning] = useState("");
  const [minStockError, setMinStockError] = useState("");
  const [maxStockError, setMaxStockError] = useState("");

  const validateItemName = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) { setItemNameError("Supply Name is required."); return false; }
    if (!/^[a-zA-Z\s]+$/.test(val)) { setItemNameError("Supply Name can only contain letters."); return false; }
    if (trimmed.length < 2) { setItemNameError("Supply Name must be at least 2 characters."); return false; }
    if (trimmed.length > SUPPLY_NAME_MAX) { setItemNameError(`Supply Name cannot exceed ${SUPPLY_NAME_MAX} characters.`); return false; }
    const isDuplicate = existingSupplies.some(
      (item) => item.itemName.trim().toLowerCase() === trimmed.toLowerCase() && item.itemId !== editingItem?.itemId
    );
    if (isDuplicate) { setItemNameError("Supply item name already exists."); return false; }
    setItemNameError(""); return true;
  };

  const validateMinStock = (val: string, currentMax: string) => {
    const trimmed = val.trim();
    if (!trimmed) { setMinStockError("Min Stock Level is required."); return false; }
    const num = Number(trimmed);
    if (isNaN(num) || num <= 0) { setMinStockError("Min Stock Level must be greater than 0."); return false; }
    setMinStockError("");
    if (currentMax.trim()) {
      const maxNum = Number(currentMax);
      if (!isNaN(maxNum) && maxNum > 0 && maxNum < num) setMaxStockError("Max stock cannot be less than min stock.");
      else setMaxStockError("");
    }
    return true;
  };

  const validateMaxStock = (val: string, currentMin: string) => {
    const trimmed = val.trim();
    if (!trimmed) { setMaxStockError("Max Stock Level is required."); return false; }
    const num = Number(trimmed);
    if (isNaN(num) || num <= 0) { setMaxStockError("Max Stock Level must be greater than 0."); return false; }
    if (currentMin.trim()) {
      const minNum = Number(currentMin);
      if (!isNaN(minNum) && num < minNum) { setMaxStockError("Max stock cannot be less than min stock."); return false; }
    }
    setMaxStockError(""); return true;
  };



  const handleNumberKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (["-", "+", "e", "E"].includes(e.key)) e.preventDefault();
  };

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const hasInvalidChars = /[^a-zA-Z\s]/.test(raw);
    const lettersOnly = raw.replace(/[^a-zA-Z\s]/g, "");
    const exceeded = lettersOnly.length > SUPPLY_NAME_MAX;
    const val = lettersOnly.slice(0, SUPPLY_NAME_MAX);
    setItemName(val);
    if (exceeded) {
      setItemNameWarning(`Supply Name is limited to ${SUPPLY_NAME_MAX} characters.`);
    } else if (hasInvalidChars) {
      setItemNameWarning("Supply Name can only contain letters and spaces.");
    } else if (val.length === SUPPLY_NAME_MAX) {
      setItemNameWarning(`Maximum limit of ${SUPPLY_NAME_MAX} characters reached.`);
    } else {
      setItemNameWarning("");
    }
    validateItemName(val);
    if (!uomManuallySelected) {
      const recs = getRecommendedUoms(val, availableUoms, selectedCategoryName);
      if (recs.length > 0) {
        setUomId(recs[0].uomId);
      }
    }
  };

  const handleMinStockChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val !== "" && !/^\d*\.?\d{0,3}$/.test(val)) return;
    setMinStock(val); validateMinStock(val, maxStock);
  };

  const handleMaxStockChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val !== "" && !/^\d*\.?\d{0,3}$/.test(val)) return;
    setMaxStock(val); validateMaxStock(val, minStock);
  };

  const handleRequestSave = () => {
    if (saving) return;
    const isNameValid = validateItemName(itemName);
    const isMinValid = validateMinStock(minStock, maxStock);
    const isMaxValid = validateMaxStock(maxStock, minStock);
    const hasSupplier = selectedSupplierIds.length > 0;
    if (!hasSupplier) setSupplierError("At least one supplier is required.");
    if (!isNameValid || !isMinValid || !isMaxValid || !hasSupplier) return;
    setConfirmSaveOpen(true);
  };

  const handleSave = async () => {
    if (saving) return;
    setConfirmSaveOpen(false);
    setSaving(true);
    setSaveError("");
    try {
      await onSave({
      itemName: itemName.trim(),
      categoryId,
      uomId,
      minStock: Number(minStock),
      maxStock: Number(maxStock),
      isActive: supplyActive,
      supplierIds: selectedSupplierIds,
    });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const selectedUomAbbr = availableUoms.find((u) => u.uomId === uomId)?.abbreviation ?? "";

  const hasErrors =
    !!itemNameError || !!minStockError || !!maxStockError || !!supplierError ||
    !itemName.trim() || !categoryId || !uomId || !minStock.trim() || !maxStock.trim() ||
    selectedSupplierIds.length === 0;

  return (
    <ModalWrapper
      open={open}
      title={editingItem ? "Edit Supply Item" : "Add New Supply Item"}
      subtitle={
        editingItem
          ? "Update supply specifications, stock thresholds, suppliers, or status."
          : "Register a raw material, ingredient, or supply item in inventory."
      }
      onClose={() => { if (!saving) onClose(); }}
      maxWidthPx={600}
      bodyClassName="min-h-0 flex-1 flex flex-col overflow-hidden"
    >
      <form
        onSubmit={(event) => { event.preventDefault(); handleRequestSave(); }}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-6 py-6 custom-scrollbar">
          {saveError && (
            <div
              role="alert"
              className="mb-5 rounded-control border border-notice-danger-border bg-notice-danger-bg px-3.5 py-2.5 type-body-secondary text-notice-danger-text"
            >
              {saveError}
            </div>
          )}
          {saving && (
            <p role="status" className="mb-4 type-body-secondary text-ink-muted">
              Saving...
            </p>
          )}
          <fieldset disabled={saving} className="space-y-5">
            {/* Supply Name */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block type-label-field text-ink">
                  Supply Name <span className="text-destructive">*</span>
                </label>
                <span
                  className={`type-caption tabular-nums ${
                    itemName.length >= SUPPLY_NAME_MAX ? "font-medium text-warning" : "text-ink-muted"
                  }`}
                >
                  {itemName.length}/{SUPPLY_NAME_MAX}
                </span>
              </div>
              <Input
                type="text"
                value={itemName}
                onChange={handleNameChange}
                aria-invalid={!!itemNameError}
                placeholder="e.g. White Sugar"
                style={itemNameError ? { borderColor: "var(--destructive)" } : undefined}
                className={`h-10 w-full rounded-control border ${
                  itemNameError ? "!border-destructive focus-visible:!ring-destructive" : "border-input"
                } bg-surface px-3 type-body text-ink shadow-none transition-colors`}
              />
              {itemNameError ? (
                <p className="type-caption font-medium text-destructive animate-in fade-in-50">{itemNameError}</p>
              ) : itemNameWarning ? (
                <p className="type-caption font-medium text-warning animate-in fade-in-50">{itemNameWarning}</p>
              ) : null}
            </div>

            {/* Category & UOM */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block type-label-field text-ink">Category</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(Number(e.target.value))}
                  className="h-10 w-full rounded-control border border-input bg-surface px-3 type-body text-ink transition-colors focus:border-primary focus:shadow-focus focus:outline-none"
                >
                  {availableCategories.map((category) => (
                    <option key={category.categoryId} value={category.categoryId}>
                      {category.categoryName === "Tools and Supplies" ? "Tools & Supplies" : category.categoryName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="block type-label-field text-ink">Unit of Measurement</label>
                <select
                  value={uomId}
                  onChange={(e) => {
                    setUomManuallySelected(true);
                    setUomId(Number(e.target.value));
                  }}
                  className="h-10 w-full rounded-control border border-input bg-surface px-3 type-body text-ink transition-colors focus:border-primary focus:shadow-focus focus:outline-none"
                >
                  {recommendedUoms.length > 0 ? (
                    <>
                      <optgroup label="Recommended">
                        {recommendedUoms.map((uom) => (
                          <option key={`rec-${uom.uomId}`} value={uom.uomId}>
                            {uom.name} ({uom.abbreviation})
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="All Other Units of Measurement">
                        {remainingUoms.map((uom) => (
                          <option key={`all-${uom.uomId}`} value={uom.uomId}>
                            {uom.name} ({uom.abbreviation})
                          </option>
                        ))}
                      </optgroup>
                    </>
                  ) : (
                    availableUoms.map((uom) => (
                      <option key={uom.uomId} value={uom.uomId}>
                        {uom.name} ({uom.abbreviation})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {/* Min & Max Stock */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block type-label-field text-ink">
                  Min Stock Level <span className="text-destructive">*</span>
                </label>
                <div className="relative flex items-center">
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0.001"
                    step="0.001"
                    value={minStock}
                    onKeyDown={handleNumberKeyDown}
                    onChange={handleMinStockChange}
                    aria-invalid={!!minStockError}
                    placeholder="e.g. 10"
                    style={minStockError ? { borderColor: "var(--destructive)" } : undefined}
                    className={`h-10 w-full rounded-control border ${
                      minStockError ? "!border-destructive focus-visible:!ring-destructive" : "border-input"
                    } bg-surface pl-3 pr-14 type-body text-ink shadow-none transition-colors`}
                  />
                  {selectedUomAbbr && (
                    <span className="pointer-events-none absolute right-3 type-body-secondary text-ink-muted select-none">
                      {selectedUomAbbr}
                    </span>
                  )}
                </div>
                {minStockError ? (
                  <p className="type-caption font-medium text-destructive animate-in fade-in-50">{minStockError}</p>
                ) : (
                  <p className="type-caption text-ink-muted">Shows as Low stock at or below this</p>
                )}
              </div>
              <div className="space-y-1.5">
                <label className="block type-label-field text-ink">
                  Max Stock Level <span className="text-destructive">*</span>
                </label>
                <div className="relative flex items-center">
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0.001"
                    step="0.001"
                    value={maxStock}
                    onKeyDown={handleNumberKeyDown}
                    onChange={handleMaxStockChange}
                    aria-invalid={!!maxStockError}
                    placeholder="e.g. 100"
                    style={maxStockError ? { borderColor: "var(--destructive)" } : undefined}
                    className={`h-10 w-full rounded-control border ${
                      maxStockError ? "!border-destructive focus-visible:!ring-destructive" : "border-input"
                    } bg-surface pl-3 pr-14 type-body text-ink shadow-none transition-colors`}
                  />
                  {selectedUomAbbr && (
                    <span className="pointer-events-none absolute right-3 type-body-secondary text-ink-muted select-none">
                      {selectedUomAbbr}
                    </span>
                  )}
                </div>
                {maxStockError ? (
                  <p className="type-caption font-medium text-destructive animate-in fade-in-50">{maxStockError}</p>
                ) : (
                  <p className="type-caption text-ink-muted">Maximum stock holding capacity</p>
                )}
              </div>
            </div>

            {/* Linked Suppliers */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="type-label-field text-ink">
                  Linked Suppliers <span className="text-destructive">*</span>
                </label>
                <span className="type-caption text-ink-muted">{suppliers.length} available</span>
              </div>
              <Popover
                open={openCombobox}
                onOpenChange={(val) => {
                  setOpenCombobox(val);
                  if (!val && selectedSupplierIds.length === 0)
                    setSupplierError("At least one supplier is required.");
                  else
                    setSupplierError("");
                }}
              >
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={openCombobox}
                    aria-invalid={!!supplierError}
                    style={supplierError ? { borderColor: "var(--destructive)" } : undefined}
                    className={`h-10 w-full justify-between rounded-control border bg-surface px-3 font-normal text-ink shadow-none hover:bg-subtle type-body ${
                      supplierError ? "!border-destructive focus-visible:!ring-destructive" : "border-input"
                    }`}
                  >
                    <span className={selectedSupplierIds.length === 0 ? "text-ink-disabled" : "text-ink"}>
                      {selectedSupplierIds.length === 0
                        ? "Select suppliers..."
                        : `${selectedSupplierIds.length} supplier${selectedSupplierIds.length === 1 ? "" : "s"} selected`}
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 text-ink-muted" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-[var(--radix-popover-trigger-width)] min-w-[320px] p-0 z-[100000]"
                  align="start"
                  sideOffset={4}
                >
                  <Command>
                    <CommandInput placeholder="Search suppliers..." />
                    <CommandList>
                      <CommandEmpty>No suppliers found.</CommandEmpty>
                      <CommandGroup>
                        {suppliers.map((s) => (
                          <CommandItem
                            key={s.supplierId}
                            value={`${s.supplierCode || ""} ${s.companyName}`}
                            onSelect={() => {
                              setSelectedSupplierIds((prev) => {
                                const next = prev.includes(s.supplierId)
                                  ? prev.filter((id) => id !== s.supplierId)
                                  : [...prev, s.supplierId];
                                if (next.length > 0) setSupplierError("");
                                else setSupplierError("At least one supplier is required.");
                                return next;
                              });
                            }}
                          >
                            <Check
                              className={cn(
                                "mr-2 h-4 w-4",
                                selectedSupplierIds.includes(s.supplierId) ? "opacity-100" : "opacity-0"
                              )}
                            />
                            {s.companyName}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
              {supplierError && (
                <p className="type-caption font-medium text-destructive animate-in fade-in-50">{supplierError}</p>
              )}
              {selectedSupplierIds.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {selectedSupplierIds.map((id) => {
                    const sup = suppliers.find((s) => s.supplierId === id);
                    return (
                      <Badge
                        key={id}
                        variant="secondary"
                        className="flex items-center gap-1.5 rounded-pill border border-border-selected/40 bg-status-purple-bg px-2.5 py-1 type-badge text-status-purple-fg"
                      >
                        <span>{sup?.companyName}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${sup?.companyName ?? "supplier"}`}
                          onClick={() => {
                            setSelectedSupplierIds((prev) => {
                              const next = prev.filter((prevId) => prevId !== id);
                              if (next.length === 0) setSupplierError("At least one supplier is required.");
                              return next;
                            });
                          }}
                          className="rounded-full p-0.5 text-status-purple-fg/80 transition-colors hover:text-destructive cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Status (edit only) */}
            {editingItem && (
              <div className="space-y-1.5">
                <label htmlFor="supply-status" className="block type-label-field text-ink">
                  Status
                </label>
                <select
                  id="supply-status"
                  value={supplyActive ? "true" : "false"}
                  onChange={(e) => setSupplyActive(e.target.value === "true")}
                  className="h-10 w-full rounded-control border border-input bg-surface px-3 type-body text-ink transition-colors focus:border-primary focus:shadow-focus focus:outline-none"
                >
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </select>
              </div>
            )}
          </fieldset>
        </div>

        {/* Sticky Footer */}
        <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-topbar bg-page px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="type-caption text-ink-muted">
            A confirmation prompt will appear before saving.
          </p>
          <div className="flex items-center justify-end gap-2.5">
            <ModalCloseButton
              type="button"
              variant="outline"
              disabled={saving}
              fallbackOnClose={onClose}
              className="h-9 rounded-control border border-border bg-surface px-4 type-label-button text-ink shadow-none transition-colors hover:bg-subtle cursor-pointer"
            >
              Cancel
            </ModalCloseButton>
            <Button
              type="submit"
              disabled={hasErrors || saving}
              className="h-9 rounded-control bg-primary px-4 type-label-button text-on-brand shadow-none transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving..." : editingItem ? "Save Changes" : "Create Supply"}
            </Button>
          </div>
        </div>
      </form>

      <ActionConfirmModal
        open={confirmSaveOpen}
        title={editingItem ? "Save Supply Item Changes" : "Create New Supply Item"}
        subtitle={`Supply: ${itemName.trim() || "—"}`}
        description={
          editingItem
            ? `Are you sure you want to save changes to supply item "${itemName.trim()}"?`
            : `Are you sure you want to create the supply item "${itemName.trim()}"?`
        }
        confirmLabel={editingItem ? "Save Changes" : "Create Supply"}
        submitting={saving}
        onCancel={() => setConfirmSaveOpen(false)}
        onConfirm={handleSave}
      />
    </ModalWrapper>
  );
}
