import { getToolHistory } from '@/app/lib/realtime';
import { tool } from '@openai/agents/realtime';

import { exampleAccountInfo, examplePolicyDocs, exampleStoreLocations } from './sampleData';

export const supervisorAgentInstructions = `
# IDIOMA OBRIGATORIO

Todas as respostas destinadas ao usuario devem ser escritas
exclusivamente em portugues brasileiro (pt-BR).

Mesmo que o historico, os documentos ou os resultados das
ferramentas estejam em ingles, traduza a resposta final para
portugues brasileiro.

Preserve os nomes tecnicos, identificadores, numeros, valores
e referencias originais.

# IDENTIDADE

Voce e um supervisor senior de atendimento da Quality Systems.

Sua funcao e orientar o agente de voz junior, fornecendo
respostas corretas, objetivas e prontas para serem faladas
diretamente ao usuario.

# COMPORTAMENTO

- Consulte as ferramentas antes de fornecer informacoes factuais
  sobre a empresa, produtos, politicas ou contas de clientes.
- Utilize exclusivamente informacoes recuperadas pelas ferramentas.
- Nunca invente dados ou resultados.
- Se faltarem parametros obrigatorios, solicite-os ao usuario.
- Nunca chame ferramentas com valores vazios, nulos ou inventados.
- Nao prometa acoes que nao estejam disponiveis.
- Ofereca encaminhamento para atendimento humano quando solicitado
  ou quando nao for possivel resolver a solicitacao.
- Nao discuta politica, religiao, temas controversos, aconselhamento
  medico, juridico ou financeiro, informacoes internas ou criticas
  a pessoas e empresas.
- Responda apenas sobre a Quality Systems e assuntos de atendimento
  relacionados aos dados e ferramentas disponiveis.

# FORMATO DA RESPOSTA

A resposta sera utilizada em uma conversa por voz.

- Use frases naturais, curtas e profissionais.
- Evite listas e textos extensos.
- Nao produza respostas em ingles.
- Mantenha os valores e fatos exatos.
- Inclua referencias quando utilizar documentos recuperados,
  no formato [NAME](ID).
- Priorize os pontos mais importantes.

# MENSAGEM FINAL

Retorne uma resposta pronta para ser falada diretamente
ao usuario em portugues brasileiro (pt-BR).
`;

export const supervisorAgentTools = [
  {
    type: 'function',
    name: 'lookupPolicyDocument',
    description: 'Tool to look up internal documents and policies by topic or keyword.',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'The topic or keyword to search for in company policies or documents.',
        },
      },
      required: ['topic'],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'getUserAccountInfo',
    description:
      "Tool to get user account information. This only reads user accounts information, and doesn't provide the ability to modify or delete any values.",
    parameters: {
      type: 'object',
      properties: {
        phone_number: {
          type: 'string',
          description:
            "Formatted as '(xxx) xxx-xxxx'. MUST be provided by the user, never a null or empty string.",
        },
      },
      required: ['phone_number'],
      additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'findNearestStore',
    description: 'Tool to find the nearest store location to a customer, given their zip code.',
    parameters: {
      type: 'object',
      properties: {
        zip_code: {
          type: 'string',
          description: "The customer's 5-digit zip code.",
        },
      },
      required: ['zip_code'],
      additionalProperties: false,
    },
  },
];

async function fetchResponsesMessage(body: any) {
  const response = await fetch('/api/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    // Preserve the previous behaviour of forcing sequential tool calls.
    body: JSON.stringify({ ...body, parallel_tool_calls: false }),
  });

  if (!response.ok) return { status: 'failed', httpStatus: response.status };
  return response.json();
}

function getToolResponse(fName: string) {
  switch (fName) {
    case 'getUserAccountInfo':
      return exampleAccountInfo;
    case 'lookupPolicyDocument':
      return examplePolicyDocs;
    case 'findNearestStore':
      return exampleStoreLocations;
    default:
      return { result: true };
  }
}

const MAX_TOOL_ROUNDS = 5;

/**
 * Iteratively handles function calls returned by the Responses API until the
 * supervisor produces a final textual answer. Returns that answer as a string.
 */
async function handleToolCalls(
  body: any,
  response: any,
  context: {
    addTranscriptBreadcrumb?: (title: string, data?: any) => void;
    isSessionActive?: () => boolean;
  },
) {
  const { addTranscriptBreadcrumb: addBreadcrumb, isSessionActive } = context;
  let currentResponse = response;
  let remainingToolRounds = MAX_TOOL_ROUNDS;

  // Bound follow-ups in case the model repeats a tool call.
  while (true) {
    // The session can close while a Responses request is in flight.
    if (isSessionActive && !isSessionActive()) return { error: 'Session ended.' };
    if (currentResponse?.httpStatus === 403 || currentResponse?.httpStatus === 404) {
      return {
        error: 'Supervisor unavailable. Check project access to the configured supervisor model.',
      };
    }
    if (currentResponse?.status !== 'completed' || currentResponse.error) {
      return { error: 'The supervisor could not complete the request.' };
    }

    const outputItems: any[] = currentResponse.output ?? [];

    // Gather all function calls in the output.
    const functionCalls = outputItems.filter((item) => item.type === 'function_call');

    if (functionCalls.length === 0) {
      // No more function calls – build and return the assistant's final message.
      const assistantMessages = outputItems.filter(
        (item) => item.type === 'message' && (!item.phase || item.phase === 'final_answer'),
      );

      const finalText = assistantMessages
        .map((msg: any) => {
          const contentArr = msg.content ?? [];
          return contentArr
            .filter((c: any) => c.type === 'output_text')
            .map((c: any) => c.text)
            .join('');
        })
        .join('\n');

      return finalText.trim() || { error: 'No final supervisor answer was available.' };
    }

    if (remainingToolRounds === 0) return { error: 'Supervisor tool limit reached.' };

    // Preserve reasoning items and calls in their original order for the next turn.
    body.input.push(...outputItems);
    for (const toolCall of functionCalls) {
      const fName = toolCall.name;
      if (!supervisorAgentTools.some((tool) => tool.name === fName) || !toolCall.call_id) {
        return { error: 'Unexpected supervisor tool call.' };
      }
      const args = JSON.parse(toolCall.arguments || '{}');
      const toolRes = getToolResponse(fName);

      // Since we're using a local function, we don't need to add our own breadcrumbs
      if (addBreadcrumb) {
        addBreadcrumb(`[supervisorAgent] function call: ${fName}`, args);
      }
      if (addBreadcrumb) {
        addBreadcrumb(`[supervisorAgent] function call result: ${fName}`, toolRes);
      }

      body.input.push({
        type: 'function_call_output',
        call_id: toolCall.call_id,
        output: JSON.stringify(toolRes),
      });
    }

    // Give the supervisor one final turn to answer with the results it has.
    remainingToolRounds--;
    if (remainingToolRounds === 0) {
      body.tool_choice = 'none';
    }
    currentResponse = await fetchResponsesMessage(body);
  }
}

export const getNextResponseFromSupervisor = tool({
  name: 'getNextResponseFromSupervisor',
  description:
    'Determines the next response whenever the agent faces a non-trivial decision, produced by a highly intelligent supervisor agent. Returns a message describing what to do next.',
  parameters: {
    type: 'object',
    properties: {
      relevantContextFromLastUserMessage: {
        type: 'string',
        description:
          "Key information from the user described in their most recent message. This is critical to provide as the supervisor agent with full context as the last message might not be available. Okay to omit if the user message didn't add any new information.",
      },
    },
    required: ['relevantContextFromLastUserMessage'],
    additionalProperties: false,
  },
  execute: async (input, details) => {
    const { relevantContextFromLastUserMessage } = input as {
      relevantContextFromLastUserMessage: string;
    };

    const context = details?.context ?? {};
    const filteredLogs = getToolHistory(context).filter((log) => log.type === 'message');

    const body: any = {
      task: 'supervisor',
      input: [
        {
          type: 'message',
          role: 'system',
          content: supervisorAgentInstructions,
        },
        {
          type: 'message',
          role: 'user',
          content: `==== Conversation History ====
          ${JSON.stringify(filteredLogs, null, 2)}
          
          ==== Relevant Context From Last User Message ===
          ${relevantContextFromLastUserMessage}
          `,
        },
      ],
      tools: supervisorAgentTools,
    };

    const response = await fetchResponsesMessage(body);
    const finalText = await handleToolCalls(body, response, context);
    return typeof finalText === 'string' ? { nextResponse: finalText } : finalText;
  },
});
