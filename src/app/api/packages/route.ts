import { NextRequest, NextResponse } from "next/server";
import { listPackages } from "@/lib/adb";

export async function GET(request: NextRequest) {
  const serial = request.nextUrl.searchParams.get("serial");
  if (!serial) {
    return NextResponse.json({ error: "Parâmetro 'serial' é obrigatório." }, { status: 400 });
  }

  try {
    const packages = await listPackages(serial);
    return NextResponse.json({ packages });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao listar pacotes.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
