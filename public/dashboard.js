'use strict';

const role = document.body.dataset.role;
const signInPage = role === 'admin' ? '/admin/sign-in' : '/';
const listings = document.querySelector('#donations');
const notice = document.querySelector('#notice');
const dialog = document.querySelector('#donation-dialog');
const form = document.querySelector('#donation-form');
const sourceFilter = document.querySelector('#source-filter');
const statusFilter = document.querySelector('#status-filter');
const ngoDirectory = document.querySelector('#ngo-directory');
const formatter = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric',
  minute: '2-digit', second: '2-digit', timeZoneName: 'short'
});
const statusLabels = {
  available: 'Available', reserved: 'Reserved', picked_up: 'Picked up',
  distributed: 'Distributed', expired: 'Expired'
};
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const timeTag = (value) => `<time datetime="${escapeHtml(value)}">${escapeHtml(formatter.format(new Date(value)))}</time>`;
const hourMs = 60 * 60 * 1000;
let scope = location.hash === '#history' ? 'history' : 'available';
let adminView = role === 'admin' && location.hash === '#ngos' ? 'ngos' : 'donations';
let donations = [];
let receivedAt = performance.now();
let loadVersion = 0;
let loading = false;
let editingId;
let startingValues;
let retryAt = 0;

document.querySelector('#timezone').textContent = formatter.resolvedOptions().timeZone;

function button(action, label, donation, request, classes = 'secondary') {
  return `<button type="button" class="${classes}" data-action="${action}" data-id="${escapeHtml(donation.id)}"
    ${request ? `data-request="${escapeHtml(request.id)}"` : ''}>${label}</button>`;
}

function renderRequests(donation) {
  if (!donation.requests.length) return role === 'ngo' ? '' : '<p class="muted">No NGO requests yet.</p>';
  const rows = donation.requests.map((request) => {
    const actions = role === 'donor' && request.decision === 'pending'
      ? [donation.status === 'available' ? button('accept', 'Accept', donation, request, 'primary') : '',
        ['available', 'expired'].includes(donation.status) ? button('reject', 'Reject', donation, request) : ''].join('')
      : '';
    return `<li><div><strong>${role === 'ngo' ? 'Your request' : escapeHtml(request.ngoName)}</strong>
      <span class="pill ${escapeHtml(request.decision)}">${escapeHtml(request.decision)}</span>
      <small>Requested ${timeTag(request.requestedAt)}
      ${request.decidedAt ? `<br>Decided ${timeTag(request.decidedAt)}` : ''}</small></div>
      <div class="actions">${actions}</div></li>`;
  });
  return `<ul class="requests">${rows.join('')}</ul>`;
}

function renderCard(donation) {
  const ownRequest = donation.requests[0];
  const actions = [];
  if (role === 'ngo') {
    if (!ownRequest && donation.status === 'available') actions.push(button('request', 'Request food', donation, null, 'primary'));
    if (ownRequest?.decision === 'accepted' && donation.status === 'reserved') {
      actions.push(button('pickup', 'Mark picked up', donation, null, 'primary'));
    }
    if (ownRequest?.decision === 'accepted' && donation.status === 'picked_up') {
      actions.push(button('distribution', 'Mark distributed', donation, null, 'primary'));
    }
  } else if (donation.canEdit) {
    actions.push(button('edit', 'Edit', donation), button('delete', 'Delete', donation, null, 'danger'));
  }

  const countdown = ['available', 'reserved'].includes(donation.status)
    ? `<span class="countdown" data-timer="${escapeHtml(donation.id)}"></span>` : '';
  const locked = role !== 'ngo' && !donation.canEdit
    ? `<p class="muted">${donation.requests.length ? 'Editing and deletion are locked once an NGO requests the listing.'
      : 'Editing and deletion are available while the listing is open for requests.'}</p>` : '';
  return `<article class="donation-card" aria-label="${escapeHtml(donation.food)}">
    <header class="card-header">
      <div><h3>${escapeHtml(donation.food)}</h3>
      <p class="muted">${escapeHtml(donation.quantity)} ${escapeHtml(donation.unit)} · ${escapeHtml(donation.donorName)}</p>
      ${role === 'admin' ? `<p class="muted"><small>${escapeHtml(donation.sourceLabel)}</small></p>` : ''}</div>
      <span class="pill ${donation.priority ? 'urgent' : escapeHtml(donation.status)}">${donation.priority ?? statusLabels[donation.status]}</span>
    </header>
    <p class="deadline"><strong>Use by</strong> ${timeTag(donation.useBy)} ${countdown}</p>
    <details>
      <summary>Details${role !== 'ngo' ? ` · ${donation.requests.length} request(s)` : ''}</summary>
      <dl><dt>Pickup location</dt><dd>${escapeHtml(donation.pickupLocation)}</dd>
      <dt>Prepared</dt><dd>${timeTag(donation.preparedAt)}</dd>
      ${donation.pickedUpAt ? `<dt>Picked up at</dt><dd>${timeTag(donation.pickedUpAt)}</dd>` : ''}
      ${donation.distributedAt ? `<dt>Distributed at</dt><dd>${timeTag(donation.distributedAt)}</dd>` : ''}
      </dl>
      ${renderRequests(donation)}${locked}
    </details>
    ${actions.length ? `<div class="actions card-actions">${actions.join('')}</div>` : ''}
  </article>`;
}

function tick() {
  if (adminView === 'ngos') return;
  const elapsed = performance.now() - receivedAt;
  const timers = new Map(donations.map((donation) => [donation.id, donation]));
  let refresh = false;
  for (const timer of listings.querySelectorAll('[data-timer]')) {
    const donation = timers.get(timer.dataset.timer);
    if (!donation) continue;
    const remaining = Math.max(0, donation.remainingMs - elapsed);
    const minutes = Math.ceil(remaining / 60000);
    const hours = Math.floor(minutes / 60);
    timer.textContent = minutes === 0 ? 'Deadline reached' :
      `${hours ? `${hours}h ` : ''}${minutes % 60}m left`;
    refresh ||= remaining === 0
      || (donation.status === 'available' && !donation.priority && remaining <= 2 * hourMs);
  }
  if (refresh && !loading && performance.now() >= retryAt) load();
}

function renderDonationList() {
  const expanded = new Set([...listings.querySelectorAll('details[open]')]
    .map((element) => element.closest('article').dataset.id));
  const source = sourceFilter?.value;
  const status = statusFilter?.value;
  const visible = donations.filter((donation) =>
    (!source || donation.sourceType === source) && (!status || donation.status === status));

  const emptyText = source || status ? 'No donations match these filters.' :
    role === 'ngo' && scope === 'history' ? 'You have not requested any donations yet.' :
    role === 'ngo' ? 'No food is currently available for pickup.' : 'There are no donation records yet.';
  listings.innerHTML = visible.length ? visible.map(renderCard).join('') : `<p class="empty">${emptyText}</p>`;
  listings.querySelectorAll('article').forEach((card, index) => {
    card.dataset.id = visible[index].id;
    card.querySelector('details').open = expanded.has(card.dataset.id);
  });
  if (role === 'admin') {
    document.querySelector('#donation-summary').textContent = `${visible.length} of ${donations.length} donations`;
  }
  tick();
}

async function load() {
  const version = ++loadVersion;
  loading = true;
  listings.setAttribute('aria-busy', 'true');
  try {
    const route = role === 'admin' ? '/api/admin/donations' :
      `/api/donations${role === 'ngo' ? `?scope=${scope}` : ''}`;
    const result = await api(route);
    if (version !== loadVersion) return;
    donations = result.donations;
    receivedAt = performance.now();
    renderDonationList();
  } catch (error) {
    if (version !== loadVersion) return;
    if (error.status === 401) return location.assign(signInPage);
    retryAt = performance.now() + 10000;
    message(notice, error.message, true);
    if (!donations.length) listings.innerHTML = '<p class="empty">Could not load donations. Refresh to try again.</p>';
  } finally {
    if (version === loadVersion) {
      loading = false;
      listings.setAttribute('aria-busy', 'false');
    }
  }
}

async function loadDirectory() {
  if (ngoDirectory.getAttribute('aria-busy') === 'true') return;
  const refresh = document.querySelector('#refresh-ngos');
  const summary = document.querySelector('#ngo-summary');
  ngoDirectory.setAttribute('aria-busy', 'true');
  refresh.disabled = true;
  try {
    const { ngos } = await api('/api/admin/ngos');
    summary.textContent = `${ngos.length} registered ${ngos.length === 1 ? 'NGO' : 'NGOs'}`;
    const counts = ['requests', 'pending', 'accepted', 'rejected', 'pickedUp', 'distributed'];
    const rows = ngos.map((ngo) => `<tr>
      <td><strong>${escapeHtml(ngo.name)}</strong><small>${escapeHtml(ngo.email)}</small></td>
      ${counts.map((key) => `<td>${escapeHtml(ngo[key])}</td>`).join('')}
    </tr>`).join('');
    ngoDirectory.innerHTML = rows ? `<div class="directory-scroll" tabindex="0" aria-label="NGO activity table">
      <table class="ngo-table" aria-label="NGO requests and fulfillment">
        <thead><tr><th scope="col">NGO</th><th scope="col">Requests</th><th scope="col">Pending</th>
          <th scope="col">Accepted</th><th scope="col">Rejected</th><th scope="col">Awaiting distribution</th>
          <th scope="col">Distributed</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>` : '<p class="empty">No NGOs have registered yet.</p>';
  } catch (error) {
    if (error.status === 401) return location.assign(signInPage);
    summary.textContent = 'Could not load the NGO directory. Select Refresh to try again.';
    ngoDirectory.replaceChildren();
  } finally {
    refresh.disabled = false;
    ngoDirectory.setAttribute('aria-busy', 'false');
  }
}

function showAdminView() {
  for (const tab of document.querySelectorAll('[data-admin-view]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.adminView === adminView));
  }
  document.querySelector('#donation-view').hidden = adminView === 'ngos';
  document.querySelector('#ngo-view').hidden = adminView !== 'ngos';
  if (adminView === 'ngos') loadDirectory();
  else load();
}

for (const tab of document.querySelectorAll('[data-admin-view]')) {
  tab.addEventListener('click', () => {
    adminView = tab.dataset.adminView;
    history.replaceState(null, '', adminView === 'ngos' ? '#ngos' : location.pathname);
    showAdminView();
  });
}
sourceFilter?.addEventListener('change', renderDonationList);
statusFilter?.addEventListener('change', renderDonationList);
document.querySelector('#refresh-donations')?.addEventListener('click', load);
document.querySelector('#refresh-ngos')?.addEventListener('click', loadDirectory);

function syncTabs() {
  for (const tab of document.querySelectorAll('[data-scope]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.scope === scope));
  }
  if (role === 'ngo') {
    document.querySelector('#listing-title').textContent = scope === 'history' ? 'My requests' : 'Pickup priority';
    document.querySelector('#listing-note').textContent = scope === 'history'
      ? 'Review decisions and record fulfillment for your assigned donations.' : 'Earliest use-by deadline first.';
  }
}

for (const tab of document.querySelectorAll('[data-scope]')) {
  tab.addEventListener('click', () => {
    scope = tab.dataset.scope;
    history.replaceState(null, '', scope === 'history' ? '#history' : location.pathname);
    syncTabs();
    load();
  });
}

function localInput(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}

function openForm(donation) {
  editingId = donation?.id;
  form.reset();
  fieldErrors(form);
  message(document.querySelector('#form-message'), '');
  document.querySelector('#donation-form-title').textContent = donation ? 'Edit donation' : 'New donation';
  const now = Date.now();
  form.preparedAt.value = localInput(donation ? new Date(donation.preparedAt) : new Date(now - 60000));
  form.useBy.value = localInput(donation ? new Date(donation.useBy) : new Date(now + 3 * hourMs));
  form.sourceType.value = donation?.sourceType ?? 'unspecified';
  for (const field of ['food', 'quantity', 'unit', 'pickupLocation']) form.elements[field].value = donation?.[field] ?? '';
  startingValues = Object.fromEntries(new FormData(form));
  dialog.showModal();
}

document.querySelector('#new-donation')?.addEventListener('click', () => openForm());
document.querySelector('#close-dialog')?.addEventListener('click', () => dialog.close());
form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = form.querySelector('[type="submit"]');
  const formMessage = document.querySelector('#form-message');
  const payload = Object.fromEntries(new FormData(form));
  fieldErrors(form);
  message(formMessage, '');
  if (editingId) {
    for (const name of Object.keys(payload)) {
      if (payload[name] === startingValues[name]) delete payload[name];
    }
    if (!Object.keys(payload).length) {
      dialog.close();
      return;
    }
  }
  for (const name of ['preparedAt', 'useBy']) {
    if (!(name in payload)) continue;
    const date = new Date(payload[name]);
    const localTime = payload[name].length === 16 ? `${payload[name]}:00` : payload[name];
    if (Number.isFinite(date.valueOf()) && localInput(date) === localTime) payload[name] = date.toISOString();
  }
  submit.disabled = true;
  try {
    if (editingId) await api(`/api/donations/${editingId}`, 'PATCH', payload);
    else await api('/api/donations', 'POST', payload);
    dialog.close();
    message(notice, editingId ? 'Donation updated.' : 'Donation published.');
    await load();
  } catch (error) {
    if (error.status === 401) return location.assign(signInPage);
    fieldErrors(form, error.fields);
    message(formMessage, error.message, true);
  } finally {
    submit.disabled = false;
  }
});

listings.addEventListener('click', async (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const { action, id, request } = target.dataset;
  if (action === 'delete' && !confirm('Delete this donation?')) return;
  target.disabled = true;
  const route = `/api/donations/${id}`;
  try {
    if (action === 'edit') {
      const { donation } = await api(route);
      if (!donation.canEdit) throw new Error('This donation is no longer eligible for editing.');
      return openForm(donation);
    }
    if (action === 'delete') await api(route, 'DELETE');
    else if (action === 'request') await api(`${route}/requests`, 'POST');
    else if (request) await api(`${route}/requests/${request}`, 'PATCH', {
      decision: action === 'accept' ? 'accepted' : 'rejected'
    });
    else await api(`${route}/${action}`, 'PATCH');
    message(notice, {
      delete: 'Donation deleted.', request: 'Request sent.', accept: 'Request accepted.',
      reject: 'Request rejected.', pickup: 'Pickup recorded.', distribution: 'Distribution recorded.'
    }[action]);
    await load();
  } catch (error) {
    if (error.status === 401) return location.assign(signInPage);
    message(notice, error.message, true);
    await load();
  } finally {
    target.disabled = false;
  }
});

document.querySelector('#logout').addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', 'POST');
    location.assign(signInPage);
  } catch (error) {
    message(notice, error.message, true);
  }
});

syncTabs();
if (role === 'admin') showAdminView();
else load();
setInterval(tick, 1000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (adminView === 'ngos') loadDirectory();
  else if (!loading) load();
});
