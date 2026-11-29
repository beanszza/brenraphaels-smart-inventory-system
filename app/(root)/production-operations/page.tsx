import { ProductionAreaPage, type ProductionSearchParams } from "@/components/production/ProductionAreaPage";

export default async function ProductionOperationsPage({ searchParams }: { searchParams?: ProductionSearchParams } = {}) {
  return ProductionAreaPage({ area: "operations", searchParams });
}
