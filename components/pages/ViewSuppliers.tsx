"use client";

import { StatusTabs } from "@/components/shared/StatusTabs";
import React, { useState, useEffect, useMemo } from "react";
import { toast } from "sonner";
import {
  saveSupply,
  saveSupplier,
  saveRecipe,
  saveCategory,
  deleteCategory,
  toggleCategoryStatus,
  type SupplyInput,
  type SupplierInput,
  type RecipeInput,
} from "@/lib/resources-suppliers/actions";
import type { ResourcesData } from "@/lib/resources-suppliers/data";
import { useRouter } from "next/navigation";
import { useIsAdmin, useIsImsManager } from "@/context/StaffContext";
import {
  SupplyItem,
  Supplier,
  Recipe,
  CategoryItem,
} from "@/components/resources-suppliers/types";
import CategoryTab from "@/components/resources-suppliers/CategoryTab";
import CategoryModal from "@/components/resources-suppliers/CategoryModal";
import SupplyTab from "@/components/resources-suppliers/SupplyTab";
import SupplierTab from "@/components/resources-suppliers/SupplierTab";
import RecipeTab from "@/components/resources-suppliers/RecipeTab";
import SupplyModal from "@/components/resources-suppliers/SupplyModal";
import SupplyDetailsModal from "@/components/resources-suppliers/SupplyDetailsModal";
import SupplierModal from "@/components/resources-suppliers/SupplierModal";
import SupplierDetailsModal from "@/components/resources-suppliers/SupplierDetailsModal";
import RecipeModal from "@/components/resources-suppliers/RecipeModal";
import ImportSpreadsheetModal from "@/components/resources-suppliers/ImportSpreadsheetModal";
import type { ImportTarget } from "@/lib/resources/import-types";
import { PageHeader } from "@/components/shared/PageHeader";
import { ActionConfirmModal } from "@/components/shared/ActionConfirmModal";

export default function ResourcesSuppliersPage({ data }: { data: ResourcesData }) {
  const router = useRouter();
  const isAdmin = useIsAdmin();
  const isImsManager = useIsImsManager();

  // Admin: can see & configure BOM, but can ONLY see (cannot configure) Categories, Suppliers, and Supply.
  // IMS Manager: cannot see or configure BOM, but can see & configure Categories, Suppliers, and Supply.
  const canConfigureCatalog = !isAdmin;
  const canSeeBom = !isImsManager;

  // Process Tab Order: Categories -> Supplier List -> Supply List -> BOM
  const [activeTab, setActiveTab] = useState<"category" | "supplier" | "supply" | "recipe">("category");

  useEffect(() => {
    if (!canSeeBom && activeTab === "recipe") {
      setActiveTab("category");
    }
  }, [canSeeBom, activeTab]);

  const {
    supplies: supplyData,
    suppliers: supplierData,
    recipes: recipeData,
    products: finishedProductData,
    categories: supplyCategories,
    allCategories: categoryData = [],
    units: uoms,
  } = data;

  const [categoriesState, setCategoriesState] = useState<CategoryItem[]>(categoryData);
  useEffect(() => {
    setCategoriesState(categoryData);
  }, [categoryData]);

  // Active categories for Supply dropdowns (excludes inactive categories immediately)
  const activeSupplyCategories = useMemo(() => {
    if (categoriesState.length > 0) {
      return categoriesState
        .filter((c) => c.isActive !== false)
        .map((c) => ({ categoryId: c.categoryId, categoryName: c.categoryName, isActive: true }));
    }
    return supplyCategories.filter((c: any) => c.isActive !== false);
  }, [categoriesState, supplyCategories]);

  // Search & Filter State
  const [categoryStatusFilter, setCategoryStatusFilter] = useState("All");
  const [categorySearchQuery, setCategorySearchQuery] = useState("");
  const [categoryPage, setCategoryPage] = useState(1);

  const [supplyFilter, setSupplyFilter] = useState("All");
  const [supplyStatusFilter, setSupplyStatusFilter] = useState("All");
  const [supplySearchQuery, setSupplySearchQuery] = useState("");
  const [supplyPage, setSupplyPage] = useState(1);

  useEffect(() => {
    if (
      supplyFilter !== "All" &&
      !activeSupplyCategories.some((c) => c.categoryName === supplyFilter)
    ) {
      setSupplyFilter("All");
    }
  }, [activeSupplyCategories, supplyFilter]);

  const [supplierFilter, setSupplierFilter] = useState("All");
  const [supplierSearchQuery, setSupplierSearchQuery] = useState("");
  const [supplierPage, setSupplierPage] = useState(1);

  const [recipeFilter, setRecipeFilter] = useState("All");
  const [recipeSearchQuery, setRecipeSearchQuery] = useState("");
  const [recipePage, setRecipePage] = useState(1);

  // Modals & Selected Items
  const [openCategoryModal, setOpenCategoryModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState<CategoryItem | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<CategoryItem | null>(null);
  // Shown after the user confirms deleting a category that still has linked supplies.
  const [blockedDeleteCategory, setBlockedDeleteCategory] = useState<CategoryItem | null>(null);
  const [isDeletingCategory, setIsDeletingCategory] = useState(false);

  const [openSupplyModal, setOpenSupplyModal] = useState(false);
  const [editingSupply, setEditingSupply] = useState<SupplyItem | null>(null);
  const [viewSupply, setViewSupply] = useState<SupplyItem | null>(null);

  const [openSupplierModal, setOpenSupplierModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [viewSupplier, setViewSupplier] = useState<Supplier | null>(null);

  const [openRecipeModal, setOpenRecipeModal] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);

  const [importModalTarget, setImportModalTarget] = useState<ImportTarget | null>(null);

  const handleSaveCategory = async (input: { categoryName: string; description: string; isActive: boolean; hasExpiry: boolean }) => {
    const result = await saveCategory(input, editingCategory?.categoryId);
    if (!result.success) throw new Error(result.message);
    if (editingCategory) {
      setCategoriesState((prev) =>
        prev.map((c) =>
          c.categoryId === editingCategory.categoryId
            ? {
                ...c,
                categoryName: input.categoryName.trim(),
                description: input.description.trim(),
                isActive: input.isActive,
                hasExpiry: input.hasExpiry,
              }
            : c
        )
      );
    }
    toast.success(result.message);
    setOpenCategoryModal(false);
    setEditingCategory(null);
    setCategoryPage(1);
    router.refresh();
  };

  const handleToggleCategoryStatus = async (cat: CategoryItem) => {
    const nextActive = cat.isActive === false;
    const result = await toggleCategoryStatus(cat.categoryId, nextActive);
    if (!result.success) {
      toast.error(result.message);
      return;
    }
    setCategoriesState((prev) =>
      prev.map((c) => (c.categoryId === cat.categoryId ? { ...c, isActive: nextActive } : c))
    );
    toast.success(result.message);
    router.refresh();
  };

  const handleOpenDeleteCategory = (cat: CategoryItem) => {
    setDeletingCategory(cat);
  };

  const handleConfirmDeleteCategory = async () => {
    if (!deletingCategory) return;
    // Linked supplies block deletion: swap the confirmation for a "can't delete" notice.
    if ((deletingCategory.itemCount ?? 0) > 0) {
      setBlockedDeleteCategory(deletingCategory);
      setDeletingCategory(null);
      return;
    }

    try {
      setIsDeletingCategory(true);
      const res = await deleteCategory(deletingCategory.categoryId);
      if (!res.success) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message);
      setCategoriesState((prev) => prev.filter((c) => c.categoryId !== deletingCategory.categoryId));
      setDeletingCategory(null);
      if (openCategoryModal) {
        setOpenCategoryModal(false);
        setEditingCategory(null);
      }
      router.refresh();
    } catch (err: unknown) {
      const e = err as { message?: string };
      const msg = e?.message || "Failed to delete category.";
      toast.error(msg);
    } finally {
      setIsDeletingCategory(false);
    }
  };

  const handleSaveSupply = async (input: SupplyInput) => {
    const result = await saveSupply(input, editingSupply?.itemId);
    if (!result.success) throw new Error(result.message);
    toast.success(result.message);
    setOpenSupplyModal(false);
    setEditingSupply(null);
    setSupplyPage(1);
    router.refresh();
  };

  const handleSaveSupplier = async (input: SupplierInput) => {
    const result = await saveSupplier(input, editingSupplier?.supplierId);
    if (!result.success) throw new Error(result.message);
    toast.success(result.message);
    setOpenSupplierModal(false);
    setEditingSupplier(null);
    setSupplierPage(1);
    router.refresh();
  };

  const handleSaveRecipe = async (input: RecipeInput) => {
    const result = await saveRecipe(input, editingRecipe?.recipeId);
    if (!result.success) throw new Error(result.message);
    toast.success(result.message);
    setOpenRecipeModal(false);
    setEditingRecipe(null);
    setRecipePage(1);
    router.refresh();
  };

  const visibleTabs = [
    { id: "category", label: "Categories" },
    { id: "supplier", label: "Supplier List" },
    { id: "supply", label: "Supply List" },
  ];

  return (
    <div className="page-container px-4 sm:px-8 w-full min-h-full space-y-5 animate-page-in">
      <PageHeader
        title="Resources & Suppliers"
        description="Manage your foundation data - Categories, Suppliers, and Supply"
      />

      {/* Process Tabs in Uniform Order: Categories -> Supplier List -> Supply List -> BOM */}
      <StatusTabs
        plain
        label="Resources sections"
        active={activeTab as string}
        onSelect={(id) => setActiveTab(id as typeof activeTab)}
        tabs={visibleTabs.map((tab) => ({ key: tab.id, label: tab.label }))}
      />

      {activeTab === "category" && (
        <CategoryTab
          categories={categoriesState}
          searchQuery={categorySearchQuery}
          onSearchChange={setCategorySearchQuery}
          statusFilter={categoryStatusFilter}
          onStatusFilterChange={setCategoryStatusFilter}
          currentPage={categoryPage}
          onPageChange={setCategoryPage}
          canConfigure={canConfigureCatalog}
          onAddNew={() => {
            if (!canConfigureCatalog) return;
            setEditingCategory(null);
            setOpenCategoryModal(true);
          }}
          onEdit={(cat) => {
            if (!canConfigureCatalog) return;
            setEditingCategory(cat);
            setOpenCategoryModal(true);
          }}
          onDelete={(cat) => {
            if (!canConfigureCatalog) return;
            handleOpenDeleteCategory(cat);
          }}
        />
      )}

      {activeTab === "supplier" && (
        <SupplierTab
          suppliers={supplierData}
          searchQuery={supplierSearchQuery}
          onSearchChange={setSupplierSearchQuery}
          statusFilter={supplierFilter}
          onStatusFilterChange={setSupplierFilter}
          currentPage={supplierPage}
          onPageChange={setSupplierPage}
          isAuthorizedForReports={true}
          canConfigure={canConfigureCatalog}
          onAddNew={() => {
            if (!canConfigureCatalog) return;
            setEditingSupplier(null);
            setOpenSupplierModal(true);
          }}
          onImport={() => {
            if (!canConfigureCatalog) return;
            setImportModalTarget("supplier");
          }}
          onEdit={(s) => {
            if (!canConfigureCatalog) return;
            setEditingSupplier(s);
            setOpenSupplierModal(true);
          }}
          onView={(s) => setViewSupplier(s)}
        />
      )}

      {activeTab === "supply" && (
        <SupplyTab
          supplies={supplyData}
          categories={activeSupplyCategories}
          searchQuery={supplySearchQuery}
          onSearchChange={setSupplySearchQuery}
          categoryFilter={supplyFilter}
          onCategoryFilterChange={setSupplyFilter}
          statusFilter={supplyStatusFilter}
          onStatusFilterChange={setSupplyStatusFilter}
          currentPage={supplyPage}
          onPageChange={setSupplyPage}
          isAuthorizedForReports={true}
          canConfigure={canConfigureCatalog}
          onAddNew={() => {
            if (!canConfigureCatalog) return;
            setEditingSupply(null);
            setOpenSupplyModal(true);
          }}
          onImport={() => {
            if (!canConfigureCatalog) return;
            setImportModalTarget("supply");
          }}
          onEdit={(item) => {
            if (!canConfigureCatalog) return;
            setEditingSupply(item);
            setOpenSupplyModal(true);
          }}
          onView={(item) => setViewSupply(item)}
        />
      )}

      {canSeeBom && activeTab === "recipe" && (
        <RecipeTab
          recipes={recipeData}
          searchQuery={recipeSearchQuery}
          onSearchChange={setRecipeSearchQuery}
          statusFilter={recipeFilter}
          onStatusFilterChange={setRecipeFilter}
          currentPage={recipePage}
          onPageChange={setRecipePage}
          isAuthorizedForReports={true}
          onAddNew={() => {
            setEditingRecipe(null);
            setOpenRecipeModal(true);
          }}
          onEdit={(r) => {
            setEditingRecipe(r);
            setOpenRecipeModal(true);
          }}
        />
      )}

      {/* Category Modal */}
      {canConfigureCatalog && (
        <CategoryModal
          open={openCategoryModal}
          editingCategory={editingCategory}
          existingCategories={categoriesState}
          onClose={() => {
            setOpenCategoryModal(false);
            setEditingCategory(null);
          }}
          onDelete={(cat) => {
            handleOpenDeleteCategory(cat);
          }}
          onSave={handleSaveCategory}
        />
      )}

      {/* Supply Modal */}
      {canConfigureCatalog && (
        <SupplyModal
          open={openSupplyModal}
          editingItem={editingSupply}
          existingSupplies={supplyData}
          suppliers={supplierData.map((s) => ({
            supplierId: s.supplierId,
            companyName: s.companyName,
            supplierCode: s.supplierCode,
          }))}
          categories={activeSupplyCategories}
          uoms={uoms}
          onClose={() => {
            setOpenSupplyModal(false);
            setEditingSupply(null);
          }}
          onSave={handleSaveSupply}
        />
      )}
      <SupplyDetailsModal
        item={viewSupply}
        onClose={() => setViewSupply(null)}
        onEdit={
          canConfigureCatalog
            ? (item) => {
                setViewSupply(null);
                setEditingSupply(item);
                setOpenSupplyModal(true);
              }
            : undefined
        }
      />
      {canConfigureCatalog && (
        <SupplierModal
          open={openSupplierModal}
          editingSupplier={editingSupplier}
          onClose={() => {
            setOpenSupplierModal(false);
            setEditingSupplier(null);
          }}
          onSave={handleSaveSupplier}
        />
      )}
      <SupplierDetailsModal supplier={viewSupplier} onClose={() => setViewSupplier(null)} />
      {canConfigureCatalog && importModalTarget && (
        <ImportSpreadsheetModal
          open={Boolean(importModalTarget)}
          target={importModalTarget}
          onClose={() => setImportModalTarget(null)}
          onImportSuccess={() => {
            if (importModalTarget === "supplier") setSupplierPage(1);
            if (importModalTarget === "supply") setSupplyPage(1);
            router.refresh();
          }}
        />
      )}
      {canSeeBom && (
        <RecipeModal
          open={openRecipeModal}
          editingRecipe={editingRecipe}
          finishedProducts={finishedProductData}
          baseSupplies={supplyData}
          onClose={() => {
            setOpenRecipeModal(false);
            setEditingRecipe(null);
          }}
          onSave={handleSaveRecipe}
        />
      )}

      {/* Delete Category Confirmation Modal */}
      <ActionConfirmModal
        open={Boolean(deletingCategory)}
        title="Delete Category"
        subtitle={deletingCategory ? `Category: ${deletingCategory.categoryName}` : undefined}
        description={
          <>
            Are you sure you want to delete category <strong>{deletingCategory?.categoryName}</strong>? This action cannot be undone.
          </>
        }
        confirmText="Delete Category"
        loading={isDeletingCategory}
        loadingText="Deleting..."
        onConfirm={handleConfirmDeleteCategory}
        onClose={() => {
          if (!isDeletingCategory) {
            setDeletingCategory(null);
          }
        }}
      />

      {/* Category Delete Blocked Notice (has linked supplies) */}
      <ActionConfirmModal
        open={Boolean(blockedDeleteCategory)}
        title="Cannot Delete Category"
        subtitle={blockedDeleteCategory ? `Category: ${blockedDeleteCategory.categoryName}` : undefined}
        description={
          <>
            Category <strong>{blockedDeleteCategory?.categoryName}</strong> still has{" "}
            <strong>{blockedDeleteCategory?.itemCount}</strong> linked supply item(s). Reassign or remove all linked
            supplies before deleting this category.
          </>
        }
        confirmText="Got it"
        hideCancel
        onConfirm={() => setBlockedDeleteCategory(null)}
        onClose={() => setBlockedDeleteCategory(null)}
      />
    </div>
  );
}
