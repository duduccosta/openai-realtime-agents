import { NextResponse } from 'next/server';
import { getModels, getVoiceApiMode } from '@/app/lib/models';

export async function GET() {
  const status: Record<string, unknown> = {
    ok: true,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    voiceApi: getVoiceApiMode(),
    models: getModels(),
  };

  return NextResponse.json(status);
}
