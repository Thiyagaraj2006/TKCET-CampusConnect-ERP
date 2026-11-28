import React, { useEffect, useState } from 'react';
import { Plus, BookOpen, RotateCcw, Edit2, Trash2 } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth, useToast } from '../context/hooks';
import { ConfirmModal, LoadingSpinner, Modal, PageHeader, Pagination, StatusBadge, UserSearchPicker } from '../components/UI';

const emptyBook = { isbn: '', title: '', author: '', publisher: '', category: 'Computer Science', edition: '1st', quantity: 5, shelf_location: 'A-10' };

export default function LibraryPage() {
  const { user } = useAuth();
  const toast = useToast();
  const canManage = user?.role === 'Admin' || user?.is_institution_leader || (user?.role === 'Staff' && /library/i.test(user?.staff_designation || ''));

  const [tab, setTab] = useState('catalog');
  const [books, setBooks] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [txPage, setTxPage] = useState(1);
  const [txTotal, setTxTotal] = useState(0);
  const [borrowers, setBorrowers] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [bookModal, setBookModal] = useState(false);
  const [editingBookId, setEditingBookId] = useState(null);
  const [bookForm, setBookForm] = useState(emptyBook);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [issueModal, setIssueModal] = useState(false);
  const [issueForm, setIssueForm] = useState({ book_id: '', borrower_user_id: '', borrower_type: 'Student' });

  const load = async () => {
    setLoading(true);
    try {
      const [bRes, tRes, uRes] = await Promise.all([
        apiFetch(`/library/books?search=${encodeURIComponent(search)}`),
        apiFetch(`/library/transactions?page=${txPage}&limit=25`),
        canManage && borrowers.length === 0 ? apiFetch('/library/borrowers') : Promise.resolve(null),
      ]);
      setBooks(bRes.data || []);
      setTransactions(tRes.data || []);
      setTxTotal(tRes.total || 0);
      if (uRes?.data) setBorrowers(uRes.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [search, txPage]);

  const saveBook = async (e) => {
    e.preventDefault();
    try {
      if (editingBookId) {
        await apiFetch(`/library/books/${editingBookId}`, { method: 'PUT', body: bookForm });
        toast.success('Book updated');
      } else {
        await apiFetch('/library/books', { method: 'POST', body: bookForm });
        toast.success('Book registered');
      }
      setEditingBookId(null);
      setBookForm(emptyBook);
      setBookModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const confirmDeleteBook = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/library/books/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Book removed from catalog');
      setDeleteTarget(null);
      load();
    } catch (err) { toast.error(err.message); } finally {
      setDeleting(false);
    }
  };

  const issueBook = async (e) => {
    e.preventDefault();
    if (!issueForm.borrower_user_id) {
      toast.error('Please search and select a borrower first');
      return;
    }
    try {
      await apiFetch('/library/issue', { method: 'POST', body: issueForm });
      toast.success('Book issued successfully');
      setIssueForm({ book_id: '', borrower_user_id: '', borrower_type: 'Student' });
      setIssueModal(false);
      load();
    } catch (err) { toast.error(err.message); }
  };

  const returnBook = async (id) => {
    const res = await apiFetch(`/library/transactions/${id}/return`, { method: 'POST' });
    toast.success(`Returned! Late fine: ₹${res.fine_amount}`);
    load();
  };

  const renewBook = async (id) => {
    const res = await apiFetch(`/library/transactions/${id}/renew`, { method: 'POST' });
    toast.success(`Renewed until ${res.due_date}`);
    load();
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Library Management"
        subtitle="Catalog search, book issue/return, renewals, and automated late-fine tracking"
        actions={canManage && (
          <div className="flex gap-2">
            <button onClick={() => setIssueModal(true)} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold">Issue Book</button>
            <button onClick={() => { setEditingBookId(null); setBookForm(emptyBook); setBookModal(true); }} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold"><Plus className="w-4 h-4" />Add Book</button>
          </div>
        )}
      />

      <div className="flex flex-wrap gap-2">
        <button onClick={() => setTab('catalog')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'catalog' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>Book Catalog</button>
        <button onClick={() => setTab('transactions')} className={`px-4 py-2 rounded-xl text-xs font-semibold ${tab === 'transactions' ? 'bg-[#0F294A] text-white' : 'bg-white border border-slate-200'}`}>Borrowing & Transactions</button>
      </div>

      {tab === 'catalog' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by title, author, ISBN, or book code..." className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs" />
        </div>
      )}

      {loading ? <LoadingSpinner /> : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          {tab === 'catalog' ? (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Code</th><th className="p-3">Title & Author</th><th className="p-3">ISBN</th><th className="p-3">Category</th><th className="p-3">Copies</th><th className="p-3">Shelf</th><th className="p-3">Status</th>{canManage && <th className="p-3 text-right">Actions</th>}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {books.map((b) => (
                  <tr key={b.id}>
                    <td className="p-3 font-bold text-[#0F294A]">{b.book_code}</td>
                    <td className="p-3"><div className="font-semibold flex items-center gap-1.5"><BookOpen className="w-3.5 h-3.5 text-blue-700" />{b.title}</div><div className="text-[11px] text-slate-500">{b.author} • {b.publisher}</div></td>
                    <td className="p-3">{b.isbn}</td>
                    <td className="p-3">{b.category}</td>
                    <td className="p-3 font-semibold">{b.available_copies} / {b.quantity}</td>
                    <td className="p-3">{b.shelf_location}</td>
                    <td className="p-3"><StatusBadge status={b.status} /></td>
                    {canManage && (
                      <td className="p-3 text-right space-x-1 whitespace-nowrap">
                        <button
                          onClick={() => {
                            setEditingBookId(b.id);
                            setBookForm({
                              isbn: b.isbn || '', title: b.title || '', author: b.author || '',
                              publisher: b.publisher || '', category: b.category || 'Computer Science',
                              edition: b.edition || '1st', quantity: b.quantity ?? 1, shelf_location: b.shelf_location || 'A-10',
                            });
                            setBookModal(true);
                          }}
                          title="Edit book"
                          className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-700"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button onClick={() => setDeleteTarget(b)} title="Delete book" className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200"><tr><th className="p-3">Book</th><th className="p-3">Borrower</th><th className="p-3">Issued</th><th className="p-3">Due Date</th><th className="p-3">Fine</th><th className="p-3">Status</th><th className="p-3 text-right">Action</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="p-3 font-semibold">{t.book_code} - {t.book_title}</td>
                    <td className="p-3">{t.borrower_name} ({t.borrower_type})</td>
                    <td className="p-3">{t.issue_date}</td>
                    <td className="p-3">{t.due_date}</td>
                    <td className="p-3 font-bold text-rose-700">₹{t.fine_amount}</td>
                    <td className="p-3"><StatusBadge status={t.status} /></td>
                    <td className="p-3 text-right space-x-1">
                      {['Issued', 'Overdue'].includes(t.status) && (
                        <>
                          <button onClick={() => renewBook(t.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 font-semibold"><RotateCcw className="w-3 h-3" />Renew</button>
                          {canManage && <button onClick={() => returnBook(t.id)} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">Return</button>}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={txPage} total={txTotal} limit={25} onPageChange={setTxPage} />
            </>
          )}
        </div>
      )}

      <Modal open={bookModal} onClose={() => { setBookModal(false); setEditingBookId(null); }} title={editingBookId ? 'Edit Book Record' : 'Register New Book'} maxWidth="max-w-md">
        <form onSubmit={saveBook} className="space-y-3 text-xs">
          <div><label className="font-semibold">Title *</label><input required value={bookForm.title} onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div><label className="font-semibold">Author *</label><input required value={bookForm.author} onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">ISBN *</label><input required value={bookForm.isbn} onChange={(e) => setBookForm({ ...bookForm, isbn: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Category *</label><input required value={bookForm.category} onChange={(e) => setBookForm({ ...bookForm, category: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Quantity</label><input type="number" min="1" value={bookForm.quantity} onChange={(e) => setBookForm({ ...bookForm, quantity: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
            <div><label className="font-semibold">Shelf</label><input value={bookForm.shelf_location} onChange={(e) => setBookForm({ ...bookForm, shelf_location: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300" /></div>
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">{editingBookId ? 'Save Book Changes' : 'Add Book to Catalog'}</button>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteBook}
        title="Remove Book"
        message={deleteTarget ? `Remove "${deleteTarget.title}" (${deleteTarget.book_code}) from the library catalog?` : ''}
        loading={deleting}
      />

      <Modal open={issueModal} onClose={() => setIssueModal(false)} title="Issue Book" maxWidth="max-w-md">
        <form onSubmit={issueBook} className="space-y-3 text-xs">
          <div><label className="font-semibold">Book *</label><select required value={issueForm.book_id} onChange={(e) => setIssueForm({ ...issueForm, book_id: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300"><option value="">Select Book</option>{books.filter((b) => b.available_copies > 0).map((b) => <option key={b.id} value={b.id}>{b.book_code} - {b.title} ({b.available_copies} left)</option>)}</select></div>
          <div>
            <label className="font-semibold block mb-1">Borrower (Student / Faculty / Staff) *</label>
            <UserSearchPicker
              users={borrowers}
              value={issueForm.borrower_user_id}
              onChange={(uid, uObj) => setIssueForm({
                ...issueForm,
                borrower_user_id: uid,
                borrower_type: uObj?.role_name || 'Student',
              })}
              placeholder="Type borrower name, register no, or employee ID..."
              required
            />
          </div>
          <button type="submit" className="w-full py-2 rounded-xl bg-[#0F294A] text-white font-semibold">Issue Book</button>
        </form>
      </Modal>
    </div>
  );
}
