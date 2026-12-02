import { useEffect } from 'preact/hooks';
import { isConfigured, send } from '../../core/storage';
import { Button } from '../../ui/components';
import { minutesLabel, readabilityLabel, textStats, writingScore } from '../insights';
import { store } from '../store';
import { Buddy } from '../../ui/Buddy';
import { Empty } from './Panel';
import { Scribble } from './icons';

const MIN_TONE_WORDS = 12;

async function detectTone(text: string) {
  store.tone = { text, loading: true };
  store.update();
  const res = await send({ type: 'tone', text });
  if (store.tone?.text !== text) return;
  store.tone = res.ok ? { text, loading: false, tones: res.data } : { text, loading: false, error: res.error };
  store.update();
}

const scoreWord = (n: number) =>
  n >= 90 ? 'Ready to send' : n >= 75 ? 'A few things to look at' : n >= 50 ? 'Worth another pass' : 'Needs a closer look';

/**
 * The score in one line at the top of Review, in ink and graphite: the colours of the
 * marks stay with the marks. The disclosure holds the few numbers behind it.
 */
export function ScoreSummary({ onMore }: { onMore: () => void }) {
  const session = store.session!;
  const st = textStats(session.text);
  if (!st.words) return null;
  const score = writingScore(session.suggestions, st.words);
  return (
    <details class="fold score-line">
      <summary aria-label={`Writing score ${score} out of 100: ${scoreWord(score)}`}>
        <span class="score-line-n">{score}</span>
        <span class="score-line-word">{scoreWord(score)}</span>
      </summary>
      <dl class="stats">
        <Stat label="Words" value={st.words.toLocaleString()} />
        <Stat label="Reading time" value={minutesLabel(st.readingMinutes)} />
        <Stat label="Readability" value={readabilityLabel(st.flesch)} />
      </dl>
      <button type="button" class="more" onClick={onMore}>All insights</button>
    </details>
  );
}

export function InsightsTab() {
  const session = store.session!;
  const text = session.text;
  const st = textStats(text);
  const score = writingScore(session.suggestions, st.words);
  const canTone = isConfigured(store.settings) && st.words >= MIN_TONE_WORDS;
  const tone = store.tone;

  useEffect(() => {
    // Once per visit, and only when the text has changed since the last reading.
    if (canTone && (!tone || (!tone.loading && tone.text !== text))) void detectTone(text);
  }, []);

  if (!st.words) {
    return (
      <Empty
        art={<Buddy mood="curious" size={56} />}
        title="Nothing to read yet"
        body="Write a sentence or two and I'll show how it scores, how long it takes to read and how it sounds."
      />
    );
  }

  return (
    <div class="insights">
      <section class="score" aria-label={`Writing score ${score} out of 100`}>
        <div class="score-ring">
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path
              class="score-track"
              pathLength={100}
              d="M15.3 3.6c6 .3 9.6 4.9 9.3 10.6-.3 5.9-5.1 10.1-10.8 10C8 24.1 3.6 19.7 3.7 14 3.8 8.3 8.3 3.9 14 4"
            />
            <path
              class="score-arc"
              pathLength={100}
              style={{ strokeDasharray: `${score} 100` }}
              d="M15.3 3.6c6 .3 9.6 4.9 9.3 10.6-.3 5.9-5.1 10.1-10.8 10C8 24.1 3.6 19.7 3.7 14 3.8 8.3 8.3 3.9 14 4"
            />
          </svg>
          <span class="score-n">{score}</span>
        </div>
        <div>
          <h2>{scoreWord(score)}</h2>
          <p class="hint">
            Out of 100. It rises as you deal with suggestions, and a mistake counts for more than a style tip.
          </p>
        </div>
      </section>

      <section>
        <h3>Length and time</h3>
        <dl class="stats">
          <Stat label="Words" value={st.words.toLocaleString()} />
          <Stat label="Characters" value={st.characters.toLocaleString()} />
          <Stat label="Sentences" value={st.sentences.toLocaleString()} />
          <Stat label="Reading time" value={minutesLabel(st.readingMinutes)} />
          <Stat label="Speaking time" value={minutesLabel(st.speakingMinutes)} />
          <Stat label="Unique words" value={`${Math.round(st.uniqueWordShare * 100)}%`} />
        </dl>
      </section>

      <section>
        <h3>Readability</h3>
        <p class="readability">
          <span class="flesch">{Math.round(st.flesch)}</span>
          <span>{readabilityLabel(st.flesch)}</span>
        </p>
        <dl class="stats">
          <Stat label="Words per sentence" value={st.avgSentenceWords.toFixed(1)} />
          <Stat label="Letters per word" value={st.avgWordLetters.toFixed(1)} />
          <Stat label="Long sentences (30+ words)" value={String(st.longSentences)} />
        </dl>
      </section>

      <section aria-live="polite">
        <h3>Tone</h3>
        {!isConfigured(store.settings) ? (
          <p class="hint">Connect an AI in settings and I'll tell you how your text sounds.</p>
        ) : st.words < MIN_TONE_WORDS ? (
          <p class="hint">Write about {MIN_TONE_WORDS} words and I'll tell you how it sounds.</p>
        ) : tone?.loading ? (
          <div class="working inline">
            <Scribble />
            <p>Listening to how it sounds</p>
          </div>
        ) : tone?.error ? (
          <p class="hint">
            {tone.error} <Button variant="ghost" size="sm" onClick={() => void detectTone(text)}>Try again</Button>
          </p>
        ) : tone?.tones?.length ? (
          <>
            <ul class="tones">
              {tone.tones.map((t) => (
                <li>
                  <span class="tone-emoji" aria-hidden="true">{t.emoji}</span>
                  <span class="tone-label">{t.label}</span>
                  <span class="meter" role="meter" aria-label={`${t.label} strength`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(t.strength * 100)}>
                    <span style={{ width: `${Math.max(8, t.strength * 100)}%` }} />
                  </span>
                </li>
              ))}
            </ul>
            {tone.text !== text && (
              <Button variant="ghost" size="sm" onClick={() => void detectTone(text)}>Check the tone again</Button>
            )}
          </>
        ) : (
          <Button variant="quiet" size="sm" onClick={() => void detectTone(text)}>How does it sound?</Button>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div class="stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
