import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'

export type Suggestion<T> = { id: string; label: string; detail?: string; value: T }

export default function SearchCombobox<T>({ label, placeholder, icon, selectedLabel, inputRef, lookup, onSelect, onEdit, onCancel, noMatches }: {
  label: string
  placeholder: string
  icon: ReactNode
  selectedLabel: string
  inputRef: RefObject<HTMLInputElement>
  lookup: (query: string) => Suggestion<T>[] | Promise<Suggestion<T>[]>
  onSelect: (value: T) => void
  onEdit: (text: string) => void
  onCancel?: () => void
  noMatches: string
}) {
  const inputId = useId()
  const listId = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [response, setResponse] = useState<{ query: string; matches?: Suggestion<T>[] }>()
  const activeOption = useRef<HTMLLIElement>(null)
  const value = draft ?? selectedLabel
  const query = draft?.trim() ?? ''
  const current = response?.query === query ? response : undefined
  const matches = current?.matches ?? []
  const expanded = open && matches.length > 0
  const status = open && query && !expanded
    ? !current ? 'Looking for matches…' : current.matches ? noMatches : 'Suggestions unavailable. Edit your search to retry.'
    : ''

  useEffect(() => {
    if (!query) return
    let active = true
    Promise.resolve().then(() => lookup(query)).then(matches => {
      if (active) setResponse({ query, matches })
    }).catch(() => {
      if (active) setResponse({ query })
    })
    return () => { active = false }
  }, [lookup, query])

  function choose(suggestion: Suggestion<T>) {
    setDraft(null)
    setOpen(false)
    setActiveIndex(-1)
    onSelect(suggestion.value)
  }

  function edit(text: string) {
    setDraft(text)
    setOpen(true)
    setActiveIndex(-1)
    onEdit(text)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      setOpen(false)
      setActiveIndex(-1)
      if (onCancel) {
        setDraft(null)
        onCancel()
      }
    } else if (matches.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      setOpen(true)
      const next = event.key === 'ArrowDown'
        ? Math.min(activeIndex + 1, matches.length - 1)
        : activeIndex < 0 ? matches.length - 1 : Math.max(activeIndex - 1, 0)
      setActiveIndex(next)
      requestAnimationFrame(() => activeOption.current?.scrollIntoView({ block: 'nearest' }))
    } else if (event.key === 'Enter' && expanded) {
      event.preventDefault()
      choose(matches[activeIndex] ?? matches[0])
    }
  }

  return <div className="lookup-field lookup-combobox">
    <label htmlFor={inputId}>{label}</label>
    <div className="lookup-control">
      {icon}
      <input
        id={inputId}
        ref={inputRef}
        type="text"
        role="combobox"
        placeholder={placeholder}
        value={value}
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={expanded && matches[activeIndex] ? `${listId}-${activeIndex}` : undefined}
        onFocus={event => { setOpen(true); if (draft === null) event.target.select() }}
        onBlur={() => { setOpen(false); setActiveIndex(-1) }}
        onChange={event => edit(event.target.value)}
        onKeyDown={handleKeyDown}
      />
      {value && <button className="lookup-clear" type="button" aria-label={`Clear ${label.toLowerCase()}`} onMouseDown={event => event.preventDefault()} onClick={() => {
        edit('')
        inputRef.current?.focus()
      }}><X size={16} aria-hidden /></button>}
    </div>
    {expanded && <ul className="lookup-suggestions" id={listId} role="listbox" aria-label={`${label} suggestions`}>
      {matches.map((suggestion, index) => <li
        key={suggestion.id}
        id={`${listId}-${index}`}
        ref={activeIndex === index ? activeOption : undefined}
        role="option"
        aria-selected={activeIndex === index}
        onMouseDown={event => event.preventDefault()}
        onClick={() => choose(suggestion)}
      >
        <strong>{suggestion.label}</strong>
        {suggestion.detail && <span>{suggestion.detail}</span>}
      </li>)}
    </ul>}
    <div className={status ? 'lookup-suggestions lookup-suggestion-status' : 'sr-only'} role="status">{status}</div>
  </div>
}
