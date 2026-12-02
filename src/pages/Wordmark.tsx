import { Buddy } from '../ui/Buddy';

/** The buddy beside the name. */
export function Wordmark() {
  return (
    <span class="wordmark">
      <Buddy mood="clear" size={28} />
      grammarfree
    </span>
  );
}
