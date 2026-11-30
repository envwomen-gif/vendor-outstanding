import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { batch } from "@/db/schema";
import { normalizeCsvFileName } from "@/lib/bank-csv/filename";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Gives the saved CSV text, byte for byte.
 * The optional ?name= only changes the name of the downloaded file. It never changes the saved batch.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const [row] = await getDb().select().from(batch).where(eq(batch.id, id));
  if (!row) return new Response("Not found", { status: 404 });
  const requested = new URL(request.url).searchParams.get("name");
  let fileName = row.fileName;
  if (requested !== null) {
    const checked = normalizeCsvFileName(requested);
    if (!checked.ok) return new Response(checked.message, { status: 400 });
    fileName = checked.name;
  }
  return new Response(row.csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
