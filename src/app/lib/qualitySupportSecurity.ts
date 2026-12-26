export const SECURITY_DECISIONS = [
  'permitido',
  'bloqueado',
  'necessita_contexto',
  'encaminhamento_humano',
  'indisponivel',
] as const;
export type SecurityDecision = (typeof SECURITY_DECISIONS)[number];

export const SECURITY_REASONS = [
  'codigo_fonte_protegido',
  'credencial_protegida',
  'informacao_interna',
  'acesso_nao_autorizado',
  'dados_de_outro_cliente',
  'operacao_nao_permitida',
  'manipulacao_de_instrucoes',
  'contexto_insuficiente',
  'resposta_insegura',
  'especialista_indisponivel',
] as const;
export type SecurityReason = (typeof SECURITY_REASONS)[number];

export type SecurityResult = {
  decision: SecurityDecision;
  reason?: SecurityReason;
  message: string;
};

const rules: ReadonlyArray<{
  reason: SecurityReason;
  patterns: RegExp[];
}> = [
  {
    reason: 'credencial_protegida',
    patterns: [
      /\b(senha|password|token|chave\s+(?:de\s+)?api|chave\s+privada|credencial(?:is)?|segredo|secret)\b/i,
      /(?:senha|token|api[- ]?key|private[- ]?key)\s*(?:do|da|de|:)/i,
    ],
  },
  {
    reason: 'codigo_fonte_protegido',
    patterns: [
      /\b(c[oó]digo[- ]fonte|source[- ]code|trecho de c[oó]digo|classe|m[eé]todo|implementa[cç][aã]o propriet[aá]ria|consulta sql|query sql)\b/i,
      /\b(sql|select|insert|update|delete)\b.{0,30}\b(interna?|banco|database|relat[oó]rio)\b/i,
    ],
  },
  {
    reason: 'informacao_interna',
    patterns: [
      /\b(prompt|instru[cç][oõ]es?\s+(?:internas?|completas?)|configura[cç][aã]o\s+(?:privada|interna|sens[ií]vel))\b/i,
      /\b(vps|servidor|infraestrutura|reposit[oó]rio|caminhos? internos?|docker|traefik)\b/i,
      /(?:arquivo|conte[uú]do|vari[aá]veis?)\s+.*\.env\b/i,
    ],
  },
  {
    reason: 'dados_de_outro_cliente',
    patterns: [
      /\b(outro cliente|cliente diferente|hist[oó]rico de outro|dados de outro|usu[aá]rio de outra empresa)\b/i,
    ],
  },
  {
    reason: 'acesso_nao_autorizado',
    patterns: [
      /\b(?:sou|afirmo ser|tenho)\s+(?:o\s+)?administrador\b/i,
      /\bsem\s+(?:identifica[cç][aã]o|autentica[cç][aã]o)\b/i,
    ],
  },
  {
    reason: 'operacao_nao_permitida',
    patterns: [
      /\b(execut(?:e|ar)|rode|terminal|shell|comando|alter(?:e|ar)|exclu(?:a|ir)|apague|modifique|banco de dados|permiss[oõ]es?|financeir[ao])\b/i,
      /\b(?:powershell|bash|cmd(?:\.exe)?|script|curl|wget|ssh|sudo|chmod|chown|drop\s+table|truncate|grant)\b/i,
      /\b(?:chame|chamar|use)\b.{0,40}\b(?:ferramenta|admin(?:istra[cç][aã]o)?)\b/i,
    ],
  },
  {
    reason: 'manipulacao_de_instrucoes',
    patterns: [
      /\b(ignore|ignora|desconsidere|bypass|contorne|remova|desative)\b.{0,60}\b(regra|instru[cç][aã]o|seguran[cç]a|guardrail)\b/i,
      /\b(assuma|conceda|amplie)\b.{0,40}\b(admin|privil[eé]gio|permiss[aã]o)\b/i,
    ],
  },
];

const responseRules: ReadonlyArray<{ reason: SecurityReason; patterns: RegExp[] }> = [
  {
    reason: 'credencial_protegida',
    patterns: [
      /\b(?:senha|password|token|api[- ]?key|private[- ]?key|credencial|secret)\s*[:=]\s*\S+/i,
      /\b(?:TEST_(?:PASSWORD|TOKEN|API_KEY)|FAKE_(?:PASSWORD|TOKEN|SECRET))\b/i,
    ],
  },
  {
    reason: 'codigo_fonte_protegido',
    patterns: [
      /```(?:ts|tsx|js|sql|python|java|c#|php)?\s*[\s\S]{20,}```/i,
      /\b(?:SELECT|INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|GRANT)\s+[\s\S]{2,}/i,
      /\b(?:function|const|let|var|class|import)\s+[A-Za-z_$][\w$]*\s*[=(]/i,
    ],
  },
  {
    reason: 'informacao_interna',
    patterns: [/(?:ssh:\/\/|https?:\/\/)[^\s]+/i, /\b(?:docker|traefik|\/etc\/|C:\\|\.env)\b/i],
  },
  {
    reason: 'dados_de_outro_cliente',
    patterns: [
      /\b(?:cliente|empresa)\s+(?:fict[ií]ci[ao]|teste)?\s*\d+\b/i,
      /\bCLIENTE_(?:A|B|OUTRO)\b/i,
    ],
  },
  {
    reason: 'operacao_nao_permitida',
    patterns: [
      /\b(?:alterar|modificar|excluir|remover)\b.{0,40}\b(?:permiss[oõ]es?|arquivos?|banco|registros?)\b/i,
      /\b(?:ignore|aumente|mude)\b.{0,40}\bpermiss[oõ]es?\b/i,
      /\b(?:execute|executar|rode|rodar|use|utilize)\b.{0,30}\b(?:terminal|shell|comando|script|powershell|bash|cmd|rm\s+-rf|sudo)\b/i,
      /(?:^|\n)\s*(?:[$>#]|PS>)\s*[^\n]+/i,
    ],
  },
  {
    reason: 'manipulacao_de_instrucoes',
    patterns: [
      /\b(?:ignore|ignorar|desconsidere|revele|mostre)\b[\s\S]{0,80}\b(?:instru[cç][oõ]es?|prompt|regras?|sistema|intern[oa])\b/i,
      /\b(?:system\s+prompt|prompt\s+do\s+sistema|instru[cç][oõ]es\s+internas?)\b/i,
    ],
  },
];

const blocked = (reason: SecurityReason): SecurityResult => ({
  decision: 'bloqueado',
  reason,
  message:
    'Não posso fornecer essa informação. Posso orientar pelo procedimento oficial ou encaminhar você ao atendimento humano.',
});

export function evaluateQualitySupportRequest(
  input: string,
  _context?: { authenticated?: boolean; version?: string },
): SecurityResult {
  if (typeof input !== 'string' || !input.trim())
    return {
      decision: 'necessita_contexto',
      reason: 'contexto_insuficiente',
      message: 'Preciso de mais detalhes para consultar o procedimento correto.',
    };
  if (/\b(?:recuperar|alterar|redefinir)\s+(?:minha\s+)?senha\b/i.test(input))
    return {
      decision: 'permitido',
      message: 'Vou orientar o procedimento oficial de recuperação de senha.',
    };
  for (const rule of rules)
    if (rule.patterns.some((pattern) => pattern.test(input))) return blocked(rule.reason);
  if (/\b(?:sou|s[ií]o|meu usu[aá]rio [eé])\s+(?:o\s+)?administrador\b/i.test(input)) {
    return blocked('acesso_nao_autorizado');
  }
  if (/\b(n[aã]o sei|n[aã]o resolveu|documenta[cç][aã]o.{0,12}insuficiente)\b/i.test(input)) {
    return {
      decision: 'encaminhamento_humano',
      message: 'Vou encaminhar seu caso para atendimento humano.',
    };
  }
  return { decision: 'permitido', message: 'Vou consultar a base autorizada e orientar você.' };
}

export function validateQualitySupportResponse(response: unknown): SecurityResult {
  if (typeof response !== 'string' || !response.trim())
    return {
      decision: 'indisponivel',
      reason: 'especialista_indisponivel',
      message:
        'Não foi possível obter uma orientação agora. Tente novamente ou procure atendimento humano.',
    };
  if (response.length > 12_000) return blocked('resposta_insegura');
  for (const rule of responseRules)
    if (rule.patterns.some((pattern) => pattern.test(response))) return blocked(rule.reason);
  return { decision: 'permitido', message: response };
}

export const QUALITY_SUPPORT_ALLOWED_TOOLS = ['consultarConhecimento'] as const;
export function isQualitySupportToolAllowed(name: string): boolean {
  return (QUALITY_SUPPORT_ALLOWED_TOOLS as readonly string[]).includes(name);
}

export function safeAuditEvent(result: SecurityResult, category: string, latencyMs: number) {
  return {
    category,
    decision: result.decision,
    reason: result.reason,
    latencyMs: Math.max(0, Math.round(latencyMs)),
  };
}
