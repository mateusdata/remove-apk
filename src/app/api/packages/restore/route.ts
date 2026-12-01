import { NextRequest, NextResponse } from "next/server";
import { restorePackage } from "@/lib/adb";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { serial?: string; packageName?: string };
    if (!body.serial || !body.packageName) {
      return NextResponse.json(
        { error: "Campos 'serial' e 'packageName' são obrigatórios." },
        { status: 400 },
      );
    }

    const result = await restorePackage(body.serial, body.packageName);
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao restaurar pacote.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
