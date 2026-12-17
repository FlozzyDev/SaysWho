# Audio Transcription Pipeline

A local tool that takes a recording of 1 to 4 people speaking English and gives back a transcript with a speaker on every word. It remembers the voices it has heard, so the next recording with the same person is labelled with their name.

Everything runs on your own machine: the speech models in a Docker container on an NVIDIA GPU, the pipeline and the review screen in Node. No audio leaves the computer.

**[See it on the project site](https://audio-transcription-pipeline.flozzydev.workers.dev)**: an overview, how each part works, the features with pictures, and a setup guide.

![A two-minute conversation of four voices: its scores, a 3D view with one row of bars per speaker, and the waveform with speaker regions](docs/images/recording.jpg)

## What audio it takes

**Recorded English speech of 1 to 4 people, in any common audio or video file, up to two hours long.**

Every file is sorted into one of three kinds, and the kind decides which tools run:

| Kind | What it is | Examples | What the pipeline does |
|---|---|---|---|
| **Single voice** | One person talking. | A voice memo, a lecture clip, a sample you upload to teach the tool a name. | Transcribe, take the voice print, match or save it. |
| **Mixed conversation** | 2 to 4 people on the same channel. | A phone call on one track, a meeting on one microphone, a podcast, the audio of a video. | Find who spoke when, cut one track per speaker, transcribe, merge. |
| **Split conversation** | A stereo file with a different party on each side. | A call with the caller on the left and the other person on the right. | Each channel is already a speaker track. Transcribe and merge. |

| Property | Accepted |
|---|---|
| Format | Anything ffmpeg reads: wav, mp3, m4a, flac, ogg/opus, wma, amr, and video files (mp4, mkv, webm, mov). The original is kept untouched. |
| Sample rate | Any. Phone-quality audio (8 kHz, or a higher-rate file that only holds phone-band sound) is detected and flagged. |
| Channels | 1 or 2. More than 2 are mixed down. |
| Speakers | 1 to 4. A fifth voice gets no label of its own; its words are kept and marked unassigned. |
| Length | Up to two hours. |

It is not for other languages, music, live audio, or more than four people.

## What you get back

- **A file report**: format, channels, sample rate, length, which kind it is and why.
- **A transcript**: every word with its start, its end and its speaker.
- **One audio track per speaker**, playable alone.
- **Who each speaker is**: a name from the voice bank, or "Unknown 7" (the same stranger keeps the same label across recordings), with the evidence behind it.
- **Scores**, once you have corrected a transcript: word error, speaker-attributed error, speaker count and identity.

## How it works

```
upload or command line
    │
[1 probe]       ffprobe, hash, 16 kHz working copy, kind of recording
    │
[2 speakers]    mixed: Sortformer timeline, then one masked track per speaker
    │           split: one track per channel
    │
[3 transcribe]  Whisper large-v3, by one of two methods
    │
[4 identify]    ECAPA voice print per speaker, search the bank, weigh the votes
    │
[5 store]       the run (never edited afterwards) and the bank updates, in SQLite
    │
review screen   corrected copy ("golden record"), scores, analysis
```

| Piece | Where | What |
|---|---|---|
| Engine | `engine/` (Python, FastAPI, Docker, GPU) | The models and the audio maths: probe, diarize, split, transcribe, embed, score, and the language model. |
| Pipeline | `pipeline/` (Node) | Stage order, the two transcript methods, clean-up, identity, the voice bank, storage. |
| API | `api/` (Hono) | A thin layer over the pipeline, with a one-at-a-time job queue. |
| Review screen | `web/` (React, TypeScript, Tailwind, three.js) | Library, recording page with a 3D view of the speakers, golden record editor, people, scores. |
| Project site | `site/` (static) | Overview, how it works, features and setup guide. Not needed to run the tool. |

A few of the decisions:

- **Two transcript methods, side by side.** *Fusion* transcribes each speaker's track and the full mix, then merges them. *Mix + assign* transcribes the mix once and gives each word to whoever was talking at that moment. Both can run on the same recording and be scored against the same reference, so the choice is made from numbers.
- **A run is never edited.** Correcting a transcript makes a copy, the golden record, and the run is scored against it. Every save of a golden record is kept.
- **A transcript you already have is the golden record.** Press "Import a transcript" on a recording's page and choose a JSON file of speakers and turns (the `truth.json` the test builders write is one), or leave a `truth.json` beside a file you process from the terminal. An imported record is complete and its words are locked: the page shows it read-only, the API refuses edits, and the only thing you can set is which person each speaker is.

  ```json
  {
    "speakers": [{ "id": "speaker_1", "source": "Ann Lee" }, { "id": "speaker_2", "source": "Bo Chen" }],
    "turns": [
      { "speaker": "speaker_1", "start": 0.0, "end": 2.4, "text": "Can you hear me?" },
      { "speaker": "speaker_2", "start": 2.9, "end": 4.1, "text": "Yes, go ahead." }
    ]
  }
  ```

  `source` is the person's name; a speaker is linked automatically when someone is enrolled under it.
- **Every change to the word list is recorded.** A stage that drops, adds or relabels a word says so and why, so any line of the transcript can be explained.
- **Long files without stitching.** The diarizer is a streaming model with a memory of each speaker. Recordings up to 7 minutes take one pass; longer ones are walked through in 2 minute steps, which keeps speakers straight for an hour in 3.4 GB of GPU memory and two hours in 6.6 GB.
- **The speech models and the language model never share the GPU.** The engine unloads one side before loading the other.
- **A name from the language model is only a suggestion.** Nothing in analysis writes to the voice bank.

### The voice bank

Each speaker in a recording gets a voice print (a 192-number ECAPA embedding) that is searched against the whole bank, stored in the same SQLite file with sqlite-vec.

- A clear match to a named person labels the speaker with that name.
- A match to an earlier stranger reuses that stranger's label.
- No match creates a new unknown and saves the voice.

You can teach it a name with a short sample (`pnpm enroll`), tell it who is in a recording or who speaks first, and rename, merge or delete people on the People screen. Names heard in the conversation ("this is Alice") become suggestions for the reviewer and are never applied alone. Tracks with too little clean speech are labelled but not saved, so weak samples do not pollute the bank.

![Each speaker with the voice match, its margin and the rule that decided the name](docs/images/people.jpg)

### Review and scoring

On a recording's page you can play the mix or any one speaker, click a word to jump to it, and create a golden record: fix words, move words to another speaker, merge speakers, mark damaged audio to be ignored, confirm who each speaker is. Any run is then scored against it, with a word-by-word diff built from the same alignment as the score, so the two always agree.

| Golden record editor | Differences |
|---|---|
| ![Editing a golden record](docs/images/editor.jpg) | ![Word diff between a run and the golden record](docs/images/differences.jpg) |

### Analysis

An optional second step reads a finished transcript with a local language model (IBM Granite 4.0 Micro): a summary, a check of who the speakers are going only by what is said, or your own question about the recording. Long transcripts are answered in parts and combined.

![A summary of the call written by the local language model](docs/images/analysis.jpg)

## Results

Measured by `pnpm testset` on recordings with known answers: simulated phone calls and long conversations built from LibriSpeech (exact truth), and real four-person meetings from the AMI corpus (two excerpts, plus the ten-minute meeting in the long set). WER is word error; cpWER also counts a word given to the wrong speaker. Lower is better.

| Set | Method | Kind right | Speaker count right | WER | cpWER | Time |
|---|---|---|---|---|---|---|
| Phone calls, 8 kHz, 2 speakers (8) | fusion | 8/8 | 7/8 | 10.6% | 6.5% | 33 s each |
| | mix + assign | 8/8 | 8/8 | 7.0% | 7.9% | 16 s each |
| Meetings, 4 speakers, 5 minutes (2) | fusion | 2/2 | 2/2 | 26.0% | 25.1% | 53 s each |
| | mix + assign | 2/2 | 2/2 | 28.3% | 30.4% | 24 s each |
| Long recordings, 10 to 60 minutes (5) | fusion | 5/5 | 5/5 | 10.9% | 8.8% | 0.16x of length |
| | mix + assign | 5/5 | 5/5 | 9.7% | 10.0% | 0.08x of length |

- **Identity:** an enrolled voice appears 21 times across those recordings; it was named correctly 20 times and left unknown once. No stranger was given a known person's name; each became a new unknown.
- **An hour of audio** (three speakers): 7.0% WER by fusion in under 9 minutes, 4.5% by mix + assign in 4.5 minutes, with the error rate flat from the first ten minutes to the last.
- **Where it loses words:** real meetings. People talk over each other, and the first words of a turn spoken under someone else are the ones most often missed.

Timed on an RTX 4080 SUPER (16 GB).

## Setup

You need an NVIDIA GPU with 16 GB of memory, Docker with the NVIDIA Container Toolkit, Node 22 or newer, pnpm 10 and [uv](https://docs.astral.sh/uv/).

```bash
pnpm install
pnpm engine:up       # builds the engine image and starts it; models download on first use
pnpm dev             # API on 5006, review screen on http://localhost:5173
```

Upload a recording on the Recordings page, or use the command line:

```bash
pnpm process talk.m4a                               # transcribe a file
pnpm process call.wav --method mixAssign --speakers 2
pnpm process call.wav --people "Ann Lee, Bo Chen" --first "Ann Lee"
pnpm enroll ann.wav "Ann Lee"                       # teach the bank a voice
pnpm score talk.m4a                                 # score its runs against the golden record
pnpm analyze talk.m4a --task summary
pnpm analyze talk.m4a --ask "What did they decide?"
```

Recordings, tracks and the database live in `data/`, which is never committed.

## Tests

```bash
pnpm check            # lint, types and every unit suite; no GPU needed
pnpm fixtures         # builds short test conversations from LibriSpeech
pnpm test:container   # engine tests that need the models
pnpm test:pipeline    # the pipeline against the running engine
pnpm test:web         # Playwright: upload, review, correct, score and analyse in a real browser
pnpm testset          # runs the test set and writes the report the table above comes from
```

Unit tests take their inputs as arguments (the engine client, the clock, the database), so they run without a GPU or a network. The browser tests can reach only this machine.

### Test data

The test set is built on your machine and never committed or redistributed. `pnpm testset:phone` and `pnpm testset:long` build conversations with exact answers from LibriSpeech (CC BY 4.0). `pnpm testset:ami` fetches two 5 minute stretches of meeting audio, and the word annotations for them, by byte range from the corpus's own site.

The meeting excerpts come from the AMI Meeting Corpus, University of Edinburgh, licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). See https://groups.inf.ed.ac.uk/ami/corpus/license.shtml.

## Models

| Model | Used for |
|---|---|
| [nvidia/diar_streaming_sortformer_4spk-v2](https://huggingface.co/nvidia/diar_streaming_sortformer_4spk-v2) | Who spoke when |
| [Whisper large-v3](https://huggingface.co/Systran/faster-whisper-large-v3) through faster-whisper | Transcription |
| [speechbrain/spkrec-ecapa-voxceleb](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb) | Voice prints |
| [ibm-granite/granite-4.0-micro](https://huggingface.co/ibm-granite/granite-4.0-micro) | Analysis |

The models are downloaded by the engine on first use and are not part of this repository. Each has its own licence on its model card.

## Limits

- Four speakers at most, English only, finished files only.
- Words spoken over another speaker at the start of a turn are often lost.
- The transcript step shows no progress on a long run; an hour by fusion is several minutes of waiting.

## Licence

MIT. See [LICENSE](LICENSE).
