import { Image } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { Dumbbell } from "lucide-react";
import { useEffect, useState } from "react";

type ExerciseImagesProps = {
  name: string;
  images: string[]; // 0 or 2 served paths
  /** Swap between the two stills (a pseudo-animation). Off → first still only. */
  animate?: boolean;
  h?: number;
};

/**
 * An exercise's two stills (start and end position), alternating about once a second.
 * Both are rendered and only their opacity changes, so the swap doesn't flicker while an
 * image loads. No images → a plain placeholder.
 */
export function ExerciseImages({
  name,
  images,
  animate = true,
  h = 220,
}: ExerciseImagesProps) {
  const reducedMotion = useReducedMotion();
  const moving = animate && !reducedMotion && images.length > 1;
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => setFrame((f) => (f + 1) % 2), 1000);
    return () => clearInterval(timer);
  }, [moving]);

  if (images.length === 0) {
    return (
      <div
        style={{
          height: h,
          display: "grid",
          placeItems: "center",
          background: "var(--mantine-color-default-hover)",
          borderRadius: "var(--mantine-radius-sm)",
        }}
      >
        <Dumbbell size={h / 4} aria-hidden opacity={0.4} />
      </div>
    );
  }

  return (
    <div style={{ position: "relative", height: h }}>
      {images.slice(0, 2).map((src, i) => (
        <Image
          key={src}
          src={src}
          alt={i === 0 ? name : ""}
          h={h}
          fit="contain"
          radius="sm"
          loading="lazy"
          style={{
            position: "absolute",
            inset: 0,
            opacity: (moving ? frame : 0) === i ? 1 : 0,
          }}
        />
      ))}
    </div>
  );
}
