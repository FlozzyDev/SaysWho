import { GAP_PX } from './windowing'

// Stands in for the items of a windowed list that are not drawn. The list's own gap sits beside it, so it is left out.
// flexShrink 0: in a flex column with a height limit an empty box would otherwise shrink to nothing and the list could not scroll.
export default function Spacer({ px, as: Tag = 'div' }: { px: number; as?: 'div' | 'li' }) {
	return px > 0 ? <Tag aria-hidden style={{ height: Math.max(0, px - GAP_PX), flexShrink: 0 }} /> : null
}
