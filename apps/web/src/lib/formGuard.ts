/**
 * One place that answers "why did nothing happen when I pressed send?".
 *
 * Every form on the site now carries `noValidate`: the browser's own bubble
 * ("Please select an item in the list.") is English on an Arabic page, it
 * appears far from the button, and on a required-but-empty control it stops
 * the submit before our code ever runs, so the button looks dead.
 *
 * This guard runs first, in the capture phase, before React's own submit
 * handler. It reads the same `required` / `minLength` / `type` attributes the
 * browser would have used, names the missing fields in the page's language,
 * puts the message next to the button, and stops the submit. Nothing is sent
 * with holes in it, and the person is told which field to fill.
 */

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isControl = (node: Element): node is Control =>
  node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement;

function labelOf(control: Control): string {
  const labels = control.labels;
  const first = labels && labels.length > 0 ? labels[0] : null;
  const fromLabel = first ? first.innerText : '';
  const trimmed = fromLabel.replace(/\*/g, '').trim();
  if (trimmed) return trimmed;
  // The date field keeps its three selects inside one labelled block.
  const block = control.closest('.sahl-datefield');
  const blockLabel = block?.querySelector('.sahl-datefield__label')?.textContent ?? '';
  if (blockLabel.replace(/\*/g, '').trim()) return blockLabel.replace(/\*/g, '').trim();
  const aria = control.getAttribute('aria-label');
  if (aria) return aria;
  const placeholder = control.getAttribute('placeholder');
  if (placeholder) return placeholder;
  return control.name || 'الحقل';
}

function isBlank(control: Control): boolean {
  if (control instanceof HTMLInputElement) {
    if (control.type === 'checkbox' || control.type === 'radio') return control.required && !control.checked;
    if (control.type === 'hidden') return false;
    return control.value.trim() === '';
  }
  return control.value.trim() === '';
}

export type FormProblem = {
  message: string;
  first: Control;
  /** One entry per control that is wrong, so each can be marked where it stands. */
  fields: Array<{ control: Control; message: string }>;
};

/** What is wrong with this form, in the page's language, or null. */
export function formProblem(form: HTMLFormElement, locale: 'ar' | 'en'): FormProblem | null {
  const ar = locale === 'ar';
  const missing: string[] = [];
  const wrong: string[] = [];
  const fields: Array<{ control: Control; message: string }> = [];
  let first: Control | null = null;

  for (const node of Array.from(form.elements)) {
    if (!isControl(node)) continue;
    if (node.disabled) continue;
    const empty = isBlank(node);
    if (node.required && empty) {
      missing.push(labelOf(node));
      fields.push({ control: node, message: ar ? 'الحقل ده مطلوب.' : 'This field is required.' });
      first ??= node;
      continue;
    }
    if (empty) continue;
    const min = node.getAttribute('minlength');
    if (min && node.value.trim().length < Number(min)) {
      wrong.push(ar ? `«${labelOf(node)}» محتاج ${min} حرف على الأقل.` : `"${labelOf(node)}" needs at least ${min} characters.`);
      fields.push({
        control: node,
        message: ar ? `${min} حرف على الأقل.` : `At least ${min} characters.`,
      });
      first ??= node;
      continue;
    }
    if (node instanceof HTMLInputElement && node.type === 'email' && node.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(node.value.trim())) {
      wrong.push(ar ? `«${labelOf(node)}» مش مكتوب صح.` : `"${labelOf(node)}" does not look like an email.`);
      fields.push({ control: node, message: ar ? 'اكتب بريد إلكتروني صحيح.' : 'Enter a valid email address.' });
      first ??= node;
    }
  }

  if (!missing.length && !wrong.length) return null;

  const sentences: string[] = [];
  if (missing.length) {
    sentences.push(
      ar
        ? `لسه ناقص: ${missing.join('، ')}. ${missing.length === 1 ? 'كمّله' : 'كمّلهم'} وبعدها ابعت.`
        : `Still missing: ${missing.join(', ')}. Fill ${missing.length === 1 ? 'it' : 'them'} in and send.`,
    );
  }
  sentences.push(...wrong);
  return { message: sentences.join(' '), first: first as Control, fields };
}

function noteFor(form: HTMLFormElement): HTMLElement {
  const existing = form.querySelector<HTMLElement>(':scope > .form-guard');
  if (existing) return existing;
  const note = document.createElement('p');
  note.className = 'form-guard';
  note.setAttribute('role', 'alert');
  form.appendChild(note);
  return note;
}

/** Where the sentence for one control goes: under the field, inside its shell. */
function noteUnder(control: Control): HTMLElement {
  const shell = control.closest('.sahl-field, .ops__field, label') ?? control.parentElement ?? control;
  const holder = shell instanceof HTMLElement ? shell : control.parentElement;
  const existing = holder?.querySelector<HTMLElement>(':scope > .form-guard-field');
  if (existing) return existing;
  const note = document.createElement('span');
  note.className = 'form-guard-field';
  note.setAttribute('role', 'alert');
  note.id = `guard-${control.name || Math.random().toString(36).slice(2, 8)}`;
  holder?.appendChild(note);
  return note;
}

function clear(form: HTMLFormElement) {
  form.querySelector(':scope > .form-guard')?.remove();
  form.querySelectorAll('.form-guard-field').forEach((node) => node.remove());
  for (const node of Array.from(form.elements)) {
    if (!isControl(node)) continue;
    if (node.classList.contains('is-guard-missing')) {
      node.classList.remove('is-guard-missing');
      node.removeAttribute('aria-invalid');
      node.removeAttribute('data-guard-described');
    }
  }
}

export function installFormGuard(): void {
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const locale = document.documentElement.lang === 'en' ? 'en' : 'ar';
      const problem = formProblem(form, locale);
      if (!problem) return;
      // Stop the submit before React's handler ever sees it: nothing goes out
      // with a hole in it, and no second English bubble appears.
      event.preventDefault();
      event.stopPropagation();
      /* Every wrong field is marked where it stands, with its own sentence, and
         the line at the end of the form is left for the case where a field has
         no place of its own to speak. */
      clear(form);
      for (const field of problem.fields) {
        field.control.classList.add('is-guard-missing');
        field.control.setAttribute('aria-invalid', 'true');
        const note = noteUnder(field.control);
        note.textContent = field.message;
        const describedBy = [field.control.getAttribute('aria-describedby'), note.id].filter(Boolean).join(' ');
        field.control.setAttribute('aria-describedby', describedBy);
        field.control.setAttribute('data-guard-described', 'true');
      }
      /* The line at the end keeps the names of the fields, so the summary still
         reads "still missing: the academic year, the student number". */
      noteFor(form).textContent = problem.message;
      problem.first.focus({ preventScroll: false });
    },
    true,
  );

  const forget = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const form = target.closest('form');
    if (form) clear(form);
  };
  document.addEventListener('input', forget, true);
  document.addEventListener('change', forget, true);
}
