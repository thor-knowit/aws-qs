import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Options from '@/options/Options'
import { useAppStore } from '@/popup/store'

describe('Options editors', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    useAppStore.setState(useAppStore.getInitialState())
    globalThis.history.replaceState(null, '', '/')
  })

  it('fills the target editor with the selected target on first open', async () => {
    globalThis.history.replaceState(null, '', '/#edit=target-acme-admin')
    render(<Options />)

    expect(await screen.findByDisplayValue('AdministratorAccess')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('123456789012 or alias')).toHaveValue('123456789012')
  })

  it('fills the folder editor with the selected folder on first open', async () => {
    globalThis.history.replaceState(null, '', '/#edit=folder-acme-prod')
    render(<Options />)

    expect(await screen.findByPlaceholderText('Folder name')).toHaveValue('Production')
  })

  it('only removes a populated folder and its descendants after confirmation', async () => {
    globalThis.history.replaceState(null, '', '/#edit=folder-acme')
    render(<Options />)
    const remove = await screen.findByRole('button', { name: 'Delete folder' })
    // jsdom does not implement native dialog methods.
    const dialog = screen.getByRole('dialog', { hidden: true })
    Object.assign(dialog, {
      showModal: () => dialog.setAttribute('open', ''),
      close: () => dialog.removeAttribute('open'),
    })

    fireEvent.click(remove)
    expect(screen.getByRole('dialog', { name: 'Delete “Acme Corp”?' })).toHaveAccessibleDescription(/all targets and subfolders/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText('Production')).toBeVisible()
    expect(screen.getByText('Admin')).toBeVisible()

    fireEvent.click(remove)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete folder and contents' }))
    expect(screen.queryByText('Production')).not.toBeInTheDocument()
    expect(screen.queryByText('Admin')).not.toBeInTheDocument()
    expect(screen.getByText('Beta Retail')).toBeVisible()
    expect(globalThis.location.hash).toBe('')
    expect(await screen.findByText('Deleted folder “Acme Corp”.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Manage your catalog' })).toHaveFocus()
  })

  it('focuses the new view heading after masthead and sidebar navigation', async () => {
    globalThis.history.replaceState(null, '', '/#edit=folder-acme-prod')
    render(<Options />)
    await screen.findByPlaceholderText('Folder name')

    fireEvent.click(screen.getByRole('button', { name: /Switch defaults/ }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Switch defaults' })).toHaveFocus())

    fireEvent.click(screen.getByRole('button', { name: /Admin/ }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit target' })).toHaveFocus())
  })

  it('confirms a created target and focuses its editor', async () => {
    render(<Options />)
    fireEvent.click(await screen.findByRole('button', { name: 'Target' }))
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Billing' } })
    fireEvent.change(screen.getByLabelText('Role name'), { target: { value: 'BillingRead' } })
    fireEvent.change(screen.getByLabelText('Account ID'), { target: { value: '111122223333' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create target' }))

    expect(await screen.findByText('Created target “Billing”.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit target' })).toHaveFocus())
  })

  it('clears the saved message when the draft changes, including the color format button', async () => {
    globalThis.history.replaceState(null, '', '/#edit=folder-acme-prod')
    render(<Options />)
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Changes saved.')).toBeInTheDocument()

    const panel = screen.getByRole('heading', { name: 'Edit folder' }).closest('.panel') as HTMLElement
    const formatButton = within(panel).getAllByRole('button').find((button) => /^(hex|hsl|hsla)$/i.test(button.textContent ?? ''))!
    fireEvent.click(formatButton)
    expect(screen.queryByText('Changes saved.')).not.toBeInTheDocument()
  })

  function stubStorage(set: () => Promise<void>) {
    let loaded = false
    vi.stubGlobal('chrome', {
      storage: { local: { get: async () => ({}), set: () => (loaded ? set() : Promise.resolve()) } },
    })
    return () => { loaded = true }
  }

  function withDialogs() {
    const dialog = screen.getByRole('dialog', { hidden: true })
    Object.assign(dialog, {
      showModal: () => dialog.setAttribute('open', ''),
      close: () => dialog.removeAttribute('open'),
    })
    return dialog
  }

  it('does not confirm a save when the draft changed before the write landed', async () => {
    const pending: Array<() => void> = []
    const finish = () => pending.splice(0).forEach((resolve) => resolve())
    const startFailing = stubStorage(() => new Promise<void>((resolve) => { pending.push(resolve) }))
    globalThis.history.replaceState(null, '', '/#edit=folder-acme-prod')
    render(<Options />)
    const save = await screen.findByRole('button', { name: 'Save changes' })
    startFailing()
    fireEvent.click(save)
    await waitFor(() => expect(pending).toHaveLength(1))
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Prod' } })
    await act(async () => finish())
    expect(screen.queryByText('Changes saved.')).not.toBeInTheDocument()
  })

  it('does not confirm a delete or switch defaults whose write failed while an identical error is showing', async () => {
    const startFailing = stubStorage(() => Promise.reject(new Error('QUOTA_BYTES quota exceeded')))
    globalThis.history.replaceState(null, '', '/#edit=target-acme-readonly')
    render(<Options />)
    const save = await screen.findByRole('button', { name: 'Save changes' })
    startFailing()
    fireEvent.click(save)
    await screen.findByRole('alert')

    const dialog = withDialogs()
    fireEvent.click(screen.getByRole('button', { name: 'Delete target' }))
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm deletion' })))
    expect(screen.queryByText(/Deleted target/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Switch defaults/ }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save switch behavior' })))
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('Saved switch-role defaults.')).not.toBeInTheDocument()
  })

  it('shows the account id in filtered results when the alias is blank', async () => {
    globalThis.history.replaceState(null, '', '/#edit=target-acme-admin')
    render(<Options />)
    fireEvent.change(await screen.findByLabelText('Account alias (optional)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Changes saved.')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter catalog' }), { target: { value: 'AdministratorAccess' } })
    expect(screen.getByText('123456789012 · Acme Corp / Production')).toBeInTheDocument()
  })

  it('never reports success for a write that failed, even after the error is dismissed', async () => {
    let loaded = false
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: async () => ({}),
          set: async () => {
            if (loaded) throw new Error('QUOTA_BYTES quota exceeded')
          },
        },
      },
    })
    globalThis.history.replaceState(null, '', '/#edit=folder-acme-prod')
    render(<Options />)
    const save = await screen.findByRole('button', { name: 'Save changes' })
    loaded = true
    fireEvent.click(save)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('QUOTA_BYTES quota exceeded')
    fireEvent.click(within(alert).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('Changes saved.')).not.toBeInTheDocument()
  })

  it('links validation errors to the field and moves the target on save', async () => {
    globalThis.history.replaceState(null, '', '/#edit=target-acme-admin')
    render(<Options />)
    const account = await screen.findByLabelText('Account ID')
    const save = screen.getByRole('button', { name: 'Save changes' })
    fireEvent.change(account, { target: { value: 'bad ID' } })
    fireEvent.click(save)
    expect(account).toBeInvalid()
    expect(account).toHaveAccessibleDescription('12-digit ID or account alias')
    fireEvent.change(account, { target: { value: '123456789012' } })
    expect(account).toBeValid()
    fireEvent.change(screen.getByLabelText('Parent folder'), { target: { value: 'folder-acme-stage' } })
    fireEvent.click(save)
    expect(await screen.findByText('Changes saved.')).toBeInTheDocument()
    expect(useAppStore.getState().state.catalog.targetsById['target-acme-admin'].parentId).toBe('folder-acme-stage')
  })

  it('separates collapse from edit and excludes descendants from folder moves', async () => {
    render(<Options />)
    fireEvent.click(await screen.findByRole('button', { name: 'Collapse Acme Corp' }))
    expect(screen.queryByText('Production')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Display name')).toHaveValue('Admin')
    fireEvent.click(screen.getByRole('button', { name: /^Acme Corp/ }))
    const picker = screen.getByRole('combobox', { name: 'Parent folder' })
    expect(within(picker).queryByRole('option', { name: /Acme Corp/ })).not.toBeInTheDocument()
    expect(within(picker).getByRole('option', { name: 'Beta Retail / EU West' })).toBeVisible()
  })
})
