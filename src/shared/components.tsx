import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes } from 'react'
import { cn } from '@/shared/utils'

const paths = {
  search: 'M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
  settings: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7 M10 2h4l.7 2.5 2 .9 2.4-1.1 2.1 3.5-2 2 .2 2.2-.2 2.2 2 2-2.1 3.5-2.4-1.1-2 .9L14 22h-4l-.7-2.5-2-.9-2.4 1.1-2.1-3.5 2-2L4.6 12l.2-2.2-2-2 2.1-3.5 2.4 1.1 2-.9Z',
  star: 'M12 2.5l3 6.1 6.8 1-4.9 4.8 1.2 6.7-6.1-3.2-6.1 3.2 1.2-6.7-4.9-4.8 6.8-1Z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
  catalog: 'M3 5h7v5H3z M14 5h7v5h-7z M3 14h7v5H3z M14 14h7v5h-7z',
  folder: 'M2 6a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
  edit: 'M15 5l4 4 M3 21l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16Z',
  right: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12M6 18 18 6',
  launch: 'M5 19 19 5M6 5h13v13',
  plus: 'M5 12h14M12 5v14',
  up: 'M12 20V4m-7 7 7-7 7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
  transfer: 'M3 8h17l-5-5M21 16H4l5 5',
  sliders: 'M3 7h3m5 0h10M3 17h10m5 0h3 M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  key: 'M14 14a6 6 0 1 0-4-4L3 17v4h4v-3h3z M16 8h.01',
}

export function Icon({ name, size = 16, className }: { name: keyof typeof paths; size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} className={cn('shrink-0', className)} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}

export function FolderIcon({ color, size }: { color?: string; size?: number }) {
  return (
    <span style={{ color: color || '#f59e0b' }}>
      <Icon name="folder" className="folder-icon" size={size} />
    </span>
  )
}

export function TextField({ error, label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <input {...props} id={id} className="field" aria-invalid={!!error} aria-describedby={error ? id + '-error' : undefined} />
      {error && <p id={id + '-error'} className="error mt-1" role="alert">{error}</p>}
    </div>
  )
}

export function ActionButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cn('action', className)} {...props} />
}
