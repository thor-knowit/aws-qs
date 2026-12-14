import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { useAppStore } from '@/popup/store'

/** The row Enter would launch from the search field. */
const active = () => document.querySelector('[data-active] .row-main') as HTMLElement
/** The row drawn as highlighted. */
const highlighted = () => document.querySelector('.result.selected .row-main') as HTMLElement

describe('App (popup)', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    useAppStore.setState(useAppStore.getInitialState())
  })

  it('renders the extension shell', async () => {
    render(<App />)

    expect(await screen.findByText('Catalog')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Search catalog' })).toBeInTheDocument()
  })

  it('renders search results when typing', async () => {
    render(<App />)

    const input = await screen.findByRole('textbox', { name: 'Search catalog' })
    fireEvent.change(input, { target: { value: 'admin' } })

    const adminResults = await screen.findAllByText('Admin')
    expect(adminResults.length).toBeGreaterThan(0)
  })

  it('shows pinned targets with path context', async () => {
    render(<App />)

    const pinned = await screen.findByText('Pinned')
    const section = pinned.closest('section') as HTMLElement
    const admin = within(section).getByRole('button', { name: /Switch to Admin, AdministratorAccess/ })
    expect(admin).toHaveTextContent('Acme Corp / Production')
    expect(admin).toHaveTextContent('acme-prod')
    expect(admin).toHaveTextContent('123456789012')
  })

  it('has a settings button to open the options page', async () => {
    render(<App />)

    const settingsButton = await screen.findByTitle('Settings')
    expect(settingsButton).toBeInTheDocument()
  })

  it('keeps focus in search, bounds selection and switches only the active result', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('chrome', { runtime: { sendMessage } })
    render(<App />)
    const input = await screen.findByRole('textbox', { name: 'Search catalog' })
    fireEvent.change(input, { target: { value: 'production' } })
    expect(active()).toHaveTextContent('AdministratorAccess')
    fireEvent.mouseMove(screen.getByText('Read Only'))
    expect(active()).toHaveTextContent('AdministratorAccess')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(active()).toHaveTextContent('AdministratorAccess')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(active()).toHaveTextContent('ReadOnlyAccess')
    expect(highlighted()).toBe(active())
    expect(input).toHaveFocus()
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      url: expect.stringContaining('roleName=ReadOnlyAccess'), automation: undefined,
    }))

    fireEvent.keyDown(input, { key: 'ArrowUp' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      url: expect.stringContaining('roleName=AdministratorAccess'), automation: expect.any(Object),
    }))
    fireEvent.change(input, { target: { value: 'not-in-catalog' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(sendMessage).toHaveBeenCalledTimes(2)
    expect(screen.getByText('No matches')).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(input).toHaveValue('')
    expect(screen.getByText('Catalog')).toBeVisible()
  })

  it('keeps new keystrokes and their results when storage echoes an earlier query', async () => {
    render(<App />)
    const input = await screen.findByRole('textbox', { name: 'Search catalog' })
    fireEvent.change(input, { target: { value: 'a' } })
    const earlier = useAppStore.getState().state
    fireEvent.change(input, { target: { value: 'acme-stage' } })
    act(() => { useAppStore.setState({ state: earlier }) })
    expect(input).toHaveValue('acme-stage')
    expect(active()).toHaveTextContent('PowerUserAccess')
  })

  it('navigates quick access without a query and lets the user unpin without launching', async () => {
    const launch = vi.fn()
    vi.stubGlobal('open', launch)
    render(<App />)
    const input = await screen.findByRole('textbox', { name: 'Search catalog' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(active()).toHaveTextContent('Support')
    const pinned = screen.getByText('Pinned').closest('section')!
    fireEvent.click(within(pinned).getByRole('button', { name: 'Unpin Support' }))
    expect(within(pinned).queryByText('Support')).not.toBeInTheDocument()
    expect(launch).not.toHaveBeenCalled()
    await waitFor(() => expect(input).toHaveFocus())
  })

  it('highlights the focused row, not the hovered one, and does not announce hover', async () => {
    render(<App />)
    await screen.findByRole('textbox', { name: 'Search catalog' })
    const admin = screen.getAllByRole('button', { name: /Switch to Admin/ })[0]
    act(() => admin.focus())
    fireEvent.mouseMove(screen.getAllByText('Support')[0])
    expect(highlighted()).toBe(admin)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })

  it('does not present an empty folder as expandable', async () => {
    render(<App />)
    await screen.findByRole('textbox', { name: 'Search catalog' })
    act(() => { useAppStore.getState().createFolder({ name: 'Empty', parentId: null }) })
    expect(screen.queryByRole('button', { name: /^Empty/ })).not.toBeInTheDocument()
    expect(screen.getByText('Empty')).toBeVisible()
  })

  it('moves between rows with the arrow keys once focus has left the search field', async () => {
    render(<App />)
    const input = await screen.findByRole('textbox', { name: 'Search catalog' })
    const rows = Array.from(document.querySelectorAll<HTMLElement>('.row-main'))
    act(() => rows[0].focus())
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' })
    expect(rows[1]).toHaveFocus()
    fireEvent.keyDown(rows[1], { key: 'ArrowUp' })
    fireEvent.keyDown(rows[0], { key: 'ArrowUp' })
    expect(input).toHaveFocus()
  })
})
