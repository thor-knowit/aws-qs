import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import Options from '@/options/Options'
import { useAppStore } from '@/popup/store'

describe('Options editors', () => {
  afterEach(() => {
    cleanup()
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
    expect(screen.getByRole('status')).toHaveTextContent('Changes saved')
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
