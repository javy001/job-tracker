import express from 'express';
import { toNodeHandler } from 'better-auth/node';
import { auth, requireSession } from './auth.js';
import applicationRouter from './routes/applications.js';
import calendarRouter from './routes/calendar.js';

// The Express app, shared by local dev (index.js) and Vercel (api/index.js)
const app = express();

// Better Auth handles sign-in, callbacks and sessions; it parses its own request
// bodies, so it's mounted before express.json()
app.all('/api/auth/*splat', toNodeHandler(auth));

// Middleware to parse incoming JSON payloads
app.use(express.json());

// Everything else under /api requires a signed-in, allowlisted user
app.use('/api', requireSession);
app.use('/api', applicationRouter);
app.use('/api', calendarRouter);

export default app;
