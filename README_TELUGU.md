# Delivery Management System — Online (Telugu Setup)

## Features
- Online PostgreSQL database; shared data across mobile/PC
- Admin login from environment variables; staff accounts can be created by admin using API
- Invoice create/update, status, search, edit, admin delete
- Multiple Cash/UPI/NEFT/Cheque payments, paid/balance totals
- Invoice/payment reports, CSV export, browser print/save PDF
- Responsive UI and Render deployment file

## Local setup
1. Install Node.js 18+.
2. Create a PostgreSQL database (Neon recommended).
3. Copy `.env.example` to `.env` and fill DATABASE_URL, SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD.
4. Run `npm install`.
5. Run `npm start`.
6. Open http://localhost:3000

Note: This project intentionally uses environment variables for credentials. Do not commit `.env` or share admin password.

## Render deployment
1. Create a GitHub repository and upload these project files (do not upload `.env`).
2. In Render, create a PostgreSQL database or use Neon; copy its connection string.
3. Create a Render Web Service connected to repository. Render detects `render.yaml`; alternatively set Build Command `npm install`, Start Command `npm start`.
4. Set environment variables: DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD (12+ chars), SESSION_SECRET (long random value), ADMIN_NAME (optional), NODE_ENV=production.
5. Deploy. Visit the generated `onrender.com` URL. `/api/health` should show status ok/database connected.

## Admin creates staff user
After admin login, API call (e.g. Postman) POST `/api/auth/users` with JSON:
`{"name":"Staff Name","email":"staff@example.com","password":"StrongPass8","role":"staff"}`
Use session cookie from admin login. User endpoint is admin protected.

## Important
- This is a starter production deployment project. Review security, backups, access controls, and validation before relying on it for business-critical use.
- Render free instances may sleep and free database availability/retention can change. Use paid persistent hosting/database for business operations.
- Payments are records; this app does not connect to bank/payment gateway.

## Admin Password Reset Update
ఈ build లో Render Environment Variables లోని ADMIN_EMAIL / ADMIN_PASSWORD ద్వారా Admin credentials startup సమయంలో upsert అవుతాయి. Existing account password కూడా update అవుతుంది; role admin, approved true గా set అవుతాయి. Deploy చేయడానికి ముందు ADMIN_EMAIL login form లో వాడే email తో exact match చేయండి. ADMIN_PASSWORD కనీసం 12 అక్షరాలు ఉండాలి. Password ను public GitHub code లో పెట్టకండి.
