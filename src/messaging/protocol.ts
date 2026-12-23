// Messages between the popup and the script injected into the tab. Types only.
// Everything that travels must be serializable to JSON (that is how Chrome
// serializes): that is why the ZIP travels as base64.
import type { ApplyReport, FillPlan, LineError } from '@/autofill/types';
import type { ExportWarning, PageStatus } from '@/domain/types';
import type { Locale } from '@/i18n/locale';

export type MqxRequest =
  | { type: 'mqx:status' }
  /** `locale`: language of quiz.md and of the file names. The script of the tab does not find it out by itself. */
  | { type: 'mqx:export'; detailed: boolean; generatorVersion: string; exportedAt: string; locale: Locale }
  | { type: 'mqx:preview'; answers: string }
  | { type: 'mqx:apply'; answers: string };

export type ExportReply =
  | {
      ok: true;
      fileName: string;
      zipBase64: string;
      questions: number;
      warnings: ExportWarning[];
    }
  | { ok: false; error: 'not-attempt' | 'login' | 'failed' };

export type FillReply =
  | {
      ok: true;
      parseErrors: LineError[];
      plan: FillPlan;
      /** null in 'mqx:preview' (the page is not touched). */
      report: ApplyReport | null;
    }
  | { ok: false; error: 'not-attempt' | 'login' };

export interface ReplyMap {
  'mqx:status': PageStatus;
  'mqx:export': ExportReply;
  'mqx:preview': FillReply;
  'mqx:apply': FillReply;
}

export type MqxReply = ReplyMap[keyof ReplyMap];
