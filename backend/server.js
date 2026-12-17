import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { User, Category, Request, Quote } from './models.js';

const { MONGO_URI, JWT_SECRET, CLIENT_URL, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!MONGO_URI || !JWT_SECRET) throw new Error('Set MONGO_URI and JWT_SECRET in .env');
const app = express();
app.use(cors({ origin: CLIENT_URL }), express.json({ limit: '50kb' }));
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const auth = (...roles) => h_auth(roles);
const h_auth = (roles) => async (req, res, next) => {
  try {
    const { id } = jwt.verify(req.headers.authorization?.split(' ')[1], JWT_SECRET);
    req.user = await User.findById(id);
  } catch { return res.status(401).json({ message: 'Please log in' }); }
  if (!req.user?.active) return res.status(401).json({ message: 'Account unavailable' });
  if (roles.length && !roles.includes(req.user.role)) return res.status(403).json({ message: 'Not allowed' });
  next();
};
const session = (user) => ({ token: jwt.sign({ id: user._id }, JWT_SECRET, { expiresIn: '1d' }),
  user: { id: user._id, name: user.name, role: user.role, verified: user.verified } });

app.post('/api/register', h(async (req, res) => {
  const b = req.body, role = b.role === 'worker' ? 'worker' : 'customer';
  const password = text(b.password);
  if (!/^\S+@\S+\.\S+$/.test(text(b.email)) || password.length < 8) fail(400, 'Valid email and 8+ character password required');
  if (role === 'worker' && (!text(b.category) || !text(b.city))) fail(400, 'Choose a category and city');
  const user = await User.create({ name: text(b.name), email: text(b.email), password: await bcrypt.hash(password, 12), role,
    ...(role === 'worker' && { category: text(b.category), city: text(b.city), experience: Number(b.experience) || 0, rate: Number(b.rate) || 0 }) });
  res.status(201).json(session(user));
}));
app.post('/api/login', h(async (req, res) => {
  const user = await User.findOne({ email: text(req.body.email).toLowerCase() }).select('+password');
  if (!user?.active || !(await bcrypt.compare(text(req.body.password), user.password))) fail(401, 'Wrong email or password');
  res.json(session(user));
}));

app.get('/api/categories', h(async (req, res) => res.json(await Category.find().sort('name'))));
app.post('/api/categories', auth('admin'), h(async (req, res) => res.status(201).json(await Category.create({ name: text(req.body.name) }))));
app.delete('/api/categories/:id', auth('admin'), h(async (req, res) => { await Category.findByIdAndDelete(req.params.id); res.status(204).end(); }));

app.get('/api/workers', h(async (req, res) => {
  const q = { role: 'worker', verified: true, active: true };
  if (text(req.query.category)) q.category = text(req.query.category);
  if (text(req.query.city)) q.city = new RegExp(text(req.query.city).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  res.json(await User.find(q).select('name category city experience rate').sort(req.query.sort === 'price' ? 'rate' : '-experience'));
}));

app.get('/api/admin/users', auth('admin'), h(async (req, res) => res.json(await User.find({ role: { $ne: 'admin' } }))));
app.patch('/api/admin/users/:id', auth('admin'), h(async (req, res) => {
  const set = {};
  for (const k of ['verified', 'active']) if (typeof req.body[k] === 'boolean') set[k] = req.body[k];
  res.json(await User.findOneAndUpdate({ _id: req.params.id, role: { $ne: 'admin' } }, set, { new: true }));
}));

app.get('/api/requests', auth(), h(async (req, res) => {
  const u = req.user;
  const filter = u.role === 'customer' ? { customer: u._id } : u.role === 'worker'
    ? { $or: [{ worker: u._id }, ...(u.verified ? [{ category: u.category, status: { $in: ['Pending', 'Quotation Received'] } }] : [])] } : {};
  const requests = await Request.find(filter).sort('-createdAt').lean();
  const quotes = await Quote.find({ request: { $in: requests.map((r) => r._id) }, ...(u.role === 'worker' && { worker: u._id }) }).populate('worker', 'name');
  res.json(requests.map((r) => ({ ...r, quotes: quotes.filter((x) => x.request.equals(r._id)) })));
}));
app.post('/api/requests', auth('customer'), h(async (req, res) => {
  const { title, description, category, city, date } = req.body;
  res.status(201).json(await Request.create({ customer: req.user._id, title: text(title), description: text(description), category: text(category), city: text(city), date }));
}));
// Sending again revises the price (negotiation).
app.post('/api/requests/:id/quote', auth('worker'), h(async (req, res) => {
  const amount = Number(req.body.amount);
  if (!req.user.verified || !(amount > 0)) fail(400, 'Verification and a positive amount are required');
  const r = await Request.findOneAndUpdate({ _id: req.params.id, category: req.user.category, status: { $in: ['Pending', 'Quotation Received'] } }, { status: 'Quotation Received' });
  if (!r) fail(409, 'This job is no longer open');
  res.json(await Quote.findOneAndUpdate({ request: r._id, worker: req.user._id }, { amount }, { upsert: true, new: true }));
}));
app.post('/api/quotes/:id/accept', auth('customer'), h(async (req, res) => {
  const q = await Quote.findById(req.params.id);
  const r = q && await Request.findOneAndUpdate({ _id: q.request, customer: req.user._id, status: 'Quotation Received' },
    { status: 'Confirmed', worker: q.worker, price: q.amount }, { new: true });
  if (!r) fail(409, 'This quotation cannot be accepted');
  res.json(r);
}));
app.patch('/api/requests/:id/status', auth('customer', 'worker'), h(async (req, res) => {
  const next = req.body.status, mine = { _id: req.params.id, [req.user.role]: req.user._id };
  const from = req.user.role === 'worker' ? { 'In Progress': ['Confirmed'], Completed: ['In Progress'] } : { Cancelled: ['Pending', 'Quotation Received', 'Confirmed'] };
  if (!Object.hasOwn(from, next)) fail(400, 'Invalid status change');
  const r = await Request.findOneAndUpdate({ ...mine, status: { $in: from[next] } }, { status: next }, { new: true });
  if (!r) fail(409, 'Status cannot be changed now');
  res.json(r);
}));
app.use((err, req, res, next) => {
  const status = err.status || (err.code === 11000 ? 409 : ['ValidationError', 'CastError'].includes(err.name) ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ message: err.code === 11000 ? 'Already exists' : status === 500 ? 'Server error' : err.message });
});

await mongoose.connect(MONGO_URI);
for (const name of ['Plumbing', 'Electrical Services', 'Carpentry', 'Painting', 'Cleaning', 'AC Repair', 'Appliance Repair', 'Gardening', 'Home Maintenance', 'Beauty and Personal Care', 'Pest Control', 'Computer and Technical Services'])
  if (!(await Category.estimatedDocumentCount() >= 12)) await Category.updateOne({ name }, { name }, { upsert: true });
if (ADMIN_EMAIL && ADMIN_PASSWORD && !(await User.exists({ role: 'admin' })))
  await User.create({ name: 'Admin', email: ADMIN_EMAIL, password: await bcrypt.hash(ADMIN_PASSWORD, 12), role: 'admin' });
app.listen(5000, () => console.log('API on http://localhost:5000'));
