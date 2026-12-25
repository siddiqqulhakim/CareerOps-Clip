import { buildCvIngestPrompt } from './cv-prompt';
import { hasUsableText, parseCvOutput, type CvParseResult } from './cv-parser';
import { callLlm, type LlmSettings } from './llm-client';

export async function convertCvText(
  cvText: string,
  settings: LlmSettings,
  signal?: AbortSignal,
): Promise<CvParseResult> {
  if (!hasUsableText(cvText)) {
    return { kind: 'error', reason: 'unreadable' };
  }
  const reply = await callLlm(settings, buildCvIngestPrompt(cvText), signal);
  return parseCvOutput(reply);
}
