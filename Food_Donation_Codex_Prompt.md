# Build the Food Donation Coordination System

## 1. Assignment and outcome

Act as the full-stack developer for our college Full Stack Development Laboratory project. Implement and run the application in the current project folder. Start by inspecting the folder. Reuse compatible work and preserve unrelated files. Continue through implementation, setup, tests and handoff. The team will issue this build prompt after discussing the final problem statement and obtaining faculty approval, as required by the assignment.

The problem is that individuals, restaurants and organizations have surplus food, but NGOs coordinating pickups through calls and messages can miss a time-sensitive offer or travel for a donation already assigned to someone else. Build a web application where a Food Donor lists food, an NGO requests it, the donor chooses a request, and the selected NGO records pickup and distribution. People receiving food are the beneficiaries. The application has three account roles: Food Donor, NGO and Admin.

Source of requirements, if attached: “FSD Open Ended Societal Problem Statements (1).docx”, page 2 (common rules), page 3 (topic 2), pages 18–19 (innovation and external viva). The six common requirements are Express.js routes, middleware, MongoDB connectivity, CRUD, server-side express-validator and Postman testing and demonstration. The two selected lab concepts are Session Management and Role-Based Authentication. The team’s proposed innovation is expiry monitoring with earliest-deadline-first pickup priority. The technical choices and thresholds below are implementation decisions for this lab.

## 2. Local setup and architecture

Build a student-readable JavaScript project that runs on Windows from a single project root. For a fresh folder, use Node.js LTS, Express, EJS, CSS, Mongoose, express-validator, express-session, connect-mongo and a password-hashing library. Serve the pages and JSON API from the same Express app so the browser and Postman exercise the same session and business rules. Use browser fetch for form actions and dashboard updates. Use a small folder structure: app entry point, models, routes, middleware, business logic, views, public assets, scripts, tests and postman. Keep the workflow usable locally without external services beyond MongoDB.

Provide package.json, package-lock.json, .gitignore and .env.example with PORT, MONGODB_URI and SESSION_SECRET. Allow a local MongoDB Community instance at mongodb://127.0.0.1:27017/food_donation_lab. Offer an Atlas URI as an alternative. Document how to confirm MongoDB is reachable and how to generate a local session secret. Fail at startup with an actionable message when configuration or MongoDB is unavailable. Exclude real credentials and generated session secrets from version control.

Provide npm scripts for start, dev, seed:demo, test and test:api. Make the demo seed repeatable using fictional records, with sample deadlines relative to the seed time. Restrict demo seeding to a development database, and keep tests in an independent test database. Document how to sign in to each seeded role locally. In the README, give exact PowerShell steps from the folder containing package.json: verify prerequisites, install with npm ci, copy .env.example to .env, configure it, start MongoDB, seed, start the app, open the local URL and run tests. Clearly label commands that need a second terminal.

## 3. Records, roles and pages

Use MongoDB for users, donations, requests and sessions. For a simple local implementation, store the small set of requests inside each donation document so assigning one NGO and closing competing requests can be a single atomic document update.

- User: name or organization name, normalized unique email, password hash and role. Public signup offers Food Donor and NGO. Create the administrator through the local setup script. Never accept admin access through public registration or profile updates.
- Donation: donor ID, food type or item name, positive quantity and explicit unit, preparation date and time, pickup location, donor-entered use-by deadline, lifecycle status, requests, pickup timestamp, distribution timestamp, and creation/update timestamps. Store dates as instants, show local time with a timezone label, and convert browser date inputs consistently.
- Request: ID, NGO ID, donation association, pending/accepted/rejected decision, request time and decision time. Allow one request per NGO per donation. One listing is one whole lot for one NGO.
- Food Donor dashboard: register/login, create a donation, list and view own records, edit/delete eligible records, review requesting NGOs, accept one or reject individual requests, and track fulfillment.
- NGO dashboard: register/login, browse available donations in pickup-priority order, see food details and time remaining, request food, see own decisions, mark accepted food picked up, then mark it distributed.
- Admin dashboard: sign in, inspect all donations and requests, correct eligible donation details and delete eligible listings. Preserve completed records for review. The donor decides who receives their listing.
- Use a responsive layout with labeled forms, clear quantities and units, readable status text, validation beside the relevant fields, useful empty states and confirmation before deletion. Refreshing a page must reproduce its state from the backend. Give every visible primary action a working endpoint.

## 4. Workflow and innovation

1. An owner creates an Available donation. Several NGOs can request it. A pending request leaves the listing available to others. Rejecting one request leaves other requests untouched.
2. Accepting a pending request on an available, unexpired donation sets the listing to Reserved, accepts the chosen request and rejects the other pending requests in the same atomic write. Concurrent accept attempts must produce only one winner. Bind the donor identity to the stored owner on the server.
3. Only the accepted NGO may move Reserved → Picked up → Distributed, in order. Record and display each timestamp. The donor and admin can follow progress on their respective dashboards.
4. For straightforward CRUD, allow an owner or admin to edit or delete an available listing with no requests. Once a request exists, lock those mutations and explain the reason in the UI. Demonstrate edit and delete on a spare listing. Keep decision and fulfillment actions separate from generic edits.
5. Implement expiry monitoring using the donor-entered use-by timestamp and server time. Among available, unexpired listings, sort by ascending deadline. Label remaining time of two hours or less as “Urgent” and more than two hours as “Available”. Show the exact deadline as well as the label. At the deadline, show “Expired” for uncollected food, remove it from the NGO browse list, and block new requests, acceptance and pickup even through direct API calls. An already picked-up record can still record actual distribution. Retain expired records and previous decisions in history. Expiry can be computed on read and checked on every mutation. Recheck the server when the timer reaches zero on an open screen. These deadlines express donor-supplied timing for coordination. Do not infer food quality from a timer.
6. Demonstrate the innovation with otherwise comparable listings: for example, rice due in 45 minutes, bread due in four hours and an expired listing. Expected NGO view: rice first with an Urgent label, bread second, expired listing absent. Direct requests for the expired listing return a conflict. Use controlled timestamps for boundary tests so the demo is repeatable.

## 5. Routes, sessions and validation

Use these routes or equivalent clearly documented names. Apply the same ownership, role, validation and transition checks regardless of which page or client sends a request.

| Method and path | Purpose |
| --- | --- |
| POST /api/auth/register, POST /api/auth/login | Public registration and session login |
| GET /api/auth/me, POST /api/auth/logout | Restore the signed-in user on refresh and destroy the session |
| POST /api/donations | Donor creates a listing |
| GET /api/donations, GET /api/donations/:id | List and detail scoped to the signed-in role; support the NGO available feed and own request history |
| PATCH /api/donations/:id, DELETE /api/donations/:id | Owner or admin edits or deletes an eligible listing |
| POST /api/donations/:id/requests | NGO requests the whole listing |
| PATCH /api/donations/:id/requests/:requestId | Owning donor accepts or rejects a pending request |
| PATCH /api/donations/:id/pickup, PATCH /api/donations/:id/distribution | Accepted NGO records the two milestones |
| GET /api/admin/donations | Admin reviews all records and decisions |

Implement request logging without credentials, JSON body parsing, session loading, authentication, role and ownership checks, validation and centralized error handling. Store sessions in MongoDB. Regenerate the session on login, use an HTTP-only session cookie, configure SameSite and production HTTPS settings, and destroy the server session and clear the cookie on logout. Use the session identity for donor and NGO IDs and enforce roles on the server. Scope NGO responses to public listing fields and that NGO’s own requests.

Use express-validator on incoming inputs, including IDs, emails, allowed roles and actions, finite positive quantities, required unit and location, valid preparation time and a use-by deadline later than preparation and still in the future when posting. Reject future preparation times for already-prepared food. Whitelist editable fields. Return consistent JSON: 201 for creation, 200 or 204 for successful updates/deletes, 400 for invalid inputs, 401 for no valid session, 403 for prohibited actions, 404 for missing records and 409 for duplicates or workflow conflicts. Display meaningful API errors in the frontend.

## 6. Postman demonstration and acceptance tests

Deliver an importable Postman collection and a local environment template with baseUrl. Include a numbered, runnable collection flow, example bodies, status and response assertions, and scripts to capture generated donation and request IDs. Use the cookie jar for sessions. Switch roles explicitly by logging out and back in. Generate unique test data per run and keep the demonstration repeatable. Document exactly how to import both files, select the environment, run the collection and show one response manually. Wire test:api to run the collection against a running local server, for example via Newman.

Verify these outcomes. For each, report an actual result or the exact blocker:

- Register a donor and an NGO, log in, refresh a protected page, confirm the same session, log out, then confirm the same client receives 401 from a protected API. Attempt public Admin registration and confirm it fails.
- Create, read, edit and delete a spare donation through the API and UI; confirm the saved edit after a refresh and the deleted record returns 404. Restart the app and verify that a retained donation remains in MongoDB.
- Submit a form and a direct API request with invalid quantity or date. Show the field error and verify that no invalid record was inserted.
- Show the donor, NGO and admin dashboards using realistic fictional records. Test that an NGO cannot accept, a second donor cannot modify the first donor’s record, and an unrelated NGO cannot record pickup or see private competing requests.
- Demonstrate explicit rejection on one request and acceptance on another. Also try two competing accept calls for one donation; exactly one may succeed. Verify duplicate requests, expired requests and attempts to distribute before pickup are rejected.
- Run the accepted NGO’s pickup and distribution flow in the browser. Show the donor and admin seeing the same final state, both timestamps and the winning request after refresh.
- Demonstrate urgency ordering and the exact two-hour and zero-time boundaries. Verify a reservation that expires before pickup cannot be collected through the API.
- Run the available automated tests and Postman collection. Smoke-test the browser workflow when a browser is available. Keep automated, browser and manual results distinct. Never report an unexecuted test as passing.

## 7. Submission and viva handoff

Deliver the runnable source and a concise README with the problem, users, prerequisites, exact setup commands, demo accounts or how to create them, route table, database design, role permissions, state transitions, expiry rule and limitations. Add a compact requirement-to-evidence table mapping each of the six common requirements, both selected concepts, all seven topic-specific requirements and the innovation to a page, route or middleware file plus a named Postman request or demonstration step.

Include a five-minute demo script: donor lists 25 portions of vegetable rice with a pickup location; NGO compares deadlines and requests it; donor reviews requests and chooses one; selected NGO confirms pickup and distribution; admin verifies the record. Show an expired item in donor/admin history and one server-side validation failure in Postman. Use a separate spare record for CRUD deletion.

Prepare brief viva answers covering (1) why we chose this problem, (2) who benefits, (3) what fails in the current manual process, (4) what our implemented feature improves and how to show it, and (5) one future improvement, such as opt-in pickup reminders. Explain one real limitation, such as reliance on donors entering accurate deadlines. Base every implemented-feature claim on working evidence.

At handoff, give the exact project root, PowerShell startup sequence, local URL, Postman file paths, actual test counts and unresolved items. If the environment blocks MongoDB, a browser or Postman execution, finish the independent work, say precisely what you verified and give the command to reproduce the remaining check.
