import { screen } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import ScorePanel from './ScorePanel'
import { fakeApi, golden, renderWithApi, run, score } from './testScore'

afterEach(() => vi.unstubAllGlobals())

const panel = () => renderWithApi(<ScorePanel sha256="abc" run={run} />)

describe('ScorePanel', () => {
	it('shows both rates with the counts, the speaker count, identity and the golden version by its number', async () => {
		fakeApi(golden(), score())
		panel()
		expect(await screen.findByText('25.0%')).toBeInTheDocument()
		expect(screen.getByText('37.5%')).toBeInTheDocument()
		expect(screen.getByText('6 right, 1 wrong, 1 missed, 0 extra')).toBeInTheDocument()
		expect(screen.getByText('of 8 golden words')).toBeInTheDocument()
		expect(screen.getByText('Found 2, golden 3')).toBeInTheDocument()
		expect(screen.getByText(/1 of 3 named right/)).toBeInTheDocument()
		expect(screen.getByText('Wrong: Sam (named Leo)')).toBeInTheDocument()
		expect(screen.getByText('Missed: Ada')).toBeInTheDocument()
		expect(await screen.findByText('Version 2, complete')).toBeInTheDocument()
		expect(screen.queryByText(/Model's names/)).toBeNull()
	})

	it("shows the model's names beside identity when the run has a speakers analysis", async () => {
		const names = { analysisId: 4, right: 2, wrong: 1, silent: 3, speakers: [] }
		fakeApi(golden(), score({ names }))
		panel()
		expect(await screen.findByText("Model's names: 2 right, 1 wrong, 3 silent")).toBeInTheDocument()
		expect(screen.getByText(/1 of 3 named right/)).toBeInTheDocument()
	})

	it('says when the golden record is not complete and when no speaker is linked to a person', async () => {
		const unlinked = golden(false)
		unlinked.doc.speakers = unlinked.doc.speakers.map((s) => ({ ...s, entityId: null }))
		fakeApi(unlinked, score({ identity: { right: 0, wrong: 0, missed: 0, total: 0, speakers: [] } }))
		panel()
		expect(await screen.findByText('Version 2, not complete yet')).toBeInTheDocument()
		expect(screen.getByText('No golden speaker is linked to a person.')).toBeInTheDocument()
		expect(screen.queryByText(/named right/)).toBeNull()
	})

	it('says a linked golden speaker has no words to score when identity counts nobody', async () => {
		fakeApi(golden(), score({ identity: { right: 0, wrong: 0, missed: 0, total: 0, speakers: [] } }))
		panel()
		expect(await screen.findByText('No linked golden speaker has words to score.')).toBeInTheDocument()
	})

	it('says the golden version is updating while the score is for an older one', async () => {
		fakeApi({ ...golden(), id: 4 }, score())
		panel()
		expect(await screen.findByText('Version 2, updating')).toBeInTheDocument()
		expect(screen.queryByText(/complete/)).toBeNull()
	})

	it('says there are no words to score instead of rates when every golden word is ignored', async () => {
		const words = { wer: null, hits: 0, substitutions: 0, deletions: 0, insertions: 0, words: 0 }
		fakeApi(golden(), score({ words, speakers: { cpwer: null } }))
		panel()
		expect(await screen.findByText('No words to score: every golden word is ignored.')).toBeInTheDocument()
		expect(screen.queryByText('Word error rate')).toBeNull()
		expect(screen.queryByText(/%$/)).toBeNull()
	})

	it('asks for a golden record, with the button to make one, and does not ask for a score', async () => {
		const urls = fakeApi(null, score())
		panel()
		expect(await screen.findByText(/needs a golden record/)).toBeInTheDocument()
		expect(await screen.findByRole('button', { name: 'Create golden record' })).toBeInTheDocument()
		expect(urls).not.toContain('/api/runs/9/score')
	})

	it('shows the error when the engine could not score the run', async () => {
		fakeApi(golden(), { status: 502, body: { error: 'the engine could not score this run' } })
		panel()
		expect(await screen.findByText('the engine could not score this run')).toBeInTheDocument()
	})
})
