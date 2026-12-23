const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const path = require("path");

const app = express();

app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));

// PostgreSQL Cloud Database
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.NODE_ENV === "production"
      ? { rejectUnauthorized: false }
      : undefined,
  max: 10,
  connectionTimeoutMillis: 10000,
});

// Session configuration
app.use(
  session({
    store: new PgSession({
      pool,
      tableName: "user_sessions",
      createTableIfMissing: true,
    }),
    secret: process.env.SESSION_SECRET || "dev-only-change-this-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 8 * 60 * 60 * 1000,
    },
  })
);

// Database initialization
async function init() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff',
      approved BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id SERIAL PRIMARY KEY,
      no TEXT UNIQUE NOT NULL,
      customer TEXT NOT NULL,
      date DATE NOT NULL,
      amount NUMERIC(12,2) NOT NULL,
      delivery_boy TEXT DEFAULT '',
      order_by TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      remark TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id),
      created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS payments (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER NOT NULL
        REFERENCES invoices(id) ON DELETE CASCADE,
      amount NUMERIC(12,2) NOT NULL,
      type TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS handover_batches (
      id SERIAL PRIMARY KEY,
      batch_no TEXT UNIQUE NOT NULL,
      delivery_boy TEXT NOT NULL,
      handover_date DATE NOT NULL,
      created_by INTEGER REFERENCES users(id),
      created_at TIMESTAMPTZ DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS handover_items (
      id SERIAL PRIMARY KEY,
      batch_id INTEGER NOT NULL
        REFERENCES handover_batches(id) ON DELETE CASCADE,
      invoice_id INTEGER NOT NULL
        REFERENCES invoices(id) ON DELETE CASCADE,
      UNIQUE(batch_id, invoice_id)
    );

    CREATE INDEX IF NOT EXISTS idx_invoice_date
      ON invoices(date);

    CREATE INDEX IF NOT EXISTS idx_payments_invoice
      ON payments(invoice_id);

    CREATE INDEX IF NOT EXISTS idx_handover_batch
      ON handover_items(batch_id);
  `);

  // Admin account creation / password reset
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    if (process.env.ADMIN_PASSWORD.length < 12) {
      throw Error("ADMIN_PASSWORD must be at least 12 characters");
    }

    const adminEmail = String(process.env.ADMIN_EMAIL)
      .trim()
      .toLowerCase();

    const adminPasswordHash = await bcrypt.hash(
      process.env.ADMIN_PASSWORD,
      12
    );

    await pool.query(
      `INSERT INTO users
        (name, email, password_hash, role, approved)
       VALUES ($1, $2, $3, 'admin', true)
       ON CONFLICT (email)
       DO UPDATE SET
         password_hash = EXCLUDED.password_hash,
         role = 'admin',
         approved = true`,
      [
        process.env.ADMIN_NAME || "SRINISHA MEDICAL Admin",
        adminEmail,
        adminPasswordHash,
      ]
    );

    console.log("Admin account initialized");
  }
}

// Authentication middleware
const auth = (req, res, next) => {
  if (req.session.user) return next();

  return res.status(401).json({
    error: "Please login",
  });
};

// Admin middleware
const admin = (req, res, next) => {
  if (req.session.user?.role === "admin") return next();

  return res.status(403).json({
    error: "Admin only",
  });
};

// Health check
app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");

    res.json({
      status: "ok",
      database: "connected",
      app: "Delivery Management System",
    });
  } catch (error) {
    res.status(503).json({
      status: "error",
      database: "disconnected",
    });
  }
});

// Admin Login
app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .toLowerCase()
      .trim();

    const password = String(req.body.password || "");

    const result = await pool.query(
      "SELECT * FROM users WHERE email = $1",
      [email]
    );

    if (
      !result.rowCount ||
      !(await bcrypt.compare(
        password,
        result.rows[0].password_hash
      )) ||
      !result.rows[0].approved
    ) {
      return res.status(401).json({
        error: "Invalid credentials or account not approved",
      });
    }

    req.session.regenerate((err) => {
      if (err) {
        return res.status(500).json({
          error: "Session error",
        });
      }

      req.session.user = {
        id: result.rows[0].id,
        name: result.rows[0].name,
        email: result.rows[0].email,
        role: result.rows[0].role,
      };

      res.json({
        user: req.session.user,
      });
    });
  } catch (error) {
    res.status(500).json({
      error: "Login failed",
    });
  }
});

// Current logged-in user
app.get("/api/auth/me", (req, res) => {
  if (req.session.user) {
    return res.json({
      user: req.session.user,
    });
  }

  res.status(401).json({
    error: "Not logged in",
  });
});

// Logout
app.post("/api/auth/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("connect.sid").json({
      ok: true,
    });
  });
});

// Create staff/admin user
app.post("/api/auth/users", auth, admin, async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      role = "staff",
    } = req.body;

    if (
      !name ||
      !email ||
      !password ||
      password.length < 8 ||
      !["staff", "admin"].includes(role)
    ) {
      return res.status(400).json({
        error: "Name/email/password and valid role required",
      });
    }

    const result = await pool.query(
      `INSERT INTO users
        (name, email, password_hash, role, approved)
       VALUES ($1, $2, $3, $4, true)
       RETURNING id, name, email, role`,
      [
        name,
        email.toLowerCase(),
        await bcrypt.hash(password, 12),
        role,
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    res.status(400).json({
      error: "Could not create user; email may already exist",
    });
  }
});

// Get invoices
app.get("/api/invoices", auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        i.*,
        COALESCE(
          (SELECT SUM(p.amount)
           FROM payments p
           WHERE p.invoice_id = i.id),
          0
        ) AS paid
      FROM invoices i
      ORDER BY i.date DESC, i.id DESC
    `);

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: "Could not load invoices",
    });
  }
});

// Create / Update invoice
app.post("/api/invoices", auth, async (req, res) => {
  try {
    let {
      id,
      no,
      customer,
      date,
      amount,
      deliveryBoy,
      orderBy,
      status = "Pending",
      remark,
    } = req.body;

    amount = Number(amount);

    if (
      !no ||
      !customer ||
      !date ||
      !Number.isFinite(amount) ||
      amount < 0 ||
      !["Pending", "Delivered", "Cancel"].includes(status)
    ) {
      return res.status(400).json({
        error: "Check required invoice fields",
      });
    }

    let result;

    if (id) {
      result = await pool.query(
        `UPDATE invoices
         SET no=$1, customer=$2, date=$3, amount=$4,
             delivery_boy=$5, order_by=$6,
             status=$7, remark=$8
         WHERE id=$9
         RETURNING *`,
        [
          no,
          customer,
          date,
          amount,
          deliveryBoy || "",
          orderBy || "",
          status,
          remark || "",
          id,
        ]
      );
    } else {
      result = await pool.query(
        `INSERT INTO invoices
          (no, customer, date, amount, delivery_boy,
           order_by, status, remark, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING *`,
        [
          no,
          customer,
          date,
          amount,
          deliveryBoy || "",
          orderBy || "",
          status,
          remark || "",
          req.session.user.id,
        ]
      );
    }

    if (!result.rowCount) {
      return res.status(404).json({
        error: "Invoice not found",
      });
    }

    res.json(result.rows[0]);
  } catch (error) {
    res.status(400).json({
      error: "Invoice number must be unique; verify fields",
    });
  }
});

// Master Bulk Invoice Handover
app.post("/api/handover", auth, admin, async (req, res) => {
  const ids = [
    ...new Set(
      (Array.isArray(req.body.invoiceIds)
        ? req.body.invoiceIds
        : [])
        .map(Number)
        .filter((n) => Number.isInteger(n) && n > 0)
    ),
  ];

  const deliveryBoy = String(
    req.body.deliveryBoy || ""
  ).trim();

  const handoverDate = String(
    req.body.handoverDate || ""
  ).trim();

  if (
    !ids.length ||
    !deliveryBoy ||
    !/^\d{4}-\d{2}-\d{2}$/.test(handoverDate)
  ) {
    return res.status(400).json({
      error: "Select invoices, delivery boy and valid handover date",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const found = await client.query(
      "SELECT id FROM invoices WHERE id = ANY($1::int[]) FOR UPDATE",
      [ids]
    );

    if (found.rowCount !== ids.length) {
      throw Error("Some selected invoices were not found");
    }

    const batchNo = "HO-" + Date.now().toString();

    const batch = await client.query(
      `INSERT INTO handover_batches
        (batch_no, delivery_boy, handover_date, created_by)
       VALUES ($1,$2,$3,$4)
       RETURNING id, batch_no`,
      [
        batchNo,
        deliveryBoy,
        handoverDate,
        req.session.user.id,
      ]
    );

    await client.query(
      `INSERT INTO handover_items (batch_id, invoice_id)
       SELECT $1, unnest($2::int[])`,
      [batch.rows[0].id, ids]
    );

    await client.query(
      `UPDATE invoices
       SET delivery_boy=$1, status='Pending'
       WHERE id=ANY($2::int[])`,
      [deliveryBoy, ids]
    );

    await client.query("COMMIT");

    res.status(201).json({
      ok: true,
      batchNo: batch.rows[0].batch_no,
      count: ids.length,
      deliveryBoy,
      handoverDate,
    });
  } catch (error) {
    await client.query("ROLLBACK");

    res.status(400).json({
      error: error.message || "Handover failed",
    });
  } finally {
    client.release();
  }
});

// Handover batch report
app.get("/api/handover", auth, admin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        b.id,
        b.batch_no,
        b.delivery_boy,
        b.handover_date,
        b.created_at,
        COUNT(h.invoice_id)::int AS invoice_count,
        COALESCE(SUM(i.amount), 0) AS total_amount
      FROM handover_batches b
      JOIN handover_items h ON h.batch_id = b.id
      JOIN invoices i ON i.id = h.invoice_id
      GROUP BY b.id
      ORDER BY b.created_at DESC
      LIMIT 200
    `);

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: "Could not load handover batches",
    });
  }
});

// Delete invoice
app.delete("/api/invoices/:id", auth, admin, async (req, res) => {
  try {
    await pool.query(
      "DELETE FROM invoices WHERE id=$1",
      [req.params.id]
    );

    res.json({
      ok: true,
    });
  } catch (error) {
    res.status(500).json({
      error: "Delete failed",
    });
  }
});

// Add payment
app.post("/api/payments", auth, async (req, res) => {
  try {
    const { invoiceId, amount, type } = req.body;
    const amt = Number(amount);

    if (
      !invoiceId ||
      !Number.isFinite(amt) ||
      amt <= 0 ||
      !["Cash", "UPI", "NEFT", "Cheque"].includes(type)
    ) {
      return res.status(400).json({
        error: "Valid invoice, positive amount and payment type required",
      });
    }

    const result = await pool.query(
      `INSERT INTO payments (invoice_id, amount, type)
       VALUES ($1,$2,$3)
       RETURNING *`,
      [invoiceId, amt, type]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    res.status(400).json({
      error: "Payment save failed; invoice may not exist",
    });
  }
});

// Get payments
app.get("/api/payments", auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        p.*,
        i.no AS invoice_no,
        i.date,
        i.amount AS invoice_amount,
        COALESCE(
          (SELECT SUM(x.amount)
           FROM payments x
           WHERE x.invoice_id = i.id),
          0
        ) AS total_paid
      FROM payments p
      JOIN invoices i ON i.id = p.invoice_id
      ORDER BY p.created_at DESC
    `);

    res.json(result.rows);
  } catch (error) {
    res.status(500).json({
      error: "Could not load payments",
    });
  }
});

// Delete payment
app.delete("/api/payments/:id", auth, admin, async (req, res) => {
  try {
    await pool.query(
      "DELETE FROM payments WHERE id=$1",
      [req.params.id]
    );

    res.json({
      ok: true,
    });
  } catch (error) {
    res.status(500).json({
      error: "Delete failed",
    });
  }
});

// CSV Export
app.get("/api/export.csv", auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        i.no,
        i.customer,
        i.date,
        i.amount,
        i.delivery_boy,
        i.order_by,
        i.status,
        i.remark,
        COALESCE(SUM(p.amount), 0) AS paid
      FROM invoices i
      LEFT JOIN payments p ON p.invoice_id = i.id
      GROUP BY i.id
      ORDER BY i.date DESC
    `);

    const esc = (value) =>
      '"' + String(value ?? "").replace(/"/g, '""') + '"';

    res.setHeader("Content-Type", "text/csv");

    res.setHeader(
      "Content-Disposition",
      'attachment; filename="delivery-report.csv"'
    );

    const csv = [
      "Invoice,Customer,Date,Amount,Delivery Boy,Order By,Status,Remark,Paid,Balance",
      ...result.rows.map((x) =>
        [
          x.no,
          x.customer,
          x.date,
          x.amount,
          x.delivery_boy,
          x.order_by,
          x.status,
          x.remark,
          x.paid,
          Number(x.amount) - Number(x.paid),
        ]
          .map(esc)
          .join(",")
      ),
    ].join("\r\n");

    res.send(csv);
  } catch (error) {
    res.status(500).json({
      error: "CSV export failed",
    });
  }
});

// Static frontend
app.use(express.static(path.join(__dirname, "public")));

app.get("*", (req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "index.html")
  );
});

// Start server
init()
  .then(() => {
    app.listen(
      process.env.PORT || 3000,
      "0.0.0.0",
      () => console.log("Delivery ERP running")
    );
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
