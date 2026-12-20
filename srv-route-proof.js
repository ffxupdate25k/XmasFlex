// Screenshot upload. Mounted in srv-index.js with its own, larger JSON body limit.
const express = require('express'), router = express.Router();
const { query } = require('./srv-db'); const { HttpError } = require('./srv-errors'); const tasks = require('./srv-tasks');
const MAX_BYTES = 2.5 * 1024 * 1024;
function sniff(b) {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}
router.post('/:id', async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const r = id ? await query('SELECT * FROM xf_tasks WHERE id=$1 AND active', [id]) : { rowCount: 0 };
    if (!r.rowCount) throw new HttpError(404, 'Task not found.');
    const task = r.rows[0];
    if (task.verify_type !== 'screenshot') throw new HttpError(400, 'This task is checked a different way. Reload the page.');
    const raw = String((req.body || {}).image || '').replace(/^data:[^,]*,/, '');
    if (!raw || raw.length > MAX_BYTES * 1.4) throw new HttpError(400, 'Choose a screenshot under 2.5 MB.');
    const buf = Buffer.from(raw, 'base64');
    if (!buf.length || buf.length > MAX_BYTES) throw new HttpError(400, 'Choose a screenshot under 2.5 MB.');
    const mime = sniff(buf);
    if (!mime) throw new HttpError(400, 'Upload a JPG, PNG or WebP image.');
    await tasks.submitScreenshot(task, req.user, buf, mime);
    res.json({ ok: true, status: 'pending' });
  } catch (e) { next(e); }
});
module.exports = router;
