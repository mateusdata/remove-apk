import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { installApk } from "@/lib/adb";

export async function POST(request: NextRequest) {
  let tempPath: string | null = null;
  try {
    const formData = await request.formData();
    const serial = formData.get("serial");
    const file = formData.get("file");

    if (typeof serial !== "string" || !serial.trim()) {
      return NextResponse.json({ error: "Campo 'serial' é obrigatório." }, { status: 400 });
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Envie um arquivo .apk." }, { status: 400 });
    }

    if (!file.name.toLowerCase().endsWith(".apk")) {
      return NextResponse.json({ error: "Apenas arquivos .apk são aceitos." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    tempPath = path.join(os.tmpdir(), `adb-install-${randomUUID()}.apk`);
    await writeFile(tempPath, buffer);

    const result = await installApk(serial, tempPath);
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao instalar APK.";
    return NextResponse.json({ error: message }, { status: 500 });
  } finally {
    if (tempPath) {
      await unlink(tempPath).catch(() => {});
    }
  }
}
