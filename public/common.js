'use strict';

async function api(path, method = 'GET', body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  const data = response.status === 204 ? {} : await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status, fields: data.fields });
  return data;
}

function message(element, text, failure = false) {
  element.textContent = text;
  element.hidden = !text;
  element.classList.toggle('failure', failure);
}

function fieldErrors(form, fields = {}) {
  let first;
  for (const output of form.querySelectorAll('[data-error]')) {
    const name = output.dataset.error;
    const input = form.elements.namedItem(name);
    const error = fields[name] ?? '';
    output.textContent = error;
    input.setAttribute('aria-invalid', String(Boolean(error)));
    if (error && !first) first = input;
  }
  first?.focus();
}
