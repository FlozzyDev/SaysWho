import { normTok } from './lex.js'
import { mid } from './words.js'

const BAND = 2.0 // seconds: words further apart than this never pair
const LAMBDA = 0.25 // weight of the time term against the text term in the substitution cost
const GAP_TRACK = 0.7 // cost of leaving a track word unmatched (tracks over-recall, so cheap)
const GAP_MIX = 0.9 // cost of leaving a mix word unmatched (a hole in the tracks is informative)
const T_MATCH = 0.9 // similarity at or above this on a diagonal cell is a match
const T_SUB = 0.55 // similarity from here up to T_MATCH is a substitution; below it the cell is weak
const ANCHOR_DT = 0.5 // seconds: largest time gap for a unique exact token to be pinned as an anchor
const SHORT_LEN = 2 // tokens this short or shorter get SHORT_SIM
const SHORT_SIM = 0.2 // similarity for short tokens that differ, so "a" and "the" are not trusted

export function levenshtein(a, b) {
	const m = a.length
	const n = b.length
	if (!m) return n
	if (!n) return m
	let prev = new Array(n + 1)
	let cur = new Array(n + 1)
	for (let j = 0; j <= n; j++) prev[j] = j
	for (let i = 1; i <= m; i++) {
		cur[0] = i
		for (let j = 1; j <= n; j++) {
			const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1
			cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
		}
		const tmp = prev
		prev = cur
		cur = tmp
	}
	return prev[n]
}

export function sim(a, b) {
	const na = normTok(a.w)
	const nb = normTok(b.w)
	if (na === nb) return na.length ? 1 : 0
	if (Math.min(na.length, nb.length) <= SHORT_LEN) return SHORT_SIM
	const longest = Math.max(na.length, nb.length)
	return Math.max(0, 1 - levenshtein(na, nb) / longest)
}

const timeCost = (a, b) => Math.min(1, Math.abs(mid(a) - mid(b)) / BAND)

function subcost(a, b) {
	if (Math.abs(mid(a) - mid(b)) > BAND) return Number.POSITIVE_INFINITY
	return (1 - LAMBDA) * (1 - sim(a, b)) + LAMBDA * timeCost(a, b)
}

const trackCell = (track) => ({ type: 'track', track, mix: null, sim: 0 })
const mixCell = (mix) => ({ type: 'mix', track: null, mix, sim: 0 })

// Backpointers: 0 diagonal, 1 skip a track word, 2 skip a mix word.
function bandedNW(track, mix) {
	const n = track.length
	const k = mix.length
	if (!n) return mix.map(mixCell)
	if (!k) return track.map(trackCell)

	// Inclusive range of mix indices within BAND of each track word; hi < lo means none.
	const band = track.map((t) => {
		const ti = mid(t)
		let lo = 0
		let hi = k - 1
		while (lo < k && mid(mix[lo]) < ti - BAND) lo++
		while (hi >= 0 && mid(mix[hi]) > ti + BAND) hi--
		return { lo, hi }
	})

	const D = Array.from({ length: n + 1 }, () => new Float64Array(k + 1).fill(Number.POSITIVE_INFINITY))
	const BP = Array.from({ length: n + 1 }, () => new Int8Array(k + 1))
	D[0][0] = 0
	for (let i = 1; i <= n; i++) {
		D[i][0] = D[i - 1][0] + GAP_TRACK
		BP[i][0] = 1
	}
	for (let j = 1; j <= k; j++) {
		D[0][j] = D[0][j - 1] + GAP_MIX
		BP[0][j] = 2
	}

	for (let i = 1; i <= n; i++) {
		const { lo, hi } = band[i - 1]
		for (let j = 1; j <= k; j++) {
			const inBand = j - 1 >= lo && j - 1 <= hi
			const diag = inBand ? D[i - 1][j - 1] + subcost(track[i - 1], mix[j - 1]) : Number.POSITIVE_INFINITY
			const down = D[i - 1][j] + GAP_TRACK
			const right = D[i][j - 1] + GAP_MIX
			let best = diag
			let bp = 0
			if (down < best) {
				best = down
				bp = 1
			}
			if (right < best) {
				best = right
				bp = 2
			}
			D[i][j] = best
			BP[i][j] = bp
		}
	}

	const cells = []
	let i = n
	let j = k
	while (i > 0 || j > 0) {
		if (i > 0 && j > 0 && BP[i][j] === 0) {
			const t = track[i - 1]
			const m = mix[j - 1]
			const s = sim(t, m)
			const type = s >= T_MATCH ? 'match' : s >= T_SUB ? 'sub' : 'weak'
			cells.push({ type, track: t, mix: m, sim: s })
			i--
			j--
		} else if (i > 0 && (j === 0 || BP[i][j] === 1)) {
			cells.push(trackCell(track[i - 1]))
			i--
		} else {
			cells.push(mixCell(mix[j - 1]))
			j--
		}
	}
	return cells.reverse()
}

function indexByToken(words) {
	const index = new Map()
	for (const [i, word] of words.entries()) {
		const n = normTok(word.w)
		if (n) index.set(n, index.has(n) ? -1 : i)
	}
	return index
}

// Pins tokens that occur once on each side, close in time, as anchors, then aligns each stretch between anchors.
export function align(trackWords, mixWords) {
	const onTrack = indexByToken(trackWords)
	const onMix = indexByToken(mixWords)

	const anchors = []
	for (const [token, i] of onTrack) {
		if (i < 0 || token.length <= SHORT_LEN) continue
		const j = onMix.get(token)
		if (j === undefined || j < 0) continue
		if (Math.abs(mid(trackWords[i]) - mid(mixWords[j])) > ANCHOR_DT) continue
		anchors.push({ i, j })
	}
	anchors.sort((a, b) => a.i - b.i || a.j - b.j)
	const chain = []
	let lastJ = -1
	for (const a of anchors) {
		if (a.j > lastJ) {
			chain.push(a)
			lastJ = a.j
		}
	}

	const cells = []
	let pi = 0
	let pj = 0
	const segment = (i1, j1) => {
		for (const c of bandedNW(trackWords.slice(pi, i1), mixWords.slice(pj, j1))) cells.push(c)
	}
	for (const a of chain) {
		segment(a.i, a.j)
		const t = trackWords[a.i]
		const m = mixWords[a.j]
		cells.push({ type: 'match', track: t, mix: m, sim: sim(t, m) })
		pi = a.i + 1
		pj = a.j + 1
	}
	segment(trackWords.length, mixWords.length)
	return cells
}
