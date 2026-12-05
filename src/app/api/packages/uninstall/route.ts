import { NextRequest, NextResponse } from "next/server";
import { uninstallPackage } from "@/lib/adb";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      serial?: string;
      packageName?: string;
      forceSystem?: boolean;
    };
    if (!body.serial || !body.packageName) {
      return NextResponse.json(
        { error: "Campos 'serial' e 'packageName' são obrigatórios." },
        { status: 400 },
      );
    }

    const result = await uninstallPackage(body.serial, body.packageName, Boolean(body.forceSystem));
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao desinstalar pacote.";
    const status = message.startsWith("Ação bloqueada:") ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
