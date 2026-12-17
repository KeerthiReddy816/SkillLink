import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import './index.css';

const api = axios.create({ baseURL: '/api' });
api.interceptors.request.use((c) => { const t = sessionStorage.token; if (t) c.headers.Authorization = `Bearer ${t}`; return c; });
const values = (e) => { e.preventDefault(); return Object.fromEntries(new FormData(e.target)); };
const Field = ({ name, ...p }) => <input name={name} placeholder={name[0].toUpperCase() + name.slice(1)} aria-label={name} required {...p} />;

function App() {
  const [user, setUser] = useState(() => JSON.parse(sessionStorage.user || 'null'));
  const [cats, setCats] = useState([]), [list, setList] = useState([]), [workers, setWorkers] = useState(null), [users, setUsers] = useState([]);
  const [mode, setMode] = useState('login'), [msg, setMsg] = useState('');
  const run = async (fn, ok) => { try { await fn(); setMsg(ok || ''); } catch (e) { setMsg(e.response?.data?.message || 'Cannot reach the server'); } };
  const load = () => run(async () => {
    setCats((await api.get('/categories')).data);
    if (user) setList((await api.get('/requests')).data);
    if (user?.role === 'admin') setUsers((await api.get('/admin/users')).data);
  });
  useEffect(() => { load(); }, [user]);
  const act = (method, url, body, ok = 'Saved') => run(async () => { await api[method](url, body); await load(); }, ok);
  const logout = () => { sessionStorage.clear(); setUser(null); setList([]); setUsers([]); };
  const sign = (e) => { const v = values(e); run(async () => {
    const { data } = await api.post(mode === 'login' ? '/login' : '/register', { ...v, role: mode });
    sessionStorage.token = data.token; sessionStorage.user = JSON.stringify(data.user); setUser(data.user);
  }); };
  const Cats = () => <select name="category" aria-label="Category">{cats.map((c) => <option key={c._id}>{c.name}</option>)}</select>;

  return <>
    <header className="bg-blue-950 text-white p-4 flex justify-between items-center">
      <b className="text-xl">SkillLink</b>
      {user && <span>{user.name} ({user.role}) <button onClick={logout}>Log out</button></span>}
    </header>
    <main className="max-w-5xl mx-auto p-4 space-y-6">
      {msg && <p role="status" className="card">{msg}</p>}
      {!user && <section className="grid md:grid-cols-2 gap-8 py-8">
        <div><h1 className="text-4xl font-bold text-blue-950">Find a verified local professional</h1><p className="mt-3">Post a job, compare quotes and book the worker you choose.</p></div>
        <form onSubmit={sign} className="card">
          <select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Action">
            <option value="login">Log in</option><option value="customer">Register as customer</option><option value="worker">Register as worker</option>
          </select>
          {mode !== 'login' && <Field name="name" />}
          <Field name="email" type="email" /><Field name="password" type="password" minLength="8" />
          {mode === 'worker' && <><Cats /><Field name="city" /><Field name="experience" type="number" min="0" /><Field name="rate" type="number" min="0" /></>}
          <button>Continue</button>
        </form>
      </section>}

      {(!user || user.role === 'customer') && <section className="space-y-3">
        <h2 className="text-2xl font-semibold">Find workers</h2>
        <form className="grid sm:grid-cols-4 gap-2" onSubmit={(e) => { const params = values(e); run(async () => setWorkers((await api.get('/workers', { params })).data)); }}>
          <Cats /><Field name="city" required={false} />
          <select name="sort" aria-label="Sort"><option value="experience">Most experienced</option><option value="price">Lowest rate</option></select><button>Search</button>
        </form>
        {workers?.length === 0 && <p>No verified workers match. Try another city or category.</p>}
        <div className="grid sm:grid-cols-3 gap-3">{workers?.map((w) => <div key={w._id} className="card"><b>{w.name}</b><p>{w.category}, {w.city}</p><p>{w.experience} years, ₹{w.rate} per visit</p></div>)}</div>
      </section>}

      {user?.role === 'customer' && <form className="card" onSubmit={(e) => { const form = e.target; act('post', '/requests', values(e), 'Request posted').then(() => form.reset()); }}>
        <h2 className="text-2xl font-semibold">Post a job</h2>
        <Field name="title" /><textarea name="description" placeholder="Describe the job" required /><Cats /><Field name="city" /><Field name="date" type="datetime-local" /><button>Post job</button>
      </form>}

      {user?.role === 'worker' && !user.verified && <p className="card">An admin needs to verify you before jobs appear. After approval, log out and back in.</p>}

      {user && <section className="space-y-3">
        <h2 className="text-2xl font-semibold">{user.role === 'admin' ? 'All bookings' : 'Jobs'}</h2>
        {!list.length && <p>No jobs yet.</p>}
        {list.map((r) => <article key={r._id} className="card">
          <b>{r.title}</b> <span className="text-blue-700">{r.status}</span>
          <p>{r.description}</p><p>{r.category}, {r.city}, {new Date(r.date).toLocaleString()} {r.price && `, ₹${r.price}`}</p>
          {r.quotes.map((q) => <p key={q._id}>{q.worker?.name}: ₹{q.amount} {user.role === 'customer' && r.status === 'Quotation Received' && <button onClick={() => confirm('Book this worker?') && act('post', `/quotes/${q._id}/accept`)}>Accept</button>}</p>)}
          {user.role === 'worker' && ['Pending', 'Quotation Received'].includes(r.status) && <form className="flex gap-2" onSubmit={(e) => act('post', `/requests/${r._id}/quote`, values(e), 'Quote sent')}><Field name="amount" type="number" min="1" /><button>Send quote</button></form>}
          {user.role === 'worker' && r.status === 'Confirmed' && <button onClick={() => act('patch', `/requests/${r._id}/status`, { status: 'In Progress' })}>Start work</button>}
          {user.role === 'worker' && r.status === 'In Progress' && <button onClick={() => act('patch', `/requests/${r._id}/status`, { status: 'Completed' })}>Mark completed</button>}
          {user.role === 'customer' && ['Pending', 'Quotation Received', 'Confirmed'].includes(r.status) && <button onClick={() => confirm('Cancel this job?') && act('patch', `/requests/${r._id}/status`, { status: 'Cancelled' })}>Cancel job</button>}
        </article>)}
      </section>}

      {user?.role === 'admin' && <section className="space-y-3">
        <h2 className="text-2xl font-semibold">Users ({users.length})</h2>
        {users.map((u) => <div key={u._id} className="card">{u.name}, {u.email}, {u.role}{' '}
          {u.role === 'worker' && <button onClick={() => act('patch', `/admin/users/${u._id}`, { verified: !u.verified })}>{u.verified ? 'Remove verification' : 'Verify'}</button>}{' '}
          <button onClick={() => confirm('Change account access?') && act('patch', `/admin/users/${u._id}`, { active: !u.active })}>{u.active ? 'Suspend' : 'Reactivate'}</button></div>)}
        <h2 className="text-2xl font-semibold">Categories</h2>
        <form className="flex gap-2" onSubmit={(e) => act('post', '/categories', values(e))}><Field name="name" /><button>Add</button></form>
        {cats.map((c) => <p key={c._id}>{c.name} <button onClick={() => confirm(`Remove ${c.name}?`) && act('delete', `/categories/${c._id}`)}>Remove</button></p>)}
      </section>}
    </main>
  </>;
}
createRoot(document.getElementById('root')).render(<App />);
