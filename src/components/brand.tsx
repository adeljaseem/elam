import {
  EN_LETTERS,
  EN_VIEWBOX,
  ML_EE,
  ML_LA,
  ML_VIEWBOX,
  POD,
} from "./brand-paths";

/* Shared brand colours and the current heritage logo asset. */

export const brand = {
  mango: "#D9C9A7",
  cream: "#F7F5E9",
  teal: "#1B4D2E",
  green: "#6B8F5B",
  leaf: "#D9C9A7",
  chilli: "#B36B3C",
  ink: "#2F2F2F",
};

type Tone = "colour" | "reversed" | "black" | "white";
const tones: Record<
  Tone,
  {
    letters: string;
    pod: string;
    inner: string;
    eye: string;
    spark: string | null;
  }
> = {
  colour: {
    letters: brand.teal,
    pod: brand.green,
    inner: brand.leaf,
    eye: brand.teal,
    spark: brand.chilli,
  },
  reversed: {
    letters: brand.cream,
    pod: brand.leaf,
    inner: brand.teal,
    eye: brand.cream,
    spark: brand.mango,
  },
  black: {
    letters: "#000",
    pod: "#000",
    inner: "none",
    eye: "#000",
    spark: null,
  },
  white: {
    letters: "#fff",
    pod: "#fff",
    inner: "none",
    eye: "#fff",
    spark: null,
  },
};

/** The cardamom pod with a face. Coordinates are in the pod's own space (centred on 0,0). */
export function PodShape({
  stroke,
  fill,
  eye,
  width = 200,
  eyeR = 52,
  smileW = 34,
  face = true,
}: {
  stroke: string;
  fill: string;
  eye: string;
  width?: number;
  eyeR?: number;
  smileW?: number;
  face?: boolean;
}) {
  return (
    <>
      <path
        d={POD}
        fill={fill}
        stroke={stroke}
        strokeWidth={width}
        strokeLinejoin="round"
      />
      <path
        d="M305 0L400 -14"
        stroke={stroke}
        strokeWidth={Math.round(width * 0.55)}
        strokeLinecap="round"
      />
      {face && (
        <g className="pod-face">
          <g className="pod-eyes">
            <circle cx="-55" cy="-30" r={eyeR} fill={eye} />
            <circle cx="95" cy="-30" r={eyeR} fill={eye} />
          </g>
          <path
            d="M-25 55Q20 115 65 55"
            fill="none"
            stroke={eye}
            strokeWidth={smileW}
            strokeLinecap="round"
          />
        </g>
      )}
    </>
  );
}

export function ElamLogo({ className = "", title = "ELAM", decorative = false }: {
  tone?: Tone;
  sparks?: boolean;
  animate?: boolean;
  className?: string;
  title?: string;
  decorative?: boolean;
}) {
  return <img className={["elam-logo", className].join(" ")} src="/brand/elam-wordmark-400.webp" srcSet="/brand/elam-wordmark-400.webp 400w, /brand/elam-wordmark-800.webp 800w" sizes="(max-width: 840px) 180px, 300px"
    width={1056} height={458} alt={decorative ? "" : title} aria-hidden={decorative || undefined} />;
}

export function ElamWordmark({
  color = brand.teal,
  className = "",
  title = "ELAM",
}: {
  color?: string;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      className={"elam-wordmark " + className}
      viewBox={EN_VIEWBOX}
      role="img"
      aria-label={title}
      focusable="false"
    >
      {EN_LETTERS.map((l, i) => (
        <g key={i} transform={l.t}>
          <path d={l.d} fill={color} />
        </g>
      ))}
    </svg>
  );
}

/** Cardamom seed motif from the current logo, used only as a quiet ornament. */
export function Pod({ className = "" }: { tone?: Tone; className?: string }) {
  return <img className={"pod-mascot " + className} src="/brand/elam-pod-textured.png" width={32} height={32} alt="" aria-hidden="true" />;
}
