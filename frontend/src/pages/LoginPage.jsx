import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, ArrowRight } from 'lucide-react';
import { useAuth, useToast } from '../context/hooks';
import { apiFetch } from '../services/api';
import { Modal } from '../components/UI';

export default function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [branding, setBranding] = useState({ college_name: 'CampusConnect Digital ERP', tagline: 'Unified Institution Management', logo_url: '/tkcet-logo.jpg' });
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [remember, setRemember] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');

  useEffect(() => {
    apiFetch('/admissions/options')
      .then((res) => {
        if (res?.college?.college_name) setBranding(res.college);
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(identifier, password, remember);
      toast.success('Welcome to CampusConnect CCMS');
      navigate('/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/auth/forgot-password', { method: 'POST', body: { email: resetEmail } });
      toast.info(res.message);
      setForgotOpen(false);
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0B1F3A] via-[#0F294A] to-[#1E3A8A] flex items-center justify-center p-4">
      <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 bg-white rounded-3xl shadow-2xl overflow-hidden">
        {/* Left Brand Panel */}
        <div className="lg:col-span-5 bg-[#0F294A] text-white p-8 lg:p-10 flex flex-col justify-between relative overflow-hidden">
          <div className="absolute -right-16 -top-16 w-56 h-56 rounded-full bg-sky-500/15 blur-2xl" />
          <div>
            <div className="flex items-center gap-3.5">
              <img src={branding.logo_url || '/tkcet-logo.jpg'} alt="Institution Emblem" className="w-16 h-16 rounded-full object-cover border-2 border-amber-300/70 bg-white shadow-md shrink-0" />
              <div>
                <h1 className="text-lg font-bold tracking-tight leading-snug">{branding.college_name}</h1>
                {branding.tagline && <p className="text-xs text-amber-300 font-semibold italic mt-0.5">"{branding.tagline}"</p>}
              </div>
            </div>

            <h2 className="text-2xl lg:text-3xl font-bold mt-8 leading-snug">
              CampusConnect Digital ERP
            </h2>
            <p className="text-sm text-slate-300 mt-3 leading-relaxed">
              Manage admissions, engineering academics, attendance, finance, examinations, hostel, transport, library, placements, and payroll from one unified portal.
            </p>
          </div>
        </div>

        {/* Right Login Form */}
        <div className="lg:col-span-7 p-8 lg:p-12 flex flex-col justify-center">
          <div className="max-w-md w-full mx-auto">
            <h2 className="text-2xl font-bold text-slate-900">Sign in to your portal</h2>
            <p className="text-sm text-slate-500 mt-1">
              Enter your institutional email or username to access your role dashboard.
            </p>

            {error && (
              <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email or Username</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. admin@campusconnect.edu"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-300 focus:border-blue-600 focus:ring-2 focus:ring-blue-100 outline-none text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label className="flex items-center gap-2 text-slate-600 cursor-pointer">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="rounded border-slate-300 text-blue-700" />
                  Remember me
                </label>
                <button type="button" onClick={() => setForgotOpen(true)} className="text-blue-700 font-semibold hover:underline">
                  Forgot password?
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-[#0F294A] hover:bg-[#1E3A8A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-60"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-600">
              <span>Prospective student?</span>
              <Link to="/apply" className="text-blue-700 font-semibold hover:underline">
                Submit Online Admission Application →
              </Link>
            </div>
          </div>
        </div>
      </div>

      <Modal open={forgotOpen} onClose={() => setForgotOpen(false)} title="Reset Account Password" maxWidth="max-w-md">
        <form onSubmit={handleForgot} className="space-y-4">
          <p className="text-xs text-slate-600">Enter your registered institutional email address to initiate a password reset.</p>
          <input
            type="email"
            required
            value={resetEmail}
            onChange={(e) => setResetEmail(e.target.value)}
            placeholder="name@campusconnect.edu"
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-blue-600"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setForgotOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold">Cancel</button>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold">Send Reset Link</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
