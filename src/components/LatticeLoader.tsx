import "./LatticeLoader.css";

// Icon-only version of React Bits LatticeLoader's 3×3 round orbit.
// The enclosing sync button provides the accessible name and busy state.
const orbit = [0, 1, 2, 7, null, 3, 6, 5, 4];
const step = 90 * 1.2;
const cycle = 8 * step;

export default function LatticeLoader() {
  return (
    <span className="lattice-loader" aria-hidden="true" data-glass-skip="">
      {orbit.map((unit, index) => (
        <span
          key={index}
          className="lattice-loader__cell"
          data-hole={unit === null ? "" : undefined}
          // Start mid-cycle so even a short sync shows the orbit immediately.
          style={unit === null ? undefined : {
            animationDuration: `${cycle}ms`,
            animationDelay: `${unit * step - cycle}ms`,
          }}
        />
      ))}
    </span>
  );
}
