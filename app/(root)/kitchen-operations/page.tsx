import { ProductionAreaPage, type ProductionSearchParams } from "@/components/production/ProductionAreaPage";

export default async function KitchenOperationsPage({ searchParams }: { searchParams?: ProductionSearchParams } = {}) {
  return ProductionAreaPage({ area: "kitchen", searchParams });
}
