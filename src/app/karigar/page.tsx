import { PayeeScreen } from "@/components/PayeeScreen";

export const dynamic = "force-dynamic";

export default function KarigarPage() {
  return <PayeeScreen kind="karigar" title="Karigar payments" intro="Karigar payments. The names stay. Change the date and the amounts each month, then make the bank CSV." />;
}
