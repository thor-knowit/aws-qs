import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import Options from '@/options/Options'

describe('Options editors', () => {
  afterEach(() => {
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
})
