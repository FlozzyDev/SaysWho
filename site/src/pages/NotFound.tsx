import { Link } from 'react-router'
import PageHead from '../components/PageHead'

export default function NotFound() {
	return (
		<>
			<PageHead kicker="Not found" title="Nothing at this address.">
				The page you asked for is not part of this site.
			</PageHead>
			<div className="mx-auto max-w-[1320px] px-5 pb-28 sm:px-8">
				<Link to="/" className="btn-solid">
					Back to the overview
				</Link>
			</div>
		</>
	)
}
