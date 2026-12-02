const COLOURS = ['var(--gf-correctness)', 'var(--gf-clarity)', 'var(--gf-engagement)', 'var(--gf-delivery)'];
const PIECES = 36;

/** A one-off burst of paper pieces in the four suggestion colours. Positions are fixed, so it renders the same each time. */
export function Confetti() {
  return (
    <div class="confetti" aria-hidden="true">
      {Array.from({ length: PIECES }, (_, i) => {
        const angle = (i / PIECES) * Math.PI * 2 + (i % 3) * 0.2;
        const reach = 120 + ((i * 53) % 140);
        return (
          <span
            key={i}
            style={{
              '--x': `${Math.round(Math.cos(angle) * reach)}px`,
              '--y': `${Math.round(Math.sin(angle) * reach * 0.8 - 60)}px`,
              '--r': `${(i * 67) % 360}deg`,
              '--d': `${(i % 6) * 40}ms`,
              background: COLOURS[i % COLOURS.length],
            }}
          />
        );
      })}
    </div>
  );
}
