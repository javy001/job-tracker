import express from 'express';
import { toNodeHandler } from 'better-auth/node';
import { auth, requireSession } from './auth.js';
import applicationRouter from './routes/applications.js';
import calendarRouter from './routes/calendar.js';
import blocksRouter from './routes/blocks.js';
import settingsRouter from './routes/settings.js';
import { ownerRouter as availabilityRouter, publicRouter } from './routes/availability.js';

// The Express app, shared by local dev (index.js) and Vercel (api/index.js)
const app = express();

// Better Auth handles sign-in, callbacks and sessions; it parses its own request
// bodies, so it's mounted before express.json()
app.all('/api/auth/*splat', toNodeHandler(auth));

// Middleware to parse incoming JSON payloads
app.use(express.json());

// The shared availability page: no sign-in, guarded by its own link token
app.use('/api/public', publicRouter);

// Everything else under /api requires a signed-in, allowlisted user
app.use('/api', requireSession);
app.use('/api', applicationRouter);
app.use('/api', calendarRouter);
app.use('/api', blocksRouter);
app.use('/api', settingsRouter);
app.use('/api', availabilityRouter);

export default app;
