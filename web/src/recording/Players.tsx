import { labelOf, mixPeaksUrl, mixUrl, type Run, trackPeaksUrl, trackUrl } from '../api/recording'
import MixPlayer from '../audio/MixPlayer'
import TrackPlayer from '../audio/TrackPlayer'

// A single-voice recording's only track is the mix, so it gets no track list.
export default function Players({ sha256, run }: { sha256: string; run: Run }) {
	const tracks = run.kind === 'A' ? [] : run.tracks
	return (
		<div className="flex flex-col gap-2">
			<MixPlayer src={mixUrl(sha256)} peaks={mixPeaksUrl(sha256)} timeline={run.timeline} duration={run.duration} />
			{tracks.length > 0 && (
				<ul aria-label="Speaker tracks" className="flex flex-col gap-2">
					{tracks.map((speaker) => (
						<li key={speaker}>
							<TrackPlayer
								src={trackUrl(run.id, speaker)}
								peaks={trackPeaksUrl(run.id, speaker)}
								speaker={speaker}
								label={labelOf(run, speaker)}
							/>
						</li>
					))}
				</ul>
			)}
		</div>
	)
}
