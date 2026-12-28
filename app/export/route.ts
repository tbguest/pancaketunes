import { getDataset } from "@/lib/data";
import { renderCollectionPdf } from "@/lib/export/pdf";

// Reads live data on every request. Public, like browsing.
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const { tunes, sets } = await getDataset();
  const pdf = await renderCollectionPdf(tunes, sets, new Date());

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="pancake-tunes.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
