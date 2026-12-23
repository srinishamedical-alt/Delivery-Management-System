# Delivery Management System – Daily Payment Report update

## Added
- Daily Payment Entry fields: payment date, invoice, amount, mode, Received By, remarks.
- Daily Payment Report with date-from/date-to filters, payment mode filter and customer/invoice/received-by search.
- Summary cards for payment count, total collection and cash collection.
- Checkbox selection and **Print Selected Payments** (only checked rows print).
- CSV export of filtered report.
- Payments are stored in PostgreSQL; schema migration adds payment_date, received_by and remarks columns automatically on server start.
- Existing invoice/payment/handover features are preserved.

## Render deployment
1. Extract ZIP and upload the project to your GitHub repository (or replace the project files in the existing repository).
2. Render service Build Command: `npm install`; Start Command: `npm start`.
3. Keep existing Render Environment values (DATABASE_URL, SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, NODE_ENV=production).
4. Deploy latest commit. Existing PostgreSQL records remain; startup alters payments table with new columns safely.
5. Login, open Payments and enter payment. Daily Payment Report is shown below payment entry.

## Run local
- Node.js 20+
- `npm install`
- Configure `.env` using `.env.example`
- `npm start`

Note: This is source code; deploy/build it in your own Render account to make the update live.


## Admin / Employee permissions update
- Admin-only employee listing endpoint: GET /api/auth/users
- Admin can set role, approved status and module permissions with PATCH /api/auth/users/:id/permissions
- Permission keys: dashboard, invoice, payment, handover, expenses, reports, settings
- Employee API module access is checked server-side; Admin role bypasses module checks.
- New staff users default to dashboard-only access unless permissions are specified at creation.
