const paths: Record<string, React.ReactNode> = {
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  heart: (
    <path d="M20.4 5.7a5.3 5.3 0 0 0-7.5 0l-.9.9-.9-.9a5.3 5.3 0 1 0-7.5 7.5l8.4 7.3 8.4-7.3a5.3 5.3 0 0 0 0-7.5Z" />
  ),
  post: (
    <>
      <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
  camera: (
    <>
      <path d="M2.5 8a2 2 0 0 1 2-2H8l1.5-2h5L16 6h3.5a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2Z" />
      <circle cx="12" cy="12.5" r="3.7" />
    </>
  ),
  bag: (
    <>
      <path d="M5 8.5h14l1 12H4z" />
      <path d="M8.5 9V6a3.5 3.5 0 0 1 7 0v3" />
    </>
  ),
  menu: (
    <>
      <path d="M3 7h18M3 12h18M3 17h13" />
    </>
  ),
  close: <path d="m5 5 14 14M19 5 5 19" />,
  pin: (
    <>
      <path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z" />
      <circle cx="12" cy="10" r="2" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  jar: (
    <>
      <rect x="5" y="6" width="14" height="15" rx="4" />
      <rect x="6" y="3" width="12" height="4" rx="1.5" />
      <path d="M5 12h14M5 17h14" />
    </>
  ),
};
export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
