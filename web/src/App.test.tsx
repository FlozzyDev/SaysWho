import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, vi } from 'vitest'
import App from './App'

beforeEach(() => {
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => new Response('[]')),
	)
})

const at = (path: string) =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<MemoryRouter initialEntries={[path]}>
				<App />
			</MemoryRouter>
		</QueryClientProvider>,
	)

describe('App', () => {
	it('shows the header links on every page', () => {
		at('/')
		expect(screen.getByRole('link', { name: 'Recordings' })).toHaveAttribute('href', '/')
		expect(screen.getByRole('link', { name: 'People' })).toHaveAttribute('href', '/people')
		expect(screen.getByRole('link', { name: 'Scores' })).toHaveAttribute('href', '/scores')
	})

	it.each([
		['/', 'Recordings'],
		['/recordings/abc123', 'Recording'],
		['/people', 'People'],
		['/scores', 'Scores'],
	])('route %s shows its page', (path, title) => {
		at(path)
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(new RegExp(`^${title}$`))
	})
})
