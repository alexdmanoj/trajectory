/** Trajectory's mark: a tall delta whose base is split into two fins, a rocket seen climbing away. It takes the text colour
 *  and the text size around it. The same outline is drawn into the app icons by scripts/make-icons.py. */
export function BrandMark({ className = 'mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" width="1em" height="1em" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M50 5L77 92L52.1 76.32L52.1 38L47.9 38L47.9 76.32L23 92Z" />
    </svg>
  );
}
