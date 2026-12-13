import React, {useEffect, useMemo, useRef, useState} from 'react'
import {
  ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpDown, Check, ChevronDown, ChevronLeft,
  ChevronRight, Columns3, Copy, Rows3, Search, SlidersHorizontal, X,
} from 'lucide-react'
import './DataTable.css'

/**
 * Shared status badge with semantic tone.
 */
export function StatusBadge({status}) {
  const value = String(status ?? '—')
  const normalized = value.toLowerCase()
  const tone = ['active', 'available', 'won', 'paid', 'completed', 'sold', 'resolved', 'verified', 'enabled', 'deal final', 'delivered', 'done deal', 'follow-ups', 'hot'].includes(normalized)
    ? 'green'
    : ['overdue', 'lost', 'inactive', 'cancelled', 'failed', 'suspended', 'deactivated', 'archived', 'expired', 'disabled', 'retired', 'unapproved'].includes(normalized)
      ? 'red'
      : ['negotiation', 'hot', 'visit', 'urgent', 'high'].includes(normalized)
        ? 'amber'
        : 'blue'
  return <span className={'adt-badge ' + tone}>{value.replaceAll('_', ' ')}</span>
}

/**
 * Copyable text pill for IDs, emails, transaction references, and codes.
 */
export function CopyableText({value, label}) {
  const [copied, setCopied] = useState(false)
  if (!value || value === '—') return <span className="adt-muted">—</span>
  async function copy(event) {
    event.stopPropagation()
    try {
      await navigator.clipboard.writeText(String(value))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }
  return (
    <span className="adt-copy-wrap">
      <span className="adt-copy-val" title={String(value)}>{label ?? value}</span>
      <button
        type="button"
        className={'adt-copy-btn' + (copied ? ' copied' : '')}
        onClick={copy}
        aria-label={'Copy ' + value}
        title={copied ? 'Copied!' : 'Copy to clipboard'}
      >
        {copied ? <Check size={12}/> : <Copy size={12}/>}
      </button>
    </span>
  )
}

function csvEscape(cell) {
  const value = String(cell ?? '')
  return '"' + (/^[=+\-@\t\r\n]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
}

export function exportRowsToCsv(filename, columns, rows) {
  const header = columns.map(col => csvEscape(col.label)).join(',')
  const body = rows.map(row => columns.map(col => {
    const raw = col.exportValue ? col.exportValue(row) : col.sortValue ? col.sortValue(row) : row[col.key]
    return csvEscape(raw)
  }).join(','))
  const csv = [header, ...body].join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Advanced interactive DataTable with:
 * - Instant search & clear
 * - Quick filter chips (e.g., status counts)
 * - Multi-type column sorting (string, number, date)
 * - Column visibility toggles
 * - Row density switcher (compact, comfortable, spacious)
 * - Row selection + bulk action bar + CSV export
 * - Expandable row detail panel
 * - Client-side pagination (optional)
 */
export default function AdvancedDataTable({
  rows = [],
  columns = [],
  rowKey = row => row.id,
  onRowClick,
  renderExpanded,
  selectable = false,
  selectedIds: controlledSelected,
  onSelectionChange,
  bulkActions,
  searchable = true,
  searchPlaceholder = 'Filter table…',
  quickFilters,
  initialSort = null,
  paginate = true,
  defaultPageSize = 10,
  exportFilename,
  emptyMessage = 'No records match the current view.',
  toolbarExtra,
  compactMode = true,
}) {
  const [query, setQuery] = useState('')
  const [activeChip, setActiveChip] = useState('')
  const [sort, setSort] = useState(initialSort)
  const [density, setDensity] = useState(compactMode ? 'compact' : 'comfortable')
  const [pageSize, setPageSize] = useState(defaultPageSize)
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState(() => new Set())
  const [internalSelected, setInternalSelected] = useState([])
  const [hiddenCols, setHiddenCols] = useState(() => new Set(columns.filter(c => c.defaultHidden).map(c => c.key)))
  const [colsOpen, setColsOpen] = useState(false)
  const colsMenuRef = useRef(null)

  const selectedIds = controlledSelected ?? internalSelected
  const setSelectedIds = onSelectionChange ?? setInternalSelected

  useEffect(() => {
    if (!colsOpen) return
    function onOutside(event) {
      if (colsMenuRef.current && !colsMenuRef.current.contains(event.target)) setColsOpen(false)
    }
    window.addEventListener('mousedown', onOutside)
    return () => window.removeEventListener('mousedown', onOutside)
  }, [colsOpen])

  useEffect(() => {
    setPage(1)
  }, [query, activeChip, pageSize, rows.length])

  const visibleColumns = useMemo(
    () => columns.filter(col => !hiddenCols.has(col.key)),
    [columns, hiddenCols],
  )

  const chipCounts = useMemo(() => {
    if (!quickFilters?.options) return {}
    const counts = {'': rows.length}
    for (const opt of quickFilters.options) {
      counts[opt.value] = rows.filter(row => quickFilters.match(row, opt.value)).length
    }
    return counts
  }, [rows, quickFilters])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter(row => {
      if (activeChip && quickFilters && !quickFilters.match(row, activeChip)) return false
      if (!q) return true
      return columns.some(col => {
        if (col.searchable === false) return false
        const val = col.searchValue ? col.searchValue(row) : col.sortValue ? col.sortValue(row) : row[col.key]
        return val != null && String(val).toLowerCase().includes(q)
      })
    })
  }, [rows, query, activeChip, quickFilters, columns])

  const sorted = useMemo(() => {
    if (!sort?.key) return filtered
    const col = columns.find(c => c.key === sort.key)
    if (!col) return filtered
    const dir = sort.dir === -1 ? -1 : 1
    return [...filtered].sort((a, b) => {
      const av = col.sortValue ? col.sortValue(a) : a[col.key]
      const bv = col.sortValue ? col.sortValue(b) : b[col.key]
      if (av == null && bv == null) return 0
      if (av == null) return 1
      if (bv == null) return -1
      if (col.type === 'number') return (Number(av) - Number(bv)) * dir
      if (col.type === 'boolean') return ((av ? 1 : 0) - (bv ? 1 : 0)) * dir
      return String(av).localeCompare(String(bv), undefined, {numeric: true, sensitivity: 'base'}) * dir
    })
  }, [filtered, sort, columns])

  const totalPages = paginate ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1
  const safePage = Math.min(page, totalPages)
  const pageRows = useMemo(() => {
    if (!paginate) return sorted
    const start = (safePage - 1) * pageSize
    return sorted.slice(start, start + pageSize)
  }, [sorted, paginate, safePage, pageSize])

  const pageKeys = pageRows.map(rowKey)
  const allPageSelected = pageKeys.length > 0 && pageKeys.every(id => selectedIds.includes(id))
  const somePageSelected = pageKeys.some(id => selectedIds.includes(id))

  function toggleSort(col) {
    if (col.sortable === false) return
    setSort(current => {
      if (!current || current.key !== col.key) return {key: col.key, dir: 1}
      if (current.dir === 1) return {key: col.key, dir: -1}
      return null
    })
  }

  function toggleAllPage(checked) {
    if (checked) {
      setSelectedIds(Array.from(new Set([...selectedIds, ...pageKeys])))
    } else {
      setSelectedIds(selectedIds.filter(id => !pageKeys.includes(id)))
    }
  }

  function toggleRow(id) {
    setSelectedIds(selectedIds.includes(id) ? selectedIds.filter(x => x !== id) : [...selectedIds, id])
  }

  function toggleExpand(id, event) {
    event.stopPropagation()
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleColumn(key) {
    setHiddenCols(prev => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else if (visibleColumns.length > 1) {
        next.add(key)
      }
      return next
    })
  }

  const selectedRows = useMemo(() => rows.filter(r => selectedIds.includes(rowKey(r))), [rows, selectedIds, rowKey])

  const pageNumbers = useMemo(() => {
    if (totalPages <= 5) return Array.from({length: totalPages}, (_, i) => i + 1)
    const set = new Set([1, totalPages, safePage, Math.max(1, safePage - 1), Math.min(totalPages, safePage + 1)])
    return Array.from(set).sort((a, b) => a - b)
  }, [totalPages, safePage])

  return (
    <div className={'adt-root adt-density-' + density}>
      {(searchable || quickFilters || columns.length > 1 || exportFilename || toolbarExtra) && (
        <div className="adt-toolbar">
          <div className="adt-toolbar-left">
            {searchable && (
              <label className="adt-search">
                <Search size={15}/>
                <input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder}
                />
                {query && (
                  <button type="button" className="adt-clear-btn" onClick={() => setQuery('')} aria-label="Clear filter">
                    <X size={13}/>
                  </button>
                )}
              </label>
            )}
            {toolbarExtra}
          </div>

          <div className="adt-toolbar-right">
            <span className="adt-count-pill">
              <SlidersHorizontal size={12}/>
              {filtered.length === rows.length ? `${rows.length} rows` : `${filtered.length} of ${rows.length}`}
            </span>

            <div className="adt-segmented" role="group" aria-label="Row density">
              {[
                ['compact', 'Compact'],
                ['comfortable', 'Default'],
                ['spacious', 'Relaxed'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={density === key ? 'active' : ''}
                  onClick={() => setDensity(key)}
                  title={label + ' density'}
                >
                  {key === 'compact' ? <Rows3 size={13}/> : null}
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="adt-col-menu-wrap" ref={colsMenuRef}>
              <button
                type="button"
                className="secondary adt-tool-btn"
                onClick={() => setColsOpen(v => !v)}
                aria-expanded={colsOpen}
                title="Show or hide columns"
              >
                <Columns3 size={14}/>
                <span>Columns</span>
                <ChevronDown size={13}/>
              </button>
              {colsOpen && (
                <div className="adt-col-popover" role="menu">
                  <strong>Visible columns</strong>
                  {columns.map(col => (
                    <label key={col.key} className="adt-col-option">
                      <input
                        type="checkbox"
                        checked={!hiddenCols.has(col.key)}
                        onChange={() => toggleColumn(col.key)}
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {exportFilename && (
              <button
                type="button"
                className="secondary adt-tool-btn"
                onClick={() => exportRowsToCsv(exportFilename, visibleColumns, selectedRows.length ? selectedRows : sorted)}
                title={selectedRows.length ? `Export ${selectedRows.length} selected rows` : 'Export visible rows to CSV'}
              >
                <ArrowDownToLine size={14}/>
                <span>{selectedRows.length ? `Export (${selectedRows.length})` : 'CSV'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {quickFilters?.options?.length > 0 && (
        <div className="adt-chips" role="tablist" aria-label="Quick filters">
          <button
            type="button"
            className={'adt-chip' + (activeChip === '' ? ' active' : '')}
            onClick={() => setActiveChip('')}
          >
            All <span>{chipCounts[''] ?? rows.length}</span>
          </button>
          {quickFilters.options.map(opt => (
            <button
              key={opt.value}
              type="button"
              className={'adt-chip' + (activeChip === opt.value ? ' active' : '')}
              onClick={() => setActiveChip(activeChip === opt.value ? '' : opt.value)}
            >
              {opt.label} <span>{chipCounts[opt.value] ?? 0}</span>
            </button>
          ))}
        </div>
      )}

      {selectable && selectedIds.length > 0 && (
        <div className="adt-bulk-bar" role="region" aria-label="Bulk actions">
          <span><strong>{selectedIds.length}</strong> selected</span>
          <div className="adt-bulk-actions">
            {bulkActions && bulkActions(selectedRows, () => setSelectedIds([]))}
            {exportFilename && (
              <button
                type="button"
                className="secondary"
                onClick={() => exportRowsToCsv(exportFilename, visibleColumns, selectedRows)}
              >
                <ArrowDownToLine size={14}/> Export selected
              </button>
            )}
            <button type="button" className="adt-clear-sel" onClick={() => setSelectedIds([])}>
              Clear
            </button>
          </div>
        </div>
      )}

      <div className="adt-scroll">
        <table className="adt-table">
          <thead>
            <tr>
              {selectable && (
                <th className="adt-th-check" scope="col">
                  <input
                    type="checkbox"
                    aria-label="Select all rows on page"
                    checked={allPageSelected}
                    ref={el => { if (el) el.indeterminate = !allPageSelected && somePageSelected }}
                    onChange={e => toggleAllPage(e.target.checked)}
                  />
                </th>
              )}
              {renderExpanded && <th className="adt-th-expand" scope="col"><span className="sr-only">Expand</span></th>}
              {visibleColumns.map(col => {
                const isSortable = col.sortable !== false
                const isSorted = sort?.key === col.key
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={col.align === 'right' ? 'adt-right' : undefined}
                    aria-sort={isSorted ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
                  >
                    {isSortable ? (
                      <button
                        type="button"
                        className={'adt-sort-btn' + (isSorted ? ' sorted' : '')}
                        onClick={() => toggleSort(col)}
                      >
                        <span>{col.label}</span>
                        {isSorted
                          ? (sort.dir === 1 ? <ArrowUp size={13}/> : <ArrowDown size={13}/>)
                          : <ArrowUpDown size={12} className="adt-sort-idle"/>}
                      </button>
                    ) : (
                      <span>{col.label}</span>
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {pageRows.map(row => {
              const key = rowKey(row)
              const isSelected = selectedIds.includes(key)
              const isExpanded = expanded.has(key)
              return (
                <React.Fragment key={key}>
                  <tr
                    className={(onRowClick ? 'adt-clickable ' : '') + (isSelected ? 'adt-selected ' : '') + (isExpanded ? 'adt-expanded-row' : '')}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                  >
                    {selectable && (
                      <td className="adt-td-check" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={'Select row ' + key}
                          checked={isSelected}
                          onChange={() => toggleRow(key)}
                        />
                      </td>
                    )}
                    {renderExpanded && (
                      <td className="adt-td-expand">
                        <button
                          type="button"
                          className="adt-expand-btn"
                          aria-expanded={isExpanded}
                          aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
                          onClick={e => toggleExpand(key, e)}
                        >
                          {isExpanded ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}
                        </button>
                      </td>
                    )}
                    {visibleColumns.map(col => (
                      <td
                        key={col.key}
                        className={(col.align === 'right' ? 'adt-right ' : '') + (col.className || '')}
                      >
                        {col.render ? col.render(row) : (row[col.key] ?? '—')}
                      </td>
                    ))}
                  </tr>
                  {renderExpanded && isExpanded && (
                    <tr className="adt-detail-row">
                      <td colSpan={visibleColumns.length + (selectable ? 1 : 0) + 1}>
                        <div className="adt-detail-panel">
                          {renderExpanded(row)}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              )
            })}
          </tbody>
        </table>
        {!pageRows.length && <p className="empty adt-empty">{emptyMessage}</p>}
      </div>

      {paginate && sorted.length > 0 && (
        <div className="adt-footer">
          <div className="adt-footer-info">
            Showing <strong>{(safePage - 1) * pageSize + 1}</strong>–<strong>{Math.min(safePage * pageSize, sorted.length)}</strong> of <strong>{sorted.length}</strong>
          </div>
          <div className="adt-footer-controls">
            <label className="adt-pagesize">
              Rows
              <select value={pageSize} onChange={e => setPageSize(Number(e.target.value))}>
                {[10, 25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <div className="adt-pages">
              <button
                type="button"
                className="secondary adt-page-btn"
                disabled={safePage <= 1}
                onClick={() => setPage(safePage - 1)}
                aria-label="Previous page"
              >
                <ChevronLeft size={14}/>
              </button>
              {pageNumbers.map((num, idx) => (
                <React.Fragment key={num}>
                  {idx > 0 && pageNumbers[idx - 1] !== num - 1 && <span className="adt-ellipsis">…</span>}
                  <button
                    type="button"
                    className={'adt-page-num' + (num === safePage ? ' active' : '')}
                    onClick={() => setPage(num)}
                  >
                    {num}
                  </button>
                </React.Fragment>
              ))}
              <button
                type="button"
                className="secondary adt-page-btn"
                disabled={safePage >= totalPages}
                onClick={() => setPage(safePage + 1)}
                aria-label="Next page"
              >
                <ChevronRight size={14}/>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
