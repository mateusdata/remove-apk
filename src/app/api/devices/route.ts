import { NextResponse } from "next/server";
import { listDevices } from "@/lib/adb";

export async function GET() {
  try {
    const devices = await listDevices();
    return NextResponse.json({ devices });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao listar dispositivos ADB.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
