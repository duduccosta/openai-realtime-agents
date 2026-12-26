'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useEvent } from '@/app/contexts/EventContext';
import { useTranscript } from '@/app/contexts/TranscriptContext';
import { isSessionEndText, SessionSetupError } from '../lib/realtime';
import type { SessionStatus } from '../types';
import type { ConnectOptions, RealtimeSessionCallbacks } from './useRealtimeSession';

function isFinalGoodbye(text: string) {
  return isSessionEndText(text);
}

function waitForIce(pc: RTCPeerConnection, timeoutMs = 3000) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    timer = setTimeout(finish, timeoutMs);
    pc.addEventListener(
      'icegatheringstatechange',
      () => {
        if (pc.iceGatheringState === 'complete') finish();
      },
      { once: true },
    );
  });
}

export function useGptLiveSession(callbacks: RealtimeSessionCallbacks = {}) {
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sessionIdRef = useRef<string>('');
  const inputTextRef = useRef(new Map<string, string>());
  const outputTextRef = useRef(new Map<string, string>());
  const inputRowsRef = useRef(new Set<string>());
  const outputRowsRef = useRef(new Set<string>());
  const activeInputIdRef = useRef<string | null>(null);
  const activeOutputIdRef = useRef<string | null>(null);
  const lastInputDeltaAtRef = useRef(0);
  const lastOutputDeltaAtRef = useRef(0);
  const historyRef = useRef<string[]>([]);
  const backendAgentInFlightRef = useRef(false);
  const backendAgentAbortRef = useRef<AbortController | null>(null);
  const activeBackendQuestionRef = useRef('');
  const pendingBackendAgentRef = useRef<{ delegationId: string; question: string } | null>(null);
  const handledDelegationsRef = useRef(new Set<string>());
  const goodbyeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<SessionStatus>('DISCONNECTED');
  const { addTranscriptMessage, updateTranscriptMessage, updateTranscriptItem } = useTranscript();
  const { logClientEvent, logServerEvent } = useEvent();

  const updateStatus = useCallback(
    (next: SessionStatus) => {
      setStatus(next);
      callbacks.onConnectionChange?.(next);
      logClientEvent({}, next);
    },
    [callbacks, logClientEvent],
  );

  const closeConnection = useCallback(() => {
    if (goodbyeTimerRef.current) clearTimeout(goodbyeTimerRef.current);
    goodbyeTimerRef.current = null;
    dataChannelRef.current?.close();
    backendAgentAbortRef.current?.abort();
    backendAgentAbortRef.current = null;
    activeBackendQuestionRef.current = '';
    pendingBackendAgentRef.current = null;
    peerConnectionRef.current?.close();
    streamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });
    dataChannelRef.current = null;
    peerConnectionRef.current = null;
    streamRef.current = null;
    sessionIdRef.current = '';
    updateStatus('DISCONNECTED');
  }, [updateStatus]);

  const sendEvent = useCallback(
    (event: Record<string, unknown>) => {
      if (
        [
          'input_audio_buffer.clear',
          'input_audio_buffer.commit',
          'response.cancel',
          'response.create',
        ].includes(String(event.type))
      )
        return;
      const channel = dataChannelRef.current;
      if (channel?.readyState !== 'open') return;
      channel.send(JSON.stringify(event));
      logClientEvent(event);
    },
    [logClientEvent],
  );

  const queryBackendAgent = useCallback(
    async (delegationId: string, question: string, signal: AbortSignal) => {
      if (!question) {
        sendEvent({
          type: 'session.commentary.append',
          event_id: crypto.randomUUID(),
          delegation_id: delegationId,
          content: 'Não consegui ouvir a pergunta inteira. Pode repetir, por favor?',
        });
        return;
      }
      let answer = 'Não consegui consultar a orientação agora. Tente novamente em instantes.';
      try {
        const response = await fetch('/api/quality-suporte', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question,
            sessionId: sessionIdRef.current,
            history: historyRef.current.slice(-6),
          }),
          signal,
        });
        const data = (await response.json().catch(() => null)) as {
          answer?: string;
          error?: string;
        } | null;
        answer = response.ok && data?.answer ? data.answer : data?.error || answer;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        // Keep the voice session alive and report a safe retry message.
      }
      historyRef.current.push(question, answer);
      historyRef.current = historyRef.current.slice(-6);
      sendEvent({
        type: 'session.commentary.append',
        event_id: crypto.randomUUID(),
        delegation_id: delegationId,
        content: answer.slice(0, 8000),
      });
    },
    [sendEvent],
  );

  const queueBackendAgent = useCallback(
    (delegationId: string, questionOverride?: string) => {
      const question = questionOverride ?? [...inputTextRef.current.values()].at(-1)?.trim() ?? '';
      if (handledDelegationsRef.current.has(delegationId)) return;
      if (!question) return;
      handledDelegationsRef.current.add(delegationId);
      if (backendAgentInFlightRef.current) {
        pendingBackendAgentRef.current = {
          delegationId,
          question: `${activeBackendQuestionRef.current}\n\nContexto adicional informado pelo cliente: ${question}`,
        };
        return;
      }
      backendAgentInFlightRef.current = true;
      activeBackendQuestionRef.current = question;
      const controller = new AbortController();
      backendAgentAbortRef.current = controller;
      void queryBackendAgent(delegationId, question, controller.signal).finally(() => {
        if (backendAgentAbortRef.current === controller) backendAgentAbortRef.current = null;
        backendAgentInFlightRef.current = false;
        activeBackendQuestionRef.current = '';
        const pending = pendingBackendAgentRef.current;
        pendingBackendAgentRef.current = null;
        if (pending) {
          handledDelegationsRef.current.delete(pending.delegationId);
          queueBackendAgent(pending.delegationId, pending.question);
        }
      });
    },
    [queryBackendAgent],
  );

  const handleEvent = useCallback(
    (event: any) => {
      logServerEvent(event);
      const type = event?.type;
      if (type === 'session.started') {
        sendEvent({
          type: 'session.commentary.append',
          event_id: crypto.randomUUID(),
          delegation_id: null,
          content:
            'A sessão acabou de conectar. Faça imediatamente a saudação inicial ao cliente, seguindo as instruções desta sessão.',
        });
        return;
      }
      if (type === 'session.input_transcript.delta') {
        const now = Date.now();
        const id =
          event.item_id ||
          (activeInputIdRef.current && now - lastInputDeltaAtRef.current < 2000
            ? activeInputIdRef.current
            : `live-input-${crypto.randomUUID()}`);
        activeInputIdRef.current = id;
        lastInputDeltaAtRef.current = now;
        const text = `${inputTextRef.current.get(id) || ''}${event.delta || ''}`;
        inputTextRef.current.set(id, text);
        if (!inputRowsRef.current.has(id)) {
          addTranscriptMessage(id, 'user', '');
          inputRowsRef.current.add(id);
        }
        updateTranscriptMessage(id, text, false);
        return;
      }
      if (
        type === 'session.input_transcript.done' ||
        type === 'session.input_transcript.completed'
      ) {
        const id = event.item_id || activeInputIdRef.current;
        if (id) {
          const text = event.transcript || inputTextRef.current.get(id) || '[inaudível]';
          inputTextRef.current.set(id, text);
          updateTranscriptMessage(id, text, false);
          updateTranscriptItem(id, { status: 'DONE' });
        }
        activeInputIdRef.current = null;
        return;
      }
      if (type === 'session.output_transcript.delta') {
        const now = Date.now();
        const id =
          event.item_id ||
          (activeOutputIdRef.current && now - lastOutputDeltaAtRef.current < 2000
            ? activeOutputIdRef.current
            : `live-output-${crypto.randomUUID()}`);
        activeOutputIdRef.current = id;
        lastOutputDeltaAtRef.current = now;
        const text = `${outputTextRef.current.get(id) || ''}${event.delta || ''}`;
        outputTextRef.current.set(id, text);
        if (!outputRowsRef.current.has(id)) {
          addTranscriptMessage(id, 'assistant', '');
          outputRowsRef.current.add(id);
        }
        updateTranscriptMessage(id, text, false);
        if (isFinalGoodbye(text) && !goodbyeTimerRef.current)
          goodbyeTimerRef.current = setTimeout(closeConnection, 1200);
        return;
      }
      if (
        type === 'session.output_transcript.done' ||
        type === 'session.output_transcript.completed'
      ) {
        const id = event.item_id || activeOutputIdRef.current;
        if (!id) return;
        const text = event.transcript || outputTextRef.current.get(id) || '';
        updateTranscriptItem(id, { status: 'DONE' });
        if (isFinalGoodbye(text)) {
          goodbyeTimerRef.current = setTimeout(closeConnection, 1200);
        }
        activeOutputIdRef.current = null;
        return;
      }
      if (type === 'session.delegation.created' && event.delegation?.target === 'client') {
        setTimeout(() => queueBackendAgent(event.delegation.id), 350);
        return;
      }
      if (type === 'error') {
        callbacks.onConnectionError?.(event.error?.message || 'Erro na sessão GPT-Live.');
      }
    },
    [
      addTranscriptMessage,
      callbacks,
      closeConnection,
      logServerEvent,
      queueBackendAgent,
      updateTranscriptItem,
      updateTranscriptMessage,
    ],
  );

  const connect = useCallback(
    async ({ mode, rootAgent, audioElement }: ConnectOptions) => {
      if (peerConnectionRef.current) return;
      if (rootAgent.name !== 'qualitySuporte')
        throw new SessionSetupError('GPT-Live está configurado para o agente Quality Suporte.');
      updateStatus('CONNECTING');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const pc = new RTCPeerConnection();
        stream.getTracks().forEach((track) => {
          if (mode === 'pushToTalk' && track.kind === 'audio') track.enabled = false;
          pc.addTrack(track, stream);
        });
        if (audioElement)
          pc.ontrack = (event) => {
            audioElement.srcObject = event.streams[0];
          };
        const channel = pc.createDataChannel('oai-events');
        channel.onmessage = (event) => {
          try {
            handleEvent(JSON.parse(event.data));
          } catch {
            /* ignore malformed event */
          }
        };
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await waitForIce(pc);
        const sdp = pc.localDescription?.sdp || '';
        if (!sdp.includes('m=audio'))
          throw new SessionSetupError('O navegador não gerou uma faixa de áudio.');
        const response = await fetch('/api/live/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sdp,
            agent: rootAgent.name,
            voice: rootAgent.voice,
            instructions: rootAgent.instructions,
          }),
          signal: AbortSignal.timeout(45_000),
        });
        const data = (await response.json().catch(() => null)) as {
          id?: string;
          sdp?: string;
          error?: string;
        } | null;
        if (!response.ok || !data?.sdp)
          throw new SessionSetupError(data?.error || 'Não foi possível iniciar a sessão GPT-Live.');
        peerConnectionRef.current = pc;
        dataChannelRef.current = channel;
        streamRef.current = stream;
        await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        sessionIdRef.current = data.id || crypto.randomUUID();
        updateStatus('CONNECTED');
      } catch (error) {
        closeConnection();
        throw error;
      }
    },
    [closeConnection, handleEvent, updateStatus],
  );

  useEffect(
    () => () => {
      if (goodbyeTimerRef.current) clearTimeout(goodbyeTimerRef.current);
      dataChannelRef.current?.close();
      peerConnectionRef.current?.close();
      streamRef.current?.getTracks().forEach((track) => {
        track.stop();
      });
      dataChannelRef.current = null;
      peerConnectionRef.current = null;
      streamRef.current = null;
      sessionIdRef.current = '';
    },
    [],
  );

  const disconnect = useCallback(() => closeConnection(), [closeConnection]);
  const getMicrophoneTrack = useCallback(
    () =>
      peerConnectionRef.current?.getSenders().find((sender) => sender.track?.kind === 'audio')
        ?.track ?? undefined,
    [],
  );
  const muteMicrophone = useCallback(
    (muted: boolean) => {
      const track = getMicrophoneTrack();
      if (track) track.enabled = !muted;
      sendEvent({ type: muted ? 'session.input_audio.mute' : 'session.input_audio.unmute' });
    },
    [getMicrophoneTrack, sendEvent],
  );
  const setPushToTalk = useCallback(
    (enabled: boolean) => muteMicrophone(enabled),
    [muteMicrophone],
  );
  const interrupt = useCallback(() => {}, []);
  const sendUserText = useCallback(
    (text: string) => {
      const id = `live-typed-${crypto.randomUUID()}`;
      inputTextRef.current.set(id, text);
      inputRowsRef.current.add(id);
      addTranscriptMessage(id, 'user', text);
      sendEvent({
        type: 'session.thinking.append',
        delegation_id: null,
        content: `A pessoa digitou: "${text}". Responda em voz alta agora.`,
      });
    },
    [addTranscriptMessage, sendEvent],
  );

  return {
    status,
    waitingForQuiet: false,
    connect,
    disconnect,
    getMicrophoneTrack,
    sendUserText,
    sendEvent,
    setPushToTalk,
    muteMicrophone,
    interrupt,
  } as const;
}
