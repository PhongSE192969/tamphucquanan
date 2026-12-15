import React, { useEffect, useId, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

// Slice display rows only; financial totals always use the original API data.
export function usePagination(rows, initialSize = 6, resetKey = '') {
  const [selection, setSelection] = useState({ page: 1, size: initialSize, key: resetKey });
  useEffect(() => {
    setSelection((current) => current.key === resetKey ? current : { ...current, page: 1, key: resetKey });
  }, [resetKey]);
  const pageSize = selection.size;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = selection.key === resetKey ? Math.min(selection.page, pageCount) : 1;
  const setPage = (next) => setSelection({ page: Math.min(Math.max(next, 1), pageCount), size: pageSize, key: resetKey });
  const setPageSize = (size) => setSelection({ page: 1, size, key: resetKey });
  return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize, pageCount, setPage, setPageSize };
}

export default function Pagination({ pagination, label, sizes = [6, 12, 24] }) {
  const id = useId();
  const { total, page, pageSize, pageCount, setPage, setPageSize } = pagination;
  if (!total) return null;
  const start = (page - 1) * pageSize + 1;
  const pages = Array.from({ length: Math.min(pageCount, 5) }, (_, i) => Math.min(Math.max(page - 2, 1), Math.max(pageCount - 4, 1)) + i);
  return (
    <nav className="staff-pagination" aria-label={`Phân trang ${label}`}>
      <span className="staff-pagination-range">{start}–{Math.min(page * pageSize, total)} / {total}</span>
      <label className="staff-page-size" htmlFor={id}>
        <span>Mỗi trang</span>
        <select id={id} value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>
          {sizes.map((size) => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
      {pageCount > 1 && <div className="staff-page-buttons">
        <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)} aria-label={`Trang trước — ${label}`}><ChevronLeft size={16} /></button>
        {pages.map((number) => <button type="button" className="staff-page-number" key={number} aria-label={`Trang ${number} — ${label}`} aria-current={number === page ? 'page' : undefined} onClick={() => setPage(number)}>{number}</button>)}
        <button type="button" disabled={page === pageCount} onClick={() => setPage(page + 1)} aria-label={`Trang sau — ${label}`}><ChevronRight size={16} /></button>
      </div>}
    </nav>
  );
}
