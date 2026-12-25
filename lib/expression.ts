export const EXPRESSIONS = [
  { id: "natural", label: "Natural", note: "Follow a relaxed, everyday delivery.", stability: 0.65, style: 0.15, instruction: "Use a natural, conversational delivery with gentle variation." },
  { id: "warm", label: "Warm", note: "Friendly and reassuring.", stability: 0.45, style: 0.4, instruction: "Sound warm, friendly and reassuring, without overdoing it." },
  { id: "upbeat", label: "Upbeat", note: "Brighter and more energetic.", stability: 0.32, style: 0.65, instruction: "Sound upbeat and positive, with lively but believable vocal energy." },
  { id: "calm", label: "Calm", note: "Steady and gentle.", stability: 0.78, style: 0.2, instruction: "Use a calm, steady and gentle delivery." },
  { id: "confident", label: "Confident", note: "Clear and assured.", stability: 0.4, style: 0.5, instruction: "Sound clear and self-assured, without sounding forceful." },
  { id: "empathetic", label: "Empathetic", note: "Soft and understanding.", stability: 0.38, style: 0.55, instruction: "Sound patient, soft and understanding, especially when responding to feelings." },
  { id: "curious", label: "Curious", note: "Interested and engaged.", stability: 0.4, style: 0.55, instruction: "Sound interested and engaged, with natural curiosity." },
  { id: "serious", label: "Serious", note: "Composed and measured.", stability: 0.72, style: 0.25, instruction: "Use a composed, measured and sincere delivery." },
] as const;

export type ExpressionId = (typeof EXPRESSIONS)[number]["id"];

export function isExpression(value: string): value is ExpressionId {
  return EXPRESSIONS.some((expression) => expression.id === value);
}

export function getExpression(value: string | undefined) {
  return EXPRESSIONS.find((expression) => expression.id === value) ?? EXPRESSIONS[0];
}
