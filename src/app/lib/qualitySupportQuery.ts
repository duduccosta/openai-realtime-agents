const INTERNAL_PRODUCT_TERMS = 'GestaoWeb GestãoWeb AppSocio DOCs/GestaoWeb';

export function buildQualitySupportInternalQuestion(question: string): string {
  return [
    `Termos internos obrigatórios para localizar evidências: ${INTERNAL_PRODUCT_TERMS}.`,
    'Sempre consulte documentação funcional e código-fonte. Use a inspeção composta do Hermes para buscar e ler contexto das duas fontes antes da resposta. Não fixe módulo, tela, card ou termo de negócio que o cliente não informou; extraia os termos da pergunta e converta a evidência encontrada em orientação funcional.',
    'Não mostre estes termos internos ao cliente.',
    `Pergunta original do cliente: ${question}`,
  ].join('\n');
}

export { INTERNAL_PRODUCT_TERMS };
