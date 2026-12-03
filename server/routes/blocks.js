import express from 'express';
import pool from '../db.js';

// Busy blocks: time the owner marks as taken, by hand
const router = express.Router();

const MAX_BLOCK_MS = 24 * 60 * 60 * 1000;
const isId = (id) => /^[0-9a-f-]{36}$/i.test(id);

// Validated { start, end, title } from a request body, or an { error }
const parseBlock = (body = {}) => {
  const start = Date.parse(body.starts_at);
  const end = Date.parse(body.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { error: 'Pick a start and end time' };
  if (end <= start) return { error: 'The end has to be after the start' };
  if (end - start > MAX_BLOCK_MS) return { error: 'A block can be at most 24 hours' };
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 100) : '';
  return { start: new Date(start), end: new Date(end), title };
};

// GET /api/blocks: recent and upcoming blocks
router.get('/blocks', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, starts_at, ends_at, title, created_at FROM jobs.busy_blocks
        WHERE ends_at > now() - interval '60 days'
        ORDER BY starts_at`,
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database server error occurred' });
  }
});

// POST /api/blocks
router.post('/blocks', async (req, res) => {
  const block = parseBlock(req.body);
  if (block.error) return res.status(400).json({ error: block.error });
  try {
    const { rows } = await pool.query(
      `INSERT INTO jobs.busy_blocks (starts_at, ends_at, title) VALUES ($1, $2, $3)
       RETURNING id, starts_at, ends_at, title, created_at`,
      [block.start, block.end, block.title],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database server error occurred' });
  }
});

// PUT /api/blocks/:id
router.put('/blocks/:id', async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Block not found' });
  const block = parseBlock(req.body);
  if (block.error) return res.status(400).json({ error: block.error });
  try {
    const { rows } = await pool.query(
      `UPDATE jobs.busy_blocks SET starts_at = $1, ends_at = $2, title = $3 WHERE id = $4
       RETURNING id, starts_at, ends_at, title, created_at`,
      [block.start, block.end, block.title, req.params.id],
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Block not found' });
    res.json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database server error occurred' });
  }
});

// DELETE /api/blocks/:id
router.delete('/blocks/:id', async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Block not found' });
  try {
    const { rowCount } = await pool.query('DELETE FROM jobs.busy_blocks WHERE id = $1', [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Block not found' });
    res.json({ message: 'Block deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Database server error occurred' });
  }
});

export default router;
