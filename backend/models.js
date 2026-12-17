import mongoose from 'mongoose';
const { Schema, model } = mongoose;
const ref = (m) => ({ type: Schema.Types.ObjectId, ref: m, required: true });
const str = { type: String, required: true, trim: true };
const make = (name, def) => model(name, new Schema(def, { timestamps: true }));
export const User = make('User', {
  name: str, email: { ...str, unique: true, lowercase: true }, password: { ...str, select: false },
  role: { type: String, enum: ['customer', 'worker', 'admin'], required: true },
  active: { type: Boolean, default: true },
  // worker profile
  category: String, city: { type: String, index: true }, experience: { type: Number, min: 0 },
  rate: { type: Number, min: 0 }, verified: { type: Boolean, default: false },
});
export const Category = make('ServiceCategory', { name: { ...str, unique: true } });
export const Request = make('ServiceRequest', {
  customer: ref('User'), title: str, description: str, category: str, city: str,
  date: { type: Date, required: true },
  status: { type: String, default: 'Pending', enum: ['Pending', 'Quotation Received', 'Confirmed', 'In Progress', 'Completed', 'Cancelled'] },
  worker: { type: Schema.Types.ObjectId, ref: 'User' }, price: Number,
});
const quote = new Schema({ request: ref('ServiceRequest'), worker: ref('User'), amount: { type: Number, required: true, min: 1 } }, { timestamps: true });
quote.index({ request: 1, worker: 1 }, { unique: true });
export const Quote = model('Quotation', quote);
