import { getDb } from "@/db";
import { PayeeForm, type PayeeFormRow } from "@/components/PayeeForm";
import { todayInIndia } from "@/lib/format";
import { listPayees, type PayeeKind } from "@/lib/payees";
import { listInstantParties } from "@/lib/queries";

/** Server part of the Personal and Karigar tabs. It loads the saved list and Bene Master. */
export async function PayeeScreen({ kind, title, intro }: { kind: PayeeKind; title: string; intro: string }) {
  const db = getDb();
  const [parties, saved] = await Promise.all([listInstantParties(db), listPayees(db, kind)]);
  const byName = new Map(parties.map((p) => [p.name, p]));
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

  const rows: PayeeFormRow[] = saved.map((r) => {
    const options = byName.get(r.softwareName)?.options ?? [];
    // Saved choice first, then the account with the same name, then the only account.
    const key =
      (r.bankKey !== undefined && options.some((o) => o.key === r.bankKey) ? r.bankKey : undefined) ??
      options.find((o) => norm(o.accountName) === norm(r.accountName))?.key ??
      (options.length === 1 ? options[0]?.key : undefined);
    return {
      softwareName: r.softwareName,
      bankKey: key,
      amount: r.amountPaise === 0 ? "" : String(r.amountPaise / 100),
      // Karigar lines always start not ticked and with no invoice no. The person ticks the ones to pay.
      reference: kind === "karigar" ? "" : r.reference,
      enabled: kind === "karigar" ? false : r.enabled,
    };
  });

  return (
    <>
      <h1>{title}</h1>
      <p className="muted">{intro} One paid date applies to all lines. Each line is its own line in the bank file.</p>
      {parties.length === 0 ? (
        <p className="issue warning">Bene Master is empty. Refresh it on the Bene Master screen first.</p>
      ) : (
        <PayeeForm kind={kind} parties={parties} initialRows={rows} today={todayInIndia()} />
      )}
    </>
  );
}
