import { renderToString } from 'react-dom/server'
import { afterEach, expect, it } from 'vitest'
import { useRecentSpaces } from './use-recent-spaces'

function Probe() {
  return <p>{useRecentSpaces().shown.join(',') || 'nenhum'}</p>
}

afterEach(() => window.localStorage.clear())

it('renders without the device list on the server, so hydration always matches', () => {
  const stored = { shown: ['a'], used: ['a'] }
  window.localStorage.setItem('fluxi:recent-spaces', JSON.stringify(stored))
  expect(renderToString(<Probe />)).toBe('<p>nenhum</p>')
})
