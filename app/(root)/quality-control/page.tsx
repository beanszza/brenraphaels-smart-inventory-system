import { ProductionAreaPage, type ProductionSearchParams } from "@/components/production/ProductionAreaPage";

export default async function QualityControlPage({ searchParams }: { searchParams?: ProductionSearchParams } = {}) {
  return ProductionAreaPage({ area: "quality", searchParams });
}
