import { ContinueToPortal } from "@/components/auth/ContinueToPortal";
import { LOGIN_PATH } from "@/lib/portal/config";
import { safeReturnTo } from "@/lib/portal/return-to";

export const dynamic = "force-dynamic";

/** No card while the browser goes to the Portal login: the page stays blank for that moment. */
export default async function SigningInPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const returnTo = safeReturnTo((await searchParams).returnTo);
  return <ContinueToPortal href={`${LOGIN_PATH}?returnTo=${encodeURIComponent(returnTo)}`} />;
}
