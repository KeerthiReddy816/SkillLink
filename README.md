# SkillLink (core build)
Needs Node 18+ and MongoDB.

    cd backend && cp .env.example .env   # edit values
    npm install && npm start
    cd ../frontend && npm install && npm run dev   # second terminal

Open http://localhost:5173. The admin account is created from ADMIN_EMAIL / ADMIN_PASSWORD.
Test: register a worker, verify them as admin, register a customer, post a job, quote, accept, start, complete.

## Not built yet
Razorpay, Nodemailer, messaging, reviews, disputes, notifications, document uploads, promotions,
reports/charts, profile editing, worker detail/About/Contact pages, React Router.
