/**
 * The night-teal backdrop with two slow pools of light (saffron and tandoor ember) and a fine grain: the brand's
 * background on the website, login, sign-up and demo pages. CSS only, so it costs no script; it holds still for
 * people who ask for reduced motion.
 */
export function Glow({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden className={`glow ${className}`}>
      <span className="glow-a" />
      <span className="glow-b" />
      <span className="glow-c" />
      <span className="glow-grain" />
    </div>
  );
}
