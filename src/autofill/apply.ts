import type { ApplyReport, FillPlan } from '@/autofill/types';

/**
 * Applies the plan on the page as a person would: for each id in `check` and
 * `uncheck`, if the `checked` state is not the wanted one, it calls
 * `input.click()` (fires the native click/input/change). It never submits the
 * form or presses buttons.
 * For each step, in order:
 * - if some <input> is missing (getElementById) or is not a radio/checkbox → failed 'missing-input', nothing is touched;
 * - if after the clicks some control is not in the requested state → failed 'not-confirmed';
 * - otherwise, the number goes to `applied`.
 */
export function applyFillPlan(doc: Document, plan: FillPlan): ApplyReport {
  const report: ApplyReport = { applied: [], failed: [] };
  for (const step of plan.steps) {
    const wanted = [
      ...step.check.map((id) => ({ id, checked: true })),
      ...step.uncheck.map((id) => ({ id, checked: false })),
    ];
    const targets = wanted.map((w) => ({ ...w, input: doc.getElementById(w.id) }));
    const allPresent = targets.every((t) => isChoiceInput(t.input));
    if (!allPresent) {
      report.failed.push({ number: step.number, reason: 'missing-input' });
      continue;
    }
    for (const t of targets) {
      const input = t.input as HTMLInputElement;
      if (input.checked !== t.checked) input.click();
    }
    const confirmed = targets.every((t) => (t.input as HTMLInputElement).checked === t.checked);
    if (confirmed) report.applied.push(step.number);
    else report.failed.push({ number: step.number, reason: 'not-confirmed' });
  }
  return report;
}

// tagName instead of instanceof: in Firefox, content scripts see the nodes
// through Xray wrappers, and instanceof across worlds is not reliable.
function isChoiceInput(el: Element | null): boolean {
  if (el === null || el.tagName !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  return type === 'radio' || type === 'checkbox';
}
