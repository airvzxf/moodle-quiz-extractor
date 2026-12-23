import type { Choice, Question, QuestionOutcome, QuizDocument, QuizImage } from '@/domain/types';
import { describeWarning } from '@/shared/messages';

export interface MarkdownOptions {
  /** Detailed mode: adds technical metadata and marks what is selected with - [x]. */
  detailed: boolean;
  generatorVersion: string;
  /** ISO 8601 date written in the footer (and in the header if detailed). */
  exportedAt: string;
  /** url → path inside the folder of the ZIP ("quiz/x.png"). No entry: the URL is linked. */
  imagePaths: ReadonlyMap<string, string>;
}

const SEPARATOR = '\n\n---\n\n';

const OUTCOME_SYMBOL: Record<QuestionOutcome, string> = {
  correct: '✅',
  partial: '◐',
  incorrect: '❌',
  unanswered: '➖',
};

/** [singular, plural] for the count of the review result. */
const OUTCOME_COUNT: Record<QuestionOutcome, [string, string]> = {
  correct: ['correcta', 'correctas'],
  partial: ['parcialmente correcta', 'parcialmente correctas'],
  incorrect: ['incorrecta', 'incorrectas'],
  unanswered: ['sin contestar', 'sin contestar'],
};

const KIND_LABEL: Record<Question['kind'], string> = {
  single_choice: 'opción única',
  multiple_choice: 'opción múltiple',
  unsupported: 'no soportado',
};

/**
 * Markdown of the quiz, designed to look good when rendered (GitHub, Obsidian,
 * VS Code). Format (D25, issue #14):
 *
 *   # <title>                          ("Cuestionario Moodle" if there is none)
 *   **Curso:** … · **Unidad:** … · **Sección:** …   (only what exists; the
 *                                       section is left out if it equals the title)
 *   <details> "Datos del cuestionario"   (only detailed: origin, attempt,
 *                                       cmid, navigation, pages, total,
 *                                       date and one "Aviso" per warning)
 *   ---                                (before each question)
 *   ### <n>. <question text>
 *   ![alt](path)                       (one per image, in its own paragraph)
 *   Selecciona una opción: | Selecciona una o más opciones:
 *   - [ ] <letter>. <text> ![alt](path)   ("- [x]" if checked and detailed)
 *   <details><summary>Datos</summary>  (list: type, grade and state from
 *                                       Moodle; in detailed mode also Moodle
 *                                       type, page, instruction and images)
 *   > Generado por Quiztractor v<version> — <date>
 *
 * Review (review.php, D26, issue #11): the title ends with " — Revisión"; after
 * the context come the Moodle summary as a list and a count
 * ("**Resultado:** ✅ 2 correctas · ◐ 1 parcialmente correcta…"); each question
 * has " — <symbol> <state> (<obtained>/<maximum>)" in its title, the chosen
 * choices are always "- [x]" with ✅/❌/◐, and below, if Moodle shows them,
 * "Respuesta correcta", "Retroalimentación" and "Retroalimentación general".
 *
 * The text that comes from Moodle is escaped so that it is not read as Markdown
 * or HTML. Each value goes in its own list line or paragraph: never two lines in
 * a row that the renderer would join in one paragraph.
 */
export function renderMarkdown(doc: QuizDocument, opts: MarkdownOptions): string {
  const review = doc.kind === 'review';
  const title = escapeText(doc.title) || 'Cuestionario Moodle';
  const head = [review ? `# ${title} — Revisión` : `# ${title}`];

  const context: string[] = [];
  if (doc.course) context.push(`**Curso:** ${escapeText(doc.course)}`);
  if (doc.unit) context.push(`**Unidad:** ${escapeText(doc.unit)}`);
  if (doc.section && doc.section !== doc.title) context.push(`**Sección:** ${escapeText(doc.section)}`);
  if (context.length > 0) head.push(context.join(' · '));
  if (review) {
    if (doc.summary.length > 0) {
      head.push(doc.summary.map((r) => `- ${keyValue(escapeText(r.label), escapeText(r.value))}`).join('\n'));
    }
    const counts = (Object.keys(OUTCOME_COUNT) as QuestionOutcome[])
      .map((o) => [o, doc.questions.filter((q) => q.outcome === o).length] as const)
      .filter(([, n]) => n > 0)
      .map(([o, n]) => `${OUTCOME_SYMBOL[o]} ${n} ${OUTCOME_COUNT[o][n === 1 ? 0 : 1]}`);
    if (counts.length > 0) head.push(`**Resultado:** ${counts.join(' · ')}`);
  }

  if (opts.detailed) {
    const data = [keyValue('Origen', autolink(`${doc.source.origin}${doc.source.path}`))];
    if (doc.source.attemptId !== null) data.push(keyValue('Intento', String(doc.source.attemptId)));
    if (doc.source.cmid !== null) data.push(keyValue('Módulo (cmid)', String(doc.source.cmid)));
    data.push(keyValue('Navegación', doc.navigation === 'free' ? 'libre' : 'secuencial'));
    data.push(keyValue('Páginas exportadas', doc.pages.map((p) => p + 1).join(', ')));
    data.push(keyValue('Total de preguntas', String(doc.questions.length)));
    data.push(keyValue('Exportado', opts.exportedAt));
    for (const w of doc.warnings) data.push(keyValue('Aviso', escapeText(describeWarning(w))));
    head.push(details('Datos del cuestionario', data));
  }

  const body =
    doc.questions.length > 0
      ? doc.questions.map((q) => renderQuestion(q, opts, review)).join(SEPARATOR)
      : '_Sin preguntas._';
  const footer = `\n\n> Generado por Quiztractor v${opts.generatorVersion} — ${opts.exportedAt}\n`;
  return `${head.join('\n\n')}${SEPARATOR}${body}${footer}`;
}

function renderQuestion(q: Question, opts: MarkdownOptions, review: boolean): string {
  const blocks = [`### ${q.number}. ${escapeText(q.text)}${review ? reviewHeading(q) : ''}`];
  for (const image of q.images) blocks.push(imageMarkdown(image, opts));
  if (q.kind === 'unsupported') {
    blocks.push('_No se reconocen opciones para este tipo de pregunta._');
  } else {
    const prompt = q.kind === 'multiple_choice' ? 'Selecciona una o más opciones:' : 'Selecciona una opción:';
    blocks.push([prompt, ...q.choices.map((c) => renderChoice(c, opts, review))].join('\n'));
  }
  if (review) {
    const result: string[] = [];
    if (q.rightAnswer !== null) result.push(keyValue('Respuesta correcta', escapeText(afterLabel(q.rightAnswer))));
    const feedback = q.choices.filter((c) => c.selected && c.feedback !== null).map((c) => c.feedback!);
    if (feedback.length > 0) result.push(keyValue('Retroalimentación', escapeText(feedback.join(' '))));
    if (q.generalFeedback !== null) result.push(keyValue('Retroalimentación general', escapeText(q.generalFeedback)));
    if (result.length > 0) blocks.push(result.map((r) => `- ${r}`).join('\n'));
  }

  const data = [keyValue('Tipo', KIND_LABEL[q.kind])];
  if (q.grade !== null) data.push(escapeText(q.grade));
  if (q.state !== null) data.push(escapeText(q.state));
  if (opts.detailed) {
    data.push(keyValue('Tipo Moodle', escapeText(q.moodleType)));
    data.push(keyValue('Página', String(q.page + 1)));
    if (q.instruction !== null) data.push(keyValue('Instrucción', escapeText(q.instruction)));
    for (const image of [...q.images, ...q.choices.flatMap((c) => c.images)]) {
      data.push(keyValue('Imagen', `${escapeText(image.alt || '(sin texto alternativo)')} — ${autolink(image.url)}`));
    }
  }
  blocks.push(details('Datos', data));
  return blocks.join('\n\n');
}

function renderChoice(c: Choice, opts: MarkdownOptions, review: boolean): string {
  // In the review, what was chosen is the main content: it is always marked.
  const mark = (review || opts.detailed) && c.selected ? 'x' : ' ';
  const symbol = review && c.selected && c.outcome !== null ? OUTCOME_SYMBOL[c.outcome] : '';
  const label = [escapeText(c.text), ...c.images.map((i) => imageMarkdown(i, opts)), symbol]
    .filter((p) => p !== '')
    .join(' ');
  return label ? `- [${mark}] ${c.letter}. ${label}` : `- [${mark}] ${c.letter}.`;
}

/** " — ✅ Correcta (10.00/10.00)" from the result, the state and the grade of Moodle. */
function reviewHeading(q: Question): string {
  const parts = [q.outcome ? OUTCOME_SYMBOL[q.outcome] : '', q.state ? escapeText(q.state) : ''].filter((p) => p !== '');
  const numbers = q.grade?.match(/\d+(?:[.,]\d+)?/g) ?? [];
  if (numbers.length >= 2) parts.push(`(${numbers[0]}/${numbers[1]})`);
  else if (numbers.length === 1) parts.push(`(—/${numbers[0]})`);
  return parts.length > 0 ? ` — ${parts.join(' ')}` : '';
}

/** "La respuesta correcta es: Linux" → "Linux"; without ": ", the whole text. */
function afterLabel(text: string): string {
  const i = text.indexOf(': ');
  return i > 0 && i < 60 ? text.slice(i + 2) : text;
}

/** Collapsible block; the blank lines allow Markdown inside the HTML. */
function details(summary: string, items: string[]): string {
  return `<details><summary>${summary}</summary>\n\n${items.map((i) => `- ${i}`).join('\n')}\n\n</details>`;
}

/** "**Key:** value". `value` must already be escaped or be our own Markdown. */
function keyValue(key: string, value: string): string {
  return `**${key}:** ${value}`;
}

/** CommonMark autolink: the URL does not need escaping. */
function autolink(url: string): string {
  return `<${url.replace(/[\s<>]/g, encodeURIComponent)}>`;
}

function imageMarkdown(image: QuizImage, opts: MarkdownOptions): string {
  const path = opts.imagePaths.get(image.url);
  const target = path ? `./${path}` : image.url;
  const alt = image.alt.replace(/[\\[\]]/g, '\\$&');
  return `![${alt}](${/[\s()<>]/.test(target) ? `<${target}>` : target})`;
}

/** Escapes what CommonMark/GFM would interpret in text from Moodle. */
function escapeText(text: string): string {
  return text.replace(/[\\`*_[\]<>~]/g, '\\$&');
}
