import { NextResponse } from 'next/server';
import { getModels } from '@/app/lib/models';
import { isSameOrigin } from '../../sameOrigin';

const MAX_INSTRUCTIONS = 16_000;

export async function POST(request: Request) {
  if (!isSameOrigin(request))
    return NextResponse.json({ error: 'Same-origin request required' }, { status: 403 });

  const body = await request.json().catch(() => null);
  const rawSdp = typeof body?.sdp === 'string' ? body.sdp : '';
  const sdp = rawSdp ? (rawSdp.endsWith('\n') ? rawSdp : `${rawSdp}\r\n`) : '';
  const agent = typeof body?.agent === 'string' ? body.agent : '';
  const instructions = typeof body?.instructions === 'string' ? body.instructions.trim() : '';
  const voice = typeof body?.voice === 'string' ? body.voice.trim() : '';
  if (!sdp?.includes('m=audio') || agent !== 'qualitySuporte')
    return NextResponse.json({ error: 'Sessão GPT-Live inválida.' }, { status: 400 });
  if (instructions.length > MAX_INSTRUCTIONS)
    return NextResponse.json({ error: 'Instruções excedem o limite.' }, { status: 400 });

  const models = getModels();
  const liveInstructions = `${instructions}\n\nRegras de transporte GPT-Live: para toda dúvida técnica, delegue ao backend Quality Suporte usando a delegação pelo cliente e aguarde o resultado. Diga uma frase curta enquanto a pesquisa ocorre. Nunca invente resposta. Ao concluir o atendimento, pergunte exatamente: "Posso ajudar em mais alguma coisa?" Se o cliente disser que não precisa de mais ajuda, diga exatamente: "Atendimento encerrado. Tenha um bom dia!".`;

  try {
    const upstream = await fetch('https://api.openai.com/v1/live/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        session: {
          model: models.live,
          instructions: liveInstructions,
          audio: { output: { voice: voice || process.env.NEXT_PUBLIC_QUALITY_SUPPORT_VOICE || 'marin' } },
          delegation: { type: 'client', acknowledgement_delay_ms: 350 },
        },
        transport: { type: 'webrtc', sdp },
      }),
      signal: AbortSignal.timeout(45_000),
      cache: 'no-store',
    });
    const result = (await upstream.json().catch(() => ({}))) as {
      id?: string;
      sdp?: string;
      session?: { id?: string; sdp?: string };
      transport?: { sdp?: string };
      error?: { message?: string };
    };
    if (!upstream.ok) {
      console.error('GPT-Live session failed', upstream.status, result.error?.message || 'upstream_error');
      return NextResponse.json({ error: 'Não foi possível iniciar a sessão GPT-Live.' }, { status: upstream.status });
    }
    const answerSdp = result.transport?.sdp || result.sdp || result.session?.sdp;
    const sessionId = result.id || result.session?.id;
    if (!answerSdp)
      return NextResponse.json({ error: 'GPT-Live não retornou uma resposta de áudio válida.' }, { status: 502 });
    return NextResponse.json(
      { id: sessionId, sdp: answerSdp, models: { live: models.live } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('GPT-Live session exception', error);
    return NextResponse.json({ error: 'Não foi possível iniciar a sessão GPT-Live.' }, { status: 502 });
  }
}
