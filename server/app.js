const express = require('express');
const { toNodeHandler } = require('better-auth/node');
const { auth, requireSession } = require('./auth');
const applicationRouter = require('./routes/applications');
const calendarRouter = require('./routes/calendar');
const app = express();
const PORT = process.env.PORT || 5001;

// Better Auth handles sign-in, callbacks and sessions; it parses its own request
// bodies, so it's mounted before express.json()
app.all('/api/auth/*splat', toNodeHandler(auth));

// Middleware to parse incoming JSON payloads
app.use(express.json());

// Everything else under /api requires a signed-in, allowlisted user
app.use('/api', requireSession);
app.use('/api', applicationRouter);
app.use('/api', calendarRouter);

module.exports = app;

// Run a server when started directly (local dev); on Vercel the app is imported instead
if (require.main === module) {
  app.listen(PORT, (err) => {
    if (err) {
      console.error(`Failed to start server on port ${PORT}:`, err.message);
      process.exit(1);
    }
    console.log(`Server is successfully running on http://localhost:${PORT}`);
  });
}
