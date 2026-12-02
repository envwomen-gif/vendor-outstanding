import { StaffScreen } from "@/components/StaffScreen";
import { todayInIndia } from "@/lib/format";

export const dynamic = "force-dynamic";

export default function StaffPage() {
  return <StaffScreen today={todayInIndia()} />;
}
