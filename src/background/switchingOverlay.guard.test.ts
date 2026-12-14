// @vitest-environment-options {"url": "https://signin.aws.amazon.com/signin?redirect_uri=x"}
import { expect, it } from 'vitest'
import { OVERLAY_ID, showSwitchingOverlay } from './switchingOverlay'

it('stays off pages other than switch-role, e.g. after a redirect to sign-in', () => {
  showSwitchingOverlay({ name: 'Admin', roleName: 'AdministratorAccess', account: 'acme-prod' })
  expect(document.getElementById(OVERLAY_ID)).toBeNull()
})
