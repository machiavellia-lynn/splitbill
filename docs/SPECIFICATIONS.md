# SplitBill — Specifications

Tamkang University
Network-Based Application Design (115netprg)
Term Project Specification
SplitBill: Shared Expense and Debt Simplification for Friends and Roommates
Group
yteam
Member
413855726 劉霞通
Member
413855619 卓府廣
Member
413855569 吳成光
Member
413855643 林神明
Member
413856229 王揚鈿
Due date
Thursday, November 26, 2026
1. Title of the Web Application
SplitBill: Shared Expense and Debt Simplification for Friends and Roommates
2. Purpose / Objectives
When friends eat out together, travel together, or share a dormitory, one person often pays first and the cost must be divided later. In practice this is calculated manually in a chat application: the total is hard to divide when some members did not share every item, small debts in many directions become confusing, and people forget who has already paid. SplitBill records every shared expense once and calculates the rest automatically.
Objectives:
Record shared expenses in one place: one group for one occasion (a dinner, a trip, a dormitory), with every expense, its payer, and its date.
Support fair splitting: an expense can be split in two simple ways: equally among the members, or by custom amounts typed in manually for each member.
Show clear balances: for every member the application shows how much they paid, how much is their share, and their net balance (positive = they should receive money, negative = they owe money).
Simplify debts: instead of many small debts in many directions, the application calculates the smallest practical set of transfers that makes everyone settled.
Record settlements: when a member actually pays their debt, it is recorded as a settlement, so the group has a history of who paid whom, and when.
Use one currency only: all groups use New Taiwan Dollars (NT$). There is no currency conversion, which keeps the calculation simple and exact.
Demonstrate network programming: the browser client and the Electron client communicate with one server through the same REST API over HTTP with JSON, authenticated with JWT.
Worked example (used in the endpoint examples in Section 6):
A group of 4 members has three expenses, all split equally: Lin pays NT$1,500 for dinner, member A pays NT$400 for a taxi, and member B pays NT$500 for drinks. The total is NT$2,400, so each member's share is NT$600. Net balances: Lin +NT$900 (should receive), A −NT$200, B −NT$100, C −NT$600. SplitBill simplifies this to only three transfers: C → Lin NT$600, A → Lin NT$200, B → Lin NT$100.
3. System Overview
Server: Node.js + Express REST API, with a relational database (SQLite for development). Passwords are stored hashed (bcrypt); authentication uses JSON Web Tokens (JWT). All balance and debt-simplification calculations are performed on the server, so every client shows the same result.
Browser client: HTML / CSS / JavaScript (single-page application) served by the same server.
Electron client: the same web UI packaged as a desktop application, plus local features through IPC (see Section 5). The renderer process never accesses Node.js directly; it calls the main process through a preload script using contextBridge and ipcRenderer.invoke().
Data format: JSON for all requests and responses. All data is typed in manually by the user in a form; the application does not scan or read receipts.
Currency: TWD (NT$) only. All amount fields are integers.
4. Functions — Browser Client
Register / Login / Logout: create an account, log in, receive a JWT, and log out.
Profile: view and edit display name; view the groups the user belongs to and the user's total balance across all groups.
Groups: create a group (name, description, occasion type: meal / trip / dormitory / other), edit a group, and invite members by student ID or e-mail. The group's currency is fixed to NT$.
Expenses: add, edit, and delete an expense: title, amount (NT$), who paid (payer), date, category (food, transport, accommodation, entertainment, shopping, other), and an optional note. All data is entered manually by typing in a form.
Split methods: for each expense choose one of two methods: (1) Equal, divided equally among the selected members; (2) Custom amounts, the user types each member's exact NT$ amount manually. The server checks that the custom amounts add up to the total amount.
Balances dashboard: per group, a table of each member's total paid, total share, and net balance, plus the group's total spending.
Suggested settlements: a list of transfers in the form 'A pays B NT$600' calculated by the debt-simplification function.
Record a settlement: mark a suggested transfer (or a custom amount) as paid, with method (cash / bank transfer / LINE Pay / other) and date.
History & filters: expense history per group, filterable by category, member, and date range; settlement history.
Group summary: total spending per category and per month for the group.
5. Functions — Electron Client (Desktop)
The Electron client includes all browser-client functions above, plus the following local functions. Each one is implemented with IPC: the renderer sends a request on a named channel through the preload bridge, the main process performs the local operation, and the result is returned with ipcMain.handle().
IPC Channel
Direction
Local Resource / Purpose
log:append
Renderer → Main
Append one line to the local activity log file (fs.appendFile).
log:open-folder
Renderer → Main
Open the folder containing the log files in the OS file manager (shell.openPath).
export:save-report
Renderer → Main
Show the native save dialog (dialog.showSaveDialog) and write the group's settlement report as a simple local CSV text file (fs.writeFile).
draft:get / draft:set
Renderer ↔ Main
Store an unfinished expense as a local draft file, so it is not lost if the app is closed or the network is offline.
cache:get / cache:set
Renderer ↔ Main
Cache the last-loaded groups, expenses, and balances in a local JSON file for instant start and read-only offline viewing.
notify:show
Renderer → Main
Show a native OS notification (Notification), e.g. a reminder of an unpaid balance.
system:info
Renderer → Main
Return OS, CPU, memory, and app version (os module) for the Settings / About page.
Details of the main Electron-only functions:
Local activity logging (primary IPC feature): every important action performed in the client (login, creating / editing / deleting an expense, recording a settlement, exporting a report) is sent through the log:append channel and recorded by the main process in a local text file, e.g. <userData>/logs/activity-2026-11-26.log, with timestamp, user, and action. Example line:
[2026-11-26 19:30:12] user=413855643 action=CREATE_EXPENSE group=3 expense="Dinner" amount=1500 currency=TWD payer=413855643 split=equal
Export a settlement report as a local file: at the end of a trip the group can export one report containing all expenses, balances, and suggested transfers, and save it anywhere on the computer as a simple CSV text file through the native save dialog.
Offline drafts: an expense entered while offline (for example in a restaurant without a stable connection) is saved as a local draft. When the connection returns, the user can submit the draft to the server with one click.
Offline cache: the last synchronized groups and balances are cached locally; if the server is unreachable, the app shows the cached data in read-only mode.
Native notifications: the app can remind a member, with a native Windows notification, that they still have an unpaid balance in a group.
6. Communication Endpoints
General conventions:
Base URL: http://localhost:3000/api  (development)
Authentication: all endpoints except Register and Login require the header  Authorization: Bearer <JWT>
Content type: application/json for all endpoints.
Currency: every amount is an integer number of New Taiwan Dollars (NT$). Responses include "currency": "TWD" where an amount is returned.
Success response format: { "success": true, "data": { ... } }
Error response format: { "success": false, "error": "message" }  with an HTTP status code such as 400, 401, 403, 404, or 500. A common 400 case is a split whose parts do not add up to the expense total.
#
Method
URL Path
Function
1
POST
/api/auth/register
Creates a new account. The password is hashed on the server.
2
POST
/api/auth/login
Verifies the credentials and returns a JWT (valid 24 hours).
3
GET
/api/users/me
Returns the logged-in user's profile, their groups, and their total net balance across all groups (in NT$).
4
POST
/api/groups
Creates a group. The creator becomes the first member. The currency is always TWD and cannot be changed.
5
GET
/api/groups
Returns all groups where the user is a member, with the user's net balance in each group.
6
GET
/api/groups/:groupId
Returns the group's details and its members. 403 if the user is not a member.
7
POST
/api/groups/:groupId/members
Adds an existing user to the group.
8
POST
/api/groups/:groupId/expenses
Creates an expense and calculates each member's share on the server. Returns 400 if the parts of a custom / item split do not add up to amount.
9
GET
/api/groups/:groupId/expenses?category=&payerId=&from=&to=
Returns the group's expenses in date order, each with its payer and split method.
10
GET
/api/groups/:groupId/expenses/:expenseId
Returns one expense with the full detail of how it was split among the members.
11
PUT
/api/groups/:groupId/expenses/:expenseId
Updates an expense and recalculates all shares and balances of the group.
12
DELETE
/api/groups/:groupId/expenses/:expenseId
Deletes an expense and recalculates the group's balances.
13
GET
/api/groups/:groupId/balances
Returns, for every member: totalPaid (how much they paid for the group), totalShare (their part of all expenses), and netBalance = totalPaid − totalShare. All values are NT$.
14
GET
/api/groups/:groupId/settlements/suggested
Runs the debt-simplification calculation on the current balances and returns the smallest practical list of transfers (fromUserId → toUserId, amount in NT$) that settles everyone.
15
POST
/api/groups/:groupId/settlements
Records that a member actually paid a debt. After recording, the balances endpoint reflects the payment.
16
GET
/api/groups/:groupId/settlements
Returns the group's settlement history: who paid whom, how much (NT$), by which method, and when.
17
GET
/api/groups/:groupId/summary?month=2026-11
Returns the group's total spending (NT$), spending per category, and spending per member, for the summary page.
Endpoint details (parameters, syntax, and response format):
1. Register — POST /api/auth/register
Parameters: Body (JSON): studentId, name, email, password
Function: Creates a new account. The password is hashed on the server.
Response:
201 Created{ "success": true, "data": { "id": 1, "studentId": "413855643", "name": "Lin Shen-Ming", "email": "413855643@gms.tku.edu.tw" } }
2. Login — POST /api/auth/login
Parameters: Body (JSON): email, password
Function: Verifies the credentials and returns a JWT (valid 24 hours).
Response:
200 OK{ "success": true, "data": { "token": "<JWT>", "user": { "id": 1, "name": "Lin Shen-Ming" } } }
3. Get current user — GET /api/users/me
Parameters: Header: Authorization: Bearer <JWT>
Function: Returns the logged-in user's profile, their groups, and their total net balance across all groups (in NT$).
Response:
200 OK{ "success": true, "data": { "id": 1, "name": "Lin Shen-Ming", "currency": "TWD", "totalNetBalance": 900, "groups": [3] } }
4. Create group — POST /api/groups
Parameters: Body (JSON): name, description, type (meal|trip|dormitory|other)
Function: Creates a group. The creator becomes the first member. The currency is always TWD and cannot be changed.
Response:
201 Created{ "success": true, "data": { "id": 3, "name": "Dinner with yteam", "type": "meal", "currency": "TWD", "ownerId": 1 } }
5. List my groups — GET /api/groups
Parameters: Header: Authorization
Function: Returns all groups where the user is a member, with the user's net balance in each group.
Response:
200 OK{ "success": true, "data": [ { "id": 3, "name": "Dinner with yteam", "currency": "TWD", "memberCount": 5, "myNetBalance": 900 } ] }
6. Get one group — GET /api/groups/:groupId
Parameters: Path parameter: groupId
Function: Returns the group's details and its members. 403 if the user is not a member.
Response:
200 OK{ "success": true, "data": { "id": 3, "name": "Dinner with yteam", "currency": "TWD", "members": [ { "id": 1, "name": "Lin Shen-Ming" } ] } }
7. Add member — POST /api/groups/:groupId/members
Parameters: Body (JSON): email  (or studentId)
Function: Adds an existing user to the group.
Response:
200 OK{ "success": true, "data": { "groupId": 3, "memberId": 2 } }
8. Create expense — POST /api/groups/:groupId/expenses
Parameters: Body (JSON): title, amount (integer, NT$), payerId, category, date, splitType (equal|custom), splits, note (optional). For equal: splits is the list of member IDs who share the expense. For custom: splits = [{userId, amount}] typed in manually by the user.
Function: Creates an expense and calculates each member's share on the server. Returns 400 if the parts of a custom / item split do not add up to amount.
Response:
201 Created{ "success": true, "data": { "id": 21, "groupId": 3, "title": "Dinner", "amount": 1500, "currency": "TWD", "payerId": 1, "splitType": "equal", "shares": [ { "userId": 1, "share": 375 }, { "userId": 2, "share": 375 } ] } }
9. List expenses — GET /api/groups/:groupId/expenses?category=&payerId=&from=&to=
Parameters: Optional query parameters: category, payerId, from, to (dates)
Function: Returns the group's expenses in date order, each with its payer and split method.
Response:
200 OK{ "success": true, "data": [ { "id": 21, "title": "Dinner", "amount": 1500, "currency": "TWD", "payerId": 1, "category": "food", "date": "2026-11-26" } ] }
10. Get one expense — GET /api/groups/:groupId/expenses/:expenseId
Parameters: Path parameters: groupId, expenseId
Function: Returns one expense with the full detail of how it was split among the members.
Response:
200 OK{ "success": true, "data": { "id": 21, "title": "Dinner", "amount": 1500, "currency": "TWD", "splitType": "equal", "shares": [ { "userId": 1, "share": 375 } ] } }
11. Update expense — PUT /api/groups/:groupId/expenses/:expenseId
Parameters: Body (JSON): any of title, amount, payerId, category, date, splitType, splits, note
Function: Updates an expense and recalculates all shares and balances of the group.
Response:
200 OK{ "success": true, "data": { "id": 21, "amount": 1600, "currency": "TWD" } }
12. Delete expense — DELETE /api/groups/:groupId/expenses/:expenseId
Parameters: Header: Authorization
Function: Deletes an expense and recalculates the group's balances.
Response:
200 OK{ "success": true, "data": { "deleted": 21 } }
13. Get balances — GET /api/groups/:groupId/balances
Parameters: Path parameter: groupId
Function: Returns, for every member: totalPaid (how much they paid for the group), totalShare (their part of all expenses), and netBalance = totalPaid − totalShare. All values are NT$.
Response:
200 OK{ "success": true, "data": { "groupId": 3, "currency": "TWD", "total": 2400, "balances": [ { "userId": 1, "totalPaid": 1500, "totalShare": 600, "netBalance": 900 }, { "userId": 4, "totalPaid": 0, "totalShare": 600, "netBalance": -600 } ] } }
14. Get suggested settlements — GET /api/groups/:groupId/settlements/suggested
Parameters: Path parameter: groupId
Function: Runs the debt-simplification calculation on the current balances and returns the smallest practical list of transfers (fromUserId → toUserId, amount in NT$) that settles everyone.
Response:
200 OK{ "success": true, "data": { "currency": "TWD", "transfers": [ { "fromUserId": 4, "toUserId": 1, "amount": 600 }, { "fromUserId": 2, "toUserId": 1, "amount": 200 }, { "fromUserId": 3, "toUserId": 1, "amount": 100 } ] } }
15. Record a settlement — POST /api/groups/:groupId/settlements
Parameters: Body (JSON): fromUserId, toUserId, amount (NT$), method (cash|bank|linepay|other), date, note (optional)
Function: Records that a member actually paid a debt. After recording, the balances endpoint reflects the payment.
Response:
201 Created{ "success": true, "data": { "id": 8, "groupId": 3, "fromUserId": 4, "toUserId": 1, "amount": 600, "currency": "TWD", "method": "linepay", "date": "2026-11-27" } }
16. List settlements — GET /api/groups/:groupId/settlements
Parameters: Path parameter: groupId
Function: Returns the group's settlement history: who paid whom, how much (NT$), by which method, and when.
Response:
200 OK{ "success": true, "data": [ { "id": 8, "fromUserId": 4, "toUserId": 1, "amount": 600, "currency": "TWD", "method": "linepay", "date": "2026-11-27" } ] }
17. Group summary — GET /api/groups/:groupId/summary?month=2026-11
Parameters: Optional query parameter: month (YYYY-MM)
Function: Returns the group's total spending (NT$), spending per category, and spending per member, for the summary page.
Response:
200 OK{ "success": true, "data": { "groupId": 3, "currency": "TWD", "month": "2026-11", "total": 2400, "byCategory": { "food": 1500, "transport": 400, "entertainment": 500 } } }
7. Technology Stack
Part
Technology
Server
Node.js, Express, JWT (jsonwebtoken), bcrypt
Database
SQLite (development)
Browser client
HTML, CSS, JavaScript (fetch API)
Electron client
Electron (main process, preload + contextBridge, ipcRenderer / ipcMain), Node.js fs, dialog, Notification
Tools
Git / GitHub, Postman for API testing
8. Summary
SplitBill solves a problem every student knows, dividing shared costs, with one REST server and two clients. All amounts are in New Taiwan Dollars (NT$) as integers. Its core logic is simple: expenses are typed in manually, split equally or by custom amounts, and the server calculates net balances and simplifies the debts. The Electron client uses IPC only for simple local features that are realistic for students to implement: writing an activity log file, saving an offline draft and a local cache, and exporting a settlement report as a local CSV file.
