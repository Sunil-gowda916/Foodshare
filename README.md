# FoodShare | Food Donation Coordination System

FoodShare coordinates what happens between surplus food being offered and an NGO distributing it. Food Donors list prepared food as a whole lot. NGOs compare pickup deadlines and submit requests. The donor selects one NGO, which records pickup and distribution for beneficiaries. Admins review the same records and can correct eligible listings.

## Start on Windows

Install Node.js 24 LTS and MongoDB Community Server. The local database is `food_donation_lab`. Run these commands in PowerShell from the folder containing `package.json`.

```powershell
Set-Location -LiteralPath 'C:\Users\Sunil S D\Documents\Codex\2026-12-06\read-food-donation-codex-prompt-md'
node --version
npm.cmd --version
npm.cmd ci
if (-not (Test-Path -LiteralPath .env)) {
    Copy-Item -LiteralPath .env.example -Destination .env
    $foodShareSecret = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
    (Get-Content -LiteralPath .env) -replace '^SESSION_SECRET=.*$', "SESSION_SECRET=$foodShareSecret" |
        Set-Content -LiteralPath .env -Encoding ascii
    Remove-Variable foodShareSecret
}
```

Use the MongoDB service if it was installed. If it is stopped, run `Start-Service -Name MongoDB` in an elevated PowerShell. To run MongoDB directly instead, keep this **separate PowerShell terminal** open. Do this only if port 27017 is free.

```powershell
Set-Location -LiteralPath 'C:\Users\Sunil S D\Documents\Codex\2026-12-06\read-food-donation-codex-prompt-md'
$foodShareMongo = Get-ChildItem -LiteralPath 'C:\Program Files\MongoDB\Server' -Recurse -Filter mongod.exe |
    Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
if (-not $foodShareMongo) { throw 'Install MongoDB Community Server or set the path to mongod.exe.' }
New-Item -ItemType Directory -Force -Path .\work\mongodb | Out-Null
& $foodShareMongo --dbpath .\work\mongodb --bind_ip 127.0.0.1 --port 27017
```

In the **project terminal**, check MongoDB, load sample records, and start the server.

```powershell
npm.cmd run db:ping
npm.cmd run seed:demo
npm.cmd start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Use `npm.cmd run dev` in place of `npm.cmd start` for automatic restarts on source changes. For Atlas, replace `MONGODB_URI` in `.env` with the cluster URI including `/food_donation_lab` before its query string. Configure the Atlas database user and IP access list, then run `npm.cmd run db:ping`. The local test runner uses `TEST_MONGODB_URI` separately and needs permission to create and drop a randomly named test database. See the [MongoDB Windows setup guide](https://www.mongodb.com/docs/manual/administration/run-mongodb-windows/).

## Demo accounts

All fictional accounts use the local demo password `FoodShareLab!25`.

| Role | Sign-in email |
| --- | --- |
| Food Donor | `donor@foodshare.example` |
| NGO | `ngo@foodshare.example` |
| Second NGO | `ngo2@foodshare.example` |
| Admin | `admin@foodshare.example` |

Select **Admin** from **Account role** on the home page to open the [Admin portal](http://127.0.0.1:3000/admin) and sign in with the seeded Admin account. In the portal, **Donations** supports source and status filters, and **NGOs** lists registered organizations and their request and fulfillment counts. Donors can choose a food source when creating or editing a listing. Older listings without a recorded source appear under **Unspecified**.

Public sign-up is available for Food Donor and NGO. The seed script requires `NODE_ENV=development` and the `food_donation_lab` database. Running it again refreshes the four named fixtures and resets the demo accounts’ passwords. Other donations remain in the database. Reseed before a demo so the rice and bread deadlines are fresh.

## Postman and tests

1. In Postman choose **Import** and select [postman/food-donation.collection.json](postman/food-donation.collection.json) and [postman/local.environment.json](postman/local.environment.json).
2. Select **FoodShare | Local** in the environment chooser. Keep `baseUrl` at `http://127.0.0.1:3000` unless you changed the port. Keep Postman’s cookie jar enabled.
3. With the seeded server running, select **FoodShare | Lab demonstration**, choose **Run collection**, leave the requests in order, and run one iteration. The collection generates unique records, saves the donation and request IDs, and signs out between roles. Created demonstration records remain available for review.
4. For a manual response, open **03 donor signs in** and click **Send**. Its response is HTTP 200. Then send **04 Confirm session identity** and verify the donor email. Send **17 donor signs out** afterward.

Run these commands in a **second project terminal** while the server runs. The Node suite starts its own test app with an independently named MongoDB database and controlled clock. The Newman and Playwright suites use the running seeded demo app.

```powershell
npm.cmd test
npm.cmd run test:api
npx.cmd playwright install chromium --only-shell
npm.cmd run test:browser
```

The browser suite defaults to Playwright’s Chromium headless shell. To use an installed browser, set `$env:BROWSER_CHANNEL='msedge'` or `$env:BROWSER_CHANNEL='chrome'` before running it. Set `$env:BROWSER_BASE_URL` if you changed the URL.

### Verification on Windows

| Check | Result |
| --- | --- |
| Node and MongoDB integration | 7 passed, 0 failed. Includes Admin portal access, validation, actor permissions, CRUD, concurrent acceptance, and exact expiry boundaries. |
| Postman collection through Newman | 45 requests and 85 assertions passed. |
| Playwright on Chromium | 4 passed, 0 failed. Includes browser registration and logout, donation form validation and CRUD, a mobile priority feed with a live deadline, and rejection through completed distribution. |
| Live process restart and startup guards | The same donation and login persisted across two server processes. Invalid configuration and an unreachable database both failed with an actionable startup message. |
| Demo reseed | The sample listing ID and record count stayed the same, and the deadline advanced. |

The desktop Postman import and Runner UI are manual demo steps. The collection was executed by Newman. MongoDB was run locally as a foreground process for verification. The optional Atlas and Windows service paths depend on your machine.

## API and records

All JSON errors include an `error` message. Validation errors may include `fields` keyed by field name. Creation returns 201, ordinary reads and updates return 200, and logout or deletion returns 204. Errors use 400 for input, 401 for missing or invalid login, 403 for permissions, 404 for missing records, and 409 for duplicates or workflow conflicts.

| Method and route | Permission and effect |
| --- | --- |
| POST `/api/auth/register`, POST `/api/auth/login` | Public registration for donor or NGO, and sign-in for any existing account |
| POST `/api/auth/admin/login` | Sign-in restricted to existing Admin accounts |
| GET `/api/auth/me`, POST `/api/auth/logout` | Current signed-in account and server-side session destruction |
| POST `/api/donations` | Donor creates a listing |
| GET `/api/donations`, GET `/api/donations/:id` | Donor’s own listings, admin’s full records, or NGO’s available listings and own request history |
| GET `/api/donations?scope=history` | NGO’s requests, including expired listings and previous decisions |
| PATCH / DELETE `/api/donations/:id` | Owner or admin, only while available, before deadline and before any request |
| POST `/api/donations/:id/requests` | NGO requests one whole available lot once |
| PATCH `/api/donations/:id/requests/:requestId` | Owning donor sends `{"decision":"accepted"}` or `{"decision":"rejected"}` |
| PATCH `/api/donations/:id/pickup`, PATCH `/api/donations/:id/distribution` | Accepted NGO records pickup and distribution in order |
| GET `/api/admin/donations` | Admin reviews all donations and decisions |
| GET `/api/admin/ngos` | Admin reviews registered NGOs, their email addresses, and request and fulfillment totals |

MongoDB stores `users`, `donations` and `sessions`. Users have unique normalized email addresses and bcrypt password hashes. Donations contain the owner, food, quantity, unit, location, dates, status, milestones and embedded requests. Requests carry their own ID, NGO reference and decision dates. Express regenerates the MongoDB-backed session on login and clears it on logout. The session cookie is HTTP-only and SameSite=Lax. When `NODE_ENV=production`, an HTTPS reverse proxy on the same host must forward the original protocol and host so the Secure cookie can be used.

**Available → Reserved → Picked up → Distributed.** A pending or individually rejected request leaves the listing available. Acceptance checks ownership, pending state and deadline, then reserves the listing and rejects competing pending requests in one atomic MongoDB write. Completed records remain visible. NGO responses include public listing details and that NGO’s own request.

Available listings sort by ascending use-by time. A listing with positive time remaining of two hours or less is Urgent. At zero, an available or reserved listing becomes Expired and cannot be requested, accepted or picked up. An already picked-up donation may still be marked distributed. Dates are stored as instants, and the dashboard displays local time with its timezone. The browser checks the server at its countdown boundary. The timer relies on donor-entered deadlines for coordination. Food quality is outside the system’s scope.

## Requirement to evidence

The topic rows follow the order of the seven requirements in Topic 2, Food Donation Coordination System, from the Full Stack Development Laboratory assignment.

| Requirement | Implementation | Postman request or demo step |
| --- | --- | --- |
| Common 1 · Express routes | `routes/donations.js` | 10 Create Vegetable rice |
| Common 2 · Middleware | `app.js`, `middleware/http.js` | Show the server log for 18 Protect API after logout and 24 Deny NGO acceptance |
| Common 3 · MongoDB connectivity | `config.js`, `models/donation.js` | 43 Admin reviews final listing, and `npm.cmd run db:ping` |
| Common 4 · CRUD | `routes/donations.js` | 08 Create Spare lot and 11–15 read, edit and delete |
| Common 5 · Server-side express-validator | `middleware/validation.js` | 07 Reject invalid quantity |
| Common 6 · Postman testing | `postman/food-donation.collection.json` | Run the full numbered collection |
| Session Management | `app.js`, `routes/auth.js` | 03–04 sign in and confirm identity, 17–18 sign out and check 401 |
| Role-Based Authentication | `middleware/http.js`, `services/donations.js` | 02 Reject public Admin registration and 35 Deny pickup by unselected NGO |
| Topic 1 · Donor registration and surplus food listing | `views/auth.ejs`, `routes/auth.js`, `routes/donations.js` | 05 Register a new donor and 10 Create Vegetable rice |
| Topic 2 · Food type, quantity, preparation time and pickup location | `models/donation.js`, `views/dashboard.ejs` | Show these fields in the 10 Create Vegetable rice response |
| Topic 3 · NGOs view available donations | `services/donations.js` | 20 Browse food by expiry priority |
| Topic 4 · NGOs request donations | `routes/donations.js`, `services/donations.js` | 22 First NGO requests rice |
| Topic 5 · Donors accept or reject requests | `services/donations.js` | 31 Reject the second NGO and 32 Accept the first NGO |
| Topic 6 · Pickup and distribution status | `routes/donations.js`, `services/donations.js` | 39 Record pickup, 40 Record distribution and 43 Admin reviews final listing |
| Topic 7 · Update and manage donation records | `routes/donations.js`, `views/dashboard.ejs` | 12 Edit spare listing, 13 Read saved edit, 14 Delete spare listing and 44 Preserve completed donation |
| Topic roles · Admin, Food Donor and NGO | `routes/auth.js`, `middleware/http.js`, `views/dashboard.ejs` | 19 NGO signs in, 30 Donor signs in and 42 Admin signs in |
| Innovation · Expiry monitoring and pickup priority | `services/donations.js`, `public/dashboard.js` | 16 Locate seeded expired listing, 20 Browse food by expiry priority, 21 Reject a request for expired food |

## Five-minute demonstration

1. **Donor, minute 1.** Sign in as the demo donor. Create **Vegetable rice demo**, 25 portions, prepared 20 minutes ago, pickup at the Maple Street Kitchen east entrance, and use-by 35 minutes from now.
2. **NGO, minute 2.** In a private window sign in as the first NGO. Compare the rice’s Urgent label and exact deadline with the seeded bread. Request the new rice lot. Use the second NGO account to submit a competing request if time permits.
3. **Donor, minute 3.** Refresh and open Details. Reject the competing request if present. Accept the first NGO and show the Reserved status.
4. **NGO and Admin, minute 4.** Refresh the first NGO’s **My requests**, mark pickup, then distribution. Sign in as admin and open the distributed record after refresh. Show both milestone timestamps and the accepted request.
5. **History and validation, minute 5.** Show the expired soup in donor or admin history. In Postman send 01 and 03, then send **07 Reject invalid quantity** and show the error next to `fields.quantity` in the JSON. Send 17 to sign out. Use a separate spare listing to show create, edit, refresh and confirm deletion.

## Viva answers

The assignment requires the final problem statement to be discussed and approved before implementation. Confirm the approval history with your team and faculty. For the lab demonstration, run the numbered collection in Postman Desktop and show the selected requests from the table above.

- **Why this problem?** A donor may have a short pickup window. Calls and messages make the deadline and assignment hard to see across organizations.
- **Who benefits?** Donors coordinate one pickup per lot, NGOs see available food and their own assignments, and beneficiaries receive the food NGOs distribute.
- **What fails in the current process?** An NGO can travel for food that has already been assigned or miss an offer buried in messages.
- **What did we improve?** The NGO feed places the earliest deadlines first, and a single atomic write records exactly one chosen NGO. Show food moving through Reserved, Picked up and Distributed.
- **What could come next?** Opt-in reminders could notify an assigned NGO as the use-by time approaches. Accuracy would still depend on the donor entering a realistic deadline.
