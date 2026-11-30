import { PayeeScreen } from "@/components/PayeeScreen";

export const dynamic = "force-dynamic";

export default function PersonalPage() {
  return <PayeeScreen kind="personal" title="Personal payments" intro="Fixed monthly payments, such as rent. Change the date, check the amounts, and make the bank CSV." />;
}
