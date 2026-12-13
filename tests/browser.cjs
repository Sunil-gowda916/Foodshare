const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { chromium } = require('playwright');

const baseURL = process.env.BROWSER_BASE_URL || 'http://127.0.0.1:3000';
const password = 'FoodShareLab!25';
const suffix = randomBytes(5).toString('hex');
const donorEmail = `browser-donor-${suffix}@example.test`;
const ngoEmail = `browser-ngo-${suffix}@example.test`;
const rice = `Browser vegetable rice ${suffix}`;
const spare = `Browser spare ${suffix}`;
let browser;
let donor, ngo, otherNgo, admin;

async function page(viewport) {
  const context = await browser.newContext({ baseURL, viewport });
  context.setDefaultTimeout(15000);
  return context.newPage();
}

const card = (page, name) => page.getByRole('article', { name, exact: true });
const btn = (element, name) => element.getByRole('button', { name, exact: true });
const form = (page) => page.locator('#auth-form');
const dialog = (page) => page.getByRole('dialog');

async function enterCredentials(page, email) {
  await form(page).getByLabel('Email address').fill(email);
  await form(page).getByLabel('Password').fill(password);
}

async function signIn(page, email, destination = '/dashboard') {
  await enterCredentials(page, email);
  await Promise.all([page.waitForURL(baseURL + destination), btn(form(page), 'Sign in').click()]);
  await page.locator('#donations[aria-busy="false"]').waitFor();
}

async function register(page, name, role, email) {
  await page.goto('/');
  await btn(page.locator('.auth-switch'), 'Create account').click();
  await form(page).getByLabel('Name or organization').fill(name);
  await form(page).getByLabel('Account role').selectOption(role);
  await enterCredentials(page, email);
  await btn(form(page), 'Create account').click();
  await page.getByText('Account created.', { exact: false }).waitFor();
  await signIn(page, email);
}

async function signInSeed(page, email) {
  await page.goto('/');
  await signIn(page, email);
}

async function openDonation(page, title, quantity) {
  await page.locator('#new-donation').click();
  await dialog(page).getByLabel('Food item').fill(title);
  await dialog(page).getByLabel('Quantity').fill(quantity);
  await dialog(page).getByLabel('Unit', { exact: true }).fill('portions');
  await dialog(page).getByLabel('Pickup location').fill('Browser test kitchen, east entrance');
}

async function checkVisible(locator) {
  await locator.waitFor({ state: 'visible' });
}

before(async () => {
  const channel = process.env.BROWSER_CHANNEL || 'bundled';
  browser = await chromium.launch({ channel: channel === 'bundled' ? undefined : channel, timeout: 20000 });
});

after(async () => {
  await browser?.close();
});

test('browser registration, refresh, and logout with protected API check', async () => {
  donor = await page();
  ngo = await page({ width: 390, height: 844 });
  await register(donor, 'Browser Test Kitchen', 'donor', donorEmail);
  await register(ngo, 'Browser Relief NGO', 'ngo', ngoEmail);
  await donor.reload();
  await checkVisible(donor.getByRole('heading', { name: 'My donations' }));
  assert.equal((await (await donor.request.get('/api/auth/me')).json()).user.email, donorEmail);
  await Promise.all([donor.waitForURL(baseURL + '/'), btn(donor, 'Sign out').click()]);
  assert.equal((await donor.request.get('/api/donations')).status(), 401);
  await signIn(donor, donorEmail);
});

test('donation form validation, spare CRUD and persisted edit after refresh', async () => {
  await openDonation(donor, spare, '0');
  const [validation] = await Promise.all([
    donor.waitForResponse((res) => res.url().endsWith('/api/donations') && res.request().method() === 'POST'),
    btn(dialog(donor), 'Save donation').click()
  ]);
  assert.equal(validation.status(), 400);
  await checkVisible(dialog(donor).getByText('Enter a finite quantity greater than zero.'));
  assert.equal((await (await donor.request.get('/api/donations')).json()).donations.length, 0);
  await dialog(donor).getByLabel('Quantity').fill('5');
  await btn(dialog(donor), 'Save donation').click();
  await checkVisible(card(donor, spare));
  const id = await card(donor, spare).getAttribute('data-id');
  assert.equal((await donor.request.get(`/api/donations/${id}`)).status(), 200);
  await btn(card(donor, spare), 'Edit').click();
  await dialog(donor).getByLabel('Quantity').fill('8');
  await btn(dialog(donor), 'Save donation').click();
  await checkVisible(card(donor, spare).getByText('8 portions', { exact: false }));
  await donor.reload();
  await checkVisible(card(donor, spare).getByText('8 portions', { exact: false }));
  donor.once('dialog', (confirmation) => confirmation.accept());
  await btn(card(donor, spare), 'Delete').click();
  await card(donor, spare).waitFor({ state: 'detached' });
  assert.equal((await donor.request.get(`/api/donations/${id}`)).status(), 404);
});

test('NGO mobile feed sorts deadlines, hides expired seed and refreshes at zero', async () => {
  const names = [`Browser priority rice ${suffix}`, `Browser priority bread ${suffix}`];
  const [riceFixture, breadFixture] = await Promise.all(names.map(async (food, index) => {
    const response = await donor.request.post('/api/donations', { data: {
      food, quantity: 10, unit: 'portions', pickupLocation: 'Browser test kitchen',
      preparedAt: new Date(Date.now() - 60000).toISOString(),
      useBy: new Date(Date.now() + (index === 0 ? 45 : 240) * 60000).toISOString()
    } });
    assert.equal(response.status(), 201);
    return (await response.json()).donation;
  }));
  await ngo.reload();
  const riceCard = card(ngo, riceFixture.food);
  const breadCard = card(ngo, breadFixture.food);
  await checkVisible(riceCard.getByText('Urgent'));
  await checkVisible(breadCard.getByText('Available', { exact: true }));
  const visibleNames = await ngo.getByRole('article').evaluateAll((cards) =>
    cards.map((item) => item.getAttribute('aria-label')));
  assert.ok(visibleNames.indexOf(riceFixture.food) < visibleNames.indexOf(breadFixture.food));
  assert.equal(await card(ngo, 'Tomato soup (yesterday’s listing)').count(), 0);
  assert.ok(await ngo.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  const name = `Browser deadline timer ${suffix}`;
  const response = await donor.request.post('/api/donations', { data: {
    food: name, quantity: 1, unit: 'pack', pickupLocation: 'Browser test kitchen',
    preparedAt: new Date(Date.now() - 60000).toISOString(), useBy: new Date(Date.now() + 3800).toISOString()
  } });
  assert.equal(response.status(), 201);
  await ngo.reload();
  await checkVisible(card(ngo, name));
  await card(ngo, name).waitFor({ state: 'detached' });
  await donor.reload();
  await checkVisible(card(donor, name).getByText('Expired', { exact: true }));
  for (const fixture of [riceFixture, breadFixture]) {
    assert.equal((await donor.request.delete(`/api/donations/${fixture.id}`)).status(), 204);
  }
});

test('browser donor to NGO and admin workflow with explicit rejection and milestones', async () => {
  await openDonation(donor, rice, '25');
  await dialog(donor).getByLabel('Food source').selectOption('restaurant');
  await btn(dialog(donor), 'Save donation').click();
  await checkVisible(card(donor, rice));
  await ngo.reload();
  await btn(card(ngo, rice), 'Request food').click();
  await checkVisible(ngo.getByText('Request sent.'));
  otherNgo = await page();
  await signInSeed(otherNgo, 'ngo2@foodshare.example');
  await btn(card(otherNgo, rice), 'Request food').click();
  await checkVisible(otherNgo.getByText('Request sent.'));
  await donor.reload();
  const ownerCard = card(donor, rice);
  await ownerCard.locator('summary').click();
  const rejected = ownerCard.locator('.requests li').filter({ hasText: 'Neighborhood Meals' });
  const winner = ownerCard.locator('.requests li').filter({ hasText: 'Browser Relief NGO' });
  await btn(rejected, 'Reject').click();
  await checkVisible(rejected.getByText('rejected', { exact: true }));
  await checkVisible(winner.getByText('pending', { exact: true }));
  await btn(winner, 'Accept').click();
  await checkVisible(ownerCard.getByText('Reserved', { exact: true }));
  await btn(ngo, 'My requests').click();
  const ngoCard = card(ngo, rice);
  await btn(ngoCard, 'Mark picked up').click();
  await checkVisible(ngoCard.getByText('Picked up', { exact: true }));
  await btn(ngoCard, 'Mark distributed').click();
  await checkVisible(ngoCard.getByText('Distributed', { exact: true }));
  await ngo.reload();
  await checkVisible(ngoCard.getByText('Distributed', { exact: true }));
  admin = await page();
  await admin.goto('/');
  await btn(admin.locator('.auth-switch'), 'Create account').click();
  const roleSelector = form(admin).getByLabel('Account role');
  await checkVisible(roleSelector);
  assert.deepEqual(await roleSelector.locator('option').evaluateAll((options) =>
    options.filter((option) => !option.hidden).map((option) => option.textContent.trim())),
  ['Food Donor', 'NGO', 'Admin']);
  await Promise.all([admin.waitForURL(baseURL + '/admin/sign-in'), roleSelector.selectOption('admin')]);
  await checkVisible(admin.getByRole('heading', { name: 'Admin portal' }));
  await enterCredentials(admin, donorEmail);
  await btn(form(admin), 'Sign in').click();
  await checkVisible(admin.getByText('Sign in with an Admin account to open the Admin portal.'));
  await signIn(admin, 'admin@foodshare.example', '/admin');
  await admin.reload();
  await donor.reload();
  for (const viewer of [donor, admin]) {
    const final = card(viewer, rice);
    await checkVisible(final.getByText('Distributed', { exact: true }));
    await final.locator('summary').click();
    await checkVisible(final.getByText('Picked up at', { exact: true }));
    await checkVisible(final.getByText('Distributed at', { exact: true }));
    assert.equal(await final.locator('dl time').count(), 3);
    await checkVisible(final.locator('.requests li').filter({ hasText: 'Browser Relief NGO' })
      .getByText('accepted', { exact: true }));
  }
  const filters = admin.locator('.admin-filters');
  await filters.getByLabel('Food source').selectOption('household');
  assert.equal(await card(admin, rice).count(), 0);
  await filters.getByLabel('Food source').selectOption('restaurant');
  await filters.getByLabel('Donation status').selectOption('distributed');
  await checkVisible(card(admin, rice).getByText('Restaurant'));
  await btn(admin, 'NGOs').click();
  await checkVisible(admin.getByRole('heading', { name: 'NGO directory' }));
  const ngoRow = admin.getByRole('row').filter({ hasText: ngoEmail });
  await checkVisible(ngoRow);
  assert.deepEqual((await ngoRow.getByRole('cell').allTextContents()).slice(1), ['1', '0', '1', '0', '0', '1']);
  await admin.reload();
  await checkVisible(ngoRow);
  await Promise.all([admin.waitForURL(baseURL + '/admin/sign-in'), btn(admin, 'Sign out').click()]);
  assert.equal((await admin.request.get('/api/admin/donations')).status(), 401);
});
