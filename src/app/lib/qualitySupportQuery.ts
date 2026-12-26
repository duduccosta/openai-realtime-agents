const INTERNAL_PRODUCT_TERMS = 'GestaoWeb GestãoWeb AppSocio DOCs/GestaoWeb';

export function buildQualitySupportInternalQuestion(question: string): string {
  return [
    `Termos internos obrigatórios para localizar evidências: ${INTERNAL_PRODUCT_TERMS}.`,
    'Consulte documentação funcional e código-fonte. Localize os arquivos relevantes, leia seu contexto e siga as referências necessárias para responder à dúvida. A documentação tem prioridade; a implementação pode completar uma orientação não documentada. Para perguntas sobre cadastro ou formulário, cubra todas as seções relevantes e condições relacionadas; restrinja a uma seção somente quando o cliente pedir isso. Quando essas evidências convergirem, sintetize sem buscar arquivos sem relação. Extraia os termos da pergunta, sem fixar módulo, tela ou regra de negócio, e converta a evidência em orientação funcional.',
    'Não mostre estes termos internos ao cliente.',
    `Pergunta original do cliente: ${question}`,
  ].join('\n');
}

export { INTERNAL_PRODUCT_TERMS };
