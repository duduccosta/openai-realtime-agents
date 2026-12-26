const INTERNAL_PRODUCT_TERMS = 'GestaoWeb GestãoWeb AppSocio DOCs/GestaoWeb';

export function buildQualitySupportInternalQuestion(question: string): string {
  return [
    `Termos internos obrigatórios para localizar evidências: ${INTERNAL_PRODUCT_TERMS}.`,
    'Sempre consulte documentação funcional e código-fonte. Use a inspeção composta do Hermes para buscar e ler contexto das duas fontes antes da resposta. Não fixe módulo, tela, card ou termo de negócio que o cliente não informou; extraia os termos da pergunta e converta a evidência encontrada em orientação funcional.',
    'Para perguntas sobre campos obrigatórios, cadastro, formulário ou validação, faça uma busca orientada a código: inspecione o componente frontend, schema/form rules, atributos required, validações condicionais, submit handler e validações do backend. Liste separadamente campos sempre obrigatórios, campos condicionais e campos apenas recomendados. Considere a regra encontrada no código como evidência funcional, sem revelar código ao cliente.',
    'Não diga que a informação não foi encontrada após uma busca superficial. Se a primeira evidência não bastar, faça uma segunda inspeção focada na implementação da tela e nos validadores antes de encaminhar ao atendimento humano.',
    'Não mostre estes termos internos ao cliente.',
    `Pergunta original do cliente: ${question}`,
  ].join('\n');
}

export { INTERNAL_PRODUCT_TERMS };
