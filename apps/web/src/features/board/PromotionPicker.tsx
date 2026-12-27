const PIECES = [
  { role: 'q', white: '♕', black: '♛' },
  { role: 'r', white: '♖', black: '♜' },
  { role: 'b', white: '♗', black: '♝' },
  { role: 'n', white: '♘', black: '♞' },
] as const;

interface Props {
  color: 'white' | 'black';
  onPick: (role: 'q' | 'r' | 'b' | 'n') => void;
  onCancel: () => void;
}

export function PromotionPicker({ color, onPick, onCancel }: Props) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/50" onClick={onCancel}>
      <div className="flex gap-2 rounded-lg bg-neutral-800 p-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
        {PIECES.map((p) => (
          <button
            key={p.role}
            type="button"
            className="h-16 w-16 rounded-md bg-neutral-700 text-5xl leading-none hover:bg-neutral-600"
            onClick={() => onPick(p.role)}
          >
            {p[color]}
          </button>
        ))}
      </div>
    </div>
  );
}
