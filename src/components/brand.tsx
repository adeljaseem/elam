import {
  EN_LETTERS,
  EN_VIEWBOX,
  ML_EE,
  ML_LA,
  ML_VIEWBOX,
  POD,
} from "./brand-paths";

/* ELAM Direction 11 · Playful. The logo is drawn as inline vector paths so it is always crisp,
   needs no font, and can be animated (letters trace in, the pod pops, sparks flicker, eyes blink). */

export const brand = {
  mango: "#FFC23D",
  cream: "#FFF6E4",
  teal: "#0F5257",
  green: "#4E8A22",
  leaf: "#B8DE7E",
  chilli: "#E5533D",
  ink: "#142527",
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

export function ElamLogo({
  tone = "colour",
  sparks = true,
  animate = false,
  className = "",
  title = "ELAM",
  decorative = false,
}: {
  tone?: Tone;
  sparks?: boolean;
  animate?: boolean;
  className?: string;
  title?: string;
  decorative?: boolean;
}) {
  const t = tones[tone];
  return (
    <svg
      className={["elam-logo", animate ? "logo-animate" : "", className].join(
        " ",
      )}
      viewBox={ML_VIEWBOX}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : title}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
    >
      <g className="logo-letters">
        <g transform={ML_EE.t}>
          <path
            className="logo-letter l1"
            pathLength={1}
            d={ML_EE.d}
            fill={t.letters}
            stroke={t.letters}
            strokeWidth="95"
            strokeLinejoin="round"
          />
        </g>
        <g transform={ML_LA.t}>
          <path
            className="logo-letter l2"
            pathLength={1}
            d={ML_LA.d}
            fill={t.letters}
            stroke={t.letters}
            strokeWidth="95"
            strokeLinejoin="round"
          />
        </g>
      </g>
      <g transform="translate(5000 -430) rotate(-32)">
        <g className="logo-pod">
          <g transform="scale(1.5)">
            <PodShape
              stroke={t.pod}
              fill={t.inner}
              eye={t.eye}
              width={140}
              eyeR={35}
              smileW={23}
            />
          </g>
        </g>
      </g>
      {sparks && t.spark && (
        <g
          className="logo-sparks"
          stroke={t.spark}
          strokeWidth="70"
          strokeLinecap="round"
        >
          <path d="M5420 -1080l60 -110" />
          <path d="M5570 -1040l120 -60" />
          <path d="M5595 -870l125 10" />
        </g>
      )}
    </svg>
  );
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

/** Static pod mascot, e.g. as a sticker or bullet. */
export function Pod({
  tone = "colour",
  className = "",
}: {
  tone?: Tone;
  className?: string;
}) {
  const t = tones[tone];
  return (
    <svg
      className={"pod-mascot " + className}
      viewBox="-460 -360 960 720"
      aria-hidden="true"
      focusable="false"
    >
      <g transform="rotate(-30)">
        <PodShape stroke={t.pod} fill={t.inner} eye={t.eye} />
      </g>
    </svg>
  );
}
