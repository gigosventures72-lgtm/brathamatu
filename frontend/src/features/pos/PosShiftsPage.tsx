import { PageHeader } from "../../components/ui";
import { useCurrentUser } from "../../lib/auth/hooks";
import { PosShiftsPanel } from "./PosShiftsPanel";

export function PosShiftsPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;

  return (
    <div className="space-y-6">
      <PageHeader
        title="POS shifts"
        description="Open shifts are closed with a cash count, then reconciled against expected takings."
      />

      <PosShiftsPanel tenantId={tenantId} />
    </div>
  );
}
